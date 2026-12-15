// Turnstile Studio — core utilities, DOM builder, API client, formatting.
const TOKEN_AT_LOAD = (() => {
  try {
    const m = (location.search.match(/[?&]token=([^&]+)/) || [])[1];
    if (m) { try { sessionStorage.setItem('turnstile-token', m); } catch {} return m; }
    try { return sessionStorage.getItem('turnstile-token') || ''; } catch { return ''; }
  } catch { return ''; }
})();
export function getToken() {
  try {
    const m = (location.search.match(/[?&]token=([^&]+)/) || [])[1];
    if (m) return m;
  } catch {}
  return TOKEN_AT_LOAD || '';
}
export function apiUrl(path, env) {
  const u = new URL(path, location.origin);
  const t = getToken();
  if (t) u.searchParams.set('token', t);
  const e = env || new URLSearchParams(location.search).get('env');
  if (e) u.searchParams.set('env', e);
  return u.pathname + u.search;
}
export async function api(path, opts = {}) {
  const url = apiUrl(path, opts.env);
  const init = { credentials: 'include', method: opts.method || 'GET', headers: { accept: 'application/json' } };
  if (opts.body !== undefined) {
    init.method = opts.method || 'POST';
    init.headers['content-type'] = 'application/json';
    init.body = JSON.stringify(opts.body);
  }
  let res;
  try { res = await fetch(url, init); }
  catch (e) { throw new Error('连接失败：' + (e && e.message ? e.message : e)); }
  let data = null;
  const text = await res.text();
  try { data = text ? JSON.parse(text) : null; } catch {}
  if (!res.ok) {
    const err = new Error((data && (data.error || data.summary)) || ('HTTP ' + res.status + ' · ' + path));
    err.status = res.status; err.data = data; throw err;
  }
  return data;
}
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = String(v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'dataset' && typeof v === 'object') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  append(el, children);
  return el;
}
const SVG_NS = 'http://www.w3.org/2000/svg';
export function s(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    el.setAttribute(k, String(v));
  }
  append(el, children);
  return el;
}
function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
}
export const $ = (sel, root = document) => root.querySelector(sel);
export function fmtMs(ms) {
  if (ms === null || ms === undefined || Number.isNaN(Number(ms))) return '—';
  const n = Number(ms);
  if (n < 1000) return Math.round(n) + ' ms';
  if (n < 60000) return (n / 1000).toFixed(n < 10000 ? 1 : 0) + ' s';
  return Math.floor(n / 60000) + 'm ' + Math.round((n % 60000) / 1000) + 's';
}
export function fmtTime(v) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
export function timeAgo(v) {
  const d = new Date(v).getTime();
  if (!d) return '—';
  const sec = Math.max(0, Math.round((Date.now() - d) / 1000));
  if (sec < 60) return sec + ' 秒前';
  if (sec < 3600) return Math.floor(sec / 60) + ' 分钟前';
  if (sec < 86400) return Math.floor(sec / 3600) + ' 小时前';
  return Math.floor(sec / 86400) + ' 天前';
}
export function shortPath(p, max = 46) {
  const str = String(p || '');
  return str.length > max ? '…' + str.slice(-(max - 1)) : str;
}
export async function copyText(text) {
  try { await navigator.clipboard.writeText(String(text || '')); return true; }
  catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = String(text || ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove(); return true;
    } catch { return false; }
  }
}
const ICONS = {
  overview: 'M4 13h7V4H4v9Zm0 7h7v-5H4v5Zm9 0h7v-9h-7v9Zm0-16v5h7V4h-7Z',
  env: 'M4 6h16v5H4V6Zm0 8h16v5H4v-5Zm3-4.5h.01M7 16.5h.01',
  plugin: 'M10 3v4H6a2 2 0 0 0-2 2v4h4a2 2 0 1 1 0 4H4v3a2 2 0 0 0 2 2h4v-3a2 2 0 1 1 4 0v3h4a2 2 0 0 0 2-2v-4h-3a2 2 0 1 1 0-4h3V9a2 2 0 0 0-2-2h-4V3h-4Z',
  surface: 'M4 4h7v7H4V4Zm9 0h7v7h-7V4ZM4 13h7v7H4v-7Zm9 0h7v7h-7v-7Z',
  check: 'M5 12.5 10 17l9-10',
  tree: 'M5 4v10a2 2 0 0 0 2 2h6M5 8h5m4-4v8m0 0v6m0-6h4',
  history: 'M4 12a8 8 0 1 0 2.4-5.7M4 4v5h5m3-2v5l3 2',
  tools: 'M14.5 5.5a4 4 0 0 0-5 5L4 16l4 4 5.5-5.5a4 4 0 0 0 5-5l-2.6 2.6-2.4-2.4 2.6-2.6Z',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Zm9 15.5-5.2-5.2',
  refresh: 'M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5',
  external: 'M14 4h6v6M20 4l-9 9M10 5H5v14h14v-5',
  copy: 'M9 9h11v11H9V9ZM4 15V4h11',
  close: 'M6 6l12 12M18 6 6 18',
  play: 'M7 4l12 8-12 8V4Z',
  stop: 'M6 6h12v12H6z',
  warning: 'M12 3 2 21h20L12 3Zm0 6v7m0 3h.01',
  chevron: 'M9 5l7 7-7 7',
  file: 'M6 3h8l4 4v14H6V3Zm8 0v4h4',
  terminal: 'M4 5h16v14H4V5Zm4 5 3 3-3 3m5 0h4',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5',
  menu: 'M4 6h16M4 12h16M4 18h16'
};
export function icon(name, size = 16) {
  const d = ICONS[name] || ICONS.overview;
  return s('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, s('path', { d }));
}
export function pluginState(p) {
  if (!p) return { key: 'missing', label: '未安装', pill: 'muted' };
  if (p.missing) return { key: 'missing', label: '未安装', pill: 'bad' };
  if (p.disabled) return { key: 'disabled', label: '已停用', pill: 'warn' };
  if (p.engineSkipped) return { key: 'skipped', label: '引擎跳过', pill: 'bad' };
  if (p.hostProvided) return { key: 'active', label: '宿主提供', pill: 'info' };
  return { key: 'active', label: '运行', pill: 'ok' };
}
export function checkState(c, report) {
  const blocking = new Set((report && report.blocking) || []);
  if (c.ok) return { key: 'pass', label: 'PASS', pill: 'ok' };
  if (blocking.has(c.name)) return { key: 'block', label: 'BLOCK', pill: 'bad' };
  if (c.state === 'skipped') return { key: 'skip', label: 'SKIP', pill: 'muted' };
  if (c.timedOut) return { key: 'timeout', label: 'TIMEOUT', pill: 'bad' };
  return { key: 'warn', label: 'WARN', pill: 'warn' };
}
export function derive(data, health) {
  const d = data || {};
  const plugins = d.plugins || [];
  const counts = { total: plugins.length, active: 0, disabled: 0, missing: 0, skipped: 0 };
  for (const p of plugins) counts[pluginState(p).key]++;
  const surfaces = d.surfaces || [];
  const report = d.report || null;
  const checks = (report && report.checks) || [];
  let pass = 0, block = 0, warn = 0;
  for (const c of checks) {
    const st = checkState(c, report);
    if (st.key === 'pass') pass++; else if (st.key === 'block') block++; else warn++;
  }
  const hs = (health && health.summary) || {};
  let hPass = Number(hs.pass || hs.ok || 0), hWarn = Number(hs.warn || hs.warning || 0), hFail = Number(hs.fail || hs.error || 0), hSkip = Number(hs.skip || hs.skipped || 0);
  if (!hs.pass && health && Array.isArray(health.items)) {
    hPass = hWarn = hFail = hSkip = 0;
    for (const it of health.items) {
      const lv = String(it.level || it.status || it.severity || '').toLowerCase();
      if (lv.includes('fail') || lv.includes('error') || lv.includes('bad')) hFail++;
      else if (lv.includes('warn')) hWarn++;
      else if (lv.includes('skip')) hSkip++;
      else hPass++;
    }
  }
  const envs = (d.environments || []);
  return {
    plugins, counts, surfaces, report, checks,
    mainEnvs: envs.filter((e) => e.kind === 'main').length,
    miniEnvs: envs.filter((e) => e.kind === 'mini').length,
    envTotal: envs.length,
    contestedSurfaces: surfaces.filter((x) => x.contested).length,
    hottest: surfaces[0] || null,
    gates: { pass, block, warn, total: checks.length, verdict: !report ? 'none' : block ? 'blocked' : report.result || 'clear' },
    health: { pass: hPass, warn: hWarn, fail: hFail, skip: hSkip, total: hPass + hWarn + hFail + hSkip, issues: (health && Array.isArray(health.issues)) ? health.issues : [] },
    history: d.history || []
  };
}
export function pill(text, kind = 'muted', dot = false) {
  return h('span', { class: 'pill ' + kind }, dot ? h('i', { class: 'dot' }) : null, text);
}
export function card(title, sub, ...body) {
  return h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', {}, title), sub ? h('span', { class: 'sub' }, sub) : null), ...body);
}
export function pageHead(title, desc, ...actions) {
  return h('div', { class: 'page-head' }, h('div', {}, h('h1', { text: title }), desc ? h('p', { text: desc }) : null), actions.length ? h('div', { class: 'actions' }, ...actions) : null);
}
export function stat(label, value, caption, tone = '') {
  return h('div', { class: 'stat ' + tone }, h('div', { class: 'label' }, label), h('div', { class: 'value' }, String(value)), caption ? h('div', { class: 'caption' }, caption) : null);
}
export function emptyState(text) { return h('div', { class: 'empty-state', text }); }
export function debounce(fn, ms = 180) {
  let t; return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}
