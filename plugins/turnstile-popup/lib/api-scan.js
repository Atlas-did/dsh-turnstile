// Static API-surface scan for DSH 0.3 breaking changes.
// Scans enabled bundle JS (read-only, comments masked, code vs string literals separated) and reports file:line plus a fix hint.
// Guarded compatibility fallbacks (typeof checks, optional ctx.inject dead paths, try/catch, safe ctx.get) are downgraded to severity 'info' with guarded: true.
import { readFileSync, readdirSync, statSync, existsSync, realpathSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, relative, extname, sep, dirname, basename } from 'node:path';
import { scanBundles } from './compat.js';

const R = (id, api, severity, scope, pattern, description, fix, extra) =>
  Object.assign({ id, api, severity, scope, pattern, description, fix }, extra || {});

// scope: 'code' = code only (strings/comments ignored); 'string' = string literal contents only; 'both' = code + string literals.
// guardTargets: property expressions a preceding typeof/!!/alias guard may test for a safe fallback.
// serviceName: removed Cordis service; optional ctx.inject([service]) callbacks are dead paths, not errors.
export const API_RULES = [
  R('tools-definitions', 'tools.definitions(', 'error', 'code',
    /\btools(?:\.|\?\.)definitions\s*(?:\?\.)?\(/,
    'DSH 0.3 移除了 ToolsService.definitions()，运行时会抛 TypeError',
    '改用 ctx.tools.getAll(scope) / ctx.tools.get(name, scope)（0.3 ToolsService）',
    { guardTargets: ['tools.definitions'] }),
  R('session-activities', 'sessionActivities', 'error', 'both',
    /\bsessionActivities\b/,
    'DSH 0.3 移除了 sessionActivities 服务（改名为 sessionPanelActivities）',
    '改用 sessionPanelActivities.register（0.3 会话面板活动 API）；旧 ctx.inject(["sessionActivities"]) 兼容分支是死路径',
    { serviceName: 'sessionActivities', guardTargets: ['sessionActivities', 'ctx.sessionActivities'] }),
  R('evaluate-state', 'evaluateState', 'error', 'code',
    /\bevaluateState\b/,
    'DSH 0.3 移除了 evaluateState 接口（Session state 迁入 ctx.sessionData）',
    '改用 ctx.sessionData.register(definition) 与 data.getState(key)/handle.stateOf(session)'),
  R('cached-predecessor-title', 'cachedPredecessorTitle', 'error', 'code',
    /\bcachedPredecessorTitle\b/,
    'DSH 0.3 移除了 cachedPredecessorTitle 字段/方法',
    '改用 ctx.sessionProjections.getProjectionsFromCache(header, ["title"], { acceptLowerFormatVersion: true })'),
  R('ctx-rewind', 'ctx.rewind', 'error', 'code',
    /\bctx\s*\??\.\s*rewind\b/,
    'DSH 0.3 移除了 ctx.rewind()（client-ui-rewind bundle 一并移除）',
    '改用会话控制工具/服务（dsh-tool-session-control / session checkpoint）',
    { guardTargets: ['ctx.rewind'] }),
  R('create-worktree', 'createWorktree', 'error', 'code',
    /\bcreateWorktree\b/,
    'DSH 0.3 把 worktree 能力迁出核心，createWorktree 已不可用',
    '改用 @deepseek-ai/dsh-experimental-worktree 提供的 worktree 服务或工具'),
  R('office-render', 'office_render', 'error', 'both',
    /\boffice_render\b/,
    'DSH 0.3 移除了 office_render（dsh-tool-office 改名为 dsh-tool-document）',
    '改用 document_render / document_convert / document_recalculate 或 office frame forwarding'),
  R('propose-action', 'propose_action', 'warn', 'both',
    /\bpropose_action\b/,
    'DSH 0.3 移除了 propose_action 接口',
    '改用 action cards（@deepseek-ai/dsh-action-cards，回答内 action-card 代码块）或 A2UI 提案接口'),
  R('session-panel-indicator', 'session.panel.indicator', 'error', 'both',
    /\bsession\.panel\.indicator\b/,
    'DSH 0.3 移除了 conversation.session.panel.indicator slot',
    '改用当前 session-panel（dsh-client-ui-session-panel）的注册/状态接口，角标自行绘制'),
  R('web-runtime', 'webRuntime', 'error', 'code',
    /\bwebRuntime\b/,
    'DSH 0.3 移除了/重构了 webRuntime 服务',
    '改用当前 web server / web app 的服务注入名（检查 inject 与 ctx.webServer 用法）',
    { guardTargets: ['webRuntime', 'ctx.webRuntime'] }),
  // --- host API / package breaks added by scanner-gap review ---
  R('ctx-root', 'ctx.root', 'error', 'code',
    /\bctx\s*\??\.\s*root\b/,
    'DSH 0.3 (Cordis 4) 移除了 ctx.root',
    '改用 ctx[Context.root]（或从 cordis 导入 Context）',
    { guardTargets: ['ctx.root'] }),
  R('session-query-inspect', 'inspectSession', 'error', 'code',
    /(?:\.|\?\.)\s*inspectSession\b|\binspectSession\s*\(/,
    'DSH 0.3 移除了 ctx.sessionQuery.inspectSession',
    '改用 ctx.sessionData.open(id, { mode: "read" }) 或 sessionData 读取会话',
    { guardTargets: ['sessionQuery.inspectSession'] }),
  R('projection-cache-removed', 'sessionProjectionCache removed methods', 'error', 'code',
    /\b(?:sessionProjectionCache|projectionCache)\s*\??\.\s*(?:cachedSnapshot|checkpoint|restore|restoreFloor|viewCheckpoint|hydrate|hydratePrepared|coldSnapshot)\s*\(/,
    'DSH 0.3 移除了 sessionProjectionCache 的读取门面与投影 checkpoint 方法',
    '改用 ctx.sessionProjections.getProjectionsFromCache / getProjections，或 ctx.sessionData.open + getStates()'),
  R('office-tools-renamed', 'office_convert/office_recalculate', 'error', 'both',
    /\boffice_(?:convert|recalculate)\b/,
    'DSH 0.3 把 office_convert/office_recalculate 改名为 document_convert/document_recalculate',
    '改用 document_convert / document_recalculate（@deepseek-ai/dsh-tool-document）'),
  R('create-worktree-tool', 'create_worktree', 'error', 'both',
    /\bcreate_worktree\b/,
    'DSH 0.3 移除了 create_worktree 模型工具',
    '改用 enter_worktree（创建或进入同名已有 worktree）'),
  R('working-directory-tool', 'working_directory', 'warn', 'both',
    /\bworking_directory\b/,
    'DSH 0.3 移除了 working_directory 模型工具（及 subagent 的 cwd 参数）',
    '由 Host 操作移动会话目录，或改用会话工作目录设置接口'),
  R('cordis-inspect-old', 'cordis_inspect_list/cordis_inspect_query', 'error', 'both',
    /\b(?:cordis_inspect_list|cordis_inspect_query)\b/,
    'DSH 0.3 用 cordis_inspect 取代 cordis_inspect_list / cordis_inspect_query',
    '改用 cordis_inspect({}) 或 cordis_inspect({ query: { platform, provider, method, input } })'),
  R('tool-cordis-host-entry', '@deepseek-ai/dsh-tool-cordis/host', 'error', 'both',
    /@deepseek-ai\/dsh-tool-cordis\/host\b/,
    'DSH 0.3 移除了 @deepseek-ai/dsh-tool-cordis/host 插件入口',
    'Host inspect providers 由 cordis-host-runner 注册，删除该入口引用'),
  R('office-package-renamed', '@deepseek-ai/dsh-tool-office', 'error', 'both',
    /@deepseek-ai\/dsh-tool-office\b/,
    'DSH 0.3 把 @deepseek-ai/dsh-tool-office 改名为 @deepseek-ai/dsh-tool-document',
    '改用 @deepseek-ai/dsh-tool-document 与 document_* 工具'),
  R('python-ptc-removal', 'Python PTC removed', 'error', 'both',
    /@deepseek-ai\/dsh-experimental-ptc-runtime-python\b|\bjsonSchemaToPy\b|\brenderToolsSdkPy\b/,
    'DSH 0.3 移除了 Python PTC runtime / jsonSchemaToPy / renderToolsSdkPy',
    '改用 @deepseek-ai/dsh-ptc-runtime-node 与 renderToolsSdk / TypeScript PTC'),
  R('prepare-continuable', 'prepareContinuable', 'error', 'code',
    /\bprepareContinuable\s*\(/,
    'DSH 0.3 移除了 prepareContinuable()，本地 subagent provider 改为声明 continuable',
    '在 provider 上声明 continuable，由 subagent manager 选择继承历史'),
  // --- client slot / service / runtime breaks added by scanner-gap review ---
  R('settings-scope-service', 'settingsScope', 'warn', 'both',
    /\bctx\s*\??\.\s*settingsScope\b/,
    'DSH 0.3 不再提供 settingsScope 服务（已由 configForms 取代）',
    '改用 ctx.configForms / SharedFormsReader 或 0.3 settings 注入方式',
    { serviceName: 'settingsScope', stringPattern: /\bsettingsScope\b/ }),
  R('web-ui-settings-service', 'webUiSettings', 'warn', 'both',
    /\bctx\s*\??\.\s*webUiSettings\b/,
    'DSH 0.3 不再提供 webUiSettings 服务',
    '改用 ctx.configForms 读取/写入插件表单配置',
    { serviceName: 'webUiSettings', stringPattern: /\bwebUiSettings\b/ }),
  R('slot-settings-plugins-tab', 'settings.plugins.tab', 'warn', 'both',
    /settings\.plugins\.tab/,
    'DSH 0.3 移除了 settings.plugins.tab slot（设置→内置插件已删除）',
    '改用 plugins.tab / settings.section / plugins.bundle.config 等 0.3 slot'),
  R('slot-settings-plugin-item', 'settings.plugin.item', 'warn', 'both',
    /settings\.plugin\.item/,
    'DSH 0.3 移除了 settings.plugin.item slot（插件设置页迁到 Plugins 页）',
    '改用 plugins.row.config / plugins.bundle.config / plugins.detail.section'),
  R('slot-general-item-replace', 'settings.general.item replacement', 'warn', 'both',
    /settings\.general\.item/,
    'DSH 0.3 内置通用设置行必须改注册到该行所属分组的设置行 slot，不能替换 settings.general.item',
    '改注册到对应 settings.general.group.* 项 slot，或只做只读增强',
    { lineFilter: /slots?\.(?:register|inject)|\.register\s*\(|\.inject\s*\(/ }),
  R('chat-node-removed-props', 'renderMessageImages/fileMentions props', 'error', 'code',
    /\b(?:renderMessageImages|fileMentions)\s*\(/,
    'DSH 0.3 的 conversation.chat.node 渲染器不再收到 renderMessageImages / fileMentions props',
    '改用 slot 提供的组件/属性，通过 usePresentation 适配工作详情，不再覆盖内置 assistant-step'),
  R('events-endpoint', 'EVENTS_ENDPOINT / /plugins/events', 'warn', 'both',
    /\bEVENTS_ENDPOINT\b|\/plugins\/events\b/,
    'DSH 0.3 移除了 client-hmr 的 GET /plugins/events 与 EVENTS_ENDPOINT',
    '改用 Authenticated pluginEvents/follow Remote stream'),
  R('ui-primitives-removed-exports', 'rankByName/PopupSearchMode/useAnchoredPosition', 'warn', 'both',
    /\b(?:rankByName|PopupSearchMode|useAnchoredPosition)\b/,
    'DSH 0.3 的 ui-primitives 移除了 rankByName / PopupSearchMode / useAnchoredPosition',
    '改用共享 search filter 与 0.3 ui-primitives/client 的现行导出',
    { lineFilter: /ui-primitives/ }),
  R('react19-removed-api', 'React 19 removed APIs', 'error', 'both',
    /\bReactDOM\s*\.\s*(?:render|unmountComponentAtNode)\s*\(|\bfindDOMNode\s*\(|\bcreateFactory\s*\(|react-dom\/test-utils/,
    'DSH 0.3 客户端运行 React 19，上述 React 18 API 已移除',
    '改用 react-dom/client.createRoot 与 React 19 支持的标准 API'),
  R('removed-client-package', 'removed @deepseek-ai client package', 'warn', 'both',
    /@deepseek-ai\/dsh-client-ui-settings-plugins\b|@deepseek-ai\/dsh-client-ui-settings-plugin-inventory\b|@deepseek-ai\/dsh-client-ui-rewind\b|@deepseek-ai\/dsh-client-runtime\b/,
    'DSH 0.3 已移除/不存在该 @deepseek-ai 客户端包',
    '删除 dsh.client.inject / peer / require 中的旧包，改用当前 slots/primitives 包'),
  R('attachment-image-gallery', 'ui-attachment ImageGallery export', 'warn', 'both',
    /\bImageGallery\b/,
    'DSH 0.3 的 @deepseek-ai/dsh-client-ui-attachment 不再导出 ImageGallery',
    '改用插件自带图片呈现或用 ui-primitives 的现行图片组件',
    { lineFilter: /ui-attachment/ }),
  R('session-status-service', 'uiSession.sessionStatus', 'warn', 'code',
    /\buiSession\s*\??\.\s*sessionStatus\b/,
    'DSH 0.3 把 sessionStatus 移到 @deepseek-ai/dsh-client-ui-session-status/client 的注入服务',
    '注入 session-status 服务/使用 useSessionStatus 标准 prop'),
  R('get-anchor-rect', 'getAnchorRect', 'warn', 'code',
    /\bgetAnchorRect\b/,
    'DSH 0.3 的 Menu 不再消费 getAnchorRect prop',
    '改用 anchorRef / anchorPoint 定位菜单'),
];

// Build aligned masks of the same length:
//   code    - comments blanked AND string-literal contents blanked (quotes blanked too),
//   strings - comments blanked AND code blanked, only string-literal contents kept,
//   full    - comments blanked, code + string contents kept (legacy maskComments).
// Newlines are preserved in all masks so line numbers stay aligned.
const REGEX_PREV = new Set(['', '(', '[', '{', ',', ';', ':', '=', '!', '?', '&', '|', '+', '-', '*', '%', '^', '~', '<', '>']);
const REGEX_KEYWORDS = new Set(['return', 'typeof', 'case', 'in', 'of', 'void', 'delete', 'throw', 'new', 'else', 'do', 'yield', 'await']);
function canStartRegex(lastSig, lastWord) { return REGEX_PREV.has(lastSig) || REGEX_KEYWORDS.has(lastWord); }

export function lexMasks(text) {
  const s = String(text || '');
  const n = s.length;
  const codeParts = [];
  const stringParts = [];
  const fullParts = [];
  const qParts = [];
  let state = 'code';
  let quote = '';
  let regexClass = false;
  let lastSig = '';
  let lastWord = '';
  let i = 0;
  const CODE_RE = /[\/'"`\r\n]/g;
  const LINE_RE = /[\r\n]/g;
  const BLOCK_RE = /\*\/|[\r\n]/g;
  const STR_RE = { "'": /[\\'\r\n]/g, '"': /[\\"\r\n]/g, '`': /[\\`\r\n]/g };
  const emit = (c, st, f, q) => { codeParts.push(c); stringParts.push(st); fullParts.push(f); qParts.push(q); };
  const emitChar = (c, st, f, q) => { codeParts.push(c); stringParts.push(st); fullParts.push(f); qParts.push(q); };
  const track = (sub) => {
    for (let k = 0; k < sub.length; k++) {
      const ch = sub[k];
      const cc = ch.charCodeAt(0);
      if (cc === 32 || cc === 9 || cc === 10 || cc === 13 || cc === 11 || cc === 12 || cc === 160) continue;
      if ((cc >= 48 && cc <= 57) || (cc >= 65 && cc <= 90) || (cc >= 97 && cc <= 122) || cc === 95 || cc === 36) {
        lastWord = (lastWord.slice(-16) + ch).slice(-16);
        lastSig = ch;
      } else { lastSig = ch; lastWord = ''; }
    }
  };
  while (i < n) {
    if (state === 'code') {
      CODE_RE.lastIndex = i;
      const m = CODE_RE.exec(s);
      const j = m ? m.index : n;
      if (j > i) {
        const sub = s.slice(i, j);
        const len = sub.length;
        emit(sub, ' '.repeat(len), sub, ' '.repeat(len));
        track(sub);
        i = j;
        if (i >= n) break;
      }
      const c = s[i];
      const nx = s[i + 1] || '';
      if (c === '/' && nx === '/') { emitChar(' ', ' ', ' ', ' '); emitChar(' ', ' ', ' ', ' '); i += 2; state = 'line'; continue; }
      if (c === '/' && nx === '*') { emitChar(' ', ' ', ' ', ' '); emitChar(' ', ' ', ' ', ' '); i += 2; state = 'block'; continue; }
      if (c === '/' && canStartRegex(lastSig, lastWord)) { emitChar(' ', ' ', '/', ' '); i++; state = 'regex'; regexClass = false; continue; }
      if (c === '"' || c === "'" || c === '`') { emitChar(' ', ' ', c, ' '); i++; state = 'str'; quote = c; lastSig = '"'; lastWord = ''; continue; }
      if (c === '\n' || c === '\r') { emitChar(c, c, c, c); i++; continue; }
      emitChar(c, ' ', c, ' ');
      lastSig = c;
      lastWord = '';
      i++;
    } else if (state === 'line') {
      LINE_RE.lastIndex = i;
      const m = LINE_RE.exec(s);
      const j = m ? m.index : n;
      if (j > i) {
        const len = j - i;
        const sp = ' '.repeat(len);
        emit(sp, sp, sp, sp);
        i = j;
        if (i >= n) break;
      }
      const c = s[i];
      emitChar(c, c, c, c);
      i++;
      if (c === '\n' || c === '\r') state = 'code';
    } else if (state === 'block') {
      BLOCK_RE.lastIndex = i;
      const m = BLOCK_RE.exec(s);
      const j = m ? m.index : n;
      if (j > i) {
        const len = j - i;
        const sp = ' '.repeat(len);
        emit(sp, sp, sp, sp);
        i = j;
        if (i >= n) break;
      }
      if (s[i] === '*' && s[i + 1] === '/') {
        emitChar(' ', ' ', ' ', ' ');
        emitChar(' ', ' ', ' ', ' ');
        i += 2;
        state = 'code';
      } else {
        const c = s[i];
        emitChar(c, c, c, c);
        i++;
      }
    } else if (state === 'regex') {
      const c = s[i], nx = s[i + 1];
      if (c === '\\') {
        const d = nx || '';
        if (c === '\n' || c === '\r') { emitChar(c, c, c, c); } else { emitChar(' ', ' ', c, ' '); }
        if (d) { if (d === '\n' || d === '\r') emitChar(d, d, d, d); else emitChar(' ', ' ', d, ' '); }
        i += 2;
        continue;
      }
      if (c === '\n' || c === '\r') { state = 'code'; emitChar(c, c, c, c); i++; continue; }
      if (c === '[') { regexClass = true; emitChar(' ', ' ', c, ' '); i++; continue; }
      if (c === ']') { regexClass = false; emitChar(' ', ' ', c, ' '); i++; continue; }
      if (c === '/' && !regexClass) { state = 'code'; emitChar(' ', ' ', '/', ' '); lastSig = ')'; lastWord = ''; i++; continue; }
      emitChar(' ', ' ', c, ' ');
      i++;
    } else {
      const re = STR_RE[quote] || STR_RE['"'];
      re.lastIndex = i;
      const m = re.exec(s);
      const j = m ? m.index : n;
      if (j > i) {
        const sub = s.slice(i, j);
        const len = sub.length;
        emit(' '.repeat(len), sub, sub, quote.repeat(len));
        i = j;
        if (i >= n) break;
      }
      const c = s[i], nx = s[i + 1];
      if (c === '\\') {
        const d = nx || '';
        if (c === '\n' || c === '\r') emitChar(c, c, c, c); else emitChar(' ', c, c, quote);
        if (d) { if (d === '\n' || d === '\r') emitChar(d, d, d, d); else emitChar(' ', d, d, quote); }
        i += 2;
        continue;
      }
      if (c === quote) { state = 'code'; emitChar(' ', ' ', c, ' '); lastSig = '"'; lastWord = ''; i++; continue; }
      if (c === '\n' || c === '\r') { emitChar(c, c, c, c); i++; continue; }
      emitChar(' ', c, c, quote);
      i++;
    }
  }
  return { code: codeParts.join(''), strings: stringParts.join(''), full: fullParts.join(''), quotes: qParts.join('') };
}
export function maskComments(text) {
  return lexMasks(text).full;
}
const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function computeDepth(codeLines) {
  const depthStart = [], depthEnd = [];
  let depth = 0;
  for (const line of codeLines) {
    depthStart.push(depth);
    for (const ch of line || '') { if (ch === '{') depth++; else if (ch === '}') depth = Math.max(0, depth - 1); }
    depthEnd.push(depth);
  }
  return { depthStart, depthEnd };
}

function findTryBlocks(codeLines, depthStart, depthEnd) {
  const blocks = [];
  const n = codeLines.length;
  for (let i = 0; i < n; i++) {
    if (!/\btry\s*\{/.test(codeLines[i] || '')) continue;
    const base = depthStart[i] || 0;
    let endLine = i;
    if ((depthEnd[i] || 0) > base) {
      endLine = n - 1;
      for (let k = i; k < n; k++) { if ((depthEnd[k] || 0) <= base) { endLine = k; break; } }
    }
    blocks.push({ startLine: i, endLine });
  }
  return blocks;
}

function findInjectBlocks(codeLines, fullLines, depthStart, depthEnd) {
  const blocks = [];
  const n = codeLines.length;
  for (let i = 0; i < n; i++) {
    const raw = fullLines[i] || '';
    if (!/(?:\.inject\s*\(|\binjectFn\.call\s*\()/.test(raw)) continue;
    const names = new Set();
    for (let j = i; j < n && j <= i + 5; j++) {
      const l = fullLines[j] || '';
      const re = /['"]([A-Za-z0-9_$.-]+)['"]/g;
      let m;
      while ((m = re.exec(l))) names.add(m[1]);
      if (/=>|\bfunction\b|\)/.test(l)) break;
    }
    const base = depthStart[i] || 0;
    let openedAt = -1;
    for (let j = i; j < n; j++) { if ((depthEnd[j] || 0) > base) { openedAt = j; break; } }
    let endLine = i;
    if (openedAt >= 0) {
      endLine = n - 1;
      for (let k = openedAt; k < n; k++) { if ((depthEnd[k] || 0) <= base) { endLine = k; break; } }
    }
    blocks.push({ names, startLine: i, endLine });
  }
  return blocks;
}
// Removed-slot registrations wrapped in ctx.slots.inject('<slot>', ...) are dead
// paths on a host that no longer declares the slot: SlotRegistry.inject waits for
// a declaration and never runs the callback, so the async register never throws.
function findSlotInjectBlocks(codeLines, fullLines, depthStart, depthEnd) {
  const blocks = [];
  const n = codeLines.length;
  for (let i = 0; i < n; i++) {
    const raw = fullLines[i] || '';
    if (!/\.slots\s*\??\.\s*inject\s*\(/.test(raw)) continue;
    const names = new Set();
    for (let j = i; j < n && j <= i + 4; j++) {
      const m = /slots\s*\??\.\s*inject\s*\(\s*(['"`])([A-Za-z0-9_$./-]+)\1/.exec(fullLines[j] || '');
      if (m) { names.add(m[2]); break; }
    }
    if (!names.size) continue;
    const base = depthStart[i] || 0;
    let openedAt = -1;
    for (let j = i; j < n; j++) { if ((depthEnd[j] || 0) > base) { openedAt = j; break; } }
    let endLine = i;
    if (openedAt >= 0) {
      endLine = n - 1;
      for (let k = openedAt; k < n; k++) { if ((depthEnd[k] || 0) <= base) { endLine = k; break; } }
    }
    blocks.push({ names, startLine: i, endLine });
  }
  return blocks;
}
function hasModernAnchorProp(codeLines, li) {
  const from = Math.max(0, li - 8);
  const to = Math.min(codeLines.length - 1, li + 8);
  for (let k = from; k <= to; k++) {
    if (/\b(?:anchorRef|anchorPoint)\s*:/.test(codeLines[k] || '')) return true;
  }
  return false;
}
function hasTypeofGuard(windowText, targets) {
  for (const t of targets) {
    if (!t) continue;
    const e = escapeRe(t);
    const pats = [
      new RegExp('typeof\\s+' + e + '\\s*===?\\s*[\'"]function[\'"]'),
      new RegExp('[\'"]function[\'"]\\s*===?\\s*typeof\\s+' + e),
      new RegExp('typeof\\s+' + e + '\\s*!==?\\s*[\'"](?:undefined|function|object)[\'"]'),
      new RegExp('typeof\\s+' + e + '\\s*===?\\s*[\'"](?:function|object)[\'"]'),
      new RegExp('(?:&&|\\|\\|)\\s*' + e + '\\b'),
      new RegExp('if\\s*\\(\\s*!\\s*' + e + '\\s*\\)'),
      new RegExp('if\\s*\\(\\s*' + e + '\\s*===?\\s*(?:undefined|null)\\s*\\)'),
    ];
    if (pats.some((re) => re.test(windowText))) return true;
  }
  return false;
}

function hasAliasGuard(windowText, targets) {
  for (const t of targets) {
    if (!t) continue;
    const e = escapeRe(t);
    const decl = new RegExp('(?:const|let|var)\\s+([A-Za-z_$][\\w$]*)\\s*=\\s*' + e + '\\b', 'g');
    let m;
    while ((m = decl.exec(windowText))) {
      const a = escapeRe(m[1]);
      if (new RegExp('typeof\\s+' + a + '\\s*===?\\s*[\'"]function[\'"]').test(windowText)) return true;
      if (new RegExp('typeof\\s+' + a + '\\s*!==?\\s*[\'"]undefined[\'"]').test(windowText)) return true;
    }
  }
  return false;
}

function hasSafeServiceAccess(rule, fullLine) {
  const name = rule && rule.serviceName;
  if (!name) return false;
  const e = escapeRe(name);
  const line = String(fullLine || '');
  if (new RegExp('\\.get\\s*(?:\\?\\.)?\\s*\\(\\s*[\'"]' + e + '[\'"]').test(line)) return true;
  if (new RegExp('\\b(?:safeGet|tryGet|optionalGet)\\s*\\([^)]*[\'"]' + e + '[\'"]').test(line)) return true;
  return false;
}

function isCompatStringCompare(fullLine) {
  const l = String(fullLine || '');
  return /(?:===|!==|==|!=)/.test(l) || /\.(?:indexOf|includes|filter)\s*\(/.test(l) || /\bcase\s+/.test(l) || /\b(?:retired|deprecated|obsolete)\b/.test(l);
}

function classifyGuard(rule, hit, match, ctx) {
  const li = hit.line - 1;
  const fromStrings = hit._source === 'string';
  if (String(rule.id || '').startsWith('slot-') && ctx.slotInjectBlocks && ctx.slotInjectBlocks.some((b) => b.names.has(rule.api) && li >= b.startLine && li <= b.endLine)) {
    return 'slot-inject-dead-path';
  }
  if (rule.id === 'get-anchor-rect' && hasModernAnchorProp(ctx.codeLines, li)) return 'dual-anchor-compat';
  if (rule.serviceName && ctx.injectBlocks.some((b) => b.names.has(rule.serviceName) && li >= b.startLine && li <= b.endLine)) {
    return 'optional-inject-dead-path';
  }
  if (ctx.tryBlocks.some((b) => li >= b.startLine && li <= b.endLine)) return 'try-catch';
  if (match && match[0] && match[0].includes('?.')) return 'optional-chain';
  if (hasSafeServiceAccess(rule, ctx.fullLines[li])) return 'safe-service-get';
  const targets = rule.guardTargets || (rule.serviceName ? [rule.serviceName] : []);
  if (targets.length) {
    const start = Math.max(0, li - 8);
    let windowText = ctx.fullLines.slice(start, li).join('\n');
    if (windowText) windowText += '\n';
    windowText += (ctx.fullLines[li] || '').slice(0, Math.max(0, (hit.column || 1) - 1));
    if (hasTypeofGuard(windowText, targets) || hasAliasGuard(windowText, targets) || hasTypeofGuard(ctx.fullLines[li] || '', targets)) return 'typeof-or-presence-guard';
  }
  if (fromStrings && isCompatStringCompare(ctx.fullLines[li])) return 'string-compare';
  return '';
}
const RE_CACHE = new Map();
function compiledRe(pat) {
  const flags = (pat.flags || '').replace(/g/g, '') + 'g';
  const key = pat.source + '\u0000' + flags;
  let re = RE_CACHE.get(key);
  if (!re) { re = new RegExp(pat.source, flags); RE_CACHE.set(key, re); }
  return re;
}
const PREFILTER_CACHE = new WeakMap();
function prefilterFor(rules) {
  let hit = PREFILTER_CACHE.get(rules);
  if (hit) return hit;
  const codeParts = [];
  const stringParts = [];
  for (const r of rules) {
    const scope = r.scope || 'both';
    if (scope === 'code' || scope === 'both') codeParts.push('(?:' + r.pattern.source + ')');
    if (scope === 'string' || scope === 'both') stringParts.push('(?:' + (r.stringPattern || r.pattern).source + ')');
  }
  hit = {
    code: codeParts.length ? new RegExp(codeParts.join('|')) : null,
    strings: stringParts.length ? new RegExp(stringParts.join('|')) : null,
  };
  PREFILTER_CACHE.set(rules, hit);
  return hit;
}

export function scanText(text, file, packageName, options = {}) {
  const rules = Array.isArray(options.rules) ? options.rules : API_RULES;
  const masks = lexMasks(text);
  const codeLines = masks.code.split(/\r?\n/);
  const stringLines = masks.strings.split(/\r?\n/);
  const fullLines = masks.full.split(/\r?\n/);
  const quoteLines = (masks.quotes || '').split(/\r?\n/);
  const rawLines = String(text || '').split(/\r?\n/);
  const lineCount = Math.max(codeLines.length, stringLines.length, rawLines.length);
  const depth = computeDepth(codeLines);
  const ctx = {
    codeLines, fullLines,
    tryBlocks: findTryBlocks(codeLines, depth.depthStart, depth.depthEnd),
    injectBlocks: findInjectBlocks(codeLines, fullLines, depth.depthStart, depth.depthEnd),
    slotInjectBlocks: findSlotInjectBlocks(codeLines, fullLines, depth.depthStart, depth.depthEnd),
  };
  const hits = [];
  const pre = prefilterFor(rules);
  for (let li = 0; li < lineCount; li++) {
    const raw = rawLines[li] || '';
    if (!raw || raw.length > 20000) continue;
    const codeHit = pre.code && codeLines[li] ? pre.code.test(codeLines[li]) : false;
    const stringHit = pre.strings && stringLines[li] ? pre.strings.test(stringLines[li]) : false;
    if (!codeHit && !stringHit) continue;
    for (const rule of rules) {
      if (rule.lineFilter && !rule.lineFilter.test(raw)) continue;
      const scope = rule.scope || 'both';
      const sources = [];
      if ((scope === 'code' || scope === 'both') && codeLines[li]) sources.push(['code', codeLines[li]]);
      if ((scope === 'string' || scope === 'both') && stringLines[li]) sources.push(['string', stringLines[li]]);
      for (const [kind, line] of sources) {
        const pat = (kind === 'string' && rule.stringPattern) ? rule.stringPattern : rule.pattern;
        const re = compiledRe(pat);
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(line))) {
          if (m.index === re.lastIndex) re.lastIndex++;
          if (kind === 'string') {
            const fl = fullLines[li] || '';
            const delim = (quoteLines[li] || '')[m.index];
            const before = fl[m.index - 1], after = fl[m.index + m[0].length];
            if (!delim || delim === ' ' || before !== delim || after !== delim) continue;
          }
          const hit = {
            rule: rule.id, api: rule.api, severity: rule.severity || 'error', package: packageName || '',
            file: file || '', line: li + 1, column: m.index + 1, snippet: raw.trim().slice(0, 200),
            description: rule.description || '', fix: rule.fix || '',
          };
          hit._source = kind;
          const guard = classifyGuard(rule, hit, m, ctx);
          delete hit._source;
          if (guard) {
            hit.originalSeverity = hit.severity;
            hit.severity = 'info';
            hit.guarded = true;
            hit.guard = guard;
          } else hit.guarded = false;
          hits.push(hit);
        }
      }
    }
  }
  return hits;
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'test', 'tests', '__tests__', 'docs', 'doc', 'coverage', 'examples', 'example', 'artifacts', '.turnstile-state', 'state', '.github']);

export function scanPackage(packageName, dir, options = {}) {
  const hits = [];
  const seen = new Set();
  const maxBytes = options.maxFileBytes || 3 * 1024 * 1024;
  let files = 0;
  const walk = (d) => {
    let st;
    try { st = statSync(d); } catch { return; }
    if (!st.isDirectory()) return;
    let key = d;
    try { key = realpathSync.native ? realpathSync.native(d) : realpathSync(d); } catch { key = d; }
    if (seen.has(key)) return;
    seen.add(key);
    let entries = [];
    try { entries = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = join(d, e.name);
      let est;
      try { est = statSync(full); } catch { continue; }
      if (est.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue;
        walk(full); continue;
      }
      if (!est.isFile()) continue;
      const ext = extname(e.name).toLowerCase();
      if (ext !== '.js' && ext !== '.mjs' && ext !== '.cjs') continue;
      if (est.size > maxBytes) continue;
      let text;
      try { text = readFileSync(full, 'utf8'); } catch { continue; }
      files++;
      const rel = options.relBase ? relative(options.relBase, full).split(sep).join('/') : relative(dir, full).split(sep).join('/');
      const found = scanText(text, rel, packageName, options);
      for (const h of found) { h.absFile = full.split(sep).join('/'); hits.push(h); }
    }
  };
  walk(dir);
  return { hits, files };
}
const API_SCAN_MEM = new Map();
function apiScanStateFile(profileDir) {
  const state = process.env.DSH_TURNSTILE_STATE
    || join(process.env.DSH_HOME || join(process.env.USERPROFILE || process.env.HOME || '', '.dsh'), 'turnstile-state');
  return join(state, 'api-scan-' + basename(profileDir) + '.json');
}
function apiScanSignature(profileDir, engine, rows) {
  const bits = [];
  for (const rel of ['package.json', 'cordis.patch.yml']) {
    try { bits.push(rel + ':' + statSync(join(profileDir, rel)).mtimeMs); } catch { bits.push(rel + ':-'); }
  }
  for (const r of rows) {
    let m = '';
    try { m = String(statSync(join(r.dir, 'package.json')).mtimeMs); } catch {}
    bits.push(r.name + '@' + (r.version || '') + ':' + m);
  }
  return bits.join('|');
}
export function scanApiSurface(profileDir, options = {}) {
  const engine = options.engine || scanBundles(profileDir, options);
  const useCache = options.noCache !== true;
  let cacheKey = null;
  if (useCache) {
    cacheKey = apiScanSignature(profileDir, engine, engine.rows || []);
    const mem = API_SCAN_MEM.get(profileDir);
    if (mem && mem.key === cacheKey && Date.now() - mem.at < 120000) return mem.result;
    try {
      const file = apiScanStateFile(profileDir);
      const disk = JSON.parse(readFileSync(file, 'utf8'));
      if (disk && disk.key === cacheKey && Date.now() - disk.at < 30 * 60 * 1000 && disk.result) {
        API_SCAN_MEM.set(profileDir, { key: cacheKey, at: disk.at, result: disk.result });
        return disk.result;
      }
    } catch {}
  }
  const exclude = new Set(options.excludePackages || ['turnstile-popup']);
  const includeOfficial = Boolean(options.includeOfficial);
  const scannedPackages = [];
  const hits = [];
  let files = 0;
  for (const row of engine.rows) {
    if (!row.dir || row.engineSkipped || row.skippedBundle) continue;
    if (!String(row.verdict || '').startsWith('loads')) continue;
    if (!includeOfficial && row.name.startsWith('@deepseek-ai/')) continue;
    if (exclude.has(row.name)) continue;
    scannedPackages.push(row.name);
    const res = scanPackage(row.name, row.dir, Object.assign({}, options, { relBase: profileDir }));
    files += res.files;
    for (const h of res.hits) hits.push(h);
  }
  const byRule = {};
  const bySeverity = {};
  for (const h of hits) {
    byRule[h.rule] = (byRule[h.rule] || 0) + 1;
    bySeverity[h.severity] = (bySeverity[h.severity] || 0) + 1;
  }
  const guardedHits = hits.filter((h) => h.guarded || h.severity === 'info');
  const actionableHits = hits.filter((h) => !h.guarded && h.severity !== 'info');
  const result = {
    profileDir, runtime: engine.runtime, engineSkipped: engine.skipped,
    scannedPackages, files, hits, actionableHits, guardedHits, byRule, bySeverity,
    counts: { total: hits.length, actionable: actionableHits.length, guarded: guardedHits.length, error: bySeverity.error || 0, warn: bySeverity.warn || 0 },
  };
  if (useCache && cacheKey) {
    const at = Date.now();
    API_SCAN_MEM.set(profileDir, { key: cacheKey, at, result });
    try {
      const file = apiScanStateFile(profileDir);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify({ at, key: cacheKey, result }), 'utf8');
    } catch {}
  }
  return result;
}

export function formatHit(hit) {
  const guarded = hit && hit.guarded ? '  [guarded: ' + (hit.guard || 'compat-fallback') + ']' : '';
  return (hit.file || '?') + ':' + hit.line + '  ' + (hit.api || '') + guarded + '  [' + (hit.rule || '?') + '/' + (hit.severity || 'error') + ']  → ' + (hit.fix || hit.description || '');
}
