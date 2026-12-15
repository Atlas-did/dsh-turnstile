// DSH 0.3 compatibility: runtime discovery + engines.dsh / @deepseek-ai/dsh* peers evaluation.
// Mirrors @deepseek-ai/dsh-app-boot evaluatePluginCompatibility: engines.dsh decides alone, else
// every dsh peer must match (includePrerelease); workspace:^/~/* peers refer to the running version.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { createRequire } from 'node:module';

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const norm = (p) => String(p || '').split(sep).join('/');
const uniq = (a) => [...new Set(a.filter(Boolean))];

function readJson(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
}

function addRuntimeFromPackage(bases, pkgFile, kind) {
  const manifest = readJson(pkgFile);
  if (!manifest || manifest.name !== '@deepseek-ai/' + kind) return null;
  const pkgDir = dirname(pkgFile);
  const scopeDir = dirname(pkgDir);
  const nm = dirname(scopeDir);
  const runtimeDir = dirname(nm);
  const v = typeof manifest.version === 'string' && SEMVER_RE.test(manifest.version) ? manifest.version : '';
  if (!v) return null;
  return { version: v, runtimeDir, packageDir: pkgDir, hostModule: kind === 'dsh-app-boot' ? join(pkgDir, 'lib', 'index.js') : '', source: kind, manifest };
}

export function discoverRuntime(options = {}) {
  const env = options.env || process.env;
  const bases = [];
  const add = (p) => { if (p) bases.push(resolve(String(p))); };
  if (options.runtimeDir) add(options.runtimeDir);
  if (env.DSH_RUNTIME_DIR) add(env.DSH_RUNTIME_DIR);
  if (env.DSH_RUNTIME) add(env.DSH_RUNTIME);
  if (env.DSH_BUNDLE_DIR) add(env.DSH_BUNDLE_DIR);
  const bin = options.dshBin || env.DSH_BIN;
  if (bin) {
    let d = dirname(resolve(String(bin)));
    for (let i = 0; i < 6; i++) { add(d); add(join(d, 'node_modules')); d = dirname(d); }
  }
  const moduleDir = dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
  const roots = uniq([options.root, env.DSH_TURNSTILE_ROOT, env.DSH_TURNSTILE_HOME, moduleDir]);
  const searched = new Set();
  for (const start of roots) {
    let r = resolve(String(start));
    for (let depth = 0; depth < 8; depth++) {
      if (searched.has(r)) { r = dirname(r); continue; }
      searched.add(r);
      for (const sub of ['', 'node_modules', 'runtime-dsh03', 'runtime-dsh03/node_modules', 'dsh-bundle', 'dsh-bundle/node_modules', 'runtime', 'runtime/node_modules']) add(join(r, sub));
      r = dirname(r);
    }
  }
  for (const hb of Array.isArray(options.hostBases) ? options.hostBases : []) {
    let d = String(hb).startsWith('file:') ? new URL(hb).pathname.replace(/^\/([A-Za-z]:)/, '$1') : resolve(String(hb));
    try { if (existsSync(d) && statSync(d).isFile()) d = dirname(d); else if (/\.(js|mjs|cjs)$/.test(d) && !existsSync(d)) d = dirname(d); } catch { d = dirname(d); }
    for (let i = 0; i < 7; i++) { add(d); add(join(d, 'node_modules')); d = dirname(d); }
  }
  const candidates = [];
  for (const b of bases) {
    for (const kind of ['dsh-app-boot', 'dsh']) {
      const f = join(b, '@deepseek-ai', kind, 'package.json');
      if (existsSync(f)) { const r = addRuntimeFromPackage(bases, f, kind); if (r) candidates.push(r); }
      const f2 = join(b, 'node_modules', '@deepseek-ai', kind, 'package.json');
      if (existsSync(f2)) { const r = addRuntimeFromPackage(bases, f2, kind); if (r) candidates.push(r); }
    }
  }
  const preferred = env.DSH_VERSION && SEMVER_RE.test(env.DSH_VERSION) ? env.DSH_VERSION : '';
  let picked = candidates.find((c) => c.version === preferred) || candidates[0] || null;
  if (preferred && (!picked || picked.version !== preferred)) {
    picked = { version: preferred, runtimeDir: picked ? picked.runtimeDir : '', packageDir: picked ? picked.packageDir : '', hostModule: picked ? picked.hostModule : '', source: 'env-DSH_VERSION', manifest: null };
  }
  const semver = loadSemver(bases, options.root, env, picked);
  return Object.assign({ version: picked ? picked.version : '', runtimeDir: picked ? picked.runtimeDir : '', packageDir: picked ? picked.packageDir : '', hostModule: picked ? picked.hostModule : '', source: picked ? picked.source : '', semver }, { bases: uniq(bases) });
}

export function loadSemver(bases, root, env = process.env, picked = null) {
  const anchors = [];
  if (picked && picked.runtimeDir) anchors.push(join(picked.runtimeDir, 'package.json'));
  if (picked && picked.packageDir) anchors.push(join(picked.packageDir, 'package.json'));
  for (const b of bases || []) anchors.push(join(b, 'package.json'));
  if (root) anchors.push(join(root, 'package.json'));
  if (env.DSH_TURNSTILE_ROOT) anchors.push(join(env.DSH_TURNSTILE_ROOT, 'package.json'));
  for (const a of uniq(anchors)) {
    try { const req = createRequire(a); const s = req('semver'); if (s && typeof s.satisfies === 'function') return s; } catch {}
  }
  try { return createRequire(import.meta.url)('semver'); } catch {}
  return null;
}

function parseVer(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(String(v || '').trim());
  if (!m) return null;
  return { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] ? m[4].split('.').map((x) => (/^\d+$/.test(x) ? +x : x)) : [] };
}
function cmpPre(a, b) {
  if (!a.length && !b.length) return 0;
  if (!a.length) return 1;
  if (!b.length) return -1;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (i >= a.length) return -1;
    if (i >= b.length) return 1;
    const x = a[i], y = b[i];
    if (x === y) continue;
    if (typeof x === 'number' && typeof y === 'number') return x < y ? -1 : 1;
    if (typeof x === 'number') return -1;
    if (typeof y === 'number') return 1;
    return x < y ? -1 : 1;
  }
  return 0;
}
function cmpVer(a, b) {
  const x = parseVer(a), y = parseVer(b);
  if (!x || !y) return 0;
  for (const k of ['major', 'minor', 'patch']) if (x[k] !== y[k]) return x[k] < y[k] ? -1 : 1;
  return cmpPre(x.pre, y.pre);
}
function bump(v, kind) {
  const x = parseVer(v); if (!x) return v;
  if (kind === 'caret') {
    if (x.major > 0) return (x.major + 1) + '.0.0-0';
    if (x.minor > 0) return '0.' + (x.minor + 1) + '.0-0';
    return '0.0.' + (x.patch + 1) + '-0';
  }
  if (x.minor !== undefined && kind === 'tilde-minor') return x.major + '.' + (x.minor + 1) + '.0-0';
  return (x.major + 1) + '.0.0-0';
}
function simpleSatisfies(version, range) {
  if (!parseVer(version)) return false;
  const raw = String(range == null ? '' : range).trim();
  if (!raw) return false;
  const alts = raw.split('||');
  for (let alt of alts) {
    alt = alt.trim();
    if (!alt) continue;
    let ok = true;
    const hyphen = /^(\S+)\s+-\s+(\S+)$/.exec(alt);
    if (hyphen) {
      ok = cmpVer(version, hyphen[1]) >= 0 && cmpVer(version, hyphen[2]) <= 0;
    } else {
      // allow "> = 1.2.3" spacing and split comparators
      const toks = alt.replace(/([<>]=?|=)\s+/g, '$1').split(/\s+/).filter(Boolean);
      for (const t of toks) {
        if (t === '*' || t === 'x' || t === 'X') continue;
        if (/^\^/.test(t)) {
          const v = t.slice(1).replace(/^v/, '');
          if (!parseVer(v)) return false;
          ok = ok && cmpVer(version, v) >= 0 && cmpVer(version, bump(v, 'caret')) < 0;
        } else if (/^~/.test(t)) {
          const v = t.slice(1).replace(/^v/, '');
          if (!parseVer(v)) return false;
          const upper = bump(v, 'tilde-minor');
          ok = ok && cmpVer(version, v) >= 0 && cmpVer(version, upper) < 0;
        } else {
          const m = /^(>=|<=|>|<|=)?v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(t);
          if (!m) return false;
          const op = m[1] || '=';
          const vstr = t.replace(/^[<>]=?|^=/, '').replace(/^v/, '');
          const c = cmpVer(version, vstr);
          if (op === '>=') ok = ok && c >= 0; else if (op === '<=') ok = ok && c <= 0;
          else if (op === '>') ok = ok && c > 0; else if (op === '<') ok = ok && c < 0;
          else ok = ok && c === 0;
        }
        if (!ok) break;
      }
    }
    if (ok) return true;
  }
  return false;
}

export function satisfies(version, range, semver) {
  const s = semver || null;
  if (s && typeof s.satisfies === 'function') {
    try { return s.satisfies(version, range, { includePrerelease: true }); } catch { return false; }
  }
  return simpleSatisfies(version, range);
}

export function evaluateCompatibility(manifest, options = {}) {
  const runtime = options.runtimeVersion || (options.runtime && options.runtime.version) || '';
  if (!runtime) return null;
  const m = manifest && typeof manifest === 'object' ? manifest : {};
  const semver = options.semver || null;
  const reqs = {};
  const engines = m.engines && typeof m.engines === 'object' && !Array.isArray(m.engines) ? m.engines : {};
  if (Object.prototype.hasOwnProperty.call(engines, 'dsh')) {
    const range = engines.dsh;
    if (typeof range !== 'string') throw new Error('Plugin manifest engines.dsh must be a string');
    if (!range.trim() || !satisfies(runtime, range, semver)) reqs['engines.dsh'] = range;
  } else if (m.peerDependencies && typeof m.peerDependencies === 'object' && !Array.isArray(m.peerDependencies)) {
    for (const [name, range] of Object.entries(m.peerDependencies)) {
      if (name !== '@deepseek-ai/dsh' && !name.startsWith('@deepseek-ai/dsh-')) continue;
      if (typeof range !== 'string') throw new Error('Plugin manifest peerDependencies[' + JSON.stringify(name) + '] must be a string');
      const eff = ['workspace:^', 'workspace:~', 'workspace:*'].includes(range) ? runtime : range;
      if (!eff.trim() || !satisfies(runtime, eff, semver)) reqs[name] = range;
    }
  }
  if (!Object.keys(reqs).length) return null;
  const exemptions = options.exemptions && typeof options.exemptions === 'object' ? options.exemptions : {};
  const name = typeof m.name === 'string' && m.name.trim() ? m.name : '(unnamed)';
  const version = typeof m.version === 'string' && m.version.trim() ? m.version : '0.0.0';
  const key = name + '@' + version;
  const allowed = Array.isArray(exemptions[key]) ? exemptions[key] : [];
  return { name, version, runtimeVersion: runtime, requirements: reqs, exempted: allowed.includes(runtime), source: 'compat-eval' };
}

export function hasDshRequirements(manifest) {
  const m = manifest && typeof manifest === 'object' ? manifest : {};
  if (m.engines && typeof m.engines === 'object' && Object.prototype.hasOwnProperty.call(m.engines, 'dsh')) return true;
  if (m.peerDependencies && typeof m.peerDependencies === 'object') {
    return Object.keys(m.peerDependencies).some((n) => n === '@deepseek-ai/dsh' || n.startsWith('@deepseek-ai/dsh-'));
  }
  return false;
}

export function requirementsSummary(manifest) {
  const m = manifest && typeof manifest === 'object' ? manifest : {};
  if (m.engines && typeof m.engines === 'object' && Object.prototype.hasOwnProperty.call(m.engines, 'dsh')) return 'engines.dsh=' + String(m.engines.dsh);
  if (m.peerDependencies && typeof m.peerDependencies === 'object') {
    const p = Object.entries(m.peerDependencies).filter(([n]) => n === '@deepseek-ai/dsh' || n.startsWith('@deepseek-ai/dsh-'));
    if (p.length) return p.map(([n, r]) => n + '@' + r).join('; ');
  }
  return '';
}

export function readExemptions(profileDir) {
  if (!profileDir) return {};
  const f = join(profileDir, 'compatibility.json');
  const v = readJson(f);
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  if (v.exemptions && typeof v.exemptions === 'object' && !Array.isArray(v.exemptions)) return v.exemptions;
  return v;
}

function resolveBundleDir(packageName, runtimeDir, profileDir) {
  const tries = [];
  if (runtimeDir) tries.push(join(runtimeDir, 'node_modules', packageName));
  tries.push(join(profileDir, 'node_modules', packageName));
  for (const d of tries) if (existsSync(join(d, 'package.json'))) return d;
  return '';
}

export function scanBundles(profileDir, options = {}) {
  const env = options.env || process.env;
  const runtimeInfo = options.runtime && typeof options.runtime === 'object'
    ? options.runtime : discoverRuntime({ root: options.root, env, hostBases: options.hostBases, dshBin: options.dshBin, runtimeDir: options.runtimeDir });
  const runtimeVersion = options.runtimeVersion || runtimeInfo.version || '';
  const semver = options.semver || runtimeInfo.semver || null;
  const exemptions = options.exemptions || readExemptions(profileDir);
  const pj = readJson(join(profileDir, 'package.json')) || {};
  const declared = Array.isArray(pj.dsh?.profile?.bundles) ? pj.dsh.profile.bundles.slice() : [];
  const rows = [];
  for (const packageName of declared) {
    const dir = resolveBundleDir(packageName, runtimeInfo.runtimeDir, profileDir);
    const base = { name: packageName, version: '', dir, engine: '', verdict: '', basis: '', engineSkipped: false, skippedBundle: false, skipReason: '', exempted: false, requirements: null };
    if (!dir) {
      rows.push(Object.assign(base, { verdict: 'NOT INSTALLED', missing: true, skippedBundle: true, skipReason: 'bundle package not found in runtime or profile node_modules' }));
      continue;
    }
    const manifest = readJson(join(dir, 'package.json'));
    if (!manifest) {
      rows.push(Object.assign(base, { verdict: 'SKIPPED', basis: 'unreadable-manifest', skippedBundle: true, skipReason: 'package.json unreadable' }));
      continue;
    }
    base.version = String(manifest.version || '');
    base.manifest = manifest;
    const bundleDecl = manifest.dsh && manifest.dsh.bundle;
    if (!bundleDecl || typeof bundleDecl !== 'object') {
      rows.push(Object.assign(base, { verdict: 'SKIPPED', basis: 'no-bundle-declaration', skippedBundle: true, skipReason: 'manifest declares no dsh.bundle' }));
      continue;
    }
    const platforms = Array.isArray(bundleDecl.platforms) ? bundleDecl.platforms.map(String) : [];
    if (platforms.length && !platforms.includes(process.platform)) {
      rows.push(Object.assign(base, { verdict: 'SKIPPED', basis: 'platform', skippedBundle: true, skipReason: 'bundle platforms [' + platforms.join(',') + '] exclude ' + process.platform }));
      continue;
    }
    base.engine = requirementsSummary(manifest);
    let issue = null;
    try { issue = evaluateCompatibility(manifest, { runtimeVersion, exemptions, semver }); }
    catch (e) {
      rows.push(Object.assign(base, { verdict: 'SKIPPED', basis: 'malformed-requirements', skippedBundle: true, skipReason: 'its declared dsh requirements cannot be validated: ' + (e && e.message || e) }));
      continue;
    }
    if (issue && !issue.exempted) {
      rows.push(Object.assign(base, { verdict: 'SKIPPED', basis: 'declared-incompatible', engineSkipped: true, skippedBundle: true, requirements: issue.requirements, skipReason: 'incompatible with dsh ' + (runtimeVersion || '?') + ': ' + JSON.stringify(issue.requirements) }));
      continue;
    }
    if (issue && issue.exempted) {
      rows.push(Object.assign(base, { verdict: 'loads (exempted)', basis: 'exempted', exempted: true, requirements: issue.requirements }));
      continue;
    }
    const declaredReq = hasDshRequirements(manifest);
    rows.push(Object.assign(base, declaredReq
      ? { verdict: 'loads', basis: 'declared-compatible' }
      : { verdict: 'loads (no engines.dsh)', basis: 'undeclared' }));
  }
  const engineSkipped = rows.filter((r) => r.engineSkipped);
  const skippedBundles = rows.filter((r) => r.skippedBundle);
  const missing = rows.filter((r) => r.missing);
  return {
    profileDir, runtime: runtimeVersion, runtimeSource: runtimeInfo.source || '',
    runtimeInfo: { version: runtimeVersion, source: runtimeInfo.source || '', runtimeDir: runtimeInfo.runtimeDir || '' },
    declared: declared.length, rows, skipped: engineSkipped.map((r) => r.name),
    engineSkipped, skippedBundles, missing, exemptions,
    skippedCount: engineSkipped.length, skippedBundleCount: skippedBundles.length,
    evaluated: rows.filter((r) => !r.missing).length,
  };
}

export function describeSkip(row) {
  if (!row) return '';
  const req = row.requirements ? Object.entries(row.requirements).map(([k, v]) => k + '=' + v).join(', ') : (row.engine || row.skipReason || '');
  return row.name + (req ? ' (' + req + ')' : '');
}
