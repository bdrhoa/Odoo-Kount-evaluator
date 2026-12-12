// Compare independently acquired, sanitized settings and registration snapshots.
// These consistency tests cannot attest to deployment, key ownership or delivery.
import { isDeepStrictEqual as same } from 'node:util';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const targets = {
  SANDBOX: [
    'https://login-uat.equifax.com/as/token',
    'https://api-sandbox.kount.com/commerce/v2/orders',
    'TEST',
  ],
  PRODUCTION: [
    'https://login.equifax.com/as/token',
    'https://api.kount.com/commerce/v2/orders',
    'PROD',
  ],
};
export function inspect(x) {
  const checks = {};
  function check(key, v) {
    checks[key] = v ? 'passed' : 'failed';
  }
  const c = x.config;
  if (c) {
    check(
      'targets',
      Object.hasOwn(targets, c.environment) &&
        same(targets[c.environment], c.observed),
    );
    check('defaults', same(c.unset, ['SANDBOX', 2, 'APPROVE']));
    check(
      'bounded',
      Number.isInteger(c.retries) &&
        c.retries >= 0 &&
        c.retries <= 3 &&
        ['APPROVE', 'DECLINE'].includes(c.fallback),
    );
    check('inquiry', c.evaluate === true && c.dataOnly === false);
    check(
      'isolation',
      c.invalidRejected === true &&
        c.sharedToken === false &&
        c.browserSecrets === false,
    );
  } else checks.config = 'unverified';
  for (const kind of ['reviewer', 'payment']) {
    const w = x[kind];
    if (!w) {
      checks[kind] = 'unverified';
      continue;
    }
    if (kind === 'payment' && w.demoOnly === true) {
      checks.payment = 'skipped';
      continue;
    }
    let https = false;
    try {
      let u = new URL(w.url);
      https =
        u.protocol === 'https:' &&
        !u.username &&
        !u.password &&
        !u.search &&
        !u.hash;
    } catch {}
    check(
      kind + 'Endpoint',
      https &&
        w.url === w.registered &&
        w.enabled === true &&
        w.account &&
        w.account === w.expectedAccount &&
        w.environment === c?.environment &&
        !!w.owner,
    );
    check(
      kind + 'Events',
      !!w.required?.length &&
        w.required.every((e) => w.subscriptions?.includes(e)),
    );
    if (kind === 'reviewer') {
      check('key', /^[a-f0-9]{64}$/.test(w.spki) && w.spki === w.portalSpki);
      check('settingsScreen', w.readOnlyUrl === w.url);
    } else
      check(
        'signing',
        w.verificationConfigured === true && !!w.storageLocation,
      );
  }
  const d = x.deployment;
  if (d) {
    check(
      'revision',
      /^[a-f0-9]{7,64}$/.test(d.revision) &&
        d.revision === d.expected &&
        d.survives === true,
    );
    check(
      'cron',
      d.registered === true &&
        d.next === true &&
        !!d.owner &&
        [d.lastAge, d.oldestPending, d.maxAge, d.maxPending].every(
          (v) => Number.isFinite(v) && v >= 0,
        ) &&
        d.lastAge <= d.maxAge &&
        d.oldestPending <= d.maxPending,
    );
  } else checks.deployment = 'unverified';
  return checks;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const result = inspect(JSON.parse(readFileSync(process.argv[2])));
  console.log(JSON.stringify(result, null, 2));
  if (Object.values(result).some((v) => ['failed', 'unverified'].includes(v)))
    process.exitCode = 1;
}
