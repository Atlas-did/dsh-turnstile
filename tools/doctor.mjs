#!/usr/bin/env node
// tools/doctor.mjs — one command, the whole picture of a DSH profile.
// usage: node tools/doctor.mjs <profileName> [--home <DSH_HOME>] [--budget <bytes>]
//        node tools/doctor.mjs --dir <profileDir>
import { describeStateDir, resolveStateDir } from './lib/state-root.mjs';
import { doctorFindings } from './lib/doctor-findings.mjs';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, readdirSync, realpathSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { createRequire } from 'node:module';
import { ROOT as root, DSH_BIN, DSH_HOME, loadYaml } from './config.mjs';
import { scanUi } from './lib/ui-scan.mjs';
import { runtimeVersion, runtimeInfo, scanBundles, describeSkip } from './version.mjs';
import { scanApiSurface, formatHit } from '../plugins/turnstile-popup/lib/api-scan.js';
import { patchFiles } from './lib/patch-files.mjs';
import { collectHealth } from '../plugins/turnstile-popup/lib/health-collect.js';
import { issuesFromHealth, issuesFromFindings, groupIssues, issueDetail } from '../plugins/turnstile-popup/lib/health-issues.js';
// 缺依赖时不能顶层崩（外部审查：那会让「环境问题」冒充 verdict:fail + 一行文件路径）
let yaml, schema;
try {
  ({ yaml, schema } = loadYaml());
} catch (e) {
  const missing = e && e.code === 'MISSING_DEPENDENCY';
  const msg = '缺少依赖 ' + ((e && e.dependency) || 'js-yaml') + '：在仓库根跑 `npm install`（离线可 `npm install --offline`）。这是环境问题，不是插件有问题。';
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({
      profile: process.argv.slice(2).find((a) => !a.startsWith('--')) || '',
      verdict: 'unknown', skipped: true, skipReason: missing ? 'missing-dependency' : 'load-error',
      summary: msg, findings: [],
      next: [{ label: '装依赖后重试', command: 'npm install', mutating: false, reason: '缺依赖' }],
    }, null, 2));
    process.exit(3);
  }
  console.error(msg);
  process.exit(3);
}
const jsType = new yaml.Type('tag:yaml.org,2002:js', { kind: 'scalar', construct: (d) => String(d) });

const argv = process.argv.slice(2);
// --json 时先静音所有人类可读输出，最后只打一份 JSON（agent 读的），避免文本+JSON 混排
const jsonMode = process.argv.includes('--json');
const realLog = console.log.bind(console);
if (jsonMode) console.log = function () {};
let profileName = null, home = process.env.DSH_HOME || null, dir = null, budget = Number(process.env.DSH_BUDGET_LIMIT || 4194304);
let noDump = process.env.TS_NO_DUMP === '1';
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--home') home = argv[++i];
  else if (argv[i] === '--dir') dir = argv[++i];
  else if (argv[i] === '--budget') budget = Number(argv[++i]);
  else if (argv[i] === '--no-dump') noDump = true;
  else if (!profileName) profileName = argv[i];
}
// B9: a path given positionally means the same thing as --dir (preflight/manage accept paths,
// so doctor rejecting one was an inconsistency, not a policy).
if (!dir && profileName && /[\\/]/.test(profileName) && existsSync(profileName)) dir = profileName;
if (dir) { profileName = dir.split(/[\\/]/).pop(); home = dirname(dirname(dir)); }
// 给了 --dir / 位置路径就直接用它，别再拼 <home>/profiles/<name>（否则传目录必挂）
if (!profileName) { console.error('usage: node tools/doctor.mjs <profileName> [--home <DSH_HOME>]'); process.exit(2); }
if (!home) home = join(root, 'home');
const profileDir = dir || join(home, 'profiles', profileName);
const bar = (t) => '\n== ' + t + ' ' + '='.repeat(Math.max(0, 62 - t.length));
console.log('doctor · ' + profileName + '  (' + profileDir + ')');
if (!existsSync(profileDir)) { console.error('profile not found: ' + profileDir); process.exit(2); }
const pj = JSON.parse(readFileSync(join(profileDir, 'package.json'), 'utf8'));
const deps = Object.keys(pj.dependencies || {});
const bundles = pj.dsh?.profile?.bundles || [];
let dumpText = '';
if (!noDump && DSH_BIN) {
  try {
    dumpText = execFileSync(process.execPath, [DSH_BIN, profileName, '--dump-config'],
      { env: { ...process.env, DSH_HOME: home }, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
  } catch (e) { dumpText = ''; }
}
let rows = [];
try { rows = yaml.load(dumpText, { schema }) || []; } catch (e) { rows = []; }
const dumpBytes = Buffer.byteLength(dumpText);
// B10: a failed composition is UNKNOWN, not zero bytes - reporting 0% of budget reads as healthy.
if (!dumpBytes) {
  console.log('   bundles ' + bundles.length + '   deps ' + deps.length + '   composed unknown (no --dump-config; set DSH_BIN)');
} else {
  console.log('   bundles ' + bundles.length + '   deps ' + deps.length + '   composed ' + dumpBytes + ' B = ' + (100 * dumpBytes / budget).toFixed(1) + '% of ' + budget);
}
console.log(bar('已停用'));
const patchPath = join(profileDir, 'cordis.patch.yml');
const patchText = existsSync(patchPath) ? readFileSync(patchPath, 'utf8') : '';
const userOff = [...patchText.matchAll(/- id:\s*([\w.@/-]+)[\s\S]{0,80}?disabled:\s*true/g)].map(m => m[1]);
const allOff = rows.filter(r => r && r.disabled === true).map(r => r.id);
console.log('   你手动停用的: ' + (userOff.length ? userOff.join(', ') : '(无)'));
console.log('   dump 里 disabled 行合计: ' + allOff.length + '（含 bundle 自带的默认停用）');
console.log(bar('闸门账本'));
const histPath = join(root, 'state/gate-history.json');
if (existsSync(histPath)) {
  const h = JSON.parse(readFileSync(histPath, 'utf8'));
  const runs = h.runs || [];
  const realDir = (() => { try { return realpathSync.native(profileDir).split(String.fromCharCode(92)).join('/').toLowerCase(); } catch { return profileDir.split(String.fromCharCode(92)).join('/').toLowerCase(); } })();
  const mine = runs.filter(r => {
    const rp = String(r.profile || '');
    if (!rp) return false;
    let norm = rp;
    try { norm = realpathSync.native(rp); } catch { /* keep */ }
    norm = norm.split(String.fromCharCode(92)).join('/').toLowerCase();
    return norm === realDir;
  });
  const last = mine[mine.length - 1];
  console.log('   总运行 ' + runs.length + '，本 profile ' + mine.length + '，决策 ' + (h.decisions || []).length);
  if (last) console.log('   最近一次: ' + last.at + '  ' + last.result + '  (' + (last.checks || []).filter(c => c.ok).length + '/' + (last.checks || []).length + ' 通过)');
  else console.log('   本 profile 还没有闸门记录');
} else console.log('   (没有 state/gate-history.json)');
console.log(bar('模型路由'));
const routes = [];
for (const r of rows) {
  const c = r.config || {};
  if (Array.isArray(c.models) && c.models.length) routes.push({ route: r.id, baseURL: c.baseURL || '(default)', models: c.models.map(m => m.id || m).filter(Boolean) });
  if (c.providers && typeof c.providers === 'object') for (const [pid, pv] of Object.entries(c.providers)) routes.push({ route: r.id + ':' + pid, baseURL: (pv && pv.baseURL) || '(builtin)', models: ((pv && pv.models) || []).map(m => m.id || m).filter(Boolean) });
}
const own = new Map();
for (const r of routes) for (const id of r.models) { if (!own.has(id)) own.set(id, new Set()); own.get(id).add(r.route); }
const dups = [...own.entries()].filter(([, s]) => s.size > 1);
for (const r of routes) console.log('   ' + r.route.padEnd(30) + String(r.models.length).padStart(3) + '  ' + r.baseURL);
console.log('   跨路由重名: ' + dups.length + (dups.length ? '  ' + dups.map(([id]) => id).join(', ') : ''));
console.log(bar('UI 抢占'));
// 口径来自 tools/lib/ui-scan.mjs（唯一实现）；doctor 只把面名缩成短名显示。
const uiScan = scanUi(profileDir, { onlyUiSurfaces: true });
const surfaces = new Map();
for (const [full, plugins] of uiScan.surfaces) {
  const short = String(full).replace('@deepseek-ai/dsh-client-', '');
  surfaces.set(short, new Set(plugins));
}
const srows = [...surfaces.entries()].map(([ui, s]) => [ui, [...s].sort()]).sort((a, b) => b[1].length - a[1].length);
const hot = srows.filter(([, w]) => w.length >= 3);
for (const [ui, who] of srows.slice(0, 6)) console.log('   ' + ui.padEnd(22) + String(who.length).padStart(2) + '  ' + who.slice(0, 4).join(', ') + (who.length > 4 ? ' +' + (who.length - 4) : ''));
console.log('   >=3 个插件抢占的界面: ' + hot.length + (hot.length ? '  ← 建议收进母按钮' : ''));
console.log(bar('引擎闸门'));
// 0.3 宿主按 engines.dsh（优先）或 @deepseek-ai/dsh* peers 判定，且会跳过无法解析的 bundle；
// 这里直接复用共享的 bundle 扫描（含 runtime 安装锚点与 compatibility.json 豁免），不再只看 profile/node_modules。
const engine = scanBundles(profileDir, { root, runtime: runtimeInfo, dshBin: DSH_BIN });
const skipped = engine.engineSkipped.map(describeSkip);
const hostVer = engine.runtime || runtimeVersion;
console.log('   host ' + (hostVer || 'unknown') + ' (' + (engine.runtimeSource || runtimeInfo.source || 'unresolved') + ')；会被跳过的: ' + (skipped.length ? skipped.join(', ') : '无'));
if (engine.missing.length) console.log('   未安装/无法解析的 bundle: ' + engine.missing.map((r) => r.name).join(', '));
const otherSkipped = engine.skippedBundles.filter((r) => !r.engineSkipped && !r.missing);
if (otherSkipped.length) console.log('   因其他原因被宿主跳过: ' + otherSkipped.map((r) => r.name + ' (' + r.basis + ')').join(', '));
console.log(bar('API 破坏面'));
const api = scanApiSurface(profileDir, { root, runtime: runtimeInfo, dshBin: DSH_BIN, engine });
const apiActionable = api.actionableHits || api.hits.filter((h) => !(h && (h.guarded || h.severity === 'info')));
const apiGuarded = api.guardedHits || api.hits.filter((h) => h && (h.guarded || h.severity === 'info'));
if (!api.hits.length) {
  console.log('   已扫描 ' + api.scannedPackages.length + ' 个启用插件 / ' + api.files + ' 个 JS 文件；未命中 DSH 0.3 移除/变更 API');
} else {
  console.log('   命中 ' + api.hits.length + ' 处：需处理 ' + apiActionable.length + ' · guarded 兼容回退 ' + apiGuarded.length + '（' + JSON.stringify(api.byRule) + '）：');
  for (const h of api.hits) console.log('   ' + formatHit(h));
}
const warn = userOff.length + dups.length + hot.length + skipped.length + apiActionable.length;

// --json：给 agent 读的统一形状（doctor 的发现就是「停用 / 路由重名 / UI 抢占 / 引擎跳过」四类）
if (process.argv.includes('--json')) {
  // 四类发现由纯函数组装（可离线断言 id/severity），这里只负责把结果接进 issue 流水线
  const findings = doctorFindings({ skipped, dups, hot, userOff, apiHits: api.hits });
  const findingIssues = issuesFromFindings(findings);
  let healthIssues = [];
  try {
    const items = collectHealth({ profileDir, hostBases: [DSH_BIN].filter(Boolean), root, runtime: runtimeInfo, dshBin: DSH_BIN, apiResult: api }).items;
    healthIssues = issuesFromHealth(items, { source: 'health' });
  } catch (e) { healthIssues = []; if (process.env.TS_DEBUG) console.error('health issues failed: ' + (e && e.message)); }
  const allIssues = healthIssues.concat(findingIssues).map((x) => Object.assign({}, x, { detail: issueDetail(x) }));
  // 状态根在哪、由哪条规则算出来的：排查「报告读不到」时先看这一行，不必猜
  const stateInfo = describeStateDir(resolveStateDir({ profileDir: dir }), { profileDir: dir });
  realLog(JSON.stringify({
    profile: profileName, runtime: hostVer,
    runtimeSource: engine.runtimeSource || runtimeInfo.source || '',
    engine: { skipped: engine.engineSkipped.map((r) => ({ name: r.name, version: r.version, requirements: r.requirements, reason: r.skipReason })), missing: engine.missing.map((r) => r.name), skippedBundles: engine.skippedBundles.map((r) => ({ name: r.name, basis: r.basis, reason: r.skipReason })), declared: engine.declared },
    apiSurface: { scannedPackages: api.scannedPackages, files: api.files, hits: api.hits, actionableHits: apiActionable, guardedHits: apiGuarded, byRule: api.byRule, bySeverity: api.bySeverity, counts: api.counts },
    state: stateInfo,
    issues: allIssues, issueGroups: groupIssues(allIssues),
    healthIssueIds: healthIssues.map((x) => x.id),
    findingIssueIds: findingIssues.map((x) => x.id),
    verdict: warn === 0 ? 'ok' : ((skipped.length || apiActionable.length) ? 'fail' : 'warn'),
    summary: warn === 0 ? '干净' : warn + ' 处需要看一眼（停用 ' + userOff.length + ' / 路由重名 ' + dups.length + ' / UI 抢占 ' + hot.length + ' / 引擎跳过 ' + skipped.length + ' / API 破坏面 ' + apiActionable.length + (apiGuarded.length ? '（另 ' + apiGuarded.length + ' 处 guarded）' : '') + '）',
    findings, next: warn === 0 ? [] : [{ label: '看完整闸门', command: 'node tools/turnstile.mjs gate <profile> --json', mutating: false, reason: 'doctor 是概览，gate 有逐项检查' }],
  }, null, 2));
  process.exit((skipped.length || apiActionable.length) ? 1 : 0);
}
const mapPath = join(root, 'state', 'gate-map-' + profileName + '.html');
if (existsSync(mapPath)) console.log('\n详细视图: ' + mapPath + '   (node tools/gate-map.mjs ' + profileName + ' 可刷新)');
else console.log('\n详细视图: 还没生成 —— 跑 node tools/gate-map.mjs ' + profileName + ' 会产出一张可点的拓扑图');
console.log('\n结论: ' + (warn === 0 ? '干净' : warn + ' 处需要看一眼') + '  (停用 ' + userOff.length + ' / 路由重名 ' + dups.length + ' / UI 抢占 ' + hot.length + ' / 引擎跳过 ' + skipped.length + ' / API 破坏面 ' + apiActionable.length + (apiGuarded.length ? '（另 ' + apiGuarded.length + ' 处 guarded）' : '') + ')');