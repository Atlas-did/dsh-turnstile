// Turnstile Studio — view renderers. Each view is a pure function of ctx.
import { h, icon, fmtMs, fmtTime, timeAgo, shortPath, pill, card, pageHead, stat, emptyState, pluginState, checkState } from './core.js';
import { ring, bars, donut, legend, timeline } from './charts.js';

export function renderOverview(ctx) {
  const { data, health, d } = ctx;
  const gate = d.gates;
  const verdict = gate.verdict;
  const ok = verdict === 'clear';
  const color = ok ? 'var(--green)' : verdict === 'blocked' ? 'var(--red)' : 'var(--amber)';
  const ringEl = ring({ value: gate.pass, max: Math.max(1, gate.total), size: 124, color, label: gate.pass + '/' + gate.total, sub: 'PASS' });
  const gateCard = card('门禁状态', data.report ? '报告 ' + timeAgo(data.report.generatedAt) : '无报告',
    h('div', { class: 'gate-top' }, ringEl,
      h('div', { class: 'gate-copy' },
        h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center', marginBottom: '6px', flexWrap: 'wrap' } },
          pill(ok ? '检查通过' : verdict === 'blocked' ? '存在阻塞' : '待检查', ok ? 'ok' : verdict === 'blocked' ? 'bad' : 'warn', true),
          pill(data.profile ? data.profile.name : '—', 'info', false)),
        h('div', { class: 'gate-meta', text: data.report
          ? '阻塞 ' + gate.block + ' · 警告 ' + gate.warn + ' · 通过 ' + gate.pass + '；' + (data.report.checks || []).length + ' 项检查'
          : '尚未生成门禁报告；在「门禁检查」运行一次。' }),
        h('div', { class: 'gate-meta mono', style: { marginTop: '4px' }, text: data.profile ? shortPath(data.profile.dir, 58) : '' })),
      h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
        h('button', { class: 'btn primary sm', onclick: () => ctx.runReadOnly('gate') }, icon('refresh', 13), '运行门禁'),
        h('button', { class: 'btn sm', onclick: () => ctx.setView('checks') }, '检查明细'))),
    h('div', { class: 'gate-checks' },
      h('div', { class: 'mini' }, h('b', { text: gate.pass }), h('span', {}, '通过')),
      h('div', { class: 'mini' }, h('b', { text: gate.warn, style: gate.warn ? 'color:var(--amber)' : '' }), h('span', {}, '警告')),
      h('div', { class: 'mini' }, h('b', { text: gate.block, style: gate.block ? 'color:var(--red)' : '' }), h('span', {}, '阻塞'))));
  const stats = h('div', { class: 'stat-grid', style: { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' } },
    stat('插件总数', d.counts.total, '运行 ' + d.counts.active + ' · 停用 ' + d.counts.disabled + ' · 缺失 ' + d.counts.missing, 'cyan'),
    stat('UI 面', d.surfaces.length, d.contestedSurfaces + ' 处共享 · 最热 ' + (d.hottest ? d.hottest.count : 0), d.contestedSurfaces ? 'amber' : ''),
    stat('环境', d.envTotal, '主 DSH ' + d.mainEnvs + ' · mini ' + d.miniEnvs, 'blue'),
    stat('健康', d.health.fail, '警告 ' + d.health.warn + ' · 通过 ' + d.health.pass, d.health.fail ? 'red' : d.health.warn ? 'amber' : 'green'));
  const hot = (d.surfaces || []).slice(0, 7).map((x) => ({ label: x.surface, value: x.count, tone: x.count > 10 ? 'bad' : x.contested ? 'warn' : '', hint: x.count + ' 个插件声明' + (x.contested ? '（共享）' : '') }));
  const hotCard = card('UI 面占用 · Top 7', '越靠右越热', hot.length ? bars(hot, { max: Math.max(1, ...hot.map((x) => x.value)) }) : emptyState('没有 UI 面数据'));
  const pluginDonut = card('插件构成', d.counts.total + ' 个 bundle',
    h('div', { style: { display: 'flex', alignItems: 'center', gap: '18px' } },
      donut({ size: 112, centerLabel: String(d.counts.total), centerSub: '插件', segments: [
        { label: '运行', value: d.counts.active, color: 'var(--green)' },
        { label: '停用', value: d.counts.disabled, color: 'var(--amber)' },
        { label: '缺失', value: d.counts.missing, color: 'var(--faint)' },
        { label: '跳过', value: d.counts.skipped, color: 'var(--red)' }
      ] }),
      h('div', { style: { flex: 1 } }, legend([
        { label: '运行', value: d.counts.active, color: 'var(--green)' },
        { label: '停用', value: d.counts.disabled, color: 'var(--amber)' },
        { label: '缺失', value: d.counts.missing, color: 'var(--faint)' },
        { label: '引擎跳过', value: d.counts.skipped, color: 'var(--red)' }
      ]))));
  const slow = (d.checks || []).slice().sort((a, b) => (b.ms || 0) - (a.ms || 0)).slice(0, 6).map((c) => ({ label: c.name, value: Math.round(c.ms || 0), tone: (c.ms || 0) > 5000 ? 'bad' : '', hint: fmtMs(c.ms) }));
  const slowCard = card('检查耗时 · Top 6', '慢检查是宿主阻塞风险', slow.length ? bars(slow, { format: fmtMs }) : emptyState('没有检查数据'));
  return h('div', {},
    pageHead('控制台总览', (data.profile ? data.profile.name + ' · ' : '') + (data.environments ? data.environments.length + ' 个环境' : '') + ' · 数据 ' + timeAgo(data.generatedAt),
      h('button', { class: 'btn primary', onclick: () => ctx.refresh() }, icon('refresh', 14), '刷新')),
    h('div', { class: 'grid cols-hero' }, gateCard, h('div', { class: 'grid' }, stats)),
    h('div', { class: 'section-title' }, '可视化'),
    h('div', { class: 'grid cols-2' }, hotCard, h('div', { class: 'grid' }, pluginDonut, slowCard)),
    h('div', { class: 'section-title' }, '快捷区'),
    h('div', { class: 'grid cols-2' },
      card('环境与健康', '环境管家', envMini(ctx), healthMini(ctx)),
      h('div', { class: 'grid' }, hostMini(ctx), card('最近发现', '来自体检', issueMini(ctx)))),
    historyMini(ctx));
}

function hostMini(ctx) {
  const hs = ctx.state.hostSessions;
  const loading = ctx.state.hostSessionsLoading;
  const slow = hs && hs.ms > 1500;
  const bad = hs && (!hs.ok || slow);
  const label = !hs ? '待检测' : !hs.ok ? '会话接口失败' : slow ? '响应偏慢' : '会话接口正常';
  const kind = !hs ? 'muted' : !hs.ok ? 'bad' : slow ? 'warn' : 'ok';
  return card('宿主会话 · 侧边栏数据源', '/api/session/list',
    h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' } },
      pill(label, kind, true),
      hs ? h('span', { class: 'mono faint', text: hs.ms + ' ms' }) : null,
      hs && hs.ok ? h('span', { class: 'hint', text: hs.total + ' 个会话 · 有标题 ' + hs.titled + ' · 运行中 ' + hs.running }) : null),
    hs && hs.error ? h('p', { class: 'hint', text: hs.error }) : null,
    h('p', { class: 'hint', text: '快速排查「侧边栏对话没有」：该接口慢 / 失败或会话数为 0，优先检查宿主是否被插件同步任务阻塞。' }),
    h('div', { style: { display: 'flex', gap: '6px', marginTop: '9px' } },
      h('button', { class: 'btn sm', disabled: loading, onclick: () => ctx.loadHostSessions() }, icon('refresh', 12), loading ? '检测中…' : '重测'),
      !bad ? null : h('button', { class: 'btn sm primary', onclick: () => ctx.setView('tools') }, '打开诊断工具')));
}
function envMini(ctx) {
  const envs = ctx.data.environments || [];
  const cur = ctx.data.currentEnvironment;
  const rows = envs.slice(0, 8).map((e) => h('div', { class: 'list-item clickable', onclick: () => ctx.setEnv(e.id) },
    h('div', { class: 'grow' },
      h('div', { class: 'title' }, h('span', { class: 'mono', text: e.name }), e.current ? ' ' : '', e.current ? pill('当前', 'accent') : null),
      h('div', { class: 'desc', text: (e.kind === 'mini' ? 'mini' : '主 DSH') + ' · ' + e.bundles + ' bundle · ' + e.rows + ' 行 · ' + e.disabled + ' 停用' })),
    icon('chevron', 14)));
  return h('div', {},
    h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '9px' } },
      pill((cur ? cur.name : '未选择') + ' · 当前', 'accent', true),
      h('span', { class: 'hint' }, envs.length + ' 个环境')),
    rows.length ? h('div', { class: 'list' }, rows) : emptyState('没有发现环境'),
    h('div', { style: { marginTop: '10px' } }, h('button', { class: 'btn sm', onclick: () => ctx.setView('environment') }, '打开环境管家', icon('chevron', 12))));
}
function healthMini(ctx) {
  const hh = ctx.d.health;
  const total = Math.max(1, hh.total);
  return h('div', { style: { marginTop: '12px', paddingTop: '12px', borderTop: '1px solid var(--line)' } },
    h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' } },
      h('span', { class: 'hint' }, '健康体检'),
      h('button', { class: 'btn sm plain', onclick: () => ctx.loadHealth() }, '重新体检')),
    h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
      pill('通过 ' + hh.pass, 'ok'), pill('警告 ' + hh.warn, hh.warn ? 'warn' : 'muted'), pill('失败 ' + hh.fail, hh.fail ? 'bad' : 'muted'), hh.skip ? pill('跳过 ' + hh.skip, 'muted') : null),
    bars([
      { label: '通过', value: hh.pass, tone: '', },
      { label: '警告', value: hh.warn, tone: 'warn' },
      { label: '失败', value: hh.fail, tone: 'bad' }
    ], { max: total }));
}
function issueMini(ctx) {
  const hh = ctx.health;
  const g = (hh && hh.issueGroups) || {};
  const list = [...(g.needsAction || []), ...(g.needsReview || [])].slice(0, 4);
  if (!list.length && hh && !(hh.issues || []).length) {
    return h('div', {},
      h('p', { class: 'hint', text: '当前没有需要处理或了解的体检问题。' }),
      h('button', { class: 'btn sm', style: { marginTop: '8px' }, onclick: () => ctx.setView('environment') }, '查看环境体检'));
  }
  return h('div', {},
    h('div', { class: 'list' }, list.map((it) => h('div', { class: 'list-item' },
      h('div', { class: 'grow' },
        h('div', { class: 'title', text: it.summary || it.id }),
        h('div', { class: 'desc', text: it.impact || '' }))))),
    h('button', { class: 'btn sm', style: { marginTop: '10px' }, onclick: () => ctx.setView('environment') }, '打开环境管家'));
}
function historyMini(ctx) {
  const hist = ctx.d.history || [];
  if (!hist.length) return null;
  return h('div', { class: 'grid', style: { marginTop: '12px' } },
    card('门禁历史', hist.length + ' 条记录', timeline(hist), h('button', { class: 'btn sm', style: { marginTop: '8px' }, onclick: () => ctx.setView('history') }, '查看全部')));
}

export function renderEnvironment(ctx) {
  const data = ctx.data;
  const envs = data.environments || [];
  const main = envs.filter((e) => e.kind === 'main');
  const mini = envs.filter((e) => e.kind === 'mini');
  const cur = data.currentEnvironment;
  if (!ctx.state.miniStatus && !ctx.state.miniLoading) setTimeout(() => ctx.loadMiniStatus(), 0);
  const envCard = (e) => h('button', { class: 'env-card' + (e.current ? ' current' : ''), onclick: () => ctx.setEnv(e.id), title: e.dir },
    h('div', { class: 'name' }, h('span', { text: e.name }), pill(e.kind === 'mini' ? 'mini' : '主 DSH', e.kind === 'mini' ? 'info' : 'muted'), e.current ? pill('当前', 'accent') : null),
    h('div', { class: 'meta', text: e.bundles + ' bundle · ' + e.rows + ' 行 · 停用 ' + e.disabled }),
    h('div', { class: 'path', text: e.dir }));
  const head = pageHead('环境管家', '选择主 DSH 或 mini 的 profile；查看体量、体检与 mini 控制。',
    h('button', { class: 'btn', onclick: () => ctx.loadHealth(true) }, icon('check', 14), '重新体检'),
    h('button', { class: 'btn primary', onclick: () => ctx.loadProfiles(true) }, icon('refresh', 14), '刷新 profile'));
  const envsCard = card('全部环境 · ' + envs.length, '主 DSH ' + main.length + ' · mini ' + mini.length,
    h('div', { class: 'section-title', style: { marginTop: 0 } }, '主 DSH'),
    h('div', { class: 'env-grid' }, main.map(envCard)),
    h('div', { class: 'section-title' }, 'mini-harness'),
    h('div', { class: 'env-grid' }, mini.length ? mini.map(envCard) : emptyState('未发现 mini 环境')));
  const curCard = cur ? card('当前环境 · ' + cur.name, cur.kind === 'mini' ? 'mini-harness' : '主 DSH',
    h('dl', { class: 'kv' },
      h('dt', {}, 'Profile'), h('dd', { text: cur.dir }),
      h('dt', {}, 'Bundle / 行'), h('dd', { text: cur.bundles + ' / ' + cur.rows + '（停用 ' + cur.disabled + '）' }),
      h('dt', {}, '状态根'), h('dd', { text: (data.state && data.state.dir) || '—' }),
      h('dt', {}, '当前'), h('dd', { text: cur.current ? '是' : '否' })),
    h('div', { style: { display: 'flex', gap: '6px', marginTop: '10px', flexWrap: 'wrap' } },
      h('button', { class: 'btn sm', onclick: () => ctx.copy('node tools/preflight.mjs "' + cur.dir + '"', '预检命令') }, icon('copy', 12), '复制预检命令'),
      h('button', { class: 'btn sm', onclick: () => ctx.copy('node tools/doctor.mjs --dir "' + cur.dir + '"', '体检命令') }, icon('copy', 12), '复制体检命令'))) : emptyState('未选择环境');
  const miniCard = miniControl(ctx);
  const healthCard = healthPanel(ctx);
  return h('div', {}, head,
    h('div', { class: 'grid' }, envsCard),
    h('div', { class: 'grid cols-2', style: { marginTop: '12px' } }, curCard, miniCard),
    h('div', { class: 'grid cols-hero', style: { marginTop: '12px' } }, healthCard, diagnosePanel(ctx)));
}

function miniControl(ctx) {
  const j = ctx.state.miniStatus || null;
  const loading = ctx.state.miniLoading;
  const running = !!(j && j.running === true);
  const body = loading && !j ? h('div', {}, h('div', { class: 'skeleton-line' }), h('div', { class: 'skeleton-line', style: { width: '60%' } }))
    : h('div', {},
      h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px', flexWrap: 'wrap' } },
        pill(running ? 'mini 运行中' : 'mini 未运行', running ? 'ok' : 'muted', true),
        j && j.port ? h('span', { class: 'mono faint', text: '端口 ' + j.port }) : null,
        j && j.pid ? h('span', { class: 'mono faint', text: 'PID ' + j.pid }) : null),
      j && j.url && running ? h('div', { class: 'code-block', text: j.url }) : null,
      j && !running && j.staleUrl ? h('p', { class: 'hint', text: '日志里有旧地址，但未通过存活检查。' }) : null,
      h('div', { class: 'toolbar', style: { marginTop: '10px' } },
        h('button', { class: 'btn sm', onclick: () => ctx.loadMiniStatus(true), disabled: loading }, icon('refresh', 12), '检查状态'),
        h('button', { class: 'btn sm primary', disabled: running || loading, onclick: () => ctx.previewRun('mini-start') }, '启动 mini'),
        h('button', { class: 'btn sm danger', disabled: !running || loading, onclick: () => ctx.previewRun('mini-stop') }, '停止 mini'),
        running && j && j.url ? h('a', { class: 'btn sm', href: j.url, target: '_blank', rel: 'noopener' }, icon('external', 12), '打开 mini') : null));
  return card('mini 实验场', '端口 18770', body);
}
function healthPanel(ctx) {
  const hh = ctx.health;
  const loading = ctx.state.healthLoading;
  if (loading && !hh) return card('健康体检', '读取中', h('div', {}, h('div', { class: 'skeleton-line' }), h('div', { class: 'skeleton-line', style: { width: '70%' } })));
  const summary = (hh && hh.summary) || {};
  const groups = (hh && hh.issueGroups) || { needsAction: [], needsReview: [], unknown: [] };
  const items = (hh && hh.items) || [];
  const pits = (hh && hh.pits) || [];
  const total = Math.max(1, (summary.pass || 0) + (summary.warn || 0) + (summary.fail || 0) + (summary.skip || 0));
  const issueList = (arr, kind) => (arr || []).map((it) => h('div', { class: 'finding' },
    h('div', { class: 'finding-msg', text: it.summary || it.id }),
    h('div', { class: 'finding-meta' },
      pill(it.severity || kind, it.severity === 'error' ? 'bad' : 'warn'),
      h('span', { text: it.domain || '' }),
      h('button', { class: 'btn sm plain', onclick: () => ctx.recheckIssue(it) }, '复检'))));
  return card('健康体检', hh ? (summary.pass || 0) + ' 通过 / ' + (summary.warn || 0) + ' 警告 / ' + (summary.fail || 0) + ' 失败' : '尚未体检',
    h('div', { style: { display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' } },
      ring({ value: Number(summary.pass || 0), max: total, size: 96, stroke: 9, color: Number(summary.fail || 0) ? 'var(--red)' : Number(summary.warn || 0) ? 'var(--amber)' : 'var(--green)', label: String(summary.pass || 0), sub: 'PASS' }),
      h('div', { style: { flex: 1, minWidth: '180px' } },
        h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '8px' } },
          pill('通过 ' + (summary.pass || 0), 'ok'), pill('警告 ' + (summary.warn || 0), summary.warn ? 'warn' : 'muted'), pill('失败 ' + (summary.fail || 0), summary.fail ? 'bad' : 'muted'), summary.skip ? pill('跳过 ' + summary.skip, 'muted') : null),
        bars([{ label: '通过', value: summary.pass || 0 }, { label: '警告', value: summary.warn || 0, tone: 'warn' }, { label: '失败', value: summary.fail || 0, tone: 'bad' }], { max: total }))),
    groups.needsAction && groups.needsAction.length ? h('div', { class: 'section-title' }, '需要处理 · ' + groups.needsAction.length) : null,
    ...issueList(groups.needsAction, 'error'),
    groups.needsReview && groups.needsReview.length ? h('div', { class: 'section-title' }, '需要了解 · ' + groups.needsReview.length) : null,
    ...issueList(groups.needsReview, 'warn'),
    pits.length ? h('div', { class: 'section-title' }, '已知坑位检查') : null,
    pits.length ? h('div', { class: 'list' }, pits.map((p) => h('div', { class: 'list-item' }, h('div', { class: 'grow' },
      h('div', { class: 'title' }, pill(p.level || 'info', p.level === 'fail' ? 'bad' : p.level === 'warn' ? 'warn' : 'muted'), ' ', p.id || '')),
      h('div', { class: 'desc', text: p.message || '' })))) : null,
    items.length ? h('details', { style: { marginTop: '10px' } }, h('summary', { class: 'hint', style: { cursor: 'pointer' } }, '全部体检项 · ' + items.length), h('div', { class: 'list', style: { marginTop: '8px' } },
      items.map((it) => h('div', { class: 'list-item' }, h('div', { class: 'grow' },
        h('div', { class: 'title' }, pill(it.level || 'info', it.level === 'pass' ? 'ok' : it.level === 'fail' ? 'bad' : it.level === 'warn' ? 'warn' : 'muted'), ' ', h('span', { class: 'mono', text: it.id || '' })),
        h('div', { class: 'desc', text: it.message || '' }), it.next ? h('div', { class: 'desc mono', text: 'next: ' + it.next }) : null))))) : null,
    h('div', { style: { marginTop: '10px' } }, h('button', { class: 'btn sm', onclick: () => ctx.loadHealth(true), disabled: loading }, icon('check', 12), loading ? '体检中…' : '开始体检')));
}

function diagnosePanel(ctx) {
  const dg = ctx.state.diagnose;
  const loading = ctx.state.diagnoseLoading;
  const verdict = dg ? dg.verdict : null;
  const tone = verdict === 'healthy' ? 'ok' : verdict === 'failing' ? 'bad' : 'warn';
  const body = dg
    ? h('div', {},
      h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap' } },
        pill('结论 ' + (verdict || 'unknown'), tone, true),
        h('span', { class: 'hint' }, (dg.records || 0) + ' 条记录 · ' + (dg.files || 0) + ' 个文件')),
      dg.missing ? h('p', { class: 'hint', text: dg.missing }) : null,
      (dg.channels || []).length ? h('div', { class: 'list' }, dg.channels.slice(0, 8).map((c) => h('div', { class: 'list-item' },
        h('div', { class: 'grow' },
          h('div', { class: 'title' }, h('span', { class: 'mono', text: c.id || c.label || '' }), ' ', pill(c.verdict || 'unknown', c.verdict === 'healthy' ? 'ok' : c.verdict === 'failing' ? 'bad' : 'warn')),
          h('div', { class: 'desc', text: (c.summary || c.label || '') + (c.records != null ? ' · ' + c.records + ' 条' : '') }))))) : h('p', { class: 'hint', text: '没有可展示的通道。' }),
      (dg.actions || []).length ? h('div', { class: 'section-title' }, '建议动作') : null,
      (dg.actions || []).length ? h('div', { class: 'list' }, dg.actions.slice(0, 6).map((a) => h('div', { class: 'list-item' }, h('div', { class: 'grow' },
        h('div', { class: 'title', text: a.label || a.title || String(a) }), h('div', { class: 'desc mono', text: a.command || '' }))))) : null)
    : h('p', { class: 'hint', text: '读取 AA 与桥接日志，按通道给结论。' });
  return card('诊断 · 日志与通道', loading ? '诊断中…' : '',
    body,
    h('div', { style: { marginTop: '10px' } }, h('button', { class: 'btn sm', onclick: () => ctx.loadDiagnose(true), disabled: loading }, icon('terminal', 12), loading ? '诊断中…' : '跑诊断')));
}
export function renderPlugins(ctx) {
  const all = ctx.data.plugins || [];
  const q = (ctx.state.query || '').toLowerCase();
  const filter = ctx.state.pluginFilter || 'all';
  const sort = ctx.state.pluginSort || { key: 'name', dir: 1 };
  const stMap = { all: () => true, active: (p) => pluginState(p).key === 'active', disabled: (p) => p.disabled, missing: (p) => p.missing, skipped: (p) => p.engineSkipped };
  let list = all.filter((p) => (stMap[filter] || stMap.all)(p));
  if (q) list = list.filter((p) => (p.name + ' ' + (p.version || '') + ' ' + (p.ui || []).join(' ')).toLowerCase().includes(q));
  const keyOf = (p) => sort.key === 'ui' ? (p.ui || []).length : sort.key === 'rows' ? (p.rows || []).length : sort.key === 'state' ? pluginState(p).key : p.name.toLowerCase();
  list = list.slice().sort((a, b) => { const x = keyOf(a), y = keyOf(b); return (x < y ? -1 : x > y ? 1 : 0) * sort.dir; });
  const setFilter = (f) => { ctx.state.pluginFilter = f; ctx.render(); };
  const setSort = (key) => { ctx.state.pluginSort = { key, dir: ctx.state.pluginSort && ctx.state.pluginSort.key === key ? -ctx.state.pluginSort.dir : 1 }; ctx.render(); };
  const th = (label, key) => h('th', { class: 'sortable', onclick: () => setSort(key) }, label + (sort.key === key ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''));
  const rows = list.map((p) => {
    const st = pluginState(p);
    const selected = ctx.state.selected && ctx.state.selected.kind === 'plugin' && ctx.state.selected.title === p.name;
    return h('tr', { class: selected ? 'selected' : '', onclick: () => ctx.select({ title: p.name, kind: 'plugin', plugin: p, properties: { 名称: p.name, 版本: p.version || '未安装', 状态: st.label, 行ID: (p.rows || []).join(', ') || '无', UI面: (p.ui || []).join(', ') || '无', 引擎范围: p.engineRange || '未声明', 清单: p.manifest || '' }, source: { file: p.manifest, line: 1 }, archId: p.architectureId }) },
      h('td', {}, h('div', { class: 'cell-name', text: p.name }), p.version ? h('div', { class: 'cell-sub', text: p.version }) : null),
      h('td', {}, pill(st.label, st.pill)),
      h('td', { class: 'mono' }, String((p.rows || []).length)),
      h('td', { class: 'mono' }, String((p.ui || []).length)),
      h('td', {}, (p.ui || []).slice(0, 2).map((u) => h('span', { class: 'chip', style: { marginRight: '4px' }, text: u }))));
  });
  return h('div', {},
    pageHead('插件', all.length + ' 个 bundle · 点击一行查看属性与操作', h('button', { class: 'btn', onclick: () => ctx.refresh() }, icon('refresh', 14), '刷新')),
    card('插件清单 · ' + list.length + ' / ' + all.length, (ctx.state.query ? '筛选：「' + ctx.state.query + '」' : ''),
      h('div', { class: 'filter-row' },
        ...[['all', '全部'], ['active', '运行'], ['disabled', '停用'], ['missing', '未安装'], ['skipped', '引擎跳过']].map(([k, label]) =>
          h('button', { class: 'filter-chip' + (filter === k ? ' active' : ''), onclick: () => setFilter(k) }, label))),
      h('div', { class: 'table-wrap' }, h('table', { class: 'data-table' },
        h('thead', {}, h('tr', {}, th('插件', 'name'), th('状态', 'state'), th('行', 'rows'), th('UI', 'ui'), h('th', {}, 'UI 面'))),
        h('tbody', {}, rows.length ? rows : h('tr', {}, h('td', { colspan: 5 }, emptyState('没有匹配的插件')))))),
      h('p', { class: 'hint', style: { marginTop: '8px' }, text: '红色/黄色徽标为状态；点击行后可在右侧属性检查器打开源码、定位架构或预览启用/停用补丁。' })));
}

export function renderSurfaces(ctx) {
  const all = ctx.data.surfaces || [];
  const q = (ctx.state.query || '').toLowerCase();
  const list = q ? all.filter((s) => (s.surface + ' ' + (s.plugins || []).map((p) => p.name).join(' ')).toLowerCase().includes(q)) : all;
  const hot = list.slice(0, 12).map((s) => ({ label: s.surface, value: s.count, tone: s.count > 10 ? 'bad' : s.contested ? 'warn' : '', hint: s.count + ' 个插件' }));
  const rules = [
    ['ui-settings', 10], ['ui-conversation', 7], ['ui-settings-general', 7], ['ui-renderer', 4], ['ui-sidebar', 4]
  ];
  const rows = list.map((s) => h('tr', { class: ctx.state.selected && ctx.state.selected.kind === 'surface' && ctx.state.selected.title === s.surface ? 'selected' : '',
    onclick: () => ctx.select({ title: s.surface, kind: 'surface', properties: { UI面: s.surface, 插件数: s.count, 状态: s.contested ? '共享（多插件声明）' : '独占', 插件: (s.plugins || []).map((p) => p.name).join(', '), 说明: s.contested ? '多个插件声明注入；不等于已发生视觉冲突' : '一个插件声明' }, archId: s.plugins && s.plugins[0] && s.plugins[0].architectureId }) },
    h('td', {}, h('span', { class: 'cell-name', text: s.surface })),
    h('td', { class: 'mono' }, String(s.count)),
    h('td', {}, s.contested ? pill('共享', 'warn') : pill('独占', 'ok')),
    h('td', {}, h('div', { class: 'chips' }, (s.plugins || []).map((p) => h('span', { class: 'chip', text: p.name }))))));
  return h('div', {},
    pageHead('UI 占用', '一个界面由哪些插件声明注入；共享不等于视觉冲突，但数量过高会放大布局风险。'),
    h('div', { class: 'grid cols-2' },
      card('占用排行 · Top 12', all.length + ' 个 UI 面', hot.length ? bars(hot, { max: Math.max(1, ...hot.map((x) => x.value)) }) : emptyState('没有 UI 面数据')),
      card('热点阈值', '声明注入数', bars(rules.map(([name, limit]) => ({ label: name, value: limit, tone: limit > 8 ? 'bad' : 'warn', hint: '参考阈值 ' + limit })), { max: 12 }),
        h('p', { class: 'hint', style: { marginTop: '10px' }, text: '热点面（>10）已从阻塞降级为 advisory；仍需关注增长。' }))),
    h('div', { class: 'section-title' }, 'UI 面清单 · ' + list.length + ' / ' + all.length),
    card('全部 UI 面', '点击一行查看归属',
      h('div', { class: 'table-wrap' }, h('table', { class: 'data-table' },
        h('thead', {}, h('tr', {}, h('th', {}, 'UI 面'), h('th', {}, '插件数'), h('th', {}, '状态'), h('th', {}, '归属'))),
        h('tbody', {}, rows.length ? rows : h('tr', {}, h('td', { colspan: 4 }, emptyState('没有匹配的 UI 面'))))))));
}
export function renderChecks(ctx) {
  const report = ctx.data.report;
  const checks = (report && report.checks) || [];
  const q = (ctx.state.query || '').toLowerCase();
  const list = q ? checks.filter((c) => (c.name + ' ' + (c.findings || []).map((f) => f.message || '').join(' ')).toLowerCase().includes(q)) : checks;
  if (!report) return h('div', {}, pageHead('门禁检查', '没有报告。'), emptyState('尚未生成门禁报告；点击右上角运行门禁或复制命令在终端运行。'));
  const d = ctx.d;
  const ok = d.gates.verdict === 'clear';
  const slow = checks.slice().sort((a, b) => (b.ms || 0) - (a.ms || 0)).map((c) => ({ label: c.name, value: Math.round(c.ms || 0), tone: (c.ms || 0) > 8000 ? 'bad' : '', hint: '耗时 ' + fmtMs(c.ms) }));
  const rows = list.map((c) => {
    const st = checkState(c, report);
    const selected = ctx.state.selected && ctx.state.selected.kind === 'check' && ctx.state.selected.title === c.name;
    return h('tr', { class: selected ? 'selected' : '', onclick: () => ctx.select({ title: c.name, kind: 'check', properties: { 检查: c.name, 结果: st.label, 状态: c.state || '—', 耗时: (c.ms ?? '未记录') + ' ms', 发现数: (c.findings || []).length, 退出码: c.exit ?? '—' }, findings: c.findings || [] }) },
      h('td', {}, h('span', { class: 'cell-name', text: c.name })),
      h('td', {}, pill(st.label, st.pill)),
      h('td', { class: 'mono' }, fmtMs(c.ms)),
      h('td', { class: 'mono' }, String((c.findings || []).length)));
  });
  const findingSummary = ctx.data.report ? '' : '';
  return h('div', {},
    pageHead('门禁检查', '报告 ' + timeAgo(report.generatedAt) + ' · ' + fmtTime(report.generatedAt) + ' · 阻塞 ' + d.gates.block + ' · 警告 ' + d.gates.warn,
      h('button', { class: 'btn', onclick: () => ctx.copy('node tools/preflight.mjs "' + (ctx.data.profile ? ctx.data.profile.dir : '') + '"', '预检命令') }, icon('copy', 14), '复制预检命令'),
      h('button', { class: 'btn primary', onclick: () => ctx.runReadOnly('gate') }, icon('play', 14), '运行门禁')),
    h('div', { class: 'grid cols-2' },
      card('结果分布', ok ? '检查通过' : '需要处理',
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '16px' } },
          ring({ value: d.gates.pass, max: Math.max(1, d.gates.total), size: 108, color: ok ? 'var(--green)' : 'var(--red)', label: d.gates.pass + '/' + d.gates.total, sub: 'PASS' }),
          h('div', { style: { flex: 1 } },
            h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '8px' } }, pill('阻塞 ' + d.gates.block, d.gates.block ? 'bad' : 'muted'), pill('警告 ' + d.gates.warn, d.gates.warn ? 'warn' : 'muted'), pill('通过 ' + d.gates.pass, 'ok')),
            h('p', { class: 'hint', text: '报告文件：' + (ctx.data.state ? ctx.data.state.dir : '') + ' · ' + (report.checks || []).length + ' 项检查' })))),
      card('检查耗时', '最长 ' + fmtMs(Math.max(0, ...checks.map((c) => c.ms || 0))), slow.length ? bars(slow, { format: fmtMs }) : emptyState('无耗时数据'))),
    h('div', { class: 'section-title' }, '检查明细 · ' + list.length + ' / ' + checks.length),
    card('明细', '点击查看发现与证据',
      h('div', { class: 'table-wrap' },
        h('table', { class: 'data-table' },
          h('thead', {}, h('tr', {}, h('th', {}, '检查'), h('th', {}, '结果'), h('th', {}, '耗时'), h('th', {}, '发现'))),
          h('tbody', {}, rows.length ? rows : h('tr', {}, h('td', { colspan: 4 }, emptyState('没有匹配的检查'))))))));
}

export function renderArchitecture(ctx) {
  const d = ctx.data;
  const nodes = (d.architecture && d.architecture.nodes) || [];
  const current = nodes.find((n) => n.id === ctx.state.archId) || nodes[0];
  if (!current) return h('div', {}, pageHead('深层架构', '没有架构数据'), emptyState('没有架构节点。'));
  const chain = [];
  let cur = current;
  while (cur) { chain.unshift(cur); cur = nodes.find((n) => n.id === cur.parent); }
  const q = (ctx.state.query || '').toLowerCase();
  const allChildren = nodes.filter((n) => n.parent === current.id);
  const children = q ? nodes.filter((n) => n.id !== 'profile' && (n.label + ' ' + n.kind + ' ' + JSON.stringify(n.properties || {})).toLowerCase().includes(q)).slice(0, 160) : allChildren;
  const crumb = h('div', { class: 'breadcrumbs' }, chain.flatMap((n, i) => [
    i ? h('span', { class: 'crumb-sep', text: '/' }) : null,
    h('button', { class: 'crumb' + (i === chain.length - 1 ? ' current' : ''), onclick: () => ctx.openNode(n.id) }, n.label)
  ]));
  const nodeCard = (n) => {
    const cnt = nodes.filter((x) => x.parent === n.id).length;
    return h('button', { class: 'arch-node', onclick: () => ctx.openNode(n.id) },
      h('span', { class: 'kind', text: n.kind }),
      h('strong', { text: n.label }),
      h('small', { text: cnt ? cnt + ' 个下级 · 点击深入' : '叶子节点 · 查看源码' }));
  };
  const stage = card('当前节点', current.kind + (current.evidence === 'observed' ? ' · 运行态' : ' · 声明'),
    h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' } },
      pill(current.kind, 'accent'), h('strong', { style: { fontSize: '15px' }, text: current.label }), current.evidence === 'observed' ? pill('运行态', 'ok') : pill('清单 / 文件', 'muted')),
    h('div', { class: 'toolbar' },
      h('button', { class: 'btn sm', disabled: !current.parent, onclick: () => current.parent && ctx.openNode(current.parent) }, '← 返回上级'),
      h('span', { class: 'hint', text: '第 ' + chain.length + ' 层 · ' + (q ? '全树搜索 ' + children.length + ' 个命中' : allChildren.length + ' 个直接子节点') })),
    current.source ? h('a', { class: 'source-link', href: encodeURI('vscode://file/' + current.source.file) + '#' + current.source.line, target: '_blank' }, current.source.file + ':' + current.source.line) : null,
    children.length ? h('div', { class: 'arch-grid', style: { marginTop: '12px' } }, children.map(nodeCard)) : emptyState(q ? '没有匹配的节点' : '已到叶子节点'));
  return h('div', {},
    pageHead('深层架构', 'profile → 插件 → Host / Client → UI 面 / 行 → 配置 → 源码；每次点击再深入一层。'),
    crumb,
    stage);
}
export function renderHistory(ctx) {
  const hist = ctx.data.history || [];
  if (!ctx.state.audit && !ctx.state.auditLoading) setTimeout(() => ctx.loadAudit(), 0);
  const rows = hist.map((r, i) => h('tr', { onclick: () => ctx.select({ title: r.at, kind: 'history', properties: { 时间: fmtTime(r.at), 结果: r.result, 退出码: r.exit ?? '—', Profile: (ctx.data.profile && ctx.data.profile.name) || '—', 阻塞检查: (r.checks || []).filter((c) => !c.ok).map((c) => c.name).join(', ') || '无' } }) },
    h('td', { class: 'mono' }, fmtTime(r.at)),
    h('td', {}, pill(r.result || 'unknown', r.result === 'clear' ? 'ok' : 'bad')),
    h('td', { class: 'mono' }, String(r.exit ?? '—')),
    h('td', { class: 'mono' }, String((r.checks || []).filter((c) => !c.ok).length))));
  const audit = ctx.state.audit || [];
  return h('div', {},
    pageHead('历史与审计', '门禁结果趋势与操作审计；没有记录时不补造趋势。'),
    h('div', { class: 'grid cols-2' },
      card('门禁历史 · ' + hist.length, '最近运行', timeline(hist)),
      card('操作审计 · ' + audit.length, 'journal', audit.length ? h('div', { class: 'list', style: { maxHeight: '300px', overflow: 'auto' } },
        audit.slice(0, 30).map((op) => h('div', { class: 'list-item' }, h('div', { class: 'grow' }, h('div', { class: 'title' }, pill(op.kind || 'op', 'info'), ' ', h('span', { class: 'mono', text: op.id || '' })), h('div', { class: 'desc', text: (op.target || '') + ' · ' + (op.dryRun ? 'dry-run' : 'applied') + ' · ' + (op.status || '') }))))) : emptyState('还没有审计记录'))),
    h('div', { class: 'section-title' }, '门禁记录 · ' + hist.length),
    card('记录', '点击一行查看详情', h('div', { class: 'table-wrap' }, h('table', { class: 'data-table' },
      h('thead', {}, h('tr', {}, h('th', {}, '时间'), h('th', {}, '结果'), h('th', {}, '退出码'), h('th', {}, '未通过'))),
      h('tbody', {}, rows.length ? rows : h('tr', {}, h('td', { colspan: 4 }, emptyState('还没有门禁历史记录；运行门禁检查后记录会出现在这里。'))))))));
}

const READ_COMMANDS = [
  ['doctor', '体检', '凭据 / 桥接 / 插件 / 依赖'], ['gate', '门禁', '12 项静态检查并写报告'], ['surfaces', 'UI 占用', '谁注入了哪些 UI 面'],
  ['check-risk', '依赖风险', '未声明 scope / 装不活风险'], ['check-conflict', '冲突', '服务 / 依赖版本'], ['check-engines', '引擎', 'engines.dsh 兼容性'],
  ['diagnose', '诊断', 'AA 与桥接日志通道'], ['full-scan', '全面扫描', '聚合体检 + 扫描'], ['ai-scan', 'AI 全扫', '生成交接包'],
  ['snapshot-list', '快照列表', '已有 profile 快照'], ['snapshot-diff', '快照差异', '与上一快照比较'], ['mini-status', 'mini 状态', '进程 / 端口 / URL']
];
export function renderTools(ctx) {
  const last = ctx.state.lastRun;
  const busy = last && last.busy;
  const cmdBtn = (id, label, desc, mutating) => h('div', { class: 'list-item clickable', onclick: () => mutating ? ctx.previewRun(id) : ctx.runReadOnly(id) },
    h('div', { class: 'grow' }, h('div', { class: 'title', text: label }), h('div', { class: 'desc', text: desc + ' · ' + id })),
    h('button', { class: 'btn sm ' + (mutating ? 'danger' : ''), disabled: !!busy, onclick: (e) => { e.stopPropagation(); mutating ? ctx.previewRun(id) : ctx.runReadOnly(id); } }, mutating ? '预览' : '运行'));
  const resultBody = !last ? emptyState('运行一个只读命令，结果会显示在这里。')
    : h('div', {},
      h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px', flexWrap: 'wrap' } },
        pill(last.label || last.name, 'accent', true),
        last.busy ? pill('执行中…', 'warn') : last.result ? pill('verdict ' + (last.result.verdict || 'unknown'), last.result.verdict === 'ok' ? 'ok' : last.result.verdict === 'fail' ? 'bad' : 'warn') : pill('失败', 'bad'),
        h('span', { class: 'hint', text: last.at ? fmtTime(last.at) : '' })),
      last.error ? h('div', { class: 'finding' }, h('div', { class: 'finding-msg', text: last.error })) : null,
      last.result ? h('div', {},
        h('p', { class: 'hint', style: { marginBottom: '6px' }, text: last.result.summary || '' }),
        (last.result.findings || []).slice(0, 15).map((f) => h('div', { class: 'finding' },
          h('div', { class: 'finding-msg', text: f.message || f.summary || String(f) }),
          h('div', { class: 'finding-meta' },
            f.severity ? pill(f.severity, f.severity === 'error' ? 'bad' : f.severity === 'warning' ? 'warn' : 'muted') : null,
            f.plugin ? h('span', { class: 'mono', text: f.plugin }) : null,
            f.ruleId ? h('span', { class: 'mono', text: f.ruleId }) : null))),
        h('details', { style: { marginTop: '8px' } }, h('summary', { class: 'hint', style: { cursor: 'pointer' } }, '原始返回'), h('pre', { class: 'code-block', text: JSON.stringify(last.result, null, 2).slice(0, 12000) }))) : null);
  return h('div', {},
    pageHead('工具与命令', '面板按钮走 /turnstile/run 白名单；写操作先 dry-run 拿确认令牌。',
      h('a', { class: 'btn', href: '/turnstile/console-classic', target: '_blank', rel: 'noopener' }, '经典设计器 / 批注'),
      h('a', { class: 'btn', href: '/turnstile/builder', target: '_blank', rel: 'noopener' }, icon('external', 14), '打开搭建器')),
    h('div', { class: 'grid cols-2' },
      card('只读命令 · 12', '安全，可直接运行', h('div', { class: 'list' }, READ_COMMANDS.map(([id, label, desc]) => cmdBtn(id, label, desc, false)))),
      h('div', { class: 'grid' },
        card('写操作', '需预览确认', h('div', { class: 'list' },
          cmdBtn('snapshot-take', '拍快照', '备份当前 profile', true),
          cmdBtn('mini-start', '启动 mini', '启动实验场', true),
          cmdBtn('mini-stop', '停止 mini', '停止实验场（需确认）', true))),
        card('执行结果', last ? (last.label || last.name) : '暂无', resultBody))));
}
