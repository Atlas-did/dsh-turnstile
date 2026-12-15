// One place for version compatibility, so the gate never invents its own semver rules.
// Runtime discovery and evaluation live in the plugin-lib compat module (shared with health):
// engines.dsh decides alone, else @deepseek-ai/dsh* peers (includePrerelease); exemptions from
// the profile's compatibility.json are honoured. Supports isolated runtime-dsh03 / dsh-bundle.
import { ROOT, DSH_BIN } from './config.mjs';
import { discoverRuntime, evaluateCompatibility, readExemptions, scanBundles, describeSkip } from '../plugins/turnstile-popup/lib/compat.js';

export const runtimeInfo = discoverRuntime({ root: ROOT, dshBin: DSH_BIN });
export const runtimeVersion = runtimeInfo.version || '';

export function checkCompatibility(manifest, options = {}) {
  if (!options.runtimeVersion && !runtimeVersion) {
    if (!globalThis.__turnstileVerWarned) {
      globalThis.__turnstileVerWarned = true;
      console.error('WARNING: runtime version unknown (set DSH_VERSION / DSH_RUNTIME_DIR or provide runtime-dsh03); version checks report nothing.');
    }
    return null;
  }
  const exemptions = options.exemptions || (options.profileDir ? readExemptions(options.profileDir) : {});
  return evaluateCompatibility(manifest, {
    runtimeVersion: options.runtimeVersion || runtimeVersion,
    exemptions,
    semver: runtimeInfo.semver,
  });
}

export const usingHostEvaluator = Boolean(runtimeInfo.hostModule);
export { scanBundles, describeSkip, readExemptions, evaluateCompatibility };
