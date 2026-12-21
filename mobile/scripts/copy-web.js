#!/usr/bin/env node
// Copy the repo-root web files into mobile/www/ with the BLE adapter shim
// injected so hr_monitor.html's existing navigator.bluetooth code runs
// unmodified against the Capacitor BLE plugin.
//
// Run manually: `npm run copy-web`
// Or watch mode: `npm run dev` (re-runs on any web-file change)

const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..', '..');
const mobileRoot = path.resolve(__dirname, '..');
const wwwDir = path.join(mobileRoot, 'www');

// Files copied as-is.
const PASSTHROUGH = ['local-clock.js', 'overlay.html', 'tokens.css', 'widget.css', 'ui.css', 'ui.js', 'widget.js', 'diagnostics.js', 'settings.js', 'auth.js', 'lifecycle-state.js', 'marks-store.js', 'relay-link.js', 'recorder.js', 'marks-drive.js', 'viewer-parse.js', 'hr-math.js', 'report.css', 'range-report.js',
  'assets/fonts/WorkSans-latin.woff2', 'assets/fonts/WorkSans-latin-ext.woff2', 'assets/fonts/OFL.txt'];
// The Capacitor WebView loads index.html by default; we want it to show the
// dedicated mobile-first landing (app-home.html), not the scrolling public
// landing. Public https://aorti.ca/ keeps the scroll-heavy page because
// Vercel serves the repo-root index.html. See also mobile/README.md.
const INDEX_OVERRIDE = { from: 'app-home.html', to: 'index.html' };
// hr_monitor.html gets the ble-adapter + capacitor-core shims injected just
// before the closing </head> so navigator.bluetooth is patched before any
// page script touches it.
const INJECT_TARGET = 'hr_monitor.html';
// Viewer needs the Drive auth shim (and bootstrap) so it can refresh an
// expired access token via NativeHrSession instead of throwing
// `native_refresh_unavailable` and forcing the user to re-sign-in.
// Doesn't need BLE / FGS / relay — those are session-control concerns.
// Gets native-hr-session.js with data-mode="reader" for local segment reads.
const VIEWER_INJECT_TARGET = 'hrv_viewer.html';

const SHIM_TAGS = `
  <!-- Capacitor-only shims loaded before page scripts so they can patch
       navigator.bluetooth, register the native Drive sign-in override,
       monkey-patch WebSocket for the relay (so ws.send doesn't buffer
       when the Activity is paused), and attach the foreground-service
       wrapper before hr_monitor.html's main code runs. Files served
       from the WebView bundle. -->
  <script src="./capacitor-bootstrap.js"></script>
  <script src="./ble-adapter.js"></script>
  <script src="./native-relay-socket.js"></script>
  <script src="./native-hr-session.js"></script>
  <script src="./drive-auth-native.js"></script>
  <script src="./foreground-service.js"></script>
  <script src="./battery-opt.js"></script>
  <script src="./wake-lock.js"></script>
  <script src="./oem-background.js"></script>
  <script src="./restore-overlay.js"></script>
  <script src="./health-connect.js"></script>
`;

const VIEWER_SHIM_TAGS = `
  <!-- Auth-only shim subset for the viewer. Without drive-auth-native.js,
       window.__hrMonitorNativeDriveRefresh is undefined and auth.js
       throws native_refresh_unavailable on token expiry, breaking sign-in.
       restore-overlay so the viewer can also dismiss the native splash if
       a user lands here directly. native-hr-session in reader mode reads
       the phone's local segments; it starts no session code. native-pdf
       turns the Day report's pages into a shared PDF (S44). -->
  <script src="./capacitor-bootstrap.js"></script>
  <script src="./drive-auth-native.js"></script>
  <script src="./restore-overlay.js"></script>
  <script src="./native-hr-session.js" data-mode="reader"></script>
  <script src="./native-pdf.js"></script>
  <script src="./health-connect.js"></script>
`;

// Every shim under mobile/src copied next to the web files. One source of
// truth for both the copy step and the watch list so a new shim can't be
// copied but not watched (or vice versa).
const MOBILE_ASSETS = [
  'ble-adapter.js', 'capacitor-bootstrap.js', 'native-relay-socket.js',
  'native-hr-session.js', 'drive-auth-native.js', 'foreground-service.js',
  'battery-opt.js', 'wake-lock.js', 'oem-background.js', 'restore-overlay.js',
  'native-pdf.js', 'health-connect.js',
];

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

// Lines matching this regex are stripped from every HTML copied into the
// mobile bundle. Currently: Vercel Web Analytics (loaded from an external
// CDN — doesn't reach cleanly from Capacitor's https://localhost scheme,
// and we don't want native app installs firing web analytics anyway).
// If the vendor-injected markup changes, add another pattern here.
const STRIP_PATTERNS = [
  /^\s*<!--\s*Vercel Web Analytics[\s\S]*?-->\s*\n?/mg,
  /^\s*<script\s+defer\s+src="https:\/\/cdn\.vercel-insights\.com[^>]*><\/script>\s*\n?/mg,
  // The app signs in natively; a remote script here would run with every plugin.
  /^\s*<script\s+src="https:\/\/accounts\.google\.com\/gsi\/client"[^>]*><\/script>\s*\n?/mg,
];

function stripForMobile(html) {
  let out = html;
  for (const re of STRIP_PATTERNS) out = out.replace(re, '');
  // Before every page script, so nothing reads local time ahead of it.
  return out.replace(/<head[^>]*>/i, (tag) => tag + '<script src="./local-clock.js"></script>');
}

function copyFile(relative) {
  const from = path.join(repoRoot, relative);
  const to = path.join(wwwDir, relative);
  ensureDir(path.dirname(to));
  if (!fs.existsSync(from)) {
    console.warn(`[copy-web] skipping ${relative} (not found at repo root)`);
    return;
  }
  // Strip analytics from any HTML we copy. Passthrough for non-HTML.
  if (relative.endsWith('.html')) {
    const src = fs.readFileSync(from, 'utf8');
    fs.writeFileSync(to, stripForMobile(src));
    console.log(`[copy-web] ${relative} → www/${relative} (analytics stripped)`);
  } else {
    fs.copyFileSync(from, to);
    console.log(`[copy-web] ${relative} → www/${relative}`);
  }
}

function copyWithInject(relative) {
  const from = path.join(repoRoot, relative);
  const to = path.join(wwwDir, relative);
  ensureDir(path.dirname(to));
  if (!fs.existsSync(from)) {
    console.warn(`[copy-web] skipping ${relative} (not found at repo root)`);
    return;
  }
  let html = fs.readFileSync(from, 'utf8');
  html = stripForMobile(html);
  if (!/ble-adapter\.js/.test(html)) {
    html = html.replace(/<\/head>/i, `${SHIM_TAGS}</head>`);
  }
  fs.writeFileSync(to, html);
  console.log(`[copy-web] ${relative} → www/${relative} (shim injected, analytics stripped)`);
}

function copyViewerWithInject(relative) {
  const from = path.join(repoRoot, relative);
  const to = path.join(wwwDir, relative);
  ensureDir(path.dirname(to));
  if (!fs.existsSync(from)) {
    console.warn(`[copy-web] skipping ${relative} (not found at repo root)`);
    return;
  }
  let html = fs.readFileSync(from, 'utf8');
  html = stripForMobile(html);
  if (!/drive-auth-native\.js/.test(html)) {
    html = html.replace(/<\/head>/i, `${VIEWER_SHIM_TAGS}</head>`);
  }
  fs.writeFileSync(to, html);
  console.log(`[copy-web] ${relative} → www/${relative} (auth shim injected, analytics stripped)`);
}

// copy-web also drops the mobile-only bootstrap + adapter files next to the
// web files so relative paths just work.
function copyMobileAssets() {
  for (const name of MOBILE_ASSETS) {
    const from = path.join(mobileRoot, 'src', name);
    const to = path.join(wwwDir, name);
    if (!fs.existsSync(from)) {
      console.warn(`[copy-web] WARN: mobile/src/${name} missing — stage 2 hasn't landed yet`);
      continue;
    }
    fs.copyFileSync(from, to);
    console.log(`[copy-web] mobile/src/${name} → www/${name}`);
  }
}

function copyIndexOverride() {
  const from = path.join(repoRoot, INDEX_OVERRIDE.from);
  const to = path.join(wwwDir, INDEX_OVERRIDE.to);
  if (!fs.existsSync(from)) {
    console.warn(`[copy-web] skipping ${INDEX_OVERRIDE.from} -> ${INDEX_OVERRIDE.to} (source missing)`);
    return;
  }
  let html = fs.readFileSync(from, 'utf8');
  html = stripForMobile(html);
  // Inject the same shim block used for hr_monitor.html so the native
  // SocialLogin + NativeHrSession plugins are reachable from app-home's
  // Start Session button on Capacitor. (The web copy at aorti.ca does
  // not need these — auth.js + GSI already cover the web sign-in path.)
  if (!/drive-auth-native\.js/.test(html)) {
    html = html.replace(/<\/head>/i, `${SHIM_TAGS}</head>`);
  }
  fs.writeFileSync(to, html);
  console.log(`[copy-web] ${INDEX_OVERRIDE.from} → www/${INDEX_OVERRIDE.to} (app home, shim injected, analytics stripped)`);
}

function buildOnce() {
  ensureDir(wwwDir);
  for (const f of PASSTHROUGH) copyFile(f);
  copyWithInject(INJECT_TARGET);
  copyViewerWithInject(VIEWER_INJECT_TARGET);
  copyIndexOverride();
  copyMobileAssets();
  console.log('[copy-web] done');
}

function watch() {
  buildOnce();
  const files = [...PASSTHROUGH, INJECT_TARGET, VIEWER_INJECT_TARGET, INDEX_OVERRIDE.from].map(f => path.join(repoRoot, f));
  const mobileAssets = MOBILE_ASSETS.map(f => path.join(mobileRoot, 'src', f));
  const watched = [...files, ...mobileAssets].filter(f => fs.existsSync(f));
  console.log(`[copy-web] watching ${watched.length} files…`);
  let pending = null;
  for (const f of watched) {
    fs.watch(f, () => {
      clearTimeout(pending);
      pending = setTimeout(buildOnce, 120);
    });
  }
}

if (process.argv.includes('--watch')) watch();
else buildOnce();
