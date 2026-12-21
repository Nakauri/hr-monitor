// Guards: a saved CSV that is not what was picked: rows outside the days and hours, rows written twice, a day still on
// Drive left out without a word, a cancelled save that leaves a file, a page frozen by a month of readings, and an app
// save over the size Android accepts (2026-12-20, the viewer's Custom CSV export).
// Files: hrv_viewer.html (Share menu, Custom CSV export), viewer-parse.js (CSV export helpers). Synthetic rows only.
//   pc    1440: menu, all time, a month, a year, two days, one taken out, hours past midnight, minute rows, drag, cancel, back.
//   drive a month held on a fake Drive: shown before it downloads, progress, cancel, then the full file; a file that
//         never loads is named; no pause over 250 ms while a full day is read.
//   fault what the 2026-12-20 review broke: the Share menu again, a sign-out, a sync or a refused list during a save.
//   phone 430: the sheet's item, the bar at the bottom, a save; then the app: the native save, and its size limit.
// --mutant <name> serves one mutant (its part must FAIL); --list names them. --shots <dir> keeps pictures.
// Runtime: about 40 s for all parts. Usage: node scripts/export-view.mjs [--part pc|drive|fault|phone] [--mutant <name>] [--ux <dir>]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { uxDir } from './ux-dir.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const argVal = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const ROOT = path.resolve(here, '..');
const CHART = path.join(here, 'vendor', 'chart.umd.min.js');
const { chromium } = createRequire(path.join(uxDir(here, argVal('--ux')), 'kit', 'package.json'))('playwright');
const { FakeDrive } = createRequire(import.meta.url)('./marks-store.test.cjs');
const { fakeBridge } = await import(new URL('./fake-bridge.mjs', import.meta.url).href);
process.env.TZ = 'America/Regina'; // set after the imports: one of them sets its own zone
const SHOTS = argVal('--shots');

// name: [part, file, from, to]
const MUTANTS = {
  'hours stop at midnight': ['pc', 'viewer-parse.js', 'at(isoAddDays(iso, 1), b)', 'at(isoAddDays(iso, 1), 0)'],
  'cancel is ignored': ['pc', 'hrv_viewer.html', '    job.cancelled = true;\n', ''],
  'lost days are not named': ['drive', 'hrv_viewer.html', 'for (const x of open()) if (!got.has(x.name)) xpMarkShort(', 'for (const x of []) if (!got.has(x.name)) xpMarkShort('],
  'Drive days are not fetched': ['drive', 'hrv_viewer.html', 'const unchecked = await xpFetch(job, windows);', 'const unchecked = false;'],
  'a lost sign-in is quiet': ['fault', 'hrv_viewer.html', '!(driveListed && !driveFilesByName.has(x.name))', 'driveFilesByName.has(x.name)'],
  'a sync in progress is ignored': ['fault', 'hrv_viewer.html', 'if (!loaded || hollow.size) {', 'if (!loaded) {'],
  'a refused list counts as whole': ['fault', 'hrv_viewer.html', 'driveListed = whole;', 'driveListed = true;'],
  'later days do not join All time': ['fault', 'hrv_viewer.html', '(xp.since != null && d >= xp.since)', '(false)'],
  'the message covers Save': ['fault', 'hrv_viewer.html', 'body:has(.vbar.exporting) .toast-host {', 'body:has(.nothing) .toast-host {'],
  'the app drops the accent mark': ['fault', 'hrv_viewer.html', "new TextDecoder('utf-8', { ignoreBOM: true })", "new TextDecoder('utf-8')"],
  'no app size limit': ['phone', 'hrv_viewer.html', 'const XP_APP_CHARS = 200000;', 'const XP_APP_CHARS = 2e9;'],
};
if (args.includes('--list')) { for (const [n, [p]] of Object.entries(MUTANTS)) console.log(p.padEnd(6) + ' ' + n); process.exit(0); }
const MUTANT = argVal('--mutant');
const norm = (s) => s.replace(/\r\n/g, '\n');
const served = { 'hrv_viewer.html': norm(fs.readFileSync(path.join(ROOT, 'hrv_viewer.html'), 'utf8')), 'viewer-parse.js': norm(fs.readFileSync(path.join(ROOT, 'viewer-parse.js'), 'utf8')) };
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m || served[m[1]].split(m[2]).length !== 2) { console.log('MUTANT ANCHOR MISSING: ' + MUTANT); process.exit(2); }
  served[m[1]] = served[m[1]].replace(m[2], () => m[3]);
}
const PARTS = argVal('--part') ? [argVal('--part')] : MUTANT ? [MUTANTS[MUTANT][0]] : ['pc', 'drive', 'fault', 'phone'];

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2', '.csv': 'text/csv' };
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).slice(1);
  const file = path.join(ROOT, rel);
  if (!served[rel] && (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory())) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(rel)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  res.end(served[rel] || fs.readFileSync(file));
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;
let fails = 0, passes = 0;
const ok = (cond, msg, detail) => { if (cond) { passes++; console.log('PASS ' + msg); } else { fails++; console.log('FAIL ' + msg + (detail === undefined ? '' : '  ' + detail)); } };

// ---- Synthetic recordings. readings holds every row written, the truth each saved file is compared with. ----
const H = 3600000;
const pad = (n) => String(n).padStart(2, '0');
const iso = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const midnight = (day) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
const back = (n) => { const d = new Date(); return iso(new Date(d.getFullYear(), d.getMonth(), d.getDate() - n, 12).getTime()); };
const TODAY = back(0), YEST = back(1);
const prev = new Date(new Date().getFullYear(), new Date().getMonth() - 2, 1);
const MONTH = `${prev.getFullYear()}-${pad(prev.getMonth() + 1)}`;
const OLD_YEAR = String(new Date().getFullYear() - 2);
const segName = (ms) => { const d = new Date(ms); return `hrm_${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}Z_tst001.csv`; };

function fixture(o = {}) {
  const fake = new FakeDrive();
  fake.folder('HR Monitor Sessions', null, '2020-01-01T00:00:00.000Z', 'root1');
  const readings = [], marks = [], posture = [], files = [], months = new Map();
  const put = (name, parent, content) => {
    const rec = fake.add({ name, mimeType: 'text/csv', parents: [parent], content });
    rec.size = String(Buffer.byteLength(content));
    rec.modifiedTime = new Date(Date.now() - 60000).toISOString();
    files.push(rec);
  };
  // One recording: hours of hourly files from start, a reading every step ms.
  const record = (start, hours, step, o = {}) => {
    for (let h = 0; h < hours; h++) {
      const base = start + h * H, lines = [`#hrm,v=2,base=${base},tz=-360,app=1.0,dev=fake,flavour=personal`];
      if (base > Date.now() - H) break;
      lines.push(h ? `g,0,${start},cont` : `g,0,${start},start`);
      const rows = [];
      for (let off = 500; off < H; off += step) {
        const n = readings.length, hr = 60 + (n * 7) % 80, rm = n % 5 ? Number((18 + (n % 400) / 10).toFixed(2)) : 0, rr = Math.round(60000 / hr) + (n % 2 ? ';' + (700 + n % 90) : '');
        readings.push({ ep: base + off, hr, rm: rm > 0 ? rm : null, rr });
        rows.push([off, `h,${off},${hr},${rm.toFixed(2)},${rr}`]);
      }
      for (const [at, label] of o.marks || []) if (at >= base && at < base + H) { rows.push([at - base, `e,${at - base},${label}`]); marks.push({ ep: at, label }); }
      for (const [at, word] of o.posture || []) if (at >= base && at < base + H) { rows.push([at - base, `p,${at - base},${word},`]); posture.push({ ep: at, word }); }
      rows.sort((a, b) => a[0] - b[0]);
      const ym = new Date(base).toISOString().slice(0, 7);
      if (!months.has(ym)) months.set(ym, fake.folder(ym, 'root1', '2020-01-01T00:00:00.000Z', 'm' + ym).id);
      put(segName(base), months.get(ym), lines.concat(rows.map((r) => r[1])).join('\n') + '\n');
    }
  };
  for (let d = 1; d <= 12; d++) record(midnight(`${MONTH}-${pad(d)}`) + 9 * H, 3, d === 5 ? 1000 : 10000, o.accent && d === 12 ? { marks: [[midnight(`${MONTH}-12`) + 9.5 * H, 'Café']] } : {});
  // A full day at one reading a second that runs two hours past midnight.
  const y0 = midnight(back(3));
  record(y0, 26, 1000, { marks: [[y0 + 22 * H + 1234, '=SUM(A1)'], [y0 + 25 * H + 90500, 'Dizzy "grey"']], posture: [[y0 + 22 * H + 600000, 'standing'], [y0 + 23 * H, 'lying']] });
  record(midnight(YEST) + 13 * H, 4, 5000);
  const L = new Date(+OLD_YEAR, 4, 6, 10).getTime(), lines = ['time_min,epoch_ms,hr_bpm,rmssd_ms,palpitation,event,warning,connection,posture'];
  for (let s = 5; s < 5400; s += 5) {
    const hr = 70 + s % 9, rm = 40 + s % 4;
    readings.push({ ep: L + s * 1000, hr, rm, rr: '' });
    lines.push(`${(s / 60).toFixed(4)},${L + s * 1000},${hr},${rm.toFixed(2)},,,,,`);
  }
  put(`hrv_session_${OLD_YEAR}-05-06T10-00-00.123.csv`, 'root1', lines.join('\n') + '\n');
  return { fake, files, readings: readings.sort((a, b) => a.ep - b.ep), marks, posture };
}
const FULL = back(3), FULL2 = back(2);

function parseCsv(text) {
  const rows = [[]];
  let cell = '', q = false;
  for (let i = text[0] === '\ufeff' ? 1 : 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { rows[rows.length - 1].push(cell); cell = ''; }
    else if (c === '\n') { rows[rows.length - 1].push(cell); cell = ''; rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  rows.pop();
  return rows;
}
const clock = (ep, sec) => { const d = new Date(ep); return pad(d.getHours()) + ':' + pad(d.getMinutes()) + (sec ? ':' + pad(d.getSeconds()) : ''); };
// Every reading cell against the source; want is the list of source readings the pick covers.
function sameRows(text, want) {
  const rows = parseCsv(text).slice(1);
  if (rows.length !== want.length) return rows.length + ' rows, want ' + want.length;
  for (let i = 0; i < want.length; i++) {
    const w = want[i], e = [iso(w.ep), clock(w.ep, true), String(w.hr), w.rm == null ? '' : String(w.rm), w.rr];
    if (e.some((v, k) => rows[i][k] !== v)) return 'row ' + i + ': ' + rows[i].join('|') + ' want ' + e.join('|');
  }
  return '';
}
const within = (f, spans) => f.readings.filter((r) => spans.some(([a, b]) => r.ep >= a && r.ep < b));
const daySpan = (d, a = 0, b = 24) => [midnight(d) + a * H, midnight(d) + b * H];

let browser;
try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
const until = async (fn, ms = 20000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 60)); } };

async function device(o = {}) {
  const f = o.fixture || fixture(o);
  const drive = { hold: null, waiters: [], dead: new Set(), media: [] };
  drive.release = () => { drive.hold = null; const w = drive.waiters; drive.waiters = []; w.forEach((g) => g()); };
  if (o.hold) drive.hold = o.hold;
  const phone = !!o.phone;
  const ctx = await browser.newContext({ viewport: { width: phone ? 430 : 1440, height: 900 }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Regina', acceptDownloads: true });
  await ctx.route('**/*', async (route) => {
    const u = route.request().url();
    if (u.startsWith(ORIGIN) || u.startsWith('data:') || u.startsWith('blob:')) return route.continue();
    if (u.startsWith('https://www.googleapis.com/')) {
      const url = new URL(u), m = /\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
      if (m && url.searchParams.get('alt') === 'media') {
        const rec = f.fake.files.get(decodeURIComponent(m[1]));
        if (rec && drive.hold && drive.hold(rec.name)) await new Promise((r) => drive.waiters.push(r));
        drive.media.push(rec && rec.name);
        const bad = !rec || drive.dead.has(rec.name);
        return route.fulfill({ status: bad ? 404 : 200, contentType: 'text/csv', body: bad ? '{}' : rec.content }).catch(() => {});
      }
      let status = 200, text = '{"files":[]}';
      if (drive.refuse && decodeURIComponent(u).includes(`'m${drive.refuse}' in parents`)) return route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":{}}' }).catch(() => {});
      try { const r = await f.fake.fetch(u, { method: route.request().method(), headers: route.request().headers(), body: route.request().postData() || undefined }); status = r.status; text = await r.text(); } catch (e) {}
      return route.fulfill({ status, contentType: 'application/json', body: text }).catch(() => {});
    }
    if (/chart\.umd(\.min)?\.js/.test(u)) return route.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(CHART) });
    return route.fulfill({ status: 204, body: '' }).catch(() => {});
  });
  await ctx.addInitScript(() => localStorage.setItem('aorti_auth_v2', JSON.stringify({ version: 2, access_token: 'fake', expires_at: Date.now() + 3600000, email: 'a@example.com', scope: 'drive.file', issued_at: Date.now() })));
  if (o.app) {
    await ctx.addInitScript(fakeBridge({ scenario: 'idle' }));
    await ctx.addInitScript(fs.readFileSync(path.join(ROOT, 'mobile', 'src', 'native-pdf.js'), 'utf8'));
    await ctx.addInitScript(() => {
      window.__csv = [];
      const install = () => {
        const p = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.NativeHrSession;
        if (!p) return setTimeout(install, 0);
        p.printPdf = () => Promise.resolve({});
        p.savePdf = () => Promise.resolve({});
        p.exportCsv = (a) => { window.__csv.push(a); return Promise.resolve({ uri: 'content://x' }); };
      };
      install();
    });
  }
  const page = await ctx.newPage(), errors = [], downloads = [], log = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('download', (d) => downloads.push(d));
  page.on('console', (m) => log.push(m.text()));
  return { ctx, page, f, drive, errors, downloads, log };
}
const synced = (dev) => until(() => dev.log.some((l) => /sync done/.test(l)), 40000);
const days = (page) => page.evaluate(() => [...document.querySelectorAll('.xp-day.on')].map((b) => b.dataset.d).sort());
const text = (page, sel) => page.evaluate((s) => document.querySelector(s).textContent.replace(/\u00a0/g, ' '), sel);
const shot = async (dev, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await dev.page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
async function open(dev, day) {
  await dev.page.goto(`${ORIGIN}/hrv_viewer.html#/day/${day}`);
  await synced(dev);
  await until(() => dev.page.evaluate(() => !!document.querySelector('#view-day #session-chart')));
  await dev.page.click('#export-report');
  await dev.page.waitForSelector('#share-menu [data-act="custom"]');
}
async function save(dev) {
  const n = dev.downloads.length;
  await dev.page.click('#xp-save');
  const d = await until(() => dev.downloads[n], 60000);
  return d ? { name: d.suggestedFilename(), text: fs.readFileSync(await d.path(), 'utf8') } : { name: '', text: '' };
}
const tap = (dev, sel) => dev.page.click('#view-export ' + sel);

async function partPc() {
  const dev = await device();
  const { page, f } = dev;
  await open(dev, FULL);
  const items = await page.$$eval('#share-menu > *', (els) => els.map((e) => e.getAttribute('role') === 'separator' ? '|' : e.textContent.trim()));
  ok(items.slice(-3).join() === '|,Week or month report,Custom CSV export', 'menu: the week and month report, then Custom CSV export, after a separator', JSON.stringify(items));
  await shot(dev, 'pc-menu');
  await page.click('#share-menu [data-act="custom"]');
  await page.waitForSelector('#view-export .xp-day.on');
  ok((await days(page)).join() === FULL, 'opens with the day it came from picked', (await days(page)).join());
  ok(await text(page, '#xp-title') === '1 day, all day', 'the title says one day, all day', await text(page, '#xp-title'));
  await shot(dev, 'pc-open');

  let got = await save(dev), diff = sameRows(got.text, within(f, [daySpan(FULL)]));
  ok(!diff && got.name === `aorti-${FULL}.csv`, 'one whole day: every row equals its source', diff || got.name);
  const est = Number((await text(page, '#xp-nums')).replace(/[^0-9]+/, '').replace(/[, ]/g, '').match(/^\d+/));
  ok(est === within(f, [daySpan(FULL)]).length, 'the saved count is shown', String(est));

  await tap(dev, '[data-q="all"]');
  got = await save(dev); diff = sameRows(got.text, f.readings);
  ok(!diff, 'all time: every row equals its source, none twice', diff);
  await shot(dev, 'pc-all');

  await tap(dev, '[data-q="clear"]');
  ok(await page.$eval('#xp-save', (b) => b.disabled) && await text(page, '#xp-title') === 'Pick some days', 'cleared: nothing to save');
  await tap(dev, `[data-k="${MONTH}"]`);
  got = await save(dev); diff = sameRows(got.text, f.readings.filter((r) => iso(r.ep).startsWith(MONTH)));
  ok(!diff, 'a month', diff);
  await tap(dev, '[data-q="clear"]');
  await tap(dev, `[data-k="${OLD_YEAR}"]`);
  got = await save(dev); diff = sameRows(got.text, f.readings.filter((r) => iso(r.ep).startsWith(OLD_YEAR)));
  ok(!diff, 'a year, from an older recording', diff);

  await tap(dev, '[data-q="clear"]');
  for (const d of [FULL, YEST, `${MONTH}-05`]) await tap(dev, `[data-d="${d}"]`);
  ok((await page.$$('#xp-picks .chip-removable')).length === 3, 'three separate days, three names');
  await page.evaluate(() => [...document.querySelectorAll('#xp-picks button')].find((b) => / 5$/.test(b.getAttribute('aria-label'))).click());
  ok((await days(page)).join() === [FULL, YEST].join(), 'one day taken out', (await days(page)).join());
  await tap(dev, '[data-h="some"]');
  await page.fill('[data-w="0"][data-e="0"]', '22:00');
  await page.fill('[data-w="0"][data-e="1"]', '02:00');
  ok(await page.isVisible('#xp-wins .late'), 'hours past midnight say so');
  await tap(dev, '#xp-addwin');
  await page.fill('[data-w="1"][data-e="0"]', '13:30');
  await page.fill('[data-w="1"][data-e="1"]', '23:00');
  await shot(dev, 'pc-mix');
  ok(await page.$$eval('#xp-wins input', (els) => els.every((e) => e.scrollWidth <= e.clientWidth)), 'the hours fit their boxes');
  const spans = [[midnight(FULL) + 13.5 * H, midnight(FULL) + 26 * H], [midnight(YEST) + 13.5 * H, midnight(YEST) + 26 * H]];
  const wantRows = within(f, spans);
  got = await save(dev);
  const rows = parseCsv(got.text).slice(1);
  ok(!sameRows(got.text, wantRows), 'two days with overlapping hours past midnight: right rows, none twice', sameRows(got.text, wantRows));
  ok(rows[rows.length - 1][0] === YEST && rows.some((r) => r[0] === FULL2 && r[1] < '02:00:00') && !rows.some((r) => r[0] === FULL2 && r[1] >= '02:00:00'), 'the night ends at 2 am on the next date');
  const marked = rows.filter((r) => r[5]).map((r) => r[0] + ' ' + r[1] + ' ' + r[5]);
  ok(marked.join() === [`${FULL} 22:00:01 '=SUM(A1)`, `${FULL2} 01:01:30 Dizzy "grey"`].join(), 'marks land on their second, a formula is guarded', marked.join());
  const stood = rows.filter((r) => r[6] === 'standing');
  ok(stood.length === 3000 && stood[0][1] === '22:10:00', 'posture covers its 50 minutes', stood.length + ' ' + (stood[0] || [])[1]);

  await tap(dev, '[data-r="m"]');
  got = await save(dev);
  const mins = parseCsv(got.text), byMin = new Map();
  for (const r of wantRows) { const k = Math.floor(r.ep / 60000); if (!byMin.has(k)) byMin.set(k, []); byMin.get(k).push(r); }
  const bad = [...byMin].findIndex(([k, g], i) => {
    const r = mins[i + 1] || [], hr = g.map((x) => x.hr), rm = g.filter((x) => x.rm != null).map((x) => x.rm), avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    return r[0] !== iso(k * 60000) || r[1] !== clock(k * 60000) || Math.abs(+r[2] - avg(hr)) > 0.051 || +r[3] !== Math.min(...hr) || +r[4] !== Math.max(...hr) || Math.abs(+r[5] - avg(rm)) > 0.0051;
  });
  ok(mins.length === byMin.size + 1 && bad < 0, 'one row a minute: average, lowest, highest and HRV equal the source', mins.length - 1 + ' rows, want ' + byMin.size + ', first wrong ' + bad);

  await tap(dev, '[data-h="all"]');
  await tap(dev, '[data-r="s"]');
  await tap(dev, '[data-q="clear"]');
  const box = async (d) => { const b = await (await page.$(`[data-d="${d}"]`)).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  await (await page.$(`[data-d="${MONTH}-02"]`)).scrollIntoViewIfNeeded();
  await page.mouse.move(...await box(`${MONTH}-02`));
  await page.mouse.down();
  await page.mouse.move(...await box(`${MONTH}-03`), { steps: 4 });
  await page.mouse.up();
  ok((await days(page)).join() === `${MONTH}-02,${MONTH}-03`, 'a drag picks a stretch', (await days(page)).join());
  await page.focus(`[data-d="${MONTH}-03"]`);
  await page.keyboard.press('Space');
  ok((await days(page)).join() === `${MONTH}-02`, 'the keyboard takes a day out', (await days(page)).join());

  await tap(dev, '[data-q="all"]');
  const n = dev.downloads.length;
  await page.evaluate(() => { const b = document.getElementById('xp-save'); b.click(); window.__label = b.textContent; });
  await page.waitForFunction(() => /^Reading/.test(document.getElementById('xp-nums').textContent));
  await page.evaluate(() => document.getElementById('xp-save').click());
  await page.waitForTimeout(2500);
  ok(await page.evaluate(() => window.__label) === 'Cancel' && dev.downloads.length === n && await text(page, '#xp-save') === 'Save CSV' && await page.isHidden('#xp-prog'), 'cancel: no file, and the button is Save again', String(dev.downloads.length - n));

  await page.evaluate(() => document.getElementById('xp-save').click());
  await page.waitForFunction(() => /^Reading/.test(document.getElementById('xp-nums').textContent));
  await page.click('#export-back');
  await until(() => page.evaluate(() => location.hash.startsWith('#/day/')));
  ok(await page.evaluate(() => location.hash) === '#/day/' + FULL && await page.isVisible('.view-tabs'), 'back returns to the day');
  await page.waitForTimeout(1500);
  ok(dev.downloads.length === n && await text(page, '#xp-save') === 'Save CSV', 'leaving during a save stops it, with no file');
  ok(!dev.errors.length, 'no page errors', dev.errors.join(' | '));
  await dev.ctx.close();
}

async function partDrive() {
  const held = new RegExp('^hrm_' + MONTH.replace('-', ''));
  const dev = await device({ hold: (name) => held.test(name) });
  const { page, f, drive } = dev;
  await page.goto(`${ORIGIN}/hrv_viewer.html#/day/${YEST}`);
  await until(() => page.evaluate(() => !!document.querySelector('#view-day #session-chart')));
  await page.evaluate(() => { location.hash = '#/export'; });
  await page.waitForSelector(`#view-export [data-d="${MONTH}-05"]`, { timeout: 20000 });
  const lvl = await page.$eval(`[data-d="${MONTH}-05"]`, (b) => b.style.getPropertyValue('--lvl') + ' ' + b.getAttribute('aria-label'));
  ok(/ 5, \d{4}, 3 hours recorded$/.test(lvl) && !drive.media.some((n) => held.test(n)), 'a month still on Drive shows its days and hours before any of it downloads', lvl);
  await tap(dev, '[data-q="clear"]');
  await tap(dev, `[data-k="${MONTH}"]`);
  await page.click('#xp-save');
  const said = await until(async () => { const t = await text(page, '#xp-nums'); return /^Getting .* from Drive/.test(t) && t; });
  ok(!!said, 'it says what it is getting from Drive', await text(page, '#xp-nums'));
  await shot(dev, 'pc-drive');
  ok(await page.$eval('#xp-save', (b) => b.getBoundingClientRect().bottom <= innerHeight), 'the button stays on screen under the loading strip');
  await page.click('#xp-save');
  await page.waitForTimeout(600);
  ok(!dev.downloads.length && await text(page, '#xp-save') === 'Save CSV', 'cancel while downloading leaves no file');
  const n = dev.downloads.length;
  await page.click('#xp-save');
  await page.waitForTimeout(300);
  const lost = f.files.find((x) => held.test(x.name) && x.name.includes(MONTH.replace('-', '') + '07T')).name;
  drive.dead.add(lost);
  drive.release();
  const d = await until(() => dev.downloads[n], 30000);
  const csv = d ? fs.readFileSync(await d.path(), 'utf8') : '';
  const hour = /T(\d\d)Z/.exec(lost)[1], at = Date.UTC(+MONTH.slice(0, 4), +MONTH.slice(5) - 1, 7, +hour);
  const want = f.readings.filter((r) => iso(r.ep).startsWith(MONTH) && !(r.ep >= at && r.ep < at + H));
  ok(!sameRows(csv, want), 'the rest of the month is in the file', sameRows(csv, want));
  const notice = await until(() => page.evaluate(() => { const e = [...document.querySelectorAll('.notice .msg')].find((x) => /not complete/.test(x.textContent)); return e && e.textContent; }), 5000);
  const name = new Date(at).toLocaleDateString('en-CA', { month: 'short' }).replace('.', '').slice(0, 3) + ' 7';
  ok(!!notice && notice.includes('Days that may be missing readings: ' + name + '.'), 'the day with a lost recording is named', String(notice));
  await shot(dev, 'pc-incomplete');

  drive.dead.clear();
  await synced(dev);
  await page.evaluate(() => document.querySelectorAll('.notice button').forEach((b) => b.click()));
  await tap(dev, '[data-q="clear"]');
  await tap(dev, `[data-d="${FULL}"]`);
  await page.evaluate(() => { const t = window.__gap = { max: 0, last: performance.now() }; (function tick() { const now = performance.now(); t.max = Math.max(t.max, now - t.last); t.last = now; setTimeout(tick, 0); })(); });
  const got = await save(dev), gap = await page.evaluate(() => Math.round(window.__gap.max));
  ok(!sameRows(got.text, within(f, [daySpan(FULL)])) && gap < 250, 'a full day of 86,400 readings never holds the page 250 ms', gap + ' ms');
  ok(!dev.errors.length, 'no page errors', dev.errors.join(' | '));
  await dev.ctx.close();

  // 14 full days by file size alone, none of them downloaded.
  const big = fixture(), first = midnight(`${MONTH}-14`);
  for (let h = 0; h < 14 * 24; h++) { const r = big.fake.add({ name: segName(first + h * H), mimeType: 'text/csv', parents: big.files[0].parents, content: 'x' }); r.size = '88000'; r.modifiedTime = new Date(Date.now() - 60000).toISOString(); }
  const far = await device({ fixture: big, hold: (name) => held.test(name) });
  await far.page.goto(`${ORIGIN}/hrv_viewer.html#/export`);
  await far.page.waitForSelector(`[data-d="${MONTH}-20"]`, { timeout: 20000 });
  await tap(far, `[data-k="${MONTH}"]`);
  const note = await text(far.page, '#xp-rownote');
  ok(/^Too long for Excel, which stops at about 1 million rows\. One row a minute fits, at about [\d, ]+ rows\.$/.test(note), 'over a million rows says it is too long for Excel', note);
  await shot(far, 'pc-excel');
  await tap(far, '[data-r="m"]');
  ok(!/Excel/.test(await text(far.page, '#xp-rownote')), 'one row a minute clears the warning');
  await far.ctx.close();
}

// The faults the 2026-12-20 review found: a file that differs from the screen, or is short without a word.
async function partFault() {
  const month = new RegExp('^hrm_' + MONTH.replace('-', ''));
  const notices = (page) => page.evaluate(() => [...document.querySelectorAll('.notice .msg')].map((e) => e.textContent).join(' | '));
  const sync = (page) => page.evaluate(() => document.getElementById('drive-sync').click());
  const syncs = () => dev.log.filter((l) => /sync done/.test(l)).length;

  // The Share menu on the export screen: nothing there may swap the pick.
  let dev = await device();
  let { page, f, drive } = dev;
  await open(dev, FULL);
  await page.click('#share-menu [data-act="custom"]');
  await page.waitForSelector('#view-export .xp-day.on');
  await tap(dev, '[data-q="all"]');
  await page.click('#export-report');
  await page.waitForSelector('#share-menu');
  ok(!(await page.$('#share-menu [data-act="custom"]')), 'Share on the export screen does not offer the export again');
  await page.keyboard.press('Escape');

  // Keyboard: one tab stop, arrows move by day and week.
  ok((await page.$$('#view-export .xp-day[tabindex="0"]')).length === 1, 'the calendar is one tab stop');
  await page.focus(`[data-d="${MONTH}-02"]`);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  ok(await page.evaluate(() => document.activeElement.dataset.d) === `${MONTH}-10`, 'arrows move by a day and by a week', await page.evaluate(() => document.activeElement.dataset.d));

  // A background refresh leaves the box being typed in alone.
  await tap(dev, '[data-h="some"]');
  await page.fill('[data-w="0"][data-e="1"]', '00:00');
  ok(await page.isHidden('#xp-wins .late'), 'hours that end at midnight are not called the next day');
  await page.focus('[data-w="0"][data-e="0"]');
  const kept = await page.evaluate(async () => { const el = document.activeElement; window.dispatchEvent(new HashChangeEvent('hashchange')); await new Promise((r) => setTimeout(r, 500)); return document.activeElement === el && el.isConnected; });
  ok(kept, 'a refresh keeps the time box in use');
  await tap(dev, '[data-h="all"]');

  // An older recording grows on Drive, is pulled, and its index entry is gone until the sync ends.
  const legacy = f.files.find((x) => /^hrv_session/.test(x.name)), slow = f.files.find((x) => month.test(x.name));
  const last = new Date(+OLD_YEAR, 4, 6, 10).getTime() + 5400000;
  legacy.content += `90.0000,${last},81,41.00,,,,,\n`;
  f.readings.push({ ep: last, hr: 81, rm: 41, rr: '' });
  f.readings.sort((a, b) => a.ep - b.ep);
  for (const r of [legacy, slow]) { r.size = String(Buffer.byteLength(r.content)); r.modifiedTime = new Date().toISOString(); }
  drive.hold = (n) => n === slow.name;
  const pulled = drive.media.length;
  await sync(page);
  await until(() => drive.media.slice(pulled).includes(legacy.name));
  await page.waitForTimeout(400);
  await tap(dev, '[data-q="clear"]');
  await tap(dev, `[data-k="${OLD_YEAR}"]`);
  await tap(dev, `[data-d="${YEST}"]`);
  let got = await save(dev), diff = sameRows(got.text, f.readings.filter((r) => iso(r.ep).startsWith(OLD_YEAR) || iso(r.ep) === YEST));
  ok(!diff, 'a recording that grew during a sync is in the file', diff);
  drive.release();
  ok(!dev.errors.length, 'no page errors', dev.errors.join(' | '));
  await dev.ctx.close();

  // Signed out while the file is being fetched.
  dev = await device({ hold: (n) => month.test(n) });
  ({ page, f, drive } = dev);
  await page.goto(`${ORIGIN}/hrv_viewer.html#/export`);
  await page.waitForSelector(`#view-export [data-d="${MONTH}-05"]`, { timeout: 20000 });
  await tap(dev, '[data-q="all"]');
  await page.click('#xp-save');
  await until(async () => /^Getting .* from Drive/.test(await text(page, '#xp-nums')));
  ok(await page.evaluate(() => document.querySelector('.xp-cals').inert && document.getElementById('xp-body').inert), 'the pick cannot change while it saves');
  await page.evaluate(() => window.aortiAuth.signOut());
  drive.dead = { has: (n) => month.test(n) };
  drive.release();
  await until(() => dev.downloads[0], 30000);
  const short = new Date(midnight(`${MONTH}-01`)).toLocaleDateString('en-CA', { month: 'short' }).replace('.', '').slice(0, 3) + ' 1 to 12';
  let said = await until(async () => { const t = await notices(page); return /not complete/.test(t) && t; }, 5000);
  ok(!!said && said.includes(short), 'signed out during a save: the file says which days may be missing', String(said));
  ok(await page.evaluate(() => !document.querySelector('.xp-cals').inert), 'the pick opens again after the save');
  await dev.ctx.close();

  // All time pressed, then days arrive with Drive's list; and a cancel after some files came down.
  dev = await device({ hold: (n) => month.test(n) && !n.includes(MONTH.replace('-', '') + '01T') });
  ({ page, f, drive } = dev);
  await page.goto(`${ORIGIN}/hrv_viewer.html#/day/${YEST}`);
  await until(() => page.evaluate(() => !!document.querySelector('#view-day #session-chart')));
  await page.evaluate(() => { location.hash = '#/export'; });
  await page.waitForSelector(`#view-export [data-d="${MONTH}-05"]`, { timeout: 20000 });
  await tap(dev, '[data-q="all"]');
  const ep = midnight(`${MONTH}-20`) + 9 * H, rec = f.fake.add({ name: segName(ep), mimeType: 'text/csv', parents: ['m' + MONTH], content: `#hrm,v=2,base=${ep},tz=-360,app=1.0,dev=fake,flavour=personal\ng,0,${ep},start\n` + Array.from({ length: 60 }, (_, i) => `h,${500 + i * 1000},70,30.00,850`).join('\n') + '\n' });
  rec.size = String(Buffer.byteLength(rec.content)); rec.modifiedTime = new Date().toISOString();
  drive.release();
  await synced(dev);
  await sync(page);
  ok(await until(async () => (await days(page)).includes(`${MONTH}-20`), 15000), 'a day that arrives later joins All time');

  // Drive refuses one month folder: the list is not whole, and the save says so.
  await page.waitForTimeout(1500);
  drive.refuse = new Date().toISOString().slice(0, 7);
  const ran = syncs();
  await sync(page);
  await until(() => syncs() > ran);
  await page.evaluate(() => document.querySelectorAll('.notice button').forEach((b) => b.click()));
  await tap(dev, '[data-q="clear"]');
  await tap(dev, `[data-d="${MONTH}-05"]`);
  await save(dev);
  said = await until(async () => { const t = await notices(page); return /Drive did not answer/.test(t) && t; }, 5000);
  ok(!!said, 'a list Drive refused in part is not taken as whole', String(said));
  await page.reload();
  ok(await until(() => page.evaluate((d) => !!document.querySelector(`#view-export [data-d="${d}"]`), YEST), 8000), 'and no recording held here is thrown away for it');
  ok(!dev.errors.length, 'no page errors', dev.errors.join(' | '));
  await dev.ctx.close();

  // The sample data on a computer: its bar takes height too.
  dev = await device();
  await dev.page.goto(`${ORIGIN}/hrv_viewer.html?demo=1#/export`);
  await dev.page.waitForSelector('#xp-save');
  await dev.page.waitForTimeout(400);
  const foot = await dev.page.$eval('#xp-save', (b) => Math.round(innerHeight - b.getBoundingClientRect().bottom));
  ok(foot >= 8, 'sample data: Save is on screen', foot + ' px above the bottom edge');
  await dev.ctx.close();

  // A phone: messages, date boxes, a finger scrolling over the hours, big text, accents in the app's file.
  dev = await device({ phone: true });
  ({ page, f } = dev);
  await open(dev, `${MONTH}-05`);
  await page.click('#share-menu [data-act="custom"]');
  await page.waitForSelector('#view-export .xp-day.on');
  await page.waitForTimeout(300);
  ok(await page.$eval('#export-back', (b) => { const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= 60; }), 'phone: Back stays on screen on an older day');
  await page.waitForFunction(() => !document.getElementById('xp-save').disabled);
  await page.evaluate(() => { const b = document.getElementById('xp-save'); b.click(); b.click(); });
  await page.waitForSelector('.toast');
  ok(await page.$eval('#xp-save', (b) => { const r = b.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return at === b || b.contains(at); }), 'phone: the message leaves Save free');
  await tap(dev, '[data-q="range"]');
  ok(await page.$$eval('#xp-range input', (a) => a.every((i) => i.offsetHeight < 60)), 'phone: the date boxes are one line tall');
  await page.click('#xp-sum');
  await tap(dev, '[data-h="some"]');
  const before = await page.$eval('[data-w="0"][data-e="0"]', (i) => i.value);
  const at = await page.$eval('#xp-strip', (b) => { const r = b.getBoundingClientRect(); return [r.left + 20, r.top + r.height / 2]; });
  const cdp = await dev.ctx.newCDPSession(page);
  const touch = (type, dy) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: at[0], y: at[1] + dy }] });
  await touch('touchStart', 0);
  for (const dy of [-10, -30, -60, -90]) await touch('touchMove', dy);
  await touch('touchEnd', 0);
  ok(await page.$eval('[data-w="0"][data-e="0"]', (i) => i.value) === before, 'phone: scrolling over the hours leaves them alone');
  await page.evaluate(() => document.querySelector('#xp-strip').scrollIntoView({ block: 'center' }));
  await page.tap('#xp-strip', { position: { x: 4, y: 30 } });
  ok(await page.$eval('[data-w="0"][data-e="0"]', (i) => i.value) === '00:00', 'phone: a tap on the hours picks one');
  await page.setViewportSize({ width: 360, height: 780 });
  await page.evaluate(() => { document.querySelector('h1.export-bar').style.fontSize = '40px'; });
  ok(await page.$eval('#export-report', (b) => b.getBoundingClientRect().right <= innerWidth), 'phone: large text keeps Share on screen');
  ok(!dev.errors.length, 'no page errors', dev.errors.join(' | '));
  await dev.ctx.close();

  const app = await device({ phone: true, app: true, accent: true });
  await open(app, `${MONTH}-12`);
  await app.page.click('#share-menu [data-act="custom"]');
  await app.page.waitForSelector('#view-export .xp-day.on');
  await app.page.click('#xp-save');
  const call = await until(() => app.page.evaluate(() => window.__csv[0]), 15000);
  ok(!!call && call.csv.includes('Café') && call.csv[0] === '\ufeff', 'app: accents keep the mark Excel reads them by');
  await app.ctx.close();
}

async function partPhone() {
  const dev = await device({ phone: true });
  const { page, f } = dev;
  await open(dev, YEST);
  await shot(dev, 'ph-menu');
  await page.click('#share-menu [data-act="custom"]');
  await page.waitForSelector('#view-export .xp-day.on');
  await shot(dev, 'ph-open');
  ok(await page.isVisible('#xp-save') && await page.isHidden('#xp-body'), 'phone: Save is on screen with the options folded');
  await page.click('#xp-sum');
  await tap(dev, '[data-h="some"]');
  await page.fill('[data-w="0"][data-e="0"]', '14:00');
  await page.fill('[data-w="0"][data-e="1"]', '15:00');
  await shot(dev, 'ph-sheet');
  await until(async () => /^About/.test(await text(page, '#xp-nums')));
  const about = Number((await text(page, '#xp-nums')).replace(/[^\d ,]/g, '').trim().split(' ')[0].replace(/,/g, ''));
  ok(Math.abs(about - 720) < 40, 'the row estimate follows how often the strap was read', String(about));
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'phone: nothing runs past the screen');
  const got = await save(dev), diff = sameRows(got.text, within(f, [daySpan(YEST, 14, 15)]));
  ok(!diff, 'phone browser: an hour saves the right rows', diff);
  ok(!dev.errors.length, 'no page errors', dev.errors.join(' | '));
  await dev.ctx.close();

  const app = await device({ phone: true, app: true });
  await open(app, FULL);
  await app.page.click('#share-menu [data-act="custom"]');
  await app.page.waitForSelector('#view-export .xp-day.on');
  ok(await until(() => app.page.$eval('.xp-day.on', (b) => { const r = b.getBoundingClientRect(); return r.top > 56 && r.bottom < innerHeight - 100; }), 3000), 'app: the picked day is on screen');
  ok(await until(() => app.page.isVisible('#xp-applimit'), 5000) && await app.page.$eval('#xp-save', (b) => b.disabled), 'app: a whole day is over the limit, says so and cannot be saved');
  await shot(app, 'ph-app-limit');
  await app.page.click('#xp-sum');
  await tap(app, '[data-h="some"]');
  await app.page.click('#xp-save');
  const call = await until(() => app.page.evaluate(() => window.__csv[0]), 15000);
  const dif = call ? sameRows(call.csv, within(app.f, [daySpan(FULL, 20, 21)])) : 'no call';
  ok(!dif && call.filename === `aorti-${FULL}.csv`, 'app: the native save gets the same rows', dif);
  ok(call && call.csv.length <= 200000, 'app: the text is inside the limit', String(call && call.csv.length));
  ok(!app.downloads.length && !app.errors.length, 'app: no browser download, no page errors', app.errors.join(' | '));
  await app.ctx.close();
}

try {
  for (const p of PARTS) await { pc: partPc, drive: partDrive, fault: partFault, phone: partPhone }[p]();
} catch (e) { ok(false, 'ran to the end', e.stack); }
await browser.close();
server.close();
console.log(`export-view: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
