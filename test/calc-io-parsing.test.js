import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSounding, parseIemRaob } from '../src/core.js';
import { fixture, sample } from './helpers.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

/** koun-1999 sample rows, edited by `edit`, as SHARPpy text. */
function editedKoun(edit) {
  const base = sample('koun-1999-05-04-00z.txt');
  const [head, rest] = base.split('%RAW%');
  const rows = rest.split('%END%')[0].trim().split('\n').map((l) => l.split(',').map(Number));
  edit(rows);
  return head + '%RAW%\n' + rows.map((r) => ' ' + r.join(',\t')).join('\n') + '\n%END%\n';
}

test('missing winds are filled through u/v in log-p, not by interpolating the direction', () => {
  const s = parseSounding(editedKoun((r) => {
    r[2][4] = 350; r[2][5] = 40; // 925 mb
    r[3][4] = -9999; r[3][5] = -9999; // 921.7 mb
    r[4][4] = 10; r[4][5] = 40; // 892.4 mb
  }));
  const row = s.Sounding.Slice[3];
  near(row[4], 351.96, 0.05, 'direction');
  near(row[5], 39.78, 0.05, 'speed');
});

test('values above the last valid value of a column stay missing instead of being extrapolated', () => {
  const s = parseSounding(editedKoun((r) => {
    const n = r.length;
    for (let i = n - 4; i < n; i++) { r[i][4] = -9999; r[i][5] = -9999; }
  }));
  const S = s.Sounding.Slice;
  for (let i = S.length - 4; i < S.length; i++) {
    assert.equal(S[i][4], -9999);
    assert.equal(S[i][5], -9999);
    assert.ok(S[i][2] > -60 && S[i][2] < -40, 'temperature untouched');
  }
  assert.ok(S[S.length - 5][5] > 0, 'last valid wind kept');

  const t = parseSounding(editedKoun((r) => {
    const n = r.length;
    r[n - 1][4] = 250; r[n - 1][5] = 70; // the sample has no top wind; keep the row
    for (let i = n - 3; i < n; i++) { r[i][2] = -9999; r[i][3] = -9999; }
  }));
  const T = t.Sounding;
  for (let i = T.Slice.length - 3; i < T.Slice.length; i++) {
    assert.equal(T.Slice[i][2], -9999, 'temperature stays missing');
    assert.equal(T.Slice[i][6], -9999, 'no wet-bulb from missing data');
    assert.equal(T.T[i], -9999);
  }
});

test('IEM RAOB gaps are filled per column like SHARPpy', () => {
  const s = parseIemRaob(JSON.parse(fixture('iem-koax-2014061619.json')));
  const at = (p) => s.Sounding.Slice.find((r) => r[0] === p);
  // SHARPpy 1.4.0a5 interp.vec / interp.temp / interp.dwpt on the raw, per-field-masked profile
  for (const [p, wd, ws] of [[962, 149.33, 23.73], [889, 168.01, 45.08], [877, 173.45, 48.01]]) {
    near(at(p)[4], wd, 0.05, `${p} mb direction`);
    near(at(p)[5], ws, 0.05, `${p} mb speed`);
  }
  near(at(937)[2], 25.52, 0.01, '937 mb temperature');
  near(at(937)[3], 21.73, 0.01, '937 mb dewpoint');
  near(at(904.7)[2], 23.03, 0.01, '904.7 mb temperature');
  const i = s.Sounding.Slice.indexOf(at(937));
  assert.equal(s.Sounding.T[i], at(937)[2], 'T array follows the filled slice');
  assert.equal(s.Sounding.D[i], at(937)[3], 'D array follows the filled slice');
});

test('qc() treats NaN and undefined as missing', async () => {
  const { qc } = await import('../src/io/general.js');
  const { virtemp } = await import('../src/calc/skewtCalcs.js');
  assert.equal(qc(NaN), 0);
  assert.equal(qc(undefined), 0);
  assert.equal(qc(Infinity), 0);
  assert.equal(qc(-9999), 0);
  assert.equal(qc(0), 1);
  assert.equal(qc(-50.5), 1);
  assert.equal(virtemp(850, 20, NaN), 20, 'virtual temperature falls back to T');
  assert.equal(virtemp(850, 20, undefined), 20);
});

test('BUFKIT omega reaches the OM slice field in Pa/s', async () => {
  const { parseBufkit } = await import('../src/core.js');
  const { GetLayerByPres } = await import('../src/calc/skewtCalcs.js');
  const s = parseBufkit(fixture('rap_kdsm_2024052612.buf'), { forecastHour: 0 });
  assert.ok(s.Sounding.Slice.every((r) => r.length === 8), 'rows stay [P, H, T, D, WD, WS, WB, OM]');
  assert.equal(s.Sounding.Slice[0][7], -0.1, 'surface OMEG -0.10 Pa/s');
  // ln(p) interpolation between 728.4 hPa (-0.6) and 690.4 hPa (-0.9), as SHARPpy interp.
  near(GetLayerByPres(s.Sounding, 700).OM, -0.8227, 0.001, '700 mb omega');
  assert.ok(s.Sounding.Slice.some((r) => r[7] > 0) && s.Sounding.Slice.some((r) => r[7] < 0));
});

test('fromArrays stores omega in the OM slice field in Pa/s', async () => {
  const { fromArrays } = await import('../src/core.js');
  const s = fromArrays({
    pressure: [1000, 850, 700, 500, 300],
    height: [110, 1500, 3100, 5700, 9400],
    temperature: [25, 15, 6, -10, -40],
    dewpoint: [20, 12, 0, -25, -55],
    windDirection: [160, 200, 230, 250, 260],
    windSpeed: [10, 30, 40, 50, 70],
    omega: [0, 0, -0.2, -1, null],
  });
  assert.deepEqual(s.Sounding.Slice.map((r) => r[7]), [0, 0, -0.2, -1, -9999]);
  assert.equal(s.Sounding.OMEGA[2], 0.004, 'chart bar scale unchanged');
});

test('CM1 import keeps the header surface level and integrates pressure like CM1', async () => {
  const { exportSounding } = await import('../src/core.js');
  const { GetLayerByPres, GetLayerByHght } = await import('../src/calc/skewtCalcs.js');
  const s = parseSounding(sample('koun-1999-05-04-00z.txt'));
  const back = parseSounding(exportSounding(s, 'CM1').text);
  const [p, h, t, d] = back.Sounding.Slice[0];
  assert.equal(p, 959);
  assert.equal(h, 0);
  near(t, 22.3, 0.01, 'surface T');
  near(d, 19.1, 0.05, 'surface Td');
  const sfcH = s.Sounding.Slice[0][1];
  for (const lev of [850, 700, 500, 300]) {
    const orig = GetLayerByPres(s.Sounding, lev);
    const rt = GetLayerByHght(back.Sounding, orig.H - sfcH, false);
    near(rt.P, lev, 0.6, `${lev} mb pressure after the round trip`);
    near(rt.T, orig.T, 0.1, `${lev} mb temperature after the round trip`);
  }
});

test('WRF title coordinates are parsed with their hemisphere', () => {
  const wrf = (title) => parseSounding(sample('koun-1999-05-04-00z.txt').replace(/%TITLE%\r?\n[^\n]*/, `%TITLE%\n ${title}`));
  assert.deepEqual(wrf('WRF FORECAST AT: 35.22N, 97.44W').Coords, { lat: 35.22, lon: -97.44 });
  assert.deepEqual(wrf('WRF FORECAST AT: 33.90S, 151.20E').Coords, { lat: -33.9, lon: 151.2 });
});

test('fromArrays: virtual-temperature heights, per-level height fill, Bolton RH', async () => {
  const { fromArrays } = await import('../src/core.js');
  const base = sample('koax-2014-06-16-19z.txt');
  const rows = base.split('%RAW%')[1].split('%END%')[0].trim().split('\n').map((l) => l.split(',').map(Number));
  const col = (c) => rows.map((r) => r[c]);
  const profile = { pressure: col(0), temperature: col(2), dewpoint: col(3), windDirection: col(4), windSpeed: col(5) };
  const i500 = rows.findIndex((r) => r[0] <= 500);
  // MetPy thickness_hydrostatic with mixing ratio, integrated level by level: 5818.8 m (observed 5820)
  const noH = fromArrays(profile, { elevation: rows[0][1] });
  near(noH.Sounding.Slice[i500][1], 5818.8, 1, '500 mb height');

  const heights = col(1);
  const i889 = rows.findIndex((r) => r[0] === 889);
  const i844 = rows.findIndex((r) => r[0] === 844);
  heights[i889] = null;
  heights[i844] = null;
  const part = fromArrays({ ...profile, height: heights });
  near(part.Sounding.Slice[i889][1], rows[i889][1], 10, '889 mb height filled');
  near(part.Sounding.Slice[i844][1], rows[i844][1], 10, '844 mb height filled');

  const rh = fromArrays({ pressure: [1000, 900], temperature: [30, 20], relativeHumidity: [20, 50], height: [0, 1000] });
  // Bolton (1980) e_s = 6.112 exp(17.67 T / (T + 243.5)) and its exact inverse (MetPy's dewpoint
  // formula): 30 degC / 20 % -> 4.617 degC, 20 degC / 50 % -> 9.270 degC (MetPy 1.7.1: 4.580, 9.256)
  near(rh.Sounding.Slice[0][3], 4.617, 0.002, 'Td from 20 % RH');
  near(rh.Sounding.Slice[1][3], 9.270, 0.002, 'Td from 50 % RH');
});

test('VWP resample samples the background at the same MSL height', async () => {
  const { buildVwpSounding, parseVWP } = await import('../src/core.js');
  const { GetLayerByHght } = await import('../src/calc/skewtCalcs.js');
  const bytes = fixture('OAX_NVW_2024_05_26_12_01_43', null);
  const bg = parseSounding(sample('koax-2014-06-16-19z.txt'));
  const radarMsl = parseVWP(bytes).radar.height_ft * 0.3048;
  const atRadar = GetLayerByHght(bg.Sounding, radarMsl, false);
  const s = buildVwpSounding(bytes, { background: bg, resample: true });
  near(s.Sounding.Slice[0][0], atRadar.P, 0.01, 'surface pressure');
  near(s.Sounding.Slice[0][2], atRadar.T, 0.01, 'surface temperature');
});

test('VWP resample keeps legitimate zero values from the background', async () => {
  const { buildVwpSounding } = await import('../src/core.js');
  const bytes = fixture('OAX_NVW_2024_05_26_12_01_43', null);
  const bg = parseSounding(editedKoun(() => {}).replace(/%RAW%[\s\S]*%END%/, `%RAW%
 1000, 100, 0, 0, 0, 0
 900, 950, 0, -1, 360, 10
 700, 3000, -10, -20, 270, 30
 500, 5600, -25, -40, 260, 40
 300, 9200, -45, -60, 250, 60
%END%`));
  const s = buildVwpSounding(bytes, { background: bg, resample: true });
  // radar at 1262 ft = 385 m MSL: between the 0 C levels, so T is 0 C (not the ISA 12.5 C)
  assert.equal(s.Sounding.Slice[0][2], 0);
});

test('VWP lowest-gate QC needs a real surface wind and catches both rotations', async () => {
  const { buildVwpSounding, parseVWP } = await import('../src/core.js');
  const bytes = fixture('OAX_NVW_2024_05_26_12_01_43', null);
  const P = parseVWP(bytes);
  const gates = P.profiles[P.times[0]];
  gates[0].direction_deg = 360;
  gates[0].speed_kts = 20;
  const noBg = buildVwpSounding(P);
  assert.deepEqual(noBg.Sounding.Slice[1].slice(4, 6), [360, 20], 'no background: radar gate kept');
  assert.equal(gates[0].direction_deg, 360, 'parse result not modified');

  // KOAX background surface wind 150/23; a gate at 60/23 is 90 deg counter-clockwise of it
  const bg = parseSounding(sample('koax-2014-06-16-19z.txt'));
  gates[0].direction_deg = 60;
  gates[0].speed_kts = 23;
  const withBg = buildVwpSounding(P, { background: bg });
  assert.equal(withBg.Sounding.Slice[1][4], gates[1].direction_deg, 'replaced by the second gate direction');
  assert.equal(withBg.Sounding.Slice[1][5], (gates[1].speed_kts + 23) / 2);
});

test('VWP gate heights use 1.852 km per nautical mile', async () => {
  const { parseVWP } = await import('../src/core.js');
  const P = parseVWP(fixture('OAX_NVW_2024_05_26_12_01_43', null));
  const top = P.profiles[P.times[0]].find((g) => g.slant_range_nm === 39.94 && g.elev_angle_deg === 5.1);
  // 4/3-earth beam height, Doviak and Zrnic: 39.94 nmi = 73.969 km at 5.1 deg -> 6.8947 km
  assert.equal(top.altitude_km_agl, 6.895);
});
