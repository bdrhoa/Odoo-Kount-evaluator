#!/usr/bin/env node
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFile, writeFile } from 'node:fs/promises';
import { runAcceptance } from './runner.js';
import { ReferenceMerchant, referenceProfile } from './reference.js';
                                                    

/** Explicit adapter loading executes trusted local code, never a remote URL. */
async function main()                {
  const args = process.argv.slice(2);
  const reference = args[0] === '--reference';
  const custom = args[0] === '--adapter' && args[1] && !args[1].startsWith('-');
  const options = new Map                ();
  if (!reference && !custom) throw new Error('usage');
  for (let i = reference ? 1 : 2; i < args.length; i += 2) {
    const flag = args[i] ;
    const value = args[i + 1];
    if (
      (flag !== '--output' && (flag !== '--profile' || reference)) ||
      !value ||
      value.startsWith('-') ||
      options.has(flag)
    )
      throw new Error('usage');
    options.set(flag, value);
  }
  let factory                 = () => new ReferenceMerchant();
  let profile          = reference ? referenceProfile : undefined;
  if (custom) {
    const adapterPath = args[1] ;
    // Defer loading adapter code until discovery passes.
    factory = async () => {
      const module = (await import(pathToFileURL(resolve(adapterPath)).href))     
                                       
       ;
      if (typeof module.createAdapter !== 'function') throw new Error('adapter');
      return module.createAdapter();
    };
    const profilePath = options.get('--profile');
    if (profilePath) profile = JSON.parse(await readFile(resolve(profilePath), 'utf8'))           ;
  }
  const report = {
    ...(await runAcceptance(factory, profile, reference ? 'reference' : 'merchant')),
    mode: reference ? 'reference_only' : 'merchant_adapter',
  };
  const json = JSON.stringify(report, null, 2) + '\n';
  const output = options.get('--output');
  if (output) await writeFile(resolve(output), json, { flag: 'wx', mode: 0o600 });
  process.stdout.write(json);
  if (report.status !== 'passed') process.exitCode = 1;
}
main().catch(() => {
  process.stderr.write(
    'Acceptance runner failed. Usage: --reference | --adapter <trusted-local-module> --profile <discovery.json> [--output <new-file>]. Adapter errors and existing output files are not exposed or overwritten.\n',
  );
  process.exitCode = 1;
});
