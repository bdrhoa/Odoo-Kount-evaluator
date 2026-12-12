// Extract action order only. No reference observations enter the merchant inputs.
import { runAcceptance } from './suite/runner.js';
import { ReferenceMerchant } from './suite/reference.js';
import { read } from './adapter.mjs';
const entries = [];
const r = await runAcceptance(
  () => {
    const entry = { revision: null, store: null, steps: [] };
    const model = new ReferenceMerchant();
    return new Proxy(model, {
      get(target, key) {
        if (typeof target[key] !== 'function') return target[key];
        return async (...args) => {
          if (key === 'setup') {
            entry.setup = structuredClone(args[0]);
            entries.push(entry);
          } else if (entry.setup && key !== 'dispose') {
            const a = structuredClone(args);
            if (key === 'reviewer') a[2] ??= 'valid';
            if (key === 'executeOperation') a[1] = a[1].attemptId;
            entry.steps.push({
              action: [key === 'executeOperation' ? 'operation' : key, ...a],
              events: [],
              ...(key === 'observe' ? { db: null } : {}),
            });
          }
          return target[key](...args);
        };
      },
    });
  },
  read(process.argv[2] ?? 'profile.json'),
  'reference',
);
if (r.status !== 'passed') throw Error('plan blocked');
const rows = r.results.filter(
  (x) => x.status === 'passed' && !x.id.startsWith('ddc-'),
);
if (rows.length !== entries.length) throw Error('different scenario count');
console.log(
  JSON.stringify(
    rows.map((r, i) => ({ id: r.id, ...entries[i] })),
    null,
    2,
  ),
);
