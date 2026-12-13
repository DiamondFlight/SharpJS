import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSounding } from '../src/core.js';
import { GetLayerByPres, GetDCape, EffInflowCalc, LiftParcel, virtemp } from '../src/calc/skewtCalcs.js';
import { sample } from './helpers.js';

const load = (name) => parseSounding(sample(name)).Sounding;
const oun = load('koun-1999-05-04-00z.txt');
const oax = load('koax-2014-06-16-19z.txt');
const buf = load('kbuf-2014-11-18-12z.txt');

test('layer virtual temperature uses the level\'s own pressure (SHARPpy vtmp)', () => {
  for (const S of [oun, oax]) {
    for (const p of [850, 700, 500]) {
      const L = GetLayerByPres(S, p);
      assert.ok(Math.abs(L.VT - virtemp(L.P, L.T, L.D)) < 0.02, `VT at ${p} hPa`);
    }
  }
  // SHARPpy interp.vtmp(prof, 700) = 12.74 C on KOAX.
  assert.ok(Math.abs(GetLayerByPres(oax, 700).VT - 12.74) < 0.02);
});

test('DCAPE uses SHARPpy\'s source layer (100 hPa p-weighted theta-e, layer middle)', () => {
  // SHARPpy 1.4.0a5 params.dcape: KOUN 1999 702.8 J/kg from 751.0 hPa, KOAX 1495.4 from 558.2.
  const a = GetDCape(oun);
  assert.equal(a.StartPres.P, 751);
  assert.ok(Math.abs(a.DCape - 702.8) < 3, `KOUN DCAPE ${a.DCape}`);
  const b = GetDCape(oax);
  assert.ok(Math.abs(b.StartPres.P - 558.2) < 0.05, `KOAX source ${b.StartPres.P}`);
  assert.ok(Math.abs(b.DCape - 1495.4) < 5, `KOAX DCAPE ${b.DCape}`);
  // SHARPpy KBUF 34.8 from 875 hPa.
  const c = GetDCape(buf);
  assert.equal(c.StartPres.P, 875);
  assert.ok(Math.abs(c.DCape - 34.8) < 2, `KBUF DCAPE ${c.DCape}`);
});

test('DCAPE trace runs in 1 hPa steps from the source to the surface', () => {
  const d = GetDCape(oun);
  const sfc = GetLayerByPres(oun, 'SFC');
  assert.equal(d.PresTrace.length, d.TempTrace.length);
  assert.equal(d.PresTrace[0], d.StartPres.P);
  assert.equal(d.PresTrace[d.PresTrace.length - 1], sfc.P);
  for (let i = 1; i < d.PresTrace.length - 1; i++) {
    assert.equal(d.PresTrace[i], d.StartPres.P + i);
  }
  // DownT is the trace's surface temperature (SHARPpy 12.37 C = 54 F).
  assert.equal(d.DownT, 54);
});

test('effective inflow layer is searched on native levels and ends at the last passing level', () => {
  // SHARPpy 1.4.0a5 effective_inflow_layer: 959.0 - 813.8 hPa.
  const e = EffInflowCalc(oun, GetLayerByPres(oun, 'SFC'));
  assert.deepEqual(e, { Bot: 959, Top: 813.8, isSfc: true });
  assert.ok(oun.Slice.some((r) => r[0] === e.Top), 'top is a native level');
  const passes = (N) => N === true || (!!N && typeof N == 'object' && N.Cape >= 100 && N.CINH > -250);
  assert.ok(passes(LiftParcel(oun, 'EFF', e.Top, false)), 'top level qualifies');
});

test('effective inflow layer is absent when the MU parcel does not qualify', () => {
  assert.equal(EffInflowCalc(buf, GetLayerByPres(buf, 'SFC')), false);
});
