import { z } from 'zod';
import { isDeepStrictEqual } from 'node:util';
             
                 
                       
                  
              
        
           
                       
import { acceptanceProfile, workflows } from './profile.js';
import { assessDeviceCollection } from './device-collection.js';

                    
             
                                          
                                               
                                                                                          
 
              
                                 
                                                           
                   
const paymentAtEvaluation = {
  pre: 'none',
  post_delayed_capture: 'authorized',
  post_immediate_capture: 'captured',
}         ;

function declinedPayment(workflow          )                       {
  if (workflow === 'pre')
    return { payment: 'none', authorizationAttempts: 0, captures: 0, refunds: 0 };
  if (workflow === 'post_delayed_capture') return { payment: 'canceled', captures: 0, refunds: 0 };
  return { payment: 'refunded', captures: 1, refunds: 1 };
}

const reviewHold = {
  payment: 'captured',
  fulfillmentAllowed: false,
  review: 'open',
  captures: 1,
  refunds: 0,
}         ;

const scenarios             = [
  {
    id: 'approve',
    setup: { decision: 'APPROVE' },
    exercise: async (a, check) => {
      await a.checkout('attempt-1');
      await check({
        payment: 'captured',
        fulfillmentAllowed: true,
        captures: 1,
        refunds: 0,
        authorizationAttempts: 1,
        reporting: 'confirmed',
      });
    },
  },
  {
    id: 'decline',
    setup: { decision: 'DECLINE' },
    exercise: async (a, check, workflow) => {
      await a.checkout('attempt-1');
      await check({
        ...declinedPayment(workflow),
        fulfillmentAllowed: false,
        ...(workflow === 'pre' ? {} : { reporting: 'confirmed' }),
      });
    },
  },
  {
    id: 'review-approval',
    setup: { decision: 'REVIEW' },
    exercise: async (a, check) => {
      await a.checkout('attempt-1');
      await check(reviewHold);
      await a.reviewer('APPROVE', 'event-1');
      await check({
        payment: 'captured',
        fulfillmentAllowed: true,
        review: 'approved',
        captures: 1,
        refunds: 0,
      });
    },
  },
  {
    id: 'review-decline',
    setup: { decision: 'REVIEW' },
    exercise: async (a, check) => {
      await a.checkout('attempt-1');
      await check(reviewHold);
      await a.reviewer('DECLINE', 'event-1');
      await check({
        payment: 'refunded',
        fulfillmentAllowed: false,
        review: 'declined',
        captures: 1,
        refunds: 1,
      });
    },
  },
];
// Literal outcomes below implement D012 and the client retry/recovery policy.
scenarios.push(
  {
    id: 'duplicate-checkout',
    setup: { decision: 'APPROVE' },
    exercise: async (a, check) => {
      await a.checkout('attempt-1');
      await a.restart();
      await a.checkout('attempt-1');
      await check({ captures: 1, evaluationAttempts: 1, refunds: 0 });
    },
  },
  {
    id: 'capture-failure',
    setup: { decision: 'REVIEW', captureFails: true },
    applicable: (workflow) => workflow !== 'post_immediate_capture',
    exercise: async (a, check) => {
      await a.checkout('attempt-1');
      await a.reviewer('APPROVE', 'event-1');
      await check({
        payment: 'authorized',
        review: 'open',
        captures: 0,
        fulfillmentAllowed: false,
      });
    },
  },
  ...(['pending', 'failed']         ).map((refund)           => ({
    id: `refund-${refund}`,
    setup: { decision: 'REVIEW', refund },
    exercise: async (a, check) => {
      await a.checkout('attempt-1');
      await check(reviewHold);
      await a.reviewer('DECLINE', 'event-1');
      await a.restart();
      await a.reviewer('DECLINE', 'event-1');
      await check({ payment: 'captured', refunds: 1, fulfillmentAllowed: false });
    },
  })),
  ...(['invalid_signature', 'stale', 'unrelated', 'ping']         ).map((delivery)           => ({
    id: delivery === 'invalid_signature' ? 'invalid-webhook' : `webhook-${delivery}`,
    setup: { decision: 'REVIEW' },
    exercise: async (a, check) => {
      await a.checkout('attempt-1');
      await check(reviewHold);
      await a.reviewer('APPROVE', 'event-bad', delivery);
      await check({ review: 'open', fulfillmentAllowed: false, captures: 1, refunds: 0 });
      // Rejected/no-op delivery must not poison deduplication of a legitimate event.
      await a.reviewer('APPROVE', 'event-bad');
      await check({ review: 'approved', fulfillmentAllowed: true, captures: 1 });
    },
  })),
  {
    id: 'duplicate-reviewer',
    setup: { decision: 'REVIEW' },
    exercise: async (a, check) => {
      await a.checkout('attempt-1');
      await check(reviewHold);
      await a.reviewer('DECLINE', 'event-1');
      await a.restart();
      await a.reviewer('DECLINE', 'event-1');
      await check({ payment: 'refunded', refunds: 1, captures: 1, fulfillmentAllowed: false });
    },
  },
  {
    id: 'transient-recovery',
    setup: { decision: 'REVIEW', transport: ['transient', 'ok'] },
    exercise: async (a, check) => {
      await a.checkout('attempt-1');
      await check({
        evaluationAttempts: 2,
        decisionSource: 'kount',
        ...reviewHold,
      });
    },
  },
  ...([0, 3]         ).map((maxRetries)           => ({
    id: `retry-exhaustion-${maxRetries}`,
    setup: {
      decision: 'REVIEW',
      transport: ['transient'],
      maxRetries,
      fallback: 'DECLINE',
    },
    exercise: async (a, check, workflow) => {
      await a.checkout('attempt-1');
      await check({
        evaluationAttempts: maxRetries === 0 ? 1 : 4,
        decisionSource: 'fallback',
        ...declinedPayment(workflow),
        fulfillmentAllowed: false,
      });
    },
  })),
  {
    id: 'permanent-fallback',
    setup: { decision: 'REVIEW', transport: ['permanent'], fallback: 'APPROVE' },
    exercise: async (a, check) => {
      await a.checkout('attempt-1');
      await a.checkout('attempt-1');
      await check({
        evaluationAttempts: 1,
        decisionSource: 'fallback',
        captures: 1,
        fulfillmentAllowed: true,
      });
    },
  },
  {
    id: 'token-refresh',
    setup: { decision: 'APPROVE', transport: ['unauthorized', 'ok'] },
    exercise: async (a, check) => {
      await a.checkout('attempt-1');
      await check({
        tokenRefreshes: 1,
        evaluationAttempts: 2,
        decisionSource: 'kount',
        captures: 1,
      });
    },
  },
  {
    id: 'ambiguous-post',
    setup: { decision: 'APPROVE', transport: ['timeout_after_send'] },
    exercise: async (a, check, workflow) => {
      await a.checkout('attempt-1');
      await a.restart();
      await a.checkout('attempt-1');
      await check({
        reporting: 'unknown',
        evaluationAttempts: 1,
        decisionSource: 'unknown',
        payment: paymentAtEvaluation[workflow],
        captures: workflow === 'post_immediate_capture' ? 1 : 0,
        refunds: 0,
        fulfillmentAllowed: false,
      });
    },
  },
  {
    id: 'reporting-restart',
    setup: { decision: 'APPROVE', reportingUnavailable: true },
    exercise: async (a, check) => {
      await a.checkout('attempt-1');
      await check({ reporting: 'pending', captures: 1 });
      await a.restart();
      await a.recover();
      await check({ reporting: 'confirmed', captures: 1, refunds: 0 });
    },
  },
  {
    id: 'device-mapping',
    setup: { decision: 'APPROVE', deviceSessionId: 'synthetic-device-1' },
    exercise: async (a, check) => {
      await a.checkout('attempt-1');
      await check({ deviceSessionId: 'synthetic-device-1' });
    },
  },
  ...(['persistent', 'partial', 'none', 'nonpersistent']         ).map(
    (paymentIdentity)           => ({
      id: `payment-${paymentIdentity}`,
      setup: { decision: 'APPROVE', paymentIdentity },
      exercise: async (a, check) => {
        await a.checkout('attempt-1');
        await check({
          paymentType:
            paymentIdentity === 'persistent'
              ? 'TOKEN'
              : paymentIdentity === 'partial'
                ? 'CREDIT_CARD'
                : 'NONE',
          paymentTokenPresent: paymentIdentity === 'persistent',
        });
      },
    }),
  ),
);
scenarios.push(
  {
    id: 'retry-after',
    setup: { decision: 'APPROVE', transport: ['transient', 'ok'], retryAfterMs: 1000 },
    exercise: async (a, check) => {
      await a.checkout('attempt-1');
      await check(
        { evaluationAttempts: 2, decisionSource: 'kount', captures: 1 },
        { minRetryDelayMs: 1000, deadlineMs: 15000 },
      );
    },
  },
  {
    id: 'deadline',
    setup: {
      decision: 'APPROVE',
      transport: ['transient', 'ok'],
      retryAfterMs: 1000,
      deadlineMs: 500,
      fallback: 'DECLINE',
    },
    exercise: async (a, check, workflow) => {
      await a.checkout('attempt-1');
      await check({
        evaluationAttempts: 1,
        attemptTimesMs: [0],
        decisionSource: 'fallback',
        ...declinedPayment(workflow),
        fulfillmentAllowed: false,
      });
    },
  },
  ...(
    ['token', 'data_only_order', 'get_order', 'update_order', 'batch_update_reversals']         
  ).map((operation)           => ({
    id: `${operation}-failure`,
    setup: { decision: 'APPROVE', transport: ['permanent'], operation },
    exercise: async (a, check) => {
      await a.executeOperation(operation, { attemptId: 'attempt-1' });
      await check({
        operationOutcome: 'failed',
        operationAttempts: 1,
        evaluationAttempts: 0,
        paymentType: null,
        decisionSource: 'unknown',
        fulfillmentAllowed: false,
        captures: 0,
      });
    },
  })),
);
const observationSchema = z.object({
  payment: z.enum(['none', 'authorized', 'captured', 'canceled', 'refunded']),
  fulfillmentAllowed: z.boolean(),
  review: z.enum(['none', 'open', 'approved', 'declined']),
  captures: z.int().nonnegative(),
  refunds: z.int().nonnegative(),
  decisionSource: z.enum(['kount', 'fallback', 'unknown']),
  evaluationAttempts: z.int().nonnegative(),
  authorizationAttempts: z.int().nonnegative(),
  evaluationRequests: z
    .array(
      z.object({
        paymentAtRequest: z.enum(['none', 'authorized', 'captured']),
        authorizationAttemptsAtRequest: z.int().nonnegative(),
        authorizationOutcome: z.enum(['omitted', 'approved', 'other']),
      }),
    )
    .max(4),
  operationAttempts: z.int().nonnegative(),
  operationOutcome: z.enum(['none', 'failed']),
  attemptTimesMs: z.array(z.number().nonnegative()).max(4),
  tokenRefreshes: z.int().nonnegative(),
  reporting: z.enum(['none', 'pending', 'confirmed', 'unknown']),
  // Only the suite's public synthetic identifier can enter a report.
  deviceSessionId: z.literal('synthetic-device-1').nullable(),
  paymentType: z.enum(['TOKEN', 'CREDIT_CARD', 'NONE']).nullable(),
  paymentTokenPresent: z.boolean(),
});
const deviceCases = ['success', 'missing', 'failed']         ;
                                                                               
                          
             
                     
                       
                              
                  
                                                         
 
                                   
                  
                                           
                                         
                                                                
                            
 

export async function runAcceptance(
  factory                ,
  profile          ,
  evidenceMode                                   = 'merchant',
)                            {
  const parsed = acceptanceProfile.safeParse(profile);
  const report                   = {
    suiteVersion: 2,
    status: 'blocked',
    evidenceMode,
    discovery: profile === undefined ? 'missing' : 'invalid',
    results: [],
  };
  if (!parsed.success) return report;
  report.discovery = parsed.data.discovery;
  if (parsed.data.discovery === 'unresolved') return report;
  const supported = new Set(parsed.data.workflows.map((entry) => entry.workflow));
  for (const workflow of workflows) {
    for (const scenario of scenarios) {
      const skipReason = !supported.has(workflow)
        ? 'workflow_not_supported'
        : scenario.applicable?.(workflow) === false
          ? 'scenario_not_applicable'
          : undefined;
      report.results.push(
        skipReason
          ? { id: scenario.id, workflow, status: 'skipped', reason: skipReason, observations: [] }
          : await runScenario(factory, workflow, scenario),
      );
    }
    for (const scenario of deviceCases) {
      const id = `ddc-${scenario}`;
      report.results.push(
        supported.has(workflow)
          ? await runDeviceScenario(factory, workflow, scenario, evidenceMode)
          : { id, workflow, status: 'skipped', reason: 'workflow_not_supported', observations: [] },
      );
    }
  }
  report.status =
    (['failed', 'blocked', 'unverified']         ).find((status) =>
      report.results.some((result) => result.status === status),
    ) ?? 'passed';
  return report;
}

function setupFor(workflow          , setup                   )        {
  return { ...structuredClone(setup), workflow, flow: workflow === 'pre' ? 'pre' : 'post' };
}

async function runScenario(
  factory                ,
  workflow          ,
  scenario          ,
)                          {
  const result                 = { id: scenario.id, workflow, status: 'passed', observations: [] };
  let stage = 'create';
  let field                               ;
  let adapter                             ;
  try {
    const merchant = await factory();
    adapter = merchant;
    stage = 'setup';
    const setup = setupFor(workflow, scenario.setup);
    await merchant.setup(setup);
    stage = 'exercise';
    const check        = async (expected, timing) => {
      const actual = observationSchema.parse(await merchant.observe());
      result.observations.push(actual);
      const assert = (key                   , matches         ) => {
        if (matches) return;
        field = key;
        throw new Error('Acceptance mismatch');
      };
      assert('evaluationAttempts', actual.evaluationAttempts === actual.evaluationRequests.length);
      assert(
        'evaluationRequests',
        actual.evaluationRequests.every(
          (request) =>
            request.paymentAtRequest === paymentAtEvaluation[workflow] &&
            request.authorizationAttemptsAtRequest === (workflow === 'pre' ? 0 : 1) &&
            request.authorizationOutcome === (workflow === 'pre' ? 'omitted' : 'approved'),
        ),
      );
      assert('paymentType', (actual.paymentType !== null) === actual.evaluationAttempts > 0);
      assert('attemptTimesMs', actual.attemptTimesMs.length === actual.evaluationAttempts);
      if (timing) {
        assert(
          'attemptTimesMs',
          actual.attemptTimesMs.every(
            (time, i, times) =>
              time < timing.deadlineMs &&
              (i === 0 || time - times[i - 1]  >= timing.minRetryDelayMs),
          ),
        );
      }
      for (const key of Object.keys(expected)                         ) {
        assert(key, isDeepStrictEqual(actual[key], expected[key]));
      }
    };
    if (!setup.operation) {
      await check({
        payment: paymentAtEvaluation[workflow],
        fulfillmentAllowed: false,
        authorizationAttempts: workflow === 'pre' ? 0 : 1,
        evaluationAttempts: 0,
        review: 'none',
        captures: workflow === 'post_immediate_capture' ? 1 : 0,
        refunds: 0,
      });
    }
    await scenario.exercise(
      merchant,
      (expected, timing) =>
        check(
          {
            ...(!setup.operation && !setup.transport
              ? { evaluationAttempts: 1, decisionSource: 'kount' }
              : {}),
            ...expected,
          },
          timing,
        ),
      workflow,
    );
  } catch {
    result.status = 'failed';
    result.failure = { stage, ...(field ? { field } : {}) };
  } finally {
    await dispose(adapter, result);
  }
  return result;
}

async function runDeviceScenario(
  factory                ,
  workflow          ,
  scenario                      ,
  mode                                  ,
)                          {
  const result                 = {
    id: `ddc-${scenario}`,
    workflow,
    status: 'passed',
    observations: [],
  };
  let adapter                             ;
  let stage = 'create';
  try {
    adapter = await factory();
    if (!adapter.verifyDeviceCollection) {
      result.status = 'unverified';
      result.reason = 'device_verification_unavailable';
    } else {
      stage = 'exercise';
      Object.assign(
        result,
        assessDeviceCollection(
          scenario,
          await adapter.verifyDeviceCollection(scenario, workflow),
          mode,
        ),
      );
    }
  } catch {
    result.status = 'failed';
    result.failure = { stage };
  } finally {
    await dispose(adapter, result);
  }
  return result;
}

async function dispose(adapter                             , result                ) {
  try {
    await adapter?.dispose();
  } catch {
    result.status = 'failed';
    result.failure ??= { stage: 'dispose' };
  }
}
