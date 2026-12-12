import assert from 'node:assert/strict';
import { factory, read, observeLedger } from './adapter.mjs';
import { runAcceptance } from './suite/runner.js';
import { ReferenceMerchant } from './suite/reference.js';
import { assessDeviceCollection } from './suite/device-collection.js';
const profile = read('profile.json');
const db = {
  order: 1,
  review: 'none',
  operation: 'none',
  source: 'unknown',
  outbox: 'none',
  pickings: [],
};
const ev = (kind, attrs = {}) => ({ kind, order: 1, ...attrs });
const auth = ev('authorize', { ok: true }),
  capture = ev('capture', { ok: true }),
  evaluate = ev('evaluate', {
    auth: 'omitted',
    type: 'NONE',
    ms: 0,
    hasToken: false,
  });
const report = ev('report', { ack: true, effect: 'captured' });
const released = {
  ...db,
  source: 'kount',
  reportTarget: 'captured',
  pickings: [{ state: 'assigned', validationPermitted: true }],
};
const setup = { decision: 'APPROVE', workflow: 'pre', flow: 'pre' };
async function caseRun(events, snapshot = released) {
  const trace = {
    revision: 'control',
    setup,
    steps: [
      { action: ['observe'], events: [], db },
      { action: ['checkout', 'attempt-1'], events },
      { action: ['observe'], events: [], db: snapshot },
    ],
  };
  return (
    await runAcceptance(factory({ revision: 'control' }, [trace]), profile)
  ).results[0];
}
const good = [evaluate, auth, capture, report];
assert.equal((await caseRun(good)).status, 'passed');
for (const [events, field] of [
  [[auth, evaluate, capture, report], 'evaluationRequests'],
  [[auth, capture, report], 'evaluationAttempts'],
  [[...good, capture], 'captures'],
  [good.slice(0, -1), 'reporting'],
]) {
  assert.equal((await caseRun(events)).failure.field, field);
  console.log('detected ledger mutation', field);
}
assert.equal(
  observeLedger([...good, ev('refund')], released).payment,
  'captured',
);
assert.throws(() => observeLedger([{ ...auth, order: 2 }], db));
assert.equal(
  assessDeviceCollection(
    'success',
    { origin: 'reference', status: 'observed', sessions: [] },
    'merchant',
  ).status,
  'unverified',
);
for (const [scenario, key, bad] of [
  ['review-approval', 'fulfillmentAllowed', true],
  ['retry-exhaustion-3', 'evaluationAttempts', 1],
  ['permanent-fallback', 'decisionSource', 'kount'],
  ['ambiguous-post', 'reporting', 'none'],
  ['reporting-restart', 'reporting', 'unknown'],
  ['duplicate-reviewer', 'refunds', 2],
  ['invalid-webhook', 'review', 'approved'],
]) {
  class Broken extends ReferenceMerchant {
    async observe() {
      const x = await super.observe();
      return x.evaluationAttempts ? { ...x, [key]: bad } : x;
    }
  }
  const r = (
    await runAcceptance(() => new Broken(), profile, 'reference')
  ).results.find((x) => x.id === scenario);
  assert.equal(r.status, 'failed');
  assert.equal(r.failure.stage, 'exercise');
  console.log('detected synthetic mutation', scenario, r.failure.field);
}
import { inspect } from './prerequisites.mjs';
const bad = inspect({
  config: {
    environment: 'UAT',
    retries: 4,
    fallback: 'REVIEW',
    evaluate: true,
    dataOnly: true,
  },
  reviewer: { url: 'http://example.test', spki: 'bad' },
  payment: { enabled: false },
  deployment: { registered: false },
});
assert.ok(Object.values(bad).every((x) => x === 'failed'));
console.log('rejected malformed prerequisite fields', Object.keys(bad).length);
