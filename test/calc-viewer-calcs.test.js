// Regression tests for viewer (engine.js) calculation fixes.
// engine.js imports Plotly and touches the DOM, so the pure helpers under test are lifted out of
// its source text and rebuilt with their dependencies passed in explicitly.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseSounding } from '../src/core.js';
import * as C from '../src/calc/skewtCalcs.js';
import { KTStoMPS } from '../src/io/general.js';
import { sample } from './helpers.js';

const engineSrc = fs.readFileSync(new URL('../src/viewer/engine.js', import.meta.url), 'utf8');

function extract(name, deps) {
  const start = engineSrc.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `engine.js has no function ${name}`);
  let i = engineSrc.indexOf('{', start);
  for (let depth = 0; i < engineSrc.length; i++) {
    if (engineSrc[i] === '{') depth++;
    else if (engineSrc[i] === '}' && --depth === 0) break;
  }
  const body = engineSrc.slice(start, i + 1);
  return new Function(...Object.keys(deps), `${body}; return ${name};`)(...Object.values(deps));
}

const load = (name) => parseSounding(sample(name)).Sounding;

test('PBL_Top uses raw levels like SHARPpy params.pbl_top', () => {
  const PBL_Top = extract('PBL_Top', { GetLayerByPres: C.GetLayerByPres, theta: C.theta, virtemp: C.virtemp, qc: C.qc });
  // SHARPpy 1.4.0a5 pbl_top on the bundled samples
  const expected = {
    'koun-1999-05-04-00z.txt': 892.4,
    'koun-2013-05-20-12z.txt': 937.5,
    'koax-2014-06-16-19z.txt': 904.7,
    'kbuf-2014-11-18-12z.txt': 835,
    'kdnr-2021-12-30-12z.txt': 825,
  };
  for (const [name, p] of Object.entries(expected)) {
    assert.ok(Math.abs(PBL_Top(load(name)) - p) < 0.05, name);
  }
});

test('inferred_temp_adv squares the mean wind in m/s like SHARPpy', () => {
  const ConvertCartToPolarReal = extract('ConvertCartToPolarReal', { Mag: C.Mag });
  const tadv = extract('inferred_temp_adv', {
    GetLayerByPres: C.GetLayerByPres, CtoK: C.CtoK, MeanWind: C.MeanWind, ConvertCartToPolarReal, KTStoMPS,
  });
  // SHARPpy inferred_temp_adv(prof, dp=-50, lat=35), first two layers (K/h)
  const r = tadv({ Sounding: load('koun-1999-05-04-00z.txt') }, -50, 35).temp_adv;
  assert.ok(Math.abs(r[0] - 3.52) < 0.1, `layer 1: ${r[0]}`);
  assert.ok(Math.abs(r[1] - 11.82) < 0.1, `layer 2: ${r[1]}`);
});

test('customMotionVector accepts a 0 kt storm motion', () => {
  const vec = (speed) => extract('customMotionVector', {
    customMotionInput: { direction: 240, speed }, clamp: C.clamp, ConvertPolartoCart: C.ConvertPolartoCart,
  })();
  assert.equal(C.Mag(vec(0)), 0);
  assert.equal(C.Mag(vec('0')), 0);
  assert.ok(Math.abs(C.Mag(vec('')) - 10) < 1e-9);
  assert.ok(Math.abs(C.Mag(vec(15)) - 15) < 1e-9);
});
