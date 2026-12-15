#!/usr/bin/env node
// Offline integration test for the refactored popup Card + host routes.
import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { apply } from "../plugins/turnstile-popup/lib/index.js";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const state = join(root, "state");
mkdirSync(state, { recursive: true });
const tmp = mkdtempSync(join(state, ".panel-e2e-"));
const home = join(tmp, "home");
const profile = join(home, "profiles", "mini");
const patchPath = join(profile, "cordis.patch.yml");
const steps = [], pageErrors = [];
let browser = null, server = null;
const ok = (name, pass, detail = "") => { steps.push({ name, pass, detail }); console.log((pass ? "  PASS  " : "  FAIL  ") + name + (detail ? "   " + detail : "")); };
const write = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };
try {
  const plugins = [
    { name: "plug-alpha", row: "alpha-row", inject: ["@deepseek-ai/dsh-client-ui-settings"] },
    { name: "plug-beta", row: "beta-row", inject: [] },
    { name: "plug-gamma", row: "gamma-row", inject: ["@deepseek-ai/dsh-client-ui-settings"] },
  ];
  const dependencies = {};
  for (const p of plugins) {
    dependencies[p.name] = "1.0.0";
    write(join(profile, "node_modules", p.name, "package.json"), JSON.stringify({ name: p.name, version: "1.0.0", dsh: { bundle: { patch: "cordis.patch.yml" }, client: { inject: p.inject } } }, null, 2));
    write(join(profile, "node_modules", p.name, "cordis.patch.yml"), "- insert:\n    - id: " + p.row + "\n      name: '" + p.name + "'\n");
  }
  write(join(profile, "package.json"), JSON.stringify({ name: "panel-e2e", private: true, dependencies, dsh: { profile: { bundles: plugins.map((p) => p.name) } } }, null, 2));
  write(patchPath, "- id: alpha-row\n  name: plug-alpha\n  config:\n    anchor: top-left\n    customSetting: keep-me\n- id: beta-row\n  name: plug-beta\n  disabled: true\n");
  write(join(tmp, "state", "report-mini.json"), JSON.stringify({ profile: "mini", result: "blocked", blocking: ["prompt-vars"], checks: [{ name: "prompt-vars", ok: false, findings: [{ message: "unsupported variable" }] }, { name: "dependency-risk", ok: true, findings: [] }] }));
  write(join(tmp, "state", "occupancy-mini.json"), JSON.stringify({ findings: [{ surface: "ui-settings" }], surfaces: [{ surface: "ui-settings", plugins: ["plug-alpha", "plug-gamma"], count: 2, hardcoded: ["plug-gamma"], contested: true, anchors: { "plug-alpha": "top-left" } }] }));
  process.env.DSH_HOME = home;
  process.env.DSH_TURNSTILE_HOME = tmp;
  process.env.DSH_TURNSTILE_STATE = join(tmp, "state");
  const routes = [];
  const ctx = { webServer: { register(route) { routes.push(route); } }, effect(fn) { fn(); return () => {}; } };
  apply(ctx, { profile: "mini" });
  server = createServer((req, res) => {
    const pathname = new URL(req.url, "http://127.0.0.1").pathname;
    if (pathname === "/") { res.setHeader("content-type", "text/html; charset=utf-8"); res.end("<!doctype html><html><body><div id=\"root\"></div></body></html>"); return; }
    if (pathname === "/api/session/list") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ result: { ok: true, value: { items: [{ sessionId: "s1", running: false, projections: { values: { title: "fixture" } } }] } } })); return; }
    const route = routes.find((r) => r.path === pathname);
    if (!route) { res.statusCode = 404; res.end("not found"); return; }
    Promise.resolve(route.handler(req, res)).catch((e) => { res.statusCode = 500; res.end(String(e && e.message || e)); });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  const launchErrors = [];
  for (const channel of ["msedge", "chrome"]) { try { browser = await chromium.launch({ channel, headless: true }); break; } catch (e) { launchErrors.push(e); } }
  if (!browser) { try { browser = await chromium.launch({ headless: true }); } catch (e) { launchErrors.push(e); } }
  if (!browser) { console.log("SKIP: no Edge/Chrome/Chromium browser available"); process.exitCode = 3; } else {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.on("pageerror", (e) => pageErrors.push(String(e.message || e)));
    await page.goto(base + "/?token=e2e-token", { waitUntil: "domcontentloaded" });
    await page.addScriptTag({ path: join(root, "node_modules", "react", "umd", "react.production.min.js") });
    await page.addScriptTag({ path: join(root, "node_modules", "react-dom", "umd", "react-dom.production.min.js") });
    await page.evaluate(() => { window.__ModuleLoader__ = { load(definition) { window.__turnstileDefinition = definition; } }; });
    await page.addScriptTag({ path: join(root, "plugins", "turnstile-popup", "lib", "client.js") });
    await page.evaluate(() => {
      const exported = window.__turnstileDefinition.factory(() => window.React);
      const records = new Map([["shell.overlay", { declaredBy: "e2e", entries: new Map([["panel", { id: "panel" }]]) }]]);
      const ctx = { slots: { _core: { records }, register(meta, component) { return component; }, inject(slot, fn) { const c = fn(); if (slot === "shell.overlay") window.__PanelComponent = c; } },
        effect(fn) { try { fn(); } catch (e) {} return () => {}; }, commandUi: { register(m) { return m; } }, layout: { selectPanel() {} }, settings: { section() {} } };
      exported.apply(ctx);
      window.ReactDOM.createRoot(document.getElementById("root")).render(window.React.createElement(window.__PanelComponent));
    });
    await page.waitForSelector('[data-testid="panel"]');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid^="row-"]').length === 3);
    ok("panel mounts with real client and host routes", (await page.locator('[data-testid="panel"]').count()) === 1);
    await page.waitForFunction(() => /项阻塞/.test(document.querySelector('[data-testid="gate-badge"]')?.innerText || ""));
    ok("gate verdict comes from report", /发现 1 项阻塞/.test(await page.locator('[data-testid="gate-badge"]').innerText()));
    ok("all three plugins render", (await page.locator('[data-testid^="row-"]').count()) === 3);
    await page.locator('[data-testid="search"]').fill("not-a-plugin");
    await page.waitForSelector('[data-testid="empty-list"]');
    ok("search shows an explicit empty state", (await page.locator('[data-testid="empty-list"]').count()) === 1);
    await page.locator('[data-testid="search"]').fill("");
    await page.waitForFunction(() => document.querySelectorAll('[data-testid^="row-"]').length === 3);
    await page.locator('[data-testid="panel"] button', { hasText: "停用" }).first().click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid^="row-"]').length === 1 && document.querySelector('[data-testid="row-plug-beta"]'));
    ok("status filter shows only disabled plugins", (await page.locator('[data-testid="row-plug-beta"]').count()) === 1 && (await page.locator('[data-testid="row-plug-alpha"]').count()) === 0);
    await page.locator('[data-testid="panel"] button', { hasText: "全部" }).first().click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid^="row-"]').length === 3);
    await page.locator('[data-testid="collapse"]').click();
    await page.waitForSelector('[data-testid="reopen"]');
    const r0 = await page.locator('[data-testid="reopen"]').boundingBox();
    await page.mouse.move(r0.x + r0.width / 2, r0.y + r0.height / 2);
    await page.mouse.down();
    await page.mouse.move(320, 300, { steps: 6 });
    await page.mouse.move(66, 300, { steps: 4 });
    await page.mouse.up();
    await page.waitForFunction(() => { const r = document.querySelector('[data-testid="reopen"]')?.getBoundingClientRect(); return r && r.left <= 16; });
    const r1 = await page.locator('[data-testid="reopen"]').boundingBox();
    const stored = await page.evaluate(() => localStorage.getItem("turnstile.panelPos"));
    ok("collapsed pill drags and snaps to left edge", r1.x <= 16 && Boolean(stored) && JSON.parse(stored).x <= 16, "x=" + Math.round(r1.x));
    await page.mouse.click(r1.x + r1.width / 2, r1.y + r1.height / 2);
    await page.waitForSelector('[data-testid="panel"]');
    const pBox = await page.locator('[data-testid="panel"]').boundingBox();
    ok("pill click reopens panel at docked position", pBox.x <= 16 && (await page.locator('[data-testid="dock"]').count()) === 1, "x=" + Math.round(pBox.x));
    ok("no uncaught page errors", pageErrors.length === 0, pageErrors.slice(0, 2).join(" | "));
  }
} finally {
  try { if (browser) await browser.close(); } catch {}
  try { if (server) server.close(); } catch {}
  try { rmSync(tmp, { recursive: true, force: true }); } catch {}
}
const failed = steps.filter((s) => !s.pass);
console.log("\n" + (steps.length - failed.length) + "/" + steps.length + " checks passed");
if (failed.length) process.exitCode = 1;
