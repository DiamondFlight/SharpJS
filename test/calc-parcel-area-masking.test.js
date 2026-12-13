// Regression tests for the round-3 fixes (parcel area filter, CIN, exact means, ECAPE moisture and
// winds, pressure-level masking, DGZ PWAT, C2 composites, sounding averaging).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/calc/skewtCalcs.js';
import { calc_sr_wind } from '../src/calc/ecapeCalc.js';
import { Process } from '../src/io/sharppy.js';
import { analyze, parseBufkit, parseSounding } from '../src/core.js';
import { fixture, sample } from './helpers.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (tol ${tol})`);

// Rewrite the %RAW% rows of a SHARPpy text sounding; fn gets [P, H, T, D, WD, WS] and returns
// a row, or null to drop it.
function editRows(txt, fn) {
  return txt.replace(/%RAW%([\s\S]*?)%END%/, (m, body) => '%RAW%\n' + body.split(/\r?\n/)
    .filter((l) => l.split(',').length >= 6)
    .map((l) => fn(l.split(',').map(Number)))
    .filter(Boolean)
    .map((r) => r.join(', '))
    .join('\n') + '\n%END%');
}
const load = (txt) => parseSounding(txt).Sounding;

const DESERT = `%TITLE%
 XXX 000101/0000

   LEVEL       HGHT       TEMP       DWPT       WDIR       WSPD
-------------------------------------------------------------------
%RAW%
${[[940, 600, 46, -8], [915, 851.69, 43.61, 13.61], [890, 1108.41, 41.17, 11.17], [865, 1370.41, 38.68, 8.68],
  [840, 1637.96, 36.14, 6.14], [815, 1911.35, 33.54, 3.54], [790, 2190.9, 30.89, 0.89], [765, 2476.93, 28.17, -1.83],
  [740, 2769.82, 25.39, -4.61], [715, 3069.99, 22.54, -7.46], [690, 3377.87, 19.61, -10.39], [665, 3693.96, 16.61, -13.39],
  [640, 4018.79, 13.52, -16.48], [615, 4352.97, 10.35, -19.65], [590, 4697.17, 7.08, -22.92], [565, 5052.12, 3.7, -26.3],
  [540, 5418.69, 0.22, -29.78], [515, 5797.8, -3.38, -33.38], [490, 6190.53, -7.11, -37.11], [465, 6598.13, -10.98, -40.98],
  [440, 7021.99, -15.01, -45.01], [415, 7463.76, -19.21, -49.21], [390, 7925.36, -23.59, -53.59], [365, 8409.05, -28.19, -58.19],
  [340, 8917.53, -33.02, -63.02], [315, 9454.08, -38.11, -68.11], [290, 10022.68, -43.52, -73.52], [265, 10628.33, -49.27, -79.27],
  [240, 11277.36, -52.8, -82.8], [215, 11986.48, -52.8, -82.8], [190, 12783.36, -52.8, -82.8], [165, 13692.83, -52.8, -82.8],
  [140, 14752.02, -52.8, -82.8], [115, 16020.11, -52.8, -82.8]].map((r) => [...r, 240, 20].join(', ')).join('\n')}
%END%`;

test('a buoyant sliver above the main EL moves neither the LFC nor the EL (KOUN 2013 MU)', () => {
  const koun = sample('koun-2013-05-20-12z.txt');
  // 1.65 J/kg area ~500 m above the EL (SHARPpy LFC 1519, EL 12346), and a 0.14 J/kg one.
  for (const t167 of [-59.5, -59.0, -61]) {
    const S = load(editRows(koun, (r) => (r[0] == 180.4 ? [r[0], r[1], -52.5, ...r.slice(3)]
      : r[0] == 167 ? [r[0], r[1], t167, ...r.slice(3)] : r)));
    const mu = C.LiftParcel(S, 'MU', 0, false);
    near(mu.LFC, 1519, 60, `LFC (167 hPa T ${t167})`);
    near(mu.EL, 12346, 100, `EL (167 hPa T ${t167})`);
    assert.ok(mu.MPL > 17000, `MPL ${mu.MPL}`);
  }
  // A secondary area aloft that holds a real share of a small CAPE still sets the LFC (SHARPpy 6581).
  const sb = C.LiftParcel(parseBufkit(fixture('rap_kdsm_2024052612.buf'), { forecastHour: 17 }).Sounding, 'SB', 0, false);
  near(sb.LFC, 6581, 300, 'RAP 05Z SB LFC');
  assert.ok(sb.EL > sb.LFC, `EL ${sb.EL} above LFC ${sb.LFC}`);
});

test('a parcel with less than 1 J/kg of CAPE has no LFC, EL or CIN (SHARPpy floor(bplus) == 0)', () => {
  const cold = load(editRows(sample('koax-2014-06-16-19z.txt'), (r) => [r[0], r[1], r[2] - 40, r[3] - 40, r[4], r[5]]));
  const sb = C.LiftParcel(cold, 'SB', 0, false);
  assert.ok(sb.Cape > 0 && sb.Cape < 1, `CAPE ${sb.Cape}`);
  assert.equal(sb.CINH, 0);
  assert.equal(sb.LFC, -9999);
  assert.equal(sb.EL, -9999);
  // RAP KDSM 14Z 885 hPa parcel: SHARPpy 0/0 (was 0.1/-132.4 with an LFC).
  const cu = C.LiftParcel(parseBufkit(fixture('rap_kdsm_2024052612.buf'), { forecastHour: 2 }).Sounding, 'CU', 885, false);
  assert.ok(cu.Cape < 1, `CAPE ${cu.Cape}`);
  assert.equal(cu.CINH, 0);
  assert.equal(cu.LFC, -9999);
});

test('the 500 mb CIN cap applies to the moist ascent only (SHARPpy desert SB CIN -184)', () => {
  const sb = C.LiftParcel(load(DESERT), 'SB', 0, false);
  near(sb.CINH, -184.0, 2, 'SB CIN');
});

test('an exact ML mean with a missing end point gives a missing ML parcel', () => {
  // KOUN 2013 (surface 966 hPa) with the dew points ending above 906 hPa, inside the lowest 100 hPa.
  const S = load(editRows(sample('koun-2013-05-20-12z.txt'), (r) => (r[0] < 906 ? [r[0], r[1], r[2], -9999, r[4], r[5]] : r)));
  const ml = C.LiftParcel(S, 'ML', 0, false);
  // SHARPpy masks the exact mean; it used to average the -9999 end point (ML Td -224 C, LCL 28 km).
  assert.equal(ml.Start.D, -9999, `ML start Td ${ml.Start.D}`);
  assert.equal(ml.LCL, -9999);
  assert.equal(ml.LFC, -9999);
  assert.equal(ml.EL, -9999);
  assert.equal(ml.Cape, 0);
  assert.equal(ml.CINH, 0);
});

test('ECAPE: negligible missing upper moisture and a missing surface wind do not blank it', () => {
  const koun = sample('koun-2013-05-20-12z.txt');
  const intactS = load(koun);
  const bm = C.GetBM(intactS);
  C.UpdateCSMotStorm({ x: bm.RM.x, y: -bm.RM.y });
  const intact = C.LiftParcel(intactS, 'SB').ECape.Cape;
  assert.equal(typeof intact, 'number');

  const dryAbove = (p) => C.LiftParcel(load(editRows(koun, (r) => (r[0] < p ? [r[0], r[1], r[2], -9999, r[4], r[5]] : r))), 'SB').ECape.Cape;
  near(dryAbove(300), intact, 0.01 * intact, 'Td missing above 300 hPa');
  assert.equal(dryAbove(500), '--', 'Td missing above 500 hPa (moisture missing warmer than -40 C)');

  let first = true;
  const noSfcWind = load(editRows(koun, (r) => { if (first) { first = false; return [r[0], r[1], r[2], r[3], -9999, -9999]; } return r; }));
  const e = C.LiftParcel(noSfcWind, 'SB').ECape.Cape;
  near(e, intact, 0.02 * intact, 'surface wind missing');

  // The LCL-above-top early return reports "--" like the other no-EL paths.
  const cut = load(editRows(koun, (r) => (r[0] >= 850 ? r : null)));
  assert.equal(C.LiftParcel(cut, 'ML').ECape.Cape, '--');
});

test('calc_sr_wind averages only the levels that have a wind', () => {
  const h = [0, 500, 1000];
  const motion = { x: 0, y: 0 };
  // Chart-polar components: u_sr = -v, v_sr = -u; 10 kt at every level.
  const all = calc_sr_wind(null, [10, 10, 10], [0, 0, 0], h, 0, 1000, motion);
  const some = calc_sr_wind(null, [NaN, 10, 10], [NaN, 0, 0], h, 0, 1000, motion);
  near(some, all, 1e-9, 'missing surface wind');
  assert.ok(Number.isNaN(calc_sr_wind(null, [NaN, NaN, NaN], [NaN, NaN, NaN], h, 0, 1000, motion)));
});

test('the averaged pressure lapse rate equals the layer lapse rate', () => {
  for (const n of ['koun-1999-05-04-00z.txt', 'kbuf-2014-11-18-12z.txt', 'koun-2013-05-20-12z.txt']) {
    const S = load(sample(n));
    assert.equal(C.LapseRatePres(S, 700, 500, true, 100), C.LapseRatePres(S, 700, 500, false, 100), n);
  }
});

test('KI and TT are missing above the last temperature even when winds continue', () => {
  const koun = sample('koun-1999-05-04-00z.txt');
  const a = analyze(parseSounding(editRows(koun, (r) => (r[0] < 600 ? [r[0], r[1], -9999, -9999, r[4], r[5]] : r))));
  assert.equal(a.indices.totalTotals, null);
  assert.equal(a.indices.kIndex, null);
  const S = load(editRows(koun, (r) => (r[0] < 600 ? [r[0], -9999, r[2], r[3], r[4], r[5]] : r)));
  assert.equal(C.LapseRatePres(S, 700, 500, false, 100), '--', 'heights missing aloft');
});

test('DGZ PWAT skips missing dew points as SHARPpy dgz_pw (0.0219 in)', () => {
  const koun = sample('koun-1999-05-04-00z.txt');
  const s = parseSounding(editRows(koun, (r) => (r[0] < 500 ? [r[0], r[1], r[2], -9999, r[4], r[5]] : r)));
  near(C.mean_layer_temp(s, -12, -17, 'PWAT'), 0.0219, 0.001, 'DGZ PWAT');
  const s2 = parseSounding(editRows(koun, (r) => (r[0] < 600 ? [r[0], r[1], r[2], -9999, r[4], r[5]] : r)));
  assert.ok(Number.isNaN(C.mean_layer_temp(s2, -12, -17, 'PWAT')));
});

test('DCP and BRN are missing when the data end below 6 km (SHARPpy masks them)', () => {
  const s = parseSounding(editRows(sample('koun-1999-05-04-00z.txt'), (r) => (r[0] >= 600 ? r : null)));
  const a = analyze(s);
  assert.equal(a.indices.derecho, null);
  const I = a.raw.Info;
  const brn = C.GetParams({ Sounding: s, Parcels: { SB: I.SBParcel, ML: I.MLParcel, MU: I.MUParcel } }, 'BRN');
  assert.ok(Number.isNaN(brn), `BRN ${brn}`);
});

test('AverageAll averages T/Td/H only over members that have them', () => {
  const src = fs.readFileSync(new URL('../src/viewer/engine.js', import.meta.url), 'utf8');
  const start = src.indexOf('function AverageAll(');
  let i = src.indexOf('{', src.indexOf(')', start));
  for (let d = 0; i < src.length; i++) { if (src[i] == '{') d++; else if (src[i] == '}' && --d == 0) break; }
  let captured = null;
  const deps = {
    Process, GetLayerByPres: C.GetLayerByPres, RMISSD: C.RMISSD, degtoRad: C.degtoRad, Snding: { Sounding: {} },
    SetTitle: () => {}, DrawSkewT: (d) => { captured = d; }, currentComparisonSoundings: [],
  };
  const AverageAll = new Function(...Object.keys(deps), `let ghost, DSnding; ${src.slice(start, i + 1)}; return AverageAll;`)(...Object.values(deps));
  const koun = sample('koun-1999-05-04-00z.txt');
  AverageAll([['a', koun], ['b', editRows(koun, (r) => (r[0] < 500 ? [r[0], r[1], r[2], -9999, r[4], r[5]] : r))]]);
  const rows = captured.Sounding.Slice;
  assert.ok(rows.length > 10);
  for (const r of rows) {
    for (const v of [r[1], r[2], r[3]]) assert.ok(+v == -9999 || +v > -150, `row ${r.slice(0, 4)}`);
  }
});
