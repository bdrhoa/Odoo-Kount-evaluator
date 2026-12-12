import { factory, read, baseline, collect } from './adapter.mjs';
import { runAcceptance } from './suite/runner.js';
import { isDeepStrictEqual as same } from 'node:util';
const [file, profile = 'profile.json', records] = process.argv.slice(2);
import { acceptanceProfile } from './suite/profile.js';
const discovery = read(profile);
if (
  !acceptanceProfile.safeParse(discovery).success ||
  discovery.discovery !== 'confirmed'
) {
  console.log(
    JSON.stringify(
      await runAcceptance(
        () => {
          throw Error();
        },
        discovery,
        'merchant',
      ),
    ),
  );
  process.exit(1);
}
const e =
    file === '--run'
      ? collect(
          process.env.ODOO_APP,
          (process.env.ODOO_MODULES || '').split(',').filter(Boolean),
        )
      : read(file),
  reasons = [];

const recordings = records ? read(records) : [];
const schedule = records
  ? (await runAcceptance(factory(e), discovery, 'merchant')).results.filter(
      (r) => r.status !== 'skipped',
    )
  : [];
if (
  recordings.some((t) => Object.hasOwn(t, 'used') || !t.id || !t.store) ||
  new Set(recordings.map((t) => t.store)).size !== recordings.length
)
  throw Error('Require distinct fixture store IDs');
const report = await runAcceptance(
  factory(e, recordings, reasons, schedule),
  discovery,
  'merchant',
);
if (recordings.some((x) => !x.used))
  throw Error('Unused trace. Verify revision, scenario order and profile.');

const results = structuredClone(report.results);
for (const row of results) {
  if (row.status === 'skipped') continue;
  const reason = reasons.shift();
  if (reason && row.status === 'failed' && !row.failure.field) {
    row.status = 'blocked';
    row.reason = reason;
    delete row.failure;
  }
}
if (reasons.length) throw Error();
const checks = [];
function add(id, status, reason) {
  checks.push({ id, status, reason });
}
function test(id, ok) {
  add(id, ok ? 'passed' : 'failed');
}
const demo = e.before.providers.find((p) => p[0] === 'demo');
test(
  'manual-demo',
  same(demo, ['demo', 'test', true, false, false]) &&
    same(e.before.modes, [
      ['custom', 'cash_on_delivery', true],
      ['demo', null, true],
    ]) &&
    e.before.providers.length === 2 &&
    e.before.codcarriers === 0,
);
for (const member of [false, true]) {
  const s = e.sessions.find((s) => s.member === member);
  test(
    member ? 'member' : 'guest',
    s?.direct &&
      s.blocked.length === 0 &&
      e.carts.some(
        ([line, , state, total]) =>
          line === s.line && state === 'draft' && total === 15.6,
      ),
  );
}
test('separate-orders', new Set(e.carts.map((x) => x[1])).size === 2);
test('durable-after-restart', same(e.carts, e.restart));
test(
  'no-premature-payment-or-picking',
  [e.before, e.after, e.final].every((x) => !x.transactions && !x.pickings),
);
add(
  'payment-webhook',
  checks[0].status === 'passed' ? 'skipped' : 'blocked',
  'Demo processes locally. Rediscover changed provider configuration.',
);
for (const id of [
  'environment-auth-and-settings',
  'reviewer-endpoint-and-key',
  'decision-and-fulfillment-gate',
  'retry-fallback-configuration',
  'durable-reconciliation-worker',
]) {
  add(
    id,
    e.revision === baseline && !Object.keys(e.matches).length
      ? 'failed'
      : 'unverified',
    e.revision === baseline
      ? 'Absent in pinned source. See discovery.md.'
      : 'Requires new source and runtime evidence',
  );
}
for (const id of [
  'deployed-revision-trigger-and-backlog',
  'portal-registration',
  'sandbox-business-delivery',
  'browser-to-sandbox-device',
])
  add(id, 'blocked', 'outside authorization');
for (const id of [
  'race-and-crash-barriers',
  'identity-and-payload-coverage',
  'portal-payment',
  'partial-and-conflicting-refunds',
  'signature-and-key-formats',
])
  add(id, 'unverified', 'needs independent fixture');
const tally = (rows) =>
  Object.fromEntries(
    ['passed', 'failed', 'skipped', 'blocked', 'unverified'].map((k) => [
      k,
      rows.filter((x) => x.status === k).length,
    ]),
  );
console.log(
  JSON.stringify(
    {
      revision: e.revision,
      project: e.project,
      profile: discovery,
      signals: e.signals,
      mode: records ? 'offline trace replay' : 'checkout before submission',
      discovery: report.discovery,
      counts: tally(results),
      additional: tally(checks),
      checks,
      results,
      raw: report,
    },
    null,
    2,
  ),
);
if (
  report.status !== 'passed' ||
  checks.some((x) => !['passed', 'skipped'].includes(x.status))
)
  process.exitCode = 1;
