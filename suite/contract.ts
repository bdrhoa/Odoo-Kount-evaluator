import type { Workflow } from './profile.js';
export { acceptanceProfile } from './profile.js';
export type { AcceptanceProfile, Workflow } from './profile.js';

/** Executed by an external harness. Never implement observe() with MCP readiness assertions. */
export type Decision = 'APPROVE' | 'DECLINE' | 'REVIEW';
export type Operation =
  'token' | 'data_only_order' | 'get_order' | 'update_order' | 'batch_update_reversals';
export interface Setup {
  decision: Decision;
  flow: 'pre' | 'post';
  workflow: Workflow;
  operation?: Operation;
  captureFails?: boolean;
  transport?: ('ok' | 'transient' | 'permanent' | 'unauthorized' | 'timeout_after_send')[];
  retryAfterMs?: number;
  deadlineMs?: number;
  maxRetries?: 0 | 1 | 2 | 3;
  fallback?: 'APPROVE' | 'DECLINE';
  reportingUnavailable?: boolean;
  deviceSessionId?: string;
  paymentIdentity?: 'persistent' | 'partial' | 'none' | 'nonpersistent';
  refund?: 'confirmed' | 'pending' | 'failed';
}
export type DeviceCollectionCase = 'success' | 'missing' | 'failed';
export type DeviceCollectionEvidence =
  | { status: 'not_implemented' | 'unverified' | 'blocked' }
  | {
      status: 'observed';
      origin: 'browser_sandbox' | 'reference';
      sessions: {
        collection: 'completed' | 'missing' | 'failed';
        browserId: string | null;
        handoffId: string | null;
        evaluationId: string | null;
        evaluationSent: boolean;
        completedBeforeEvaluation: boolean;
        evaluationOrderId: string | null;
        deviceOrderId: string | null;
        providerDeviceAttached: boolean;
        handledSafely: boolean;
      }[];
    };

export interface Observation {
  payment: 'none' | 'authorized' | 'captured' | 'canceled' | 'refunded';
  fulfillmentAllowed: boolean;
  review: 'none' | 'open' | 'approved' | 'declined';
  decisionSource: 'kount' | 'fallback' | 'unknown';
  evaluationAttempts: number;
  /** From payment-provider requests for the attempt, including failed authorizations. */
  authorizationAttempts: number;
  /** One entry for every observed evaluation request, in request order. */
  evaluationRequests: {
    paymentAtRequest: 'none' | 'authorized' | 'captured';
    authorizationAttemptsAtRequest: number;
    authorizationOutcome: 'omitted' | 'approved' | 'other';
  }[];
  operationAttempts: number;
  operationOutcome: 'none' | 'failed';
  attemptTimesMs: number[];
  tokenRefreshes: number;
  reporting: 'none' | 'pending' | 'confirmed' | 'unknown';
  deviceSessionId: string | null;
  paymentType: 'TOKEN' | 'CREDIT_CARD' | 'NONE' | null;
  paymentTokenPresent: boolean;
  captures: number;
  refunds: number;
}
export interface MerchantAdapter {
  /** Provision/reset synthetic state and configure controlled provider responses. */
  setup(input: Setup): Promise<void>;
  executeOperation(operation: Operation, context: { attemptId: string }): Promise<void>;
  /** Drive real client entry and checkout paths. IDs are compared privately and never reported. */
  verifyDeviceCollection?(
    scenario: DeviceCollectionCase,
    workflow: Workflow,
  ): Promise<DeviceCollectionEvidence>;
  checkout(attemptId: string): Promise<void>;
  reviewer(
    decision: 'APPROVE' | 'DECLINE',
    eventId: string,
    delivery?: 'valid' | 'invalid_signature' | 'stale' | 'unrelated' | 'ping',
  ): Promise<void>;
  /** Read application state AND provider-confirmed effects, not requested effects. */
  observe(): Promise<Observation>;
  /** Restart the merchant process while preserving durable state. */
  restart(): Promise<void>;
  /** Restore provider availability and execute the independent recovery worker. */
  recover(): Promise<void>;
  dispose(): Promise<void>;
}
export type AdapterFactory = () => MerchantAdapter | Promise<MerchantAdapter>;
