// 0.3 compatibility + API-surface regression tests (positive and negative fixtures).
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { discoverRuntime, evaluateCompatibility, scanBundles, describeSkip } from '../plugins/turnstile-popup/lib/compat.js';
import { scanText, scanPackage, scanApiSurface } from '../plugins/turnstile-popup/lib/api-scan.js';
import { collectHealth } from '../plugins/turnstile-popup/lib/health-collect.js';

let fail = 0;
const ok = (n, c, d) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (d ? '   ' + d : '')); if (!c) fail++; };
const here = fileURLToPath(new URL('.', import.meta.url));
const repoRoot = join(here, '..');
const discovered = discoverRuntime({ root: repoRoot });
const runtime = discovered.version === '0.3.0-rc.2' && discovered.semver
  ? discovered
  : Object.assign({}, discovered, { version: '0.3.0-rc.2', runtimeDir: discovered.runtimeDir || '', source: discovered.source || 'test-fallback' });
ok('0.3 runtime fixture ready and semver available', runtime.version === '0.3.0-rc.2' && Boolean(runtime.semver), runtime.version + ' / ' + (runtime.runtimeDir || 'fallback (no local 0.3 runtime)'));

const rt = '0.3.0-rc.2';
const semver = runtime.semver;
ok('engines.dsh decides alone (ignores incompatible peers)', evaluateCompatibility({ name: 'a', version: '1.0.0', engines: { dsh: '>=0.3.0-0 <0.4.0-0' }, peerDependencies: { '@deepseek-ai/dsh-x': '>=9' } }, { runtimeVersion: rt, semver }) === null);
const peerIssue = evaluateCompatibility({ name: 'b', version: '1.0.0', peerDependencies: { '@deepseek-ai/dsh-typert-protocol': '>=0.2.0-rc.1 <0.3.0-0' } }, { runtimeVersion: rt, semver });
ok('peers fallback reports unmet requirement', peerIssue && peerIssue.requirements['@deepseek-ai/dsh-typert-protocol'] && !peerIssue.exempted, JSON.stringify(peerIssue && peerIssue.requirements));
ok('includePrerelease matches caret on prerelease runtime', evaluateCompatibility({ name: 'c', version: '1.0.0', peerDependencies: { '@deepseek-ai/dsh-x': '^0.3.0-rc.1' } }, { runtimeVersion: rt, semver }) === null);
ok('workspace:^ peer refers to current runtime', evaluateCompatibility({ name: 'd', version: '1.0.0', peerDependencies: { '@deepseek-ai/dsh-z': 'workspace:^' } }, { runtimeVersion: rt, semver }) === null);
ok('empty engines.dsh is unmet', Boolean(evaluateCompatibility({ name: 'e', version: '1.0.0', engines: { dsh: '' } }, { runtimeVersion: rt, semver })));
const ex = evaluateCompatibility({ name: 'b', version: '1.0.0', peerDependencies: { '@deepseek-ai/dsh-typert-protocol': '>=0.2.0-rc.1 <0.3.0-0' } }, { runtimeVersion: rt, semver, exemptions: { 'b@1.0.0': [rt] } });
ok('exact-version exemption marks issue exempted', ex && ex.exempted === true);

// Cross-check against the real 0.3 host evaluator when available.
if (!runtime.runtimeDir) {
  console.log('skip host evaluator cross-check (no local 0.3 runtime)');
} else
try {
  const boot = await import(pathToFileURL(join(runtime.runtimeDir, 'node_modules', '@deepseek-ai', 'dsh-app-boot', 'lib', 'index.js')).href);
  const hostVer = boot.getDshRuntimeVersion();
  let same = true;
  const fixtures = [
    { name: 'f1', version: '1.0.0', engines: { dsh: '>=0.2.0-alpha.1 <0.3.0-0' } },
    { name: 'f2', version: '1.0.0', peerDependencies: { '@deepseek-ai/dsh-typert-protocol': '>=0.2.0-rc.1 <0.3.0-0' } },
    { name: 'f3', version: '1.0.0', peerDependencies: { '@deepseek-ai/dsh-x': '^0.3.0-rc.1' } },
  ];
  for (const m of fixtures) {
    const a = evaluateCompatibility(m, { runtimeVersion: hostVer, semver });
    const b = boot.evaluatePluginCompatibility(m, {}, hostVer);
    const norm = (x) => x ? JSON.stringify({ r: x.requirements, e: x.exempted }) : 'none';
    if (norm(a) !== norm(b)) same = false;
  }
  ok('matches host evaluatePluginCompatibility on fixtures', same);
} catch (e) { ok('host evaluator cross-check skipped/failed', false, String(e && e.message || e)); }
// API scanner rules: one positive line per rule, plus a comments-only negative control.
const ruleLines = [
  ['tools-definitions', 'const d = ctx.tools.definitions(scope);'],
  ['session-activities', 'ctx.inject(["sessionActivities"], () => {});'],
  ['evaluate-state', 'const s = scope.evaluateState(id);'],
  ['cached-predecessor-title', 'const t = row.cachedPredecessorTitle;'],
  ['ctx-rewind', 'ctx.rewind();'],
  ['create-worktree', 'const w = createWorktree(name);'],
  ['office-render', 'await callTool("office_render", {});'],
  ['propose-action', 'await propose_action({ x: 1 });'],
  ['session-panel-indicator', 'set(session.panel.indicator, 1);'],
  ['web-runtime', 'const w = ctx.webRuntime;'],
];
for (const [id, line] of ruleLines) {
  const hits = scanText(line + '\n', 'lib/x.js', 'fixture');
  ok('rule ' + id + ' hits fixture', hits.length === 1 && hits[0].rule === id && hits[0].line === 1 && Boolean(hits[0].fix), JSON.stringify(hits.map((h) => h.rule)));
}
const commentOnly = scanText('// tools.definitions( and sessionActivities and webRuntime\n/* evaluateState() */\n', 'lib/c.js', 'fixture');
ok('comments do not produce hits', commentOnly.length === 0, JSON.stringify(commentOnly.map((h) => h.rule)));
const hitsMulti = scanText('const a = 1;\nfoo.tools.definitions(x);\nctx.webRuntime;\n', 'lib/m.js', 'fixture');
ok('reports exact file/line/snippet', hitsMulti.length === 2 && hitsMulti[0].line === 2 && hitsMulti[1].line === 3 && hitsMulti[0].file === 'lib/m.js', JSON.stringify(hitsMulti.map((h) => h.line)));

const tmp = mkdtempSync(join(tmpdir(), 'ts-compat-'));
try {
  const pdir = join(tmp, 'profiles', 'p');
  mkdirSync(join(pdir, 'node_modules'), { recursive: true });
  const pkgDir = (name, manifest, files) => {
    const d = join(pdir, 'node_modules', name);
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'package.json'), JSON.stringify(Object.assign({ name, version: '1.0.0' }, manifest)));
    for (const [rel, txt] of Object.entries(files || {})) {
      mkdirSync(join(d, rel, '..'), { recursive: true });
      writeFileSync(join(d, rel), txt);
    }
  };
  pkgDir('good-engines', { engines: { dsh: '>=0.3.0-0 <0.4.0-0' }, dsh: { bundle: { patch: './p.yml' } } });
  pkgDir('bad-peers', { peerDependencies: { '@deepseek-ai/dsh-typert-protocol': '>=0.2.0-rc.1 <0.3.0-0' }, dsh: { bundle: { patch: './p.yml' } } });
  pkgDir('peer-workspace', { peerDependencies: { '@deepseek-ai/dsh-z': 'workspace:^' }, dsh: { bundle: { patch: './p.yml' } } });
  pkgDir('exempted', { engines: { dsh: '>=0.2.0 <0.3.0-0' }, dsh: { bundle: { patch: './p.yml' } } });
  pkgDir('no-bundle', { engines: { dsh: '>=0.3.0-0' } });
  pkgDir('api-bad', { dsh: { bundle: { patch: './p.yml' } } }, { 'lib/a.js': 'export function f(tools){ return tools.definitions(scope); }\n' });
  const bundles = ['good-engines', 'bad-peers', 'peer-workspace', 'exempted', 'no-bundle', 'missing-b', 'api-bad'];
  writeFileSync(join(pdir, 'package.json'), JSON.stringify({ name: 'p', version: '0.0.1', dsh: { profile: { bundles } } }));
  writeFileSync(join(pdir, 'compatibility.json'), JSON.stringify({ 'exempted@1.0.0': ['0.3.0-rc.2'] }));
  const scan = scanBundles(pdir, { root: repoRoot, runtime });
  ok('bundle scan reports only incompatible as engine skip', scan.skipped.join(',') === 'bad-peers', JSON.stringify(scan.skipped));
  ok('exemption/workspace/no-bundle/missing classified accurately',
    scan.rows.find((r) => r.name === 'exempted').exempted === true &&
    scan.rows.find((r) => r.name === 'peer-workspace').basis === 'declared-compatible' &&
    scan.rows.find((r) => r.name === 'no-bundle').basis === 'no-bundle-declaration' &&
    scan.missing.map((r) => r.name).join(',') === 'missing-b',
    JSON.stringify(scan.rows.map((r) => [r.name, r.basis])));
  ok('describeSkip carries requirements', /bad-peers.*dsh-typert-protocol/.test(describeSkip(scan.engineSkipped[0])), describeSkip(scan.engineSkipped[0]));
  const api = scanApiSurface(pdir, { root: repoRoot, runtime, engine: scan });
  ok('api scan hits bad plugin with line and skips engine-denied/excluded', api.hits.some((h) => h.package === 'api-bad' && h.rule === 'tools-definitions' && h.line === 1) && !api.hits.some((h) => h.package === 'bad-peers'));
  const health = collectHealth({ profileDir: pdir, home: join(tmp, 'home'), root: repoRoot, runtime });
  const byId = Object.fromEntries(health.items.map((i) => [i.id, i]));
  ok('health-collect surfaces engine skip and api hit', byId.engines.level === 'warn' && /bad-peers/.test(byId.engines.message) && byId['api-surface'].level === 'fail' && /api-bad/.test(byId['api-surface'].message), JSON.stringify([byId.engines && byId.engines.message, byId['api-surface'] && byId['api-surface'].message]).slice(0, 200));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
console.log(fail ? 'COMPAT_API_FAILED ' + fail : 'COMPAT_API_OK');
process.exitCode = fail ? 1 : 0;
