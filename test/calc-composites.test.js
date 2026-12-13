// Regression tests for the composite/inset index fixes (group g4-composites).
// Reference values are SHARPpy 1.4.0a5 / MetPy 1.7.1 results for the same soundings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSounding, analyze } from '../src/core.js';
import { GetParams, mean_layer_temp, RelHum } from '../src/calc/skewtCalcs.js';
import { sample } from './helpers.js';

function setup(name) {
  const a = analyze(parseSounding(sample(name)));
  const { Info, WindParams: Wnd, sounding, inset } = a.raw;
  const Parcels = { SB: Info.SBParcel, ML: Info.MLParcel, MU: Info.MUParcel };
  const P = (type) => GetParams({ Wnd, Parcels, Sounding: sounding, TProf: { DCapeProf: Info.DCapeProf } }, type);
  return { a, sounding, inset, P };
}

const near = (actual, expected, tol, label) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${label}: ${actual} not within ${tol} of ${expected}`);

test('fire indices use the surface wind in mph and the Srock HDWI definition', () => {
  const { P } = setup('koun-1999-05-04-00z.txt');
  near(P('Fosberg'), 18.08, 0.6, 'Fosberg'); // SHARPpy fire.fosberg
  near(P('HDWI'), 133, 1, 'HDWI'); // max U (m/s) x max VPD (hPa), 0-500 m AGL
});

test('MaxT and ConvT follow SHARPpy max_temp and convective_temp', () => {
  const oun = setup('koun-1999-05-04-00z.txt');
  near(oun.P('MaxT'), 84.0, 1, 'MaxT');
  near(oun.P('ConvT'), 82.9, 1, 'ConvT');
  // Cold-season sounding: previously '--' because Td (C) was used as a mixing ratio.
  near(setup('kbuf-2014-11-18-12z.txt').P('ConvT'), 50.0, 1, 'kbuf ConvT');
});

test('thermo inset rows use SHARPpy layer definitions', () => {
  const { inset } = setup('koun-2013-05-20-12z.txt');
  near(inset['Low RelH'], 82.2, 1, 'Low RelH');
  near(inset['Mid RelH'], 29.4, 1, 'Mid RelH');
  near(inset['Mean Mix Rat'], 14.03, 0.05, 'Mean Mix Rat');
  near(inset['3km Theta Diff'], 35.6, 1, '3km Theta Diff');
  // thetae_diff is 0 when the maximum lies above the minimum
  assert.equal(setup('kbuf-2014-11-18-12z.txt').inset['3km Theta Diff'], 0);
});

test('Snow Squall Parameter follows the SPC definition', () => {
  near(setup('kbuf-2014-11-18-12z.txt').P('SnowSquall'), 1.47, 0.1, 'kbuf SSP');
  // warm surface wet-bulb: 0
  assert.equal(setup('koun-1999-05-04-00z.txt').P('SnowSquall'), 0);
});

test('DGZ statistics are integrated over -12 to -17 C only', () => {
  const { sounding } = setup('koun-1999-05-04-00z.txt');
  near(mean_layer_temp(sounding, -12, -17, 'PWAT'), 0.0372, 0.002, 'DGZ PWAT'); // SHARPpy dgz_pw
  near(mean_layer_temp(sounding, -12, -17, 'RH'), 71.8, 0.5, 'DGZ RH');
  near(mean_layer_temp(sounding, -12, -17, 'MixRat'), 1.78, 0.02, 'DGZ mixing ratio');
  // a RAOB has no omega: SHARPpy shows N/A
  assert.ok(Number.isNaN(mean_layer_temp(sounding, -12, -17, 'Omega')));
});

test('out-of-range levels are missing rather than top-of-sounding values', () => {
  const dnr = setup('kdnr-2021-12-30-12z.txt'); // 850 hPa is below ground
  assert.equal(dnr.P('KI'), '--');
  assert.equal(dnr.P('TT'), '--');
  assert.equal(dnr.P('FSI'), '--');
  assert.equal(setup('kbuf-2014-11-18-12z.txt').inset['Freezing Level'], '--');
  assert.notEqual(setup('koun-1999-05-04-00z.txt').inset['MU MPL'], -9407);
});

test('STP (cin) is clamped at 0 and flips sign in the Southern Hemisphere', () => {
  const run = (esrh, lat) => GetParams({
    Wnd: { ESRH: esrh, EBWD: { x: 40 / Math.SQRT2, y: 40 / Math.SQRT2 } },
    Parcels: { ML: { Cape: 2000, LCL: 800, CINH: -10 } },
    Sounding: lat === undefined ? undefined : { Coords: { lat } },
  }, 'STPC');
  assert.equal(run(200, 35), 1.83); // SHARPpy stp_cin(2000, 200, 20.58, 800, -10)
  assert.equal(run(-200, 35), 0);
  assert.equal(run(-200, -30), -1.83);
});

test('composites are missing when a kinematic input is missing', () => {
  assert.ok(Number.isNaN(GetParams({ Wnd: { ESRH: -9999, EBWD: '--' }, Parcels: { MU: { Cape: 1000 } } }, 'SCP')));
  assert.ok(Number.isNaN(GetParams({
    Wnd: { BWD06: { x: -9999, y: -9999 }, SRH01: { SRHP: 100, SRHM: 0 } },
    Parcels: { SB: { LCL: 500, Cape: 1000 } },
  }, 'STPF')));
});

test('Feels Like uses the NWS heat index algorithm', () => {
  const feels = (tf, rh) => {
    const t = (tf - 32) * 5 / 9;
    let lo = -80;
    let hi = t;
    for (let i = 0; i < 80; i++) {
      const m = (lo + hi) / 2;
      if (RelHum(t, m) > rh) hi = m; else lo = m;
    }
    const Slice = [[1000, 0, t, (lo + hi) / 2, 0, 0, 0, 0], [500, 5500, -20, -30, 0, 0, 0, 0]];
    return GetParams({ Sounding: { Sounding: { Slice, P: [1000, 500] } } }, 'FeelsLike');
  };
  assert.equal(feels(100, 30), 102); // MetPy heat_index 102.3
  assert.equal(feels(85, 35), 84); // MetPy 83.5
  assert.equal(feels(80, 10), 78); // MetPy 77.9
});
