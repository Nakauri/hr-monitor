#!/usr/bin/env node
// Guards: an exported CSV that does not hold exactly the range asked for: rows outside it, the next day's midnight
// reading, a UTC clock, a missing value written as 0, a lost mark, a mark a spreadsheet runs as a formula (2026-12-20,
// the viewer's data export). Synthetic rows only. Files: viewer-parse.js readingsCsv, csvTextCell.
// Each mutant must fail. Runtime: under 1 s.
// Run: node scripts/readings-csv.test.cjs   (exit 0 = OK)
process.env.TZ = 'America/Regina'; // UTC-6 all year on any zone data.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'viewer-parse.js'), 'utf8').replace(/\r\n/g, '\n');
function load(src) {
  const ctx = { module: { exports: {} } };
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return ctx.module.exports.readingsCsv;
}
let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? 'OK    ' : 'FAIL  ') + name + (detail && !ok ? '  ' + detail : ''));
  if (!ok) failures++;
}
// Splits CSV text into cells, quotes and lines inside cells included.
function parse(text) {
  const rows = [[]];
  let cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === ',') { rows[rows.length - 1].push(cell); cell = ''; }
    else if (c === '\r') continue;
    else if (c === '\n') { rows[rows.length - 1].push(cell); cell = ''; rows.push([]); }
    else cell += c;
  }
  rows.pop();
  return rows;
}

// 2027-01-09 local midnight at UTC-6: in UTC the evening is already the 10th.
const DAY = Date.UTC(2027, 0, 9, 6), DAY_MIN = 1440;
const at = (h, m, s) => DAY + ((h * 60 + m) * 60 + s) * 1000;
const pt = (ep, y) => ({ x: (ep - DAY) / 60000, y, ep });
function day() {
  const hr = [], rmssd = [], beats = new Map();
  for (let ep = at(19, 59, 0); ep <= at(21, 1, 0); ep += 1000) {
    const i = hr.length;
    hr.push(pt(ep, 70 + (i % 50)));
    if (i % 3) rmssd.push(pt(ep, 20.25 + (i % 7)));
    beats.set(ep, (600 + (i % 9)) + ';' + (610 + (i % 5)));
  }
  hr.push(pt(at(23, 59, 59), 64), pt(DAY + DAY_MIN * 60000, 199));
  hr.push({ x: 1230.5, y: null, ep: at(20, 30, 30) + 1 }); // a gap marker, not a reading
  return { hr, rmssd, beats, originEp: DAY };
}
const rm = new Map(day().rmssd.map((p) => [p.ep, p.y]));

function cases(readingsCsv) {
  const out = [], d = day();
  const add = (name, ok, detail) => out.push([name, !!ok, detail]);
  const lo = 20 * 60, hi = 21 * 60;
  const marks = [
    { ep: at(20, 24, 56) + 400, label: '=HYPERLINK("http://x","y")' },
    { ep: at(20, 24, 56) + 900, label: 'dizzy, "grey"\nthen fine' },
    { ep: at(22, 0, 0), label: 'outside' },
  ];
  const posture = [{ start: 20 * 60 + 10, end: 20 * 60 + 20, posture: 'standing' }];
  const z = readingsCsv({ ...d, lo, hi, marks, posture });
  const rows = parse(z.csv), body = rows.slice(1);
  const want = d.hr.filter((p) => p.y != null && p.x >= lo && p.x <= hi);
  add('8 to 9 pm: one row per reading, 3601 of them', z.readings === 3601 && body.length === 3601 && want.length === 3601, z.readings + ' / ' + body.length);
  add('every heart rate, HRV and beat gap equals its source reading', body.length === want.length && body.every((r, i) => {
    const p = want[i], v = rm.get(p.ep);
    return r[2] === String(p.y) && r[3] === (v == null ? '' : String(v)) && r[4] === d.beats.get(p.ep);
  }));
  add('local date and time, not UTC', body[0][0] === '2027-01-09' && body[0][1] === '20:00:00' && body[body.length - 1][1] === '21:00:00', JSON.stringify(body[0]));
  add('a missing HRV is an empty cell, never 0', body.some((r) => r[3] === '') && !body.some((r) => r[3] === '0'));
  add('seven cells on every row', rows.every((r) => r.length === 7));
  const marked = body.filter((r) => r[5]);
  add('both marks sit on their second, the outside one is left out', marked.length === 1 && marked[0][1] === '20:24:56', JSON.stringify(marked));
  add('a formula mark is guarded; quotes, commas and lines survive', marked[0] && marked[0][5] === '\'=HYPERLINK("http://x","y"); dizzy, "grey"\nthen fine', marked[0] && marked[0][5]);
  const up = body.filter((r) => r[6] === 'standing');
  add('posture covers its ten minutes only', up.length === 600 && up[0][1] === '20:10:00' && up[599][1] === '20:19:59', String(up.length));
  const whole = readingsCsv({ ...d, lo: 0, hi: DAY_MIN, openEnd: true, marks: [{ ep: at(3, 0, 0), label: 'woke up' }] });
  const w = parse(whole.csv).slice(1);
  add('a whole day stops before the next midnight', whole.readings === d.hr.length - 2 && w[w.length - 1][1] === '23:59:59' && w.every((r) => r[0] === '2027-01-09'), w[w.length - 1].join('|'));
  add('a mark with no reading beside it keeps a row of its own', w[0][1] === '03:00:00' && w[0][2] === '' && w[0][5] === 'woke up', w[0].join('|'));
  add('plain text has no byte order mark, accents do', whole.csv.startsWith('Date,') && readingsCsv({ ...d, lo, hi, marks: [{ ep: at(20, 1, 0), label: 'caf\u00e9' }] }).csv.startsWith('\ufeffDate,'));
  return out;
}

for (const [name, ok, detail] of cases(load(SRC))) check(name, ok, detail);

const MUTANTS = [
  ['range ignored', 'const inRange = (x) => x >= o.lo && (o.openEnd ? x < o.hi : x <= o.hi);', 'const inRange = () => true;'],
  ['next midnight kept', '(o.openEnd ? x < o.hi : x <= o.hi)', 'x <= o.hi'],
  ['UTC hours', 'two(d.getHours())', 'two(d.getUTCHours())'],
  ['UTC date', 'two(d.getDate())', 'two(d.getUTCDate())'],
  ['missing HRV as 0', "r.rmssd == null ? '' : r.rmssd", 'r.rmssd == null ? 0 : r.rmssd'],
  ['formula not guarded', 's = "\'" + s;', ''],
  ['quotes not doubled', "s.replace(/\"/g, '\"\"')", 's'],
  ['lone marks dropped', 'if (!r) {\n        r = { ep: m.ep, x, marks: [] };', 'if (!r) {\n        continue;'],
];
for (const [name, a, b] of MUTANTS) {
  if (SRC.split(a).length !== 2) { check('mutant anchor: ' + name, false, 'not found once'); continue; }
  let caught;
  try { caught = cases(load(SRC.replace(a, () => b))).some(([, ok]) => !ok); } catch (e) { caught = true; }
  check('mutant fails: ' + name, caught);
}
console.log(failures ? failures + ' failed' : 'all passed');
process.exit(failures ? 1 : 0);
