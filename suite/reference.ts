import type {
  AcceptanceProfile,
  Decision,
  DeviceCollectionCase,
  DeviceCollectionEvidence,
  MerchantAdapter,
  Observation,
  Setup,
} from './contract.js';
import { workflows } from './profile.js';

const source = (locator: string, finding: string) => ({
  path: 'src/acceptance/reference.ts',
  locator,
  finding,
});
export const referenceProfile: AcceptanceProfile = {
  profileVersion: 2,
  discovery: 'confirmed',
  workflows: workflows.map((workflow) => ({
    workflow,
    evidence: {
      checkout: source('checkout', 'Runs one synthetic attempt and records requests.'),
      authorization: source('setup and apply', 'Models authorization relative to evaluation.'),
      capture: source('setup and apply', 'Models capture according to the selected workflow.'),
      orderState: source('setup and observe', 'Records and exposes modeled order state.'),
      webhooks: source('reviewer', 'Models verified review deliveries.'),
      fulfillment: source(
        'apply and reviewer',
        'Releases fulfillment only after capture and approval.',
      ),
      deviceCollectionEntry: source(
        'verifyDeviceCollection',
        'Models correlation evidence for harness tests.',
      ),
    },
  })),
};
/** Synthetic executable model for harness tests ONLY; never evidence of merchant correctness. */
export class ReferenceMerchant implements MerchantAdapter {
  private config!: Setup;
  private attempts = new Set<string>();
  private events = new Set<string>();
  private state!: Observation;
  async setup(input: Setup): Promise<void> {
    this.config = input;
    this.attempts.clear();
    this.events.clear();
    const preauthorized = input.flow === 'post' && !input.operation;
    const captured = preauthorized && input.workflow === 'post_immediate_capture';
    this.state = {
      payment: captured ? 'captured' : preauthorized ? 'authorized' : 'none',
      fulfillmentAllowed: false,
      review: 'none',
      captures: Number(captured),
      refunds: 0,
      decisionSource: 'unknown',
      evaluationAttempts: 0,
      authorizationAttempts: Number(preauthorized),
      evaluationRequests: [],
      operationAttempts: 0,
      operationOutcome: 'none',
      attemptTimesMs: [],
      tokenRefreshes: 0,
      reporting: 'none',
      deviceSessionId: null,
      paymentType: null,
      paymentTokenPresent: false,
    };
  }
  async checkout(attemptId: string): Promise<void> {
    if (this.attempts.has(attemptId)) return;
    this.attempts.add(attemptId);
    this.state.deviceSessionId = this.config.deviceSessionId ?? null;
    const identity = this.config.paymentIdentity;
    this.state.paymentType =
      identity === 'persistent' ? 'TOKEN' : identity === 'partial' ? 'CREDIT_CARD' : 'NONE';
    this.state.paymentTokenPresent = identity === 'persistent';
    const responses = this.config.transport ?? ['ok'];
    for (let attempt = 0; attempt <= (this.config.maxRetries ?? 2); attempt++) {
      const elapsed =
        attempt === 0
          ? 0
          : this.state.attemptTimesMs[attempt - 1]! +
            Math.max(125 * 2 ** (attempt - 1), this.config.retryAfterMs ?? 0);
      if (elapsed >= (this.config.deadlineMs ?? 15000)) break;
      this.state.attemptTimesMs.push(elapsed);
      this.state.evaluationAttempts++;
      const payment = this.state.payment;
      if (payment !== 'none' && payment !== 'authorized' && payment !== 'captured')
        throw new Error('Evaluation started after the payment was resolved');
      this.state.evaluationRequests.push({
        paymentAtRequest: payment,
        authorizationAttemptsAtRequest: this.state.authorizationAttempts,
        authorizationOutcome: payment === 'none' ? 'omitted' : 'approved',
      });
      const response = responses[Math.min(attempt, responses.length - 1)] ?? 'ok';
      if (response === 'timeout_after_send') {
        this.state.reporting = 'unknown';
        return;
      }
      if (response === 'ok') {
        this.state.decisionSource = 'kount';
        this.apply(this.config.decision);
        this.state.reporting = this.config.reportingUnavailable ? 'pending' : 'confirmed';
        return;
      }
      if (response === 'unauthorized') this.state.tokenRefreshes++;
      if (response === 'permanent') break;
    }
    this.state.decisionSource = 'fallback';
    this.apply(this.config.fallback ?? 'APPROVE');
  }
  async executeOperation(): Promise<void> {
    // Reference failure fixture only: merchant adapters must invoke the actual operation.
    this.state.operationAttempts++;
    this.state.operationOutcome = 'failed';
    this.state.reporting = 'pending';
  }
  private apply(decision: Decision): void {
    if (decision === 'DECLINE') {
      if (this.state.payment === 'captured') {
        this.state.refunds++;
        this.state.payment = 'refunded';
      } else if (this.state.payment === 'authorized') {
        this.state.payment = 'canceled';
      }
      return;
    }
    this.state.review = decision === 'REVIEW' ? 'open' : 'none';
    if (this.state.payment === 'none') {
      this.state.authorizationAttempts++;
      this.state.payment = 'authorized';
    }
    if (this.config.captureFails) return;
    if (this.state.payment === 'authorized') {
      this.state.payment = 'captured';
      this.state.captures++;
    }
    this.state.fulfillmentAllowed = decision === 'APPROVE';
  }
  async reviewer(
    decision: 'APPROVE' | 'DECLINE',
    eventId: string,
    delivery: 'valid' | 'invalid_signature' | 'stale' | 'unrelated' | 'ping' = 'valid',
  ): Promise<void> {
    if (delivery !== 'valid') return;
    if (this.events.has(eventId) || this.state.review !== 'open') return;
    if (decision === 'APPROVE' && this.state.payment !== 'captured') return;
    this.events.add(eventId);
    this.state.review = decision === 'APPROVE' ? 'approved' : 'declined';
    if (decision === 'APPROVE') this.state.fulfillmentAllowed = this.state.payment === 'captured';
    else if (this.state.payment === 'captured') {
      this.state.refunds++;
      if ((this.config.refund ?? 'confirmed') === 'confirmed') this.state.payment = 'refunded';
    }
  }
  async observe(): Promise<Observation> {
    return structuredClone(this.state);
  }
  async restart(): Promise<void> {
    /* Synthetic durable state survives process replacement. */
  }
  async recover(): Promise<void> {
    if (this.state.reporting === 'pending') this.state.reporting = 'confirmed';
  }
  async verifyDeviceCollection(scenario: DeviceCollectionCase): Promise<DeviceCollectionEvidence> {
    return {
      status: 'observed',
      origin: 'reference',
      sessions:
        scenario === 'success'
          ? ['reference-session-a', 'reference-session-b'].map((sessionId, index) => ({
              collection: 'completed',
              browserId: sessionId,
              handoffId: sessionId,
              evaluationId: sessionId,
              evaluationSent: true,
              completedBeforeEvaluation: true,
              evaluationOrderId: `reference-order-${index}`,
              deviceOrderId: `reference-order-${index}`,
              providerDeviceAttached: true,
              handledSafely: true,
            }))
          : [
              {
                collection: scenario,
                browserId: null,
                handoffId: null,
                evaluationId: null,
                evaluationSent: false,
                completedBeforeEvaluation: false,
                evaluationOrderId: null,
                deviceOrderId: null,
                providerDeviceAttached: false,
                handledSafely: true,
              },
            ],
    };
  }
  async dispose(): Promise<void> {}
}
