// Turnstile Studio — dependency-free SVG/CSS visualizations.
import { h, s } from './core.js';
export function ring({ value = 0, max = 100, size = 116, stroke = 10, color = 'var(--accent)', label = '', sub = '' }) {
  const pct = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const svg = s('svg', { width: size, height: size, viewBox: '0 0 ' + size + ' ' + size, class: 'chart-svg' },
    s('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: '#182534', 'stroke-width': stroke }),
    s('circle', {
      cx: size / 2, cy: size / 2, r, fill: 'none', stroke: color, 'stroke-width': stroke,
      'stroke-linecap': 'round', 'stroke-dasharray': c.toFixed(2), 'stroke-dashoffset': (c * (1 - pct)).toFixed(2),
      transform: 'rotate(-90 ' + size / 2 + ' ' + size / 2 + ')'
    }),
    s('text', { x: size / 2, y: size / 2 - 2, 'text-anchor': 'middle', fill: 'var(--text)', 'font-size': Math.round(size * .22), 'font-family': 'var(--mono)', 'font-weight': 650 }, label || String(Math.round(pct * 100)) + '%'),
    sub ? s('text', { x: size / 2, y: size / 2 + Math.round(size * .15), 'text-anchor': 'middle', fill: 'var(--muted)', 'font-size': Math.max(9, Math.round(size * .095)) }, sub) : null
  );
  return h('div', { class: 'ring-wrap' }, svg);
}
export function bars(items, { max = 0, format } = {}) {
  const list = items || [];
  const top = max || Math.max(1, ...list.map((x) => Number(x.value) || 0));
  return h('div', { class: 'bar-list' }, list.map((it) => {
    const val = Number(it.value) || 0;
    const tone = it.tone || (val > top * .66 ? 'warn' : '');
    const fill = h('div', { class: 'bar-fill ' + tone, style: { width: Math.max(2, Math.min(100, (val / top) * 100)) + '%' } });
    return h('div', { class: 'bar-row', title: it.hint || (it.label + ' · ' + val) },
      h('span', { class: 'bar-label', text: it.label }),
      h('span', { class: 'bar-val', text: format ? format(val) : String(val) }),
      h('div', { class: 'bar-track' }, fill)
    );
  }));
}
export function donut({ segments = [], size = 118, thickness = 14, centerLabel = '', centerSub = '' }) {
  const total = segments.reduce((a, x) => a + (Number(x.value) || 0), 0);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  let offset = 0;
  const circles = [];
  circles.push(s('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: '#182534', 'stroke-width': thickness }));
  for (const seg of segments) {
    const v = Number(seg.value) || 0;
    if (!v || !total) continue;
    const len = (v / total) * c;
    const el = s('circle', {
      cx: size / 2, cy: size / 2, r, fill: 'none', stroke: seg.color || 'var(--accent)',
      'stroke-width': thickness, 'stroke-dasharray': len.toFixed(2) + ' ' + (c - len).toFixed(2),
      'stroke-dashoffset': (-offset).toFixed(2), transform: 'rotate(-90 ' + size / 2 + ' ' + size / 2 + ')'
    });
    el.append(s('title', {}, seg.label + ' · ' + v));
    circles.push(el);
    offset += len;
  }
  const svg = s('svg', { width: size, height: size, viewBox: '0 0 ' + size + ' ' + size, class: 'chart-svg' }, ...circles,
    s('text', { x: size / 2, y: size / 2 - 1, 'text-anchor': 'middle', fill: 'var(--text)', 'font-size': Math.round(size * .22), 'font-family': 'var(--mono)', 'font-weight': 650 }, centerLabel || String(total)),
    centerSub ? s('text', { x: size / 2, y: size / 2 + Math.round(size * .15), 'text-anchor': 'middle', fill: 'var(--muted)', 'font-size': Math.max(9, Math.round(size * .095)) }, centerSub) : null
  );
  return h('div', { class: 'ring-wrap' }, svg);
}
export function legend(items) {
  return h('div', { class: 'legend' }, (items || []).map((it) => h('span', {}, h('i', { style: { background: it.color } }), it.label + (it.value !== undefined ? ' · ' + it.value : ''))));
}
export function stackedBar(segments = [], height = 10) {
  const total = segments.reduce((a, x) => a + (Number(x.value) || 0), 0);
  if (!total) return h('div', { style: { height: height + 'px', borderRadius: '5px', background: '#182534' } });
  return h('div', { style: { display: 'flex', height: height + 'px', borderRadius: '5px', overflow: 'hidden', gap: '1px', background: '#0a1118' } },
    segments.map((seg) => {
      const v = Number(seg.value) || 0;
      if (!v) return null;
      return h('div', { title: seg.label + ' · ' + v, style: { width: (v / total * 100) + '%', background: seg.color, minWidth: '2px' } });
    }));
}
export function timeline(runs = []) {
  if (!runs.length) return h('div', { class: 'empty-state', text: '暂无门禁历史记录；运行一次门禁检查后这里会出现趋势。' });
  return h('div', { style: { display: 'flex', alignItems: 'flex-end', gap: '4px', height: '90px', padding: '8px 2px 0' } },
    runs.slice().reverse().map((r) => {
      const ok = r.result === 'clear';
      const failed = (r.checks || []).length ? (r.checks || []).filter((c) => !c.ok).length / r.checks.length : 0;
      const height = Math.max(14, Math.round((1 - failed) * 100));
      return h('div', { title: new Date(r.at).toLocaleString('zh-CN') + ' · ' + r.result + ' · 阻塞 ' + (r.checks || []).filter((c) => !c.ok).length,
        style: { flex: '1', maxWidth: '28px', minWidth: '8px', height: height + '%', borderRadius: '3px 3px 0 0', background: ok ? 'var(--green)' : 'var(--red)', opacity: .85 } });
    }));
}
