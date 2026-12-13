import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  rev_linear_interp, vp_from_spechum, dwp_from_spechum, spechum_from_dwp, updraft_radius,
  calc_psi, calc_ecape_ncape, calc_sr_wind, entrainment_rate, ecape_heights_msl, PolarToCartesianDeg, Constants,
} from '../src/calc/ecapeCalc.js';
import { ecape_parcel } from '../src/calc/ecape.js';

// KOAX 2014-06-16 19Z, levels with every field present (independent of the SharpJS parser).
function koaxColumns() {
  const text = fs.readFileSync(new URL('../app/public/samples/koax-2014-06-16-19z.txt', import.meta.url), 'utf8');
  const rows = text.split('%RAW%')[1].split('%END%')[0].trim().split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line) => line.split(',').map(Number))
    .filter((row) => row.every((value) => value !== -9999));
  const P = rows.map((r) => r[0]); const H = rows.map((r) => r[1]);
  const T = rows.map((r) => r[2]); const D = rows.map((r) => r[3]);
  const u = []; const v = [];
  for (const r of rows) { const c = PolarToCartesianDeg(r[5], r[4]); u.push(c.x); v.push(c.y); }
  return { P, H, T, D, u, v };
}

// Inputs fixed to the KOAX SB parcel; LFC 1018 m and EL 13990 m MSL handed over in m AGL (contract C1).
const CAPE = 5767.15;
const SFC_H = 350;
const STORM = { x: 19.158672071419065, y: 19.644112185332027 };
const INFO = { LFC: 1018 - SFC_H, EL: 13990 - SFC_H, StormMotion: STORM, Cape: CAPE };
const PARCEL = { Cape: CAPE, Start: { P: 965, H: SFC_H, T: 27.8, D: 23.8 } };

function interpAtPressure(presPa, values, targetHPa) {
  const target = targetHPa * 100;
  for (let i = 0; i < presPa.length - 1; i++) {
    if (presPa[i] >= target && presPa[i + 1] <= target) {
      const f = (presPa[i] - target) / (presPa[i] - presPa[i + 1]);
      return values[i] + f * (values[i + 1] - values[i]);
    }
  }
  return NaN;
}

test('rev_linear_interp clamps inputs below the last value instead of returning null', () => {
  assert.equal(rev_linear_interp([100000, 90000, 80000], [1, 2, 3], 79000), 3);
  assert.equal(rev_linear_interp([100000, 90000, 80000], [1, 2, 3], 85000), 2.5);
});

test('vp_from_spechum is finite and dwp_from_spechum inverts spechum_from_dwp', () => {
  // ecape-parcel vapor_pressure_from_specific_humidity(90000, 0.012) = 1724.0759 Pa
  assert.ok(Math.abs(vp_from_spechum(90000, 0.012) - 1724.0759) < 1e-3);
  for (const td of [-85, -40, 0, 20, 30]) {
    for (const p of [1000, 500, 250]) {
      const back = dwp_from_spechum(p * 100, spechum_from_dwp(p, td)) - 273.15;
      assert.ok(Math.abs(back - td) < 1e-9, `${p} hPa ${td} C -> ${back}`);
    }
  }
});

test('updraft radius uses k^2 = 0.18 and calc_psi uses the module constants (sigma 1.1)', () => {
  assert.ok(Math.abs(updraft_radius(3.294e-5) - 1983.5) < 0.1); // ecape-parcel 1983.5 m
  assert.equal(Constants.sigma, 1.1);
  assert.ok(Math.abs(calc_psi(13990) - 0.0060449) < 1e-6); // ecape-parcel calc_psi
});

test('ecape_heights_msl converts AGL LFC/EL to MSL with missing fallbacks', () => {
  const hght = [350, 1000, 5000, 15000];
  assert.deepEqual(ecape_heights_msl({ LFC: 668, EL: 13640 }, hght), { lfc_z: 1018, el_z: 13990 });
  assert.deepEqual(ecape_heights_msl({ LFC: -9999, EL: -9999 }, hght), { lfc_z: 350, el_z: 15000 });
});

test('NCAPE, E_A and the entraining parcel match ecape-parcel 1.2.2 (ice branch patched to L_s)', () => {
  const { P, H, T, D, u, v } = koaxColumns();
  const q = P.map((p, i) => spechum_from_dwp(p, D[i]));
  const { ECape, NCape } = calc_ecape_ncape(H, P, T, q, u, v, undefined, 0, 1000, STORM, INFO);
  assert.ok(Math.abs(NCape - 1372.831) < 0.01, `NCAPE ${NCape}`);
  assert.ok(Math.abs(ECape - 4866.632) < 0.01, `E_A ${ECape}`);
  const vsr = calc_sr_wind(P, u, v, H, 0, 1000, STORM);
  assert.ok(Math.abs(entrainment_rate(CAPE, ECape, NCape, vsr, 13990 - SFC_H) - 2.578485e-5) < 1e-10);

  const prcl = ecape_parcel(P, H, T, D, u, v, true, true, true, undefined, INFO, STORM, 0, 1000, PARCEL);
  const expected = { 700: 286.4979, 500: 273.0699, 300: 249.1639, 200: 224.4462 };
  for (const [level, ref] of Object.entries(expected)) {
    const got = interpAtPressure(prcl[0], prcl[2], Number(level));
    assert.ok(Math.abs(got - ref) < 0.01, `${level} hPa parcel T ${got} vs ${ref}`);
  }
});

test('ecape_parcel uses passedInfo.StormMotion and returns null for a non-finite motion', () => {
  const { P, H, T, D, u, v } = koaxColumns();
  const withEmpty = ecape_parcel(P, H, T, D, u, v, true, true, true, undefined, INFO, {}, 0, 1000, PARCEL);
  assert.ok(withEmpty[2].every(Number.isFinite));
  const bad = { ...INFO, StormMotion: { x: NaN, y: NaN } };
  assert.equal(ecape_parcel(P, H, T, D, u, v, true, true, true, undefined, bad, {}, 0, 1000, PARCEL), null);
});
