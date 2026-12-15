// engines.dsh / dsh peer coverage for a profile: which bundled plugins will the host skip?
// A bundle loads only if its manifest requirements match the running DSH version (engines.dsh decides
// alone, else @deepseek-ai/dsh* peers; includePrerelease), or if compatibility.json exempts that exact version.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, requireProfile } from './config.mjs';
import { emitJson, wantsJson, silenceWhenJson } from './json-out.mjs';
import { runtimeVersion, runtimeInfo, scanBundles, describeSkip } from './version.mjs';
import { coverageOf } from './lib/engine-coverage.mjs';

silenceWhenJson();
const arg = process.argv[2] || '';
const resolved = arg && !/[\\/]/.test(arg) && !existsSync(join(arg, 'package.json'))
  ? join(process.env.DSH_HOME || '', 'profiles', arg)
  : (arg || (process.env.DSH_HOME || '') + '/profiles/desktop');
const dir = requireProfile(resolved, 'node tools/engines.mjs <profileDir|profileName>');
const argRuntime = process.argv[3] || '';
const scan = scanBundles(dir, { root: ROOT, runtime: runtimeInfo, runtimeVersion: argRuntime || undefined });
const runtime = scan.runtime;
const rows = scan.rows;
const skipped = scan.engineSkipped;
const exempted = rows.filter((r) => r.exempted);
const engineFindings = skipped.map((r) => ({
  severity: 'error',
  plugin: r.name + '@' + r.version,
  resource: r.engine || JSON.stringify(r.requirements || {}),
  message: 'declared dsh requirements exclude the running runtime: the loader will SKIP this bundle silently',
  evidence: { file: 'node_modules/' + r.name + '/package.json', requirements: r.requirements || null },
  fix: { kind: 'update-or-exempt', snippet: 'upgrade the plugin, or grant an exact-version exemption for ' + r.name + '@' + r.version + ' on ' + runtime },
}));
const coverage = coverageOf({ rows, runtime });
if (wantsJson()) {
  emitJson('engines', engineFindings, skipped.length ? 5 : 0, { coverage });
} else {
  if (!runtime) console.error('NOTE: runtime version unknown (set DSH_VERSION / DSH_RUNTIME_DIR or provide runtime-dsh03) - no bundle was evaluated against engines.dsh.');
  console.log(JSON.stringify({
    profile: dir, runtime, runtimeSource: scan.runtimeSource,
    skipped: skipped.map(describeSkip),
    bases: rows.reduce((acc, r) => { const k = r.basis || 'unknown'; acc[k] = (acc[k] || 0) + 1; return acc; }, {}),
    missing: scan.missing.map((r) => r.name),
    otherSkipped: scan.skippedBundles.filter((r) => !r.engineSkipped && !r.missing).map((r) => r.name + ': ' + r.skipReason),
    coverage,
    exempted: exempted.map((r) => r.name + '@' + r.version),
    ok: skipped.length === 0,
    evaluated: Boolean(runtime),
  }, null, 2));
}
process.exitCode = skipped.length ? 5 : 0;
