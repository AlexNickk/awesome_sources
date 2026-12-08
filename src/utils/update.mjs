/**
 * Keeping Awesome Sources up to date by itself.
 *
 *  - Started with npx (`npx -y github:AlexNickk/awesome_sources`): npx fetches
 *    the newest commit on every start; nothing to do here.
 *  - Started from a git clone (`npm start`): before the server loads, a clean
 *    checkout fast-forwards to the latest commit (`git pull --ff-only`) and
 *    reinstalls dependencies when they changed. Local edits are never touched:
 *    a checkout with changes is only checked, not pulled.
 *    Turn it off with AWESOME_SOURCES_AUTO_UPDATE=0.
 *  - While running, it checks every 6 hours and reports `updateAvailable` in
 *    /health and the manifest, so AnimeSaga can tell the viewer to restart.
 */
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RAW_PACKAGE = 'https://raw.githubusercontent.com/AlexNickk/awesome_sources/HEAD/package.json';
const CHECK_EVERY_MS = 6 * 3600 * 1000;

const state = { version: readVersion(), updateAvailable: false, latestVersion: null, checkedAt: null, updatedOnStart: null };

function readVersion() {
  try { return JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version || '0.0.0'; } catch { return '0.0.0'; }
}

function run(cmd, args, timeout = 60000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { cwd: ROOT, timeout, windowsHide: true }, (error, stdout) => resolve(error ? null : String(stdout).trim()));
  });
}

const isGitCheckout = () => existsSync(path.join(ROOT, '.git'));

function newer(a, b) {
  const pa = String(a || '0').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}

/** Fast-forwards a clean git checkout before the server starts. */
export async function updateOnStart() {
  if (process.env.AWESOME_SOURCES_AUTO_UPDATE === '0' || !isGitCheckout()) return null;
  const dirty = await run('git', ['status', '--porcelain', '--untracked-files=no'], 10000);
  if (dirty === null || dirty) return null; // not a usable checkout, or local changes: leave it alone
  const before = await run('git', ['rev-parse', 'HEAD'], 10000);
  const lockBefore = await run('git', ['rev-parse', 'HEAD:package-lock.json'], 10000);
  if ((await run('git', ['pull', '--ff-only', '--quiet'], 60000)) === null) return null;
  const after = await run('git', ['rev-parse', 'HEAD'], 10000);
  if (!after || after === before) return null;
  const lockAfter = await run('git', ['rev-parse', 'HEAD:package-lock.json'], 10000);
  if (lockAfter !== lockBefore) await run(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '--omit=dev', '--no-audit', '--no-fund'], 180000);
  state.version = readVersion();
  state.updatedOnStart = { from: before.slice(0, 7), to: after.slice(0, 7) };
  return state.updatedOnStart;
}

/** Is there a newer version than the one running? */
export async function checkForUpdate() {
  state.checkedAt = new Date().toISOString();
  try {
    if (isGitCheckout()) {
      const head = await run('git', ['rev-parse', 'HEAD'], 10000);
      const remote = await run('git', ['ls-remote', 'origin', 'HEAD'], 15000);
      const remoteHead = remote ? remote.split(/\s+/)[0] : null;
      if (head && remoteHead) {
        const known = await run('git', ['merge-base', '--is-ancestor', remoteHead, 'HEAD'], 10000);
        state.updateAvailable = remoteHead !== head && known === null;
      }
      return state;
    }
    const res = await fetch(RAW_PACKAGE, { signal: AbortSignal.timeout(10000) });
    if (res.ok) {
      const latest = (await res.json()).version;
      state.latestVersion = latest || null;
      state.updateAvailable = !!latest && newer(latest, state.version);
    }
  } catch { /* offline: try again later */ }
  return state;
}

export function startUpdateChecks() {
  checkForUpdate();
  setInterval(checkForUpdate, CHECK_EVERY_MS).unref?.();
}

export function updateState() {
  return { ...state };
}
