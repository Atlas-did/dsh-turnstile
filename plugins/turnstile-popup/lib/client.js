// Client template. Build replaces the INJECT marker with a data snapshot.
window.__ModuleLoader__.load({
  id: "turnstile-popup",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    exports.inject = ["slots", "layout", "commandUi"];
    exports.apply = function apply(ctx) {
      var React = require("react");
      var h = React.createElement;
      var FALLBACK = {"profile":"<profile>","rows":[]};
      FALLBACK = FALLBACK || { profile: "mini", rows: [] };
      FALLBACK.rows = FALLBACK.rows || [];

      var C = {
        bg: "#0c1219", panel: "#121b25", raised: "#182431", line: "#283746",
        text: "#e6edf5", muted: "#91a1b2", blue: "#69b7ff", green: "#56d364",
        red: "#ff7b72", amber: "#e3b341"
      };
      var S = {
        button: { minHeight: "30px", padding: "4px 9px", borderRadius: "7px", border: "1px solid " + C.line, background: C.raised, color: C.text, cursor: "pointer", fontSize: "12px" },
        quiet: { minHeight: "30px", padding: "4px 8px", borderRadius: "7px", border: "1px solid transparent", background: "transparent", color: C.muted, cursor: "pointer", fontSize: "12px" },
        input: { width: "100%", boxSizing: "border-box", minHeight: "32px", padding: "5px 9px", borderRadius: "7px", border: "1px solid " + C.line, background: "#0d151e", color: C.text, fontSize: "12px", outline: "none" },
        mono: { fontFamily: "ui-monospace,SFMono-Regular,Consolas,monospace" }
      };

      // 模块加载时就把 token 抓住：宿主可能在加载后改写 URL（实测会把 ?token= 抹掉），
      // 之后再读 location.search 就空了，写操作会被 401 拒。
      var TOKEN_AT_LOAD = (function () {
        try {
          var m = (location.search.match(/[?&]token=([^&]+)/) || [])[1];
          if (m) { try { sessionStorage.setItem("turnstile-token", m); } catch (e) {} return m; }
          try { return sessionStorage.getItem("turnstile-token") || ""; } catch (e) { return ""; }
        } catch (e) { return ""; }
      })();
      function token() {
        var m = (location.search.match(/[?&]token=([^&]+)/) || [])[1];
        return m || TOKEN_AT_LOAD || "";
      }
      function api(path, init) {
        var t = token();
        var url = "/turnstile/" + path + (t ? (path.indexOf("?") === -1 ? "?" : "&") + "token=" + t : "");
        return fetch(url, Object.assign({ credentials: "include" }, init || {}))
          .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status + " · " + path); return r.json(); });
      }
      function visible(list) {
        var known = {};
        return (list || []).filter(function (r) { return r.name.indexOf("@deepseek-ai/") !== 0; }).map(function (r) {
          return { name: r.name, disabled: !!r.disabled, engineSkipped: !!(r.engineSkipped || known[r.name]), row: r.row || "", ui: r.ui || [] };
        });
      }
      function shortProfile(source) {
        var p = String(source || FALLBACK.profile || "mini").replace(/[\\/]+$/, "");
        return p.split(/[\\/]/).pop() || "mini";
      }
      function errorText(err) { return String((err && err.message) || err || "未知错误").slice(0, 140); }
      function badge(text, color) {
        return h("span", { style: { display: "inline-flex", alignItems: "center", minHeight: "20px", padding: "1px 7px", borderRadius: "999px", border: "1px solid " + color, color: color, fontSize: "10.5px", whiteSpace: "nowrap" } }, text);
      }
      function globalSlotsSnapshot() {
        var out = [];
        try {
        // 来源由 resolver 判定（公开 snapshot 优先；私有 _core 只算降级）；拿不到就是不可用，不偷偷读私有字段
        var slotsSource = (window.TurnstileSlotsSource && window.TurnstileSlotsSource.resolveSlotsSource)
          ? window.TurnstileSlotsSource.resolveSlotsSource(ctx.slots)
          : { source: 'unavailable', records: null, note: 'resolver 未加载' };
        try { window.__TURNSTILE_SLOTS_SOURCE__ = slotsSource.source; } catch (e) {}
        var recs = slotsSource.source === 'unavailable' ? null : slotsSource.records;
          if (!recs || typeof recs.forEach !== "function") return out;
          recs.forEach(function (node, slot) {
            var ids = [];
            var pickEntryId = function (e) { var o = (e && e.options) || {}; return String(o.id || o.key || (e && (e.id || e.key || e.name)) || "?"); };
            try {
              var es = node && node.entries;
              if (es && typeof es.forEach === "function") es.forEach(function (e) { ids.push(pickEntryId(e)); });
              else if (Array.isArray(es)) es.forEach(function (e) { ids.push(pickEntryId(e)); });
            } catch (e) {}
            // 诊断字段：records 的真实形状（key 名 / entries 形状 / declaredBy 来源）。
            // 只有 DSH_TURNSTILE_DEBUG 打开时才带，正常上报不受影响。
            var diag = null;
            try {
              if (window.__TURNSTILE_DEBUG__) {
                var keys = [];
                try { keys = Object.keys(node || {}); } catch (e) {}
                var es0 = node && node.entries;
                diag = {
                  nodeKeys: keys,
                  entriesType: Object.prototype.toString.call(es0),
                  entriesLen: (es0 && typeof es0.forEach === 'function') ? (function () { var n = 0; es0.forEach(function () { n += 1; }); return n; })() : (Array.isArray(es0) ? es0.length : null),
                  entrySample: (function () {
                    var s = null;
                    try { if (es0 && typeof es0.forEach === 'function') es0.forEach(function (e) { if (!s) s = String(JSON.stringify(e && (e.id ? { id: e.id } : e))).slice(0, 160); }); } catch (e) {}
                    return s;
                  })(),
                };
              }
            } catch (e) {}
            out.push({ slot: String(slot), declaredBy: String((node && node.declaredBy) || ""), count: ids.length, entries: ids.slice(0, 30), diag: diag });
          });
        } catch (e) {}
        return out.sort(function (a, b) { return b.count - a.count || a.slot.localeCompare(b.slot); });
      }

      function Card() {
        var st = React.useState(true), open = st[0], setOpen = st[1];
        var rs = React.useState(visible(FALLBACK.rows)), rows = rs[0], setRows = rs[1];
        var pfs = React.useState(FALLBACK.profile || "mini"), profile = pfs[0], setProfile = pfs[1];
        var bs = React.useState(""), busy = bs[0], setBusy = bs[1];
        var rp = React.useState(null), report = rp[0], setReport = rp[1];
        var oc = React.useState(null), occ = oc[0], setOcc = oc[1];
        var qs = React.useState(""), query = qs[0], setQuery = qs[1];
        var ns = React.useState(null), notice = ns[0], setNotice = ns[1];
        var rr = React.useState(null), runResult = rr[0], setRunResult = rr[1];
        var rb = React.useState(""), runBusy = rb[0], setRunBusy = rb[1];
        var fl = React.useState("all"), filter = fl[0], setFilter = fl[1];
        var ps = React.useState(function () { try { var v = JSON.parse(localStorage.getItem("turnstile.panelPos") || "null"); if (v && typeof v.x === "number" && typeof v.y === "number") return v; } catch (e) {} return null; }), pos = ps[0], setPos = ps[1];
        var dragRef = React.useRef(null);
        var rootRef = React.useRef(null);
        var ss = React.useState(null), sessions = ss[0], setSessions = ss[1];
        var NC = { bg: "#0e151d", panel: "#111a24", raised: "#16222e", line: "#223140", text: "#e8eff7", muted: "#8a9aae", faint: "#5c6e82", accent: "#56d6d0", green: "#62d58a", red: "#ff7878", amber: "#efb95c", blue: "#72aefc" };
        function reloadRows() {
          return api("plugins").then(function (d) {
            var next = visible(d.rows);
            if (d.profile) setProfile(d.profile);
            setRows(next);
          }).catch(function (e) {
            setRows([]);
            setNotice({ kind: "error", text: "插件列表读取失败：" + errorText(e) + "（不是「没有插件」）" });
            throw e;
          });
        }
        function loadSessions() {
          var t0 = performance.now();
          return fetch("/api/session/list", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "client-request", rpcId: "turnstile-popup", method: "session/list", payload: { args: { _request: {} } } }) })
            .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
            .then(function (j) {
              var items = (j && j.result && j.result.value && j.result.value.items) || [];
              setSessions({ ok: true, ms: Math.round(performance.now() - t0), total: items.length, running: items.filter(function (x) { return x && x.running; }).length });
            })
            .catch(function (e) { setSessions({ ok: false, ms: Math.round(performance.now() - t0), error: errorText(e) }); });
        }
        function refresh() {
          setBusy("refresh");
          var errors = [];
          function capture(label) { return function (e) { errors.push(label + ": " + errorText(e)); }; }
          return Promise.all([
            reloadRows().catch(capture("插件")),
            api("report").then(setReport).catch(capture("报告")),
            api("occupancy").then(setOcc).catch(capture("占用")),
            loadSessions()
          ]).then(function () {
            setNotice(errors.length ? { kind: "error", text: errors.join("；") } : { kind: "ok", text: "数据已刷新 · " + new Date().toLocaleTimeString() });
            setBusy("");
          });
        }
        React.useEffect(function () { refresh(); }, []);
        function runCommand(name, dryRun) {
          setRunBusy(name);
          setRunResult(null);
          return api("run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ command: name, args: {}, dryRun: dryRun === true }) })
            .then(function (r) {
              setRunResult({ name: name, result: r, at: new Date().toLocaleTimeString() });
              if (name === "gate") refresh();
              return r;
            })
            .catch(function (e) { setRunResult({ name: name, error: errorText(e), at: new Date().toLocaleTimeString() }); })
            .then(function () { setRunBusy(""); });
        }
        function applyPending() {
          if (!runResult || !runResult.result || !runResult.result.applyToken) return;
          var name = runResult.name;
          setRunBusy(name);
          var body = { command: name, args: {}, dryRun: false, applyToken: runResult.result.applyToken };
          if (name === "mini-stop") body.confirm = "mini";
          api("run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
            .then(function (r) { setRunResult({ name: name, result: r, at: new Date().toLocaleTimeString() }); })
            .catch(function (e) { setRunResult({ name: name, error: errorText(e), at: new Date().toLocaleTimeString() }); })
            .then(function () { setRunBusy(""); });
        }
        function savePos(next) {
          setPos(next);
          try { localStorage.setItem("turnstile.panelPos", JSON.stringify(next)); } catch (e) {}
        }
        function startDrag(e, mode) {
          if (e.button !== undefined && e.button !== 0) return;
          if (mode !== "pill" && e.target && e.target.closest && e.target.closest("button,input,a,select,textarea")) return;
          var root = rootRef.current || (e.currentTarget && e.currentTarget.closest && e.currentTarget.closest("[data-drag-root]"));
          if (!root) return;
          var rect = root.getBoundingClientRect();
          if (e.preventDefault) e.preventDefault();
          dragRef.current = { mode: mode, sx: e.clientX, sy: e.clientY, ox: rect.left, oy: rect.top, w: rect.width, h: rect.height, moved: false };
          function point(d, ev) {
            var x = Math.max(8, Math.min(window.innerWidth - d.w - 8, d.ox + ev.clientX - d.sx));
            var y = Math.max(8, Math.min(window.innerHeight - 42, d.oy + ev.clientY - d.sy));
            return { x: Math.round(x), y: Math.round(y), dx: ev.clientX - d.sx, dy: ev.clientY - d.sy };
          }
          function onMove(ev) {
            var d = dragRef.current; if (!d) return;
            if (!d.moved && Math.abs(ev.clientX - d.sx) + Math.abs(ev.clientY - d.sy) < 4) return;
            d.moved = true;
            var pt = point(d, ev);
            setPos({ x: pt.x, y: pt.y });
          }
          function onUp(ev) {
            window.removeEventListener("mousemove", onMove);
            window.removeEventListener("mouseup", onUp);
            var d = dragRef.current; dragRef.current = null;
            if (!d) return;
            if (!d.moved) { if (d.mode === "pill") setOpen(true); return; }
            var pt = point(d, ev);
            var x = pt.x, y = pt.y;
            if (x <= 56) x = 8;
            if (x + d.w >= window.innerWidth - 56) x = window.innerWidth - d.w - 16;
            savePos({ x: Math.round(x), y: Math.round(y) });
          }
          window.addEventListener("mousemove", onMove);
          window.addEventListener("mouseup", onUp);
        }
        function toggleDock() {
          var root = rootRef.current;
          if (!root) return;
          var rect = root.getBoundingClientRect();
          var y = pos && typeof pos.y === "number" ? pos.y : (open ? 56 : 64);
          var x = (pos && pos.x <= 16) ? Math.max(8, window.innerWidth - rect.width - 16) : 8;
          savePos({ x: Math.round(x), y: Math.round(Math.min(y, Math.max(8, window.innerHeight - rect.height - 8))) });
        }
        function openStudio(view) {
          try { window.open(consoleUrl(view || "overview"), "_blank", "noopener"); } catch (e) {}
        }
        var off = rows.filter(function (r) { return r.disabled; }).length;
        var skipped = rows.filter(function (r) { return r.engineSkipped; }).length;
        var contested = occ && occ.surfaces ? occ.surfaces.filter(function (s) { return s.contested; }).length : 0;
        var blocking = report ? (report.blocking || []).length : 0;
        var checks = (report && report.checks) || [];
        var passed = checks.filter(function (c) { return c.ok; }).length;
        var warnings = checks.filter(function (c) { return !c.ok && (report.blocking || []).indexOf(c.name) === -1; }).length;
        var gateColor = !report ? NC.muted : blocking ? NC.red : NC.green;
        var gateText = !report ? "报告不可用" : blocking ? "发现 " + blocking + " 项阻塞" : "检查通过";
        var gatePct = checks.length ? Math.round((passed / checks.length) * 100) : 0;
        var q = query.trim().toLowerCase();
        var filtered = rows.filter(function (r) {
          if (q && r.name.toLowerCase().indexOf(q) === -1) return false;
          if (filter === "active") return !r.disabled && !r.engineSkipped;
          if (filter === "off") return r.disabled;
          if (filter === "skipped") return r.engineSkipped;
          return true;
        });
        if (!open) return h("button", { type: "button", ref: rootRef, "data-testid": "reopen", "data-drag-root": "", title: "按住拖动到屏幕任意位置（拖到左边吸附）；单击展开", onMouseDown: function (e) { startDrag(e, "pill"); }, style: { position: "fixed", left: pos ? pos.x + "px" : "auto", right: pos ? "auto" : "16px", top: pos ? pos.y + "px" : "64px", zIndex: 2147483000, display: "flex", alignItems: "center", gap: "7px", padding: "7px 11px", borderRadius: "999px", border: "1px solid " + NC.line, background: NC.bg, color: NC.text, fontSize: "12px", cursor: "grab", userSelect: "none", boxShadow: "0 8px 28px rgba(0,0,0,.35)" } },
          h("span", { style: { width: "7px", height: "7px", borderRadius: "50%", background: gateColor, flex: "none" } }), "插件闸门 · " + rows.length);
        var pillStyle = function (color) { return { display: "inline-flex", alignItems: "center", height: "20px", padding: "0 7px", borderRadius: "5px", border: "1px solid " + color, color: color, fontSize: "10.5px", whiteSpace: "nowrap" }; };
        var statBox = function (label, value, color) { return h("div", { style: { background: NC.panel, border: "1px solid " + NC.line, borderRadius: "8px", padding: "7px 8px", minWidth: 0 } },
          h("div", { style: { fontSize: "10px", color: NC.muted } }, label),
          h("div", { style: { fontFamily: "ui-monospace,monospace", fontSize: "18px", fontWeight: 650, color: color || NC.text, lineHeight: 1.2 } }, String(value))); };
        var actionBtn = function (name, label) { return h("button", { key: name, type: "button", "data-testid": "run-" + name, disabled: !!runBusy || busy === "refresh", onClick: function () { runCommand(name, name === "snapshot-take"); },
          style: { height: "30px", padding: "0 8px", borderRadius: "7px", border: "1px solid " + NC.line, background: NC.raised, color: runBusy === name ? NC.accent : NC.text, fontSize: "11.5px", cursor: "pointer", opacity: (!!runBusy || busy === "refresh") ? .45 : 1 } }, runBusy === name ? "…" : label); };
        var r = 22, c = 2 * Math.PI * r;
        var ring = h("svg", { width: 56, height: 56, viewBox: "0 0 56 56", style: { flex: "none" } },
          h("circle", { cx: 28, cy: 28, r: r, fill: "none", stroke: "#182534", strokeWidth: 6 }),
          h("circle", { cx: 28, cy: 28, r: r, fill: "none", stroke: gateColor, strokeWidth: 6, strokeLinecap: "round", strokeDasharray: c.toFixed(1), strokeDashoffset: (c * (1 - gatePct / 100)).toFixed(1), transform: "rotate(-90 28 28)" }),
          h("text", { x: 28, y: 31, textAnchor: "middle", fill: NC.text, fontSize: 12, fontFamily: "ui-monospace,monospace", fontWeight: 650 }, passed + "/" + checks.length));
        var runChip = null;
        if (runResult) {
          var res = runResult.result;
          var okv = res && res.verdict;
          var rc = runResult.error || !res ? NC.red : okv === "ok" ? NC.green : okv === "fail" ? NC.red : NC.amber;
          runChip = h("div", { "data-testid": "run-result", style: { display: "flex", alignItems: "center", gap: "6px", marginTop: "8px", padding: "7px 8px", borderRadius: "8px", border: "1px solid " + NC.line, background: NC.panel, fontSize: "11.5px" } },
            h("span", { style: { width: "7px", height: "7px", borderRadius: "50%", background: rc, flex: "none" } }),
            h("span", { style: { flex: 1, minWidth: 0, color: NC.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, title: runResult.error || (res && (res.summary || res.verdict)) || "" }, runResult.error || (res && (res.summary || res.verdict)) || "完成"),
            res && res.applyToken ? h("button", { type: "button", "data-testid": "run-apply", onClick: applyPending, style: { height: "24px", padding: "0 7px", borderRadius: "6px", border: "1px solid " + NC.accent, background: "rgba(86,214,208,.1)", color: NC.accent, fontSize: "11px", cursor: "pointer" } }, "确认执行") : null);
        }
        return h("div", { "data-testid": "panel", ref: rootRef, "data-drag-root": "", style: { position: "fixed", left: pos ? pos.x + "px" : "auto", right: pos ? "auto" : "16px", top: pos ? pos.y + "px" : "56px", zIndex: 2147483000, width: "min(402px, calc(100vw - 24px))", maxHeight: "min(84vh, 820px)", overflowY: "auto", boxSizing: "border-box", background: NC.bg, color: NC.text, border: "1px solid " + NC.line, borderRadius: "14px", padding: "14px", boxShadow: "0 18px 60px rgba(0,0,0,.48)", fontFamily: "Segoe UI, system-ui, sans-serif", fontSize: "12px" } },
          h("header", { "data-testid": "drag-handle", title: "按住拖动面板；拖到屏幕左侧自动吸附", onMouseDown: function (e) { startDrag(e, "panel"); }, style: { display: "flex", alignItems: "center", gap: "9px", marginBottom: "12px", cursor: "grab", userSelect: "none" } },
            h("div", { style: { width: "28px", height: "28px", borderRadius: "8px", border: "1px solid rgba(86,214,208,.38)", background: "rgba(86,214,208,.08)", color: NC.accent, display: "grid", placeItems: "center", fontFamily: "ui-monospace,monospace", fontWeight: 700, fontSize: "12px", flex: "none" } }, "TS"),
            h("div", { style: { flex: 1, minWidth: 0 } },
              h("div", { style: { fontSize: "13px", fontWeight: 700, letterSpacing: ".08em", fontFamily: "ui-monospace,monospace" } }, "插件闸门"),
              h("div", { style: { color: NC.muted, fontSize: "10.5px", marginTop: "1px" } }, shortProfile(profile) + " · 安装前检查与界面占用")),
            h("button", { type: "button", "data-testid": "refresh", title: "刷新", disabled: busy === "refresh", onClick: refresh, style: Object.assign({}, S.button, { height: "28px", minHeight: "28px", padding: "0 8px", background: NC.raised, borderColor: NC.line }) }, busy === "refresh" ? "…" : "↻"),
            h("button", { type: "button", "data-testid": "dock", title: pos && pos.x <= 16 ? "停靠到屏幕右侧" : "停靠到屏幕左侧", onClick: toggleDock, style: Object.assign({}, S.button, { height: "28px", minHeight: "28px", padding: "0 8px", background: "transparent", borderColor: NC.line }) }, pos && pos.x <= 16 ? "⇥" : "⇤"),
            h("button", { type: "button", "data-testid": "collapse", title: "收起为可拖动胶囊", onClick: function () { setOpen(false); }, style: Object.assign({}, S.button, { height: "28px", minHeight: "28px", padding: "0 8px", background: "transparent", borderColor: NC.line }) }, "—")),
          h("div", { "data-testid": "gate-badge", style: { display: "flex", alignItems: "center", gap: "12px", padding: "11px 12px", borderRadius: "10px", border: "1px solid " + gateColor, background: blocking ? "rgba(255,120,120,.07)" : !report ? "rgba(138,154,174,.06)" : "rgba(98,213,138,.06)" } },
            ring,
            h("div", { style: { flex: 1, minWidth: 0 } },
              h("div", { style: { fontSize: "13px", fontWeight: 650, color: gateColor } }, gateText),
              h("div", { style: { color: NC.muted, fontSize: "10.5px", marginTop: "3px" } }, report ? checks.length + " 项检查 · 阻塞 " + blocking + " · 警告 " + warnings : "缺少报告时不会假定检查通过"),
              h("div", { style: { display: "flex", gap: "5px", marginTop: "6px", flexWrap: "wrap" } },
                report ? h("span", { style: pillStyle(NC.green) }, "PASS " + passed) : null,
                warnings ? h("span", { style: pillStyle(NC.amber) }, "WARN " + warnings) : null,
                blocking ? h("span", { style: pillStyle(NC.red) }, "BLOCK " + blocking) : null)),
            h("button", { type: "button", "data-testid": "open-checks", onClick: function () { openStudio("checks"); }, style: Object.assign({}, S.button, { height: "28px", minHeight: "28px", padding: "0 8px", background: NC.raised, borderColor: NC.line, whiteSpace: "nowrap" }) }, "检查明细")),
          h("div", { style: { display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "6px", marginTop: "10px" } },
            statBox("插件", rows.length, NC.accent), statBox("停用", off, off ? NC.amber : NC.text), statBox("UI 争用", contested, contested ? NC.amber : NC.text), statBox("检查通过", passed + "/" + checks.length, report && !blocking ? NC.green : NC.red)),
          h("div", { "data-testid": "run-strip", style: { display: "flex", flexWrap: "wrap", gap: "5px", marginTop: "10px" } },
            actionBtn("doctor", "体检"), actionBtn("surfaces", "三查"), actionBtn("diagnose", "诊断"), actionBtn("full-scan", "全面扫描"), actionBtn("gate", "门禁"), actionBtn("snapshot-take", "快照"),
            h("button", { type: "button", "data-testid": "open-studio", onClick: function () { openStudio("overview"); }, style: { height: "30px", padding: "0 9px", borderRadius: "7px", border: "1px solid rgba(86,214,208,.42)", background: "rgba(86,214,208,.1)", color: NC.accent, fontSize: "11.5px", cursor: "pointer" } }, "Studio ↗")),
          runChip,
          sessions ? h("div", { "data-testid": "host-sessions", style: { display: "flex", alignItems: "center", gap: "6px", marginTop: "8px", fontSize: "11px", color: NC.muted, flexWrap: "wrap" } },
            h("span", { style: pillStyle(!sessions.ok ? NC.red : sessions.ms > 1500 ? NC.amber : NC.green) }, !sessions.ok ? "会话接口失败" : "会话 " + sessions.total + " · " + sessions.ms + "ms"),
            sessions.ok && sessions.ms > 1500 ? h("span", {}, "响应偏慢，侧边栏可能卡") : null,
            sessions.ok && sessions.total === 0 ? h("span", {}, "无会话") : null) : null,
          notice ? h("div", { "data-testid": "notice", style: { marginTop: "8px", fontSize: "11px", color: notice.kind === "error" ? NC.red : NC.muted } }, notice.text) : null,
          h("div", { style: { display: "flex", gap: "6px", marginTop: "11px" } },
            h("input", { type: "search", "data-testid": "search", value: query, onChange: function (e) { setQuery(e.target.value); }, placeholder: "搜索插件…", style: Object.assign({}, S.input, { flex: 1, minHeight: "30px", background: "#0a0f15", borderColor: NC.line }) }),
            [["all", "全部"], ["active", "运行"], ["off", "停用"], ["skipped", "跳过"]].map(function (item) {
              return h("button", { key: item[0], type: "button", onClick: function () { setFilter(item[0]); }, style: { height: "30px", padding: "0 8px", borderRadius: "7px", border: "1px solid " + (filter === item[0] ? "rgba(86,214,208,.42)" : NC.line), background: filter === item[0] ? "rgba(86,214,208,.1)" : "transparent", color: filter === item[0] ? NC.accent : NC.muted, fontSize: "11px", cursor: "pointer" } }, item[1]);
            })),
          (occ && occ.surfaces && occ.surfaces.length) ? h("div", { style: { marginTop: "11px", padding: "9px 10px", borderRadius: "9px", border: "1px solid " + NC.line, background: NC.panel } },
            h("div", { style: { display: "flex", justifyContent: "space-between", fontSize: "10.5px", color: NC.muted, marginBottom: "7px" } }, h("span", {}, "UI 面热点 · Top 5"), h("span", {}, contested + " 处共享")),
            occ.surfaces.slice(0, 5).map(function (s) {
              var count = s.count || (s.plugins && s.plugins.length) || 0;
              var max = Math.max(1, occ.surfaces[0].count || (occ.surfaces[0].plugins && occ.surfaces[0].plugins.length) || 1);
              var col = count > 10 ? NC.red : s.contested ? NC.amber : NC.accent;
              return h("div", { key: s.surface, style: { display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: "2px 8px", marginBottom: "5px" } },
                h("span", { style: Object.assign({ fontSize: "11px", color: NC.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, S.mono) }, s.surface),
                h("span", { style: Object.assign({ fontSize: "10.5px", color: NC.muted }, S.mono) }, String(count)),
                h("div", { style: { gridColumn: "1 / -1", height: "5px", borderRadius: "4px", background: "#0a1118", overflow: "hidden" } },
                  h("div", { style: { height: "100%", width: Math.max(2, Math.round(count / max * 100)) + "%", background: col, borderRadius: "3px" } })));
            })) : null,
          h("div", { "data-testid": "plugin-list", style: { marginTop: "11px", maxHeight: "248px", overflowY: "auto", border: "1px solid " + NC.line, borderRadius: "9px", background: NC.panel, padding: "4px" } },
            filtered.length ? filtered.map(function (r) {
              var color = r.engineSkipped ? NC.red : r.disabled ? NC.amber : NC.green;
              var label = r.engineSkipped ? "跳过" : r.disabled ? "停用" : "运行";
              return h("div", { key: r.name, "data-testid": "row-" + r.name, style: { display: "flex", alignItems: "center", gap: "6px", padding: "6px 7px", borderBottom: "1px solid rgba(34,49,64,.5)" } },
                h("span", { title: r.name, style: Object.assign({ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: "11.5px", color: NC.text }, S.mono) }, r.name),
                (r.ui && r.ui.length) ? h("span", { style: pillStyle(NC.blue) }, "UI " + r.ui.length) : null,
                h("span", { style: pillStyle(color) }, label));
            }) : h("div", { "data-testid": "empty-list", style: { padding: "14px", textAlign: "center", color: NC.muted, fontSize: "11.5px" } }, busy === "refresh" ? "读取中…" : "没有匹配的插件")),
          h("div", { style: { display: "flex", alignItems: "center", gap: "8px", marginTop: "10px", color: NC.faint, fontSize: "10.5px", lineHeight: 1.5 } },
            h("span", { style: { flex: 1 } }, "写操作留备份；重启 DSH 后生效。"),
            h("a", { href: "/turnstile/builder", target: "_blank", rel: "noopener", style: { color: NC.blue, textDecoration: "none" } }, "搭建器 ↗"),
            h("a", { href: consoleUrl("overview"), target: "_blank", rel: "noopener", style: { color: NC.accent, textDecoration: "none" } }, "Studio ↗")));
      }

      function consoleUrl(view) {
        var t = token();
        return "/turnstile/console" + (t ? "?token=" + encodeURIComponent(t) : "") + "#view=" + (view || "steward");
      }
      function ConsoleFrame(props) {
        return h("iframe", {
          "data-testid": props.testid,
          title: "Turnstile Studio",
          src: consoleUrl(props.view),
          style: { display: "block", width: "100%", height: props.main ? "100vh" : "calc(100vh - 170px)", minHeight: props.main ? "560px" : "520px", border: "0", background: "#080c11" }
        });
      }
      function SidebarIcon(props) {
        var size = props && props.size || 20;
        return h("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", "aria-hidden": "true" },
          h("path", { d: "M5 4h14v4H5zM5 10h14v10H5zM9 13v4M15 13v4", stroke: "currentColor", strokeWidth: 1.7, strokeLinejoin: "round" }));
      }

      // 把观测到的 slot 记录交给宿主存盘（供 tools/ui-atlas.mjs 的运行时列使用）。
      try {
        var t0 = token();
        var sendSlots = function () {
          try {
            fetch("/turnstile/slot-map" + (t0 ? "?token=" + encodeURIComponent(t0) : ""), {
              method: "POST", headers: { "content-type": "application/json" },
              body: JSON.stringify({ slots: globalSlotsSnapshot() }),
            }).catch(function () {});
          } catch (e) {}
        };
        sendSlots();
        // 挂载时插件可能还没全部注入，4 秒后再报一次（覆盖晚到的那批）
        setTimeout(sendSlots, 4000);
      } catch (e) {}
      try { window.__DSH_SLOTS_SNAPSHOT__ = globalSlotsSnapshot; } catch (e) {}

      // 四个入口，同一份业务页面：轻量悬浮、设置页、左侧完整页面、斜杠命令。
      ctx.slots.inject("shell.overlay", function () {
        return ctx.slots.register({ name: "shell.overlay", id: "turnstile.plugin-list" }, Card);
      });
      ctx.slots.inject("settings.section", function () {
        return ctx.slots.register({
          name: "settings.section", id: "turnstile", order: 120,
          label: function () { return "Turnstile 环境管理"; }
        }, function SettingsSection() { return h(ConsoleFrame, { testid: "turnstile-settings", view: "steward" }); });
      });
      ctx.slots.inject("main", function () {
        return ctx.slots.register({ name: "main", key: "turnstile" }, function TurnstileMain() {
          return h(ConsoleFrame, { testid: "turnstile-main", view: "steward", main: true });
        });
      });
      ctx.slots.inject("sidebar.panellist", function () {
        return ctx.slots.register({
          name: "sidebar.panellist", id: "turnstile", order: 60,
          label: function () { return "Turnstile 环境管理"; }
        }, SidebarIcon);
      });
      ctx.effect(function () {
        return ctx.commandUi.register({
          name: "turnstile",
          label: function () { return "打开 Turnstile 环境管理"; },
          description: function () { return "检查插件、切换主 DSH / mini、管理实验环境"; },
          available: function () { return true; },
          ui: { kind: "action", run: function () { ctx.layout.selectPanel("turnstile"); } }
        });
      }, "turnstile: /turnstile command");
    };
    return module.exports;
  },
});
