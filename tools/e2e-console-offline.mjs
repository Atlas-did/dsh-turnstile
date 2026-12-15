#!/usr/bin/env node
// Offline browser e2e for Turnstile Studio (the modular full-window console).
let chromium;
try { ({ chromium } = await import('playwright-core')); } catch {
  console.error('needs playwright-core (npm i -D playwright-core) and a system Edge');
  process.exit(3);
}
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { copyTreeSafe } from './safe-copy.mjs';
import { createConsoleServer } from './console-server.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const stateDir = join(root, 'state');
mkdirSync(stateDir, { recursive: true });
const tmp = mkdtempSync(join(stateDir, '.console-e2e-'));
const profileDir = join(tmp, 'console-fixture');
copyTreeSafe(join(root, 'tests', 'console-fixture'), profileDir);
const steps = [], pageErrors = [];
let browser, server;
const ok = (name, pass, detail = '') => {
  steps.push({ name, pass });
  console.log((pass ? '  PASS  ' : '  FAIL  ') + name + (detail ? '   ' + detail : ''));
};
try {
  const outState = join(tmp, '.turnstile-state');
  mkdirSync(outState, { recursive: true });
  for (const f of ['gate-history.json', 'occupancy-console-fixture.json', 'report-console-fixture.json']) {
    const src = join(root, 'tests', 'console-fixture', '.turnstile', f);
    if (existsSync(src)) copyFileSync(src, join(outState, f));
  }
  server = createConsoleServer({ profileDir, stateDir: outState, fixture: true });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const launchErrors = [];
  for (const channel of ['msedge', 'chrome']) {
    try { browser = await chromium.launch({ channel, headless: true }); break; }
    catch (e) { launchErrors.push(e); }
  }
  if (!browser) {
    try { browser = await chromium.launch({ headless: true }); }
    catch (e) { launchErrors.push(e); }
  }
  if (!browser) {
    console.log('SKIP: no Edge/Chrome/Chromium browser available');
    console.log(String(launchErrors.at(-1) || '').slice(0, 180));
    process.exitCode = 3;
  } else {
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
    await page.setExtraHTTPHeaders({ 'x-turnstile-token': server.turnstileToken });
    page.on('pageerror', (e) => pageErrors.push(String(e.message || e)));
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="main"] .page-head h1');
    await page.waitForFunction(() => document.querySelector('[data-testid="connection"]')?.textContent.includes('数据已连接'));
    const text = (sel) => page.locator(sel).first().innerText();
    const count = (sel) => page.locator(sel).count();
    ok('studio overview mounts', (await text('[data-testid="main"] .page-head h1')).includes('控制台总览'));
    const navText = await text('[data-testid="nav"]');
    ok('navigation exposes groups and counts', ['监控', '资产', '质量'].every((g) => navText.includes(g)) && !navText.includes('undefined'), JSON.stringify(navText.slice(0, 120)));
    ok('overview shows gate + charts', (await count('.chart-svg')) >= 1 && (await count('.bar-list')) >= 2);
    const views = [
      ['environment', '环境管家'], ['plugins', '插件'], ['surfaces', 'UI 占用'], ['checks', '门禁检查'],
      ['architecture', '深层架构'], ['history', '历史与审计'], ['tools', '工具与命令'], ['overview', '控制台总览'],
    ];
    for (const [view, title] of views) {
      await page.locator('[data-testid="nav-' + view + '"]').click();
      await page.waitForFunction((t) => document.querySelector('[data-testid="main"] .page-head h1')?.textContent.includes(t), title);
      ok('navigation opens ' + view, (await count('[data-testid="nav-' + view + '"].active')) === 1 && (await text('[data-testid="main"] .page-head h1')).includes(title));
    }
    await page.locator('[data-testid="nav-plugins"]').click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="main"] tbody tr').length === 3);
    ok('plugin inventory renders fixture plugins', (await count('[data-testid="main"] tbody tr')) === 3);
    await page.locator('[data-testid="global-search"]').fill('alpha');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="main"] tbody tr').length === 1);
    ok('global filter narrows plugin list', (await text('[data-testid="main"] tbody')).includes('plug-alpha'));
    await page.locator('[data-testid="global-search"]').fill('no-such-plugin');
    await page.waitForFunction(() => document.querySelector('[data-testid="main"] .empty-state'));
    ok('filtered empty state is explicit', (await count('[data-testid="main"] .empty-state')) >= 1);
    await page.locator('[data-testid="global-search"]').fill('');
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="main"] tbody tr').length === 3);
    await page.locator('[data-testid="main"] tbody tr').first().click();
    await page.waitForFunction(() => document.querySelector('[data-testid="inspector"]')?.innerText.includes('plug-alpha'));
    ok('plugin selection fills inspector', (await text('[data-testid="inspector"]')).includes('alpha-row'));
    await page.locator('[data-testid="nav-architecture"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.arch-node').length > 0);
    const before = await text('[data-testid="main"] .page-head h1');
    await page.locator('.arch-node').first().click();
    await page.waitForFunction(() => document.querySelectorAll('.breadcrumbs .crumb').length >= 2);
    ok('architecture drills into plugin node', before.includes('深层架构') && (await count('.breadcrumbs .crumb')) >= 2);
    await page.locator('[data-testid="nav-tools"]').click();
    await page.waitForFunction(() => document.querySelector('[data-testid="main"]')?.innerText.includes('只读命令'));
    ok('tools view exposes command runner', (await count('[data-testid="main"] .list-item.clickable')) >= 10);
    ok('no uncaught page errors', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
  }
} finally {
  try { if (browser) await browser.close(); } catch {}
  try { if (server) server.close(); } catch {}
  try { rmSync(tmp, { recursive: true, force: true }); } catch {}
}
const failed = steps.filter((s) => !s.pass);
console.log('\n' + (steps.length - failed.length) + '/' + steps.length + ' checks passed');
if (failed.length) process.exitCode = 1;
