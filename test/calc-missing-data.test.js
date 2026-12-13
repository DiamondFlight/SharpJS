import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GetLayerByPres, LiftParcel, GetSWV, GetParams } from '../src/calc/skewtCalcs.js';
import { fromArrays, analyze, parseBufkit, parseSounding } from '../src/core.js';
import { fixture, sample } from './helpers.js';

// Minimal raw sounding: rows are [P, H, T, D, WD, WS, WB, OM].
function snd(rows) {
  return { Slice: rows.map((r) => r.slice()), P: rows.map((r) => r[0]) };
}

test('SFC falls back to the first valid temperature when no row has a dewpoint (SHARPpy prof.sfc)', () => {
  const S = snd([
    [1000, 100, 20, -9999, 180, 10, -9999, 0],
    [850, 1500, 10, -9999, 200, 20, -9999, 0],
    [500, 5600, -15, -9999, 250, 40, -9999, 0],
  ]);
  const sfc = GetLayerByPres(S, 'SFC');
  assert.equal(sfc.P, 1000);
  assert.equal(sfc.H, 100);

  const a = analyze(fromArrays({
    pressure: [1000, 925, 850, 700, 500, 300],
    height: [100, 780, 1500, 3100, 5700, 9300],
    temperature: [25, 20, 15, 5, -12, -40],
    windDirection: [180, 190, 200, 220, 250, 270],
    windSpeed: [10, 20, 25, 30, 40, 60],
  }));
  assert.equal(a.surface.pressure, 1000);
  assert.ok(Number.isFinite(a.kinematics.layers['0-1km'].srh), 'surface-based SRH is computed');
});

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (tol ${tol})`);

test('the LFC is the base of the highest positive area, as SHARPpy parcelx', () => {
  const buf = fixture('rap_kdsm_2024052612.buf');
  // RAP KDSM 14Z ML: SHARPpy LFC 6900 m, CIN -113 (largest-area rule gave 2529 m).
  const ml = LiftParcel(parseBufkit(buf, { forecastHour: 2 }).Sounding, 'ML', 0, false);
  near(ml.LFC, 6900, 300, 'ML LFC');
  near(ml.CINH, -113, 10, 'ML CIN');
  // RAP KDSM 05Z SB: SHARPpy LFC 6581 m, CIN -117 (largest-area rule gave 2622 m / -94).
  const sb = LiftParcel(parseBufkit(buf, { forecastHour: 17 }).Sounding, 'SB', 0, false);
  near(sb.LFC, 6581, 300, 'SB LFC');
  near(sb.CINH, -117, 10, 'SB CIN');
  // A sliver at the tropopause does not move the LFC (KOUN 2013 MU, SHARPpy 1518 m).
  const mu = LiftParcel(parseSounding(sample('koun-2013-05-20-12z.txt')).Sounding, 'MU', 0, false);
  near(mu.LFC, 1518, 60, 'KOUN 2013 MU LFC');
});

test('NCAPE is missing when the parcel has no EL (KOUN 1999 is buoyant at the data top; SHARPpy masks it)', () => {
  const s = parseSounding(sample('koun-1999-05-04-00z.txt'));
  const sb = LiftParcel(s.Sounding, 'SB', 0, false);
  assert.equal(sb.EL, -9999);
  assert.equal(sb.NCape, '--');
  assert.equal(analyze(s).parcels.SB.ncape, null);
  const koax = LiftParcel(parseSounding(sample('koax-2014-06-16-19z.txt')).Sounding, 'SB', 0, false);
  assert.ok(koax.NCape > 0, `KOAX SB NCAPE ${koax.NCape}`);
});

// Set the dewpoint to -9999 on every %RAW% row above (at lower pressure than) pCut.
const dropDewAbove = (txt, pCut) => {
  const [head, rest] = txt.split('%RAW%');
  const [body, tail] = rest.split('%END%');
  const rows = body.trim().split(/\r?\n/).map((l) => {
    const c = l.split(',').map((x) => x.trim());
    if (Number(c[0]) < pCut) c[3] = '-9999.00';
    return c.join(', ');
  });
  return `${head}%RAW%\n${rows.join('\n')}\n%END%${tail}`;
};

test('ECAPE is missing, not inflated, when the dewpoints end below the EL', () => {
  const txt = sample('koun-2013-05-20-12z.txt');
  const full = LiftParcel(parseSounding(txt).Sounding, 'SB', 0, true);
  assert.ok(full.ECape.Cape > 1000 && full.ECape.Cape < full.Cape, `intact ECAPE ${full.ECape.Cape}`);
  // Dewpoints missing above 400 mb (EL near 200 mb) gave ECAPE 4828 with CAPE 1886.
  const cut = LiftParcel(parseSounding(dropDewAbove(txt, 400)).Sounding, 'SB', 0, true);
  assert.equal(cut.ECape.Cape, '--');
  assert.equal(cut.ECape.Path, false);
  near(cut.Cape, full.Cape, 0.02 * full.Cape, 'CAPE unaffected');
  // Dewpoints missing only above the EL: unchanged.
  const above = LiftParcel(parseSounding(dropDewAbove(txt, 200)).Sounding, 'SB', 0, true);
  near(above.ECape.Cape, full.ECape.Cape, 1, 'ECAPE with Td missing above the EL');
});

test('ecape_heights_msl uses the LiftParcel surface (first row with P/H/T/Td) as the AGL datum', async () => {
  const { ecape_heights_msl } = await import('../src/calc/ecapeCalc.js');
  const S = snd([
    [965, 350, 27.8, -9999, 150, 23, -9999, 0],
    [962, 377, 27.4, -9999, 150, 24, -9999, 0],
    [950, 480, 26.5, 20.0, 155, 25, 22, 0],
    [500, 5800, -10, -20, 250, 50, -12, 0],
  ]);
  assert.equal(GetLayerByPres(S, 'SFC').H, 480);
  assert.deepEqual(ecape_heights_msl({ LFC: 1000, EL: 10000 }, [480, 5800], S), { lfc_z: 1480, el_z: 10480 });
});

test('GetSWV is missing for a missing (NaN) storm motion instead of using 0 kt', () => {
  const S = parseSounding(sample('koun-2013-05-20-12z.txt')).Sounding;
  assert.ok(Number.isNaN(GetSWV(S, 0, 1000, 'Hght', { x: NaN, y: NaN }).SWV));
  assert.ok(Number.isFinite(GetSWV(S, 0, 1000, 'Hght', { x: 0, y: 0 }).SWV));
});

test('Low/Mid RelH are missing, not NaN, when the layer top is above the data (SHARPpy masks mean_relh)', async () => {
  const { mean_relh } = await import('../src/calc/skewtCalcs.js');
  const txt = sample('koun-1999-05-04-00z.txt');
  const [head, rest] = txt.split('%RAW%');
  const [body, tail] = rest.split('%END%');
  const rows = body.trim().split(/\r?\n/).filter((l) => Number(l.split(',')[0]) >= 850);
  const s = parseSounding(`${head}%RAW%\n${rows.join('\n')}\n%END%${tail}`);
  assert.ok(Number.isNaN(mean_relh(s.Sounding, 809, 609)));
  // A layer that only partly leaves the data is masked too (SHARPpy checks ptop).
  assert.ok(Number.isNaN(mean_relh(s.Sounding, 900, 800)));
  const a = analyze(s);
  assert.equal(a.raw.inset['Mid RelH'], '--');
  assert.ok(Number.isFinite(a.raw.inset['Low RelH']));
});

test('RFTI and Fosberg are missing without a surface wind (SHARPpy fosberg masked)', () => {
  const txt = sample('koun-1999-05-04-00z.txt');
  const [head, rest] = txt.split('%RAW%');
  const [body, tail] = rest.split('%END%');
  const rows = body.trim().split(/\r?\n/).map((l, i) => {
    const c = l.split(',').map((x) => x.trim());
    if (i === 0) { c[4] = '-9999'; c[5] = '-9999'; }
    return c.join(', ');
  });
  const s = parseSounding(`${head}%RAW%\n${rows.join('\n')}\n%END%${tail}`);
  assert.equal(GetParams({ Sounding: s }, 'Fosberg'), '--');
  assert.equal(GetParams({ Sounding: s }, 'RFTI'), '--');
  const intact = parseSounding(txt);
  assert.ok(Number.isFinite(GetParams({ Sounding: intact }, 'Fosberg')));
  assert.ok(Number.isFinite(GetParams({ Sounding: intact }, 'RFTI')));
});

test('VWP lowest-gate QC skips the direction test against a calm background surface wind', async () => {
  const { buildVwpSounding } = await import('../src/io/vwp.js');
  const mk = (levels) => ({ radar: { latitude: 39.79, longitude: -104.55, height_ft: 5000, vcp: 215, mode: 'precipitation' }, scan: { volume_time: '2021-12-30T12:00:00Z' }, times: ['1200'], profiles: { '1200': levels }, metadata: {} });
  const lv = (h, d, s) => ({ altitude_km_agl: h, direction_deg: d, speed_kts: s, rms_kts: 2 });
  const bgWith = (wd, ws) => {
    const lines = sample('kdnr-2021-12-30-12z.txt').split('\n');
    const i = lines.findIndex((l) => l.includes('%RAW%')) + 1;
    const v = lines[i].split(',');
    v[4] = ` ${wd}`; v[5] = ` ${ws}`;
    lines[i] = v.join(',');
    return parseSounding(lines.join('\n'));
  };
  // Calm 0/0 surface: a 200/20 lowest gate is kept (it became 220/13).
  const calm = buildVwpSounding(mk([lv(0.1, 200, 20), lv(0.3, 220, 26)]), { background: bgWith(0, 0) });
  assert.deepEqual([calm.Sounding.W[1].WD, calm.Sounding.W[1].WS], [200, 20]);
  // A real 10 kt surface wind 100 deg away still triggers the replacement.
  const windy = buildVwpSounding(mk([lv(0.1, 200, 20), lv(0.3, 220, 26)]), { background: bgWith(100, 10) });
  assert.equal(windy.Sounding.W[1].WD, 220);
});

test('parser-filled T/Td rows are skipped by the ML means and DCAPE like SHARPpy masked rows (IEM KOAX)', async () => {
  const { parseIemRaob } = await import('../src/core.js');
  const s = parseIemRaob(JSON.parse(fixture('iem-koax-2014061619.json')));
  assert.ok(s.Sounding.FilledT.length > 0 && s.Sounding.FilledD.length > 0, 'wind-only rows are marked as filled');
  const a = analyze(s);
  // SHARPpy 1.4.0a5 on the raw per-field-masked data: ML CAPE 4274, ML CIN -54.8, DCAPE 1530.
  near(a.parcels.ML.cape, 4274, 40, 'ML CAPE');
  near(a.downdraft.dcape, 1530, 15, 'DCAPE');
  // A complete sounding has nothing filled.
  const k = parseSounding(sample('koax-2014-06-16-19z.txt'));
  assert.deepEqual([k.Sounding.FilledT.length, k.Sounding.FilledD.length], [0, 0]);
});
