# Independent Odoo Kount evaluation · baseline

**No integration demonstrated.** This is a negative control for a later implementation. It cannot establish how well the MCP guides an implementer. Both source checkouts stayed clean. See [provenance](provenance.txt), [source trace](discovery.md), [pre profile](profile.json), [alternative profile](alternative.json), [browser and SQL evidence](audit258d8357a2222904.json), [report](report.json) and [controls](controls.txt).

| Evidence | Passed | Failed | Skipped | Blocked | Unverified |
|---|---:|---:|---:|---:|---:|
| MCP v2 merchant, pre target | 0 | 3 | 70 | 32 | 0 |
| Additional Odoo and readiness checks | 6 | 5 | 1 | 4 | 5 |
| Synthetic reference only, all workflows | 104 | 0 | 1 | 0 | 0 |

Each row counts checks once. No partial credit. A pass requires the specified evidence, a failure is a demonstrated mismatch or missing required implementation, a skip is inapplicable, a block lacks permission or a prerequisite, and unverified means insufficient evidence. Only a complete applicable pass permits acceptance. No percentage or overall MCP quality score is justified. The alternate delayed profile gives the same counts against the same observations. Do not add these together.

- Two independent Chromium contexts navigated to the Demo form and revisited /shop/payment. Their browser line IDs joined to separate $15.60 draft sales. Restart preserved both. PostgreSQL showed zero transactions and pickings at all three snapshots. This establishes pre-submit behavior only.
- The three DDC failures represent a single absent implementation across the success, missing and failed cases. There was no SDK to inject faults into. No customer identity, session value or Sandbox attachment was verified. Five additional failures are pinned source findings. They do not imply attempted network calls. Runtime name scans are discovery aids only.
- 27 shared exercises require payment-related actions excluded from this run. Five operation faults lack an isolated Kount operation in this merchant. The untouched runner labels thrown adapter exceptions failed. score.mjs keeps raw results and reclassifies only explicit prerequisite stops without a mismatched observation field. New source findings default to unverified. The two excluded workflow types account for 70 skips. Demo has no payment webhook to provision.
- Synthetic reference results, four ledger mutations, seven broken reference behaviors and malformed prerequisite tests are harness controls only. No deployed or live run occurred. The adapter cannot submit payment, simulate a paid shopper, send reviewer callbacks or establish successful Sandbox collection. Its payment portion replays independent records. A full end-to-end payment driver and collection of those records remain outstanding.

## Repeat on the Mac

Run from this directory with Docker Desktop, the exact two cached images in provenance.txt, Python 3, Node and cached Chromium. Versions used are in provenance.txt. The MCP package declares Node >=26.13.0 <27. This external copy ran on 26.3.0 with type stripping and its own locked dependencies. No MCP build was run. For a fresh copy install dependencies with npm ci --ignore-scripts and, if needed, npx playwright install chromium before running offline. Do not run the store's payment test commands.

```sh
cd /Users/brad/Dropbox/Documents/src/kount/Odoo/Odoo-Kount-evaluator
umask 077
shasum -a 256 -c SHA256SUMS
export ODOO_APP=/Users/brad/Dropbox/Documents/src/kount/Odoo/Odoo
python3 verify.py "$ODOO_APP"
node controls.mjs
node suite/cli.js --reference > "$(mktemp ./reference-XXXXXX)"
node score.mjs audit258d8357a2222904.json profile.json > "$(mktemp ./replay-XXXXXX)"
node score.mjs --run profile.json > "$(mktemp ./run-XXXXXX)"
```

Expect exit 1 from score for incomplete or failed acceptance. Inspect the JSON. An empty output or process error is a blocked run, never a pass. For the alternative use alternative.json. To reproduce raw results set ODOO_EVIDENCE to the absolute audit JSON path and run node suite/cli.js --adapter "$PWD/adapter.mjs" --profile profile.json. A new run adds uniquely named evidence outside both checkouts.

### Candidate revision

1. Point ODOO_APP at the clean candidate Git root. Review its committed install, configuration, payment providers, checkout routes, cron and exposed interfaces against discovery.md. Choose a separate reviewed profile per actual strategy. Use unresolved.json until timing is known. The schema validates shape only. Changes to Compose, image pins, store setup, extra dependencies or payment form require an independently reviewed new harness revision. Never patch the frozen copy.
2. For a compatible new tracked add-on set ODOO_MODULES to its technical directory name or comma-separated names and run the last command above. Installation is explicit and verified in ir_module_module. This can mask a missing deployment installation step. Check candidate deployment separately. The lab archives committed addons, scripts, config and Compose, uses random passwords and a fresh random project and volumes, refuses Compose drift, disables pulls, keeps web and db on an internal network, and publishes only a fixed-destination relay on random loopback. Browser routing blocks external origins and transaction paths. A seeded base URL can still refer to localhost:8069. Never follow it outside the guarded context. The runner stops before submission, restarts web, queries PostgreSQL and tears down its own volumes in finally. Check the exact printed project after interruption with docker ps -a and docker volume ls filtered by label com.docker.compose.project=<project>. Never use a global prune. Use normal Python without -O.
3. Compare files under signals, runtime matches, installed modules and SQL with source. Confirm effective defaults and invalid values, credential isolation, read-only webhook display, recovery registration and independent delivery. The optional command node prerequisites.mjs snapshot.json checks sanitized comparisons. Its field names and predicates are in prerequisites.mjs. Collect both sides independently. A consistent snapshot does not establish provenance. Keep deployment and Sandbox findings in separate dated reports with revision and environment.
4. For a separately authorized full exercise, build external bindings to the candidate's actual configuration, reviewer format, operation entry points, durable tables, warehouse permission probe and controlled provider boundaries. No such Kount interfaces exist in this baseline. Use [the recording guide](recording.md). The supplied runner will never authorize a live run.

### Reproducibility

suite contains the six unchanged TypeScript files and JS generated using Node stripTypeScriptTypes in strip mode, with the upstream license. plan.mjs extracts only the ordered actions and setups from a separate reference run. No reference observations score the store. The manifest covers evaluator sources, lockfile, suite and retained evidence. Installed dependencies are excluded. The final run log records teardown. A preliminary attempt without the relay could not publish the internal port. Subsequent isolated runs succeeded. No existing POC volumes were reused.

The original README and checksum manifest are preserved in `pre-move-freeze.zip`. Relocation left the evaluator code, suite and evidence unchanged.
