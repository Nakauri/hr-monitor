// Guards: a week, month or custom report for a doctor with a wrong figure on it: a rise after midnight under the day
// before, a morning counted twice when the hours run past midnight, a page running into its footer, a section switch
// that never goes back to its default, and a report that does not print or reach the app's PDF (2026-12-21).
// Files: hrv_viewer.html (Share menu, Week and month report), range-report.js, report.css. Synthetic recordings only.
//   pc    1440: menu, the week of the day it came from, figures against the recordings, arrows at the ends, a day
//         read once, Custom days and hours past midnight, switches, every page inside its margins, print, back.
//   phone 430: the bar at the bottom, the pages shrunk to the screen.
//   app   the PDF through the fake bridge has every page.
//   fail  one recording never downloads: its day is named short and the pages still build.
//   backfill  the same during a first sync, while older days are still on their way.
// 2026-12-21 review: the print hatch, the browser's own Print, the PDF name, a week's unrecorded day, opening from the
// Week and Month views, focus through a background render, a failed build, the phone bar under the loading line;
// then Custom without empty days, Print waiting while a pick is read, half-built pages never reused.
// Runtime: about 15 s for all parts; each mutant about 10 s.
// --mutant <name> serves one mutant (its part must FAIL); --list names them. --shots <dir> keeps pictures.
// Usage: node scripts/range-report.mjs [--part pc|phone|app] [--mutant <name>] [--ux <dir>] [--shots <dir>]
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
  'a rise after midnight under the day before': ['pc', 'range-report.js', 'const on = r.at >= 1440 ? isoAdd(d.date, 1) : d.date;', 'const on = d.date;'],
  'a morning counted twice': ['pc', 'range-report.js', 'const reach = Math.max(0, hi - 1440);', 'const reach = 0;'],
  'a switch stays by hand': ['pc', 'hrv_viewer.html', 'if (now === s.on) rr.byHand.delete(s.id); else rr.byHand.set(s.id, now);', 'rr.byHand.set(s.id, now);'],
  'pages run into the footer': ['pc', 'hrv_viewer.html', "<= p.querySelector('.foot').getBoundingClientRect().top - 24;", "<= p.querySelector('.foot').getBoundingClientRect().top + 200;"],
  'a day read every time': ['pc', 'hrv_viewer.html', 'return hashStr(JSON.stringify([RR_V, dayWindow(iso).start,', 'return hashStr(JSON.stringify([Math.random(), RR_V, dayWindow(iso).start,'],
  // 2026-12-21 review findings, one each.
  'the screen hatch printed first': ['pc', 'hrv_viewer.html', "if (scr) { scr.id = 'rr-hatch-screen'; window.addEventListener('afterprint', () => { scr.id = 'rr-hatch'; }, { once: true }); }", ''],
  'browser print prints the screen': ['pc', 'hrv_viewer.html', "if (parseHash().view === 'report' && !document.body.classList.contains('rpt-printing') && !rr.loading && rr.rep && rrQ('#rp-pages .page')) rrPrintPrep();", ''],
  'the web PDF name loses its dates': ['pc', 'hrv_viewer.html', "document.title = 'aorti report ' + rr.dates[0] +", "document.title = 'aorti report' + rr.dates[0].replace(/-/g, ' ') +"],
  'a week drops its empty day': ['pc', 'hrv_viewer.html', 'dates: rrFill(rr.days.filter((d) => d >= rr.week && d <= end))', 'dates: rr.days.filter((d) => d >= rr.week && d <= end)'],
  'opened from Week on another week': ['pc', 'hrv_viewer.html', "openReport(at, h.view === 'month' ? 'month' : 'week');", "openReport(h.view === 'day' || h.view === 'session' ? iso : null);"],
  'switches rebuilt every render': ['pc', 'hrv_viewer.html', "if (html !== rr.optsHtml) { rr.optsHtml = html; rrQ('#rp-opts').innerHTML = html; }", "rrQ('#rp-opts').innerHTML = html;"],
  'a failed build says nothing': ['pc', 'hrv_viewer.html', "rrNums(['Could not build the report']);", ''],
  'top-bar Share kept': ['pc', 'hrv_viewer.html', '.vbar.reporting > .share-btn { display: none; }', ''],
  'add-hours link out of line': ['pc', 'hrv_viewer.html', '#xp-addwin, #rp-addwin { padding-left: 0; }', '#xp-addwin { padding-left: 0; }'],
  'Custom keeps the empty days': ['pc', 'hrv_viewer.html', 'rr.sel = new Set(rrPeriod().dates.filter((d) => rr.cov.has(d)));', 'rr.sel = new Set(rrPeriod().dates);'],
  'Print during a read': ['pc', 'hrv_viewer.html', "&& !rr.loading && rr.rep && rrQ('#rp-pages .page')) rrPrintPrep();", "&& rr.rep && rrQ('#rp-pages .page')) rrPrintPrep();"],
  'half pages kept': ['pc', 'hrv_viewer.html', '    rr.rep = rep;\n    rr.packed = \'\';\n', '    rr.rep = rep;\n'],
  'menu under the bar': ['pc', 'hrv_viewer.html', 'Math.max(r.bottom, bar ? bar.getBoundingClientRect().bottom : 0) + 4', 'r.bottom + 4'],
  'a failed pull waited on': ['backfill', 'hrv_viewer.html', 'return !!left && [...left].every((n) => st.failed.includes(n));', 'return false;'],
  'a missed recording not named': ['fail', 'hrv_viewer.html', 'if (want.includes(d) && dates.includes(own) && !failed.includes(own)) failed.push(own);', ''],
  'bar grows under the banner': ['phone', 'hrv_viewer.html', '@media (min-width: 900px) { #viewer-loading.shown ~ #view-report .xp-rail { top: 34px; height: calc(100vh - 56px - 34px - var(--demo-h, 0px)); } }', '#viewer-loading.shown ~ #view-report .xp-rail { top: 34px; height: calc(100vh - 56px - 34px - var(--demo-h, 0px)); }'],
  'sheet under the demo bar': ['phone', 'hrv_viewer.html', 'max-height: calc(100dvh - 72px - var(--demo-h, 0px));', 'max-height: calc(100dvh - 72px);'],
  'mode buttons overlap': ['phone', 'hrv_viewer.html', 'grid-template-columns: repeat(auto-fit, minmax(min(100%, 7em), 1fr));', 'grid-template-columns: repeat(3, 1fr);'],
};
if (args.includes('--list')) { for (const [n, [p]] of Object.entries(MUTANTS)) console.log(p.padEnd(6) + ' ' + n); process.exit(0); }
const MUTANT = argVal('--mutant');
const norm = (s) => s.replace(/\r\n/g, '\n');
const served = { 'hrv_viewer.html': norm(fs.readFileSync(path.join(ROOT, 'hrv_viewer.html'), 'utf8')), 'range-report.js': norm(fs.readFileSync(path.join(ROOT, 'range-report.js'), 'utf8')) };
if (MUTANT) {
  const m = MUTANTS[MUTANT];
  if (!m || served[m[1]].split(m[2]).length !== 2) { console.log('MUTANT ANCHOR MISSING: ' + MUTANT); process.exit(2); }
  served[m[1]] = served[m[1]].replace(m[2], () => m[3]);
}
const PARTS = argVal('--part') ? [argVal('--part')] : MUTANT ? [MUTANTS[MUTANT][0]] : ['pc', 'phone', 'app', 'fail', 'backfill'];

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

// ---- Two full weeks before this one, 06:00 to 22:00 every day at a reading each 5 s, plus one night. HR 70; a
// sudden rise is 110 for 8 min from half past a minute, so it starts in that minute. ----
const H = 3600000, MIN = 60000;
const pad = (n) => String(n).padStart(2, '0');
const iso = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const midnight = (day) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
const addDays = (day, n) => { const [y, m, d] = day.split('-').map(Number); return iso(new Date(y, m - 1, d + n, 12).getTime()); };
const TODAY = iso(Date.now());
const MON2 = addDays(TODAY, -((new Date(midnight(TODAY)).getDay() + 6) % 7) - 7), MON1 = addDays(MON2, -7);
const WEEK1 = [0, 1, 2, 3, 4, 5, 6].map((k) => addDays(MON1, k)), WEEK2 = [0, 1, 2, 3, 4, 5, 6].map((k) => addDays(MON2, k));
const at = (day, hh, mm) => midnight(day) + hh * H + mm * MIN + 30000;
const RISES = [at(WEEK2[0], 10, 0), at(WEEK2[2], 15, 30), at(WEEK2[3], 0, 17), at(WEEK2[5], 12, 0), at(WEEK1[1], 9, 0)];
const hrAt = (ep) => (RISES.some((r) => ep >= r && ep < r + 8 * MIN) ? 110 : 70);
const segName = (ms) => { const d = new Date(ms); return `hrm_${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}Z_tst001.csv`; };
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day3 = (day) => { const d = new Date(midnight(day)); return DOW[d.getDay()] + ' ' + MON[d.getMonth()] + ' ' + d.getDate(); };
const short = (day) => { const d = new Date(midnight(day)); return MON[d.getMonth()] + ' ' + d.getDate(); };
const weekText = (mon) => { const end = addDays(mon, 6); return short(mon) + ' to ' + (end.slice(0, 7) === mon.slice(0, 7) ? +end.slice(8) : short(end)) + ', ' + end.slice(0, 4); };

function fixture() {
  const fake = new FakeDrive();
  fake.folder('HR Monitor Sessions', null, '2020-01-01T00:00:00.000Z', 'root1');
  const months = new Map();
  const record = (start, hours) => {
    for (let h = 0; h < hours; h++) {
      const base = start + h * H, lines = [`#hrm,v=2,base=${base},tz=-360,app=1.0,dev=fake,flavour=personal`, h ? `g,0,${start},cont` : `g,0,${start},start`];
      for (let off = 500; off < H; off += 5000) {
        const hr = hrAt(base + off), rm = hr > 100 ? 20 : 40;
        lines.push(`h,${off},${hr},${rm.toFixed(2)},${Math.round(60000 / hr)};${Math.round(60000 / hr)}`);
      }
      const ym = new Date(base).toISOString().slice(0, 7);
      if (!months.has(ym)) months.set(ym, fake.folder(ym, 'root1', '2020-01-01T00:00:00.000Z', 'm' + ym).id);
      const content = lines.join('\n') + '\n', rec = fake.add({ name: segName(base), mimeType: 'text/csv', parents: [months.get(ym)], content });
      rec.size = String(Buffer.byteLength(content));
      rec.modifiedTime = new Date(Date.now() - 60000).toISOString();
    }
  };
  // The first week has no Thursday: the strap was off all day.
  for (const d of WEEK1.concat(WEEK2)) if (d !== WEEK1[3]) record(midnight(d) + 6 * H, 16);
  record(midnight(WEEK2[2]) + 22 * H, 4);
  return { fake };
}

let browser;
try { browser = await chromium.launch(); } catch (e) { browser = await chromium.launch({ channel: 'chrome' }); }
const until = async (fn, ms = 20000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 60)); } };

async function device(o = {}) {
  const f = fixture();
  const phone = !!o.phone;
  const ctx = await browser.newContext({ viewport: { width: phone ? 430 : 1440, height: 900 }, isMobile: phone, hasTouch: phone, timezoneId: 'America/Regina' });
  await ctx.route('**/*', async (route) => {
    const u = route.request().url();
    if (u.startsWith(ORIGIN) || u.startsWith('data:') || u.startsWith('blob:')) return route.continue();
    if (u.startsWith('https://www.googleapis.com/')) {
      const url = new URL(u), m = /\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
      if (m && url.searchParams.get('alt') === 'media') {
        const rec = f.fake.files.get(decodeURIComponent(m[1]));
        if (rec && o.fail === rec.name) return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' }).catch(() => {});
        if (rec && o.hold && o.hold(rec.name)) await o.gate;
        return route.fulfill({ status: rec ? 200 : 404, contentType: 'text/csv', body: rec ? rec.content : '{}' }).catch(() => {});
      }
      let status = 200, text = '{"files":[]}';
      try { const r = await f.fake.fetch(u, { method: route.request().method(), headers: route.request().headers(), body: route.request().postData() || undefined }); status = r.status; text = await r.text(); } catch (e) {}
      return route.fulfill({ status, contentType: 'application/json', body: text }).catch(() => {});
    }
    if (/chart\.umd(\.min)?\.js/.test(u)) return route.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(CHART) });
    return route.fulfill({ status: 204, body: '' }).catch(() => {});
  });
  await ctx.addInitScript(() => localStorage.setItem('aorti_auth_v2', JSON.stringify({ version: 2, access_token: 'fake', expires_at: Date.now() + 3600000, email: 'a@example.com', scope: 'drive.file', issued_at: Date.now() })));
  await ctx.addInitScript(() => { window.print = () => { window.__printed = document.querySelectorAll('#report-print .page').length; }; });
  if (o.app) {
    await ctx.addInitScript(fakeBridge({ scenario: 'idle' }));
    await ctx.addInitScript(fs.readFileSync(path.join(ROOT, 'mobile', 'src', 'native-pdf.js'), 'utf8'));
    await ctx.addInitScript(() => {
      window.__pdf = [];
      const install = () => {
        const p = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.NativeHrSession;
        if (!p) return setTimeout(install, 0);
        p.printPdf = (a) => { window.__pdf.push(a.pages.length); return Promise.resolve({}); };
        p.savePdf = (a) => { window.__pdf.push(a.pages.length); return Promise.resolve({ saved: true }); };
      };
      install();
    });
  }
  const page = await ctx.newPage(), errors = [], log = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => log.push(m.text()));
  return { ctx, page, errors, log };
}
const synced = (dev) => until(() => dev.log.some((l) => /sync done/.test(l)), 60000);
const shot = async (dev, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await dev.page.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
// The pages once the screen is idle: no day still loading and the pages built.
async function settled(page) {
  await until(() => page.evaluate(() => { const s = window.__aortiRangeReport && window.__aortiRangeReport.state; return s && !s.loading && !!document.querySelector('#rp-pages .page, #rp-pages .rp-empty'); }), 60000);
  await page.waitForTimeout(150);
}
const pagesInfo = (page) => page.evaluate(() => [...document.querySelectorAll('#rp-pages .page')].map((p) => ({
  room: p.querySelector('.foot').getBoundingClientRect().top - p.querySelector('.flow').getBoundingClientRect().bottom,
  wide: Math.max(0, ...[...p.querySelectorAll('.flow *')].map((e) => e.getBoundingClientRect().right)) - p.getBoundingClientRect().right,
  heads: [...p.querySelectorAll('.sec-box')].map((b) => !!b.querySelector('h2.sec')),
  no: p.querySelector('.pgno').textContent,
})));
const cover = (page) => page.evaluate(() => (document.querySelector('#rp-pages .cover') || {}).textContent || '');
const riseRows = (page) => page.evaluate(() => [...document.querySelectorAll('#rp-pages .sec-box[data-id="rises"] tbody tr')].map((r) => [...r.cells].slice(0, 4).map((c) => c.textContent.trim())).filter((r) => r.length > 1));
const sw = (page, id) => page.evaluate((i) => document.querySelector('#rp-opts [data-id="' + i + '"]').getAttribute('aria-checked'), id);

async function openFromDay(dev, day) {
  await dev.page.goto(`${ORIGIN}/hrv_viewer.html#/day/${day}`);
  await synced(dev);
  await until(() => dev.page.evaluate(() => !!document.querySelector('#view-day #session-chart')));
  await dev.page.click('#export-report');
  await dev.page.waitForSelector('#share-menu [data-act="range"]');
}

async function partPc() {
  const dev = await device(), { page } = dev;
  await openFromDay(dev, WEEK2[2]);
  const items = await page.$$eval('#share-menu > *', (els) => els.map((e) => e.getAttribute('role') === 'separator' ? '|' : e.textContent.trim()));
  ok(items.slice(-3).join() === '|,Week or month report,Custom CSV export', 'menu: Week or month report sits before Custom CSV export', JSON.stringify(items));
  const menuTop = await page.evaluate(() => Math.round(document.getElementById('share-menu').getBoundingClientRect().top - document.querySelector('.vbar').getBoundingClientRect().bottom));
  ok(menuTop >= 0, 'the share menu starts below the top bar, not under it', menuTop);
  await shot(dev, 'pc-menu');
  await page.click('#share-menu [data-act="range"]');
  await settled(page);
  const head =await page.evaluate(() => ({ hash: location.hash, title: document.getElementById('export-title').textContent, mode: document.querySelector('#rp-mode [aria-pressed="true"]').textContent, when: document.getElementById('rp-when').textContent }));
  ok(head.hash === '#/report' && head.title === 'Report for my doctor' && head.mode === 'Week' && head.when === weekText(MON2), 'opens on the week of the day it came from', JSON.stringify(head));
  await shot(dev, 'pc-week');

  // Figures, from the recordings: 16 h a day plus a 4 h night, HR 70, four rises of 8 min at 110.
  const c = await cover(page), rows = await riseRows(page);
  ok(/^Recorded 116 h of 168 h \(69%\)\./.test(c), 'week: recorded time', c);
  const span = await page.evaluate(() => document.querySelector('#rp-pages .span').textContent);
  ok(span === 'Monday to Sunday · typical 70 bpm · 28 min above 100 · 4 sudden rises', 'week: typical, time above 100 and rises', span);
  const want = [[day3(WEEK2[0]), '10:00'], [day3(WEEK2[2]), '15:30'], [day3(WEEK2[3]), '00:17'], [day3(WEEK2[5]), '12:00']];
  ok(JSON.stringify(rows.map((r) => r.slice(0, 2))) === JSON.stringify(want) && rows.every((r) => r[2] === '70' && /^110 up 40$/.test(r[3])), 'week: each rise on its day and minute, from 70 to 110', JSON.stringify(rows));
  ok(c.includes('8 gaps of 2 min or more; longest 8 h, ' + day3(WEEK2[0]) + ' 22:00 to ' + day3(WEEK2[1]) + ' 06:00'), 'week: a night off is one gap, named from day to day', c);
  ok(!(await page.isVisible('#export-report')), 'the top bar has no second Share on the report screen');

  // Arrows: back a week, then the first week stops the arrow without losing focus; a week read once is not read again.
  const builds = () => page.evaluate(() => globalThis.__s61.rptBase);
  await page.click('#rp-prev');
  await settled(page);
  ok(await page.evaluate(() => document.getElementById('rp-when').textContent) === weekText(MON1), 'earlier week steps back', await page.evaluate(() => document.getElementById('rp-when').textContent));
  const hole = { c: await cover(page), empty: await page.evaluate(() => [...document.querySelectorAll('#rp-pages .sec-box[data-id="traces"] text')].filter((t) => t.textContent === 'nothing recorded').length), title: await page.evaluate(() => document.querySelector('#rp-pages .title').textContent) };
  ok(/^Recorded 96 h of 168 h \(57%\)\./.test(hole.c) && hole.empty === 1 && !/^6 days/.test(hole.title), 'a week keeps its unrecorded day as nothing recorded', JSON.stringify(hole));
  const ends = await page.evaluate(() => ({ prev: document.getElementById('rp-prev').getAttribute('aria-disabled'), focus: document.activeElement.id, live: document.getElementById('rp-when').getAttribute('aria-live') }));
  ok(ends.prev === 'true' && ends.focus === 'rp-prev' && ends.live === 'polite', 'the first week stops the arrow, which keeps focus', JSON.stringify(ends));
  await page.evaluate(() => document.getElementById('rp-prev').click());
  ok(await page.evaluate(() => document.getElementById('rp-when').textContent) === weekText(MON1), 'a stopped arrow does nothing');
  await page.click('#rp-mode [data-m="custom"]');
  await settled(page);
  const sel = await page.evaluate(() => [...window.__aortiRangeReport.state.sel].sort().join());
  ok(sel === WEEK1.filter((d) => d !== WEEK1[3]).join(), 'Custom from a week picks only its recorded days', sel);
  await page.click('#rp-mode [data-m="week"]');
  await settled(page);
  const b0 = await builds();
  await page.click('#rp-next');
  await settled(page);
  ok(await builds() === b0, 'a week already read opens without reading its days again', (await builds()) - b0 + ' builds');
  ok(await page.evaluate(() => document.getElementById('rp-next').getAttribute('aria-disabled')) === 'true', 'the latest week stops the later arrow');

  // A switch turned off and back on follows the number of days again.
  ok(await sw(page, 'hours') === 'true', 'a week prints By hour of the day');
  const n0 = (await pagesInfo(page)).length;
  await page.click('#rp-opts [data-id="hours"]');
  await settled(page);
  const n1 = (await pagesInfo(page)).length;
  ok(await sw(page, 'hours') === 'false' && n1 < n0 && await page.evaluate(() => document.activeElement.dataset.id) === 'hours', 'switching By hour off takes its page out and keeps focus', n0 + ' to ' + n1);
  await page.click('#rp-opts [data-id="hours"]');
  await settled(page);
  await page.evaluate(() => window.__aortiRangeReport.render());
  await settled(page);
  ok(await page.evaluate(() => document.activeElement.dataset.id) === 'hours', 'a render in the background keeps focus on the switch', await page.evaluate(() => document.activeElement.outerHTML.slice(0, 60)));

  // Custom: the week is the pick; then All time is 14 days, where By hour starts off.
  await page.click('#rp-mode [data-m="custom"]');
  await settled(page);
  const picked = await page.evaluate(() => [...document.querySelectorAll('#rp-cal .xp-day.on')].map((b) => b.dataset.d).sort().join());
  ok(picked === WEEK2.join(), 'Custom starts with the week on screen', picked);
  const tabs = await page.evaluate(() => document.querySelectorAll('#rp-cal [tabindex="0"]').length);
  ok(tabs === 1, 'the calendar is one tab stop', tabs);
  await page.click('#rp-quick [data-q="all"]');
  await settled(page);
  ok(await sw(page, 'hours') === 'false', 'a switch put back on its default follows the day count', await sw(page, 'hours'));
  await page.click('#rp-opts [data-id="traces"]');
  await settled(page);
  const all = await pagesInfo(page);
  ok(all.length >= 2 && all.every((p) => p.room >= 0 && p.wide <= 1 && p.heads.every(Boolean)), 'All time: every page inside its margins and every piece headed', JSON.stringify(all.map((p) => [Math.round(p.room), Math.round(p.wide), p.heads.length])));
  ok(all.every((p, i) => p.no === 'Page ' + (i + 1) + ' of ' + all.length), 'footers count the pages', JSON.stringify(all.map((p) => p.no)));
  const traceRows = await page.evaluate(() => document.querySelectorAll('#rp-pages .sec-box[data-id="traces"] .rows > svg').length);
  ok(traceRows === 13, 'every recorded day has its trace row once, across pages', traceRows);
  await shot(dev, 'pc-all');

  // Hours past midnight: Wednesday 22:00 to 02:00 holds Thursday's 00:17 rise, named as Thursday.
  await page.click('#rp-days [data-q="clear"]');
  await page.click(`#rp-cal [data-d="${WEEK2[2]}"]`);
  await page.click('#rp-hm [data-h="some"]');
  await page.fill('#rp-wins input[data-e="0"]', '22:00');
  await page.fill('#rp-wins input[data-e="1"]', '02:00');
  await page.dispatchEvent('#rp-wins input[data-e="1"]', 'change');
  await settled(page);
  const late = { rows: await riseRows(page), c: await cover(page), note: await page.evaluate(() => !document.querySelector('#rp-wins .late').hidden) };
  ok(JSON.stringify(late.rows.map((r) => r.slice(0, 2))) === JSON.stringify([[day3(WEEK2[3]), '00:17']]), 'a rise after midnight is named on its own day', JSON.stringify(late.rows));
  ok(/^Recorded 4 h of 4 h/.test(late.c) && /running into the next morning/.test(late.c) && late.note, 'hours past midnight: the cover and the panel say so', late.c);
  await shot(dev, 'pc-late');

  // Wednesday and Thursday, 20:00 to 02:00 and 00:00 to 08:00: Thursday's first two hours count once.
  await page.click(`#rp-cal [data-d="${WEEK2[3]}"]`);
  await page.fill('#rp-wins input[data-e="0"]', '20:00');
  await page.dispatchEvent('#rp-wins input[data-e="0"]', 'change');
  await page.click('#rp-addwin');
  await page.fill('#rp-wins .xp-win:nth-child(2) input[data-e="0"]', '00:00');
  await page.dispatchEvent('#rp-wins .xp-win:nth-child(2) input[data-e="0"]', 'change');
  await page.fill('#rp-wins .xp-win:nth-child(2) input[data-e="1"]', '08:00');
  await page.dispatchEvent('#rp-wins .xp-win:nth-child(2) input[data-e="1"]', 'change');
  await settled(page);
  const twice = { c: await cover(page), rows: await riseRows(page) };
  ok(/^Recorded 12 h of 26 h \(46%\)\./.test(twice.c) && twice.rows.length === 1, 'overlapping mornings count once', JSON.stringify(twice));
  const addwin = await page.evaluate(() => [getComputedStyle(document.getElementById('rp-addwin')).paddingLeft, Math.round(document.getElementById('rp-addwin').getBoundingClientRect().left - document.querySelector('#rp-wins .xp-win .field').getBoundingClientRect().left)]);
  ok(addwin[0] === '0px' && Math.abs(addwin[1]) <= 1, 'Add more hours lines up with the time fields', JSON.stringify(addwin));

  // Print: the pages alone, then the screen comes back.
  const count = (await pagesInfo(page)).length;
  await page.click('#rp-print');
  const printed = await page.evaluate(() => ({ n: window.__printed, cls: document.body.classList.contains('rpt-printing'), hatch: !!document.getElementById('rr-hatch').closest('#report-print'), title: document.title }));
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  const after = await page.evaluate(() => ({ cls: document.body.classList.contains('rpt-printing'), left: document.querySelectorAll('#report-print .page').length }));
  ok(printed.n === count && printed.cls && !after.cls && after.left === 0, 'print shows the pages alone, then clears them', JSON.stringify([count, printed, after]));
  ok(printed.hatch, 'print: No reading points at the printed hatch, not the hidden screen one');
  ok(printed.title === 'aorti report ' + WEEK2[2] + ' to ' + WEEK2[3], 'print: the saved file is named with whole dates', printed.title);
  const busy = await page.evaluate(() => { const st = window.__aortiRangeReport.state; st.loading = true; window.dispatchEvent(new Event('beforeprint')); const r = document.body.classList.contains('rpt-printing'); window.dispatchEvent(new Event('afterprint')); st.loading = false; return r; });
  ok(!busy, "the browser's own Print waits while a new pick is read");
  const ctrlP = await page.evaluate(() => { window.dispatchEvent(new Event('beforeprint')); const r = { n: document.querySelectorAll('#report-print .page').length, cls: document.body.classList.contains('rpt-printing') }; window.dispatchEvent(new Event('afterprint')); return r; });
  ok(ctrlP.n === count && ctrlP.cls, "the browser's own Print prints the report pages", JSON.stringify(ctrlP));

  // Nothing picked: Print says why and stays reachable.
  await page.click('#rp-days [data-q="clear"]');
  await settled(page);
  const none = await page.evaluate(() => ({ dis: document.getElementById('rp-print').getAttribute('aria-disabled'), nums: document.getElementById('rp-nums').textContent, desc: document.getElementById('rp-print').getAttribute('aria-describedby') }));
  ok(none.dis === 'true' && none.nums === 'No days picked yet' && none.desc === 'rp-nums', 'nothing picked: Print is off and says why', JSON.stringify(none));
  await page.evaluate(() => { window.__rrMake = window.RangeReport.make; window.RangeReport.make = () => { throw new Error('test build failure'); }; });
  await page.click(`#rp-cal [data-d="${WEEK2[2]}"]`);
  await settled(page);
  const broke = await page.evaluate(() => ({ nums: document.getElementById('rp-nums').textContent, dis: document.getElementById('rp-print').getAttribute('aria-disabled'), prog: document.getElementById('rp-prog').hidden }));
  await page.evaluate(() => { window.RangeReport.make = window.__rrMake; });
  ok(broke.nums === 'Could not build the report' && broke.dis === 'true' && broke.prog, 'a build that fails says so and leaves Print off', JSON.stringify(broke));
  // A pick whose pages fail halfway; going back to the pick before shows that pick, not the half-built one.
  await page.click(`#rp-cal [data-d="${WEEK2[3]}"]`);
  await settled(page);
  await page.evaluate(() => { const real = window.__rrMake; window.RangeReport.make = (src) => { const m = real(src); return Object.assign({}, m, { build: (...a) => { const r = m.build(...a); r.sections = r.sections.map((x) => Object.assign({}, x, { html: () => { throw new Error('test pack failure'); } })); return r; } }); }; });
  await page.click(`#rp-cal [data-d="${WEEK2[4]}"]`);
  await settled(page);
  await page.evaluate(() => { window.RangeReport.make = window.__rrMake; });
  await page.click(`#rp-cal [data-d="${WEEK2[4]}"]`);
  await settled(page);
  const back = await page.evaluate(() => ({ rows: document.querySelectorAll('#rp-pages .sec-box[data-id="traces"] .rows > svg').length, nums: document.getElementById('rp-nums').textContent }));
  ok(back.rows === 2, 'after a half-built pick, the pick before is built again, not the half pages', JSON.stringify(back));

  await page.click('#export-back');
  await until(() => page.evaluate(() => location.hash.startsWith('#/day/')));
  ok(await page.evaluate(() => location.hash) === '#/day/' + WEEK2[2], 'back returns to the day', await page.evaluate(() => location.hash));
  // Leaving the Week view throws inside Chart.js on main too (Share > Custom CSV export does the same); that one
  // known error is set aside here and tracked on its own.
  const known = dev.errors.length;
  for (const [view, arg, mode, when] of [['week', WEEK1[2], 'Week', weekText(MON1)], ['month', WEEK1[2].slice(0, 7), 'Month', null]]) {
    await page.goto(`${ORIGIN}/hrv_viewer.html#/${view}/${arg}`);
    await until(() => page.evaluate((v) => !document.getElementById('view-' + v).classList.contains('hidden'), view));
    await page.click('#export-report');
    await page.waitForSelector('#share-menu [data-act="range"]');
    await page.click('#share-menu [data-act="range"]');
    await settled(page);
    const got = await page.evaluate(() => ({ mode: document.querySelector('#rp-mode [aria-pressed="true"]').textContent, when: document.getElementById('rp-when').textContent }));
    ok(got.mode === mode && (when ? got.when === when : got.when.endsWith(arg.slice(0, 4)) && !got.when.includes(' to ')), 'opened from the ' + view + ' view: that ' + view + ', not another', JSON.stringify(got));
    await page.click('#export-back');
    await until(() => page.evaluate((v) => location.hash.startsWith('#/' + v), view));
  }
  dev.errors.splice(known, dev.errors.length, ...dev.errors.slice(known).filter((m) => m !== "Cannot read properties of null (reading 'addEventListener')"));
  ok(!dev.errors.length, 'no page errors', dev.errors.join(' | '));
  await dev.ctx.close();
}

async function partPhone() {
  const dev = await device({ phone: true }), { page } = dev;
  await page.goto(`${ORIGIN}/hrv_viewer.html#/day/${WEEK2[2]}`);
  await synced(dev);
  await page.goto(`${ORIGIN}/hrv_viewer.html#/report`);
  await settled(page);
  const bar = await page.evaluate(() => {
    const rail = document.getElementById('rp-rail').getBoundingClientRect(), print = document.getElementById('rp-print').getBoundingClientRect();
    return { bottom: Math.round(rail.bottom), print: print.height > 0 && print.bottom <= innerHeight, wide: document.scrollingElement.scrollWidth, zoom: +getComputedStyle(document.getElementById('rp-pages')).zoom };
  });
  ok(bar.bottom === 900 && bar.print && bar.wide <= 430 && bar.zoom < 1, 'phone: the bar sits at the bottom with Print, pages shrink to the screen', JSON.stringify(bar));
  await shot(dev, 'phone-week');
  const banner = await page.evaluate(() => { document.getElementById('viewer-loading').classList.add('shown'); const r = document.getElementById('rp-rail').getBoundingClientRect(); document.getElementById('viewer-loading').classList.remove('shown'); return { top: Math.round(r.top), bottom: Math.round(r.bottom) }; });
  ok(banner.bottom === 900 && banner.top > 600, 'phone: the bar stays at the bottom while the loading line shows', JSON.stringify(banner));
  await page.evaluate(() => document.documentElement.style.setProperty('--demo-h', '200px'));
  await page.click('#rp-sum');
  const open = await page.evaluate(() => { const m = document.getElementById('rp-mode').getBoundingClientRect(); return m.height > 0 && m.top >= 0; });
  ok(open, 'phone: opening the bar shows Week, Month and Custom');
  const sheetTop = await page.evaluate(() => Math.round(document.getElementById('rp-rail').getBoundingClientRect().top));
  ok(sheetTop >= 72 + 200 - 1, 'phone: the open sheet starts below the demo bar', sheetTop);
  const big = await page.evaluate(() => {
    const box = document.getElementById('rp-mode');
    for (const b of [box, ...box.children]) b.style.fontSize = '34px';
    const r = [...box.children].map((b) => b.getBoundingClientRect()), edge = box.getBoundingClientRect().right;
    for (const b of [box, ...box.children]) b.style.fontSize = '';
    const clash = r.some((a, i) => r.some((b, j) => i < j && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1));
    return { clash, past: r.some((a) => a.right > edge + 1) };
  });
  ok(!big.clash && !big.past, 'phone: Week, Month and Custom never overlap at large text', JSON.stringify(big));
  await shot(dev, 'phone-open');
  ok(!dev.errors.length, 'phone: no page errors', dev.errors.join(' | '));
  await dev.ctx.close();
}

async function partApp() {
  const dev = await device({ app: true }), { page } = dev;
  await page.goto(`${ORIGIN}/hrv_viewer.html#/day/${WEEK2[2]}`);
  await synced(dev);
  await page.goto(`${ORIGIN}/hrv_viewer.html#/report`);
  await settled(page);
  const n = (await pagesInfo(page)).length, label = await page.evaluate(() => document.getElementById('rp-print').textContent);
  await page.click('#rp-print');
  const sent = await until(() => page.evaluate(() => window.__pdf.length && window.__pdf[0]), 30000);
  ok(label === 'Share PDF' && sent === n, 'app: Share PDF sends every page', JSON.stringify([label, n, sent]));
  ok(!dev.errors.length, 'app: no page errors', dev.errors.join(' | '));
  await dev.ctx.close();
}

async function partFail() {
  const lost = segName(midnight(WEEK2[1]) + 10 * H);
  const dev = await device({ fail: lost }), { page } = dev;
  await page.goto(`${ORIGIN}/hrv_viewer.html#/day/${WEEK2[2]}`);
  await synced(dev);
  await page.goto(`${ORIGIN}/hrv_viewer.html#/report`);
  await settled(page);
  const r = await page.evaluate(() => ({ when: document.getElementById('rp-when').textContent, c: (document.querySelector('#rp-pages .cover') || {}).textContent || '', dis: document.getElementById('rp-print').getAttribute('aria-disabled') }));
  ok(r.when === weekText(MON2) && r.c.includes(short(WEEK2[1]) + ' is short: some of its recordings failed to load.') && /^Recorded 115 h of 168 h/.test(r.c) && r.dis !== 'true', 'a recording that never downloads: its day is named short, the rest still prints', JSON.stringify(r));
  ok(!dev.errors.length, 'fail: no page errors', dev.errors.join(' | '));
  await dev.ctx.close();
}

// First sync still running: the older week is held back, and one Tuesday file of the week on screen never arrives.
// The report builds with Tuesday named short while the sync runs, never waiting for the whole backfill.
async function partBackfill() {
  let release, released = false;
  const gate = new Promise((r) => { release = () => { released = true; r(); }; });
  const older = new Set(WEEK1.map((d) => segName(midnight(d) + 6 * H).slice(0, 13)));
  const lost = segName(midnight(WEEK2[1]) + 10 * H);
  const dev = await device({ fail: lost, gate, hold: (name) => older.has(name.slice(0, 13)) }), { page } = dev;
  const timer = setTimeout(release, 40000);
  await page.goto(`${ORIGIN}/hrv_viewer.html#/report`);
  const built = await until(() => page.evaluate(() => { const s = window.__aortiRangeReport && window.__aortiRangeReport.state; const c = document.querySelector('#rp-pages .cover'); return !!(s && !s.loading && c && /is short/.test(c.textContent)); }), 35000);
  const r = await page.evaluate(() => ({ when: document.getElementById('rp-when').textContent, c: (document.querySelector('#rp-pages .cover') || {}).textContent || '', dis: document.getElementById('rp-print').getAttribute('aria-disabled') }));
  ok(built && !released && r.when === weekText(MON2) && r.c.includes(short(WEEK2[1]) + ' is short: some of its recordings failed to load.') && r.dis !== 'true', 'first sync: a pull that fails is named short without waiting for the backfill', JSON.stringify({ built, released, ...r }));
  release();
  clearTimeout(timer);
  ok(!dev.errors.length, 'backfill: no page errors', dev.errors.join(' | '));
  await dev.ctx.close();
}

const RUN = { pc: partPc, phone: partPhone, app: partApp, fail: partFail, backfill: partBackfill };
try { for (const p of PARTS) await RUN[p](); }
catch (e) { fails++; console.log('FAIL run stopped: ' + (e && e.stack || e)); }
await browser.close();
server.close();
console.log(`\n${passes} passed, ${fails} failed${MUTANT ? ' (mutant: ' + MUTANT + ')' : ''}`);
process.exit(fails ? 1 : 0);
