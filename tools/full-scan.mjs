#!/usr/bin/env node
// tools/full-scan.mjs — mini 全面扫描：doctor + 引擎/API + 崩溃日志 + 本地服务健康 + AI 交接包
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..');
const stateRoot = process.env.DSH_TURNSTILE_STATE || join(repoRoot, '..', '..', 'state');
const reportsDir = join(stateRoot, 'reports');
const argv = process.argv.slice(2);
const jsonMode = argv.includes('--json');
const aiMode = argv.includes('--ai');
let home = process.env.DSH_HOME || null;
let outDir = null; let profileArg = null;
for (let i = 0; i < argv.length; i += 1) {
  const a = argv[i];
  if (a === '--home') home = argv[++i];
  else if (a === '--out') outDir = argv[++i];
  else if (a === '--json' || a === '--ai' || a === '--no-dump') continue;
  else if (!profileArg) profileArg = a;
}
if (!profileArg) profileArg = 'desktop';
function resolveProfile(arg, h) {
  const defaultHome = h || join(homedir(), '.dsh');
  if (arg === 'big' || arg === 'desktop') return { name: 'desktop', home: h || join(homedir(), '.dsh'), dir: join(h || join(homedir(), '.dsh'), 'profiles', 'desktop') };
  if (/[\\/]/.test(arg)) { const d = resolve(arg); return { name: basename(d), dir: d, home: h || dirname(dirname(d)) }; }
  return { name: arg, home: defaultHome, dir: join(defaultHome, 'profiles', arg) };
}
const profile = resolveProfile(profileArg, home);
if (!existsSync(profile.dir)) {
  const msg = 'profile not found: ' + profile.dir;
  if (jsonMode) console.log(JSON.stringify({ ok: false, verdict: 'unknown', summary: msg, findings: [] }));
  else console.error(msg);
  process.exit(2);
}
function runNode(script, args, timeout = 90000) {
  try { return { code: 0, out: execFileSync(process.execPath, [script, ...args], { encoding: 'utf8', timeout, env: { ...process.env, DSH_HOME: profile.home, TS_NO_DUMP: '1' }, maxBuffer: 64 * 1024 * 1024 }) }; }
  catch (e) { return { code: e.status == null ? 1 : e.status, out: String(e.stdout || ''), err: String(e.stderr || e.message || '') }; }
}
const dr = runNode(join(here, 'doctor.mjs'), [profile.name, '--home', profile.home, '--no-dump', '--json']);
let doctor = null; try { doctor = JSON.parse(dr.out); } catch { const a = dr.out.indexOf('{'); const b = dr.out.lastIndexOf('}'); if (a >= 0 && b > a) { try { doctor = JSON.parse(dr.out.slice(a, b + 1)); } catch {} } }
if (!doctor) doctor = { verdict: 'unknown', summary: 'doctor 执行失败: ' + (dr.err || dr.out).slice(0, 200), findings: [], issues: [], engine: {}, apiSurface: {} };
// __MORE__
const crashDir = join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), '@deepseek-ai', 'dsh-desktop', 'logs');
let crashes = [];
if (existsSync(crashDir)) {
  const files = readdirSync(crashDir).filter((f) => /^crash-.*\.log$/.test(f)).map((f) => { const s = statSync(join(crashDir, f)); return { file: f, mtime: s.mtimeMs, size: s.size }; }).sort((a, b) => b.mtime - a.mtime);
  for (const f of files.slice(0, 20)) {
    let summary = '';
    try { const t = readFileSync(join(crashDir, f.file), 'utf8'); const m = t.match(/--- error ---\s*\r?\n([^\r\n]+)/); summary = (m ? m[1] : (t.split(/\r?\n/).find((l) => /error/i.test(l)) || '')).slice(0, 260); } catch {}
    crashes.push({ ...f, summary });
  }
}
let services = {};
try { const res = await fetch('http://127.0.0.1:18790/health', { signal: AbortSignal.timeout(1500) }); services.qwenMemory = { ok: res.ok, status: res.status, body: (await res.text()).slice(0, 120) }; }
catch (e) { services.qwenMemory = { ok: false, error: String(e && e.message || e).slice(0, 120) }; }
let screenshotDpi = { ok: false, error: 'not run', checks: [] };
try {
  const shotTest = join(resolve(here, '..', '..', '..'), 'tools', 'test-desktop-shot.mjs');
  const sr = execFileSync(process.execPath, [shotTest, '--no-negative-control'], { encoding: 'utf8', timeout: 60000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  const a = sr.indexOf('{'); const b = sr.lastIndexOf('}');
  if (a >= 0 && b > a) screenshotDpi = JSON.parse(sr.slice(a, b + 1));
} catch (e) {
  const out = String(e && e.stdout || '');
  const a = out.indexOf('{'); const b = out.lastIndexOf('}');
  if (a >= 0 && b > a) { try { screenshotDpi = JSON.parse(out.slice(a, b + 1)); } catch {} }
  if (!screenshotDpi || typeof screenshotDpi.ok === 'undefined') screenshotDpi = { ok: false, error: String(e && (e.stderr || e.message) || e).slice(0, 400), checks: [] };
}
const runtime = doctor.runtime || null;
const skipped = Array.isArray(doctor.engine && doctor.engine.skipped) ? doctor.engine.skipped : [];
const missing = Array.isArray(doctor.engine && doctor.engine.missing) ? doctor.engine.missing : [];
const apiHits = Array.isArray(doctor.apiSurface && doctor.apiSurface.hits) ? doctor.apiSurface.hits : [];
const apiSurface = doctor.apiSurface || {};
const apiActionable = Array.isArray(apiSurface.actionableHits) ? apiSurface.actionableHits : apiHits.filter((h) => !(h && (h.guarded || h.severity === 'info')));
const apiGuarded = Array.isArray(apiSurface.guardedHits) ? apiSurface.guardedHits : apiHits.filter((h) => h && (h.guarded || h.severity === 'info'));
const findings = Array.isArray(doctor.findings) ? doctor.findings.slice() : [];
if (!screenshotDpi.ok) {
  findings.push({ severity: 'error', title: '截屏 DPI 自检失败', evidence: (screenshotDpi.failed && screenshotDpi.failed.length ? screenshotDpi.failed.map((x) => x.name + ': ' + x.detail) : [String(screenshotDpi.error || 'unknown')]).slice(0, 6) });
}
let finalVerdict = doctor.verdict || 'unknown';
if (!screenshotDpi.ok) finalVerdict = 'fail';
const nowIso = new Date().toISOString();
const stamp = nowIso.replace(/[:.]/g, '-');
const dir = outDir || reportsDir; mkdirSync(dir, { recursive: true });
const base = 'full-scan-' + profile.name + '-' + stamp;
const mdPath = join(dir, base + '.md');
const jsonPath = join(dir, base + '.json');
const latestMd = join(dir, 'full-scan-' + profile.name + '-latest.md');
const latestJson = join(dir, 'full-scan-' + profile.name + '-latest.json');
const lines = [];
lines.push('# DSH 全面扫描 · ' + profile.name);
lines.push('');
lines.push('- 时间：' + nowIso);
lines.push('- profile：`' + profile.dir + '`');
lines.push('- runtime：' + (runtime || 'unknown'));
lines.push('- 结论：' + finalVerdict + ' · ' + (doctor.summary || ''));
lines.push('- 引擎跳过：' + skipped.length + (skipped.length ? '（' + skipped.map((s) => s.name + '@' + (s.version || '?')).join(', ') + '）' : ''));
lines.push('- 缺失 bundle：' + (missing.length ? missing.map((s) => s.name || s).join(', ') : '无'));
lines.push('- API 破坏面：' + apiHits.length + ' 处（需处理 ' + apiActionable.length + ' · guarded 兼容回退 ' + apiGuarded.length + '）');
lines.push('- 崩溃日志：最近 ' + crashes.length + ' 条');
lines.push('- qwen-memory：' + (services.qwenMemory.ok ? '在线' : '离线'));
lines.push('- 截屏 DPI 自检：' + (screenshotDpi.ok ? '通过' : '失败') + (screenshotDpi.capture ? ' · ' + screenshotDpi.capture.pngWidth + 'x' + screenshotDpi.capture.pngHeight + ' 物理 ' + (screenshotDpi.expectedPhysical ? screenshotDpi.expectedPhysical.width + 'x' + screenshotDpi.expectedPhysical.height : '?') : '') + (screenshotDpi.error ? ' · ' + screenshotDpi.error : ''));
lines.push('');
// __MORE2__
if (skipped.length) { lines.push('## 引擎跳过'); for (const s of skipped) lines.push('- ' + s.name + '@' + (s.version || '?') + '：' + (s.reason || '兼容声明不满足')); lines.push(''); }
if (apiHits.length) {
  lines.push('## API 破坏面命中');
  if (apiActionable.length) { lines.push('### 需处理（' + apiActionable.length + '）'); for (const h of apiActionable) lines.push('- [' + (h.severity || 'warn') + '] `' + (h.package || '?') + '` ' + (h.file || '') + ':' + (h.line || '?') + ' — ' + (h.api || h.rule || '') + ' · ' + (h.description || '') + (h.fix ? ' → ' + h.fix : '')); }
  if (apiGuarded.length) { lines.push('### guarded 兼容回退（' + apiGuarded.length + '，不计入失败）'); for (const h of apiGuarded) lines.push('- [guarded:' + (h.guard || 'compat') + '] `' + (h.package || '?') + '` ' + (h.file || '') + ':' + (h.line || '?') + ' — ' + (h.api || h.rule || '') + ' · ' + (h.description || '')); }
  lines.push('');
}
lines.push('## 最近崩溃日志');
if (!crashes.length) lines.push('- 无');
for (const c of crashes.slice(0, 8)) lines.push('- ' + new Date(c.mtime).toISOString() + ' `' + c.file + '` (' + c.size + 'B) ' + c.summary);
lines.push('');
lines.push('## 服务健康');
lines.push('- qwen-memory 18790：' + JSON.stringify(services.qwenMemory));
lines.push('- 截屏 DPI 自检：' + (screenshotDpi.ok ? '通过' : '失败') + (screenshotDpi.capture ? ' · 截图 ' + screenshotDpi.capture.pngWidth + 'x' + screenshotDpi.capture.pngHeight + ' · 物理虚拟屏 ' + (screenshotDpi.expectedPhysical ? screenshotDpi.expectedPhysical.width + 'x' + screenshotDpi.expectedPhysical.height : '?') + ' · ' + JSON.stringify(screenshotDpi.capture.awareness) : ''));
for (const c of (screenshotDpi.checks || [])) lines.push('  - ' + (c.pass ? '✅' : '❌') + ' ' + c.name + '：' + c.detail);
if (screenshotDpi.negativeControl && screenshotDpi.negativeControl.png) lines.push('  - 阴性对照(DPI-unaware)：' + screenshotDpi.negativeControl.png + ' vs 物理 ' + (screenshotDpi.negativeControl.physical ? screenshotDpi.negativeControl.physical.width + 'x' + screenshotDpi.negativeControl.physical.height : '?'));
lines.push('');
lines.push('## 其他发现');
if (!findings.length) lines.push('- 无');
for (const f of findings.slice(0, 30)) lines.push('- [' + (f.severity || 'info') + '] ' + (f.title || f.id || '') + (f.evidence ? ' — ' + (Array.isArray(f.evidence) ? f.evidence.join('; ') : f.evidence) : ''));
lines.push('');
lines.push('## 机器可读报告');
lines.push('- `' + jsonPath + '`');
const md = lines.join('\n') + '\n';
const shotSummary = { ok: !!screenshotDpi.ok, error: screenshotDpi.error || null, expectedPhysical: screenshotDpi.expectedPhysical || null, checks: screenshotDpi.checks || [], capture: screenshotDpi.capture || null, negativeControl: screenshotDpi.negativeControl || null };
const report = { schema: 'turnstile/full-scan@1', generatedAt: nowIso, profile: { name: profile.name, dir: profile.dir, home: profile.home }, runtime, verdict: finalVerdict, summary: doctor.summary || '', engine: { skipped, missing }, apiHits, apiActionable, apiGuarded, apiCounts: apiSurface.counts || { total: apiHits.length, actionable: apiActionable.length, guarded: apiGuarded.length }, crashes, services, toolChecks: { screenshotDpi: shotSummary }, findings, doctor, reportPath: mdPath, jsonPath, aiPromptPath: null };
let aiPromptPath = null;
if (aiMode) {
  aiPromptPath = join(dir, 'ai-scan-' + profile.name + '-' + stamp + '.md');
  const ai = ['# AI 全面扫描交接包', '', '请用 mini 的 AI 能力做全面分析，不要直接改桌面 profile；先在隔离 profile 验证再给修复方案。', '', '- 报告：`' + mdPath + '`', '- profile：`' + profile.dir + '`', '- runtime：' + (runtime || 'unknown'), '- doctor：' + (doctor.verdict || 'unknown') + ' · ' + (doctor.summary || ''), '- 引擎跳过：' + skipped.map((s) => s.name + '@' + (s.version || '?')).join(', '), '- API 命中：' + apiHits.length + ' 处', '- 最近崩溃：' + crashes.slice(0, 3).map((c) => c.file + ' — ' + c.summary).join(' | '), '', '任务：1) 核对高风险命中是否真实；2) 给出最小修复与验证命令；3) 需要改 profile 的写成 dry-run/待确认计划；4) 列出未验证项。'].join('\n') + '\n';
  writeFileSync(aiPromptPath, ai);
  report.aiPromptPath = aiPromptPath;
}

writeFileSync(mdPath, md);
try { writeFileSync(latestMd, md); } catch {}
try { const j = JSON.stringify(report, null, 2); writeFileSync(jsonPath, j); writeFileSync(latestJson, j); } catch {}
const exitCode = finalVerdict === 'fail' ? 1 : (finalVerdict === 'unknown' ? 3 : 0);
const summary = '全面扫描完成：' + profile.name + ' · ' + finalVerdict + ' · 引擎跳过 ' + skipped.length + ' · API 命中 ' + apiHits.length + '（需处理 ' + apiActionable.length + ' · guarded ' + apiGuarded.length + '） · 崩溃 ' + crashes.length + ' · 截屏DPI ' + (screenshotDpi.ok ? '通过' : '失败') + ' · 报告 ' + mdPath + (aiPromptPath ? ' · AI 交接 ' + aiPromptPath : '');
if (jsonMode) {
  console.log(JSON.stringify({ ok: exitCode === 0, verdict: finalVerdict, summary, data: report, findings: findings.map((f) => ({ severity: f.severity || 'info', title: f.title || f.id || '', evidence: f.evidence || [] })), next: [{ label: '查看报告', command: '查看 ' + mdPath, mutating: false, reason: '完整扫描报告' }, ...(aiPromptPath ? [{ label: 'AI 交接包', command: '查看 ' + aiPromptPath, mutating: false, reason: '可交给 AI 分析' }] : [])], reportPath: mdPath, jsonPath, aiPromptPath }));
} else {
  process.stdout.write(md);
  console.log('\n报告：' + mdPath + (aiPromptPath ? '\nAI 交接包：' + aiPromptPath : ''));
}
process.exit(exitCode);
