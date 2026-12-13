import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GetLayerByPres, GetLayerByHght, GetLayerByTemp, LapseRateHght, LapseRatePres, calculatePWAT, calculateHeightsAboveGround, DewFromTRh, RelHum } from '../src/calc/skewtCalcs.js';
import { parseSounding } from '../src/core.js';
import { sample } from './helpers.js';

// Minimal raw sounding: rows are [P, H, T, D, WD, WS, WB, OM].
function snd(rows) {
  return { Slice: rows.map((r) => r.slice()), P: rows.map((r) => r[0]) };
}

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

test('lookups interpolate in ln(p) like SHARPpy interp.py', () => {
  const S = snd([
    [1000, 0, 20, 10, 180, 10, 14, 0],
    [500, 5500, -20, -30, 270, 50, -21, 0],
  ]);
  const f = Math.log(1000 / 700) / Math.log(2);
  const L = GetLayerByPres(S, 700);
  close(L.P, 700, 1e-9, 'P');
  close(L.H, 5500 * f, 1e-6, 'H');
  close(L.T, 20 - 40 * f, 1e-9, 'T');
  // Pressure at a height is log-linear in height.
  close(GetLayerByHght(S, 2750).P, Math.sqrt(1000 * 500), 1e-6, 'P at mid-height');
  // The 0 C level: ln(p) is linear in temperature.
  close(GetLayerByTemp(S, 0).P, Math.sqrt(1000 * 500), 1e-6, 'P at 0 C');
  close(GetLayerByTemp(S, 0).H, 2750, 1e-6, 'H at 0 C');
});

test('lookups interpolate each field only between valid values of that field', () => {
  const S = snd([
    [1000, 0, 20, 10, 180, 10, 14, 0],
    [850, 1500, -9999, 5, 200, 20, 8, 0],
    [700, 3000, 0, -10, 220, 30, -3, 0],
    [500, 5500, -20, -30, -9999, -9999, -21, 0],
  ]);
  // T skips the missing 850 value and brackets 1000-700 in ln(p).
  const f = Math.log(1000 / 850) / Math.log(1000 / 700);
  close(GetLayerByPres(S, 850).T, 20 - 20 * f, 1e-9, 'T at 850');
  close(GetLayerByPres(S, 850).D, 5, 1e-12, 'D at 850 is the row value');
  // Above the last wind report the wind cannot be bracketed, so it is missing.
  const L = GetLayerByPres(S, 600);
  assert.equal(L.WS, -9999);
  assert.equal(L.WD, -9999);
  assert.ok(L.T > -20 && L.T < 0);
  // A missing value never creates a false temperature crossing.
  close(GetLayerByTemp(S, -5).P, Math.exp(Math.log(700) + 0.25 * Math.log(500 / 700)), 1e-9, 'P at -5 C');
});

test('out-of-range lookups are flagged OutOfRange (contract C2)', () => {
  const S = snd([
    [850, 1500, -2, -10, 200, 20, -5, 0],
    [700, 3000, -10, -20, 220, 30, -13, 0],
    [500, 5500, -25, -35, 250, 50, -26, 0],
  ]);
  assert.equal(GetLayerByPres(S, 700).OutOfRange, false);
  assert.equal(GetLayerByPres(S, 600).OutOfRange, false);
  // Below the surface: flagged, and it is the surface layer, never the top.
  const below = GetLayerByPres(S, 1000);
  assert.equal(below.OutOfRange, true);
  assert.equal(below.isAbove, false);
  assert.equal(below.P, 850);
  // Above the top.
  const above = GetLayerByPres(S, 300);
  assert.equal(above.OutOfRange, true);
  assert.equal(above.isAbove, true);
  assert.equal(GetLayerByHght(S, 2000).OutOfRange, false);
  assert.equal(GetLayerByHght(S, 9000).OutOfRange, true);
  assert.equal(GetLayerByHght(S, 9000).isAbove, true);
  assert.equal(GetLayerByHght(S, 1000, false).OutOfRange, true);
  // A temperature that never occurs (whole profile below 0 C).
  assert.equal(GetLayerByTemp(S, 0).OutOfRange, true);
  assert.equal(GetLayerByTemp(S, 0, true).OutOfRange, true);
  assert.equal(GetLayerByTemp(S, -10).OutOfRange, false);
});

test('GetLayerByHght AGL heights are relative to the SFC layer (contract C1)', () => {
  // The first row lacks a temperature, so the "SFC" layer is the second row (a missing
  // wind alone no longer disqualifies a surface row).
  const S = snd([
    [1000, 100, -9999, -9999, 180, 5, -9999, 0],
    [950, 550, 22, 18, 180, 10, 19, 0],
    [700, 3100, 5, -5, 240, 30, 0, 0],
  ]);
  const sfc = GetLayerByPres(S, 'SFC');
  assert.equal(sfc.H, 550);
  assert.equal(GetLayerByHght(S, 0).P, 950);
  assert.equal(GetLayerByHght(S, 1000).H, 1550);
});

test('averaged lapse-rate mode uses the same AGL layer as the direct mode', () => {
  const S = parseSounding(sample('kdnr-2021-12-30-12z.txt')).Sounding;
  assert.equal(LapseRateHght(S, 'SFC', 3000, true), LapseRateHght(S, 'SFC', 3000, false)); // SHARPpy 6.17
  assert.equal(LapseRateHght(S, 3000, 6000, true), LapseRateHght(S, 3000, 6000, false)); // SHARPpy 5.90
  // 850 hPa is below the KDNR surface: missing in both modes, never NaN.
  assert.equal(LapseRatePres(S, 850, 500, true), '--');
  assert.equal(LapseRatePres(S, 850, 500, false), '--');
});

test('PWAT does not depend on level order or duplicated levels', () => {
  const p = [1000, 950, 900, 850, 800, 700, 600, 500, 400];
  const d = [20, 18, 16, 14, 10, 4, -5, -15, -25];
  const clean = calculatePWAT(p, d);
  // Swap two levels and duplicate one.
  const p2 = [1000, 950, 950, 850, 900, 800, 700, 600, 500, 400];
  const d2 = [20, 18, 18, 14, 16, 10, 4, -5, -15, -25];
  assert.equal(calculatePWAT(p2, d2), clean);
  assert.equal(calculatePWAT(p.slice().reverse(), d.slice().reverse()), clean);
});

test('calculateHeightsAboveGround is surface-relative in either level order', () => {
  const p = [1000, 850, 700, 500];
  const t = [298.15, 290.15, 281.15, 263.15];
  const up = calculateHeightsAboveGround(p, t);
  const down = calculateHeightsAboveGround(p.slice().reverse(), t.slice().reverse()).reverse();
  assert.equal(up[0], 0);
  close(down[0], 0, 1e-9, 'surface');
  for (let i = 0; i < p.length; i++) close(up[i], down[i], 1e-6, `level ${i}`);
  // 1000-850 hPa thickness from the hypsometric equation.
  close(up[1], 287.05 * 294.15 / 9.80665 * Math.log(1000 / 850), 1e-6, '1000-850 thickness');
  // Virtual temperature makes the column thicker.
  assert.ok(calculateHeightsAboveGround(p, t, [20, 12, 0, -20])[3] > up[3]);
});

test('DewFromTRh inverts RelHum exactly and does not return NaN at RH = 0', () => {
  for (const [t, td] of [[30, 20], [0, -10], [-40, -70], [-60, -80], [15, 15]]) {
    close(DewFromTRh(t, RelHum(t, td)), td, 1e-9, `T ${t} Td ${td}`);
  }
  assert.equal(DewFromTRh(20, 0), -9999);
  assert.equal(DewFromTRh(-9999, 50), -9999);
});

test('SFC and Last are chosen on thermodynamic validity, not on the wind', () => {
  // A surface row without a wind report is still the surface (SHARPpy prof.sfc is the
  // first valid temperature), and the top is the last row with a temperature.
  const S = snd([
    [1000, 100, 25, 20, -9999, -9999, 22, 0],
    [950, 550, 22, 18, 180, 10, 19, 0],
    [700, 3100, 5, -5, 240, 30, 0, 0],
    [500, 5800, -9999, -9999, 250, 40, -9999, 0],
  ]);
  assert.equal(GetLayerByPres(S, 'SFC').P, 1000);
  assert.equal(GetLayerByHght(S, 'SFC').H, 100);
  assert.equal(GetLayerByPres(S, 'Last').P, 700);
});
