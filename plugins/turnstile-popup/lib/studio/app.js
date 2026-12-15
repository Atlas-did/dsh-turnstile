// Turnstile Studio — application shell, state store, inspector, modals, command runner.
import { h, icon, api, fmtTime, timeAgo, pill, copyText, debounce, derive, $ } from './core.js';
import { renderOverview, renderEnvironment, renderPlugins, renderSurfaces, renderChecks, renderArchitecture, renderHistory, renderTools } from './views.js';

const VIEWS = { overview: renderOverview, environment: renderEnvironment, plugins: renderPlugins, surfaces: renderSurfaces, checks: renderChecks, architecture: renderArchitecture, history: renderHistory, tools: renderTools };
const VIEW_ALIAS = { steward: 'environment', designer: 'tools', launcher: 'tools', skeleton: 'plugins' };
const NAV = [
  { group: '监控', items: [['overview', '总览', 'overview'], ['environment', '环境管家', 'env'], ['history', '历史与审计', 'history']] },
  { group: '资产', items: [['plugins', '插件', 'plugin'], ['surfaces', 'UI 面', 'surface']] },
  { group: '质量', items: [['checks', '门禁检查', 'check'], ['architecture', '深层架构', 'tree'], ['tools', '工具与命令', 'tools']] }
];
const LABELS = { doctor: '体检', gate: '门禁', surfaces: 'UI 占用', 'check-risk': '依赖风险', 'check-conflict': '冲突', 'check-engines': '引擎', diagnose: '诊断', 'full-scan': '全面扫描', 'ai-scan': 'AI 全扫', 'snapshot-list': '快照列表', 'snapshot-diff': '快照差异', 'snapshot-take': '拍快照', 'mini-status': 'mini 状态', 'mini-start': '启动 mini', 'mini-stop': '停止 mini', 'trial-status': '试装状态' };

function initialView() {
  const m = location.hash.match(/[?&]?view=([a-z]+)/);
  const v = m ? m[1] : (new URLSearchParams(location.search).get('view') || 'overview');
  return VIEWS[v] ? v : (VIEW_ALIAS[v] || 'overview');
}
const state = {
  view: initialView(), query: '', selected: null, inspectorOpen: false,
  archId: null, pluginFilter: 'all', pluginSort: { key: 'name', dir: 1 },
  data: null, health: null, healthError: null, healthLoading: false, error: null,
  loading: true, busy: false, lastRefresh: null, envOverride: new URLSearchParams(location.search).get('env') || '',
  miniStatus: null, miniLoading: false, miniError: null,
  diagnose: null, diagnoseLoading: false, audit: null, auditLoading: false, profiles: null,
  lastRun: null, modal: null, toasts: [], autoRefresh: true, toggleBusy: false,
  hostSessions: null, hostSessionsLoading: false,
  sidebarOpen: false
};
let refs = {};
let toastSeq = 0;
let autoTimer = null;

function normalizeView(v) { return VIEWS[v] ? v : (VIEW_ALIAS[v] || 'overview'); }
function selectionFromNode(n) {
  return { title: n.label, kind: n.kind === 'surface' ? 'surface' : 'arch', archId: n.id, properties: Object.assign({ 节点: n.label, 类型: n.kind, 证据: n.evidence || 'declared' }, n.properties || {}), source: n.source || null };
}
function sourceLink(src, label) {
  if (!src || !src.file) return null;
  const line = src.line ? '#' + src.line : '';
  return h('a', { class: 'source-link', href: encodeURI('vscode://file/' + String(src.file).replace(/\\/g, '/')) + line, target: '_blank', rel: 'noopener' }, label || (src.file + (src.line ? ':' + src.line : '')));
}

function toast(text, kind = '') {
  const id = ++toastSeq;
  state.toasts.push({ id, text: String(text || ''), kind });
  if (state.toasts.length > 4) state.toasts.shift();
  renderToasts();
  setTimeout(() => { state.toasts = state.toasts.filter((t) => t.id !== id); renderToasts(); }, 3800);
}
function copy(text, label) {
  copyText(text).then((ok) => toast(ok ? '已复制：' + (label || text) : '复制失败：' + (label || text), ok ? 'ok' : 'error'));
}
function updateWorkspaceClass() {
  const ws = refs.workspace; if (!ws) return;
  ws.classList.toggle('no-inspector', !state.inspectorOpen);
  ws.classList.toggle('inspector-open', state.inspectorOpen);
  refs.app.classList.toggle('nav-open', !!state.sidebarOpen);
}
function setView(view) {
  state.view = normalizeView(view);
  state.query = '';
  if (refs.search) refs.search.value = '';
  state.sidebarOpen = false;
  try { history.replaceState(null, '', '#view=' + state.view); } catch {}
  renderAll();
}
function setEnv(id) {
  const u = new URL(location.href);
  if (id) u.searchParams.set('env', id); else u.searchParams.delete('env');
  location.href = u.toString();
}
function select(item) {
  state.selected = item;
  state.inspectorOpen = true;
  state._keepScroll = true;
  renderInspector();
  renderMain();
  updateWorkspaceClass();
}
function closeInspector() { state.inspectorOpen = false; updateWorkspaceClass(); }
function openNode(id) {
  const nodes = (state.data && state.data.architecture && state.data.architecture.nodes) || [];
  const n = nodes.find((x) => x.id === id);
  if (n) state.selected = selectionFromNode(n);
  state.inspectorOpen = true;
  state.archId = id;
  if (state.view !== 'architecture') { state.view = 'architecture'; try { history.replaceState(null, '', '#view=architecture'); } catch {} }
  sceneRender();
}
function sceneRender() { renderTop(); renderNav(); renderMain(); renderInspector(); updateWorkspaceClass(); }
function makeCtx() {
  return {
    state,
    get data() { return state.data || {}; },
    get health() { return state.health; },
    get d() { return derive(state.data || {}, state.health); },
    setView, setEnv, select, copy, toast,
    openNode,
    refresh: () => loadAll(),
    setQuery: (q) => { state.query = q; },
    render: () => { renderMain(); renderInspector(); },
    loadHealth, loadProfiles, loadMiniStatus, loadDiagnose, loadAudit, recheckIssue, loadHostSessions,
    runReadOnly, previewRun, previewToggle
  };
}
const ctx = makeCtx();

function refreshSelection() {
  const s = state.selected;
  if (!s || !state.data) return;
  if (s.kind === 'plugin') {
    const p = (state.data.plugins || []).find((x) => x.name === s.title);
    if (p) state.selected = Object.assign({}, s, { plugin: p, properties: Object.assign({}, s.properties, { 状态: p.disabled ? '已停用' : p.missing ? '未安装' : '运行', 版本: p.version || '未安装', 行ID: (p.rows || []).join(', ') || '无', UI面: (p.ui || []).join(', ') || '无' }) });
  } else if (s.kind === 'check' && state.data.report) {
    const c = (state.data.report.checks || []).find((x) => x.name === s.title);
    if (c) state.selected = Object.assign({}, s, { findings: c.findings || [] });
  }
}
async function loadAll(opts = {}) {
  if (state.busy && !opts.force) return;
  state.busy = true; state.loading = !state.data;
  renderTop();
  try {
    const env = state.envOverride || undefined;
    const [data, health] = await Promise.all([
      api('/turnstile/console-data', { env }),
      api('/turnstile/health', { env }).catch((e) => ({ __error: e.message }))
    ]);
    state.data = data;
    if (health && !health.__error) { state.health = health; state.healthError = null; }
    else if (health) state.healthError = health.__error;
    state.error = null;
    if (!state.archId) state.archId = (data.architecture && data.architecture.rootId) || 'profile';
    state.lastRefresh = new Date();
    refreshSelection();
    if (!state.profiles) loadProfiles().catch(() => {});
    if (state.view === 'environment' && !state.miniStatus && !state.miniLoading) loadMiniStatus();
    if (!state.hostSessions && !state.hostSessionsLoading) loadHostSessions();
  } catch (e) {
    state.error = e && e.message ? e.message : String(e);
  } finally {
    state.busy = false; state.loading = false;
  }
  renderAll();
}
async function loadHealth(force = false) {
  if (state.healthLoading) return;
  state.healthLoading = true;
  if (state.view === 'environment' || state.view === 'overview') renderMain();
  try {
    const env = state.envOverride || undefined;
    state.health = await api('/turnstile/health', { env });
    state.healthError = null;
    toast('体检完成', 'ok');
  } catch (e) { state.healthError = e.message; toast('体检失败：' + e.message, 'error'); }
  state.healthLoading = false;
  renderMain();
}
async function loadHostSessions() {
  if (state.hostSessionsLoading) return;
  state.hostSessionsLoading = true;
  if ((state.view === 'overview' || state.view === 'environment') && state.data) renderMain();
  const t0 = performance.now();
  try {
    const r = await fetch('/api/session/list', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'client-request', rpcId: 'turnstile-health', method: 'session/list', payload: { args: { _request: {} } } }) });
    const j = await r.json();
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const items = (j && j.result && j.result.value && j.result.value.items) || [];
    state.hostSessions = { ok: true, ms: Math.round(performance.now() - t0), total: items.length, titled: items.filter((x) => x && x.projections && x.projections.values && x.projections.values.title).length, running: items.filter((x) => x && x.running).length, at: new Date() };
  } catch (e) {
    state.hostSessions = { ok: false, ms: Math.round(performance.now() - t0), error: e && e.message ? e.message : String(e), at: new Date() };
  }
  state.hostSessionsLoading = false;
  if (state.view === 'overview' || state.view === 'environment') renderMain();
}
async function loadProfiles(force = false) {
  try { state.profiles = await api('/turnstile/profiles'); if (state.view === 'environment') renderMain(); }
  catch (e) { if (force) toast('读取 profile 失败：' + e.message, 'error'); }
}
async function loadMiniStatus(force = false) {
  if (state.miniLoading) return;
  state.miniLoading = true; state.miniError = null;
  if (state.view === 'environment') renderMain();
  try {
    const res = await api('/turnstile/run', { method: 'POST', body: { command: 'mini-status', args: {}, dryRun: true }, env: state.envOverride || undefined });
    state.miniStatus = (res && res.data) || res || {};
  } catch (e) { state.miniError = e.message; state.miniStatus = null; }
  state.miniLoading = false;
  if (state.view === 'environment') renderMain();
}
async function loadDiagnose(force = false) {
  if (state.diagnoseLoading) return;
  state.diagnoseLoading = true;
  if (state.view === 'environment') renderMain();
  try {
    state.diagnose = await api('/turnstile/diagnose', { env: state.envOverride || undefined });
  } catch (e) { state.diagnose = { verdict: 'undetermined', missing: e.message, channels: [] }; }
  state.diagnoseLoading = false;
  if (state.view === 'environment') renderMain();
}
async function loadAudit() {
  if (state.auditLoading) return;
  state.auditLoading = true;
  try {
    const res = await api('/turnstile/audit');
    state.audit = (res && (res.entries || res)) || [];
  } catch (e) { state.audit = []; }
  state.auditLoading = false;
  if (state.view === 'history') renderMain();
}
async function recheckIssue(issue) {
  try {
    const res = await api('/turnstile/issue-recheck', { method: 'POST', body: { id: issue.id, domain: issue.domain, subject: issue.subject } });
    const map = { resolved: '复检后已恢复', open: '复检后仍未解决', 'recheck-required': '取证不足，仍需人工确认' };
    toast('复检：' + (map[res.resolution] || res.resolution || '完成'), res.resolution === 'resolved' ? 'ok' : '');
    loadHealth(true);
  } catch (e) { toast('复检失败：' + e.message, 'error'); }
}

async function runReadOnly(key) {
  if (state.lastRun && state.lastRun.busy) return;
  const label = LABELS[key] || key;
  state.lastRun = { name: key, label, busy: true, at: new Date() };
  if (state.view === 'tools') renderMain(); else toast('正在运行：' + label);
  try {
    const env = state.envOverride || undefined;
    const res = await api('/turnstile/run', { method: 'POST', body: { command: key, args: {}, dryRun: true }, env });
    state.lastRun = { name: key, label, busy: false, result: res, at: new Date() };
    if (key === 'gate') await loadAll({ force: true });
    if (key === 'mini-status') state.miniStatus = (res && res.data) || res || {};
    if (key === 'full-scan' || key === 'ai-scan') loadHealth();
    toast(label + '：' + (res && (res.verdict || res.summary || '完成')), res && res.verdict === 'ok' ? 'ok' : res && res.verdict === 'fail' ? 'error' : '');
  } catch (e) {
    state.lastRun = { name: key, label, busy: false, error: e.message || String(e), at: new Date() };
    toast(label + ' 失败：' + (e.message || e), 'error');
  }
  if (state.view === 'tools') renderMain(); else renderTop();
}
async function previewRun(name) {
  const label = LABELS[name] || name;
  try {
    const env = state.envOverride || undefined;
    const res = await api('/turnstile/run', { method: 'POST', body: { command: name, args: {}, dryRun: true }, env });
    if (!res || !res.applyToken) throw new Error((res && (res.summary || res.error)) || '服务端没有签发一次性确认令牌');
    const plan = (res.data && (res.data.plan || res.data.steps)) || [];
    state.modal = { kind: 'run', name, label, preview: res, plan: Array.isArray(plan) ? plan.map(String) : [String(plan)], requiresConfirm: name === 'mini-stop', input: '', error: '' };
    renderModal();
  } catch (e) { toast(label + ' 计划失败：' + (e.message || e), 'error'); }
}
async function confirmRunModal() {
  const m = state.modal; if (!m || m.kind !== 'run') return;
  if (m.requiresConfirm && String((refs.modalInput && refs.modalInput.value) || m.input).trim() !== 'mini') {
    m.error = '确认文字不一致，未执行。'; renderModal(); return;
  }
  m.busy = true; renderModal();
  try {
    const env = state.envOverride || undefined;
    const body = { command: m.name, args: {}, dryRun: false, applyToken: m.preview.applyToken };
    if (m.requiresConfirm) body.confirm = 'mini';
    const res = await api('/turnstile/run', { method: 'POST', body, env });
    state.modal = null; renderModal();
    state.lastRun = { name: m.name, label: m.label, busy: false, result: res, at: new Date() };
    toast(m.label + '：' + (res && (res.summary || res.verdict) || '完成'), 'ok');
    if (m.name === 'mini-start' || m.name === 'mini-stop') { loadMiniStatus(true); }
    if (m.name === 'snapshot-take') loadAudit();
    await loadAll({ force: true });
  } catch (e) {
    m.busy = false; m.error = e.message || String(e); renderModal();
  }
}
async function inspectPlugin(pkg) {
  try {
    const data = await api('/turnstile/inspect?pkg=' + encodeURIComponent(pkg), { env: state.envOverride || undefined });
    state.modal = { kind: 'inspect', pkg, data };
    renderModal();
  } catch (e) { toast('插件检查失败：' + (e.message || e), 'error'); }
}
async function previewToggle(plugin) {
  if (!plugin || state.toggleBusy) return;
  state.toggleBusy = true;
  try {
    const res = await api('/turnstile/toggle', { method: 'POST', body: { package: plugin.name, disable: !plugin.disabled, dryRun: true }, env: state.envOverride || undefined });
    state.modal = { kind: 'toggle', plugin, disable: !plugin.disabled, preview: res, error: '' };
    renderModal();
  } catch (e) { toast('生成补丁预览失败：' + (e.message || e), 'error'); }
  state.toggleBusy = false;
}
async function confirmToggleModal() {
  const m = state.modal; if (!m || m.kind !== 'toggle') return;
  m.busy = true; renderModal();
  try {
    await api('/turnstile/toggle', { method: 'POST', body: { package: m.plugin.name, disable: m.disable, dryRun: false }, env: state.envOverride || undefined });
    state.modal = null; renderModal();
    toast((m.disable ? '已停用 ' : '已启用 ') + m.plugin.name + '；已留备份，重启 DSH 后生效', 'ok');
    await loadAll({ force: true });
  } catch (e) { m.busy = false; m.error = e.message || String(e); renderModal(); }
}

function renderTop() {
  if (!refs.topbar) return;
  const d = state.data;
  const envs = (d && d.environments) || [];
  const cur = d && d.currentEnvironment;
  const currentId = (cur && cur.id) || state.envOverride;
  refs.envSelect.replaceChildren(h('option', { value: '', text: envs.length ? '选择环境…' : '读取中…' }),
    ...envs.map((e) => h('option', { value: e.id, text: (e.kind === 'mini' ? 'mini · ' : '主 DSH · ') + e.name + (e.current ? '（当前）' : '') })));
  refs.envSelect.value = currentId || '';
  refs.envSelect.disabled = !envs.length;
  const conn = refs.conn;
  conn.className = 'pill ' + (state.error ? 'bad' : state.busy ? 'warn' : 'ok');
  conn.replaceChildren(h('i', { class: 'dot' }), state.error ? '连接失败' : state.busy ? '读取中…' : '数据已连接');
  refs.refreshBtn.disabled = state.busy;
  refs.refreshBtn.replaceChildren(icon('refresh', 14), state.busy ? '读取中…' : '刷新');
  refs.autoBtn.classList.toggle('primary', state.autoRefresh);
  refs.autoBtn.textContent = state.autoRefresh ? '自动刷新 30s' : '自动刷新关';
  refs.inspectorBtn.classList.toggle('primary', state.inspectorOpen);
  if (refs.statusProfile) refs.statusProfile.textContent = d && d.profile ? d.profile.name : '—';
  if (refs.statusEnvs) refs.statusEnvs.textContent = envs.length ? envs.length + ' 环境 · 主 ' + envs.filter((e) => e.kind === 'main').length + ' / mini ' + envs.filter((e) => e.kind === 'mini').length : '—';
  if (refs.statusTime) refs.statusTime.textContent = d ? fmtTime(d.generatedAt) : '—';
  if (refs.statusRefresh) refs.statusRefresh.textContent = state.lastRefresh ? timeAgo(state.lastRefresh) : '—';
}
function renderNav() {
  if (!refs.sidebar) return;
  const d = state.data ? derive(state.data, state.health) : null;
  const counts = d ? {
    environment: d.envTotal, plugins: d.counts.total, surfaces: d.surfaces.length,
    checks: d.report ? (d.report.checks || []).length : '', architecture: (state.data.architecture && state.data.architecture.nodes || []).length,
    history: d.history.length, tools: ''
  } : {};
  const nodes = [];
  for (const group of NAV) {
    nodes.push(h('div', { class: 'nav-label', text: group.group }));
    for (const [view, label, iconName] of group.items) {
      nodes.push(h('button', { class: 'nav-btn' + (state.view === view ? ' active' : ''), 'data-testid': 'nav-' + view, onclick: () => setView(view) },
        icon(iconName, 15), h('span', { text: label }), counts[view] !== '' && counts[view] !== undefined ? h('span', { class: 'count', text: String(counts[view]) }) : null));
    }
  }
  nodes.push(h('div', { class: 'side-footer' },
    h('div', { text: 'Turnstile Studio' }),
    h('div', { text: state.data && state.data.profile ? state.data.profile.dir : '等待数据…' })));
  refs.sidebar.replaceChildren(...nodes);
}
function renderMain() {
  if (!refs.main) return;
  if (state.loading && !state.data) {
    refs.main.replaceChildren(h('div', { class: 'card' }, h('div', { class: 'skeleton-line', style: { width: '35%', height: '22px' } }), h('div', { class: 'skeleton-line' }), h('div', { class: 'skeleton-line', style: { width: '80%' } }), h('div', { class: 'skeleton-line', style: { width: '55%' } })));
    return;
  }
  if (state.error && !state.data) {
    refs.main.replaceChildren(h('div', { class: 'card' }, h('h1', { text: '读取失败' }), h('p', { class: 'hint', text: state.error }), h('button', { class: 'btn primary', style: { marginTop: '10px' }, onclick: () => loadAll({ force: true }) }, '重试')));
    return;
  }
  if (!state.data) { refs.main.replaceChildren(h('div', { class: 'empty-state', text: '正在读取…' })); return; }
  const view = VIEWS[state.view] || renderOverview;
  const changedView = state._lastRenderedView !== state.view;
  try { refs.main.replaceChildren(view(ctx)); }
  catch (e) { refs.main.replaceChildren(h('div', { class: 'card' }, h('h1', { text: '视图渲染失败' }), h('pre', { class: 'code-block', text: String(e && e.stack || e) }))); }
  state._lastRenderedView = state.view;
  if (changedView && !state._keepScroll) refs.main.scrollTop = 0;
  state._keepScroll = false;
}
function renderInspector() {
  if (!refs.inspector) return;
  const s = state.selected;
  const head = h('div', { class: 'inspector-head' }, h('h2', { text: '属性检查器' }), h('button', { class: 'btn sm plain icon', title: '关闭', onclick: closeInspector }, icon('close', 14)));
  if (!s) {
    refs.inspector.replaceChildren(head, h('div', { class: 'inspector-empty', text: '选中一个插件、UI 面、检查项或架构节点。这里会显示属性、发现与可执行动作。' }));
    return;
  }
  const props = Object.entries(s.properties || {});
  const kv = props.length ? h('dl', { class: 'kv' }, props.flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: typeof v === 'object' ? JSON.stringify(v) : String(v) })])) : h('p', { class: 'hint', text: '没有额外属性。' });
  const sections = [
    head,
    h('div', { class: 'inspector-title', text: s.title || '' }),
    h('div', { style: { display: 'flex', gap: '5px', flexWrap: 'wrap', margin: '8px 0' } }, pill(s.kind || 'item', 'accent')),
    h('div', { class: 'section-title', style: { margin: '10px 0 6px' } }, '值 / 状态'),
    kv
  ];
  if (s.findings && s.findings.length) {
    sections.push(h('div', { class: 'section-title', style: { margin: '12px 0 6px' } }, '发现 · ' + s.findings.length));
    for (const f of s.findings) {
      const src = f.locator ? { file: f.locator.file, line: f.locator.line } : (f.file ? { file: f.file, line: f.line } : null);
      sections.push(h('div', { class: 'finding' },
        h('div', { class: 'finding-msg', text: f.message || f.summary || f.ruleId || '未提供描述' }),
        h('div', { class: 'finding-meta' },
          f.severity ? pill(f.severity, f.severity === 'error' ? 'bad' : f.severity === 'warning' ? 'warn' : 'muted') : null,
          f.ruleId ? h('span', { class: 'mono', text: f.ruleId }) : null,
          f.plugin ? h('span', { class: 'mono', text: f.plugin }) : null),
        f.fix && f.fix.snippet ? h('pre', { class: 'code-block', text: f.fix.snippet }) : null,
        f.evidence ? h('details', { style: { marginTop: '6px' } }, h('summary', { class: 'hint', style: { cursor: 'pointer' } }, '证据'), h('pre', { class: 'code-block', text: JSON.stringify(f.evidence, null, 2).slice(0, 4000) })) : null,
        src ? sourceLink(src, '定位 · ' + src.file + (src.line ? ':' + src.line : '')) : null));
    }
  }
  const actions = [];
  if (s.archId) actions.push(h('button', { class: 'btn sm', onclick: () => openNode(s.archId) }, icon('tree', 12), '在深层架构中定位'));
  if (s.kind === 'plugin' && s.plugin) {
    actions.push(h('button', { class: 'btn sm ' + (s.plugin.disabled ? '' : 'danger'), disabled: state.toggleBusy, onclick: () => previewToggle(s.plugin) }, s.plugin.disabled ? '预览启用 patch' : '预览停用 patch'));
    actions.push(h('button', { class: 'btn sm', onclick: () => inspectPlugin(s.plugin.name) }, icon('search', 12), '检查实现骨架'));
  }
  if (s.source) actions.push(sourceLink(s.source, '打开源码 · ' + s.source.file + (s.source.line ? ':' + s.source.line : '')));
  if (s.kind === 'check') actions.push(h('button', { class: 'btn sm', onclick: () => copy('node tools/preflight.mjs "' + (state.data.profile ? state.data.profile.dir : '') + '"', '预检命令') }, icon('copy', 12), '复制预检命令'));
  if (s.kind === 'surface') {
    const names = String((s.properties && s.properties['插件']) || '').split(',').map((x) => x.trim()).filter(Boolean);
    if (names.length) actions.push(h('button', { class: 'btn sm', onclick: () => { state.view = 'plugins'; state.query = names[0]; if (refs.search) refs.search.value = names[0]; try { history.replaceState(null, '', '#view=plugins'); } catch {} sceneRender(); } }, '查看相关插件'));
  }
  if (s.kind === 'arch' && s.source) actions.push(h('button', { class: 'btn sm', onclick: () => copy(s.source.file + ':' + (s.source.line || 1), '源码位置') }, icon('copy', 12), '复制位置'));
  if (actions.length) sections.push(h('div', { class: 'section-title', style: { margin: '12px 0 6px' } }, '动作'), h('div', { class: 'action-stack', style: { display: 'grid', gap: '6px' } }, actions));
  refs.inspector.replaceChildren(...sections);
}

function codeOf(x) {
  if (x === null || x === undefined) return '';
  if (Array.isArray(x)) return x.join('\n');
  if (typeof x === 'string') return x;
  try { return JSON.stringify(x, null, 2); } catch { return String(x); }
}
function closeModal() { if (state.modal && state.modal.busy) return; state.modal = null; renderModal(); }
function renderModal() {
  if (!refs.modalLayer) return;
  const m = state.modal;
  if (!m) { refs.modalLayer.replaceChildren(); refs.modalInput = null; return; }
  const backdrop = h('div', { class: 'modal-backdrop', onclick: (e) => { if (e.target === backdrop) closeModal(); } });
  let modal;
  if (m.kind === 'run') {
    modal = h('div', { class: 'modal' },
      h('h2', { text: m.label }),
      h('p', { class: 'hint', text: '写操作先预览计划；确认后带一次性令牌执行。' }),
      h('div', { class: 'modal-body' },
        h('div', { class: 'code-block', text: (m.plan || []).join('\n') || '（无计划详情）' }),
        m.requiresConfirm ? h('div', { style: { marginTop: '10px' } },
          h('p', { class: 'hint', text: '高危操作：请输入 mini 以确认停止。' }),
          refs.modalInput = h('input', { class: 'search', style: { paddingLeft: '10px', marginTop: '6px' }, placeholder: '输入 mini', oninput: (e) => { m.input = e.target.value; if (refs.modalConfirm) refs.modalConfirm.disabled = e.target.value.trim() !== 'mini'; } })) : null,
        m.error ? h('div', { class: 'finding', style: { marginTop: '10px' } }, h('div', { class: 'finding-msg', text: m.error })) : null),
      h('div', { class: 'modal-actions' },
        h('button', { class: 'btn', disabled: m.busy, onclick: closeModal }, '取消'),
        refs.modalConfirm = h('button', { class: 'btn ' + (m.requiresConfirm ? 'danger' : 'primary'), disabled: m.busy || (m.requiresConfirm && String(m.input || '').trim() !== 'mini' && true), onclick: confirmRunModal }, m.busy ? '执行中…' : '确认执行')));
  } else if (m.kind === 'inspect') {
    const d = m.data || {};
    const line = (k, v) => [h('dt', { text: k }), h('dd', { text: Array.isArray(v) ? (v.length ? v.join(', ') : '（无）') : (v === '' || v == null ? '（无）' : String(v)) })];
    modal = h('div', { class: 'modal' },
      h('h2', { text: '插件检查 · ' + m.pkg }),
      h('p', { class: 'hint', text: '声明 / inject 面 / patch 行 / slot / 类名（只读）' }),
      h('div', { class: 'modal-body', style: { maxHeight: '56vh', overflow: 'auto' } },
        h('dl', { class: 'kv' },
          line('插件', d.pkg + (d.version ? ' @ ' + d.version : '')),
          line('状态', (d.installed ? '已安装' : '未安装') + (d.inBundles ? ' · 在 bundles' : '') + (d.disabled ? ' · 已停用' : '')),
          line('inject 面', (d.injects || []).map((x) => String(x).replace('@deepseek-ai/dsh-client-', ''))),
          line('patch 行', d.patchRows || []), line('入口', d.entry), line('slot', d.slotKeys || []), line('类名', (d.classNames || []).slice(0, 20)))),
      h('div', { class: 'modal-actions' }, h('button', { class: 'btn', onclick: closeModal }, '关闭')));
  } else if (m.kind === 'toggle') {
    modal = h('div', { class: 'modal' },
      h('h2', { text: (m.disable ? '停用插件 · ' : '启用插件 · ') + m.plugin.name }),
      h('p', { class: 'hint', text: '以下为 cordis.patch.yml 变更预览；确认后写入并保留备份，重启 DSH 生效。' }),
      h('div', { class: 'modal-body' },
        h('div', { class: 'section-title', style: { marginTop: 0 } }, '变更前'),
        h('pre', { class: 'code-block', text: codeOf(m.preview && m.preview.before) || '（无）' }),
        h('div', { class: 'section-title' }, '变更后'),
        h('pre', { class: 'code-block', text: codeOf(m.preview && m.preview.after) || '（无）' }),
        m.error ? h('div', { class: 'finding', style: { marginTop: '10px' } }, h('div', { class: 'finding-msg', text: m.error })) : null),
      h('div', { class: 'modal-actions' },
        h('button', { class: 'btn', disabled: m.busy, onclick: closeModal }, '取消'),
        h('button', { class: 'btn primary', disabled: m.busy, onclick: confirmToggleModal }, m.busy ? '应用中…' : '确认写入 patch')));
  }
  backdrop.append(modal);
  refs.modalLayer.replaceChildren(backdrop);
}
function renderToasts() {
  if (!refs.toastLayer) return;
  refs.toastLayer.replaceChildren(...state.toasts.map((t) => h('div', { class: 'toast ' + (t.kind || ''), text: t.text })));
}

function toggleAuto() {
  state.autoRefresh = !state.autoRefresh;
  renderTop();
  renderNav();
  renderMain();
  toast(state.autoRefresh ? '已开启自动刷新（30s）' : '已暂停自动刷新');
}
function buildShell() {
  refs.app = h('div', { class: 'app', id: 'app' });
  const menuBtn = h('button', { class: 'btn icon plain mobile-only', title: '导航', onclick: () => { state.sidebarOpen = !state.sidebarOpen; updateWorkspaceClass(); } }, icon('menu', 17));
  refs.envSelect = h('select', { class: 'env-select', 'aria-label': '环境', onchange: (e) => setEnv(e.target.value) });
  refs.search = h('input', { class: 'search', 'data-testid': 'global-search', type: 'search', placeholder: '筛选当前视图：插件、UI 面、检查、节点… (Ctrl+K)', 'aria-label': '筛选', oninput: debounce(() => { state.query = refs.search.value.trim(); if (state.view === 'plugins' || state.view === 'surfaces' || state.view === 'checks' || state.view === 'architecture') renderMain(); }, 140) });
  refs.conn = h('span', { class: 'pill', 'data-testid': 'connection' }, h('i', { class: 'dot' }), '连接中');
  refs.refreshBtn = h('button', { class: 'btn primary', onclick: () => loadAll({ force: true }) }, icon('refresh', 14), '刷新');
  refs.autoBtn = h('button', { class: 'btn', onclick: toggleAuto }, '自动刷新 30s');
  refs.inspectorBtn = h('button', { class: 'btn icon', title: '属性检查器', onclick: () => { state.inspectorOpen = !state.inspectorOpen; renderTop(); updateWorkspaceClass(); } }, icon('file', 15));
  const top = h('header', { class: 'topbar' },
    menuBtn,
    h('div', { class: 'brand' }, h('div', { class: 'brand-mark', text: 'TS' }), h('div', {}, h('div', { class: 'brand-name', text: 'TURNSTILE' }), h('div', { class: 'brand-sub', text: 'PLUGIN WORKBENCH' }))),
    h('div', { class: 'env-select-wrap' }, refs.envSelect),
    h('div', { class: 'search-wrap' }, icon('search', 14), refs.search),
    h('div', { class: 'top-actions' },
      refs.conn,
      refs.autoBtn,
      refs.refreshBtn,
      h('a', { class: 'btn icon', href: '/turnstile/builder', target: '_blank', rel: 'noopener', title: '打开搭建器' }, icon('external', 15)),
      refs.inspectorBtn));
  refs.topbar = top;
  refs.sidebar = h('aside', { class: 'sidebar', id: 'nav', 'data-testid': 'nav' });
  refs.main = h('main', { class: 'main', id: 'main', 'data-testid': 'main' });
  refs.inspector = h('aside', { class: 'inspector', id: 'inspector', 'data-testid': 'inspector' });
  refs.workspace = h('div', { class: 'workspace' }, refs.sidebar, refs.main, refs.inspector);
  const status = h('footer', { class: 'statusbar' },
    h('span', {}, 'Profile ', refs.statusProfile = h('b', {}, '—')),
    h('span', {}, '环境 ', refs.statusEnvs = h('b', {}, '—')),
    h('span', {}, '数据 ', refs.statusTime = h('b', {}, '—')),
    h('span', {}, '刷新 ', refs.statusRefresh = h('b', {}, '—')),
    h('span', { class: 'grow' }),
    h('span', {}, 'Turnstile Studio · 单一数据源'));
  refs.modalLayer = h('div', { id: 'modal-layer' });
  refs.toastLayer = h('div', { class: 'toast-wrap' });
  refs.app.append(top, refs.workspace, status, refs.modalLayer, refs.toastLayer);
  document.body.replaceChildren(refs.app);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (state.modal) closeModal(); else if (state.sidebarOpen) { state.sidebarOpen = false; updateWorkspaceClass(); } }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); refs.search && refs.search.focus(); }
  });
  window.addEventListener('hashchange', () => {
    const v = initialView();
    if (v !== state.view) { state.view = v; state.query = ''; if (refs.search) refs.search.value = ''; renderAll(); }
  });
}
function renderAll() {
  renderTop();
  renderNav();
  renderMain();
  renderInspector();
  renderModal();
  renderToasts();
  updateWorkspaceClass();
}
async function boot() {
  buildShell();
  renderAll();
  await loadAll({ force: true });
  setInterval(() => {
    if (state.autoRefresh && !state.busy && !state.modal && document.visibilityState !== 'hidden') loadAll({ force: true });
  }, 30000);
}
boot();
