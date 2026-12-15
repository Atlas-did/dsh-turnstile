// Rule self-test for api-scan.js: positive/negative fixtures per rule + guarded compatibility fallbacks.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { API_RULES, scanText, scanPackage, scanApiSurface, lexMasks, maskComments } from '../plugins/turnstile-popup/lib/api-scan.js';
import { apiItem } from '../plugins/turnstile-popup/lib/health.js';
import { doctorFindings, doctorWarnCount } from './lib/doctor-findings.mjs';
import { discoverRuntime } from '../plugins/turnstile-popup/lib/compat.js';

let fail = 0;
const ok = (n, c, d) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (d ? '   ' + d : '')); if (!c) fail++; };
const here = fileURLToPath(new URL('.', import.meta.url));
const repoRoot = join(here, '..');

const fixtures = {
  'tools-definitions': 'const d = ctx.tools.definitions(scope);',
  'session-activities': 'const a = ctx.sessionActivities;',
  'evaluate-state': 'const s = scope.evaluateState(id);',
  'cached-predecessor-title': 'const t = row.cachedPredecessorTitle;',
  'ctx-rewind': 'ctx.rewind();',
  'create-worktree': 'const w = createWorktree(name);',
  'office-render': 'await callTool("office_render", {});',
  'propose-action': 'await propose_action({ x: 1 });',
  'session-panel-indicator': 'set(session.panel.indicator, 1);',
  'web-runtime': 'const w = ctx.webRuntime;',
  'ctx-root': 'const r = ctx.root;',
  'session-query-inspect': 'const s = ctx.sessionQuery.inspectSession(id);',
  'projection-cache-removed': 'const s = ctx.sessionProjectionCache.cachedSnapshot(h);',
  'office-tools-renamed': 'await callTool("office_convert", {});',
  'create-worktree-tool': 'await callTool("create_worktree", {});',
  'working-directory-tool': 'await callTool("working_directory", {});',
  'cordis-inspect-old': 'await callTool("cordis_inspect_query", {});',
  'tool-cordis-host-entry': 'await import("@deepseek-ai/dsh-tool-cordis/host");',
  'office-package-renamed': 'await import("@deepseek-ai/dsh-tool-office");',
  'python-ptc-removal': 'await import("@deepseek-ai/dsh-experimental-ptc-runtime-python");',
  'prepare-continuable': 'function f() { return agent.prepareContinuable(); }',
  'settings-scope-service': 'const s = ctx.settingsScope;',
  'web-ui-settings-service': 'const s = ctx.webUiSettings;',
  'slot-settings-plugins-tab': 'ctx.slots.register({ name: "settings.plugins.tab" }, C);',
  'slot-settings-plugin-item': 'ctx.slots.register({ name: "settings.plugin.item" }, C);',
  'slot-general-item-replace': 'ctx.slots.register({ name: "settings.general.item", id: "x" }, C);',
  'chat-node-removed-props': 'const m = fileMentions(owner);',
  'events-endpoint': 'const EVENTS_ENDPOINT = 1;',
  'ui-primitives-removed-exports': 'const { rankByName } = require("@deepseek-ai/dsh-client-ui-primitives");',
  'react19-removed-api': 'ReactDOM.render(el, root);',
  'removed-client-package': 'require("@deepseek-ai/dsh-client-ui-settings-plugins");',
  'attachment-image-gallery': 'const g = require("@deepseek-ai/dsh-client-ui-attachment").ImageGallery;',
  'session-status-service': 'const s = ctx.uiSession.sessionStatus;',
  'get-anchor-rect': 'const r = props.getAnchorRect;',
};
const ruleIds = new Set(API_RULES.map((r) => r.id));
ok('API_RULES has 30+ rules with unique ids and fixes', API_RULES.length >= 30 && ruleIds.size === API_RULES.length && API_RULES.every((r) => r.description && r.fix && r.pattern && ['code', 'string', 'both'].includes(r.scope)), API_RULES.length + ' rules');
for (const r of API_RULES) {
  const line = fixtures[r.id];
  ok('fixture exists for rule ' + r.id, typeof line === 'string');
  if (typeof line !== 'string') continue;
  const hits = scanText(line + '\n', 'lib/x.js', 'fixture');
  ok('rule ' + r.id + ' hits positive fixture', hits.length === 1 && hits[0].rule === r.id && hits[0].line === 1 && hits[0].guarded === false && Boolean(hits[0].fix), JSON.stringify(hits.map((h) => [h.rule, h.severity, h.guard])));
}
const slashEvent = scanText('const p = "/plugins/events";\n', 'lib/x.js', 'fixture');
ok('events-endpoint also catches /plugins/events string', slashEvent.length === 1 && slashEvent[0].rule === 'events-endpoint');
const allComment = Object.values(fixtures).map((l) => '// ' + l).join('\n') + '\n/* ' + Object.values(fixtures).join('\n') + ' */\n';
ok('comments only produce zero hits for every rule', scanText(allComment, 'lib/c.js', 'fixture').length === 0);
for (const r of API_RULES.filter((x) => x.scope === 'code')) {
  const src = 'const s = ' + JSON.stringify(fixtures[r.id]) + ';\n';
  const hits = scanText(src, 'lib/s.js', 'fixture').filter((h) => h.rule === r.id);
  ok('code-scoped rule ' + r.id + ' ignores string literal', hits.length === 0);
}
const masks = lexMasks('const a = "tools.definitions(scope)"; // ctx.rewind\n');
ok('lexer preserves newlines and aligns masks', masks.code.split('\n').length === 2 && masks.strings.split('\n').length === 2 && masks.full.split('\n').length === 2 && !masks.code.includes('tools.definitions') && masks.strings.includes('tools.definitions') && maskComments('a // x\n').indexOf('//') === -1);
const strOnly = scanText('const s = "tools.definitions(scope)";\n', 'lib/s.js', 'fixture');
ok('string literal does not trigger code rules', strOnly.length === 0, JSON.stringify(strOnly.map((h) => h.rule)));
// Guarded compatibility fallbacks: downgraded to info, never error.
const opsGuard = scanText("if (typeof tools.definitions === 'function')\n  return tools.definitions(scope, toolSet);\n", 'lib/tools-compat.js', 'dsh-ops');
ok('dsh-ops typeof tools.definitions fallback is guarded info', opsGuard.length === 1 && opsGuard[0].guarded === true && opsGuard[0].severity === 'info' && opsGuard[0].guard === 'typeof-or-presence-guard' && opsGuard[0].originalSeverity === 'error', JSON.stringify(opsGuard));
const sameLine = scanText("if (typeof tools.definitions === 'function') tools.definitions(scope);\n", 'lib/x.js', 'p');
ok('same-line typeof guard is guarded', sameLine.length === 1 && sameLine[0].guarded && sameLine[0].severity === 'info');
const aliasGuard = scanText("const defs = tools.definitions;\nif (typeof defs === 'function') {\n  return tools.definitions(scope);\n}\n", 'lib/x.js', 'p');
ok('alias typeof guard is guarded', aliasGuard.length === 1 && aliasGuard[0].guarded && aliasGuard[0].guard === 'typeof-or-presence-guard');
const optChain = scanText('tools.definitions?.(scope);\n', 'lib/x.js', 'p');
ok('optional chaining call is guarded', optChain.length === 1 && optChain[0].guarded && optChain[0].guard === 'optional-chain');
const tryGuard = scanText('try { ctx.rewind(); } catch {}\n', 'lib/x.js', 'p');
ok('try/catch fallback is guarded', tryGuard.length === 1 && tryGuard[0].guarded && tryGuard[0].guard === 'try-catch');
const direct = scanText('ctx.rewind();\n', 'lib/x.js', 'p');
ok('unguarded direct removed API stays error', direct.length === 1 && direct[0].severity === 'error' && direct[0].guarded === false);
const sshInject = scanText('const fork = injectFn.call(ctx, ["sessionActivities"], (scope) => {\n  const service = scope.get?.("sessionActivities");\n  service.registerSource({});\n});\n', 'lib/client.js', 'dsh-ssh');
ok('optional ctx.inject([sessionActivities]) dead path is guarded info', sshInject.length === 2 && sshInject.every((h) => h.guarded && h.severity === 'info' && h.guard === 'optional-inject-dead-path'), JSON.stringify(sshInject.map((h) => [h.line, h.guard, h.severity])));
const injectMultiline = scanText('ctx.inject(\n  ["sessionActivities"],\n  (scope) => {\n    scope.get("sessionActivities");\n  }\n);\n', 'lib/x.js', 'p');
ok('multi-line optional inject is guarded', injectMultiline.length >= 1 && injectMultiline.every((h) => h.guarded && h.guard === 'optional-inject-dead-path'), JSON.stringify(injectMultiline.map((h) => [h.line, h.guard])));
const directActivity = scanText('const a = ctx.sessionActivities;\n', 'lib/x.js', 'p');
ok('unguarded sessionActivities direct use stays error', directActivity.length === 1 && directActivity[0].severity === 'error' && !directActivity[0].guarded);
const safeGet = scanText("var binder = safeGet(ctx, 'settingsScope');\nvar f = ctx.get('webUiSettings');\n", 'lib/x.js', 'p');
ok('safeGet and ctx.get service lookups are guarded', safeGet.length === 2 && safeGet.every((h) => h.guarded && h.guard === 'safe-service-get' && h.severity === 'info'), JSON.stringify(safeGet.map((h) => [h.rule, h.guard])));
const compare = scanText("if (property === 'settingsScope') return binder;\nexports.inject = exports.inject.filter(n => n !== 'settingsScope');\n", 'lib/x.js', 'p');
ok('compat string comparisons are guarded', compare.length === 2 && compare.every((h) => h.guarded && h.guard === 'string-compare'), JSON.stringify(compare.map((h) => [h.line, h.guard])));
const marketSlot = scanText("ctx.slots.register({ name: 'settings.plugin.item' }, C);\n", 'lib/client.js', 'dshmarket');
ok('direct removed slot registration is actionable warn', marketSlot.length === 1 && marketSlot[0].rule === 'slot-settings-plugin-item' && !marketSlot[0].guarded && marketSlot[0].severity === 'warn');
const slotInject = scanText("ctx.slots.inject('settings.plugin.item', function* () {\n  yield ctx.slots.register({ name: 'settings.plugin.item', id: 'x' }, C);\n});\n", 'lib/client.js', 'modlens');
ok('removed slot inside slots.inject dead path is guarded info', slotInject.length === 2 && slotInject.every((h) => h.rule === 'slot-settings-plugin-item' && h.guarded && h.severity === 'info' && h.guard === 'slot-inject-dead-path'), JSON.stringify(slotInject.map((h) => [h.line, h.rule, h.guard, h.severity])));
const slotInjectModern = scanText("ctx.slots.inject('plugins.bundle.config', function* () {\n  yield ctx.slots.register({ name: 'plugins.bundle.config' }, C);\n});\n", 'lib/client.js', 'modlens');
ok('modern slot inject stays unhit', slotInjectModern.length === 0, JSON.stringify(slotInjectModern.map((h) => h.rule)));
const dualAnchor = scanText("React.createElement(HostMenu, {\n  anchor: null,\n  anchorRef: ref,\n  getAnchorRect: () => rect,\n})\n", 'lib/client.js', 'dsh-remote');
ok('getAnchorRect alongside anchorRef is guarded compat', dualAnchor.length === 1 && dualAnchor[0].rule === 'get-anchor-rect' && dualAnchor[0].guarded && dualAnchor[0].severity === 'info' && dualAnchor[0].guard === 'dual-anchor-compat', JSON.stringify(dualAnchor.map((h) => [h.line, h.guard])));
const pointAnchor = scanText("const props = { anchorPoint: { x, y }, getAnchorRect: () => ({}) }\n", 'lib/client.js', 'dsh-remote');
ok('getAnchorRect alongside anchorPoint is guarded compat', pointAnchor.length === 1 && pointAnchor[0].guarded && pointAnchor[0].guard === 'dual-anchor-compat');
const genui = scanText('const m = fileMentions(owner);\nconst r = renderMessageImages({});\n', 'lib/client.js', 'dsh-genui');
ok('chat-node removed props calls are actionable errors', genui.length === 2 && genui.every((h) => h.rule === 'chat-node-removed-props' && h.severity === 'error' && !h.guarded));
const legacyGallery = scanText('try { legacyGallery = require("@deepseek-ai/dsh-client-ui-attachment").ImageGallery } catch {}\n', 'lib/client.js', 'vr');
ok('try/catch removed export fallback is guarded', legacyGallery.length === 1 && legacyGallery[0].rule === 'attachment-image-gallery' && legacyGallery[0].guarded && legacyGallery[0].guard === 'try-catch');
const guardedHealth = apiItem({ hits: [{ rule: 'tools-definitions', api: 'tools.definitions(', severity: 'info', guarded: true, guard: 'typeof-or-presence-guard', file: 'a.js', line: 2 }], scannedPackages: ['p'], runtime: '0.3.0-rc.2' });
ok('health treats guarded-only hits as pass', guardedHealth.level === 'pass' && /guarded/.test(guardedHealth.message) && guardedHealth.guarded === 1 && guardedHealth.actionable === 0, guardedHealth.message);
const badHealth = apiItem({ hits: [{ rule: 'tools-definitions', api: 'tools.definitions(', severity: 'error', guarded: false, file: 'a.js', line: 2, fix: 'fix it' }], scannedPackages: ['p'] });
ok('health fails on actionable API hit', badHealth.level === 'fail' && /命中/.test(badHealth.message));
const guardedOnlyFindings = doctorFindings({ apiHits: [{ rule: 'tools-definitions', severity: 'info', guarded: true, package: 'dsh-ops', file: 'a.js', line: 2, api: 'tools.definitions(' }] });
const actionableFindings = doctorFindings({ apiHits: [{ rule: 'ctx-rewind', severity: 'error', guarded: false, package: 'p', file: 'a.js', line: 2, api: 'ctx.rewind' }] });
ok('doctor findings skip guarded hits and count actionable only', guardedOnlyFindings.length === 0 && actionableFindings.length === 1 && actionableFindings[0].severity === 'error' && doctorWarnCount({ apiHits: [{ guarded: true, severity: 'info' }] }) === 0 && doctorWarnCount({ apiHits: [{ guarded: false, severity: 'error' }] }) === 1);
const tmp = mkdtempSync(join(tmpdir(), 'ts-api-rules-'));
try {
  const pdir = join(tmp, 'profiles', 'p');
  mkdirSync(join(pdir, 'node_modules', 'api-guarded', 'lib'), { recursive: true });
  writeFileSync(join(pdir, 'node_modules', 'api-guarded', 'package.json'), JSON.stringify({ name: 'api-guarded', version: '1.0.0', dsh: { bundle: { patch: './p.yml' } } }));
  writeFileSync(join(pdir, 'node_modules', 'api-guarded', 'lib', 'tools-compat.js'), "export function definitionsOf(tools, scope) {\n  if (typeof tools.definitions === 'function') return tools.definitions(scope);\n  return tools.getAll(scope);\n}\n");
  writeFileSync(join(pdir, 'node_modules', 'api-guarded', 'lib', 'dead.js'), 'ctx.inject(["sessionActivities"], (scope) => { scope.get("sessionActivities"); });\n');
  writeFileSync(join(pdir, 'package.json'), JSON.stringify({ name: 'p', version: '0.0.1', dsh: { profile: { bundles: ['api-guarded'] } } }));
  const runtime = discoverRuntime({ root: repoRoot });
  const api = scanApiSurface(pdir, { root: repoRoot, runtime });
  ok('scanApiSurface separates actionable and guarded hits', api.actionableHits.length === 0 && api.guardedHits.length === 3 && api.hits.length === 3 && api.counts.guarded === 3 && api.counts.error === 0, JSON.stringify(api.counts));
  ok('scanApiSurface guarded hits keep package/file/line/fix', api.guardedHits.every((h) => h.package === 'api-guarded' && h.guarded && h.severity === 'info' && h.file && h.line > 0 && h.fix), JSON.stringify(api.guardedHits.map((h) => [h.file, h.line, h.guard])));
} finally { rmSync(tmp, { recursive: true, force: true }); }
console.log(fail ? 'API_RULES_FAILED ' + fail : 'API_RULES_OK');
process.exitCode = fail ? 1 : 0;
