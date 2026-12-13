import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSounding, analyze } from '../src/core.js';
import { computeThermo, computeWindParams } from '../src/calc/params.js';
import {
  MeanWind, MeanWindNW, GetBM, GetSWV, GetSRH, WindShearFindP, GetLayerByPres, GetLayerByHght,
  ConvertPolartoCart, WindIsMissing,
} from '../src/calc/skewtCalcs.js';
import { sample } from './helpers.js';

// Reference numbers are SHARPpy 1.4.0a5 on the bundled samples. Vectors in WindParams and
// GetBM use the chart convention (x = u, y = -v); analyze().raw.motions is meteorological.
const near = (actual, expected, tol, msg) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg}: ${actual} vs ${expected} (tol ${tol})`);

const load = (name) => parseSounding(sample(name));
const koun99 = load('koun-1999-05-04-00z.txt');
const koun13 = load('koun-2013-05-20-12z.txt');
const koax = load('koax-2014-06-16-19z.txt');
const kbuf = load('kbuf-2014-11-18-12z.txt');
const kdnr = load('kdnr-2021-12-30-12z.txt');

test('MeanWind defaults to a 1 hPa step', () => {
  const S = koax.Sounding;
  const sfc = GetLayerByPres(S, 'SFC');
  const top = GetLayerByHght(S, 6000, true);
  assert.deepEqual(MeanWind(S, sfc.P, top.P), MeanWind(S, sfc.P, top.P, 1));
  const m = MeanWind(S, sfc.P, top.P);
  near(m.x, 15.37, 0.1, 'KOAX 0-6 km mean u');
  near(-m.y, 36.87, 0.1, 'KOAX 0-6 km mean v');
});

test('MeanWindNW is the 1 hPa arithmetic mean (SHARPpy mean_wind_npw)', () => {
  const S = kbuf.Sounding;
  const pb = 900.4, pt = 700.2;
  let x = 0, y = 0, n = 0;
  for (let p = pb; p > pt - 1; p -= 1) {
    const w = ConvertPolartoCart(GetLayerByPres(S, p));
    x += w.x; y += w.y; n += 1;
  }
  const m = MeanWindNW(S, pb, pt, 1);
  near(m.x, x / n, 1e-9, 'u');
  near(m.y, y / n, 1e-9, 'v');
});

test('wind-table mean wind is the pressure-weighted layer mean', () => {
  const l = analyze(koax).kinematics.layers['0-6km'];
  near(l.meanWind.speed, 39.95, 0.1, 'KOAX 0-6 km mean wind speed');
  near(l.meanWind.direction, 203, 1, 'KOAX 0-6 km mean wind direction');
});

test('non-parcel Bunkers and Corfidi match SHARPpy', () => {
  const buf = analyze(kbuf).raw.motions;
  near(buf.RM.x, 49.56, 0.1, 'KBUF RM u');
  near(buf.RM.y, 2.65, 0.1, 'KBUF RM v');
  const dnr = analyze(kdnr).raw.motions;
  near(dnr.RM.x, 50.70, 0.1, 'KDNR RM u');
  near(dnr.US.x, 43.29, 0.15, 'KDNR upshear u');
  near(dnr.DS.x, 99.49, 0.15, 'KDNR downshear u');
  near(dnr.DS.y, 3.80, 0.15, 'KDNR downshear v');
});

test('parcel Bunkers falls back to non-parcel when the MU parcel is buoyant at the data top', () => {
  const rm = GetBM(koun99.Sounding).RM;
  near(rm.x, 22.09, 0.1, 'KOUN 1999 RM u');
  near(-rm.y, 16.54, 0.1, 'KOUN 1999 RM v');
});

test('layers that need a missing or out-of-data wind are reported missing', () => {
  const S = koun99.Sounding; // top row wind is -9999, data end near 10.5 km
  const top = GetLayerByPres(S, 'Last');
  assert.ok(WindIsMissing(top));
  const sfc = GetLayerByPres(S, 'SFC');
  assert.ok(Number.isNaN(WindShearFindP(S, sfc.P, top.P).x));
  assert.ok(Number.isNaN(GetSRH(S, sfc.P, top.P, 'Pres', { x: 0, y: 0 }).SRHP));
  assert.ok(Number.isNaN(MeanWind(S, sfc.P, top.P, 1).x));
  const l = analyze(koun99).kinematics.layers['0-12km'];
  assert.equal(l.bulkShear, null);
  assert.equal(l.srh, null);
  assert.equal(l.meanWind, null);
});

test('fixed-layer SWV uses the AGL layer', () => {
  const a = analyze(kdnr);
  const W = a.raw.WindParams;
  const motion = { x: W.BRM.x, y: -W.BRM.y };
  const ref = GetSWV(kdnr.Sounding, 0, 1000, 'Hght', motion); // "Hght" bounds are AGL
  near(W.SWV.SWV01, ref.SWV / ref.LevelHght, 1e-9, 'KDNR 0-1 km SWV');
  near(W.SWV.SWPercent01, ref.SWPercent, 1e-9, 'KDNR 0-1 km SW%');
});

test('EBWD and LCL-EL shear use the MU parcel heights in AGL', () => {
  // Feed SHARPpy's effective layer and MU heights (AGL) so only the level selection is tested.
  const S = koun13.Sounding;
  const Info = computeThermo(S);
  const sfcH = GetLayerByPres(S, 'SFC').H;
  Info.EffInflow = { Bot: 937.5, Top: 909.0, isSfc: false };
  Info.MUParcel = {
    ...Info.MUParcel,
    EL: 12618.345,
    LCL: GetLayerByPres(S, 885.098).H - sfcH,
  };
  const W = computeWindParams(koun13, Info, Info.SBParcel, { x: 0, y: 0 });
  near(W.EBWD.x, 43.555, 0.2, 'EBWD u');
  near(-W.EBWD.y, -7.302, 0.2, 'EBWD v');
  near(W.LCLELSHR.x, 40.805, 0.2, 'LCL-EL u');
  near(-W.LCLELSHR.y, -12.759, 0.2, 'LCL-EL v');
});
