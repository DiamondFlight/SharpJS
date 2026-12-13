/**
 * Plain arrays → SharpJS sounding. This is the entry point for apps that already have a profile
 * in memory (model output, a radiosonde decoder, a database row, …).
 */
import { Process } from './sharppy.js';
import { withLocation } from './location.js';

const MISSING = -9999;
const KT_PER = { kt: 1, 'm/s': 1.943844, mph: 0.868976, 'km/h': 0.539957 };

const num = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));
const ok = (v) => Number.isFinite(v) && v !== MISSING;

/**
 * Convert a temperature value from the selected unit to Celsius.
 * @param {number} v Temperature value (in the unit named by unit).
 * @param {string} unit Input temperature unit: C, K, or F.
 * @returns {number} Temperature (in °C), or NaN when v is invalid.
 */
function toCelsius(v, unit) {
  if (!ok(v)) return NaN;
  if (unit === 'K') return v - 273.15;
  if (unit === 'F') return ((v - 32) * 5) / 9;
  return v;
}

/** Saturation vapour pressure (hPa) over water, Bolton (1980) as in MetPy. */
const satVapor = (tC) => 6.112 * Math.exp((17.67 * tC) / (tC + 243.5));

/** Dewpoint (°C) from temperature (°C) and relative humidity (%), the inverse of satVapor (MetPy). */
function dewFromRh(tC, rh) {
  const lnE = Math.log((rh / 100) * satVapor(tC) / 6.112);
  return (243.5 * lnE) / (17.67 - lnE);
}

/** Virtual temperature (°C) of a level, from its dewpoint when one is available. */
function virtualTempC(l) {
  if (!ok(l.t)) return NaN;
  if (!ok(l.d)) return l.t;
  const e = satVapor(l.d);
  const w = (0.622 * e) / (l.p - e);
  return (l.t + 273.15) * (1 + w / 0.622) / (1 + w) - 273.15;
}

/** Hypsometric thickness (m) between a lower and an upper level, with the layer-mean virtual temperature. */
function thickness(lower, upper) {
  const t0 = ok(virtualTempC(lower)) ? virtualTempC(lower) : virtualTempC(upper);
  const t1 = ok(virtualTempC(upper)) ? virtualTempC(upper) : t0;
  const tMeanK = ((ok(t0) ? t0 : 15) + (ok(t1) ? t1 : 15)) / 2 + 273.15;
  return (287.05 / 9.80665) * tMeanK * Math.log(lower.p / upper.p);
}

/**
 * Fill missing heights (m) with the hypsometric equation. With no heights at all the first level
 * is at `elevation`; otherwise each missing height is integrated from the nearest valid one below
 * (or, under the lowest valid height, downward from it).
 */
function fillHeights(levels, elevation) {
  let first = levels.findIndex((l) => ok(l.h));
  if (first === -1) {
    first = 0;
    levels[0].h = elevation;
  }
  for (let i = first - 1; i >= 0; i--) levels[i].h = levels[i + 1].h - thickness(levels[i], levels[i + 1]);
  for (let i = first + 1; i < levels.length; i++) {
    if (!ok(levels[i].h)) levels[i].h = levels[i - 1].h + thickness(levels[i - 1], levels[i]);
  }
}

/**
 * Build a sounding from parallel arrays (one entry per level, any vertical order).
 *
 * @param {object} profile
 * @param {number[]} profile.pressure          hPa (mb), required
 * @param {number[]} [profile.height]          m above sea level (missing heights are computed from p, T and Td)
 * @param {number[]} profile.temperature       °C unless options.units.temperature says otherwise
 * @param {number[]} [profile.dewpoint]        °C (same unit as temperature) …
 * @param {number[]} [profile.relativeHumidity] … or relative humidity in %
 * @param {number[]} [profile.windDirection]   degrees the wind blows from …
 * @param {number[]} [profile.windSpeed]       … and speed (kt unless options.units.windSpeed)
 * @param {number[]} [profile.u]               … or u/v components (m/s unless options.units.windSpeed)
 * @param {number[]} [profile.v]
 * @param {number[]} [profile.omega]           vertical velocity, Pa/s
 * @param {object} [options]
 * @param {string} [options.title]
 * @param {{ lat: number, lon: number }} [options.location]
 * @param {number} [options.elevation=0]       surface height (m) when heights must be computed
 * @param {{ temperature?: 'C'|'K'|'F', windSpeed?: 'kt'|'m/s'|'mph'|'km/h' }} [options.units]
 * @param {boolean} [options.isModel]          gridded model data: skip the hodograph thinning used for
 *                                             high-resolution observations
 * @param {boolean} [options.isDropsonde]      use the dropsonde layout
 * @returns {object} sounding
 */
export function fromArrays(profile, options = {}) {
  if (!profile || !Array.isArray(profile.pressure)) throw new Error('SharpJS: fromArrays needs a pressure array');
  const n = profile.pressure.length;
  if (!Array.isArray(profile.temperature) || profile.temperature.length !== n) {
    throw new Error('SharpJS: temperature must be an array the same length as pressure');
  }
  const units = options.units || {};
  const hasUV = Array.isArray(profile.u) && Array.isArray(profile.v);
  const speedUnit = units.windSpeed || (hasUV && !Array.isArray(profile.windSpeed) ? 'm/s' : 'kt');
  const toKt = KT_PER[speedUnit];
  if (!toKt) throw new Error(`SharpJS: unknown wind speed unit ${speedUnit}`);

  let levels = [];
  for (let i = 0; i < n; i++) {
    const p = num(profile.pressure[i]);
    if (!ok(p) || p <= 0 || p > 1100) continue;
    const t = toCelsius(num(profile.temperature[i]), units.temperature);
    let d = NaN;
    if (Array.isArray(profile.dewpoint)) {
      d = toCelsius(num(profile.dewpoint[i]), units.temperature);
    } else if (Array.isArray(profile.relativeHumidity) && ok(t)) {
      const rh = num(profile.relativeHumidity[i]);
      if (ok(rh) && rh > 0) d = dewFromRh(t, Math.min(100, rh));
    }
    let wd = NaN;
    let ws = NaN;
    if (Array.isArray(profile.windDirection) && Array.isArray(profile.windSpeed)) {
      wd = num(profile.windDirection[i]);
      ws = num(profile.windSpeed[i]) * toKt;
    } else if (hasUV) {
      const u = num(profile.u[i]);
      const v = num(profile.v[i]);
      if (ok(u) && ok(v)) {
        ws = Math.hypot(u, v) * toKt;
        wd = ((Math.atan2(-u, -v) * 180) / Math.PI + 360) % 360;
      }
    }
    const om = Array.isArray(profile.omega) ? num(profile.omega[i]) : NaN;
    levels.push({ p, h: Array.isArray(profile.height) ? num(profile.height[i]) : NaN, t, d, wd, ws, om });
  }
  levels.sort((a, b) => b.p - a.p);
  levels = levels.filter((l, i) => i === 0 || l.p < levels[i - 1].p);
  if (levels.length < 2) throw new Error('SharpJS: need at least two levels with valid pressure');

  if (!levels.every((l) => ok(l.h))) fillHeights(levels, num(options.elevation) || 0);

  const cell = (v, digits = 4) => (ok(v) ? String(Math.round(v * 10 ** digits) / 10 ** digits) : String(MISSING));
  const title = options.title || 'Custom Sounding';
  const rows = levels.map((l) => ` ${cell(l.p)},\t${cell(l.h)},\t${cell(l.t)},\t${cell(l.d)},\t${cell(l.wd)},\t${cell(l.ws)}`);
  const text = `%TITLE%
${title}

     LEVEL       HGHT       TEMP       DWPT       WDIR       WSPD
-------------------------------------------------------------------
%RAW%
${rows.join('\n')}
%END%`;
  const sounding = Process(text);
  sounding.Title = title;
  sounding.STitle = title;

  // Sounding.OMEGA holds omega in the scale the chart's omega bars expect: -omega(Pa/s) / 50.
  // The slice OM field (index 7) holds omega in Pa/s (negative = upward), like the other sources.
  const omegas = levels.map((l) => (ok(l.om) ? Math.round(200 * -l.om) / 10000 : 0));
  if (sounding.Sounding.Slice.length === levels.length) {
    sounding.Sounding.OMEGA = omegas;
    if (Array.isArray(profile.omega)) {
      sounding.Sounding.Slice.forEach((row, i) => { row[7] = ok(levels[i].om) ? levels[i].om : MISSING; });
    }
  }

  if (options.location) withLocation(sounding, options.location);
  if (options.isDropsonde) sounding.isDropsonde = true;
  sounding.meta = { source: 'arrays', isModel: options.isModel === true };
  return sounding;
}
