import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSounding } from '../src/core.js';
import { LiftParcel, GetLayerByPres } from '../src/calc/skewtCalcs.js';
import { rev_linear_interp, vp_from_spechum, dwp_from_vaporpres, Constants, ecape_heights_msl } from '../src/calc/ecapeCalc.js';
import { sample } from './helpers.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

test('KOUN 1999 surface parcel LFC is on the directly lifted buoyancy crossing', () => {
  const S = parseSounding(sample('koun-1999-05-04-00z.txt')).Sounding;
  const sb = LiftParcel(S, 'SB', 767, false);
  near(sb.LFC, 1942, 30, 'SB LFC');
  assert.equal(GetLayerByPres(S, 'SFC').H, 362);
});

test('parcel heights are invariant with station elevation', () => {
  for (const name of ['koun-2013-05-20-12z.txt', 'koax-2014-06-16-19z.txt']) {
    const baseText = sample(name);
    const [head, rest] = baseText.split('%RAW%');
    const [body, tail] = rest.split('%END%');
    const shifted = `${head}%RAW%\n${body.trim().split(/\r?\n/).map((line) => {
      const c = line.split(',');
      c[1] = String(Number(c[1].trim()) + 1500);
      return c.join(',');
    }).join('\n')}\n%END%${tail}`;
    const S0 = parseSounding(baseText).Sounding;
    const S1 = parseSounding(shifted).Sounding;
    for (const type of ['SB', 'ML', 'MU']) {
      const a = LiftParcel(S0, type, 767, false);
      const b = LiftParcel(S1, type, 767, false);
      for (const k of ['Cape', 'CINH', 'Cape3', 'Cape6', 'LCL', 'LFC', 'EL']) {
        near(b[k], a[k], 2, `${name} ${type} ${k}`);
      }
    }
  }
});

test('buoyant at the data top: EL/MPL are missing and the parcel is flagged truncated', () => {
  const S = parseSounding(sample('koun-1999-05-04-00z.txt')).Sounding;
  for (const type of ['SB', 'ML', 'MU']) {
    const r = LiftParcel(S, type, 767, true);
    assert.equal(r.EL, -9999, `${type} EL`);
    assert.equal(r.MPL, -9999, `${type} MPL`);
    assert.equal(r.Truncated, true, `${type} truncated`);
    assert.equal(r.NCape, '--', `${type} NCAPE`);
  }
});

test('ML parcel uses exact SHARPpy-style 100 hPa layer means', () => {
  const cases = [
    ['koun-2013-05-20-12z.txt', 26.279, 17.520],
    ['koax-2014-06-16-19z.txt', 29.057, 20.872],
    ['koun-1999-05-04-00z.txt', 24.314, 17.347],
  ];
  for (const [name, temperature, dewpoint] of cases) {
    const ml = LiftParcel(parseSounding(sample(name)).Sounding, 'ML', 767, false);
    near(ml.Start.T, temperature, 0.005, `${name} ML temperature`);
    near(ml.Start.D, dewpoint, 0.005, `${name} ML dewpoint`);
  }
});

test('ECAPE helpers handle reverse interpolation and vapor-pressure conversion', () => {
  assert.equal(rev_linear_interp([100000, 90000, 80000], [1, 2, 3], 79000), 3);
  const vaporPressure = vp_from_spechum(90000, 0.012);
  near(vaporPressure, 1724.08, 0.1, 'vapour pressure');
  const dewpoint = dwp_from_vaporpres(vaporPressure);
  near(dewpoint - 273.15, 15.182, 0.02, 'dewpoint from vapour pressure');
});

test('ECAPE constants and AGL/MSL height conversion match the reference setup', () => {
  assert.equal(Constants.k2, 0.18);
  assert.equal(Constants.sigma, 1.1);
  const S = parseSounding(sample('koun-1999-05-04-00z.txt')).Sounding;
  const heights = S.H;
  const converted = ecape_heights_msl({ LFC: 406, EL: 10142 }, heights, S);
  assert.equal(converted.lfc_z, 768);
  assert.equal(converted.el_z, 10504);
});
