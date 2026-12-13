// Regression tests for edge inputs: saturated surfaces, missing heights or dew points aloft,
// soundings that end inside a buoyant sliver.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/calc/skewtCalcs.js';
import { analyze, parseSounding } from '../src/core.js';
import { fixture, sample } from './helpers.js';

// Rewrite the %RAW% rows of a SHARPpy text sounding; fn gets [P, H, T, D, WD, WS] and its row
// index, and returns a row, or null to drop it.
function editRows(txt, fn) {
  return txt.replace(/%RAW%([\s\S]*?)%END%/, (m, body) => '%RAW%\n' + body.split(/\r?\n/)
    .filter((l) => l.split(',').length >= 6)
    .map((l, i) => fn(l.split(',').map(Number), i))
    .filter(Boolean)
    .map((r) => r.join(', '))
    .join('\n') + '\n%END%');
}
const saturateSfc = (txt) => editRows(txt, (r, i) => (i === 0 ? [r[0], r[1], r[2], r[2], r[4], r[5]] : r));

test('a saturated surface row (T == Td) gives an LCL at 0 m instead of a crash', () => {
  const a = analyze(parseSounding(saturateSfc(sample('koax-2014-06-16-19z.txt'))));
  assert.equal(a.parcels.SB.lcl, 0);
  const S = parseSounding(saturateSfc(sample('koax-2014-06-16-19z.txt'))).Sounding;
  const L = C.GetLayerByHght(S, 1e-12);
  assert.equal(L.OutOfRange, false);
  assert.ok(Math.abs(L.P - C.GetLayerByPres(S, 'SFC').P) < 1e-9);
});

test('parcel Bunkers is used when the data end in a filtered sliver above a real MU EL', () => {
  // KOUN 2013-05-20 12Z with a thin buoyant sliver above the main EL, cut at 167 hPa inside it.
  // SHARPpy: MU EL 12346 m, Bunkers RM u/v 23.23/6.13 kt (the intact sounding gives the same).
  const a = analyze(parseSounding(fixture('koun-2013-sliver-top.txt')));
  assert.ok(Math.abs(a.parcels.MU.el - 12346) < 20, `MU EL ${a.parcels.MU.el}`);
  const RM = a.raw.motions.RM;
  assert.ok(Math.abs(RM.x - 23.23) < 0.05 && Math.abs(RM.y - 6.13) < 0.05, `RM ${RM.x}/${RM.y}`);
});

test('a lapse rate over a layer shallower than 1 m is missing (Sfc-LFC with the LFC 8 mm up)', () => {
  const txt = editRows(sample('koun-2013-05-20-12z.txt'), (r, i) => (i === 0 ? [r[0], r[1], 26, 26, r[4], r[5]] : r));
  const S = parseSounding(txt).Sounding;
  const lfc = C.LiftParcel(S, 'SB', 0, false).LFC;
  assert.ok(lfc >= 0 && lfc < 1, `SB LFC ${lfc}`);
  assert.equal(C.LapseRateHght(S, 'SFC', lfc, false, 100), '--');
  assert.equal(C.LapseRateHght(S, 'SFC', lfc, true, 100), '--');
  assert.equal(typeof C.LapseRateHght(S, 'SFC', 3000, false, 100), 'number');
});

test('heights missing above 600 mb do not drop the moist-ascent CIN (no 500 mb height)', () => {
  const intact = parseSounding(sample('koax-2014-06-16-19z.txt')).Sounding;
  const cut = parseSounding(editRows(sample('koax-2014-06-16-19z.txt'), (r) => (r[0] < 600 ? [r[0], -9999, ...r.slice(2)] : r))).Sounding;
  for (const type of ['SB', 'ML', 'MU']) {
    const a = C.LiftParcel(intact, type, 0, false).CINH;
    const b = C.LiftParcel(cut, type, 0, false).CINH;
    assert.ok(Math.abs(a - b) < 0.5, `${type} CIN ${b} vs intact ${a}`);
  }
});

test('a freezing level whose height is missing is reported missing, not -9999', () => {
  const txt = editRows(sample('koax-2014-06-16-19z.txt'), (r) => (r[0] < 600 ? [r[0], -9999, ...r.slice(2)] : r));
  const a = analyze(parseSounding(txt));
  const flat = JSON.stringify(a, (k, v) => (k === 'raw' ? undefined : v));
  assert.match(flat, /"freezingLevel":null/);
  assert.doesNotMatch(flat, /-9999/);
});

test('the radiation fog point is missing when the dew point is missing at the LCL', () => {
  const rfp = (txt) => {
    const P = parseSounding(txt);
    return C.GetParams({ Sounding: P, Parcels: { SB: C.LiftParcel(P.Sounding, 'SB', 0, false) } }, 'RFP');
  };
  assert.equal(typeof rfp(sample('kdnr-2021-12-30-12z.txt')), 'number');
  const cut = editRows(sample('kdnr-2021-12-30-12z.txt'), (r) => (r[0] < 700 ? [r[0], r[1], r[2], -9999, r[4], r[5]] : r));
  assert.equal(rfp(cut), '--');
});

test('a sounding without any dew point gives missing moisture values, not garbage', () => {
  const txt = editRows(sample('koax-2014-06-16-19z.txt'), (r) => [r[0], r[1], r[2], -9999, r[4], r[5]]);
  const a = analyze(parseSounding(txt));
  const flat = JSON.stringify(a, (k, v) => (k === 'raw' ? undefined : v));
  for (const k of ['pwat', 'meanMixingRatio', 'lclTempF']) assert.match(flat, new RegExp(`"${k}":null`), k);
  assert.doesNotMatch(flat, /-1[0-9]{4}\b|-99\d\d|NaN/);
  const S = parseSounding(txt);
  assert.ok(Number.isNaN(C.GetParams({ Sounding: S }, 'WBGT')));
  assert.ok(Number.isNaN(C.GetParams({ Sounding: S }, 'MaxWB')));
});
