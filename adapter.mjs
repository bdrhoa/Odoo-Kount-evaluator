import { isDeepStrictEqual as same } from 'node:util';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
export const baseline = '459ea5c075adfb92010c90bdf962061ccc976772';
export const read = (f) => JSON.parse(readFileSync(f, 'utf8'));
export function missing(e) {
  return (
    e.revision === baseline &&
    !Object.keys(e.matches).length &&
    e.sessions.length === 2 &&
    e.sessions.every(
      (x) =>
        x.direct &&
        !x.initialMarkup &&
        !x.markup &&
        !x.hits.length &&
        !x.external.includes('provider'),
    ) &&
    !e.final.modules &&
    !e.final.settings
  );
}
// Fold chronological provider-boundary records. Never infer a provider effect from a sale state.
export function observeLedger(events, db) {
  let payment = 'none',
    authorizationAttempts = 0,
    captures = 0,
    refunds = 0,
    tokenRefreshes = 0,
    operationAttempts = 0;
  let latest,
    reporting = db.outbox,
    evals = [],
    times = [];
  for (const e of events) {
    if (e.order !== db.order) throw Error('uncorrelated event');
    switch (e.kind) {
      case 'authorize':
        authorizationAttempts++;
        if (e.ok) payment = 'authorized';
        break;
      case 'capture':
        if (e.ok) {
          captures++;
          payment = 'captured';
        }
        break;
      case 'void':
        if (e.ok) payment = 'canceled';
        break;
      case 'refund':
        refunds++;
        break;
      case 'refund-confirmed':
        if (!refunds) throw Error();
        payment = 'refunded';
        break;
      case 'refresh':
        tokenRefreshes++;
        break;
      case 'operation':
        operationAttempts++;
        break;
      case 'report':
        if (e.ack && e.effect === payment && e.effect === db.reportTarget)
          reporting = 'confirmed';
        break;
      case 'evaluate':
        latest = e;
        times.push(e.ms);
        evals.push({
          paymentAtRequest: payment,
          authorizationAttemptsAtRequest: authorizationAttempts,
          authorizationOutcome: e.auth,
        });
        break;
      default:
        throw Error('unknown event');
    }
  }
  if (
    db.outbox === 'confirmed' ||
    !Number.isInteger(db.order) ||
    !Array.isArray(db.pickings)
  )
    throw Error();
  if (
    db.pickings.some(
      (p) => p.state !== 'done' && typeof p.validationPermitted !== 'boolean',
    )
  )
    throw Error();
  const fulfillmentAllowed = db.pickings.some(
    (p) => p.state === 'done' || p.validationPermitted === true,
  );
  return {
    payment,
    authorizationAttempts,
    captures,
    refunds,
    tokenRefreshes,
    operationAttempts,
    reporting,
    evaluationRequests: evals,
    evaluationAttempts: evals.length,
    attemptTimesMs: times,
    fulfillmentAllowed,
    review: db.review,
    decisionSource: db.source,
    operationOutcome: db.operation,
    deviceSessionId: latest?.device ?? null,
    paymentType: latest?.type ?? null,
    paymentTokenPresent: latest?.hasToken ?? false,
  };
}
// An offline trace is evaluator-owned, one fresh DB per scenario. Enforce the exact action order.
export function factory(evidence, traces = [], reasons = [], schedule = []) {
  return () => {
    const expected = schedule.shift();
    let order,
      trace,
      pos = 0,
      events = [],
      reason = null;
    const stop = (r) => {
      reason = r;
      throw Error(r);
    };
    function step(action, ...args) {
      const s = trace?.steps[pos++];
      if (!s) return stop('missing_record');
      if (!same(s.action, [action, ...args])) throw Error('action mismatch');
      events.push(...s.events);
      return s;
    }
    return {
      async setup(input) {
        trace = traces.find(
          (t) =>
            (!expected || t.id === expected.id) &&
            !t.used &&
            same(t.setup, input) &&
            t.revision === evidence.revision,
        );
        if (!trace)
          return stop(
            input.operation
              ? 'no_isolated_operation_binding'
              : 'payment_initiation_excluded',
          );
        trace.used = true;
      },
      async checkout(id) {
        step('checkout', id);
      },
      async reviewer(decision, id, variant = 'valid') {
        step('reviewer', decision, id, variant);
      },
      async restart() {
        const s = step('restart');
        if (
          !s.beforePid ||
          !s.afterPid ||
          s.beforePid === s.afterPid ||
          !s.sameDatabase
        )
          throw Error();
      },
      async recover() {
        step('recover');
      },
      async executeOperation(op, { attemptId }) {
        step('operation', op, attemptId);
      },
      async observe() {
        const s = step('observe');
        order ??= s.db.order;
        if (order !== s.db.order) throw Error();
        return observeLedger(events, s.db);
      },
      async verifyDeviceCollection(which) {
        if (missing(evidence)) return { status: 'not_implemented' };
        return { status: which === 'success' ? 'blocked' : 'unverified' };
      },
      async dispose() {
        reasons.push(reason);
        if (trace && !reason && pos !== trace.steps.length) throw Error();
      },
    };
  };
}
// One immutable preflight per suite process. Only the browser checks share it.
export function collect(app, modules = []) {
  const cwd = fileURLToPath(new URL('.', import.meta.url));
  const log = execFileSync('python3', ['lab.py', app, ...modules], {
    cwd,
    timeout: 900000,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const file = log.split('\n').find((x) => /^audit[a-f0-9]{16}\.json$/.test(x));
  if (!file) throw Error('missing preflight');
  return read(cwd + file);
}
let session;
export function createAdapter() {
  session ??= factory(
    process.env.ODOO_EVIDENCE
      ? read(process.env.ODOO_EVIDENCE)
      : collect(process.env.ODOO_APP),
  );
  return session();
}
