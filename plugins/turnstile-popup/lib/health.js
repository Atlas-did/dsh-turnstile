// One-shot health scan: the checks a beginner needs, aggregated into one list the console can show.
// Every refused or doubtful item carries `next` (a command or a click), because a red dot without a fix
// is just anxiety.

export function item(id, level, message, next, extra) {
  return Object.assign({ id, level, message, next: next || '' }, extra || {});
}

/** credentials: only key names are ever inspected, never values. */
export function credentialsItem({ exists, keys, required }) {
  // B15: no hard-coded key names. A check that only knows the author's machine reports nonsense
  // on a clean profile; without a declared requirement it only says what is there.
  const req = Array.isArray(required) && required.length ? required.slice() : [];
  if (!exists) return item('credentials', 'fail', '凭据文件不存在（还没登录过）', '在 DSH 里登录一次');
  const have = new Set(Array.isArray(keys) ? keys : []);
  const missing = req.filter((k) => !have.has(k));
  if (missing.length) return item('credentials', 'warn', '缺少凭据键：' + missing.join(', '), '把凭据写进 ~/.dsh/.credentials.yaml 后重启客户端');
  if (!req.length) {
    return item('credentials', 'pass', '凭据文件可读，共 ' + have.size + ' 个键' + (have.size ? '（' + [...have].slice(0, 3).join(', ') + '）' : '（空）'), '');
  }
  return item('credentials', 'pass', '需要的凭据键都在');
}

export function bridgeItem({ exists, mtimeMs, now, maxAgeMs }) {
  const max = maxAgeMs || 10 * 60 * 1000;
  if (!exists) return item('bridge', 'fail', 'AA 卡在「等待本地 bridge」：endpoint.json 不存在', 'dsh plugin --profile desktop add @agents-anywhere/dsh-bridge-next');
  const age = (now || Date.now()) - Number(mtimeMs || 0);
  if (age > max) return item('bridge', 'warn', 'endpoint.json ' + Math.round(age / 60000) + ' 分钟没更新，桥接可能没在跑', '重启 DSH 与 AA 桌面端');
  return item('bridge', 'pass', '桥接端点新鲜');
}

// B15/B16: a profile declares bundles; some of them come from the host (the asar), not from the
// profile's node_modules. Calling those "missing" is how a clean profile got four red rows.
export function bundlesItem({ total, hostProvided, missing }) {
  const host = Array.isArray(hostProvided) ? hostProvided : [];
  const miss = Array.isArray(missing) ? missing : [];
  if (miss.length) {
    return item('bundles', 'fail', '缺包：' + miss.slice(0, 4).join(', ') + (miss.length > 4 ? ' 等 ' + miss.length + ' 个' : ''), 'pnpm add 这些包，或从 bundles 里删掉');
  }
  return item('bundles', 'pass', total + ' 个 bundle 都能解析' + (host.length ? '（' + host.length + ' 个由宿主提供）' : ''), '');
}

export function pluginItem({ name, installed, disabled }) {
  if (!installed) return item('plugin:' + name, 'fail', name + ' 未安装', 'dsh plugin --profile desktop add ' + name);
  if (disabled) return item('plugin:' + name, 'warn', name + ' 已安装但被停用', '在控制台启用，或 manage.mjs --enable ' + name);
  return item('plugin:' + name, 'pass', name + ' 已安装并启用');
}

export function engineItem({ skipped, runtime, missing, skippedBundles } = {}) {
  const list = Array.isArray(skipped) ? skipped : [];
  const extra = { skipped: list, runtime: runtime || '', missing: Array.isArray(missing) ? missing : [], skippedBundles: Array.isArray(skippedBundles) ? skippedBundles : [] };
  if (runtime === '') return item('engines', 'skip', '运行时版本未知，未评估 engines.dsh / dsh peers（不能当作 0 跳过）', '设置 DSH_VERSION 或提供 runtime-dsh03 / dsh-bundle 后重跑', extra);
  if (!list.length) {
    const miss = extra.missing.length ? '；另有 ' + extra.missing.length + ' 个 bundle 未安装/无法解析' : '';
    return item('engines', 'pass', '引擎跳过 0' + (runtime ? '（' + runtime + '）' : '') + miss, '', extra);
  }
  return item('engines', 'warn', '被引擎闸门拦下（' + list.length + '）：' + list.join(', '), '升级到支持当前版本的新版本、申请精确版本豁免，或换 harness 版本', extra);
}

export function apiItem({ hits, scannedPackages, runtime } = {}) {
  const list = Array.isArray(hits) ? hits : [];
  const pkgs = Array.isArray(scannedPackages) ? scannedPackages : [];
  const actionable = list.filter((h) => !(h && (h.guarded || h.severity === 'info')));
  const guarded = list.filter((h) => h && (h.guarded || h.severity === 'info'));
  const gNote = guarded.length ? '（' + guarded.length + ' 处 guarded 兼容回退已标注，不计入失败）' : '';
  if (!actionable.length) {
    return item('api-surface', 'pass', '静态 API 扫描：' + pkgs.length + ' 个启用插件未命中需处理的 0.3 移除/变更 API' + gNote + (runtime ? '（' + runtime + '）' : ''), '', { hits: list, scannedPackages: pkgs, actionable: 0, guarded: guarded.length });
  }
  const first = actionable.slice(0, 3).map((h) => (h.file || '?') + ':' + h.line + ' ' + h.api).join('；');
  const more = actionable.length > 3 ? ' 等 ' + actionable.length + ' 处' : '';
  const gExtra = guarded.length ? '；另有 ' + guarded.length + ' 处 guarded 兼容回退' : '';
  return item('api-surface', 'fail', '命中 DSH 0.3 移除/变更 API ' + actionable.length + ' 处：' + first + more + gExtra,
    (actionable[0] && actionable[0].fix) || '按各命中项给出的修复建议迁移到 0.3 API',
    { hits: list, scannedPackages: pkgs, actionable: actionable.length, guarded: guarded.length });
}

export function authItem({ total, limit }) {
  const lim = Number(limit) || 60;
  if (total === null || total === undefined) return item('auth', 'skip', '登录记录数读不到（DSH 正在运行，库被锁）', '完全退出 DSH 后再体检');
  if (total >= lim) return item('auth', 'fail', '登录记录 ' + total + ' 条，已达上限（' + lim + '）', 'node tools/auth-records.mjs --prune');
  return item('auth', 'pass', '登录记录 ' + total + ' 条，在 ' + lim + ' 以内');
}

export function summarize(items) {
  const list = Array.isArray(items) ? items : [];
  const count = (l) => list.filter((r) => r.level === l).length;
  return { pass: count('pass'), warn: count('warn'), fail: count('fail'), skip: count('skip'), total: list.length };
}

if (typeof window !== 'undefined') window.TurnstileHealth = { item, credentialsItem, bridgeItem, bundlesItem, pluginItem, engineItem, apiItem, authItem, summarize };
