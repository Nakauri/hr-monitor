#!/usr/bin/env node
// Guards: a week or month report that miscounts what was recorded (2026-12-21 review of the report): today's hours not
// lived yet counted as missed, the hour the clocks skip printed as a gap, one overnight gap counted as two and cut
// short, a cover that lists every short day without end or year. Synthetic days only.
// Files: range-report.js. Each mutant must fail. Runtime: under 1 s.
// Run: node scripts/range-report-build.test.cjs   (exit 0 = OK)
process.env.TZ = 'America/Denver'; // Clocks go forward 2026-03-08 at 02:00.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'range-report.js'), 'utf8').replace(/\r\n/g, '\n');
function load(src) {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return ctx.RangeReport;
}
let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? 'OK    ' : 'FAIL  ') + name + (detail && !ok ? '  ' + detail : ''));
  if (!ok) failures++;
}
// A day at 70 bpm in the given minutes [from, to), nothing elsewhere.
function day(...spans) {
  const m = new Float32Array(1440).fill(NaN), v = new Float32Array(1440).fill(NaN);
  for (const [a, b] of spans) for (let i = a; i < b; i++) { m[i] = 70; v[i] = 40; }
  return { m, v, rises: [] };
}
const plain = (html) => html.replace(/<[^>]+>/g, '');

function run(R) {
  const rep = (days, dates, now, wins) => R.make({ day: (iso) => days[iso] || null }).build(dates, wins || [[0, 1440]], now ? { now } : undefined);

  // Today, recorded 00:00 to 10:00, read at 10:00: ten hours of ten, no gap after now.
  let r = rep({ '2026-12-21': day([0, 600]) }, ['2026-12-21'], { iso: '2026-12-21', min: 600 });
  check('today counts only the hours lived', r.sum.of === 600 && r.sum.rec === 600 && /^Recorded 10 h of 10 h \(100%\)\. 0 gaps/.test(plain(r.cover)), plain(r.cover));

  // The day the clocks go forward has 23 hours and no gap where the hour was skipped.
  r = rep({ '2026-03-08': day([0, 120], [180, 1440]) }, ['2026-03-08']);
  check('the skipped hour is neither recorded nor missed', r.sum.of === 1380 && /^Recorded 23 h of 23 h \(100%\)\. 0 gaps/.test(plain(r.cover)), plain(r.cover));

  // Monday until 20:00, Tuesday from 08:00: one 12 h gap, named from day to day.
  r = rep({ '2026-12-14': day([0, 1200]), '2026-12-15': day([480, 1440]) }, ['2026-12-14', '2026-12-15']);
  check('an overnight gap is one gap, Mon 20:00 to Tue 08:00', /1 gap of 2 min or more; longest 12 h, Mon Dec 14 20:00 to Tue Dec 15 08:00/.test(plain(r.cover)), plain(r.cover));

  // Monday until 10:00, nothing Tuesday, Wednesday from 10:00: one 48 h gap.
  r = rep({ '2026-12-14': day([0, 600]), '2026-12-16': day([600, 1440]) }, ['2026-12-14', '2026-12-15', '2026-12-16']);
  check('a gap through a whole day is still one gap', /1 gap of 2 min or more; longest 48 h, Mon Dec 14 10:00 to Wed Dec 16 10:00/.test(plain(r.cover)), plain(r.cover));

  // Saturday until 22:00, Sunday (clocks forward at 02:00) from 05:00: one gap of 6 lived hours.
  r = rep({ '2026-03-07': day([0, 1320]), '2026-03-08': day([300, 1440]) }, ['2026-03-07', '2026-03-08']);
  check('a gap through the skipped hour is one gap of lived hours', /1 gap of 2 min or more; longest 6 h, Sat Mar 7 22:00 to Sun Mar 8 05:00/.test(plain(r.cover)), plain(r.cover));

  // Hours 06:00 to 06:00: Monday until 22:00, Tuesday from 10:00 is one 12 h gap.
  r = rep({ '2026-12-14': day([360, 1320]), '2026-12-15': day([600, 1440]), '2026-12-16': day([0, 360]) }, ['2026-12-14', '2026-12-15'], null, [[360, 360]]);
  check('a day that starts at 06:00 joins its overnight gap too', /1 gap of 2 min or more; longest 12 h, Mon Dec 14 22:00 to Tue Dec 15 10:00/.test(plain(r.cover)), plain(r.cover));

  // Ten short days across New Year: the longest gap names Monday; six more named with their year, then a count.
  const dates = [], days = {};
  for (let i = 0; i < 10; i++) { const d = R.isoAdd('2026-12-28', i); dates.push(d); days[d] = day([0, 300], [900, 960]); }
  r = rep(days, dates);
  const c = plain(r.cover);
  check('the short-day list stops at six and names the year', /recorded on Tue Dec 29, 2026, .*, Sun Jan 3, 2027 and 3 more\./.test(c), c);
}

run(load(SRC));

const MUTANTS = [
  ['hours after now counted', 'return !!now && (day > now.iso || (day === now.iso && mm >= now.min));', 'return false;'],
  ['the skipped hour counted', 'if (s >= 0 && mm >= s * 60 && mm < s * 60 + 60) return true;', ''],
  ['overnight gaps split', 'if (b === dayEnd && dayEnd >= 1440 && i + 1 < V.length) carry = x;', ''],
  ['a skipped hour splits a gap', 'if (skip) gaps.splice(', 'if (false) gaps.splice('],
  ['only midnight days join', 'd.S[0][0] === carry.end - 1440', 'd.S[0][0] === 0'],
  ['every short day listed', 'short.slice(0, 6).map(dayName)', 'short.map(dayName)'],
];
if (!failures) {
  for (const [name, from, to] of MUTANTS) {
    if (SRC.split(from).length !== 2) { console.log('FAIL  mutant anchor missing: ' + name); failures++; continue; }
    const before = failures;
    const log = console.log;
    console.log = () => {};
    try { run(load(SRC.replace(from, to))); } catch (e) { failures++; }
    console.log = log;
    const caught = failures > before;
    failures = before;
    check('mutant fails: ' + name, caught);
  }
}
console.log(failures ? failures + ' failed' : 'All range report build checks passed');
process.exit(failures ? 1 : 0);
