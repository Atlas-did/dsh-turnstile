#!/usr/bin/env node
// 从主环境（或任意终端）一句话操控 mini：start / stop / status / url / cmd / test。
//
// usage:
//   node tools/mini-ctl.mjs status
//   node tools/mini-ctl.mjs url
//   node tools/mini-ctl.mjs start [--port 18770]
//   node tools/mini-ctl.mjs stop
//   node tools/mini-ctl.mjs cmd "node tools/ui-surfaces.mjs <profile>"
//
// 约定：mini 的根目录由 MINI_HOME 指定，默认 C:/Users/<you>/Desktop/mini-harness。
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

const argv = process.argv.slice(2);
const cmd = argv[0] || 'status';
const val = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };
// MINI 目录：显式 --mini / MINI_HOME，否则依次试几个常见位置（不再硬编码某台机器的布局）
function guessMini() {
  const explicit = val('--mini') || process.env.MINI_HOME;
  if (explicit) return explicit;
  const candidates = [
    join(homedir(), 'Desktop', 'mini-harness'),
    join(homedir(), 'mini-harness'),
    join(process.cwd(), 'mini-harness'),
    process.cwd(),
  ];
  return candidates.find((c) => existsSync(join(c, 'runtime'))) || candidates[0];
}
const MINI = guessMini();
const PORT = Number(val('--port') || process.env.MINI_PORT || 18770);
const LOG = join(MINI, 'logs', 'mini.log');
const jsonMode = process.argv.includes('--json');
function report(data, message, code = 0) {
  if (jsonMode) console.log(JSON.stringify({ ...data, summary: message }));
  else if (message) console.log(message);
  process.exit(code);
}
// 仓库位置：优先本文件所在仓库（tools/ 的上一级），不再假定 <MINI>/oss/dsh-turnstile
const REPO = process.env.TURNSTILE_REPO
  || (existsSync(join(MINI, 'oss', 'dsh-turnstile', 'tools')) ? join(MINI, 'oss', 'dsh-turnstile') : dirname(dirname(fileURLToPath(import.meta.url))));

if (!existsSync(MINI)) {
  const message = '找不到 mini 目录：' + MINI + '（用 --mini 或 MINI_HOME 指定）';
  if (jsonMode) report({ ok: false, status: 'unknown', mini: MINI, port: PORT, log: LOG, error: message }, message, 2);
  console.error(message);
  process.exit(2);
}

function logTail(n = 2000) {
  try { const t = readFileSync(LOG, 'utf8'); return t.slice(-n); } catch { return ''; }
}
function url() {
  // 日志是追加写的：必须取**最后一条**，第一条是上一次启动的旧 token（root 会 401）
  const all = [...logTail(200000).matchAll(/http:\/\/127\.0\.0\.1:(\d+)\/\?token=([A-Za-z0-9_-]+)/g)];
  const m = all[all.length - 1];
  return m ? { port: Number(m[1]), token: m[2], url: m[0] } : null;
}
async function alive() {
  const u = url();
  if (!u) return false;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 1500);
    const r = await fetch('http://127.0.0.1:' + u.port + '/', { signal: ctrl.signal });
    clearTimeout(t);
    return r.status < 500;
  } catch { return false; }
}

if (cmd === 'status') {
  const up = await alive();
  const u = url();
  if (jsonMode) report({ ok: true, status: up ? 'running' : 'stopped', mini: MINI, port: PORT, log: LOG, url: up && u ? u.url : null }, 'mini ' + (up ? '运行中' : '未运行'));
  console.log('mini ' + (up ? '运行中' : '未运行') + ' · ' + MINI);
  if (up && u) console.log('  url  ' + u.url.slice(0, 46) + '…');
  if (!up) console.log('  （日志里最后一条 url 可能已失效）');
  console.log('  port ' + PORT + '  日志 ' + LOG);
  // JSON 模式下「未运行」是合法状态：退出码 0，让调用方区分「读不到」与「就是没开」
  process.exit(process.argv.includes('--json') ? 0 : (up ? 0 : 1));
}

if (cmd === 'url') {
  const u = url();
  if (!u) {
    const message = '日志里还没有带 token 的 URL（先 start）';
    if (jsonMode) report({ ok: false, status: 'stopped', mini: MINI, port: PORT, log: LOG, url: null, error: message }, message, 1);
    console.error(message);
    process.exit(1);
  }
  if (jsonMode) report({ ok: true, status: 'url-available', mini: MINI, port: u.port, log: LOG, url: u.url }, 'mini URL 已就绪');
  console.log(u.url);
  process.exit(0);
}

if (cmd === 'stop') {
  const ps = join(MINI, '..', '_sm17.ps1');
  try {
    if (existsSync(ps)) execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps], { encoding: 'utf8', timeout: 60000 });
    else execFileSync('powershell', ['-NoProfile', '-Command', 'Get-CimInstance Win32_Process -Filter "Name=\'node.exe\'" | Where-Object { $_.CommandLine -like \'*mini*18770*\' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }'], { encoding: 'utf8', timeout: 60000 });
    report({ ok: true, status: 'stopped', mini: MINI, port: PORT, log: LOG }, 'mini 已停止');
  } catch (e) {
    const message = '停止失败：' + String(e.message).slice(0, 120);
    if (jsonMode) report({ ok: false, status: 'unknown', mini: MINI, port: PORT, log: LOG, error: message }, message, 1);
    console.error(message);
    process.exit(1);
  }
}

if (cmd === 'start') {
  if (await alive()) {
    const u = url();
    report({ ok: true, status: 'running', mini: MINI, port: u.port, log: LOG, url: u.url }, 'mini 已在运行');
  }
  const env = {
    ...process.env,
    DSH_HOME: join(MINI, 'home'),
    DSH_TURNSTILE_STATE: join(MINI, 'state'),
    DSH_TURNSTILE_HOME: REPO,
    DSH_TURNSTILE_LOG: LOG,
  };
  mkdirSync(join(MINI, 'logs'), { recursive: true });
  const bin = join(MINI, 'runtime', 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');
  if (!existsSync(bin)) {
    const message = '找不到 dsh 运行时：' + bin;
    if (jsonMode) report({ ok: false, status: 'unknown', mini: MINI, port: PORT, log: LOG, error: message }, message, 2);
    console.error(message);
    process.exit(2);
  }
  // stdout/stderr 必须落到日志：不然进程自己生成的新 token 谁也看不到，
  // 而 `/` 会一直 401（插件路由却还能用，掩盖了问题）。
  const { openSync } = await import('node:fs');
  const logFd = openSync(LOG, 'a');
  const child = spawn(process.execPath, [bin, 'mini', '--no-open', '--port', String(PORT)], { cwd: MINI, env, detached: true, stdio: ['ignore', logFd, logFd], windowsHide: true });
  child.unref();
  if (!jsonMode) console.log('已启动（pid ' + child.pid + '），等它就绪…');
  for (let i = 0; i < 40; i += 1) {
    await new Promise((r) => setTimeout(r, 1500));
    if (await alive()) {
      const u = url();
      report({ ok: true, status: 'running', mini: MINI, port: u.port, log: LOG, pid: child.pid, url: u.url }, 'mini 已启动并就绪');
    }
  }
  const message = '60 秒内没起来，看日志：' + LOG;
  if (jsonMode) report({ ok: false, status: 'failed', mini: MINI, port: PORT, log: LOG, pid: child.pid, error: message }, message, 1);
  console.error(message);
  process.exit(1);
}

if (cmd === 'cmd') {
  const line = argv.slice(1).join(' ');
  if (!line) { console.error('用法: node tools/mini-ctl.mjs cmd "<命令>"'); process.exit(2); }
  try {
    // 命令里的 tools/ 都在仓库里，所以默认在 oss/dsh-turnstile 下跑（可用 --cwd 覆盖）
    const where = val('--cwd') || (existsSync(REPO) ? REPO : MINI);
    const out = execFileSync(line, { shell: true, cwd: where, encoding: 'utf8', timeout: 300000, env: { ...process.env, DSH_HOME: join(MINI, 'home'), DSH_TURNSTILE_STATE: join(MINI, 'state'), DSH_TURNSTILE_HOME: REPO } });
    process.stdout.write(out);
    process.exit(0);
  } catch (e) {
    process.stdout.write(String(e.stdout || ''));
    process.stderr.write(String(e.stderr || e.message));
    process.exit(e.status || 1);
  }
}

if (cmd === 'scan' || cmd === 'ai-scan') {
  const rest = argv.slice(1);
  const target = rest.find((a) => !a.startsWith('-')) || 'mini';
  const scanArgs = [];
  if (target === 'big' || target === 'desktop') {
    const h = join(process.env.USERPROFILE || homedir(), '.dsh');
    scanArgs.push(join(h, 'profiles', 'desktop'), '--home', h);
  } else if (target === 'mini') {
    const h = join(MINI, 'home');
    scanArgs.push(join(h, 'profiles', 'mini'), '--home', h);
  } else {
    scanArgs.push(target);
  }
  if (cmd === 'ai-scan' || rest.includes('--ai')) scanArgs.push('--ai');
  if (rest.includes('--no-dump')) scanArgs.push('--no-dump');
  if (jsonMode) scanArgs.push('--json');
  const res = spawnSync(process.execPath, [join(REPO, 'tools', 'full-scan.mjs'), ...scanArgs], { stdio: 'inherit', env: { ...process.env, DSH_TURNSTILE_STATE: process.env.DSH_TURNSTILE_STATE || join(MINI, 'state') } });
  process.exit(res.status == null ? 1 : res.status);
}

if (cmd === 'big') {
  const rest = argv.slice(1);
  if (!rest.length) { console.error('用法: node tools/mini-ctl.mjs big <turnstile 子命令> ...'); process.exit(2); }
  const bigHome = join(process.env.USERPROFILE || homedir(), '.dsh');
  const env = { ...process.env, DSH_HOME: bigHome, DSH_TURNSTILE_STATE: process.env.DSH_TURNSTILE_STATE || join(MINI, 'state'), DSH_TURNSTILE_HOME: REPO };
  const res = spawnSync(process.execPath, [join(REPO, 'tools', 'turnstile.mjs'), ...rest], { stdio: 'inherit', env });
  process.exit(res.status == null ? 1 : res.status);
}

console.error('usage: node tools/mini-ctl.mjs status|url|start|stop|cmd "<命令>"|scan [big|mini|<profile>] [--ai]|ai-scan [big|mini|<profile>]|big <turnstile 子命令> ...');
process.exit(2);
