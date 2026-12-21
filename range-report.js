// The Week, Month and Custom report for a doctor: pages for any picked days and hours. hrv_viewer.html loads it.
// RangeReport.make({ day }) -> { build(dates, wins) }. day(iso): { m, v, rises } on the wall clock, 1440 minutes, or null.
// wins: [[from, to]] in minutes; to <= from runs into the next morning. Checks: scripts/range-report.mjs.
(function (root) {
  'use strict';
  const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const dt = (iso) => new Date(iso + 'T12:00:00Z');
  const isoAdd = (iso, n) => new Date(dt(iso).getTime() + n * 864e5).toISOString().slice(0, 10);
  const dowFull = (iso) => DOW[dt(iso).getUTCDay()];
  const dow3 = (iso) => dowFull(iso).slice(0, 3);
  const monFull = (iso) => MON[dt(iso).getUTCMonth()];
  const mon3 = (iso) => monFull(iso).slice(0, 3);
  const dnum = (iso) => dt(iso).getUTCDate();
  const year = (iso) => iso.slice(0, 4);
  const day3 = (iso) => dow3(iso) + ' ' + mon3(iso) + ' ' + dnum(iso);
  const pad = (n) => String(n).padStart(2, '0');
  const clk = (m) => { const x = ((Math.round(m) % 1440) + 1440) % 1440; return pad(Math.floor(x / 60)) + ':' + pad(x % 60); };
  // The end of a span: midnight that ends a day reads 24:00.
  const clkEnd = (m) => (m === 1440 ? '24:00' : clk(m));
  const dur = (m) => { m = Math.round(m); const h = Math.floor(m / 60), r = m % 60; return h && r ? h + ' h ' + r + ' min' : h ? h + ' h' : r + ' min'; };
  const durShort = (m) => (m === 0 ? 'none' : dur(m));
  const hours = (m) => (m < 600 ? dur(m) : Math.round(m / 60) + ' h');
  const zone = (v) => (v < 70 ? 1 : v < 90 ? 2 : v < 110 ? 3 : v < 130 ? 4 : 5);
  const ZC = ['', '#2b6cb0', '#4f7f1a', '#9a7400', '#c2571a', '#c0262d'];
  // Hour grid fills: each zone hue mixed toward white by its own weight, so cells darken as HR rises and keep their order in greyscale.
  const mix = (hex, w) => { const n = parseInt(hex.slice(1), 16); const c = [n >> 16, (n >> 8) & 255, n & 255].map((x) => Math.round(x + (255 - x) * w)); return '#' + c.map((x) => x.toString(16).padStart(2, '0')).join(''); };
  const ZW = [0, 0.86, 0.68, 0.5, 0.3, 0.1];
  const ZT = ZC.map((c, i) => (c ? mix(c, ZW[i]) : ''));
  const RANGE = '#767676', ABOVE = '#474747', BAND = '#eeeeee', LINE = 100, HATCH = 'url(#rr-hatch)';
  // An hour cell needs this many picked minutes, and a third of them recorded.
  const HOUR_MIN = 10;
  const med = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const quart = (s, f) => s[Math.min(s.length - 1, Math.floor(s.length * f))];
  const note = (t) => '<span class="dim" style="font-weight:400;font-size:7pt">' + t + '</span>';
  const sec = (t, n) => '<h2 class="sec"><span>' + t + '</span>' + (n ? note(n) : '') + '</h2>';
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const svg = (w, h, inner, extra) => '<svg width="' + w + '" height="' + h + '"' + (extra || '') + ' aria-hidden="true">' + inner + '</svg>';
  // The hatch every chart points at, printed once on each page so a page drawn on its own still finds it.
  const HATCH_DEFS = '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><pattern id="rr-hatch" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="4" stroke="#9a9a9a" stroke-width="1"/></pattern></defs></svg>';

  // Picked hours as spans on one day's clock, merged; a span past 24:00 runs into the next morning.
  function spansOf(wins) {
    const s = wins.map(([a, b]) => (b > a ? [a, b] : [a, b + 1440])).sort((x, y) => x[0] - y[0]);
    const out = [];
    for (const w of s) { const l = out[out.length - 1]; if (l && w[0] <= l[1]) l[1] = Math.max(l[1], w[1]); else out.push([...w]); }
    return out;
  }
  const allDay = (S) => S.length === 1 && S[0][0] === 0 && S[0][1] === 1440;
  function hoursText(S) {
    const t = S.map(([a, b]) => clk(a) + ' to ' + clkEnd(b));
    return t.length > 1 ? t.slice(0, -1).join(', ') + ' and ' + t[t.length - 1] : t[0];
  }
  function stretches(dates) {
    const out = [];
    for (const d of dates) { const l = out[out.length - 1]; if (l && isoAdd(l[l.length - 1], 1) === d) l.push(d); else out.push([d]); }
    return out;
  }
  function spanText(a, b, longMonth) {
    const M = longMonth ? monFull : mon3;
    if (a === b) return M(a) + ' ' + dnum(a) + ', ' + year(a);
    if (year(a) !== year(b)) return M(a) + ' ' + dnum(a) + ', ' + year(a) + ' to ' + M(b) + ' ' + dnum(b) + ', ' + year(b);
    if (a.slice(0, 7) === b.slice(0, 7)) return M(a) + ' ' + dnum(a) + ' to ' + dnum(b) + ', ' + year(a);
    return M(a) + ' ' + dnum(a) + ' to ' + M(b) + ' ' + dnum(b) + ', ' + year(a);
  }

  // The hour a day skips when the clocks go forward, read from the local clock; -1 on other days.
  const skipMemo = new Map();
  function skipHour(iso) {
    if (skipMemo.has(iso)) return skipMemo.get(iso);
    const [y, mo, d] = iso.split('-').map(Number);
    let h = -1;
    for (let k = 0; k < 24 && h < 0; k++) if (new Date(y, mo - 1, d, k).getHours() !== k) h = k;
    skipMemo.set(iso, h);
    return h;
  }
  // Minutes that never happen on a day's clock: the skipped hour, and anything after now.
  function goneFn(iso, now) {
    const n1 = isoAdd(iso, 1), s0 = skipHour(iso), s1 = skipHour(n1);
    return (m) => {
      const day = m < 1440 ? iso : n1, mm = m < 1440 ? m : m - 1440, s = m < 1440 ? s0 : s1;
      if (s >= 0 && mm >= s * 60 && mm < s * 60 + 60) return true;
      return !!now && (day > now.iso || (day === now.iso && mm >= now.min));
    };
  }

  function make(src) {
    // One day's figures from only the minutes in its spans. Minutes past 24:00 belong to the next morning.
    function view(iso, picked, now) {
      const d0 = src.day(iso), d1 = src.day(isoAdd(iso, 1)), gone = goneFn(iso, now);
      const at = (arr0, arr1, m) => (m < 1440 ? (arr0 ? arr0[m] : null) : (arr1 ? arr1[m - 1440] : null));
      const hrAt = (m) => { const v = at(d0 && d0.m, d1 && d1.m, m); return v == null || v !== v ? null : v; };
      const rvAt = (m) => { const v = at(d0 && d0.v, d1 && d1.v, m); return v == null || v !== v ? null : v; };
      const S = [];
      for (const [a, b] of picked) {
        let open = null;
        for (let m = a; m <= b; m++) {
          if (m < b && !gone(m)) { if (open == null) open = m; continue; }
          if (open != null) S.push([open, m]);
          open = null;
        }
      }
      let maskMin = 0, lo = null, hi = null;
      const hrs = [], rvs = [], gaps = [], five = new Map(), hourly = new Map();
      for (const [a, b] of S) {
        maskMin += b - a;
        let run = null;
        for (let m = a; m < b; m++) {
          const v = hrAt(m);
          if (v == null) { if (run == null) run = m; continue; }
          if (run != null && m - run >= 2) gaps.push([run, m]);
          run = null;
          hrs.push(v);
          const r = rvAt(m);
          if (r != null) rvs.push(r);
          if (!lo || v < lo.v) lo = { v, m };
          if (!hi || v > hi.v) hi = { v, m };
        }
        if (run != null && b - run >= 2) gaps.push([run, b]);
        for (let m = a; m < b; m++) {
          const f = Math.floor(m / 5), h = Math.floor(m / 60), v = hrAt(m);
          let o = five.get(f); if (!o) five.set(f, (o = [])); if (v != null) o.push(v);
          let q = hourly.get(h); if (!q) hourly.set(h, (q = { all: 0, v: [], above: 0 })); q.all++; if (v != null) { q.v.push(v); if (v > 100) q.above++; }
        }
      }
      // A gap broken only by the hour the clock skips is one gap; its length counts lived minutes.
      for (let i = gaps.length - 1; i > 0; i--) {
        const p = gaps[i - 1], q = gaps[i];
        let skip = p[1] < q[0];
        for (let m = p[1]; skip && m < q[0]; m++) skip = gone(m);
        if (skip) gaps.splice(i - 1, 2, [p[0], q[1], (p[2] || p[1] - p[0]) + (q[2] || q[1] - q[0])]);
      }
      const fiveOut = new Map();
      for (const [f, a] of five) fiveOut.set(f, a.length >= 3 ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10) / 10 : null);
      // An hour cell needs a third of its picked minutes recorded: 20 of 60 when the whole hour is picked.
      const hourOut = new Map(), aboveByHour = new Map();
      for (const [h, q] of hourly) {
        aboveByHour.set(h, q.above);
        if (q.all < HOUR_MIN) continue;
        hourOut.set(h, q.v.length && q.v.length >= q.all / 3 ? { hr: Math.round(med(q.v)), n: q.v.length } : null);
      }
      const inS = (m) => S.some(([a, b]) => m >= a && m < b);
      const rises = [];
      if (d0) for (const r of d0.rises) if (inS(r.at)) rises.push(r);
      if (d1) for (const r of d1.rises) if (inS(r.at + 1440)) rises.push(Object.assign({}, r, { at: r.at + 1440 }));
      return {
        date: iso, S, maskMin, recordedMin: hrs.length, hrs, rises, gaps, five: fiveOut, hourly: hourOut, aboveByHour, inS,
        lowest: lo && { bpm: Math.round(lo.v), at: lo.m }, highest: hi && { bpm: Math.round(hi.v), at: hi.m },
        typical: hrs.length ? Math.round(med(hrs)) : null, above100: hrs.filter((x) => x > 100).length,
        hrv: rvs.length ? Math.round(med(rvs)) : null,
      };
    }
    // A minute of a day's row on paper: past 24:00 it names the next day.
    const when = (d, m) => (m >= 1440 ? day3(isoAdd(d.date, 1)) : day3(d.date)) + ' ' + clk(m);
    const whenShort = (d, m) => (m >= 1440 ? dow3(isoAdd(d.date, 1)) + ' ' : '') + clk(m);

    function build(dates, wins, o) {
      const S = spansOf(wins), whole = allDay(S), lo = S[0][0], hi = S[S.length - 1][1], n = dates.length;
      const picked = new Set(dates);
      // A morning the day before already reached past midnight is counted there, never twice.
      const reach = Math.max(0, hi - 1440);
      const now = o && o.now;
      const V = dates.map((iso) => {
        if (!reach || !picked.has(isoAdd(iso, -1))) return view(iso, S, now);
        const cut = S.map(([a, b]) => [Math.max(a, reach), b]).filter(([a, b]) => b > a);
        return view(iso, cut, now);
      });
      const has = V.filter((d) => d.recordedMin);
      const half = (d) => d.recordedMin < d.maskMin / 2;
      const ht = hoursText(S);
      const ticks = (fn) => { const span = (hi - lo) / 60, step = span <= 6 ? 60 : span <= 12 ? 120 : 180; let out = ''; for (let m = Math.ceil(lo / step) * step; m <= hi; m += step) out += fn(m); return out; };
      const tickText = (m) => (m === 1440 && whole ? '24:00' : clk(m));
      const hourList = []; for (let h = Math.floor(lo / 60); h < Math.ceil(hi / 60); h++) hourList.push(h);
      const hourOn = (h) => V.some((d) => d.hourly.has(h));
      const all = [].concat(...V.map((d) => d.hrs)).sort((a, b) => a - b);
      const USUAL = all.length ? { p25: Math.round(quart(all, 0.25)), p75: Math.round(quart(all, 0.75)) } : { p25: 0, p75: 0 };

      const sum = {
        rec: V.reduce((a, d) => a + d.recordedMin, 0), of: V.reduce((a, d) => a + d.maskMin, 0),
        lo: has.reduce((a, d) => (d.lowest.bpm < a.bpm ? { bpm: d.lowest.bpm, iso: d.date } : a), { bpm: 999 }),
        hi: has.reduce((a, d) => (d.highest.bpm > a.bpm ? { bpm: d.highest.bpm, iso: d.date } : a), { bpm: 0 }),
        above: V.reduce((a, d) => a + d.above100, 0), typ: med(has.map((d) => d.typical)), rises: V.reduce((a, d) => a + d.rises.length, 0),
        hrv: med(has.map((d) => d.hrv).filter((x) => x != null)),
      };
      if (sum.typ != null) sum.typ = Math.round(sum.typ);
      if (sum.hrv != null) sum.hrv = Math.round(sum.hrv);

      // Cover: how much was recorded, the longest gap, short days, and what the figures cover.
      // A gap that runs through midnight into the next picked day is one gap, measured from day to day.
      const gapsAll = [];
      let carry = null;
      V.forEach((d, i) => {
        const g = d.gaps.slice(), dayEnd = d.S.length ? d.S[d.S.length - 1][1] : -1;
        if (carry && g.length && d.S.length && g[0][0] === d.S[0][0] && d.S[0][0] === carry.end - 1440 && isoAdd(carry.d.date, carry.days) === d.date) {
          const [a, b, len] = g.shift();
          carry.b = carry.days * 1440 + b; carry.len += len || b - a;
          if (b === dayEnd && g.length === 0) { carry.days++; carry.end = dayEnd; return; }
          carry = null;
        } else carry = null;
        for (const [a, b, len] of g) {
          const x = { d, a, b, len: len || b - a, days: 1, end: dayEnd };
          gapsAll.push(x);
          if (b === dayEnd && dayEnd >= 1440 && i + 1 < V.length) carry = x;
        }
      });
      gapsAll.sort((x, y) => y.len - x.len);
      const L = gapsAll[0];
      const endText = (g) => (g.b === 1440 ? '24:00' : g.b > 1440 ? when({ date: isoAdd(g.d.date, Math.floor((g.b - 1) / 1440)) }, ((g.b - 1) % 1440) + 1) : clk(g.b));
      let cover = '<b>Recorded ' + dur(sum.rec) + ' of ' + dur(sum.of) + ' (' + (sum.of ? Math.round((sum.rec / sum.of) * 100) : 0) + '%).</b> ' + plural(gapsAll.length, 'gap') + ' of 2 min or more';
      if (L) cover += '; longest ' + dur(L.len) + ', ' + when(L.d, L.a) + ' to ' + endText(L);
      const short = V.filter((d) => d.maskMin && half(d) && (!L || d !== L.d));
      const manyYears = dates[0].slice(0, 4) !== dates[n - 1].slice(0, 4);
      const dayName = (d) => day3(d.date) + (manyYears ? ', ' + year(d.date) : '');
      if (short.length) cover += ' · ' + (whole ? 'under 12 h' : 'under half the hours') + ' recorded on ' + short.slice(0, 6).map(dayName).join(', ') + (short.length > 6 ? ' and ' + (short.length - 6) + ' more' : '');
      cover += whole ? '. Every figure covers the whole day, asleep and awake.'
        : '. Only ' + ht + ' of each day' + (hi > 1440 ? ', running into the next morning,' : '') + (S.length > 1 ? ' are' : ' is') + ' in this report, so every figure covers those hours.';

      const runs = stretches(dates), one = runs.length === 1, a = dates[0], b = dates[n - 1];
      const title = one ? spanText(a, b, true) : plural(n, 'day') + ' between ' + spanText(a, b, true).replace(' to ', ' and ');
      const whenLine = one ? (n <= 7 && n > 1 ? dowFull(a) + ' to ' + dowFull(b) : n === 1 ? dowFull(a) : plural(n, 'day'))
        : runs.slice(0, 4).map((r) => (r.length === 1 ? mon3(r[0]) + ' ' + dnum(r[0]) : mon3(r[0]) + ' ' + dnum(r[0]) + ' to ' + (r[0].slice(0, 7) === r[r.length - 1].slice(0, 7) ? dnum(r[r.length - 1]) : mon3(r[r.length - 1]) + ' ' + dnum(r[r.length - 1])))).join(', ') + (runs.length > 4 ? ' and ' + (runs.length - 4) + ' more' : '');
      const spanLine = whenLine + ' · typical ' + (sum.typ == null ? 'none' : sum.typ) + ' bpm · ' + dur(sum.above) + ' above 100 · ' + plural(sum.rises, 'sudden rise');

      const keyLine = '<span class="k"><svg width="18" height="8" aria-hidden="true"><line x1="0" y1="4" x2="18" y2="4" stroke="#474747" stroke-dasharray="3 2"/></svg><span><b>100 bpm</b> line</span></span>';
      const keyHatch = '<span class="k"><svg width="16" height="10" aria-hidden="true"><rect width="16" height="10" fill="' + HATCH + '" stroke="#e3e3e3"/></svg><span><b>No reading</b></span></span>';
      const keyUsual = '<span class="k"><svg width="16" height="10" aria-hidden="true"><rect width="16" height="10" fill="' + BAND + '"/></svg><span><b>Usual</b> ' + USUAL.p25 + ' to ' + USUAL.p75 + ', the middle half</span></span>';
      const keyRise = '<span class="k"><svg width="10" height="12" aria-hidden="true"><line x1="5" y1="1" x2="5" y2="11" stroke="#111" stroke-width="1.6"/></svg><span><b>Sudden rise</b> starts</span></span>';
      const legendZones = (label, fills, tall) => '<div class="zones"><b>' + (label || 'HR, bpm') + '</b>' + [['under 70', 1], ['70 to 89', 2], ['90 to 109', 3], ['110 to 129', 4], ['130 and over', 5]].map(([t, i]) => '<span><span class="zsw" style="background:' + (fills || ZC)[i] + (tall ? ';height:9px;width:12px;vertical-align:-1px' : '') + '"></span>' + t + '</span>').join('') + '</div>';
      const hoursNote = whole ? '00:00 to 24:00' : ht;

      // A trace for each day: one small chart per day, so a long list can run onto the next page.
      function traces() {
        const X0 = 70, CW = 456, RH = 40, Y0 = 2, top = 40, bot = 150;
        const yv = (v) => Y0 + RH - ((Math.max(top, Math.min(bot, v)) - top) / (bot - top)) * RH;
        const xm = (m) => X0 + ((m - lo) / (hi - lo)) * CW;
        const rows = V.map((d) => {
          const iso = d.date;
          let s = '<text class="rowlab" x="0" y="' + (Y0 + 14) + '">' + dow3(iso) + '</text><text class="rowsub" x="0" y="' + (Y0 + 26) + '">' + mon3(iso) + ' ' + dnum(iso) + '</text>';
          if (half(d) && d.recordedMin) s += '<text class="rowsub" x="0" y="' + (Y0 + 38) + '">' + dur(d.recordedMin) + '</text><text class="rowsub" x="0" y="' + (Y0 + 48) + '">recorded</text>';
          for (const [a, b] of d.S) {
            s += '<rect x="' + xm(a) + '" y="' + yv(USUAL.p75) + '" width="' + (xm(b) - xm(a)) + '" height="' + (yv(USUAL.p25) - yv(USUAL.p75)) + '" fill="' + BAND + '"/>';
            s += '<rect x="' + xm(a) + '" y="' + Y0 + '" width="' + (xm(b) - xm(a)) + '" height="' + RH + '" fill="none" stroke="#e3e3e3"/>';
            s += '<line x1="' + xm(a) + '" x2="' + xm(b) + '" y1="' + yv(LINE) + '" y2="' + yv(LINE) + '" stroke="#474747" stroke-dasharray="3 2" stroke-width=".8"/>';
          }
          for (const [a, b] of d.gaps) if (b - a >= 10) s += '<rect x="' + xm(a) + '" y="' + Y0 + '" width="' + (xm(b) - xm(a)) + '" height="' + RH + '" fill="' + HATCH + '"/>';
          for (const [f, v] of d.five) {
            const p = d.five.get(f - 1);
            // Two windows never join across minutes that were not picked.
            if (v == null || p == null || !d.inS(f * 5 - 1) || !d.inS(f * 5)) continue;
            s += '<line x1="' + xm((f - 1) * 5 + 2.5) + '" y1="' + yv(p) + '" x2="' + xm(f * 5 + 2.5) + '" y2="' + yv(v) + '" stroke="' + ZC[zone((p + v) / 2)] + '" stroke-width="1.3" stroke-linecap="round"/>';
          }
          for (const r of d.rises) s += '<line x1="' + xm(r.at) + '" x2="' + xm(r.at) + '" y1="' + (Y0 + RH + 2) + '" y2="' + (Y0 + RH + 10) + '" stroke="#111" stroke-width="1.6"/>';
          const nx = X0 + CW + 14;
          if (!d.recordedMin) s += '<text class="num-d" x="' + nx + '" y="' + (Y0 + 12) + '">nothing recorded</text>';
          else {
            s += '<text class="num-b" x="' + nx + '" y="' + (Y0 + 12) + '">typical ' + d.typical + '<tspan class="num-d" dx="6" style="font-weight:400">high ' + d.highest.bpm + ' at ' + whenShort(d, d.highest.at) + '</tspan></text>';
            s += '<text class="num-d" x="' + nx + '" y="' + (Y0 + 25) + '">' + (d.above100 ? dur(d.above100) + ' above 100' : 'never above 100') + '</text>';
            s += '<text class="num-d" x="' + nx + '" y="' + (Y0 + 38) + '">' + (d.rises.length ? plural(d.rises.length, 'sudden rise') : 'no sudden rises') + '</text>';
          }
          return svg(688, 56, s);
        }).join('');
        const axis = svg(688, 12, ticks((m) => '<text class="ax" x="' + xm(m) + '" y="9" text-anchor="middle">' + tickText(m) + '</text>'));
        return sec('Each day', 'HR, 5 min average, ' + hoursNote) + '<div class="chart rows">' + rows + '</div><div class="chart">' + axis + '</div><div class="legend">' + legendZones() + keyLine + keyUsual + keyHatch + keyRise + '</div>';
      }

      // Each hour across the picked days: lowest to highest, typical, rises and time above 100.
      function hoursChart() {
        const hs = hourList.filter(hourOn), h0 = hourList[0], nH = hourList.length;
        const X0 = 34, CW = 640, CH = 120, top = 50, bot = 140, bw = CW / nH, w = Math.min(bw - 8, 22);
        const xh = (h) => X0 + ((h - h0) / nH) * CW, xc = (h) => xh(h) + bw / 2;
        const yv = (v) => 12 + CH - ((Math.max(top, Math.min(bot, v)) - top) / (bot - top)) * CH;
        let s = '<text class="ax" x="' + (X0 + 4) + '" y="8">bpm</text>';
        s += '<rect x="' + X0 + '" y="' + yv(USUAL.p75) + '" width="' + CW + '" height="' + (yv(USUAL.p25) - yv(USUAL.p75)) + '" fill="' + BAND + '"/>';
        for (let v = 60; v <= 140; v += 20) s += '<line x1="' + X0 + '" x2="' + (X0 + CW) + '" y1="' + yv(v) + '" y2="' + yv(v) + '" stroke="#e3e3e3"/><text class="ax" x="' + (X0 - 6) + '" y="' + (yv(v) + 3) + '" text-anchor="end">' + v + '</text>';
        s += '<line x1="' + X0 + '" x2="' + (X0 + CW) + '" y1="' + yv(LINE) + '" y2="' + yv(LINE) + '" stroke="#474747" stroke-dasharray="3 2" stroke-width=".8"/>';
        const byHour = new Map();
        for (const h of hs) {
          const hr = V.map((d) => d.hourly.get(h)).filter(Boolean).map((v) => v.hr).sort((x, y) => x - y);
          if (hr.length) byHour.set(h, { lo: hr[0], hi: hr[hr.length - 1], med: Math.round(med(hr)) });
        }
        // Minutes above 100 count every picked minute, an hour cell or not.
        const above = new Map();
        for (const h of hourList) { const t = V.reduce((x, d) => x + (d.aboveByHour.get(h) || 0), 0); if (t) above.set(h, t); }
        for (const [h, q] of byHour) s += '<rect x="' + (xc(h) - 3) + '" y="' + yv(q.hi) + '" width="6" height="' + Math.max(1, yv(q.lo) - yv(q.hi)) + '" rx="2" fill="' + RANGE + '"/>';
        for (const [h, q] of byHour) s += '<rect x="' + (xc(h) - w / 2) + '" y="' + (yv(q.med) - 2) + '" width="' + w + '" height="4" fill="' + ZC[zone(q.med)] + '" stroke="#fff" stroke-width="1"/>';
        const ry = CH + 22, xm = (m) => X0 + ((m / 60 - h0) / nH) * CW;
        for (const d of V) for (const r of d.rises) s += '<line x1="' + xm(r.at) + '" x2="' + xm(r.at) + '" y1="' + ry + '" y2="' + (ry + 9) + '" stroke="#111" stroke-width="1.6"/>';
        s += '<text class="ax" x="' + (X0 - 6) + '" y="' + (ry + 8) + '" text-anchor="end">rises</text>';
        const maxA = Math.max(60, ...above.values()), BH = 40, by = ry + 30;
        for (const [h, t] of above) {
          const hh = (t / maxA) * BH;
          s += '<rect x="' + (xc(h) - w / 2) + '" y="' + (by + BH - hh) + '" width="' + w + '" height="' + hh + '" rx="2" fill="' + ABOVE + '"/><text class="ax" x="' + xc(h) + '" y="' + (by + BH - hh - 3) + '" text-anchor="middle">' + t + '</text>';
        }
        s += '<line x1="' + X0 + '" x2="' + (X0 + CW) + '" y1="' + (by + BH) + '" y2="' + (by + BH) + '" stroke="#bdbdbd"/><text class="ax" x="' + (X0 - 6) + '" y="' + (by + BH) + '" text-anchor="end">min</text>';
        s += ticks((m) => '<text class="ax" x="' + xm(m) + '" y="' + (by + BH + 12) + '" text-anchor="middle">' + tickText(m) + '</text>');
        const chart = '<div class="chart">' + svg(688, by + BH + 16, s) + '</div>';
        const legend = '<div class="legend">' + legendZones() + '<span class="k"><svg width="16" height="10" aria-hidden="true"><rect x="5" y="0" width="6" height="10" rx="2" fill="' + RANGE + '"/></svg><span><b>Lowest to highest</b> hour</span></span><span class="k"><svg width="16" height="10" aria-hidden="true"><rect y="3" width="16" height="4" fill="#4f7f1a"/></svg><span><b>Typical</b> of the ' + plural(n, 'day') + '</span></span>' + keyRise + '<span class="k"><svg width="12" height="12" aria-hidden="true"><rect y="4" width="12" height="8" rx="2" fill="' + ABOVE + '"/></svg><span><b>Minutes above 100</b></span></span>' + keyLine + keyUsual + '</div>';
        return sec('By hour of the day', 'each hour on the ' + plural(n, 'day') + '; typical is the median; time above 100 added up') + chart + legend;
      }

      // A bar for each day: lowest to highest, typical, hours above 100 and rises.
      function bars() {
        const X0 = 34, CW = 650, CH = 170, top = 40, bot = 150, col = CW / n;
        const yv = (v) => 6 + CH - ((Math.max(top, Math.min(bot, v)) - top) / (bot - top)) * CH;
        const xc = (i) => X0 + i * col + col / 2;
        let s = '<rect x="' + X0 + '" y="' + yv(USUAL.p75) + '" width="' + CW + '" height="' + (yv(USUAL.p25) - yv(USUAL.p75)) + '" fill="' + BAND + '"/>';
        for (let v = 40; v <= 140; v += 20) s += '<line x1="' + X0 + '" x2="' + (X0 + CW) + '" y1="' + yv(v) + '" y2="' + yv(v) + '" stroke="#e3e3e3"/><text class="ax" x="' + (X0 - 6) + '" y="' + (yv(v) + 3) + '" text-anchor="end">' + v + '</text>';
        s += '<text class="ax" x="' + (X0 - 6) + '" y="0" text-anchor="end">bpm</text>';
        s += '<line x1="' + X0 + '" x2="' + (X0 + CW) + '" y1="' + yv(LINE) + '" y2="' + yv(LINE) + '" stroke="#474747" stroke-dasharray="3 2" stroke-width=".8"/>';
        const maxA = Math.max(60, ...V.map((d) => d.above100)), BH = 44, by = CH + 26, ry = by + BH + 20;
        // Long reports label every other day, so day numbers never touch.
        const every = Math.max(1, Math.ceil(16 / col)), bw = Math.min(7, col * 0.5), aw = Math.min(12, col * 0.8), cr = Math.min(4.5, col * 0.4);
        V.forEach((d, i) => {
          const wd = dt(d.date).getUTCDay(), first = i === 0 || dnum(d.date) === 1, lab = first ? mon3(d.date) + ' ' + dnum(d.date) : dnum(d.date);
          if (first || i % every === 0) s += '<text class="' + (wd === 1 ? 'ax-b' : 'ax') + '" x="' + xc(i) + '" y="' + (by + BH + 12) + '" text-anchor="middle">' + lab + '</text>';
          if (!d.recordedMin) return;
          const sh = half(d);
          s += '<rect x="' + (xc(i) - bw / 2) + '" y="' + yv(d.highest.bpm) + '" width="' + bw + '" height="' + Math.max(1, yv(d.lowest.bpm) - yv(d.highest.bpm)) + '" rx="' + bw / 2 + '" fill="' + (sh ? '#fff' : RANGE) + '" stroke="' + RANGE + '" stroke-width="' + (sh ? 1 : 0) + '"/>';
          s += '<circle cx="' + xc(i) + '" cy="' + yv(d.typical) + '" r="' + cr + '" fill="' + ZC[zone(d.typical)] + '" stroke="#fff" stroke-width="' + (cr < 3 ? 0.75 : 1.5) + '"/>';
          const hh = Math.max(d.above100 ? 1.5 : 0, (d.above100 / maxA) * BH);
          if (hh) s += '<rect x="' + (xc(i) - aw / 2) + '" y="' + (by + BH - hh) + '" width="' + aw + '" height="' + hh + '" rx="2" fill="' + ABOVE + '"/>';
          if (every === 1) s += '<text class="ax" x="' + xc(i) + '" y="' + (by + BH - hh - 3) + '" text-anchor="middle">' + (d.above100 / 60).toFixed(1) + '</text>';
          if (every === 1 || d.rises.length) s += '<text class="ax" x="' + xc(i) + '" y="' + (ry + 8) + '" text-anchor="middle">' + d.rises.length + '</text>';
        });
        s += '<line x1="' + X0 + '" x2="' + (X0 + CW) + '" y1="' + (by + BH) + '" y2="' + (by + BH) + '" stroke="#bdbdbd"/><text class="ax" x="' + (X0 - 6) + '" y="' + (by + BH) + '" text-anchor="end">h</text>';
        s += '<text class="ax" x="' + (X0 - 6) + '" y="' + (ry + 8) + '" text-anchor="end">rises</text>';
        const chart = '<div class="chart">' + svg(688, ry + 14, s, ' viewBox="0 -10 688 ' + (ry + 24) + '"') + '</div>';
        const legend = '<div class="legend">' + legendZones() + '<span class="k"><svg width="10" height="14" aria-hidden="true"><rect x="2" width="6" height="14" rx="3" fill="' + RANGE + '"/></svg><span><b>Lowest to highest</b></span></span><span class="k"><svg width="10" height="10" aria-hidden="true"><circle cx="5" cy="5" r="4" fill="#4f7f1a"/></svg><span><b>Typical</b></span></span><span class="k"><svg width="12" height="12" aria-hidden="true"><rect x="3" y="2" width="6" height="10" rx="3" fill="#fff" stroke="' + RANGE + '"/></svg><span><b>' + (whole ? 'Under 12 h' : 'Under half') + '</b> recorded</span></span><span class="k"><svg width="12" height="12" aria-hidden="true"><rect y="4" width="12" height="8" rx="2" fill="' + ABOVE + '"/></svg><span><b>Hours above 100</b></span></span>' + keyLine + keyUsual + '<span class="k"><span><b>Bold date</b>, a Monday</span></span></div>';
        return sec('Each day', (whole ? '' : ht + '; ') + 'one-minute averages, typical is the median; below, hours above 100 and sudden rises') + chart + legend;
      }

      // Hour by hour: one row per day, so a long list can run onto the next page; the all-days row goes last.
      function grid() {
        const X0 = 64, nH = hourList.length, cw = Math.min(48, 624 / nH), rh = 15, h0 = hourList[0];
        const xh = (h) => X0 + (h - h0) * cw;
        const head = svg(688, 14, ticks((m) => '<text class="ax" x="' + xh(m / 60) + '" y="9">' + tickText(m) + '</text>'));
        const rows = V.map((d, r) => {
          const wd = dt(d.date).getUTCDay();
          let s = r && wd === 1 ? '<line x1="0" x2="' + (X0 + nH * cw) + '" y1="0.5" y2="0.5" stroke="#bdbdbd"/>' : '';
          s += '<text class="' + (wd === 0 || wd === 6 ? 'rowsub' : 'rowlab') + '" x="0" y="12" style="font-size:7.5pt">' + dow3(d.date) + ' ' + dnum(d.date) + '</text>';
          for (const h of hourList) {
            if (!d.hourly.has(h)) continue;
            const q = d.hourly.get(h);
            s += '<rect x="' + xh(h) + '" y="1" width="' + (cw - 1) + '" height="' + (rh - 1) + '" fill="' + (q ? ZT[zone(q.hr)] : HATCH) + '"/>';
          }
          const per = new Map();
          for (const z of d.rises) { const h = Math.floor(z.at / 60); per.set(h, (per.get(h) || 0) + 1); }
          for (const [h, c] of per) s += c === 1 ? '<circle cx="' + (xh(h) + cw / 2 - 0.5) + '" cy="' + (1 + rh / 2 - 0.5) + '" r="2.6" fill="#111"/>' : '<text x="' + (xh(h) + cw / 2 - 0.5) + '" y="11.5" text-anchor="middle" style="font-size:7pt;font-weight:700" fill="#111">' + c + '</text>';
          return svg(688, rh, s);
        }).join('');
        let t = '<text class="rowlab" x="0" y="15" style="font-size:7.5pt">All days</text>';
        for (const h of hourList) {
          const v = V.map((d) => d.hourly.get(h)).filter(Boolean).map((q) => q.hr);
          if (!v.length) continue;
          const m = Math.round(med(v));
          t += '<rect x="' + xh(h) + '" y="4" width="' + (cw - 1) + '" height="' + (rh - 1) + '" fill="' + ZT[zone(m)] + '"/><text x="' + (xh(h) + cw / 2 - 0.5) + '" y="14" text-anchor="middle" style="font-size:7pt" fill="#111">' + m + '</text>';
        }
        const legend = '<div class="legend">' + legendZones('Hour\'s typical HR, bpm', ZT, true) + '<span class="k"><svg width="10" height="10" aria-hidden="true"><circle cx="5" cy="5" r="2.6" fill="#111"/></svg><span><b>Sudden rise</b> in that hour; a number for two or more</span></span>' + keyHatch + '<span class="k"><svg width="20" height="10" aria-hidden="true"><line x1="0" y1="5" x2="20" y2="5" stroke="#bdbdbd"/></svg><span><b>Rule</b> before each Monday</span></span><span class="k"><span><b>Grey day name</b>, weekend</span></span></div>';
        return sec('Hour by hour', hoursNote) + '<div class="chart">' + head + '</div><div class="chart rows">' + rows + '</div><div class="chart tail">' + svg(688, 22, t) + '</div>' + legend;
      }

      function dayTable() {
        const rows = V.map((d) => (!d.recordedMin
          ? '<tr><td class="k">' + day3(d.date) + '</td><td class="r num"><span class="dim">nothing recorded</span></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>'
          : '<tr><td class="k">' + day3(d.date) + '</td><td class="r num">' + dur(d.recordedMin) + '</td>'
            + '<td class="r num">' + d.lowest.bpm + ' <span class="dim">at ' + whenShort(d, d.lowest.at) + '</span></td><td class="r num">' + d.typical + '</td>'
            + '<td class="r num">' + d.highest.bpm + ' <span class="dim">at ' + whenShort(d, d.highest.at) + '</span></td><td class="r num">' + durShort(d.above100) + '</td>'
            + '<td class="r num">' + (d.rises.length || '<span class="dim">none</span>') + '</td><td class="r num">' + (d.hrv == null ? '<span class="dim">none</span>' : d.hrv + ' ms') + '</td></tr>')).join('');
        return sec('Day by day', (whole ? '' : ht + '; ') + 'typical is the median; lowest and highest are one-minute averages') + '<table class="t"><thead><tr><th>Day</th><th class="r">Recorded</th><th class="r">Lowest</th><th class="r">Typical</th><th class="r">Highest</th><th class="r">Above 100</th><th class="r">Sudden rises</th><th class="r">HRV typical</th></tr></thead><tbody>' + rows + '</tbody></table>';
      }
      function riseTable() {
        const rows = V.flatMap((d) => d.rises.map((r) => {
          const on = r.at >= 1440 ? isoAdd(d.date, 1) : d.date;
          return '<tr><td class="k">' + day3(on) + '</td><td class="num">' + clk(r.at) + '</td><td class="r num">' + r.base + '</td><td class="r num">' + r.peak + ' <span class="dim">up ' + (r.peak - r.base) + '</span></td>'
            + '<td class="r num">' + (r.backMin == null ? '<span class="dim">not within the hour</span>' : r.backMin <= 1 ? 'within a minute' : 'in ' + Math.round(r.backMin) + ' min') + '</td><td class="r num">' + (r.heldMin >= 1 ? dur(r.heldMin) : '<span class="dim">under a minute</span>') + '</td></tr>';
        })).join('');
        const body = rows || '<tr><td class="dim" colspan="6">None in these ' + (whole ? 'days' : 'hours') + '</td></tr>';
        return sec('Sudden rises', 'from a steady 4 min, up 25 or more within a minute') + '<table class="t"><thead><tr><th>Day</th><th>Starts</th><th class="r">From, bpm</th><th class="r">Peak, bpm</th><th class="r">Back within 10 bpm</th><th class="r">Held 30 bpm above start</th></tr></thead><tbody>' + body + '</tbody></table>';
      }
      function readouts() {
        const lohi = (q) => (q.iso ? q.bpm + '<span class="d">' + mon3(q.iso) + ' ' + dnum(q.iso) + '</span>' : 'none');
        return sec('Summary', plural(n, 'day') + (whole ? '' : ', ' + ht)) + '<table class="readouts sum"><thead><tr><th>Recorded</th><th>Lowest</th><th>Typical</th><th>Highest</th><th>Above 100, per day</th><th>Sudden rises</th><th>HRV typical</th></tr></thead><tbody><tr>'
          + '<td>' + hours(sum.rec) + '<span class="d">of ' + hours(sum.of) + '</span></td><td>' + lohi(sum.lo) + '</td><td>' + (sum.typ == null ? 'none' : sum.typ) + '<span class="d">bpm</span></td>'
          + '<td>' + lohi(sum.hi) + '</td><td>' + dur(has.length ? sum.above / has.length : 0) + '</td><td>' + sum.rises + '</td><td>' + (sum.hrv == null ? 'none' : sum.hrv) + '<span class="d">ms</span></td></tr></tbody></table>';
      }
      // Suggested days: ranked by the person's own numbers only, each with its reason.
      function suggested() {
        const top = V.filter((d) => d.recordedMin && !half(d)).sort((x, y) => y.above100 + y.rises.length * 30 - (x.above100 + x.rises.length * 30)).slice(0, 3);
        const rows = top.map((d) => '<tr><td class="k">' + day3(d.date) + '</td><td>' + dur(d.above100) + ' above 100 · ' + plural(d.rises.length, 'sudden rise') + ' · high ' + d.highest.bpm + ' at ' + whenShort(d, d.highest.at) + '</td></tr>').join('');
        return sec('Suggested days', 'ranked by time above 100, plus 30 min for each sudden rise') + '<table class="t"><colgroup><col style="width:110px"><col></colgroup><tbody>' + (rows || '<tr><td class="dim">No day has half its hours recorded</td></tr>') + '</tbody></table>';
      }

      // A few days read best as traces; more read best as bars and a grid. Every section can still be switched.
      const few = n <= 10;
      const sections = [
        { id: 'summary', label: 'Summary', desc: 'Hours recorded, lowest, typical and highest', on: !few, html: readouts },
        { id: 'traces', label: 'Each day, as a trace', desc: 'Heart rate across the hours, one row a day', on: few, html: traces },
        { id: 'bars', label: 'Each day, as a bar', desc: 'Lowest to highest, one bar a day', on: !few, html: bars },
        { id: 'rises', label: 'Sudden rises', desc: 'Each rise, how high it went and how fast it settled', on: true, html: riseTable },
        { id: 'hours', label: 'By hour of the day', desc: 'Each hour across the days, and time above 100', on: few, html: hoursChart },
        { id: 'grid', label: 'Hour by hour', desc: 'Every hour of every day, shaded by heart rate', on: !few, html: grid },
        { id: 'days', label: 'Day by day', desc: 'A row per day: lowest, typical, highest and HRV', on: true, html: dayTable },
        { id: 'suggested', label: 'Suggested days', desc: 'Three days worth a closer look', on: false, html: suggested },
      ];
      return {
        head: spanText(a, b, false), kind: plural(n, 'day') + (whole ? '' : ' · ' + ht), title, span: spanLine, cover, sum, views: V, usual: USUAL,
        // Each section is built only when it prints.
        sections,
      };
    }
    return { view, build };
  }
  root.RangeReport = { make, spansOf, hoursText, isoAdd, clk, HATCH_DEFS };
})(typeof window !== 'undefined' ? window : globalThis);
