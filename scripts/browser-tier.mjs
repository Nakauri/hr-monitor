#!/usr/bin/env node
// The browser tier: the headless Playwright checks, run by the files they guard. ./check calls it, so the
// pre-push hook runs every check whose guarded file (or whose own script) changed since origin/main.
// Guards: these checks were run by hand only (report card 2026-10-24, Verification held at B+), and checks
// run by hand drift red unnoticed (day-boundary and marks-store were failing on main the same day).
// Needs Playwright (the gitignored ux-audit kit, or --ux) and, for monitor checks, mobile/www from copy-web, which
// this runner refreshes. CI runs the monitor checks with --ux (synthetic data only); the viewer checks read real
// device recordings and run only on the pushing machine.
// Left out on purpose: pdf-proof (needs a phone session), shot-diff (a picture tool, not a check),
// viewer-perf (headless timings swing 15% run to run, so a budget there fails without a bug).
// Runtime: 0 s with nothing changed; about 10 to 15 min when hrv_viewer.html changes; about 35 to 37 min for --all
// (2063 s and 2204 s, 2026-10-25). Run it from a worktree of HEAD so edits elsewhere cannot change a run.
// Usage: node scripts/browser-tier.mjs [--all | --base <ref>] [--list] [--only a,b] [--ux <kit dir>] [--force] [--stamp-from <commit>]
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { uxDir } from './ux-dir.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const val = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };

const VIEWER = /^(hrv_viewer\.html|ui\.(css|js)|tokens\.css|report\.css|marks-(store|drive)\.js|relay-link\.js|settings\.js|auth\.js|diagnostics\.js|viewer-parse\.js|range-report\.js)$/;
const MONITOR = /^(hr_monitor\.html|ui\.(css|js)|tokens\.css|widget\.(css|js)|marks-(store|drive)\.js|relay-link\.js|recorder\.js|settings\.js|diagnostics\.js|auth\.js|lifecycle-state\.js|hr-math\.js)$/;
const NATIVE = /^mobile\/(src|android-overlay|scripts)\//;
// name: [guarded paths, args, needs mobile/www]
const TIER = {
  'date-nav': [VIEWER, [], false],
  'day-moments': [VIEWER, [], false],
  'day-explorer': [VIEWER, [], false],
  'day-panels': [VIEWER, [], false],
  'day-report': [VIEWER, [], false],
  'parse-worker': [VIEWER, [], false],
  'open-cache': [VIEWER, [], false],
  'first-sync': [VIEWER, [], false],
  'export-view': [VIEWER, [], false],
  'range-report': [VIEWER, [], false],
  'session-time': [/^(hrv_viewer|hr_monitor)\.html$/, [], false],
  'sleep-split': [VIEWER, [], false],
  'health-connect': [new RegExp(VIEWER.source + '|^mobile/src/health-connect\\.js$'), ['--part', 'golden'], false],
  'v2-series': [VIEWER, [], false],
  'viewer-nav': [VIEWER, [], false],
  'trends-widgets': [VIEWER, [], false],
  'touch-zoom': [VIEWER, [], false],
  'symptom-marks': [VIEWER, [], false],
  'marks-pages': [new RegExp(VIEWER.source + '|' + MONITOR.source), ['--checks'], false],
  'kpi-tiles': [new RegExp(VIEWER.source + '|' + MONITOR.source), [], false],
  'monitor-log': [MONITOR, [], true],
  'monitor-controls': [MONITOR, [], true],
  'monitor-consistency': [MONITOR, [], true],
  'monitor-sync': [new RegExp(MONITOR.source + '|^app-home\\.html$'), [], true],
  'monitor-status': [MONITOR, [], true],
  'recorder-page': [MONITOR, [], true],
  'native-rmssd': [new RegExp(MONITOR.source + '|' + NATIVE.source), [], true],
  'strap-switch': [new RegExp(MONITOR.source + '|' + NATIVE.source), [], true],
  'strap-picker': [new RegExp(MONITOR.source + '|' + NATIVE.source), [], true],
  'signal-chip': [MONITOR, [], true],
  'ui-dialogs': [/\.html$|^ui\.(css|js)$/, [], true],
  'zone-preview': [/^(hr_monitor|overlay)\.html$|^widget\.(css|js)$/, [], false],
  'widget-parity': [/^(hr_monitor|overlay)\.html$|^widget\.(css|js)$/, [], false],
  'overlay-behaviour': [/^overlay\.html$|^widget\.(css|js)$|^relay-link\.js$/, [], false],
  'landing': [/^(index|new-look|legal|changelog)\.html$|^assets\/landing\/|^ui\.css$|^tokens\.css$/, [], false],
  'no-widows': [/\.html$|\.css$/, [], false],
  'csp': [/^vercel\.json$|^scripts\/csp(-hashes)?\.mjs$|\.html$|^(ui|widget|auth|diagnostics|settings|marks-store|marks-drive|relay-link|recorder|lifecycle-state|hr-math|viewer-parse|range-report)\.js$|^(ui|tokens|widget|report)\.css$|^assets\/landing\/site\.(js|css)$/, [], false],
};

const only = (val('--only') || '').split(',').filter(Boolean);
let names = Object.keys(TIER);
if (only.length) names = names.filter((n) => only.includes(n));
else if (!args.includes('--all')) {
  const base = val('--base') || 'origin/main';
  let changed;
  try {
    changed = execFileSync('git', ['-C', ROOT, 'diff', '--name-only', base + '...HEAD'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  } catch (e) {
    console.log(`browser-tier: cannot diff against ${base}; running every check`);
    changed = null;
  }
  if (changed) names = names.filter((n) => changed.includes(`scripts/${n}.mjs`) || changed.includes('scripts/browser-tier.mjs') || changed.some((f) => TIER[n][0].test(f)));
}
if (args.includes('--list')) { console.log(names.join('\n') || '(none)'); process.exit(0); }
if (!names.length) { console.log('browser-tier: no guarded file changed; nothing to run'); process.exit(0); }

// --ux <dir>: a kit somewhere else (CI installs Playwright under $RUNNER_TEMP/ux/kit); passed on to each check.
const UX_ARG = val('--ux');
let kit;
try { kit = path.join(uxDir(ROOT, UX_ARG), 'kit'); } catch (e) { kit = null; }
if (!kit || !fs.existsSync(path.join(kit, 'node_modules', 'playwright'))) {
  // A kit asked for by --ux and not found is a broken setup, in CI too: never a green run of nothing.
  console.log(`browser-tier: SKIPPED ${names.length} check(s): no Playwright kit at ${kit || 'the ux-audit folder'}` + (UX_ARG ? ' (FAIL: --ux was given)' : ''));
  process.exit(process.env.CI && !UX_ARG ? 0 : 2);
}

if (names.some((n) => TIER[n][2])) {
  console.log('== npm run copy-web (monitor checks read mobile/www)');
  const r = spawnSync('npm', ['run', 'copy-web'], { cwd: path.join(ROOT, 'mobile'), encoding: 'utf8', shell: process.platform === 'win32' });
  if (r.status !== 0) { console.log('browser-tier: copy-web failed\n' + (r.stderr || r.stdout)); process.exit(1); }
}

// Guards: every push re-ran 38 minutes of checks on code that had just passed (2026-11-01). A check that passed on
// these exact inputs is skipped. Local only: a dirty tree or CI runs everything. Usage: --force runs everything,
// --stamp-from <commit> records --only checks as passed at that commit.
const STAMP = path.join(path.resolve(ROOT, execFileSync('git', ['-C', ROOT, 'rev-parse', '--git-common-dir'], { encoding: 'utf8' }).trim()), 'browser-tier-pass.json');
const treeAt = (rev) => execFileSync('git', ['-C', ROOT, 'ls-tree', '-r', rev], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n').filter(Boolean);
const SHARED = /^(demo\/|scripts\/fixtures\/|scripts\/vendor\/|mobile\/(src|scripts)\/|scripts\/(fake-bridge|ux-dir)\.mjs$|local-clock\.js$|app-home\.html$)/;
const inputKey = (n, tree) => crypto.createHash('sha256').update(JSON.stringify(TIER[n][1]) + tree.filter((l) => {
  const f = l.split('\t')[1];
  return TIER[n][0].test(f) || f === `scripts/${n}.mjs` || SHARED.test(f);
}).join('\n')).digest('hex');
const stampFrom = val('--stamp-from');
if (stampFrom) {
  const stamps = fs.existsSync(STAMP) ? JSON.parse(fs.readFileSync(STAMP, 'utf8')) : {};
  const tree = treeAt(stampFrom);
  for (const n of names) stamps[n] = inputKey(n, tree);
  fs.writeFileSync(STAMP, JSON.stringify(stamps));
  console.log(`browser-tier: stamped ${names.length} check(s) at ${stampFrom}`);
  process.exit(0);
}
const dirty = execFileSync('git', ['-C', ROOT, 'status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8' }).trim() !== '';
const useStamps = !process.env.CI && !dirty;
const force = args.includes('--force');
const stamps = useStamps && fs.existsSync(STAMP) ? JSON.parse(fs.readFileSync(STAMP, 'utf8')) : {};
const tree = useStamps ? treeAt('HEAD') : [];

const results = [];
for (const n of names) {
  const key = useStamps ? inputKey(n, tree) : null;
  if (key && !force && stamps[n] === key) { console.log(`skip ${n.padEnd(20)} passed on these inputs`); continue; }
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', n + '.mjs'), ...TIER[n][1], ...(UX_ARG ? ['--ux', UX_ARG] : [])], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const secs = Math.round((Date.now() - t0) / 1000);
  const ok = r.status === 0;
  const lines = ((r.stdout || '') + (r.stderr || '')).trim().split('\n');
  const tail = lines.slice(-3).join(' | ').slice(0, 220);
  results.push([n, ok, secs, tail]);
  if (key) { if (ok) stamps[n] = key; else delete stamps[n]; fs.writeFileSync(STAMP, JSON.stringify(stamps)); }
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${n.padEnd(20)} ${String(secs).padStart(4)} s  ${ok ? '' : tail}`);
  // The tail alone hid which assertion failed (landing, 2026-10-25, failed once under load and passed 4 times alone).
  if (!ok) for (const l of lines.filter((x) => /^\s*FAIL\b/.test(x)).slice(0, 10)) console.log('     ' + l.trim().slice(0, 300));
  // A crash shows only Node's last line in the tail (monitor-status and native-rmssd, 2026-10-25), so keep it all.
  if (!ok) {
    const dir = path.join(ROOT, '_scratch', 'browser-tier');
    fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, n + '.log');
    fs.writeFileSync(f, `exit ${r.status} signal ${r.signal || '-'} after ${secs} s\n--- stdout\n${r.stdout || ''}\n--- stderr\n${r.stderr || ''}`);
    console.log('     full output: ' + path.relative(ROOT, f));
  }
}
const failed = results.filter((r) => !r[1]);
console.log(`\nbrowser-tier: ${results.length - failed.length} of ${results.length} passed in ${results.reduce((s, r) => s + r[2], 0)} s`);
process.exit(failed.length ? 1 : 0);
