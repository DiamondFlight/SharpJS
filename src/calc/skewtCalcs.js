import { calc_ecape_ncape, calc_sr_wind, linear_interp, spechum_from_dwp, rev_linear_interp } from './ecapeCalc.js';
import { ecape_parcel, density_temperature } from './ecape.js';
import { ConvertToRaw, ln, RadToDeg, QCCheck, qc, clamp } from '../io/general.js';
import { getColorMode } from '../settings/colors.js';
export { ConvertToRaw, qc, clamp };
const globalFont = '"IBM Plex Sans", "Segoe UI", Roboto, Arial, sans-serif';

let DarkMode = getColorMode();

/** Grabs the correct color based on the dark/light mode
 *
 */
function cff(c1,c2){
  DarkMode = getColorMode();
  if (!DarkMode){
    return c2;
  } else {
    return c1;
  }
}
/**
 * Retrieves the layers within the specified pressure or height bounds.
 * @param {*} Sounding 
 * @param {*} lowerBound 
 * @param {*} upperBound 
 * @param {"Pres" | "Hght"} unit 
 * @returns 
 */
export function getLayersWithinBounds(Sounding, lowerBound, upperBound, unit) {
  let Lower;
  let Upper;
  if (unit == "Pres"){
    Lower = GetLayerByPres(Sounding, lowerBound);
    Upper = GetLayerByPres(Sounding, upperBound);
  } else {
    Lower = GetLayerByHght(Sounding, lowerBound);
    Upper = GetLayerByHght(Sounding, upperBound);
  }

  let firstLevel = 0;
  let P = Sounding.Slice[0];
  if (QCCheck(P[0]) && QCCheck(P[1]) && QCCheck(P[2]) && QCCheck(P[3]) && QCCheck(P[4]) && QCCheck(P[5]) && QCCheck(P[6])) {
    firstLevel = 0;
  } else {
    firstLevel = 1;
  }

  let Layers = [Lower];

  for (let i = 0; i < Sounding.Slice.length; i++) {
    if (Sounding.Slice[i][0] < Lower.P && Sounding.Slice[i][0] > Upper.P) {
      Layers.push(ConvertToInfo(Sounding.Slice[i], Sounding.Slice[firstLevel][0]));
    }
  }

  Layers.push(Upper);
  return Layers;
}


/**
 * Estimates dew-point temperature from air temperature and relative humidity. It is the
 * exact inverse of RelHum: it solves VaporPressure(Td) = Rh/100 * VaporPressure(T) with
 * the same Wobus/SHARPpy saturation vapor pressure polynomial, using a Magnus-form first
 * guess and Newton steps in ln(e). SharpJS keeps the SHARPpy thermodynamic primitives
 * (VaporPressure, wetlift/satlift, thetae) for parity with SHARPpy; they differ slightly
 * from MetPy's (Ambaum e_s, integrated moist adiabat, Bolton theta-e).
 * @param {number} T Air temperature (in C).
 * @param {number} Rh Relative humidity (in %).
 * @returns {number} Dew-point temperature (in C), or -9999 when Rh <= 0 or T is missing.
 * @see Bolton, D. (1980), The Computation of Equivalent Potential Temperature,
 * https://doi.org/10.1175/1520-0493(1980)108%3C1046:TCDMAA%3E2.0.CO;2
 */
export function DewFromTRh(T, Rh) {
  if (!qc(T) || !(Rh > 0)) {
    return -9999;
  }
  let N = (ln(Rh / 100) + ((17.27 * T) / (237.7 + T))) / 17.27;
  let Td = (237.7 * N) / (1 - N);
  let Target = ln(Rh / 100 * VaporPressure(T));

  for (let i = 0; i < 20; i++) {
    let F = ln(VaporPressure(Td)) - Target;
    let dF = (ln(VaporPressure(Td + 0.01)) - ln(VaporPressure(Td - 0.01))) / 0.02;
    let Step = F / dF;
    if (!isFinite(Step)) {
      break;
    }
    Td -= Step;
    if (Math.abs(Step) < 1e-7) {
      break;
    }
  }
  return Td;
}

/**
 * Calculates the Euclidean magnitude of a two-dimensional vector.
 * @param {{x: number, y: number}} N Vector components, in a shared unit (in ANY).
 * @returns {number} Vector magnitude, in the same unit as the components (in ANY).
 */
export function Mag(N) {
  return Math.sqrt(Math.pow(N.x, 2) + Math.pow(N.y, 2));
}

/**
 * Converts a vector direction to a meteorological angle in degrees.
 * @param {{x: number, y: number}} B Vector components (in ANY).
 * @returns {number} Direction angle (in deg).
 */
export function GetAngleFromVector(B) {
  return Math.atan2(-B.x, -B.y) * (180 / Math.PI);
}


/**
 * Converts a speed from metres per second to knots.
 * @param {number} N Speed (in m/s).
 * @returns {number} Speed (in kt).
 */
export function M2TOKTS(N) {
  return N / 0.514444444;
}


/**
 * Calculates virtual temperature for either a raw-array or object-form sounding
 * layer, and limits it to at least the layer temperature.
 * @param {Array|object} Slice Sounding layer; raw fields or named fields, temperatures (in C).
 * @param {number} SP Layer pressure used for mixing-ratio calculation (in hPa).
 * @param {boolean} isRaw Whether Slice uses raw-array rather than object fields (in 1).
 * @param {boolean} Conv Legacy mode flag; currently does not change the calculation (in 1).
 * @returns {number} Virtual temperature (in C).
 * @see American Meteorological Society, Glossary of Meteorology, "virtual temperature",
 * https://glossary.ametsoc.org/wiki/virtual-temperature/
 */
export function VirtTemp(Slice, SP, isRaw = false, Conv = false) {
  if (isRaw) {
    let w = 0;
    if (Slice[3] != -9999) {
      w = 0.001 * mixratio(SP, Slice[3]);
    }
    let tk = Slice[2] + ZEROCNK;
    let vt = (tk * (1 + (w / eps)) / (1 + w) - ZEROCNK);
    if (Conv) {
      return Math.max(vt, Slice[2]);
    } else {
      return Math.max(vt, Slice[2]);
    }
  } else {
    let w = 0;
    if (Slice.D != -9999) {
      w = 0.001 * mixratio(SP, Slice.D);
    }
    let tk = Slice.T + ZEROCNK;
    let vt = (tk * (1 + (w / eps)) / (1 + w)) - ZEROCNK;
    if (Conv) {
      return Math.max(vt, Slice.T);
    } else {
      return Math.max(vt, Slice.T);
    }
  }
}


/**
 * Maps a raw sounding row into the named layer-object representation and computes
 * its virtual temperature.
 * @param {Array<number>} N Raw sounding row: pressure (hPa), height (m), temperatures (C),
 * wind direction (deg), wind speed (kt), and remaining source fields (in ANY).
 * @param {number} SP Unused; kept for call compatibility. The virtual temperature uses the
 * row's own pressure N[0], as SHARPpy's thermo.virtemp does per level (in hPa).
 * @param {boolean} isAbove Marks whether the layer is above the surface (in 1).
 * @returns {object} Layer object with pressure (hPa), height (m), temperatures (C),
 * wind direction (deg), wind speed (kt), and source-dependent fields (in ANY).
 */
export function ConvertToInfo(N, SP, isAbove=false) {
  return {
    P: N[0],
    H: N[1],
    T: N[2],
    D: N[3],
    VT: VirtTemp(N, N[0], true, true),
    WD: N[4],
    WS: N[5],
    WB: N[6],
    OM: N[7],
    isAbove: isAbove,
  }
}

/**
 * Computes the interpolation fraction at which a linear segment reaches a target.
 * @param {number} minimum Lower endpoint value
 * @param {number} maximum Upper endpoint value
 * @param {number} goal Target value between the endpoints
 * @returns {number} Dimensionless interpolation fraction from zero to one (in 1).
 */
function GetLerpFactor(minimum, maximum, goal) {
  return (1 - (goal - maximum) / (minimum - maximum));
}


/**
 * Converts an angle from degrees to radians.
 * @param {number} degrees Angle (in deg).
 * @returns {number} Angle (in rad).
 */
export function degtoRad(degrees) {
  return degrees * (Math.PI / 180);
}

/**
 * Converts polar coordinates to Cartesian components.
 * @param {number} speed Vector magnitude
 * @param {number} theta Direction angle (in deg).
 * @returns {{x: number, y: number}} Cartesian components, in the same unit as speed
 */
function PolarToCartesianDeg(speed, theta) {
  return { 
    x: speed * Math.cos(degtoRad(theta)), 
    y: speed * Math.sin(degtoRad(theta)) 
  };
}


/**
 * Converts Cartesian components to polar magnitude and direction.
 * @param {{x: number, y: number}} cartesian Components in the same unit
 * @returns {{r: number, theta: number}} Magnitude in the component unit and
 * direction (in deg).
 */
function CartesianToPolarDeg(cartesian) {
  return { 
    r: Math.sqrt(Math.pow(cartesian.x, 2) + Math.pow(cartesian.y, 2)), 
    theta: RadToDeg(Math.atan2(cartesian.y, cartesian.x)) 
  };
}


/**
 * Linearly interpolates between two values.
 * @param {number} minimum First endpoint
 * @param {number} maximum Second endpoint
 * @param {number} time Interpolation fraction from zero to one (in 1).
 * @returns {number} Interpolated value, in the endpoint unit
 */
export function Lerp(minimum, maximum, time) {
  return minimum + (maximum - minimum) * time;
}

/**
 * Whether a raw sounding value is usable (not the -9999 marker, NaN or undefined).
 * @param {number} v Raw field value (in ANY).
 * @returns {boolean} True when the value can be interpolated (in 1).
 */
function ValidVal(v) {
  return v !== undefined && v !== null && QCCheck(v);
}

/**
 * Sets the range flags of a lookup result (contract C2). OutOfRange is true when the
 * requested level lies outside the sounding data (below the surface, above the top, or
 * a temperature that is never reached); callers must then treat the layer as missing.
 * @param {object} Layer Layer object from ConvertToInfo (in ANY).
 * @param {boolean} OutOfRange Whether the target is outside the data (in 1).
 * @param {boolean} isAbove Whether the target is above the top of the data (in 1).
 * @returns {object} The same layer object (in ANY).
 */
function FlagRange(Layer, OutOfRange, isAbove = false) {
  Layer.OutOfRange = OutOfRange;
  Layer.isAbove = isAbove;
  return Layer;
}

/**
 * Interpolates every field of a raw sounding to a pressure the way SHARPpy's interp.py
 * does: each field is interpolated linearly in ln(p) between the nearest rows where
 * that field is valid (winds through their Cartesian components), and is -9999 where
 * the field cannot be bracketed. Rows are ordered by decreasing pressure.
 * @param {object} Sounding Sounding profile containing raw rows (hPa, m, C, deg, kt).
 * @param {number} Level Requested pressure (in hPa).
 * @param {string} Type "Thermo" and "ThermoOnly" skip wind vector work (in 1).
 * @returns {Array<number>|null} Raw row at Level, or null when Level is outside the
 * pressure range of the data (in ANY).
 */
function InterpRowAtPres(Sounding, Level, Type = "All") {
  let Rows = Sounding.Slice;

  // First row at or above the requested pressure.
  let k = 0;
  while (k < Rows.length && !(ValidVal(Rows[k][0]) && Rows[k][0] <= Level)) {
    k++;
  }
  if (k == Rows.length || (k == 0 && Rows[0][0] != Level)) {
    return null;
  }

  let Row = [Level];
  for (let x = 1; x < Rows[k].length; x++) {
    if (x == 5) {
      continue;
    }
    let Wind = (x == 4);
    let Ok = (R) => ValidVal(R[0]) && ValidVal(R[x]) && (!Wind || ValidVal(R[5]));

    let Hi = k;
    while (Hi < Rows.length && !Ok(Rows[Hi])) {
      Hi++;
    }
    if (Hi < Rows.length && Rows[Hi][0] == Level) {
      Row[x] = Rows[Hi][x];
      if (Wind) {
        Row[5] = Rows[Hi][5];
      }
      continue;
    }

    // OPTIMIZATION: If Type is "Thermo" or "ThermoOnly", SKIP vector math.
    if (Wind && (Type === "Thermo" || Type === "ThermoOnly")) {
      Row[4] = 0; // Dummy values
      Row[5] = 0;
      continue;
    }

    let Lo = k - 1;
    while (Lo >= 0 && !Ok(Rows[Lo])) {
      Lo--;
    }
    if (Lo < 0 || Hi == Rows.length) {
      Row[x] = -9999;
      if (Wind) {
        Row[5] = -9999;
      }
      continue;
    }

    let Pr = Rows[Lo];
    let Rr = Rows[Hi];
    // Interpolate linearly in ln(p), as SHARPpy interp.py and MetPy log_interpolate_1d do.
    let LerpFactor = Math.log(Pr[0] / Level) / Math.log(Pr[0] / Rr[0]);

    if (!Wind) {
      Row[x] = Lerp(Pr[x], Rr[x], LerpFactor);
      continue;
    }

    let Cartesian = PolarToCartesianDeg(Pr[5], Pr[4]);
    let Cartesian2 = PolarToCartesianDeg(Rr[5], Rr[4]);

    let TrueCart = {
      x: Lerp(Cartesian.x, Cartesian2.x, LerpFactor),
      y: Lerp(Cartesian.y, Cartesian2.y, LerpFactor),
    };

    let TruePolarInterp = CartesianToPolarDeg(TrueCart);

    if (TruePolarInterp.theta < 0) {
      TruePolarInterp.theta = (TruePolarInterp.theta + 360) % 360;
    }

    Row[4] = TruePolarInterp.theta;
    Row[5] = TruePolarInterp.r;
  }

  return Row;
}

/**
 * Retrieves or interpolates a sounding layer at a requested height; "SFC" selects
 * the first valid surface layer. A height below the surface returns the surface layer
 * and one above the data returns the top layer, both with OutOfRange: true (and
 * isAbove: true above the top).
 * @param {object} Sounding Sounding profile containing pressure, height and layer data (hPa, m).
 * @param {number|string} Level Requested height above the surface layer (in m), or "SFC".
 * @param {boolean} addTo Whether to offset Level by the "SFC" layer's height (in 1).
 * @param {boolean} quickSearch Whether to omit wind related fields
 * @returns {object} Interpolated/named sounding layer with its field-specific units,
 * and an OutOfRange flag (in ANY).
 */
export function GetLayerByHght(Sounding, Level, addTo = true, quickSearch = false) {
  if (Level == "SFC") {
    return GetLayerByPres(Sounding, "SFC");
  }

  let FirstLvl = Math.min(Sounding.Slice.length - 1, 1);

  if (addTo) {
    // Heights are AGL relative to the "SFC" layer, the same surface every other AGL
    // value uses (contract C1), not to the first row, which may be incomplete.
    Level += GetLayerByPres(Sounding, "SFC").H;
  }

  for (let i = 0; i < Sounding.Slice.length; i++) {
    let Rr = Sounding.Slice[i];
    if (!ValidVal(Rr[0]) || !ValidVal(Rr[1]) || Rr[1] < Level) {
      continue;
    }

    let Pres = Rr[0];
    if (Rr[1] > Level) {
      let Lo = i - 1;
      while (Lo >= 0 && !(ValidVal(Sounding.Slice[Lo][0]) && ValidVal(Sounding.Slice[Lo][1]))) {
        Lo--;
      }
      if (Lo < 0) {
        // Below the surface: flag it (contract C2) and return the surface layer.
        return FlagRange(GetLayerByPres(Sounding, "SFC"), true);
      }
      let Pr = Sounding.Slice[Lo];
      // Pressure varies log-linearly with height (SHARPpy interp.pres); every other field
      // is then interpolated in ln(p) at that pressure, from the rows where it is valid.
      let LerpFactor = GetLerpFactor(Pr[1], Rr[1], Level);
      Pres = Math.exp(Lerp(Math.log(Pr[0]), Math.log(Rr[0]), LerpFactor));
      Pres = Math.min(Pr[0], Math.max(Rr[0], Pres));
    }

    let Slice = InterpRowAtPres(Sounding, Pres, quickSearch ? "Thermo" : "All");
    if (!Slice) {
      return FlagRange(GetLayerByPres(Sounding, "SFC"), true);
    }
    Slice[1] = Level;
    return FlagRange(ConvertToInfo(Slice, Sounding.Slice[FirstLvl][0]), false);
  }

  // Above the top of the data: flag it (contract C2) and return the top layer.
  return FlagRange(ConvertToInfo(Sounding.Slice[Sounding.Slice.length - 1], Sounding.Slice[FirstLvl][0]), true, true);
}

/**
 * Converts a meteorological wind direction and speed into the module's Cartesian
 * hodograph convention, rotated by 90 degrees.
 * @param {{WD: number, WS: number}} Slice Wind direction (in deg) and speed (in kt).
 * @returns {{x: number, y: number}} Cartesian wind components (in kt).
 */
export function ConvertPolartoCart(Slice) {
  return {
    x: Slice.WS * Math.cos(degtoRad((Slice.WD + 90) % 360)),
    y: Slice.WS * Math.sin(degtoRad((Slice.WD + 90) % 360))
  }
}

/**
 * Retrieves or interpolates a sounding layer at a requested pressure; "SFC" and
 * "Last" select boundary layers, and Type can skip wind interpolation. A pressure
 * below the surface returns the surface layer and one above the data returns the top
 * layer, both with OutOfRange: true (and isAbove: true above the top).
 * @param {object} Sounding Sounding profile containing pressure and layer data (hPa).
 * @param {number|string} Level Requested pressure (in hPa), "SFC", or "Last".
 * @param {string} Type Layer calculation mode; "Thermo" and "ThermoOnly" skip wind vector work (in 1).
 * @returns {object} Layer object with field-specific units, including pressure (hPa),
 * height (m), temperatures (C), wind direction (deg), and wind speed (kt), and an
 * OutOfRange flag.
 */
export function GetLayerByPres(Sounding, Level, Type = "All") {
  // The surface is the first row with a valid pressure, height, temperature and dewpoint,
  // and the top ("Last") is the last row with a valid pressure, height and temperature,
  // as SHARPpy's prof.sfc / prof.top use the first / last valid temperature. Winds are not
  // required: under contract C3 a level may legitimately have no wind report (-9999), and
  // that used to push the surface up to Slice[1] and the thermodynamic top onto rows
  // without a temperature.
  const Rows = Sounding.Slice;
  const ThermoOk = (R, NeedDew) => QCCheck(R[0]) && QCCheck(R[1]) && QCCheck(R[2]) && (!NeedDew || QCCheck(R[3]));

  if (Level == "SFC") {
    let k = 0;
    while (k < Rows.length - 1 && !ThermoOk(Rows[k], true)) {
      k++;
    }
    // No row has a dewpoint (fromArrays without dewpoint/RH, or Td = -9999 throughout):
    // fall back to the first valid temperature, as SHARPpy's prof.sfc, instead of
    // ending on the top row and treating the whole sounding as above ground.
    if (!ThermoOk(Rows[k], true)) {
      k = 0;
      while (k < Rows.length - 1 && !ThermoOk(Rows[k], false)) {
        k++;
      }
    }
    return ConvertToInfo(Rows[k], Rows[k][0]);
  }

  if (Level == "Last") {
    let k = Rows.length - 1;
    while (k > 0 && !ThermoOk(Rows[k], false)) {
      k--;
    }
    return ConvertToInfo(Rows[k], Rows[k][0]);
  }

  let FirstLvl = Math.min(Sounding.Slice.length-1, 1);

  let Slice = InterpRowAtPres(Sounding, Level, Type);
  if (Slice) {
    return FlagRange(ConvertToInfo(Slice, Sounding.Slice[FirstLvl][0]), false);
  }

  // Out of range (contract C2): below the surface return the surface layer, above the
  // top of the data return the top layer, and flag both so callers show missing.
  if (Level > Sounding.Slice[0][0]) {
    return FlagRange(GetLayerByPres(Sounding, "SFC"), true);
  }
  return FlagRange(ConvertToInfo(Sounding.Slice[Sounding.Slice.length - 1], Sounding.Slice[FirstLvl][0]), true, true);
}

/**
 * Computes a sample-count-weighted mean Cartesian wind over a pressure interval.
 * @param {object} Sounding Sounding profile (pressure in hPa; wind in kt).
 * @param {number} PBot Bottom pressure (in hPa).
 * @param {number} PTop Top pressure (in hPa).
 * @param {number} Inc Pressure sampling interval (in hPa).
 * @returns {{x: number, y: number}} Mean Cartesian wind components (in kt).
 */
export function WindIsMissing(Layer) {
  if (!Layer || Layer.OutOfRange === true) return true;
  return !(Number.isFinite(Layer.WD) && Number.isFinite(Layer.WS) && qc(Layer.WD) && qc(Layer.WS));
}

export function MeanWindNW(Sounding, PBot, PTop, Inc = 1) {
  let WX = 0;
  let WY = 0;
  let Vals = 0;

  const steps = Math.ceil((PBot - PTop + Inc) / Inc);
  for (let k = 0; k < steps; k++) {
    const Layer = GetLayerByPres(Sounding, PBot - (k * Inc));
    if (Layer.OutOfRange === true && Layer.isAbove === true) break;
    if (WindIsMissing(Layer)) return { x: NaN, y: NaN };
    const Wind = ConvertPolartoCart(Layer);
    Vals += 1;
    WX += Wind.x;
    WY += Wind.y;
  }
  
  return { x: WX / Vals, y: WY / Vals };
}


/**
 * Subtracts a lower-level wind vector from an upper-level wind vector.
 * @param {{x: number, y: number}} L1 Lower wind vector (in kt).
 * @param {{x: number, y: number}} L2 Upper wind vector (in kt).
 * @returns {{x: number, y: number}} Wind-shear vector (in kt).
 */
export function WindShear(L1, L2) {
  return { x: L2.x - L1.x, y: L2.y - L1.y };
}


/**
 * Calculates parcel-based Bunkers right/left storm motions when the MU parcel
 * and effective-inflow layer are valid, otherwise falls back to the classic
 * non-parcel method. Also calculates mean wind, Corfidi upshear/downshear
 * motions, and deviant tornado motions.
 * @param {object} Sounding Sounding profile (pressure in hPa, height in m, wind in kt).
 * @param {object} EffInflows Effective Inflow Layer to save a ton of computational time
 * @returns {{ RM: any, LM: any, MM: any, US: any, DS: any, DTMR: any, DTML: any }} Named storm-motion vectors RM, LM, MM, US, DS, DTMR, and DTML;
 * each x/y component is in kt.
 * @see Bunkers et al. (2000), Predicting supercell motion using a new hodograph technique,
 * https://doi.org/10.1175/1520-0434(2000)015%3C0061:PSMUAN%3E2.0.CO;2
 * @see Bunkers et al. (2014), https://www.weather.gov/media/unr/soo/scm/2014-JOM11.pdf
 * @see Corfidi et al. (2003), A proposed methodology for the prediction of mesoscale convective system movement,
 * https://doi.org/10.1175/1520-0434(2003)018%3C0997:CPAMPF%3E2.0.CO;2
 */
export function GetBM(Sounding, EffInflows=null) {
  let d = M2TOKTS(7.5);

  //let MUPrcl = LiftParcel(Sounding, "MU", 767, false);
  //let StartSlice = GetLayerByPres(Sounding, "SFC");
  //let Eff = EffInflowCalc(Sounding, StartSlice);

  let hght0km = GetLayerByHght(Sounding, "SFC", true);
  let hght500m = GetLayerByHght(Sounding, 500, true);
  let hght15km = GetLayerByHght(Sounding, 1500, true);
  let hght6km = GetLayerByHght(Sounding, 6000, true);

  let Mean6km = MeanWindNW(Sounding, hght0km.P, hght6km.P, 1);
  let MeanWeighted6km = MeanWind(Sounding, hght0km.P, hght6km.P, 1);
  let Shear6km = WindShear(ConvertPolartoCart(hght0km), ConvertPolartoCart(hght6km));

  // Corfidi vectors use SHARPpy's corfidi_mcs_motion definition: non-pressure-weighted
  // (mean_wind_npw) means of the 850-300 mb (or sfc-300 mb) and sfc-1.5 km layers.
  let Mean850300 = MeanWindNW(Sounding, Math.min(850, hght0km.P), 300, 1);
  let Mean015km = MeanWindNW(Sounding, hght0km.P, hght15km.P, 1);
  let Mean0500m = MeanWind(Sounding, hght0km.P, hght500m.P, 1);

  // SHARPpy's non-parcel Bunkers calculation is the fallback: 0–6-km
  // non-pressure-weighted mean wind, with the 7.5 m/s deviation normal to
  // the surface-to-6-km bulk-shear vector.
  let RST = { ...Mean6km };
  let LST = { ...Mean6km };
  let ShearMag = Mag(Shear6km);

  if (ShearMag > 0 && Number.isFinite(ShearMag)) {
    let tmp = d / ShearMag;
    LST = {
      x: Mean6km.x + (tmp * Shear6km.y),
      y: Mean6km.y - (tmp * Shear6km.x),
    };
    RST = {
      x: Mean6km.x - (tmp * Shear6km.y),
      y: Mean6km.y + (tmp * Shear6km.x),
    };
  }

  // SHARPpy's parcel-based Bunkers method (Bunkers et al., 2014) uses the
  // effective-inflow base and a pressure-weighted mean wind/shear layer that
  // extends through 65% of the most-unstable parcel's EL depth. Fall back to
  // the non-parcel 0–6-km motions when the parcel/layer is not usable.
  const MUParcel = LiftParcel(Sounding, "MU", 0, false);
  const SBParcel = LiftParcel(Sounding, "SB", 0, false);
  var EffInflow;

  if (EffInflows){
    EffInflow = EffInflows;
  } else {
    if (SBParcel.Path != false){
      if (MUParcel.EL != -9999 && MUParcel.LFC != -9999 && MUParcel.Cape > 0){
        EffInflow = EffInflowCalc(Sounding, hght0km);
      } else {
        EffInflow = false;
      }
    } else {
      EffInflow = false;
    }
  }

  if (MUParcel.Cape > 100 && qc(MUParcel.EL) && !MUParcel.Truncated && EffInflow) {
    const EffBase = GetLayerByPres(Sounding, EffInflow.Bot);
    const EffBaseAGL = EffBase.H - GetLayerByPres(Sounding, "SFC").H;
    const ELDepth = MUParcel.EL - EffBaseAGL;

    if (ELDepth > 0) {
      const TopHeight = EffBase.H + (0.65 * ELDepth);
      const EffTop = GetLayerByHght(Sounding, TopHeight, false);
      const ParcelMeanWind = MeanWind(Sounding, EffBase.P, EffTop.P, 1);
      const ParcelShear = WindShear(
        ConvertPolartoCart(EffBase),
        ConvertPolartoCart(EffTop),
      );
      const ParcelShearMag = Mag(ParcelShear);

      if (ParcelShearMag > 0 && Number.isFinite(ParcelShearMag)) {
        const ParcelDeviation = d / ParcelShearMag;
        LST = {
          x: ParcelMeanWind.x + (ParcelDeviation * ParcelShear.y),
          y: ParcelMeanWind.y - (ParcelDeviation * ParcelShear.x),
        };
        RST = {
          x: ParcelMeanWind.x - (ParcelDeviation * ParcelShear.y),
          y: ParcelMeanWind.y + (ParcelDeviation * ParcelShear.x),
        };
      }
    }
  }

  let US = {
    x: Mean850300.x - Mean015km.x,
    y: Mean850300.y - Mean015km.y,
  }

  let DS = {
    x: Mean850300.x + US.x,
    y: Mean850300.y + US.y,
  }

  let DTMR = {
    x: (Mean0500m.x + RST.x) / 2,
    y: (Mean0500m.y + RST.y) / 2,
  };

  let DTML = {
    x: (Mean0500m.x + LST.x) / 2,
    y: (Mean0500m.y + LST.y) / 2,
  };

  return { RM: RST, LM: LST, MM: MeanWeighted6km, US: US, DS: DS, DTMR: DTMR, DTML: DTML };
}


function IsFilled(Sounding, row, col) {
  const list = col == 2 ? Sounding.FilledT : Sounding.FilledD;
  return Array.isArray(list) && list.includes(row[0]);
}

/**
 * Calculates the arithmetic mean potential temperature over a pressure layer.
 * @param {object} Sounding Sounding profile (pressure in hPa; temperatures in C).
 * @param {number} pb Bottom pressure (in hPa).
 * @param {number} pt Top pressure (in hPa).
 * @returns {number} Mean potential temperature (in C).
 */
function mean_theta(Sounding, pb, pt) {
  let Tt = 0;
  let Cout = 0;


  for (let i = pb; pt <= i; i -= 1) {
    let Slice = GetLayerByPres(Sounding, i);

    Tt += theta(Slice.P, Slice.T, 1000);
    Cout += 1;
  }
  Tt /= Cout;

  //Tt /= 2;
  //Tt /= Cout*0.5;
  return Tt;
}

export const ROCP = 0.28571426;
export const RMISSD = -9999;

/**
 * Calculates potential temperature using Poisson's equation.
 * @param {number} pres Parcel pressure (in hPa).
 * @param {number} temp Parcel temperature (in C).
 * @param {number} pres2 Reference pressure (in hPa).
 * @returns {number} Potential temperature (in C), or the missing-data sentinel (in ANY).
 * @see Bolton, D. (1980), The Computation of Equivalent Potential Temperature,
 * https://doi.org/10.1175/1520-0493(1980)108%3C1046:TCDMAA%3E2.0.CO;2
 */
export function theta(pres, temp, pres2) {
  if (!qc(pres) || !qc(temp)) return RMISSD;

  var temp = temp + 273.15;
  return (temp * Math.pow(pres2 / pres, ROCP)) - 273.15;
}

/**
 * Calculates a pressure-weighted mean mixing ratio for a layer.
 * @param {object} Sounding Sounding profile (pressure in hPa; dew point in C).
 * @param {number} pb Bottom pressure (in hPa).
 * @param {number} pt Top pressure (in hPa).
 * @returns {number} Mean mixing ratio (in g/kg).
 */
function mean_mixratio(Sounding, pb, pt) {
  let MMR = 0;
  let Pres = 0;

  for (let i = pb; pt <= i; i -= 1) {
    let Slice = GetLayerByPres(Sounding, i);

    Pres += i;
    MMR += mixratio(i, Slice.D) * i;
  }

  return MMR / Pres;
}

/**
 * Calculates the base-10 logarithm of a positive scalar.
 * @param {number} val Input scalar (in 1).
 * @returns {number} Base-10 logarithm (in 1).
 */
function log10(val) {
  return Math.log(val) / Math.log(10);
}

/**
 * Inverts the mixing-ratio relationship to estimate temperature at a pressure.
 * @param {number} mr Mixing ratio (in g/kg).
 * @param {number} pres Pressure (in hPa).
 * @returns {number} Temperature (in C), or the missing-data sentinel (in ANY).
 * @see Bolton, D. (1980), The Computation of Equivalent Potential Temperature,
 * https://doi.org/10.1175/1520-0493(1980)108%3C1046:TCDMAA%3E2.0.CO;2
 */
export function temp_at_mixrat(mr, pres) {
  if (!qc(mr) || !qc(pres)) return RMISSD;

  var c1 = 0.0498646455;
  var c2 = 2.4082965;
  var c3 = 7.07475;
  var c4 = 38.9114;
  var c5 = 0.0915;
  var c6 = 1.2035;

  var x = log10(mr * pres / (622.0 + mr));
  var tmrk = Math.pow(10, c1 * x + c2) - c3 + c4 * Math.pow(Math.pow(10, c5 * x) - c6, 2);
  return tmrk - 273.15;
}

const eps = 0.62197;


/**
 * Calculates virtual temperature from pressure, temperature, and dew point using
 * the water-vapour mixing ratio.
 * @param {number} pres Pressure (in hPa).
 * @param {number} temp Air temperature (in C).
 * @param {number} dwpt Dew-point temperature (in C).
 * @returns {number} Virtual temperature (in C), or a supplied temperature/missing sentinel.
 * @see American Meteorological Society, Glossary of Meteorology, "virtual temperature",
 * https://glossary.ametsoc.org/wiki/virtual-temperature/
 */
export function virtemp(pres, temp, dwpt) {
  if (!qc(dwpt)) return temp;
  if (!qc(temp) || !qc(pres)) return RMISSD;

  var cta = 273.15;
  var tk = temp + cta;
  var w = 0.001 * mixratio(pres, dwpt);
  return (tk * (1.0 + w / eps) / (1.0 + w) - cta);
}

/**
 * Converts a Celsius temperature to kelvins (despite the legacy function name).
 * @param {number} N Temperature (in C).
 * @returns {number} Temperature (in K).
 */
export function CtoK(N) {
  return N + 273.15;
}

/**
 * Estimates the temperature of a parcel at its lifting-condensation level.
 * @param {number} temp Parcel temperature (in C).
 * @param {number} dwpt Parcel dew-point temperature (in C).
 * @returns {number} LCL temperature (in C), or the missing-data sentinel (in ANY).
 * @see Bolton, D. (1980), The Computation of Equivalent Potential Temperature,
 * https://doi.org/10.1175/1520-0493(1980)108%3C1046:TCDMAA%3E2.0.CO;2
 */
function lcltemp(temp, dwpt) {
  if (!qc(temp) || !qc(dwpt)) return RMISSD;

  var s = temp - dwpt;
  var dlt = s * (1.2185 + 0.001278 * temp + s * (-.00219 + 1.173E-05 *
    s - .0000052 * temp));
  return temp - dlt;
}

/**
 * Calculates the pressure at which a specified temperature lies on a dry adiabat.
 * @param {number} thta Potential temperature (in C).
 * @param {number} temp Parcel temperature (in C).
 * @returns {number} Pressure (in hPa), or the missing-data sentinel (in ANY).
 */
function thalvl(thta, temp) {
  if (!qc(temp) || !qc(thta)) return RMISSD;

  var temp = temp + 273.15;
  var thta = thta + 273.15;
  return 1000.0 / Math.pow((thta / temp), (1 / ROCP));
}


/**
 * Converts a Fahrenheit temperature to Celsius.
 * @param {number} N Temperature (in F).
 * @returns {number} Temperature (in C).
 */
export function FtoC(N) {
  return (N - 32) * (5 / 9);
}

/**
 * Lifts a parcel dry adiabatically to its LCL and returns the LCL pressure and temperature.
 * @param {number} p1 Initial parcel pressure (in hPa).
 * @param {number} t1 Initial parcel temperature (in C).
 * @param {number} td1 Initial parcel dew-point temperature (in C).
 * @returns {[number, number]} [LCL pressure (hPa), LCL temperature (C)].
 * @see Bolton, D. (1980), The Computation of Equivalent Potential Temperature,
 * https://doi.org/10.1175/1520-0493(1980)108%3C1046:TCDMAA%3E2.0.CO;2
 */
function drylift(p1, t1, td1) {
  var p2 = -9999;
  var t2 = -9999;

  if (!(!qc(p1) || !qc(t1) || !qc(td1))) {
    t2 = lcltemp(t1, td1);
    p2 = thalvl(theta(p1, t1, 1000), t2);
  }
  return Array(p2, t2);
}

/**
 * Evaluates the Wobus polynomial approximation used to solve moist-adiabatic
 * temperature transformations.
 * @param {number} temp Temperature (in C).
 * @returns {number} Wobus-function temperature correction (in C).
 */
function Wobf(temp) {
  let x = temp - 20.0;

  if (x <= 0.0) {
    var pol = 1.0 + x * (-8.841660499999999E-03 + x * (1.4714143E-04
      + x * (-9.671989000000001E-07 + x * (-3.2607217E-08
        + x * (-3.8598073E-10)))));
    pol = pol * pol;
    return 15.13 / (pol * pol);
  } else {
    var pol = x * (4.9618922E-07 + x * (-6.1059365E-09 +
      x * (3.9401551E-11 + x * (-1.2588129E-13 +
        x * (1.6688280E-16)))));
    pol = 1.0 + x * (3.6182989E-03 + x * (-1.3603273E-05 + pol));
    pol = pol * pol;
    return 29.93 / (pol * pol) + 0.96 * x - 14.8;
  }
}

const ZEROCNK = 273.15;

/**
 * Iteratively solves for the temperature of a saturated parcel at a pressure level.
 * @param {number} p Target pressure (in hPa).
 * @param {number} thetam Moist-adiabatic potential-temperature parameter (in C).
 * @param {number} conv Iteration convergence tolerance (in C).
 * @returns {number} Saturated parcel temperature (in C), or the missing-data sentinel (in ANY).
 */
function satlift(p, thetam, conv = 0.1) {
  if (!qc(p) || !qc(thetam)) return RMISSD;

  if ((Math.abs(p - 1000) - .001) <= 0) return thetam;

  var eor = 999;

  var pwrp, t1, t2, woto, wotm, e1, rate, e2, wot2, woe2;

  while (Math.abs(eor) - conv > 0) {
    if (eor == 999) {
      pwrp = Math.pow(p / 1000, ROCP);
      t1 = (thetam + ZEROCNK) * pwrp - ZEROCNK;
      e1 = Wobf(t1) - Wobf(thetam);
      rate = 1;
    } else {
      rate = (t2 - t1) / (e2 - e1);
      t1 = t2;
      e1 = e2;
    }
    t2 = t1 - (e1 * rate);
    e2 = (t2 + ZEROCNK) / pwrp - ZEROCNK;
    e2 += Wobf(t2) - Wobf(e2) - thetam;
    eor = e2 * rate;
  }
  return t2 - eor;
}


/**
 * Lifts a parcel moist adiabatically from its starting pressure and temperature
 * to a target pressure.
 * @param {number} p Starting pressure (in hPa).
 * @param {number} t Starting temperature (in C).
 * @param {number} p2 Target pressure (in hPa).
 * @returns {number} Parcel temperature at p2 (in C), or the missing-data sentinel (in ANY).
 */
export function wetlift(p, t, p2) {
  if (!qc(p) || !qc(t) || !qc(p2)) return RMISSD;
  let thta = theta(p, t, 1000.);
  let thetam = thta - Wobf(thta) + Wobf(t);
  return satlift(p2, thetam);
}

/**
 * Calculates equivalent potential temperature by lifting a parcel dry to its LCL
 * and moist adiabatically to the reference pressure.
 * @param {number} p Parcel pressure (in hPa).
 * @param {number} t Parcel temperature (in C).
 * @param {number} td Parcel dew-point temperature (in C).
 * @returns {number} Equivalent potential temperature (in C).
 * @see Bolton, D. (1980), The Computation of Equivalent Potential Temperature,
 * https://doi.org/10.1175/1520-0493(1980)108%3C1046:TCDMAA%3E2.0.CO;2
 */
export function thetae(p, t, td) {
  let P = drylift(p, t, td);
  return theta(100, wetlift(P[0], P[1], 100), 1000);
}

/**
 * Generates moist-adiabatic parcel temperatures at the supplied sounding levels.
 * @param {Array<object>} l Sounding levels with pressure (in hPa).
 * @param {number} plcl Pressure of LCL (in hPa).
 * @param {number} tlcl Temperature of LCL (in C).
 * @param {number} p Starting parcel pressure (in hPa).
 * @returns {Array<number>} Parcel virtual temperatures aligned with l (in C).
 */
function GetMoistLapse(l, plcl, tlcl) {
  let r = [];

  for (let i = 0; i < l.length; i++) {
    //t2 = tlcl
    let t3 = wetlift(plcl, tlcl, l[i].P);
    //let t3 = wetlift(p, t, l[i].P);
    r.push(virtemp(l[i].P, t3, t3));
    //virtemp(l[i].P, t3, t3));
  }

  return r
}

/**
 * Rounds a value to the nearest multiple of a requested increment.
 * @param {number} N Value to round
 * @param {number} V Rounding increment, in the same unit as N
 * @returns {number} Rounded value (in the same unit as N).
 */
function RoundTo(N, V) {
  return Math.round(N / V) * V;
}

/**
 * Determines whether a value is a non-null object with no own enumerable keys.
 * @param {*} obj Value to inspect (in 1).
 * @returns {boolean} True only for an empty, non-array object (in 1).
 */
const GRAVITY = 9.80665;

let CSMot = {};
let Info = {};
let Snding = {};
let currentComparisonSoundings = [];
let DP = {};
let CUPrcl = [];
let rStart = {};
let WindParams = {};
let CustomWindLayer = {};
let CustomLapseLayer = {};
let relStart = false;
let FrontActive = false;
let Presets = {
  "WindLapse": "Default",
  "Inset": "Default",
  "Vertical": "Default",
}

/**
 * Replaces the configured custom storm-motion vector.
 * @param {object} CSMOT Storm-motion Cartesian vector (components in kt).
 * @returns {void} No value (in 1).
 */
export function UpdateCSMotStorm(CSMOT) {
  CSMot = CSMOT;
}

/**
 * Replaces the active visualization preset configuration when a value is supplied.
 * @param {object} next Preset configuration object (in 1).
 * @returns {void} No value (in 1).
 */
export function UpdatePresets(next) {
  if (next) Presets = next;
}

/**
 * Lifts a surface-based, mixed-layer, most-unstable, or specified parcel; computes
 * CAPE/CIN and characteristic levels, and optionally calculates entraining CAPE.
 * @param {object} Sounding Sounding profile (pressure in hPa, height in m, temperatures in C).
 * @param {string} type Parcel source selector: "SB", "ML", "MU", or a specified/effective parcel (in 1).
 * @param {number} start Starting pressure for a specified parcel, or source-specific start value (in hPa).
 * @param {boolean} doEcape Whether to calculate entraining CAPE when applicable (in 1).
 * @param {Array<object>|null} FastProfile Optional integer-pressure lookup of sounding layers (hPa keys).
 * @returns {object} Parcel profile: temperature path (C), CAPE/CIN and related buoyancy measures
 * (in J/kg), LCL/LFC/EL/MPL heights (in m), level count (in 1), starting layer, and ECAPE
 * path/value (C and J/kg, or the documented sentinel values).
 */
const LFC_AREA_FRAC = 0.01;
const ECAPE_DRY_T = -40;

export function LiftParcel(Sounding, type, start, doEcape = true, FastProfile = null) {
  let ReturnTable = {
    Path: [],
    ECape: {
      Path: [],
      Cape: 0,
    },
    Cape: 0,
    Cape3: 0,
    Cape36: 0,
    Cape6: 0,
    NCape: "--",
    HGZCape: 0,
    PreHGZCape: 0,
    DGZCape: 0,
    PreDGZCape: 0,
    CINH: 0,
    LI: -9999,
    LCL: -9999,
    LFC: -9999,
    EL: -9999,
    MPL: -9999,
    Truncated: false,
    Levels: 0,
    Start: null,
  }

  let StartSlice = null;
  let EndSlice = GetLayerByPres(Sounding, "Last");
  const SfcH = GetLayerByPres(Sounding, "SFC").H;

  // Use FastProfile for StartSlice lookup if available and compatible
  if (type == "SB") {
    StartSlice = GetLayerByPres(Sounding, "SFC");
  } else if (type == "ML") {
    let pbot = GetLayerByPres(Sounding, "SFC").P;
    let ptop = pbot - 100;
    const Tb = GetLayerByPres(Sounding, pbot).T;
    const Tp = GetLayerByPres(Sounding, ptop).T;
    const Db = GetLayerByPres(Sounding, pbot).D;
    const Dp = GetLayerByPres(Sounding, ptop).D;

    let mtheta = RMISSD;
    let mmr = RMISSD;
    if (qc(Tb) && qc(Tp)) {
      let thetaSum = theta(pbot, Tb, 1000) + theta(ptop, Tp, 1000);
      let thetaCount = 2;
      for (const row of Sounding.Slice) {
        if (row[0] < pbot && row[0] > ptop && qc(row[2]) && !IsFilled(Sounding, row, 2)) {
          thetaSum += 2 * theta(row[0], row[2], 1000);
          thetaCount += 2;
        }
      }
      mtheta = thetaSum / thetaCount;
    }

    if (qc(Db) && qc(Dp)) {
      let dewpointSum = Db + Dp;
      let pressureSum = pbot + ptop;
      let count = 2;
      for (const row of Sounding.Slice) {
        if (row[0] < pbot && row[0] > ptop && qc(row[3]) && !IsFilled(Sounding, row, 3)) {
          dewpointSum += 2 * row[3];
          pressureSum += 2 * row[0];
          count += 2;
        }
      }
      mmr = mixratio(pressureSum / count, dewpointSum / count);
    }

    if (!qc(mtheta) || !qc(mmr)) {
      if (type == "EFF") return false;
      // SHARPpy masks the exact mean when an end point is missing: keep a start slice at the
      // mixed-layer base with the missing value(s) flagged, rather than no start at all.
      StartSlice = GetLayerByPres(Sounding, "SFC");
      StartSlice.P = pbot;
      StartSlice.T = qc(mtheta) ? theta(1000., mtheta, pbot) : RMISSD;
      StartSlice.D = qc(mmr) ? temp_at_mixrat(mmr, pbot) : RMISSD;
      StartSlice.VT = RMISSD;
      ReturnTable.Start = StartSlice;
      ReturnTable.Path = [];
      ReturnTable.NCape = "--";
      ReturnTable.ECape = { Path: false, Cape: "--" };
      return ReturnTable;
    }

    const tmpc = theta(1000., mtheta, pbot);
    const dwpc = temp_at_mixrat(mmr, pbot);

    StartSlice = GetLayerByPres(Sounding, "SFC");

    StartSlice.P = pbot;
    StartSlice.D = dwpc;
    StartSlice.T = tmpc;
    StartSlice.VT = virtemp(pbot, tmpc, dwpc);
  } else if (type == "MU") {
    let P = 950;
    let TMax = 0;
    let Strt = GetLayerByPres(Sounding, "SFC");

    for (let i = Strt.P; Math.max(Strt.P - 300, EndSlice.P-1) <= i; i -= 1) {
      // Use FastProfile here if available to speed up MU search
      let sce = (FastProfile && FastProfile[i]) ? FastProfile[i] : GetLayerByPres(Sounding, i, "Thermo");
      let TTa = CtoK(thetae(sce.P, sce.T, sce.D));

      if (TMax <= TTa) {
        P = i;
        TMax = TTa;
      }
    }

    StartSlice = GetLayerByPres(Sounding, P);
  } else {
    // For "EFF", we are usually passing an integer 'start'. Use lookup if possible.
    if (FastProfile && Number.isInteger(start) && FastProfile[start]) {
      StartSlice = FastProfile[start];
    } else {
      StartSlice = GetLayerByPres(Sounding, Math.min(GetLayerByPres(Sounding, "SFC").P, start));
    }
  }

  ReturnTable.Start = StartSlice;

  if (!qc(StartSlice.P) || !qc(StartSlice.T) || !qc(StartSlice.D)) {
    if (type == "EFF") return false;
    ReturnTable.Path = [];
    ReturnTable.NCape = "--";
    ReturnTable.ECape = { Path: false, Cape: "--" };
    return ReturnTable;
  }

  //MU Parcel
  let Lower = [];
  let Upper = [];
  let TSounding = [];
  let levels = 0;

  let P = drylift(StartSlice.P, StartSlice.T, StartSlice.D);
  const ThetaStart = theta(StartSlice.P, StartSlice.T, 1000);
  const MixRatStart = mixratio(StartSlice.P, StartSlice.D);
  const dryPathAt = (p) => virtemp(
    p,
    theta(1000, ThetaStart, p),
    temp_at_mixrat(MixRatStart, p),
  );

  let Iter = 1;
  let doFastProfile = false;

  // OPTIMIZATION: Main Loop Construction
  if (FastProfile){
    doFastProfile = true;
  }

  const getThermoLayer = (pressure) => {
    if (
      FastProfile &&
      Number.isInteger(pressure) &&
      FastProfile[pressure]
    ) {
      return FastProfile[pressure];
    }

    return GetLayerByPres(Sounding, pressure, "Thermo");
  };
  // Report the drylift LCL height unrounded, as SHARPpy's lclhght.
  ReturnTable.LCL = GetLayerByPres(Sounding, P[0]).H - SfcH;

  if (ReturnTable.LCL + SfcH > EndSlice.H || P[0] < EndSlice.P) {
    for (let i = Math.floor(StartSlice.P); EndSlice.P <= i; i -= Iter) {
      let Slice;

      // FAST LOOKUP O(1)
      if (doFastProfile && FastProfile[i]) {
        Slice = FastProfile[i];
      } else {
        Slice = getThermoLayer(i); // "Thermo" skips wind calc
      }

      TSounding.push(Slice);

      if (Slice.P > StartSlice.P) {
        levels += 1;
      }
    }

    for (let i = 0; i < TSounding.length; i++) {
      ReturnTable.Path[i + levels] = dryPathAt(TSounding[i].P);
    }

    return {
      Path: ReturnTable.Path,
      ECape: {
        Path: false,
        Cape: "--",
      },
      Cape: 0,
      Cape3: 0,
      Cape36: 0,
      Cape6: 0,
      NCape: "--",
      HGZCape: 0,
      PreHGZCape: 0,
      DGZCape: 0,
      PreDGZCape: 0,
      CINH: 0,
      LI: -9999,
      LCL: -9999,
      LFC: -9999,
      EL: -9999,
      MPL: -9999,
      Truncated: false,
      Levels: 0,
      Start: StartSlice,
    }
  }

  const pBot = Math.floor(StartSlice.P);//Math.round(P[0]);
  const pTop = EndSlice.P;

  let plcl = P[0];
  let tlcl = P[1];

  for (let p = pBot; p >= pTop; p -= 1) {
    let Slice;

    // FAST LOOKUP O(1)
    if (doFastProfile && FastProfile[p]) {
      Slice = FastProfile[p];
    } else {
      Slice = getThermoLayer(p); // "Thermo" skips wind calc
    }

    Slice.virt_temp = virtemp(Slice.P, Slice.T, Slice.D);

    TSounding.push(Slice);

    if (Slice.P > StartSlice.P) {
      levels += 1;
    }

    if (p > plcl){
      ReturnTable.Path.push(dryPathAt(p));
    } else {
      let t3 = wetlift(plcl, tlcl, p);
      ReturnTable.Path.push(virtemp(p, t3, t3));
    }

    if (p > Math.round(P[0])) {
      continue;
    }
  }
  
  ReturnTable.EL = -9999;

  let Floor2nd = null;
  let MPLC = 0;

  for (let i = ReturnTable.Path.length - 1; 0 < i; i--) {
    let N = TSounding[i];
    // Safety check just in case TSounding is smaller due to floor/ceil
    if (!N) continue;

    if (ReturnTable.Path[i] >= N.VT && N.H - SfcH >= ReturnTable.LFC && N.H - SfcH >= ReturnTable.LCL && N.P >= 50) {
      let NP = TSounding[i - 1];

      if (NP.T == N.T) {
        ReturnTable.EL = NP.H - SfcH;
        break;
      }

      ReturnTable.EL = Lerp(NP.H, N.H, clamp((ReturnTable.Path[i] - N.VT) / (NP.VT - N.VT), 0, 1)) - SfcH;
      break;
    }
  }

  for (let i = 0; i < ReturnTable.Path.length - 1; i++) {
    let N = TSounding[i];
    let N2 = TSounding[i + 1];

    // Safety
    if (!N || !N2) continue;

    if (N.P == 500){
      ReturnTable.LI = N.virt_temp - ReturnTable.Path[i];
    }

    if (N.H - SfcH < ReturnTable.EL) {
      if (Floor2nd == null && (N.H - SfcH >= ReturnTable.LFC)) {
        Floor2nd = N;
      }

      if ((ReturnTable.Path[i] - N.VT) >= 0 && (N.H - SfcH >= ReturnTable.LFC)) {
        let HPart = (N2.H - N.H);

        if (N2.H - SfcH > ReturnTable.EL){
          HPart = (ReturnTable.EL + SfcH - N.H);
          N2 = GetLayerByHght(Sounding, ReturnTable.EL + SfcH, false, true);
          N2.virt_temp = virtemp(N2.P, N2.T, N2.D);
        }

        if (N.H - SfcH <= ReturnTable.LFC){
          HPart = (N2.H - SfcH - ReturnTable.LFC);
          N = GetLayerByHght(Sounding, ReturnTable.LFC + SfcH, false, true);
          N.virt_temp = virtemp(N.P, N.T, N.D);
        }

        let NVT = N.virt_temp;
        let N2VT = N2.virt_temp;
        let B1 = (ReturnTable.Path[i] - NVT) / CtoK(NVT);
        let B2 = (ReturnTable.Path[i + 1] - N2VT) / CtoK(N2VT);

        let LayerCape = Math.max(0, GRAVITY * (((B1 + B2) / 2) * HPart));

        ReturnTable.Cape += LayerCape;

        if (N.H - SfcH <= 6000) {
          ReturnTable.Cape6 += LayerCape;
        }

        if (N.H - SfcH <= 3000) {
          ReturnTable.Cape3 += LayerCape;
        }

        if (N.H - SfcH >= 3000 && N.H - SfcH <= 6000) {
          ReturnTable.Cape36 += LayerCape;
        }

        if (N.T >= -30 && N.T <= -10) {
          ReturnTable.HGZCape += LayerCape;
        } else if (N.T > -10) {
          ReturnTable.PreHGZCape += LayerCape;
        }

        if (N.T >= -17 && N.T <= -12) {
          ReturnTable.DGZCape += LayerCape;
        } else if (N.T > -12) {
          ReturnTable.PreDGZCape += LayerCape;
        }

      } else if ((ReturnTable.Path[i] - N.VT) < 0 && (N.H - SfcH < ReturnTable.LFC)) {
        let HPart = (N2.H - N.H);
        let NVT = N.virt_temp;
        let N2VT = N2.virt_temp;

        let B1 = (NVT - ReturnTable.Path[i]) / CtoK(NVT);
        let B2 = (N2VT - ReturnTable.Path[i + 1]) / CtoK(N2VT);

        ReturnTable.CINH -= Math.max(GRAVITY * ((B1 + B2) / 2 * HPart), 0);

      }

    } else if (N.H - SfcH >= ReturnTable.EL) {
      let HPart = (N2.H - N.H);

      let B1 = (ReturnTable.Path[i] - N.VT) / CtoK(N.VT);
      let B2 = (ReturnTable.Path[i + 1] - N2.VT) / CtoK(N2.VT);

      MPLC += Math.abs(GRAVITY * ((B1 + B2) / 2 * HPart));

      if (ReturnTable.Cape - MPLC >= 0) {
        ReturnTable.MPL = N.H - SfcH;
      }

    }
  }

  const buoyancyPoints = [];
  for (let i = 0; i < TSounding.length && i < ReturnTable.Path.length; i++) {
    const N = TSounding[i];
    if (!N) continue;
    const buoyancy = (ReturnTable.Path[i] - N.virt_temp) / CtoK(N.virt_temp);
    buoyancyPoints.push({
      H: N.H,
      P: N.P,
      T: N.T,
      B: buoyancy,
      VT: N.virt_temp,
      Cloud: N.P <= P[0],
    });
  }

  // Add the LCL itself as a point. The 1-hPa grid rarely lands on it, so without it the
  // cloud layer only began at the first grid level above the LCL and a parcel already
  // buoyant at its LCL got an LFC a few metres above it (KBUF SB: LFC 559 m vs LCL 551 m).
  {
    const LclEnv = GetLayerByPres(Sounding, P[0], "Thermo");
    const idx = buoyancyPoints.findIndex((pt) => pt.P <= P[0]);
    if (idx > 0 && buoyancyPoints[idx].P !== P[0] && !LclEnv.OutOfRange && qc(LclEnv.T) && qc(LclEnv.H)) {
      const envVT = virtemp(P[0], LclEnv.T, LclEnv.D);
      buoyancyPoints.splice(idx, 0, {
        H: LclEnv.H,
        P: P[0],
        T: LclEnv.T,
        B: (virtemp(P[0], P[1], P[1]) - envVT) / CtoK(envVT),
        VT: envVT,
        Cloud: true,
      });
    }
  }

  const positiveAreas = [];
  let currentArea = null;
  for (let i = 1; i < buoyancyPoints.length; i++) {
    const bot = buoyancyPoints[i - 1];
    const top = buoyancyPoints[i];
    if (!bot.Cloud || !top.Cloud) continue;

    let segments = [{ botH: bot.H, topH: top.H, botB: bot.B, topB: top.B }];
    if ((bot.B >= 0) !== (top.B >= 0)) {
      const crossingH = bot.H + (top.H - bot.H) * bot.B / (bot.B - top.B);
      segments = [
        { botH: bot.H, topH: crossingH, botB: bot.B, topB: 0 },
        { botH: crossingH, topH: top.H, botB: 0, topB: top.B },
      ];
    }

    for (const seg of segments) {
      const positive = seg.botB >= 0 && seg.topB >= 0;
      if (positive) {
        const depth = seg.topH - seg.botH;
        const cape = Math.max(0, GRAVITY * ((seg.botB + seg.topB) / 2) * depth);
        if (!currentArea) {
          currentArea = { bot: seg.botH, top: seg.topH, cape };
          positiveAreas.push(currentArea);
        } else {
          currentArea.top = seg.topH;
          currentArea.cape += cape;
        }
      } else {
        currentArea = null;
      }
    }
  }

  if (positiveAreas.length > 0) {
    const totalPositiveCape = positiveAreas.reduce((sum, area) => sum + area.cape, 0);
    ReturnTable.Cape = 0;
    ReturnTable.Cape3 = 0;
    ReturnTable.Cape6 = 0;
    ReturnTable.Cape36 = 0;
    ReturnTable.HGZCape = 0;
    ReturnTable.PreHGZCape = 0;
    ReturnTable.DGZCape = 0;
    ReturnTable.PreDGZCape = 0;
    ReturnTable.CINH = 0;

    const merged = [];
    for (const area of positiveAreas) {
      const last = merged[merged.length - 1];
      if (last && area.bot - last.top < 200) {
        last.top = area.top;
        last.cape += area.cape;
      } else {
        merged.push({ ...area });
      }
    }

    const minimumArea = Math.max(1, LFC_AREA_FRAC * totalPositiveCape);
    let resolved = merged.filter((area) => area.cape >= minimumArea);
    let resolvedArea = resolved.length
      ? resolved[resolved.length - 1]
      : (Math.floor(totalPositiveCape) > 0
        ? merged.reduce((largest, area) => area.cape > largest.cape ? area : largest)
        : null);

    if (!resolvedArea || Math.floor(totalPositiveCape) == 0) {
      ReturnTable.LFC = -9999;
      ReturnTable.EL = -9999;
      ReturnTable.MPL = -9999;
      ReturnTable.NCape = "--";
      ReturnTable.CINH = 0;
    } else {
      const LFCH = resolvedArea.bot;
      ReturnTable.LFC = Math.max(ReturnTable.LCL, LFCH - SfcH);

      const lastPoint = buoyancyPoints[buoyancyPoints.length - 1];
      // Still buoyant at the data top only when the open area at the top belongs to the
      // resolved (LFC/EL) area, as patch 029's LFCArea.Top === Area.Top. A filtered sliver
      // that is buoyant at the data top leaves the EL at the top of the resolved area.
      ReturnTable.Truncated = !!lastPoint
        && lastPoint.Cloud
        && lastPoint.B >= 0
        && resolvedArea.top >= lastPoint.H - 1;
      if (ReturnTable.Truncated) {
        ReturnTable.EL = -9999;
        ReturnTable.MPL = -9999;
      } else {
        ReturnTable.EL = resolvedArea.top - SfcH;
      }
    }

    for (let i = 1; i < buoyancyPoints.length; i++) {
      const bot = buoyancyPoints[i - 1];
      const top = buoyancyPoints[i];
      // CAPE counts positive area in the cloud layer only; CIN also counts every negative
      // layer below the LCL (SHARPpy parcelx totn), so sub-LCL segments are not skipped.
      const cloudSegment = bot.Cloud && top.Cloud;
      let segments = [{ botH: bot.H, topH: top.H, botB: bot.B, topB: top.B }];
      if ((bot.B >= 0) !== (top.B >= 0)) {
        const crossingH = bot.H + (top.H - bot.H) * bot.B / (bot.B - top.B);
        segments = [
          { botH: bot.H, topH: crossingH, botB: bot.B, topB: 0 },
          { botH: crossingH, topH: top.H, botB: 0, topB: top.B },
        ];
      }
      for (const seg of segments) {
        const segmentCape = seg.botB >= 0 && seg.topB >= 0
          ? Math.max(0, GRAVITY * ((seg.botB + seg.topB) / 2) * (seg.topH - seg.botH))
          : 0;
        if (segmentCape > 0 && !cloudSegment) {
          continue; // positive area below the LCL is not CAPE
        } else if (segmentCape > 0) {
          ReturnTable.Cape += segmentCape;
          // 0-3 and 0-6 km CAPE integrate to exactly 3 and 6 km AGL (as SHARPpy's b3km /
          // b6km), splitting the segment that crosses the boundary with linear buoyancy.
          const energyBelow = (hAgl) => {
            const hc = SfcH + hAgl;
            if (hc <= seg.botH) return 0;
            if (hc >= seg.topH) return segmentCape;
            const Bc = seg.botB + (seg.topB - seg.botB) * (hc - seg.botH) / (seg.topH - seg.botH);
            return Math.max(0, GRAVITY * ((seg.botB + Bc) / 2) * (hc - seg.botH));
          };
          const below3 = energyBelow(3000);
          const below6 = energyBelow(6000);
          ReturnTable.Cape3 += below3;
          ReturnTable.Cape6 += below6;
          ReturnTable.Cape36 += below6 - below3;
          if (top.T >= -30 && top.T <= -10) ReturnTable.HGZCape += segmentCape;
          else if (top.T > -10) ReturnTable.PreHGZCape += segmentCape;
          if (top.T >= -17 && top.T <= -12) ReturnTable.DGZCape += segmentCape;
          else if (top.T > -12) ReturnTable.PreDGZCape += segmentCape;
        } else if (ReturnTable.LFC != -9999 && top.H - SfcH <= ReturnTable.LFC) {
          // Below the LCL every negative layer counts; in the moist ascent only layers
          // below 500 mb count, as SHARPpy parcelx. No 500 mb height (above the data, or
          // heights missing aloft): the cap removes nothing.
          const L500 = GetLayerByPres(Sounding, 500, "Thermo");
          const H500 = (L500.OutOfRange || !qc(L500.H)) ? Infinity : L500.H;
          const cloudLayer = top.P <= P[0];
          if (!cloudLayer || seg.topH <= H500) {
            ReturnTable.CINH += Math.min(0, GRAVITY * ((seg.botB + seg.topB) / 2) * (seg.topH - seg.botH));
          }
        }
      }
    }
  } else if (type == "EFF") {
    return false;
  }

  if (Math.floor(ReturnTable.Cape) == 0) {
    ReturnTable.CINH = 0;
    ReturnTable.LFC = -9999;
    ReturnTable.EL = -9999;
    ReturnTable.MPL = -9999;
    ReturnTable.NCape = "--";
  }

  if (type == "EFF") {
    return ReturnTable.Cape >= 100 && ReturnTable.CINH >= -250;
  }
  // MPL (maximum parcel level): the level above the EL where the negative area has used up
  // the parcel's kinetic energy at the EL (net energy from the LFC), as SHARPpy's parcelx.
  if (!ReturnTable.Truncated && ReturnTable.EL != -9999 && ReturnTable.LFC != -9999) {
    const LFCH = ReturnTable.LFC + SfcH;
    const ELH = ReturnTable.EL + SfcH;
    let KE = 0;
    let reached = false;
    ReturnTable.MPL = -9999;

    for (let i = 1; i < buoyancyPoints.length && !reached; i++) {
      const bot = buoyancyPoints[i - 1];
      const top = buoyancyPoints[i];
      if (!bot.Cloud || !top.Cloud) continue;
      let segments = [{ botH: bot.H, topH: top.H, botB: bot.B, topB: top.B }];
      if ((bot.B >= 0) !== (top.B >= 0)) {
        const crossingH = bot.H + (top.H - bot.H) * bot.B / (bot.B - top.B);
        segments = [
          { botH: bot.H, topH: crossingH, botB: bot.B, topB: 0 },
          { botH: crossingH, topH: top.H, botB: 0, topB: top.B },
        ];
      }
      for (const seg of segments) {
        const E = GRAVITY * ((seg.botB + seg.topB) / 2) * (seg.topH - seg.botH);
        if (seg.botH >= LFCH - 1e-6 && seg.topH <= ELH + 1e-6) {
          // A notch deeper than the area below it restarts the count at the next LFC, so
          // KE is never negative at the EL.
          KE = Math.max(KE + E, 0);
        } else if (seg.botH >= ELH - 1e-6) {
          if (KE + E <= 0) {
            ReturnTable.MPL = Math.round(seg.botH - SfcH + (seg.topH - seg.botH) * (KE / -E));
            reached = true;
            break;
          }
          KE += E;
        }
      }
    }

    // Kinetic energy left at the data top: extrapolate above it with the environment held
    // at its top virtual temperature (isothermal) and the parcel cooling at the dry
    // adiabatic 9.81 C/km. The buoyancy deficit then grows linearly, d(z) = d0 + G z / Te,
    // so the negative area g (d0 z + G z^2 / (2 Te)) equals KE at
    // z = (-b + sqrt(b^2 + 4 a KE)) / (2 a), with a = g G / (2 Te) and b = g d0.
    if (!reached && KE > 0) {
      const last = buoyancyPoints[buoyancyPoints.length - 1];
      const Te = CtoK(last.VT);
      const G = 9.81 / 1000; // K/m
      const a = GRAVITY * G / (2 * Te);
      const b = GRAVITY * -last.B;
      const z = (-b + Math.sqrt(b * b + 4 * a * KE)) / (2 * a);
      if (Number.isFinite(z)) {
        ReturnTable.MPL = Math.round(last.H + z - SfcH);
      }
    }
  }

  if (ReturnTable.EL != -9999 && ReturnTable.LFC != -9999) {
    const ncape = ReturnTable.Cape / (ReturnTable.EL - ReturnTable.LFC);
    ReturnTable.NCape = Number.isFinite(ncape) ? ncape : "--";
  } else {
    ReturnTable.NCape = "--";
  }


  if (type != "EFF" && doEcape) {
    //ECape

    if (ReturnTable.EL == -9999) {
      ReturnTable.ECape.Cape = "--";
      ReturnTable.ECape.Path = false;
      return ReturnTable;
    }
    // Environment for the entraining parcel: every row with a valid pressure, height and
    // temperature (contract C3 leaves unbracketed values at -9999, e.g. trailing wind-only
    // levels, and a -9999 temperature made ecape_parcel's pressure march run away). The
    // arrays are indexed by row, so the winds come from the same rows (Sounding.DW holds
    // only the rows that had a dewpoint and is misaligned whenever one is missing); a
    // missing wind is NaN and calc_sr_wind averages the valid ones.
    // Moisture: a row without a dewpoint below the last dewpoint is skipped (the
    // neighbours are interpolated). Above the last dewpoint (RAOBs often stop Td at
    // 100-300 hPa) the vapour is taken as negligible (Td = T - 70 C, q ~ 0) where the
    // environment is colder than ECAPE_DRY_T (-40 C). If the dewpoints stop in a part of
    // the ascent warmer than that, below the EL, the entrainment of that moisture cannot be
    // estimated and ECAPE is missing ("--", ecape-parcel returns NaN there).
    var envP = [];
    var envH = [];
    var envT = [];
    var envD = [];
    var uwind = [];
    var vwind = [];
    let LastTd = -1;
    for (let i = 0; i < Sounding.P.length; i++) {
      if (qc(Sounding.P[i]) && qc(Sounding.H[i]) && qc(Sounding.T[i]) && qc(Sounding.D[i])) LastTd = i;
    }
    let MoistGap = false;

    for (let i = 0; i < Sounding.P.length; i++) {
      if (!qc(Sounding.P[i]) || !qc(Sounding.H[i]) || !qc(Sounding.T[i])) continue;
      let D = Sounding.D[i];
      if (!qc(D)) {
        if (i < LastTd) continue;
        if (Sounding.T[i] >= ECAPE_DRY_T && Sounding.H[i] - SfcH <= ReturnTable.EL) MoistGap = true;
        D = Sounding.T[i] - 70;
      }
      const W = Sounding.W[i];
      const Winds = W && qc(W.WS) && qc(W.WD) ? PolarToCartesianDeg(W.WS, W.WD) : { x: NaN, y: NaN };
      envP.push(Sounding.P[i]);
      envH.push(Sounding.H[i]);
      envT.push(Sounding.T[i]);
      envD.push(D);
      uwind.push(Winds.x);
      vwind.push(Winds.y);
    }
    let StormMotion = CSMot;
    if (!StormMotion || !Number.isFinite(StormMotion.x) || !Number.isFinite(StormMotion.y)) {
      const RM = GetBM(Sounding).RM;
      StormMotion = { x: RM.x, y: -RM.y };
    }
    const Info = {
      LFC: ReturnTable.LFC,
      EL: ReturnTable.EL,
      StormMotion: StormMotion,
      Cape: ReturnTable.Cape,
      PrclHght: ReturnTable.Start.H,
    }

    var newP = envP;

    if (envP[0] > 3000) {
      newP = envP.map((R) => R / 100);
    }

    // The environment must reach the EL: sampling past the parcel's last level held its
    // temperature fixed and made it hugely buoyant aloft.
    const EnvTop = envH.length ? envH[envH.length - 1] - SfcH : -Infinity;

    const EPrcl = envP.length > 1 && !MoistGap && EnvTop >= ReturnTable.EL
      ? ecape_parcel(newP, envH, envT, envD, uwind, vwind, true, true, true, Sounding, Info, StormMotion, 0, 1000, ReturnTable)
      : null;

    // ecape_parcel returns null without a usable storm motion (or is skipped when the
    // dewpoints end below the EL); a NaN parcel means a wind it needed (the 0-1 km
    // storm-relative wind) is missing. Either way ECAPE is missing.
    if (!EPrcl || !EPrcl[2] || !EPrcl[2].every((v) => Number.isFinite(v))) {
      ReturnTable.ECape.Cape = "--";
      ReturnTable.ECape.Path = false;
    } else {
      const EntrParcelReal = density_temperature(EPrcl[2], EPrcl[3], EPrcl[4]);

      const ECapeParcelPath = [];
      for (let i = 0; i < TSounding.length; i++) {
        ECapeParcelPath.push(
          (rev_linear_interp(EPrcl[0], EntrParcelReal, TSounding[i].P * 100) - 273.15)
        );
        //Glue fix to prevent ecape from being higher then the regular parcel
        // - 2 * (rev_linear_interp(EPrcl[0], EntrParcelReal, a * 100) - 273.15 - ReturnTable.Path[a]));
      }

      var ECapeAddition = 0;

      for (let i = 0; i < ECapeParcelPath.length - 1; i++) {
        let N = TSounding[i];
        let N2 = TSounding[i + 1];

        // Safety
        if (!N || !N2) continue;

        // LFC/EL are m AGL (contract C1) and slice heights are MSL: compare in AGL.
        if (N.H - SfcH < ReturnTable.EL) {
          if (Floor2nd == null && (N.H - SfcH >= ReturnTable.LFC)) {
            Floor2nd = N;
          }

          if ((ECapeParcelPath[i] - N.VT) >= 0 && (N.H - SfcH >= ReturnTable.LFC)) {
            let HPart = (N2.H - N.H);

            let B1 = (ECapeParcelPath[i] - N.VT) / CtoK(N.VT);
            let B2 = (ECapeParcelPath[i + 1] - N2.VT) / CtoK(N2.VT);

            let LayerCape = GRAVITY * ((B1 + B2) / 2 * HPart);
            ECapeAddition += LayerCape;
          }
        }
      }

      ReturnTable.ECape.Cape = ECapeAddition;
      ReturnTable.ECape.Path = ECapeParcelPath;
    }
  }


  return ReturnTable;
}


/**
 * Calculates the arithmetic mean equivalent potential temperature over a pressure layer.
 * @param {object} Sounding Sounding profile (pressure in hPa; temperatures in C).
 * @param {number} pb Bottom pressure (in hPa).
 * @param {number} pt Top pressure (in hPa).
 * @returns {number} Mean equivalent potential temperature (in C).
 */
function mean_thetae(Sounding, pb, pt, profile = null) {
  const native = profile || Sounding.Slice
    .filter((row) => qc(row[0]) && qc(row[2]) && qc(row[3]))
    .map((row) => ({ P: row[0], TE: thetae(row[0], row[2], row[3]) }));
  if (native.length == 0) return NaN;
  if (pt < native[native.length - 1].P) return NaN;

  let weighted = 0;
  let weight = 0;
  for (let p = pb; p >= pt; p -= 1) {
    let j = 0;
    while (j < native.length - 1 && native[j + 1].P >= p) j++;
    const lower = native[j];
    const upper = native[j + 1];
    let thetaE;
    if (lower.P == p) {
      thetaE = lower.TE;
    } else if (upper && lower.P > p) {
      const lp = Math.log(lower.P);
      const up = Math.log(upper.P);
      thetaE = Lerp(lower.TE, upper.TE, (lp - Math.log(p)) / (lp - up));
    } else {
      continue;
    }
    weighted += thetaE * p;
    weight += p;
  }
  return weight > 0 ? weighted / weight : NaN;
}

/**
 * Calculates wet-bulb temperature by lifting the parcel to saturation and returning
 * it to the original pressure.
 * @param {number} pres Pressure (in hPa).
 * @param {number} tmp Air temperature (in C).
 * @param {number} dew Dew-point temperature (in C).
 * @returns {number} Wet-bulb temperature (in C).
 */
export function wetbulb(pres, tmp, dew) {
  let P = drylift(pres, tmp, dew);
  return wetlift(P[0], P[1], pres);
}

/**
 * Estimates downdraft CAPE from the minimum mean equivalent potential temperature
 * layer and integrates negative buoyancy during the parcel's descent.
 * @param {object} Sound Sounding profile (pressure in hPa, height in m, temperatures in C).
 * @returns {object} Downdraft CAPE (in J/kg), downburst temperature (in F), starting
 * layer object, and parcel temperature/pressure traces (C and hPa).
 */
export function GetDCape(Sound) {
  let mine = 1000;
  let minp = -999;
  let dCape = 0;

  let StartSlice = GetLayerByPres(Sound, "SFC");
  const native = [];
  for (const row of Sound.Slice) {
    if (row[0] <= StartSlice.P && qc(row[0]) && qc(row[1]) && qc(row[2]) && qc(row[3])
      && !IsFilled(Sound, row, 2) && !IsFilled(Sound, row, 3)) {
      native.push({ P: row[0], H: row[1], T: row[2], D: row[3], TE: thetae(row[0], row[2], row[3]) });
    }
  }

  for (const level of native) {
    if (level.P < StartSlice.P - 400) break;
    const mean = mean_thetae(Sound, level.P, level.P - 100, native);
    if (Number.isFinite(mean) && mean < mine) {
      minp = level.P - 50;
      mine = mean;
    }
  }

  if (minp == -999) {
    return {
      DCape: 0,
      DownT: Math.round(CToF(StartSlice.T)),
      TempTrace: [],
      StartPres: StartSlice,
      PresTrace: [],
    };
  }

  let upper = GetLayerByPres(Sound, minp);
  let tp0 = wetbulb(upper.P, upper.T, upper.D);

  let ttrace = [tp0];
  let ptrace = [upper.P];

  for (let p = upper.P + 1; p < StartSlice.P; p++) {
    ttrace.push(wetlift(upper.P, tp0, p));
    ptrace.push(p);
  }
  ttrace.push(wetlift(upper.P, tp0, StartSlice.P));
  ptrace.push(StartSlice.P);

  let tp1 = tp0;
  let te1 = upper.T;
  let h1 = upper.H;

  const levels = native
    .filter((level) => level.P >= upper.P && level.P <= StartSlice.P)
    .sort((a, b) => a.P - b.P);
  let hPrev = upper.H;
  let tEnvPrev = upper.T;
  let tpPrev = tp0;
  for (const level of levels) {
    if (level.P == upper.P) continue;
    const tpNext = wetlift(upper.P, tp0, level.P);
    const tdef = (tpPrev - tEnvPrev) / CtoK(tEnvPrev);
    const tdef2 = (tpNext - level.T) / CtoK(level.T);
    dCape += GRAVITY * ((tdef + tdef2) / 2 * (level.H - hPrev));
    hPrev = level.H;
    tEnvPrev = level.T;
    tpPrev = tpNext;
  }

  return {
    DCape: dCape,
    // DownT is the descent trace's surface temperature (SHARPpy dcape ttrace[-1]).
    DownT: Math.round(CToF(ttrace[ttrace.length - 1])),
    TempTrace: ttrace,
    StartPres: upper,
    PresTrace: ptrace,
  };
}


// A height layer shallower than this has no meaningful lapse rate (an LFC 8 mm above a
// saturated surface gave "Sfc-LFC LR 88.78 C/km").
const MIN_LAPSE_DEPTH = 1; // m

/**
 * Calculates the mean virtual-temperature lapse rate between two heights, either
 * directly or by averaging fixed-height increments.
 * @param {object} Sounding Sounding profile (height in m, temperature in C).
 * @param {number|string} hb Bottom height above ground or "SFC" (in m).
 * @param {number} ht Top height above ground (in m).
 * @param {boolean} type Whether to average incremental lapse rates (in 1).
 * @param {number} rnd Rounding factor (default 10)
 * @returns {number|string} Lapse rate (in C/km), or "--" when unavailable or when the layer
 * is shallower than MIN_LAPSE_DEPTH.
 */
export function LapseRateHght(Sounding, hb, ht, type = false, rnd=10) {
  if (!type) {
    let Bot = GetLayerByHght(Sounding, hb, undefined, true);
    let Top = GetLayerByHght(Sounding, ht, undefined, true);

    if (Bot.OutOfRange || Top.OutOfRange || Bot.T == -9999 || Top.T == -9999) {
      return "--";
    }
    if (Math.abs(Top.H - Bot.H) < MIN_LAPSE_DEPTH) {
      return "--";
    }

    let N = Math.round(rnd * ((Top.VT - Bot.VT) / ((Bot.H - Top.H) * 1 / 1000))) / rnd;

    if (N != N) {
      return "--";
    }
    return N;
  } else {
    // Average 50 m increments over the same AGL layer as the direct method, weighting
    // each increment by its depth (the last one may be shorter).
    let N = 0;
    let Depth = 0;
    let LastLyr = GetLayerByHght(Sounding, hb, undefined, true);
    let i = (hb == "SFC") ? 0 : hb;

    if (LastLyr.OutOfRange || LastLyr.T == -9999) {
      return "--";
    }

    while (i < ht) {
      let dz = Math.min(50, ht - i);
      let NextLyr = GetLayerByHght(Sounding, i + dz, undefined, true);
      if (NextLyr.OutOfRange || NextLyr.T == -9999) {
        return "--";
      }
      N += dz * ((LastLyr.VT - NextLyr.VT) / (dz / 1000));
      Depth += dz;
      LastLyr = NextLyr;
      i += dz;
    }

    if (Depth < MIN_LAPSE_DEPTH) {
      return "--";
    }
    return Math.round(rnd * (N / Depth)) / rnd;
  }
}

/**
 * Calculates the mean virtual-temperature lapse rate between pressure levels,
 * either directly or by averaging layer increments.
 * @param {object} Sounding Sounding profile (pressure in hPa, height in m, temperature in C).
 * @param {number} PBot Bottom pressure (in hPa).
 * @param {number} PTop Top pressure (in hPa).
 * @param {boolean} type Whether to average incremental lapse rates (in 1).
 * @param {number} rnd Number to round to 
 * @returns {number|string} Lapse rate (in C/km), or "--" when unavailable.
 */
export function LapseRatePres(Sounding, PBot, PTop, type = false, rnd = 10) {
  if (!type) {
    let S = GetLayerByPres(Sounding, "SFC");

    if (S.P < PBot) {
      return "--";
    }

    let Bot = GetLayerByPres(Sounding, PBot);
    let Top = GetLayerByPres(Sounding, PTop);

    if (Bot.OutOfRange || Top.OutOfRange || !qc(Bot.T) || !qc(Top.T) || !qc(Bot.H) || !qc(Top.H)) {
      return "--";
    }

    return Math.round(rnd * (Top.VT - Bot.VT) / ((Bot.H - Top.H) * 1 / 1000)) / rnd;
  } else {
    // Average of the 1 hPa increment lapse rates weighted by each increment's depth (dz,
    // not dp), i.e. sum(dTv) / sum(dz), so it equals the layer lapse rate of the direct
    // method; same below-ground guard.
    let S = GetLayerByPres(Sounding, "SFC");

    if (S.P < PBot) {
      return "--";
    }

    let DTv = 0;
    let Depth = 0;
    let LastLyr = GetLayerByPres(Sounding, PBot);
    let i = PBot;

    if (LastLyr.OutOfRange || !qc(LastLyr.T) || !qc(LastLyr.H)) {
      return "--";
    }

    while (i > PTop) {
      let dp = Math.min(1, i - PTop);
      let NextLyr = GetLayerByPres(Sounding, i - dp);
      if (NextLyr.OutOfRange || !qc(NextLyr.T) || !qc(NextLyr.H)) {
        return "--";
      }
      DTv += LastLyr.VT - NextLyr.VT;
      Depth += NextLyr.H - LastLyr.H;
      LastLyr = NextLyr;
      i -= dp;
    }

    if (!(Depth > 0)) {
      return "--";
    }
    return Math.round(rnd * (DTv / (Depth / 1000))) / rnd;
  }
}


/**
 * Finds the bottom and top pressure bounds of the effective-inflow layer
 * (Thompson et al. 2007) the way SHARPpy's params.effective_inflow_layer does:
 * provided the most-unstable parcel qualifies, a parcel is lifted from every native
 * sounding level, from the surface up to the top of the data, and a level qualifies
 * when its parcel has CAPE >= 100 J/kg and CIN > -250 J/kg. The base is the first
 * qualifying level and the top is the last qualifying level below the first one
 * that fails.
 * @param {object} Sounding Sounding profile (pressure in hPa, height in m, temperatures in C).
 * @param {object} sfc Surface sounding layer, including pressure (in hPa).
 * @returns {{Bot: number, Top: number, isSfc: boolean}|false} Effective-inflow base/top pressures
 * (in hPa) and whether the base is at the surface, or false when no qualifying layer is found (in 1).
 */
export function EffInflowCalc(Sounding, sfc) {
  const ECAPE = 100;
  const ECINH = -250;

  // LiftParcel("EFF") answers true/false; accept a full parcel table as well.
  const Qualifies = (N) => {
    if (N === true) {
      return true;
    }
    return !!N && typeof N == "object" && N.Cape >= ECAPE && N.CINH > ECINH;
  };

  // OPTIMIZATION: Generate a lookup table for the entire atmosphere once.
  // This prevents recalculating the same math 10,000+ times inside the loops.
  // We use a sparse array where the index equals the pressure.
  let FastProfile = [];
  let StartP = Math.ceil(sfc.P);
  let EndSlice = GetLayerByPres(Sounding, "Last");
  let EndP = Math.floor(EndSlice.P);

  // Pre-calculate every integer pressure level needed for the lifts
  for (let p = StartP; p >= EndP; p--) {
    // We only need Thermo data (T/Td) for lifting, "Thermo" type usually skips vector wind math
    FastProfile[p] = GetLayerByPres(Sounding, p, "Thermo");
  }

  // SHARPpy only searches when the most-unstable parcel itself qualifies.
  const MUParcel = LiftParcel(Sounding, "MU", 0, false, FastProfile);
  if (!Qualifies(MUParcel)) {
    return false;
  }

  // Native levels from the surface up to (not including) the top valid level.
  let Levels = [];
  for (let i = 0; i < Sounding.Slice.length; i++) {
    const R = Sounding.Slice[i];
    if (R[0] <= sfc.P && QCCheck(R[0]) && QCCheck(R[2]) && QCCheck(R[3])) {
      Levels.push(R[0]);
    }
  }
  Levels.pop();

  let BotIdx = -1;
  for (let i = 0; i < Levels.length; i++) {
    if (Qualifies(LiftParcel(Sounding, "EFF", Levels[i], false, FastProfile))) {
      BotIdx = i;
      break;
    }
  }
  if (BotIdx < 0) {
    return false;
  }

  const Bot = Levels[BotIdx];
  const isSfc = Bot == sfc.P;

  // Top holds the last level that passed; stop at the first level that fails.
  let Top = Bot;
  for (let i = BotIdx + 1; i < Levels.length; i++) {
    if (!Qualifies(LiftParcel(Sounding, "EFF", Levels[i], false, FastProfile))) {
      break;
    }
    Top = Levels[i];
  }

  return { Bot, Top, isSfc };
}

/**
 * Calculates the component-wise average of two Cartesian wind vectors.
 * @param {{x: number, y: number}} L1 First wind vector (in kt).
 * @param {{x: number, y: number}} L2 Second wind vector (in kt).
 * @returns {{x: number, y: number}} Mean Cartesian wind vector (in kt).
 */
function WindShearAvg(L1, L2) {
  return { x: (L2.x + L1.x) / 2, y: (L2.y + L1.y) / 2 };
}

/**
 * Retrieves winds at two pressure levels and calculates their shear vector, or
 * their average vector when modify is true.
 * @param {object} Sounding Sounding profile (pressure in hPa; wind in kt).
 * @param {number} L1 Lower-level pressure (in hPa).
 * @param {number} L2 Upper-level pressure (in hPa).
 * @param {boolean} modify Return the mean of the endpoint winds instead of their difference (in 1).
 * @returns {{x: number, y: number}} Mean wind or wind-shear components (in kt); components are NaN
 * when the requested upper level lies outside the sounding.
 */
export function WindShearFindP(Sounding, L1, L2, modify = false) {
  let Lower = GetLayerByPres(Sounding, L1);
  let Higher = GetLayerByPres(Sounding, L2);
  const Top = GetLayerByPres(Sounding, "Last");

  if (L2 < Top.P || WindIsMissing(Lower) || WindIsMissing(Higher)){
    return {x: NaN, y:NaN}
  }

  if (modify) {
    return WindShearAvg(ConvertPolartoCart(Lower), ConvertPolartoCart(Higher))
  }

  return WindShear(ConvertPolartoCart(Lower), ConvertPolartoCart(Higher));
}

/**
 * Converts a speed from knots to metres per second.
 * @param {number} N Wind speed (in kt).
 * @returns {number} Wind speed (in m/s).
 */
function KTSTOM2(N) {
  return N * 0.514444444;
}

/**
 * Integrates positive and negative storm-relative environmental helicity over a
 * pressure- or height-bounded sounding layer.
 * @param {object} Sounding Sounding profile (pressure in hPa, height in m, wind in kt).
 * @param {number} Hbot Bottom pressure (in hPa) for type "Pres", or height (in m) for "Hght".
 * @param {number} Htop Top pressure (in hPa) for type "Pres", or height (in m) for "Hght".
 * @param {"Pres"|"Hght"} type Selects pressure-coordinate or height-coordinate bounds (in 1).
 * @param {{x: number, y: number}|false} RMot Optional storm-motion vector; uses configured motion if false (in kt).
 * @returns {{SRHP: number, SRHM: number}} Positive and negative storm-relative helicity contributions
 * (in m2/s2); either is NaN when the requested layer is out of sounding bounds.
 * @see Davies-Jones, R., Burgess, D., and Foster, M. (1990), Test of helicity as a tornado forecast parameter,
 * 16th Conference on Severe Local Storms, 588–592.
 */
export function GetSRH(Sounding, Hbot, Htop, type, RMot = false) {
  let SRHP = 0;
  let SRHM = 0;

  let BM = 0;
  if (RMot) {
    BM = RMot;
  } else {
    BM = CSMot;
  }
  if (!BM || !Number.isFinite(BM.x) || !Number.isFinite(BM.y)) {
    return { SRHM: NaN, SRHP: NaN };
  }

  const Top = GetLayerByPres(Sounding, "Last");

  //BM.y = BM.y;

  if (type == "Pres") {
    if (Htop < Top.P){
      return {SRHM: NaN, SRHP: NaN}
    }

    let Layers = getLayersWithinBounds(Sounding, Hbot, Htop, "Pres");
    if (Layers.some(WindIsMissing)) {
      return { SRHM: NaN, SRHP: NaN };
    }

    for (let i = 0; i < Layers.length - 1; i++) {
      let Sect1 = ConvertPolartoCart(Layers[i]);
      let Sect2 = ConvertPolartoCart(Layers[i + 1]);
      Sect1.y = -Sect1.y;
      Sect2.y = -Sect2.y;

      let u1 = KTSTOM2(Sect1.y - BM.y);
      let v1 = KTSTOM2(Sect1.x - BM.x);

      let u2 = KTSTOM2(Sect2.y - BM.y);
      let v2 = KTSTOM2(Sect2.x - BM.x);

      let H = (u1 * v2) - (u2 * v1);

      if (H > 0) {
        SRHP += H;
      } else {
        SRHM += H;
      }
    }
  } else if (type == "Hght") {
    const SH = GetLayerByHght(Sounding, "SFC");
    if (Htop > Top.H){
      return {SRHM: NaN, SRHP: NaN}
    }

    let Layers = getLayersWithinBounds(Sounding, Hbot, Htop, "Hght");
    if (Layers.some(WindIsMissing)) {
      return { SRHM: NaN, SRHP: NaN };
    }

    for (let i = 0; i < Layers.length - 1; i++) {
      let Sect1 = ConvertPolartoCart(Layers[i]);
      let Sect2 = ConvertPolartoCart(Layers[i + 1]);
      Sect1.y = -Sect1.y;
      Sect2.y = -Sect2.y;

      let u1 = KTSTOM2(Sect1.y - BM.y);
      let v1 = KTSTOM2(Sect1.x - BM.x);

      let u2 = KTSTOM2(Sect2.y - BM.y);
      let v2 = KTSTOM2(Sect2.x - BM.x);

      let H = (u1 * v2) - (u2 * v1);

      if (H > 0) {
        SRHP += H;
      } else {
        SRHM += H;
      }
    }
  }

  return { SRHP, SRHM };
}


/**
 * Integrates streamwise and crosswise vorticity through a pressure- or height-bounded layer.
 * @param {object} sound Sounding profile (pressure in hPa, height in m, wind in kt).
 * @param {number} bot Bottom pressure (hPa) or height above ground (m).
 * @param {number} top Top pressure (hPa) or height above ground (m).
 * @param {"Pres"|"Hght"} type Selects pressure-coordinate or height-coordinate bounds.
 * @param {{x: number, y: number}|false} RMot Storm-motion vector; uses configured motion if false (kt).
 * @returns {{SWV: number, CWV: number, SWPercent: number, LevelHght:number}} Layer-integrated signed streamwise
 * and crosswise vorticity (m/s; positive SWV is streamwise), the streamwiseness of the layer-integrated
 * vorticity (percent), and the layer depth (m; bottom minus top height, so negative, for "Pres").
 */
export function GetSWV(sound, bot, top, type, RMot = false, Skip=false){
  const soundingTop = GetLayerByPres(sound, "Last");
  if ((type === "Pres" && (top < soundingTop.P || bot < top)) ||
      // "Hght" bounds are m AGL, so compare with the AGL height of the data top.
      (type === "Hght" && (top > soundingTop.H - GetLayerByPres(sound, "SFC").H || bot > top)) ||
      (type !== "Pres" && type !== "Hght")) {
    return { SWV: NaN, CWV: NaN, SWPercent: NaN, LevelHght: NaN };
  }

  const configuredMotion = RMot || CSMot;
  if (RMot && (!Number.isFinite(RMot.x) || !Number.isFinite(RMot.y))) {
    return { SWV: NaN, CWV: NaN, SWPercent: NaN, LevelHght: NaN };
  }
  const motion = {
    x: Number.isFinite(configuredMotion?.x) ? configuredMotion.x : 0,
    y: Number.isFinite(configuredMotion?.y) ? configuredMotion.y : 0,
  };
  let layers = getLayersWithinBounds(sound, bot, top, type);
  if (Skip){
    //Idea here is for it to be 100m increments, but if the layer is less than 100m, it will just use the two endpoints
    //Interpolate the layers to 100m increments
    layers = [];

    if (type === "Pres") {
      const botLayer = GetLayerByPres(sound, bot);
      const topLayer = GetLayerByPres(sound, top);
      const heightDiff = topLayer.H - botLayer.H;
      const numIncrements = Math.floor(heightDiff / 100);

      for (let i = 0; i <= numIncrements; i++) {
        const interpHeight = botLayer.H + (i * 100); // MSL
        layers.push(GetLayerByHght(sound, interpHeight, false));
      }

      // Ensure the top layer is included
      if (layers[layers.length - 1].H < topLayer.H) {
        layers.push(topLayer);
      }
    } else {
      const botLayer = GetLayerByHght(sound, bot);
      const topLayer = GetLayerByHght(sound, top);
      const heightDiff = topLayer.H - botLayer.H;
      const numIncrements = Math.floor(heightDiff / 100);

      for (let i = 0; i <= numIncrements; i++) {
        const interpHeight = botLayer.H + (i * 100); // MSL
        layers.push(GetLayerByHght(sound, interpHeight, false));
      }

      // Ensure the top layer is included
      if (layers[layers.length - 1].H < topLayer.H) {
        layers.push(topLayer);
      }
    }

  }
  if (layers.some(WindIsMissing)) {
    return { SWV: NaN, CWV: NaN, SWPercent: NaN, LevelHght: NaN };
  }
  let SWV = 0;
  let CWV = 0;
  let SP = 0;
  for (let i = 0; i < layers.length - 1; i++) {
    const lowerWind = ConvertPolartoCart(layers[i]);
    const upperWind = ConvertPolartoCart(layers[i + 1]);
    const stormRelativeWind = {
      x: KTSTOM2((lowerWind.x + upperWind.x) / 2 - motion.x),
      y: KTSTOM2((lowerWind.y + upperWind.y) / 2 - motion.y),
    };
    const stormRelativeSpeed = Mag(stormRelativeWind);
    const shear = {
      x: KTSTOM2(upperWind.x - lowerWind.x),
      y: KTSTOM2(upperWind.y - lowerWind.y),
    };

    if (stormRelativeSpeed === 0) continue;

    // Signed sums: anti-streamwise (or opposite-crosswise) sub-layers cancel instead of adding.
    SWV += (stormRelativeWind.x * shear.y - stormRelativeWind.y * shear.x) / stormRelativeSpeed;
    CWV += (stormRelativeWind.x * shear.x + stormRelativeWind.y * shear.y) / stormRelativeSpeed;
  }

  const LevelHght = (type === "Pres") ? (GetLayerByPres(sound, bot).H - GetLayerByPres(sound, top).H) : (top - bot);
  const totalVorticity = Math.hypot(SWV, CWV);
  const SWPercent = totalVorticity === 0 ? 0 : (Math.abs(SWV) / totalVorticity) * 100;
  return { SWV, CWV, SWPercent, LevelHght };
}

/**
 * Retrieves winds at two height levels and calculates their shear vector, or
 * their average vector when modify is true.
 * @param {object} Sounding Sounding profile (height in m; wind in kt).
 * @param {number} L1 Lower-level height above ground (in m).
 * @param {number} L2 Upper-level height above ground (in m).
 * @param {boolean} modify Return the mean of the endpoint winds instead of their difference (in 1).
 * @returns {{x: number, y: number}} Mean wind or wind-shear components (in kt); components are NaN
 * when the requested upper level lies outside the sounding.
 */
export function WindShearFind(Sounding, L1, L2, modify = false) {
  let Lower = GetLayerByHght(Sounding, L1);
  let Higher = GetLayerByHght(Sounding, L2);
  const Top = GetLayerByPres(Sounding, "Last");

  if (L2 > Top.H){
    return {x: NaN, y:NaN}
  }

  if (modify) {
    return WindShearAvg(ConvertPolartoCart(Lower), ConvertPolartoCart(Higher))
  }

  return WindShear(ConvertPolartoCart(Lower), ConvertPolartoCart(Higher));
}


/**
 * Retrieves or interpolates a sounding layer at a specified temperature or wet-bulb
 * temperature; "SFC" selects the first valid surface layer.
 * @param {object} Sounding Sounding profile (temperatures in C, pressure in hPa, height in m).
 * @param {number|string} Level Requested temperature (in C), or "SFC".
 * @param {boolean} wetbulb Match the wet-bulb temperature field rather than air temperature (in 1).
 * @returns {object} Interpolated or boundary sounding layer with pressure (hPa), height (m),
 * temperatures (C), wind direction (deg), and wind speed (kt). When the temperature is
 * never reached it is the top layer with OutOfRange: true.
 */
export function GetLayerByTemp(Sounding, Level, wetbulb = false) {
  if (Level == "SFC") {
    let P = Sounding.Slice[0];
    if (QCCheck(P[0]) && QCCheck(P[1]) && QCCheck(P[2]) && QCCheck(P[3]) && QCCheck(P[4]) && QCCheck(P[5]) && QCCheck(P[6])) {
      return ConvertToInfo(Sounding.Slice[0], Sounding.Slice[0][0]);
    } else {
      return ConvertToInfo(Sounding.Slice[1], Sounding.Slice[1][0]);
    }
  }

  let Iter = 2;

  if (wetbulb) {
    Iter = 6;
  }

  let FirstLvl = Math.min(Sounding.Slice.length-1, 1);

  // Scan upward over the rows where the field is valid, so missing values never
  // create a false crossing.
  let Pr = null;
  for (let i = 0; i < Sounding.Slice.length; i++) {
    let Rr = Sounding.Slice[i];
    if (!ValidVal(Rr[0]) || !ValidVal(Rr[Iter])) {
      continue;
    }

    let Pres = null;
    if (Rr[Iter] == Level) {
      Pres = Rr[0];
    } else if (Pr && ((Pr[Iter] > Level && Rr[Iter] < Level) || (Pr[Iter] < Level && Rr[Iter] > Level))) {
      // ln(p) is interpolated linearly in temperature (SHARPpy params.temp_lvl); every other
      // field is then interpolated in ln(p) at that pressure.
      let LerpFactor = GetLerpFactor(Pr[Iter], Rr[Iter], Level);
      Pres = Math.exp(Lerp(Math.log(Pr[0]), Math.log(Rr[0]), LerpFactor));
    }

    if (Pres !== null) {
      let Slice = InterpRowAtPres(Sounding, Pres);
      Slice[Iter] = Level;
      return FlagRange(ConvertToInfo(Slice, Sounding.Slice[FirstLvl][0]), false);
    }
    Pr = Rr;
  }

  // The temperature is never reached (SHARPpy temp_lvl returns masked): flag it
  // (contract C2) and return the top layer.
  return FlagRange(ConvertToInfo(Sounding.Slice[Sounding.Slice.length-1], Sounding.Slice[FirstLvl][0]), true, true);
}


/**
 * Calculates a pressure-weighted mean Cartesian wind between two pressure levels.
 * @param {object} Sounding Sounding profile (pressure in hPa; wind in kt).
 * @param {number} PBot Bottom pressure (in hPa).
 * @param {number} PTop Top pressure (in hPa).
 * @param {number} [Inc=1] Pressure sampling interval (in hPa). Defaults to 1 hPa, as SHARPpy's
 * winds.mean_wind does; an undefined step used to stop the loop after the bottom level.
 * @returns {{x: number, y: number}} Pressure-weighted mean Cartesian wind components (in kt).
 */
export function MeanWind(Sounding, PBot, PTop, Inc = 1) {
  const top = GetLayerByPres(Sounding, "Last");
  if (PTop < top.P) return { x: NaN, y: NaN };
  let TWeight = 0;
  let WX = 0;
  let WY = 0;
  let Values = [];

  if (Inc == 1){
    for (let i = PBot; i > PTop; i -= Inc) {
      let Layer = GetLayerByPres(Sounding, i, "Wind");
      if (WindIsMissing(Layer)) return { x: NaN, y: NaN };
      let Wind = ConvertPolartoCart(Layer);

      TWeight += Layer.P;
      WX += Wind.x * Layer.P;
      WY += Wind.y * Layer.P;
    }
    let TopLayer = GetLayerByPres(Sounding, PTop, "Wind");
    if (WindIsMissing(TopLayer)) return { x: NaN, y: NaN };
    let TopWind = ConvertPolartoCart(TopLayer);
    TWeight += TopLayer.P;
    WX += TopWind.x * TopLayer.P;
    WY += TopWind.y * TopLayer.P;
  } else {
    for (let i = PBot; i > PTop; i -= Inc) {
      let Layer = GetLayerByPres(Sounding, i, "Wind");
      if (WindIsMissing(Layer)) return { x: NaN, y: NaN };
      let Wind = ConvertPolartoCart(Layer);

      TWeight += i;
      WX += Wind.x * i;
      WY += Wind.y * i;
    }
  }

  return { x: WX / TWeight, y: WY / TWeight };
}

/**
 * Estimates saturation vapour pressure from temperature using a polynomial fit.
 * Deliberately SHARPpy's thermo.vappres (Wobus polynomial), kept with the other SHARPpy
 * thermodynamic primitives (wetlift/satlift/thetae) for SHARPpy parity even though it
 * differs slightly from MetPy's Ambaum saturation vapour pressure.
 * @param {number} temp Temperature (in C).
 * @returns {number} Saturation vapour pressure (in hPa), or the missing-data sentinel (in ANY).
 * @see Bolton, D. (1980), The Computation of Equivalent Potential Temperature,
 * https://doi.org/10.1175/1520-0493(1980)108%3C1046:TCDMAA%3E2.0.CO;2
 */
export function VaporPressure(temp) {
  if (!qc(temp)) return RMISSD;
  // Polynomial approximation for Vapor Pressure
  var pol = temp * (1.1112018E-17 + temp * (-3.0994571E-20));
  pol = temp * (2.1874425E-13 + temp * (-1.789232E-15 + pol));
  pol = temp * (4.3884180E-09 + temp * (-2.988388E-11 + pol));
  pol = temp * (7.8736169E-05 + temp * (-6.111796E-07 + pol));
  pol = 0.99999683E-00 + temp * (-9.082695E-03 + pol);
  pol = pol * pol;
  pol = pol * pol;
  return 6.1078 / (pol * pol);
}

/**
 * Converts Cartesian wind components to meteorological wind direction and speed.
 * @param {{x: number, y: number}} V1 Cartesian wind components (in kt).
 * @returns {{WD: number, WS: number}} Rounded wind direction (in deg) and speed (in kt).
 */
export function ConvertCartToPolarReal(V1) {
  const dy = V1.y - 0;
  const dx = V1.x - 0;
  const radians = Math.atan2(dy, dx); // Angle in radians
  const degrees = radians * 180 / Math.PI; // Convert to degrees
  return { WD: Math.round((degrees + 270) % 360), WS: Mag(V1) };
}

/**
 * Calculates the signed shortest angular difference from angle2 to angle1.
 * @param {number} angle1 First direction (in deg).
 * @param {number} angle2 Second direction (in deg).
 * @returns {number} Signed shortest angular difference in the range [-180, 180) (in deg).
 */
function getAngleDifference(angle1, angle2) {
    let diff = (angle1 - angle2 + 180) % 360 - 180;
    return diff < -180 ? diff + 360 : diff;
}

/**
 * Estimates water-vapour mixing ratio from pressure and dew-point temperature.
 * @param {number} pres Pressure (in hPa).
 * @param {number} temp Dew-point temperature (in C).
 * @returns {number} Mixing ratio (in g/kg), or the missing-data sentinel (in ANY).
 * @see Bolton, D. (1980), The Computation of Equivalent Potential Temperature,
 * https://doi.org/10.1175/1520-0493(1980)108%3C1046:TCDMAA%3E2.0.CO;2
 */
export function mixratio(pres, temp) {
  if (!qc(pres) || !qc(temp)) return RMISSD;
  // Calculate mixing ratio given Pressure (mb) and Temp/Dewpoint (C)
  // Note: logic follows legacy script.js approximation
  var x = 0.02 * (temp - 12.5 + 7500.0 / pres);
  var wfw = 1.0 + 0.0000045 * pres + 0.0014 * x * x;
  var fwesw = wfw * VaporPressure(temp);
  return 621.97 * (fwesw / (pres - fwesw));
}

/**
 * Converts wind speed from knots to miles per hour.
 * @param {number} k Wind speed (in kt).
 * @returns {number} Wind speed (in mph).
 */
function KTStoMPH(k){
  return k * 1.15078;
}

/**
 * Converts wind speed from miles per hour to knots.
 * @param {number} k Wind speed (in mph).
 * @returns {number} Wind speed (in kt).
 */
function MPHtoKTS(k){
  return k/1.15078;
}

/**
 * Integrates water-vapour mixing ratio through the valid sounding column to estimate
 * precipitable water, skipping invalid layers and levels above 400 hPa.
 * @param {Array<number>} pressures Pressure profile, paired with dewpoints (in hPa).
 * @param {Array<number>} dewpoints Dew-point temperatures paired with pressures (in C).
 * @returns {number|null} Precipitable water (in in), rounded to two decimal places, or null
 * when arrays are missing or have different lengths.
 * @see American Meteorological Society, Glossary of Meteorology, "precipitable water",
 * https://glossary.ametsoc.org/wiki/precipitable_water/
 */
export function calculatePWAT(pressures, dewpoints) {
  if (!pressures || !dewpoints || pressures.length !== dewpoints.length) return null;

  // Integrate upward from the highest pressure whatever the input order (SHARPpy's
  // precip_water integrates monotonically in pressure): keep the valid levels and sort
  // them by decreasing pressure. A duplicated pressure then adds a zero-depth layer.
  const levels = [];
  for (let i = 0; i < pressures.length; i++) {
    if (qc(pressures[i]) && qc(dewpoints[i])) levels.push([pressures[i], dewpoints[i]]);
  }
  levels.sort((a, b) => b[0] - a[0]);
  // No layer with dew points at both ends (e.g. no dew points at all): missing, as SHARPpy's
  // masked precip_water, rather than 0 in.
  if (levels.length < 2) return null;

  let pwat = 0;

  // Iterate through layers
  for (let i = 0; i < levels.length - 1; i++) {
    const [p1, d1] = levels[i];
    const [p2, d2] = levels[i + 1];

    // Stop if we go too high (e.g., < 400mb)
    if (p2 < 400) continue;

    const mr1 = mixratio(p1, d1);
    const mr2 = mixratio(p2, d2);

    if (mr1 !== RMISSD && mr2 !== RMISSD) {
      // Layer average mixing ratio * pressure thickness * constant
      pwat += ((mr1 + mr2) / 2) * (p1 - p2) * 0.00040173;
    }
  }

  return parseFloat(pwat.toFixed(2));
}

/**
 * Calculates the requested severe-weather, fire-weather, winter-weather, fog, or
 * apparent-temperature parameter from sounding, parcel, and wind analysis results.
 * Supported Type values include SCP, STPF, STPC, VTPC, SHIP, WNDG, PWAT,
 * DerechoComp, EHI, SigSvr, ttadiff, KI, TT, HDWI, BRN, Rot, DewDP1km, LCLRH,
 * RFTI, Fosberg, MaxT, TEHI, TTS, MaxWB, SnowSquall, ConvT, LHP, RFP, FSI, FTV,
 * FeelsLike, and WBGT.
 * @param {object} Info Analysis inputs, including sounding, parcel, wind, and thermodynamic profiles
 * (with field-specific units).
 * @param {string} Type Name of the parameter to calculate (in 1).
 * @param {boolean} STPF Legacy optional flag; it does not affect the current calculations (in 1).
 * @returns {number|string|null|undefined} Requested parameter. Units depend on Type: temperatures
 * are in F or C as applicable; temperature differences are in C; PWAT is in in; Rot is in deg;
 * LCLRH is in %; BRN and composite/severe indices are in 1; other specialized index units are
 * (in ANY). Returns "--" for some unavailable temperature outputs, null for invalid PWAT
 * inputs, or undefined for an unsupported Type.
 * @see National Weather Service, Heat Index,
 * https://www.weather.gov/safety/heat-index
 * @see National Weather Service, Wind Chill,
 * https://www.weather.gov/safety/cold-wind-chill-chart
 */
export function GetParams(Info, Type, STPF = false) {
  // Composites built from kinematic inputs are missing (NaN, so numeric callers such as
  // the tornado side panel keep working) when an input is missing (contract C3).
  const kinematicInputs = {
    SCP: ["ESRH", "EBWD"], STPF: ["BWD06", "SRH01"], STPC: ["ESRH", "EBWD"], VTPC: ["ESRH", "EBWD"],
    SHIP: ["BWD06"], SigSvr: ["BWD06"], TEHI: ["BWD06", "SRH01"], TTS: ["BWD06", "SRH01"], LHP: ["BWD06"],
  }[Type];
  if (kinematicInputs && kinematicInputs.some((k) => missingKinematic(Info.Wnd[k]))) {
    return NaN;
  }

  if (Type == "SCP") {
    let scp = 0;

    let EBWD = Info.Wnd.EBWD == "--" ? 0 : KTSTOM2(Mag(Info.Wnd.EBWD));

    if (EBWD > 20) {
      EBWD = 20;
    } else if (EBWD < 10) {
      EBWD = 0;
    }

    let mucapeT = Info.Parcels.MU.Cape / 1000;
    let esrhT = Info.Wnd.ESRH / 50;
    let ebwdT = EBWD / 20;

    return Math.round(100 * mucapeT * esrhT * ebwdT) / 100;
  } else if (Type == "STPF") {
    let sblcl = Info.Parcels.SB.LCL;

    if (sblcl < 1000) {
      sblcl = 1;
    } else if (sblcl > 2000) {
      sblcl = 0;
    } else {
      sblcl = (2000 - sblcl) / 1000;
    }

    let bwd = KTSTOM2(Mag(Info.Wnd.BWD06));

    if (bwd > 30) {
      bwd = 1.5;
    } else if (bwd < 12.5) {
      bwd = 0;
    } else {
      bwd /= 20;
    }

    let cape = Info.Parcels.SB.Cape / 1500;
    let srh = (Info.Wnd.SRH01.SRHP + Info.Wnd.SRH01.SRHM) / 150;

    return Math.round(100 * (cape * srh * bwd * sblcl)) / 100;
  } else if (Type == "STPC") {
    const lat = Info.Sounding && Info.Sounding.Coords ? Number(Info.Sounding.Coords.lat) : NaN;
    const hemi = lat < 0 ? -1 : 1;
    let cape = Info.Parcels.ML.Cape / 1500;
    let srh = hemi * Info.Wnd.ESRH / 150;

    let ebwd = Info.Wnd.EBWD == "--" ? 0 : KTSTOM2(Mag(Info.Wnd.EBWD));

    if (ebwd < 12.5) {
      ebwd = 0;
    } else if (ebwd > 30) {
      ebwd = 1.5;
    } else {
      ebwd = ebwd / 20;
    }

    let mllcl = Info.Parcels.ML.LCL;

    if (mllcl < 1000) {
      mllcl = 1;
    } else if (mllcl > 2000) {
      mllcl = 0;
    } else {
      mllcl = (2000 - mllcl) / 1000;
    }

    let mlcin = Info.Parcels.ML.CINH;

    if (mlcin > -50) {
      mlcin = 1;
    } else if (mlcin < -200) {
      mlcin = 0;
    } else {
      mlcin = (mlcin + 200) / 150;
    }

    return (hemi * Math.round(100 * Math.max(0, cape * srh * ebwd * mllcl * mlcin)) / 100) || 0;
  } else if (Type == "VTPC") {
    let cape = Info.Parcels.ML.Cape / 1700;
    let srh = Info.Wnd.ESRH / 250;

    let ebwd = Info.Wnd.EBWD == "--" ? 0 : KTSTOM2(Mag(Info.Wnd.EBWD));

    if (ebwd < 20) {
      ebwd = 0;
    } else if (ebwd > 45) {
      ebwd = 1.5;
    } else {
      ebwd = ebwd / 30;
    }

    let mllcl = Info.Parcels.ML.LCL;

    if (mllcl < 750) {
      mllcl = 1;
    } else if (mllcl > 1750) {
      mllcl = 0;
    } else {
      mllcl = (1750 - mllcl) / 750;
    }

    let mlcin = Info.Parcels.ML.CINH;

    if (mlcin > -50) {
      mlcin = 1;
    } else if (mlcin < -200) {
      mlcin = 0;
    } else {
      mlcin = (mlcin + 200) / 150;
    }

    let cape3 = Info.Parcels.ML.Cape3;

    if (cape3 > 100){
      cape3 = 2;
    } else {
      cape3 = clamp(cape3/50, 0, 2);
    }

    let L700 = GetLayerByPres(Info.Sounding.Sounding, 700)
    let L500 = GetLayerByPres(Info.Sounding.Sounding, 500)

    let MLLR = 1000 * (L700.VT - L500.VT)/(L500.H - L700.H);

    if (MLLR > 8.5){
      MLLR = 2;
    } else {
      MLLR = clamp((MLLR-4.5)/2, 0, 2);
    }

    return Math.round(100 * (cape * srh * ebwd * mllcl * mlcin * cape3 * MLLR)) / 100;
  } else if (Type == "SHIP") {
    let Mucape = Info.Parcels.MU.Cape;
    let PrclStart = Info.Parcels.MU.Start;
    if (PrclStart == undefined){
      return 0;
    }
    let L500 = presLevel(Info.Sounding.Sounding, 500);
    let LR = LapseRatePres(Info.Sounding.Sounding, 700, 500, false, 100);
    if (!L500 || !Number.isFinite(LR)) return NaN;
    let BWD = clamp(KTSTOM2(Mag(Info.Wnd.BWD06)), 7, 27);
    let MR = clamp(mixratio(PrclStart.P, PrclStart.D), 11, 13.6);
    let tmp500 = -Math.min(-5.5, L500.T);
    let Ship = (Mucape * LR * tmp500 * MR * BWD) / 42000000;

    if (Mucape < 1300) {
      Ship *= (Mucape / 1300);
    }

    if (LR < 5.8) {
      Ship *= (LR / 5.8);
    }

    let FZL = GetLayerByTemp(Info.Sounding.Sounding, 0);
    if (foundTempHeight(FZL, 0) && FZL.H < 2400) {
      Ship *= (FZL.H / 2400)
    }

    return Math.round(100 * Ship) / 100;
  } else if (Type == "WNDG") {
    let lr03 = LapseRateHght(Info.Sounding.Sounding, "SFC", 3000, false);

    if (lr03 < 7) {
      lr03 = 0;
    }

    let mlcin = Info.Parcels.ML.CINH;

    if (mlcin < -50) {
      mlcin = -50;
    }

    let cape = Info.Parcels.ML.Cape;
    // console.log("A");
    const L1 = GetLayerByHght(Info.Sounding.Sounding, 1000);
    const L35 = GetLayerByHght(Info.Sounding.Sounding, 3500);
    // Missing (as SHARPpy masks it) when the data end below 3.5 km AGL (contract C2) or the
    // 0-3 km lapse rate is unavailable, rather than a mean over a shorter layer.
    if (L1.OutOfRange || L35.OutOfRange || !Number.isFinite(lr03)) return NaN;
    let PB = L1.P;
    let PT = L35.P;
    let meanW = MeanWind(Info.Sounding.Sounding, PB, PT, 1);
    if (missingKinematic(meanW)) return NaN;

    // SHARPpy params.wndg: 1-3.5 km pressure-weighted mean wind in m/s.
    meanW = KTSTOM2(Math.sqrt(Math.pow(meanW.x, 2) + Math.pow(meanW.y, 2)));

    return Math.round(100 * (lr03 / 9) * (50 + mlcin) / 40 * cape / 2000 * meanW / 15) / 100;
  } else if (Type == "PWAT") {
    let snd = Info.Sounding.Sounding;
    return calculatePWAT(snd.P, snd.D);
  } else if (Type == "DerechoComp") {
    const L6 = GetLayerByHght(Info.Sounding.Sounding, 6000);
    // Missing (as SHARPpy masks it) when the data end below 6 km AGL (contract C2), rather
    // than shear and mean wind over a shorter layer.
    if (L6.OutOfRange) return NaN;
    let PB = GetLayerByHght(Info.Sounding.Sounding, "SFC").P;
    let PT = L6.P;
    let Shear06V = WindShearFindP(Info.Sounding.Sounding, PB, PT);
    let MeanW = MeanWind(Info.Sounding.Sounding, PB, PT, 1);
    if (missingKinematic(Shear06V) || missingKinematic(MeanW)) return NaN;
    let Shear06 = Mag(Shear06V);
    let meanW = Math.sqrt(Math.pow(MeanW.x, 2) + Math.pow(MeanW.y, 2));

    return Math.round(100 * (Info.TProf.DCapeProf.DCape / 980) * (Info.Parcels.MU.Cape / 2000) * (Shear06 / 20) * (meanW / 16)) / 100;
  } else if (Type == "EHI") {
    let cape = Info.DP.Cape;

    return Math.round(10 * (cape * (Info.SRHAmn)) / 160000) / 10;
  } else if (Type == "SigSvr") {
    return Math.round(Info.Parcels.ML.Cape * KTSTOM2(Mag(Info.Wnd.BWD06)));
  } else if (Type == "ttadiff") {
    // SHARPpy params.thetae_diff: maximum minus minimum theta-e over the raw
    // levels in the lowest 3 km AGL, or 0 when the maximum lies above the minimum.
    let Snd = Info.Sounding.Sounding;
    let SfcH = GetLayerByHght(Snd, "SFC").H;
    let Max = null;
    let Min = null;

    for (let i = 0; i < Snd.Slice.length; i++) {
      let L = Snd.Slice[i];
      if (L[1] - SfcH > 3000) break;
      if (!qc(L[2]) || !qc(L[3])) continue;
      let te = thetae(L[0], L[2], L[3]);
      if (Max === null || te > Max.te) Max = { te, P: L[0] };
      if (Min === null || te < Min.te) Min = { te, P: L[0] };
    }

    if (Max === null) return "--";
    if (Max.P < Min.P) return 0;
    return Math.round(Max.te - Min.te);
  } else if (Type == "KI") {
    let mb500 = presLevel(Info.Sounding.Sounding, 500);
    let mb700 = presLevel(Info.Sounding.Sounding, 700, true);
    let mb850 = presLevel(Info.Sounding.Sounding, 850, true);
    // Missing when a level is below ground or above the data (contract C2).
    if (!mb500 || !mb700 || !mb850) return "--";

    return (mb850.T - mb500.T) + mb850.D - (mb700.T - mb700.D);
  } else if (Type == "TT") {
    let mb500 = presLevel(Info.Sounding.Sounding, 500);
    let mb850 = presLevel(Info.Sounding.Sounding, 850, true);
    // Missing when a level is below ground or above the data (contract C2).
    if (!mb500 || !mb850) return "--";

    return (mb850.T - mb500.T) + (mb850.D - mb500.T);
  } else if (Type == "HDWI") {
    // Hot-Dry-Windy Index (Srock et al. 2018): maximum wind speed (m/s) times
    // maximum vapor-pressure deficit (hPa), each taken over the lowest 500 m AGL.
    let MaxWS = -1;
    let MaxVPD = -1;

    for (let i = 0; i <= 500; i += 10) {
      let Upr = GetLayerByHght(Info.Sounding.Sounding, i);
      if (!Upr) continue;
      if (qc(Upr.WS)) MaxWS = Math.max(MaxWS, KTSTOM2(Upr.WS));
      if (qc(Upr.T) && qc(Upr.D)) MaxVPD = Math.max(MaxVPD, VaporPressure(Upr.T) - VaporPressure(Upr.D));
    }

    if (MaxWS < 0 || MaxVPD < 0) return "--";
    return Math.round(MaxWS * MaxVPD);
  } else if (Type == "BRN") {
    let SFC = GetLayerByHght(Info.Sounding.Sounding, "SFC");
    let s5 = GetLayerByHght(Info.Sounding.Sounding, 500);
    let s6 = GetLayerByHght(Info.Sounding.Sounding, 6000);
    // Missing (as SHARPpy masks it) when the data end below 6 km AGL (contract C2).
    if (s5.OutOfRange || s6.OutOfRange) return NaN;
    let Meanin6km = MeanWind(Info.Sounding.Sounding, SFC.P, s6.P, 1);
    let Meanin500m = MeanWind(Info.Sounding.Sounding, SFC.P, s5.P, 1);
    if (missingKinematic(Meanin6km) || missingKinematic(Meanin500m)) return NaN;

    const du = Meanin6km.x - Meanin500m.x;
    const dv = Meanin6km.y - Meanin500m.y;

    // Magnitude of shear vector, in m/s as in SHARPpy params.bulk_rich
    // (both means pressure-weighted).
    const U = KTSTOM2(Math.sqrt(du * du + dv * dv));

    if (U === 0) return 0;
    return Info.Parcels.ML.Cape / (0.5 * U * U);
  } else if (Type == "Rot") {
    // Net 0-3 km directional change (deg), summed over 250 m steps (the label is
    // '3km °change', so this is the total turning, not degrees per km).
    let M = 0;

    for (let i = 250; i <= 3000; i += 250) {
      let Lwr = GetLayerByHght(Info.Sounding.Sounding, i - 250);
      let Upr = GetLayerByHght(Info.Sounding.Sounding, i);
      if (!Lwr || !Upr || !qc(Lwr.WD) || !qc(Upr.WD) || !qc(Lwr.WS) || !qc(Upr.WS)) {
        return "--"; // missing winds in the layer (contract C3)
      }
      M += ((Lwr.WD - Upr.WD) + 540) % 360 - 180;
    }

    return Math.abs(Math.round(M));
  } else if (Type == "DewDP1km") {
    let M = 9999999;

    for (let i = 0; i < 1000; i += 100) {
      let Upr = GetLayerByHght(Info.Sounding.Sounding, i);
      M = Math.min(M, Upr.T - Upr.D)
    }

    return Math.round(10 * M) / 10;
  } else if (Type == "LCLRH") {
    let sfc = GetLayerByHght(Info.Sounding.Sounding, "SFC");
    // SB LCL is m AGL (contract C1); -9999 means the LCL lies above the data.
    if (Info.Parcels.SB.LCL == -9999) return "--";
    let LCL = GetLayerByHght(Info.Sounding.Sounding, Info.Parcels.SB.LCL);
    if (LCL.OutOfRange) return "--";

    return Math.round(mean_rh_in_layer(Info.Sounding.Sounding, sfc.P, LCL.P));
  } else if (Type == "RFTI") {
    let sfc = GetLayerByHght(Info.Sounding.Sounding, "SFC");
    // No surface wind or dewpoint report (left at -9999 under contract C3): missing.
    if (!qc(sfc.WS) || !qc(sfc.T) || !qc(sfc.D)) return "--";

    // Surface wind is in kt; convert to mph.
    return Math.round(100 * KTStoMPH(sfc.WS) / RelHum(sfc.T, sfc.D)) / 100;
  } else if (Type == "Fosberg") {
    let sfc = GetLayerByHght(Info.Sounding.Sounding, "SFC");
    // SHARPpy fire.fosberg is masked without a surface wind (or T/Td).
    if (!qc(sfc.WS) || !qc(sfc.T) || !qc(sfc.D)) return "--";
    let temp = CToF(sfc.T);
    let rh = RelHum(sfc.T, sfc.D);
    // SHARPpy fire.fosberg: surface wind (kt) converted to mph.
    let windSpeed = KTStoMPH(sfc.WS);
    let m = 0;

    if (rh <= 10) {
      m = 0.03229 + (0.281073 * rh) - (0.000578 * rh * temp);
    } else if (rh <= 50) {
      m = 2.22749 + (0.160107 * rh) - (0.014784 * temp);
    } else {
      m = 21.0606 + (0.005565 * Math.pow(rh, 2)) - (0.00035 * rh * temp) - (0.483199 * rh);
    }

    const m30 = m / 30;
    const eta = 1 - (2 * m30) + (1.5 * Math.pow(m30, 2)) - (0.5 * Math.pow(m30, 3));
    const result = (eta * Math.sqrt(1 + Math.pow(windSpeed, 2))) / 0.3002;

    return Math.round(result);
  } else if (Type == "MaxT") {
    // SHARPpy params.max_temp: environmental temperature 100 hPa above the
    // surface, plus 2 K, brought dry-adiabatically down to the surface.
    let SfcL = GetLayerByPres(Info.Sounding.Sounding, "SFC");
    let Upr = GetLayerByPres(Info.Sounding.Sounding, SfcL.P - 100);

    if (!Upr || Upr.OutOfRange || !qc(Upr.T)) {
      return "--";
    }
    return Math.round(CToF(theta(SfcL.P - 100, Upr.T + 2, SfcL.P)));
  } else if (Type == "TEHI") {
    let cape = Info.Parcels.ML.Cape;
    let cape3 = Info.Parcels.ML.Cape3;
    let mlcin = Info.Parcels.ML.CINH;
    let sbcin = Info.Parcels.SB.CINH;
    let srh = (Info.Wnd.SRH01.SRHP + Info.Wnd.SRH01.SRHM);

    if (mlcin < -100 || sbcin < -200 || Info.Parcels.ML.LCL > 1700) {
      return 0;
    }

    let ebwd = KTSTOM2(Mag(Info.Wnd.BWD06));

    if (ebwd < 12.5) {
      ebwd = 0;
    } else if (ebwd > 30) {
      ebwd = 1.5;
    } else {
      ebwd = ebwd / 20;
    }

    if (cape > 1500) {
      cape3 = Math.min(200, cape3);
    } else {
      cape3 = Math.min(300, cape3);
    }

    return clamp(((srh * cape) / 160000) * (cape3 / 200) * ebwd, 0, 1000);
  } else if (Type == "TTS") {
    let cape = Info.Parcels.ML.Cape;
    let cape3 = clamp(Info.Parcels.ML.Cape3, 0, 150);
    let mlcin = Info.Parcels.ML.CINH;
    let sbcin = Info.Parcels.SB.CINH;
    let srh = (Info.Wnd.SRH01.SRHP + Info.Wnd.SRH01.SRHM);

    if (mlcin < -100 || sbcin < -200 || Info.Parcels.ML.LCL > 1700) {
      return 0;
    }

    let ebwd = KTSTOM2(Mag(Info.Wnd.BWD06));

    if (ebwd < 12.5) {
      ebwd = 0;
    } else if (ebwd > 30) {
      ebwd = 1.5;
    } else {
      ebwd = ebwd / 20;
    }

    if (cape < 2000) {
      cape = 1
    } else {
      cape = clamp(cape / 2000, 1, 1.5);
    }

    return clamp(((srh * cape3) / 6500) * cape * ebwd, 0, 1000);
  } else if (Type == "MaxWB") {
    let Max = -999;
    let ST = GetLayerByPres(Info.Sounding.Sounding, "SFC");

    for (let i = ST.P; i > ST.P - 400; i -= 2) {
      const WB = GetLayerByPres(Info.Sounding.Sounding, i).WB;
      if (Number.isFinite(WB) && qc(WB)) Max = Math.max(Max, WB);
    }
    // No wet-bulb temperature anywhere in the layer (no dew points): missing.
    return Max === -999 ? NaN : Math.round(Max);
  } else if (Type == "SnowSquall") {
    // SPC Snow Squall Parameter (Banacos et al. 2014):
    // ((0-2 km mean RH - 60) / 15) * ((4 - 0-2 km theta-w change) / 4) * (0-2 km mean wind / 9 m/s),
    // where the theta-w change is 2 km minus surface (positive = stable). The RH and
    // stability terms are floored at 0, and the parameter is 0 when the surface
    // wet-bulb temperature is above 1 C.
    let SL = GetLayerByPres(Info.Sounding.Sounding, "SFC");
    let TL = GetLayerByHght(Info.Sounding.Sounding, 2000);
    if (TL.OutOfRange) return "--";
    const thetaw = (L) => { const lcl = drylift(L.P, L.T, L.D); return wetlift(lcl[0], lcl[1], 1000); };

    if (wetbulb(SL.P, SL.T, SL.D) > 1) {
      return 0;
    }

    let RH = mean_relh(Info.Sounding.Sounding, SL.P, TL.P);
    let Delta_T = thetaw(TL) - thetaw(SL);
    let MWV = MeanWind(Info.Sounding.Sounding, SL.P, TL.P, 1);
    if (missingKinematic(MWV)) return NaN;
    let MW = KTSTOM2(Mag(MWV));

    RH = Math.max(0, (RH - 60) / 15);
    Delta_T = Math.max(0, (4 - Delta_T) / 4);
    MW = MW / 9;
    return Math.round(10 * RH * Delta_T * MW) / 10;
  } else if (Type == "ConvT") {
    // SHARPpy params.convective_temp: warm the surface parcel (dewpoint from
    // the lowest-100 hPa mean mixing ratio) until its CIN reaches 0.
    let Snd = Info.Sounding.Sounding;
    let ST = GetLayerByPres(Snd, "SFC");
    let pres = ST.P;
    let tmpc = ST.T;
    let dwpc = temp_at_mixrat(sharppy_mean_mixratio(Snd, ST.P, ST.P - 100), pres);

    if (!qc(tmpc) || !qc(dwpc)) {
      return "--";
    }

    // Quick check: if the parcel would need more than 25 C of heating, stop.
    let pcl = convt_cape(Snd, pres, tmpc + 25, dwpc);
    if (pcl.bplus === 0 || pcl.bminus === null || pcl.bminus < 0) {
      return "--";
    }

    let excess = dwpc - tmpc;
    if (excess > 0) tmpc = tmpc + excess + 4;

    let maxTmpc = ST.T + 30;
    pcl = convt_cape(Snd, pres, tmpc, dwpc);
    if (pcl.bplus === 0) pcl.bminus = null;

    while ((pcl.bminus === null || pcl.bminus < 0) && tmpc < maxTmpc) {
      if (pcl.bminus !== null && pcl.bminus < -100) {
        tmpc += 2;
      } else {
        tmpc += 0.5;
      }
      pcl = convt_cape(Snd, pres, tmpc, dwpc);
      if (pcl.bplus === 0) pcl.bminus = null;
    }

    if (pcl.bminus === null || pcl.bminus < 0) {
      return "--";
    }

    return Math.round(CToF(tmpc));
  } else if (Type == "LHP") {
    if (Info.Parcels.MU.Cape < 400 || KTSTOM2(Mag(Info.Wnd.BWD06)) < 14){
      return 0;
    }
    // SHARPpy lhp: with the gate passed but no MU EL (still buoyant at the data top) the EL
    // shear and wind are masked, and so is LHP.
    if (Info.Parcels.MU.EL == -9999) {
      return "--";
    }

    // SHARPpy params.lhp (Johnson and Sugden 2014).
    let Snd = Info.Sounding.Sounding;
    let Sfc = GetLayerByPres(Snd, "SFC");
    let SfcWind = ConvertPolartoCart(Sfc);
    // Meteorological direction of a hodograph-convention vector, unrounded.
    const dir = (v) => (RadToDeg(Math.atan2(v.y, v.x)) + 270) % 360;
    const lvlH = (L) => (L.OutOfRange ? Sfc.H : L.H);

    let T10 = GetLayerByTemp(Snd, -10);
    let T30 = GetLayerByTemp(Snd, -30);
    let HGZDepth = lvlH(T30) - lvlH(T10);

    let HGZTerm = (3200 - HGZDepth)/500;
    let LRTerm = (LapseRatePres(Snd, 700, 500, undefined, 100) - 6.5)/2;
    let mucapeTerm = (Info.Parcels.MU.Cape-2000)/1000;
    let TermA = Math.max(0, HGZTerm + LRTerm + mucapeTerm);

    let P1 = GetLayerByHght(Snd, 1000).P;
    let P3 = GetLayerByHght(Snd, 3000).P;
    let P6 = GetLayerByHght(Snd, 6000).P;

    // Wind at the MU EL (EL is m AGL, contract C1): sfc-to-EL shear and its direction.
    let ElVal = GetLayerByHght(Snd, Info.Parcels.MU.EL + Sfc.H, false);
    if (!ElVal || ElVal.OutOfRange || !qc(ElVal.WS) || !qc(ElVal.WD) || !qc(Sfc.WS) || !qc(Sfc.WD)) {
      return "--"; // SHARPpy: masked when the EL wind is unavailable (contract C3)
    }
    let ElWind = ConvertPolartoCart(ElVal);
    let ShearEL = KTSTOM2(Mag({
      x: ElWind.x - SfcWind.x,
      y: ElWind.y - SfcWind.y,
    }));
    let Shear_EL = (ShearEL - 25)/5;

    let GRW_dirEL = ElVal.WD - dir(MeanWind(Snd, P3, P6, 1));
    if (GRW_dirEL > 180) {
      GRW_dirEL = -10;
    }
    let GRW_EL = (GRW_dirEL + 5)/20;

    // Storm-relative pressure-weighted mean winds (storm motion vectors have y flipped).
    const srMean = (pb, pt) => {
      const M = MeanWind(Snd, pb, pt, 1);
      return { x: M.x - Info.Wnd.BRM.x, y: M.y + Info.Wnd.BRM.y };
    };
    let SRW_dirmid = (dir(srMean(P3, P6)) - dir(srMean(Sfc.P, P1)) - 80)/10;

    let TermB = Math.max(0, Shear_EL + GRW_EL + SRW_dirmid);

    return Math.round(((TermA * TermB) + 5));
  } else if (Type == "RFP"){
    // SB LCL is m AGL (contract C1); missing above the data.
    if (Info.Parcels.SB.LCL == -9999) return "--";
    let LCLP = GetLayerByHght(Info.Sounding.Sounding, Info.Parcels.SB.LCL);
    // The dew point can be missing at the LCL (dew points ending low) while T continues.
    if (LCLP.OutOfRange || !qc(LCLP.D)) return "--";
    return LCLP.D + 2 * (Info.Parcels.SB.LCL/1000);
  } else if (Type == "FSI"){
    let SFC = GetLayerByPres(Info.Sounding.Sounding, "SFC");
    let mb850 = presLevel(Info.Sounding.Sounding, 850, true);
    if (!mb850) return "--";
    return 4 * SFC.T - 2 * (mb850.T + SFC.D) + mb850.WS;
  } else if (Type == "FTV"){
    let SFC = GetLayerByPres(Info.Sounding.Sounding, "SFC");
    let mb850 = presLevel(Info.Sounding.Sounding, 850, true);
    if (!mb850) return "--";

    // 850 hPa wet-bulb potential temperature (C), as SHARPpy thermo.thetaw:
    // lift to the LCL, then follow the moist adiabat down to 1000 hPa.
    let lcl850 = drylift(850, mb850.T, mb850.D);
    let true850WGBPT = wetlift(lcl850[0], lcl850[1], 1000);

    if (Info.Parcels.SB.LCL == -9999) return "--";
    let LCLP = GetLayerByHght(Info.Sounding.Sounding, Info.Parcels.SB.LCL);
    if (LCLP.OutOfRange) return "--";
    return true850WGBPT - (LCLP.D + 2 * (Info.Parcels.SB.LCL/1000));
  } else if (Type == "FeelsLike"){
    let SFC = GetLayerByPres(Info.Sounding.Sounding, "SFC");
    let SfcT_F = CToF(SFC.T);
    if (SfcT_F <= 50 && KTStoMPH(SFC.WS) > 3){
      const wc =
        35.74 +
        0.6215 * SfcT_F -
        35.75 * Math.pow(KTStoMPH(SFC.WS), 0.16) +
        0.4275 * SfcT_F * Math.pow(KTStoMPH(SFC.WS), 0.16);

      return Math.round(wc);
    } else if (SfcT_F >= 80){
      if (!qc(SFC.D)) return NaN; // the heat index needs a surface dew point
      // NWS heat index (as MetPy heat_index / SHARPpy watch_type.heat_index): the simple
      // Steadman form, replaced by the Rothfusz regression when their average is >= 80 F.
      let Sfc_RH = RelHum(SFC.T, SFC.D);
      let hi = 0.5 * (SfcT_F + 61.0 + (SfcT_F - 68.0) * 1.2 + Sfc_RH * 0.094);

      if ((hi + SfcT_F) / 2 >= 80) {
        // Full Rothfusz regression equation
        hi =
          -42.379 +
          2.04901523  * SfcT_F +
          10.14333127  * Sfc_RH -
          0.22475541  * SfcT_F * Sfc_RH -
          0.00683783  * SfcT_F * SfcT_F -
          0.05481717  * Sfc_RH * Sfc_RH +
          0.00122874  * SfcT_F * SfcT_F * Sfc_RH +
          0.00085282  * SfcT_F * Sfc_RH * Sfc_RH -
          0.00000199  * SfcT_F * SfcT_F * Sfc_RH * Sfc_RH;

        // Rothfusz adjustment 1: low RH at high temp
        if (Sfc_RH < 13 && SfcT_F >= 80 && SfcT_F <= 112) {
          const adj = ((13 - Sfc_RH) / 4) * Math.sqrt((17 - Math.abs(SfcT_F - 95)) / 17);
          hi -= adj;
        }

        // Rothfusz adjustment 2: high RH at lower temps
        if (Sfc_RH > 85 && SfcT_F >= 80 && SfcT_F <= 87) {
          const adj = ((Sfc_RH - 85) / 10) * ((87 - SfcT_F) / 5);
          hi += adj;
        }
      }

      return Math.round(hi);
    } else {
      return Math.round(CToF(SFC.T));
    }
  } else if (Type == "WBGT"){
    let SFC = GetLayerByPres(Info.Sounding.Sounding, "SFC");
    // ISO 7243 WBGT = 0.7 Tnwb + 0.2 Tg + 0.1 Ta. A sounding has no radiation data, so this
    // is the shade (no solar load) form: globe temperature = air temperature and natural
    // wet-bulb = psychrometric wet-bulb, i.e. WBGT = 0.7 Tw + 0.3 Ta (never above Ta).
    if (!qc(SFC.D)) return NaN; // the wet-bulb term needs a surface dew point
    const wbgt_C = 0.7 * wetbulb(SFC.P, SFC.T, SFC.D) + 0.3 * SFC.T;
    const wbgt_F = CToF(wbgt_C);
    return wbgt_F;
  }
}

/**
 * Whether a kinematic input (wind vector, shear, SRH pair or scalar) is missing:
 * undefined, non-finite or the -9999 marker (contract C3). The string "--" used for
 * "no effective inflow layer" is not treated as missing; callers handle it.
 * @param {*} v Wind vector {x, y} (in kt), SRH {SRHP, SRHM} (in m2/s2) or number.
 * @returns {boolean} True when the value cannot be used (in 1).
 */
function missingKinematic(v) {
  const bad = (n) => !Number.isFinite(n) || n === -9999;
  if (v === "--") return false;
  if (v === null || v === undefined) return true;
  if (typeof v === "number") return bad(v);
  if ("SRHP" in v || "SRHM" in v) return bad(v.SRHP) || bad(v.SRHM);
  return bad(v.x) || bad(v.y);
}

/**
 * Returns the layer at a pressure, or null when that pressure is below the surface,
 * above the thermodynamic top of the data (the last row with a temperature, not a
 * trailing wind-only row), flagged OutOfRange (contract C2), or without a temperature
 * (or a dew point when needDewpoint, or a height when needHeight), mirroring SHARPpy's
 * masked interpolation. The top is not GetLayerByPres("Last"), which also needs a height,
 * so temperature-only indices (K Index, TT) survive heights that end below the level.
 * @param {object} Sounding Sounding profile (pressure in hPa).
 * @param {number} pressure Pressure (in hPa).
 * @param {boolean} needDewpoint Also require a dew point (in 1).
 * @param {boolean} needHeight Also require a height (in 1).
 * @returns {object|null} Layer object, or null when unavailable.
 */
function presLevel(Sounding, pressure, needDewpoint = false, needHeight = false) {
  const Sfc = GetLayerByPres(Sounding, "SFC");
  let TopP = Infinity;
  for (let i = Sounding.Slice.length - 1; i >= 0; i--) {
    const R = Sounding.Slice[i];
    if (qc(R[0]) && qc(R[2])) { TopP = R[0]; break; }
  }
  if (pressure > Sfc.P || pressure < TopP) return null;
  const layer = GetLayerByPres(Sounding, pressure);
  if (!layer || layer.OutOfRange || !qc(layer.T)) return null;
  if (needDewpoint && !qc(layer.D)) return null;
  if (needHeight && !qc(layer.H)) return null;
  return layer;
}

function foundTempLevel(layer, temperature) {
  return !!layer && !layer.OutOfRange && qc(layer.T) &&
    Math.abs(layer.T - temperature) < 0.01;
}

function foundTempHeight(layer, temperature) {
  return foundTempLevel(layer, temperature) && qc(layer.H);
}

/**
 * Arithmetic (unweighted) mean mixing ratio over 1 hPa steps, as in SHARPpy
 * params.mean_mixratio (default layer: surface to surface - 100 hPa).
 * @param {object} Sounding Sounding profile (pressure in hPa; dew point in C).
 * @param {number} pbot Bottom pressure (in hPa).
 * @param {number} ptop Top pressure (in hPa).
 * @returns {number} Mean mixing ratio (in g/kg), or NaN when no valid samples exist.
 */
function sharppy_mean_mixratio(Sounding, pbot, ptop) {
  let MMR = 0;
  let Cout = 0;

  for (let p = pbot; p >= ptop; p -= 1) {
    let Slice = GetLayerByPres(Sounding, p, "Thermo");
    if (!qc(Slice.D)) continue;
    MMR += mixratio(p, Slice.D);
    Cout += 1;
  }

  return Cout > 0 ? MMR / Cout : NaN;
}

/**
 * Port of SHARPpy params.cape(..., flag=5, trunc=True), the truncated parcel
 * lift used by convective_temp: CIN is accumulated below 500 hPa only and the
 * moist ascent stops at the first raw level at or above 500 hPa.
 * @param {object} Snd Sounding profile (pressure in hPa, height in m, temperatures in C).
 * @param {number} pres Parcel pressure (in hPa).
 * @param {number} tmpc Parcel temperature (in C).
 * @param {number} dwpc Parcel dew point (in C).
 * @returns {{bplus: number|null, bminus: number|null}} Positive and negative buoyant
 * energy (in J/kg); null marks SHARPpy's masked values.
 */
function convt_cape(Snd, pres, tmpc, dwpc) {
  const missing = { bplus: null, bminus: null };
  const rows = Snd.Slice;
  const n = rows.length;
  const vtmp = (row) => virtemp(row[0], row[2], row[3]);
  const lyrAt = (p) => GetLayerByPres(Snd, p, "Thermo");
  const vtAt = (p) => { const L = lyrAt(p); return virtemp(p, L.T, L.D); };

  let pbot = GetLayerByPres(Snd, "SFC").P;
  let ptop = rows[n - 1][0];
  let totp = 0;
  let totn = 0;

  if (pbot > pres) pbot = pres;

  let [pe2, tp2] = drylift(pres, tmpc, dwpc);
  if (!qc(pe2) || !Number.isFinite(pe2)) return missing;

  // CIN in the dry-adiabatic layer below the LCL (SHARPpy works in theta space here).
  const thetaParcel = theta(pe2, tp2, 1000);
  const blmr = mixratio(pres, dwpc);
  let prevTdef = null;
  let prevH = null;
  for (let pp = pbot; pp > pe2 - 1; pp -= 1) {
    const L = lyrAt(pp);
    const tvEnv = virtemp(pp, theta(pp, L.T, 1000), L.D);
    const tPcl = virtemp(pp, thetaParcel, temp_at_mixrat(blmr, pp));
    const tdef = (tPcl - tvEnv) / CtoK(tvEnv);
    if (prevTdef !== null) {
      const lyre = GRAVITY * (prevTdef + tdef) / 2 * (L.H - prevH);
      if (lyre < 0) totn += lyre;
    }
    prevTdef = tdef;
    prevH = L.H;
  }

  if (pbot > pe2) pbot = pe2;
  if (pbot < ptop) return missing; // LCL above the top of the data

  let lptr = rows.findIndex((r) => r[0] < pbot);
  if (lptr < 0) return missing;

  let pe1 = pbot;
  let h1 = lyrAt(pe1).H;
  let te1 = vtAt(pe1);
  let tp1 = tp2;
  let bplus = null;
  let bminus = null;

  for (let i = lptr; i < n; i++) {
    if (!qc(rows[i][2])) continue;
    pe2 = rows[i][0];
    const h2 = rows[i][1];
    const te2 = vtmp(rows[i]);
    tp2 = wetlift(pe1, tp1, pe2);
    const tdef1 = (virtemp(pe1, tp1, tp1) - te1) / CtoK(te1);
    const tdef2 = (virtemp(pe2, tp2, tp2) - te2) / CtoK(te2);
    const lyre = GRAVITY * (tdef1 + tdef2) / 2 * (h2 - h1);

    if (lyre > 0) {
      totp += lyre;
    } else if (pe2 > 500) {
      totn += lyre;
    }

    pe1 = pe2;
    h1 = h2;
    te1 = te2;
    tp1 = tp2;

    if (pe2 <= 500 || i === n - 1) {
      if (lyre > 0) {
        bplus = totp - lyre;
        bminus = totn;
      } else {
        bplus = totp;
        bminus = pe2 > 500 ? totn + lyre : totn;
      }
      // Remaining partial layer up to the top of the data.
      const tpTop = wetlift(pe1, tp1, ptop);
      const teTop = vtAt(ptop);
      const tdef3 = (virtemp(pe1, tp1, tp1) - te1) / CtoK(te1);
      const tdefTop = (virtemp(ptop, tpTop, tpTop) - teTop) / CtoK(teTop);
      const lyrf = GRAVITY * (tdef3 + tdefTop) / 2 * (lyrAt(ptop).H - h1);
      if (lyrf > 0) {
        bplus += lyrf;
      } else if (ptop > 500) {
        bminus += lyrf;
      }
      if (bplus === 0) bminus = 0;
      break;
    }
  }

  return { bplus, bminus };
}

/**
 * Draws a label and its value in a column of the sounding-parameter canvas.
 * @param {string} TitleText Label text (in 1).
 * @param {string} otherText Value text (in 1).
 * @param {string} fillStyle CSS canvas fill style (in 1).
 * @param {number} coloumn One-based display column (in 1).
 * @param {number} mColoumn Total number of display columns (in 1).
 * @param {number} Scaley Vertical position multiplier (in 1).
 * @param {number} MScaleY Vertical layout scale (in 1).
 * @param {HTMLCanvasElement} Canv Canvas used to determine drawing dimensions (in px).
 * @param {CanvasRenderingContext2D} ctx Canvas 2D drawing context (in 1).
 * @returns {number} Next vertical position multiplier (in 1).
 */
function CreateInsetParams(TitleText, otherText, fillStyle, coloumn, mColoumn, Scaley, MScaleY, Canv, ctx) {
  ctx.font = `normal 600 ${Canv.width / 55}px ${globalFont}`;
  ctx.fillStyle = cff("rgba(255,255,255,1)", "rgba(0,0,0,1)");

  ctx.textAlign = "left";
  ctx.fillText(TitleText, (0.01 + (coloumn - 1) / mColoumn) * Canv.width, Canv.height * Scaley / MScaleY);

  ctx.font = `${Canv.width / 55}px ${globalFont}`;
  ctx.fillStyle = fillStyle;
  ctx.textAlign = "right";
  ctx.fillText(otherText, (coloumn / mColoumn - 0.01) * Canv.width, Canv.height * Scaley / MScaleY);

  return Scaley + 1;
}

/**
 * Estimates relative humidity as the ratio of actual to saturation vapour pressure.
 * @param {number} tmp Air temperature (in C).
 * @param {number} dew Dew-point temperature (in C).
 * @returns {number} Relative humidity (in %).
 * @see American Meteorological Society, Glossary of Meteorology, "relative humidity",
 * https://glossary.ametsoc.org/wiki/relative_humidity/
 */
export function RelHum(tmp, dew) {
  return 100 * VaporPressure(dew) / VaporPressure(tmp);//(E/ES)*100;
}

/**
 * Calculates the arithmetic mean relative humidity over pressure-interpolated
 * sounding samples in a layer.
 * @param {object} Sounding Sounding profile (pressure in hPa; temperatures in C).
 * @param {number} pbot Bottom-layer pressure (in hPa).
 * @param {number} ptop Top-layer pressure (in hPa).
 * @returns {number} Mean relative humidity (in %), or NaN when the layer has no valid samples.
 */
export function mean_rh_in_layer(Sounding, pbot, ptop) {
  let totalRH = 0;
  let count = 0;

  // Ensure pbot is the higher pressure (lower altitude)
  if (pbot < ptop) {
    [pbot, ptop] = [ptop, pbot]; // Swap them
  }

  // Iterate by small pressure steps (e.g., 1mb) for accuracy using interpolation
  for (let p = pbot; p >= ptop; p--) {
    let layer = GetLayerByPres(Sounding, p);

    if (layer && !layer.OutOfRange && layer.T !== -9999 && layer.D !== -9999) {
      let rh = RelHum(layer.T, layer.D);
      if (!isNaN(rh)) {
        totalRH += rh;
        count++;
      }
    }
  }

  // Return the average, or NaN if the layer was empty/invalid
  return count > 0 ? totalRH / count : NaN;
}

/**
 * Converts a Celsius temperature to Fahrenheit.
 * @param {number} N Temperature (in C).
 * @returns {number} Temperature (in F).
 */
export function CToF(N) {
  return (N * (9 / 5)) + 32;
}

/**
 * Selects a display color from the mixing-ratio value bands.
 * @param {number|string} N Mixing ratio (in g/kg), or "--" for unavailable data.
 * @returns {string} CSS RGBA/RGB color string (in 1).
 */
function MixRatioColor(N) {
  if (N == "--") {
    return "rgba(125,125,125,1)";
  }

  if (N < 6) {
    return "rgba(125,125,125,1)";
  } else if (N >= 6 && N < 8) {
    return "rgba(125,125,0,1)";
  } else if (N >= 8 && N < 10) {
    return cff("rgba(100, 175, 0, 1)", "rgb(78, 90, 63)");
  } else if (N >= 10 && N < 12) {
    return cff("rgba(50, 200, 50, 1)", "rgb(53, 138, 53)");
  } else if (N >= 12 && N < 14) {
    return cff("rgba(75,255,75,1)" ,"rgb(24, 83, 24)");
  } else if (N >= 14 && N < 17) {
    return cff("rgba(255,255,55,1)", "rgb(122, 122, 28)");
  } else if (N >= 17 && N < 20) {
    return cff("rgba(255,125,0,1)", "rgba(125,65,0,1)");
  } else {
    return cff("rgba(255,255,255,1)", "rgba(0,0,0,1)");
  }
}

/**
 * Selects a display color from the significant-tornado-parameter value bands.
 * @param {number} N Significant tornado parameter (in 1).
 * @returns {string} CSS RGBA/RGB color string (in 1).
 */
function GetSTPColor(N) {
  if (!Number.isFinite(N) || N <= 1) {
    return "rgba(125,125,125,1)";
  } else if (N <= 2 && N > 1) {
    return cff("rgba(255,255,255,1)", "rgba(0,0,0,1)");
  } else if (N <= 3 && N > 2) {
    return cff("rgba(255,255,0,1)", "rgba(125,125,0,1)");
   } else if (N <= 5 && N > 3) {
    return cff("rgb(255, 149, 0)", "rgb(125, 65, 0)");
  } else if (N <= 8 && N > 5) {
    return cff("rgba(255,0,0,1)", "rgba(125,0,0,1)");
  } else {
    return cff("rgba(255,0,255,1)", "rgba(125,0,125,1)");
  }
}

/**
 * Selects a display color from the supercell-composite-parameter value bands.
 * @param {number} N Supercell composite parameter (in 1).
 * @returns {string} CSS RGBA color string (in 1).
 */
function GetSCPColor(N) {
  if (N <= 5) {
    return "rgba(125,125,125,1)";
  } else if (N <= 8 && N > 5) {
    return cff("rgba(255,255,255,1)", "rgba(0,0,0,1)");
  } else if (N <= 15 && N > 8) {
    return cff("rgba(255,255,0,1)", "rgba(125,125,0,1)");
  } else if (N <= 25 && N > 15) {
    return cff("rgba(255,0,0,1)", "rgba(125,0,0,1)");
  } else {
    return cff("rgba(255,0,255,1)", "rgba(125,0,125,1)");
  }
}


/**
 * Selects a display color from CAPE value bands, using white for missing values.
 * @param {number|string|null|undefined} N Convective available potential energy (in J/kg).
 * @returns {string} CSS RGBA/RGB color string (in 1).
 */
export function GetCapeColor(N) {
  DarkMode = getColorMode();
  // Add check for non-numeric values
  if (N === "--" || N === undefined || N === null || isNaN(N)) {
    return cff("rgba(255,255,255,1)", "rgba(0,0,0,1)");
  }

  if (N <= 2000) {
    return cff("rgba(255,255,255,1)", "rgba(0,0,0,1)");
  } else if (N <= 3000 && N > 2000) {
    return cff("rgba(255,255,0,1)", "rgb(63, 63, 0)");
  } else if (N <= 4000 && N > 3000) {
    return cff("rgb(255, 123, 0)", "rgb(125, 65, 0)");
  } else if (N <= 5000 && N > 4000) {
    return cff("rgba(255,0,0,1)", "rgba(125,0,0,1)");
  } else {
    return cff("rgba(255,0,255,1)", "rgba(125,0,125,1)");
  }
}

/**
 * Computes sounding indices and either returns a parameter summary or draws the
 * selected preset's parameter labels and values into a canvas.
 * @param {object} Sounding Sounding analysis object containing the profile (pressure in hPa,
 * height in m, temperatures in C).
 * @param {object} Wnd Wind analysis and storm-relative parameters (wind in kt, direction in deg).
 * @param {object} TProf Thermodynamic profile and downdraft analysis (field-specific units).
 * @param {object} SB Surface-based parcel analysis (CAPE/CIN in J/kg, levels in m).
 * @param {object} ML Mixed-layer parcel analysis (CAPE/CIN in J/kg, levels in m).
 * @param {object} MU Most-unstable parcel analysis (CAPE/CIN in J/kg, levels in m).
 * @param {boolean} retrn Return the computed subset as an object instead of drawing (in 1).
 * @param {object|false} f Optional preset configuration to activate before rendering (in 1).
 * @param {HTMLCanvasElement|null} canvas Destination canvas; uses the default values canvas when null (in px).
 * @param {'default'|'metric'} units Display units for drawn parameter values (in 1).
 * @returns {object|void} When retrn is true, an object of named analysis values with their
 * field-specific units (including CAPE/DCAPE in J/kg, heights in m, temperatures in F or C,
 * PWAT in in, mixing ratio in g/kg, and relative humidity in %); otherwise draws to the canvas
 * and returns no value (in 1).
 */
export function DrawInsetParams(Sounding, Wnd, TProf, SB, ML, MU, retrn = false, f = false, canvas = null, units = 'default') {
  let Parcels = { SB, ML, MU };
  const metric = units === 'metric';
  let Scalex = 0;
  let Scaley = 0.8;
  let MScaleY = 6;

  DarkMode = getColorMode();

  if (f) {
    Presets = f;
  }

  let Coloumns = 4;

  let Sfc = GetLayerByPres(Sounding.Sounding, "SFC");

  let D = drylift(Sfc.P, Sfc.T, Sfc.D);

  const dgzTop = GetLayerByTemp(Sounding.Sounding, -17);
  const dgzBottom = GetLayerByTemp(Sounding.Sounding, -12);
  let avgDGZ_RH = "--";

  // Missing when -12 or -17 C is not really in the data (not the top-of-data fallback, C2).
  if (foundTempLevel(dgzTop, -17) && foundTempLevel(dgzBottom, -12)) {
    const avgRH = mean_rh_in_layer(Sounding.Sounding, dgzTop.P, dgzBottom.P);
    if (!isNaN(avgRH)) {
      avgDGZ_RH = `${Math.round(avgRH)}%`;
    }
  }

  let DCape = TProf.DCapeProf.DCape;

  let SCP = GetParams({ Wnd, Parcels }, "SCP");
  SCP = isNaN(SCP) ? "--" : SCP;
  let STPF = GetParams({ Wnd, Parcels }, "STPF");
  STPF = isNaN(STPF) ? "--" : STPF;
  let STPC = GetParams({ Wnd, Parcels, Sounding }, "STPC");
  STPC = isNaN(STPC) ? "--" : STPC;
  let VTPC = GetParams({ Wnd, Parcels, Sounding }, "VTPC");
  VTPC = isNaN(VTPC) ? "--" : VTPC;

  const orMissing = (v) => (Number.isFinite(v) ? v : "--");
  let SHIP = orMissing(GetParams({ Wnd, Sounding, Parcels }, "SHIP"));
  let WNDG = orMissing(GetParams({ Wnd, Sounding, Parcels }, "WNDG"));
  let PWAT = GetParams({ Sounding }, "PWAT");
  let ttadiff = GetParams({ Sounding, Wnd, Parcels }, "ttadiff");
  // SHARPpy profile.low_rh / mid_rh: pressure-weighted layer means over
  // sfc to sfc-100 hPa and sfc-150 to sfc-350 hPa.
  // Missing ("--") when the layer top is above the data, as SHARPpy masks mean_relh.
  const roundRH = (v) => (Number.isFinite(v) ? Math.round(v) : "--");
  let MidRH = roundRH(mean_relh(Sounding.Sounding, Sfc.P - 150, Sfc.P - 350));
  const fzlLyr = GetLayerByTemp(Sounding.Sounding, 0);
  let FZL = foundTempHeight(fzlLyr, 0) ? Math.round(fzlLyr.H) : "--";
  let MUMPL = MU.MPL > 0 ? Math.round(MU.MPL) : "--";
  let SfcRH = qc(Sfc.D) ? Math.round(RelHum(Sfc.T, Sfc.D)) : "--";
  let LowRH = roundRH(mean_relh(Sounding.Sounding, Sfc.P, Sfc.P - 100));
  let DerechoComp = orMissing(GetParams({ Wnd, Sounding, Parcels, TProf }, "DerechoComp"));
  // Without a surface dew point (no dew points at all) there is no LCL.
  let LCLTemp = qc(Sfc.D) ? Math.round(CToF(D[1])) : "--";
  const lclTempDisplay = !qc(Sfc.D) ? "--" : metric ? Math.round(D[1]) : LCLTemp;
  let ConvT = GetParams({ Sounding, Parcels }, "ConvT");
  let MaxT = GetParams({ Sounding, Parcels }, "MaxT");
  const displayTemp = (value) => value === "--" ? value : metric ? Math.round(FtoC(Number(value))) : value;
  const convTDisplay = displayTemp(ConvT === "--" ? ConvT : Math.round(ConvT));
  const maxTDisplay = displayTemp(MaxT);
  const displayPwat = (value) => value == null || !Number.isFinite(Number(value))
    ? '--'
    : metric ? `${(Number(value) * 25.4).toFixed(1)} mm` : `${value} in`;
  const round2 = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : "--");
  let TEHI = round2(GetParams({ Sounding, Parcels, Wnd }, "TEHI"));
  let TTS = round2(GetParams({ Sounding, Parcels, Wnd }, "TTS"));
  // SHARPpy profile.mean_mixr: unweighted mean over sfc to sfc-100 hPa.
  let MMR = Math.round(100 * sharppy_mean_mixratio(Sounding.Sounding, Sfc.P, Sfc.P - 100)) / 100;
  MMR = Number.isFinite(MMR) ? MMR : "--";
  let SigSvr = orMissing(GetParams({ Parcels, Wnd }, "SigSvr"));
  let DownT = TProf.DCapeProf.DownT;
  //Severe
  let BRN = GetParams({ Sounding, Parcels }, "BRN");
  BRN = Number.isFinite(BRN) ? Math.round(BRN) : "--";
  let TTIndex = GetParams({ Sounding }, "TT");
  TTIndex = Number.isFinite(TTIndex) ? Math.round(TTIndex) : "--";
  let KIndex = GetParams({ Sounding }, "KI");
  KIndex = Number.isFinite(KIndex) ? Math.round(KIndex) : "--";
  let LHP = GetParams({Sounding, Parcels, Wnd}, "LHP");
  LHP = Number.isFinite(LHP) ? Math.round(LHP) : "--";
  //Fire
  let HDWI = GetParams({ Sounding }, "HDWI");
  let RFTI = GetParams({ Sounding }, "RFTI");
  let Fosberg = GetParams({ Sounding }, "Fosberg");
  let RotP = GetParams({ Sounding }, "Rot");
  let DewDprs = GetParams({ Sounding }, "DewDP1km");
  let LCLRH = GetParams({ Sounding, Parcels }, "LCLRH");

  //Winter
  let MaxWB = GetParams({ Sounding }, "MaxWB");
  MaxWB = Number.isFinite(MaxWB) ? MaxWB : "--";
  let SQ = orMissing(GetParams({ Sounding }, "SnowSquall"));

  //Fog
  let RFP = GetParams({Sounding, Parcels}, "RFP");
  let FSI = GetParams({Sounding, Parcels}, "FSI");
  let FTV = GetParams({Sounding, Parcels}, "FTV");

  //Feels Like:
  // NaN without a surface dew point; shown as "--".
  let FeelsLike = GetParams({Sounding}, "FeelsLike");
  FeelsLike = Number.isFinite(FeelsLike) ? Math.round(FeelsLike) : "--";
  let WBGT = GetParams({Sounding}, "WBGT");
  WBGT = Number.isFinite(WBGT) ? Math.round(WBGT) : "--";
  // 1000-500 hPa thickness (Z500 - Z1000). When 1000 hPa is below ground, Z1000 is
  // extrapolated hypsometrically from the surface using the surface virtual temperature.
  let mb500 = GetLayerByPres(Sounding.Sounding, 500);
  let Z1000 = Sfc.P >= 1000
    ? GetLayerByPres(Sounding.Sounding, 1000).H
    : Sfc.H - (287.04 * CtoK(Sfc.VT) / GRAVITY) * Math.log(1000 / Sfc.P);
  let thick1000500 = mb500.OutOfRange || Sfc.P < 500 ? "--" : Math.round(mb500.H - Z1000);

  if (retrn) {
    return {
      "PWAT": PWAT,
      "Mean Mix Rat": MMR,
      "Sfc RelH": SfcRH,
      "Low RelH": LowRH,
      "Mid RelH": MidRH,
      "Avg DGZ RH": avgDGZ_RH,
      "Freezing Level": FZL,
      "MU MPL": MUMPL,
      "3km Theta Diff": ttadiff,
      "LCL Temp": LCLTemp,
      "ConvT": ConvT === "--" ? ConvT : Math.round(ConvT),
      "MaxT": MaxT,
      "K Index": KIndex,
      "TT Index": TTIndex,
      "Supercell Comp": SCP,
      "STP (cin)": STPC,
      "STP (fixed)": STPF,
      "SigSvr": SigSvr,
      "WNDG": WNDG,
      "SHIP": SHIP,
      "Derecho Comp": DerechoComp,
      "DCape": Math.round(DCape),
      "DParcel Pres": Math.round(TProf.DCapeProf.StartPres.P),
      "DownT": Math.round(DownT)
    }
  }

  FZL = isNaN(FZL) ? "--" : FZL;
  ConvT = isNaN(ConvT) ? "--" : Math.round(ConvT)
  MUMPL = MU.MPL === -9999 ? "--" : Math.round(MU.MPL);

  const Canv = canvas || document.getElementById("Values3");
  const ctx = Canv.getContext("2d");

  // Same shape as the panel's 1100 x 200 Screenshot() rectangle, so canvas pixels stay square.
  Canv.width = 1200;
  Canv.height = 1200 * 200 / 1100;

  ctx.fillStyle = cff("rgba(0,0,0,1)", "rgba(255,255,255,1)");
  ctx.fillRect(0,0,1200,1200);

  let WhiteColorBase = cff("rgba(255,255,255,1)", "rgba(0,0,0,1)");

  for (let i = 1; i < 4; i++) {
    ctx.fillStyle = cff("rgba(255,255,255,1)", "rgba(0,0,0,1)");
    ctx.fillRect((0.25 * i) * Canv.width, 0.05 * Canv.height, 1, 0.9 * Canv.height);
  }

  Scaley = CreateInsetParams(`PWAT: `, displayPwat(PWAT), MixRatioColor(PWAT * 7.5), 1, Coloumns, Scaley, MScaleY, Canv, ctx);
  Scaley = CreateInsetParams(`Mean Mix Rat:`, `${MMR} g/kg`, MixRatioColor(MMR), 1, Coloumns, Scaley, MScaleY, Canv, ctx);
  const pct = (v) => (v === "--" ? v : `${v}%`);
  Scaley = CreateInsetParams(`Sfc RelH:`, pct(SfcRH), WhiteColorBase, 1, Coloumns, Scaley, MScaleY, Canv, ctx);
  Scaley = CreateInsetParams(`Low RelH:`, pct(LowRH), WhiteColorBase, 1, Coloumns, Scaley, MScaleY, Canv, ctx);
  Scaley = CreateInsetParams(`Mid RelH:`, pct(MidRH), WhiteColorBase, 1, Coloumns, Scaley, MScaleY, Canv, ctx);

  if (Presets['Inset'] == "Default") {
    Scaley = CreateInsetParams(`Avg DGZ RH:`, `${avgDGZ_RH}`, WhiteColorBase, 1, Coloumns, Scaley, MScaleY, Canv, ctx);

    Scaley = 0.8;

    Scaley = CreateInsetParams(`Freezing Level:`, `${FZL}m`, WhiteColorBase, 2, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`MU MPL:`, `${MUMPL}m`, WhiteColorBase, 2, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`3km Theta Diff:`, `${ttadiff}K`, WhiteColorBase, 2, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`LCL Temp:`, `${lclTempDisplay}°${metric ? 'C' : 'F'}`, WhiteColorBase, 2, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`ConvT:`, `${convTDisplay} °${metric ? 'C' : 'F'}`, WhiteColorBase, 2, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`MaxT:`, `${maxTDisplay} °${metric ? 'C' : 'F'}`, WhiteColorBase, 2, Coloumns, Scaley, MScaleY, Canv, ctx);

    Scaley = 0.8;

    Scaley = CreateInsetParams(`TEHI:`, `${TEHI}`, GetSTPColor(TEHI * 1.5), 3, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`TTS:`, `${TTS}`, GetSTPColor(TTS * 1.5), 3, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`Supercell Comp:`, `${SCP}`, GetSCPColor(Math.abs(SCP)), 3, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`STP (cin):`, `${STPC}`, GetSTPColor(Math.abs(STPC)), 3, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`STP (fixed):`, `${STPF}`, GetSTPColor(Math.abs(STPF)), 3, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`VTP (mod):`, `${VTPC}`, GetSTPColor(Math.abs(VTPC)), 3, Coloumns, Scaley, MScaleY, Canv, ctx);

    Scaley = 0.8;

    //Scaley = CreateInsetParams(`DParcel Pres:`, `${Math.round(TProf.DCapeProf.StartPres.P)}mb`, WhiteColorBase, 4, Coloumns, Scaley, MScaleY, Canv, ctx);
  } else if (Presets['Inset'] == "Severe") {
    Scaley = CreateInsetParams(`Avg DGZ RH:`, `${avgDGZ_RH}`, WhiteColorBase, 1, Coloumns, Scaley, MScaleY, Canv, ctx);

    Scaley = 0.8;

    Scaley = CreateInsetParams(`Freezing Level:`, `${FZL}m`, WhiteColorBase, 2, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`MU MPL:`, `${MUMPL}m`, WhiteColorBase, 2, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`3km Theta Diff:`, `${ttadiff}K`, WhiteColorBase, 2, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`LCL Temp:`, `${lclTempDisplay}°${metric ? 'C' : 'F'}`, WhiteColorBase, 2, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`ConvT:`, `${convTDisplay} °${metric ? 'C' : 'F'}`, WhiteColorBase, 2, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`MaxT:`, `${maxTDisplay} °${metric ? 'C' : 'F'}`, WhiteColorBase, 2, Coloumns, Scaley, MScaleY, Canv, ctx);

    Scaley = 0.8;

    Scaley = CreateInsetParams(`K Index:`, `${KIndex}`, WhiteColorBase, 3, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`TT Index:`, `${TTIndex}`, WhiteColorBase, 3, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`Supercell Comp:`, `${SCP}`, GetSCPColor(Math.abs(SCP)), 3, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`Bulk Rich. Num.:`, `${BRN}`, GetSTPColor(BRN * 3), 3, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`STP (fixed):`, `${STPF}`, GetSTPColor(Math.abs(STPF)), 3, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`SigSvr:`, `${SigSvr} m³/s³`, WhiteColorBase, 3, Coloumns, Scaley, MScaleY, Canv, ctx);

    Scaley = 0.8;

  } else if (Presets['Inset'] == "Fire") {
    Scaley = CreateInsetParams(`Avg DGZ RH:`, `${avgDGZ_RH}`, WhiteColorBase, 1, Coloumns, Scaley, MScaleY, Canv, ctx);

    Scaley = 0.8;

    Scaley = CreateInsetParams(`Freezing Level:`, `${FZL}m`, WhiteColorBase, 2, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`MU MPL:`, `${MUMPL}m`, WhiteColorBase, 2, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`3km Theta Diff:`, `${ttadiff}K`, WhiteColorBase, 2, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`LCL Temp:`, `${lclTempDisplay}°${metric ? 'C' : 'F'}`, WhiteColorBase, 2, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`ConvT:`, `${convTDisplay} °${metric ? 'C' : 'F'}`, WhiteColorBase, 2, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`MaxT:`, `${maxTDisplay} °${metric ? 'C' : 'F'}`, WhiteColorBase, 2, Coloumns, Scaley, MScaleY, Canv, ctx);

    Scaley = 0.8;

    Scaley = CreateInsetParams(`HDWI: `, `${HDWI}`, GetCapeColor(HDWI * 50), 3, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`RFTI: `, `${RFTI}`, GetCapeColor(RFTI * 800), 3, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`Fosberg:`, `${Fosberg}`, GetSCPColor(Fosberg * 0.75), 3, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`3km °change:`, `${RotP}°`, GetSTPColor(RotP), 3, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`1km Min TD Dep.:`, `${DewDprs}C`, GetSTPColor(DewDprs / 5), 3, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`Sfc-LCL RH:`, Number.isFinite(LCLRH) ? `${LCLRH}%` : "--", WhiteColorBase, 3, Coloumns, Scaley, MScaleY, Canv, ctx);

    Scaley = 0.8;
  } else if (Presets['Inset'] == "Winter" || Presets['Inset'] == 'Ambient') {
    let DGOmega = mean_layer_temp(Sounding, -12, -17, "Omega")
    let DGPWAT = mean_layer_temp(Sounding, -12, -17, "PWAT")
    let DGMX = mean_layer_temp(Sounding, -12, -17, "MixRat")
    const dgzBottom = GetLayerByTemp(Sounding.Sounding, -12);
    const dgzTop = GetLayerByTemp(Sounding.Sounding, -17);
    let LayerDepth = foundTempHeight(dgzBottom, -12) && foundTempHeight(dgzTop, -17)
      ? Math.round(Math.abs(dgzBottom.H - dgzTop.H))
      : "--";

    Scaley = CreateInsetParams(`Snow Sq. Param: `, `${SQ}`, WhiteColorBase, 1, Coloumns, Scaley, MScaleY, Canv, ctx);

    Scaley = 0.8;

    Scaley = CreateInsetParams(`Freezing Level:`, `${FZL}m`, WhiteColorBase, 2, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`MU MPL:`, `${MUMPL}m`, WhiteColorBase, 2, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`3km Theta Diff:`, `${ttadiff}K`, WhiteColorBase, 2, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`LCL Temp:`, `${lclTempDisplay}°${metric ? 'C' : 'F'}`, WhiteColorBase, 2, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`ConvT:`, `${convTDisplay} °${metric ? 'C' : 'F'}`, WhiteColorBase, 2, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`MaxT:`, `${maxTDisplay} °${metric ? 'C' : 'F'}`, WhiteColorBase, 2, Coloumns, Scaley, MScaleY, Canv, ctx);

    Scaley = 0.8;

    Scaley = CreateInsetParams(`400mb Max WB:  `, `${MaxWB}C`, WhiteColorBase, 3, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`DGZ Depth: `, `${typeof LayerDepth === "number" ? Math.round(LayerDepth) : "--"}m`, WhiteColorBase, 3, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`DGZ Omega:`, Number.isFinite(DGOmega) ? `${Math.round(100 * DGOmega) / 100} ub/s` : "--", WhiteColorBase, 3, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`DGZ Pwat:`, displayPwat(metric ? DGPWAT : Math.round(100 * DGPWAT) / 100), WhiteColorBase, 3, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`DGZ Mix. Rat.:`, `${Math.round(100 * DGMX) / 100}g/kg`, WhiteColorBase, 3, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`Avg DGZ RH:`, `${avgDGZ_RH}`, WhiteColorBase, 3, Coloumns, Scaley, MScaleY, Canv, ctx);

    Scaley = 0.8;
  }

  if (Presets['Inset'] == "Fire" || Presets['Inset'] == "Winter"){
    Scaley = CreateInsetParams(`Feels Like:`, `${displayTemp(FeelsLike)} °${metric ? 'C' : 'F'}`, WhiteColorBase, 4, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`1k-500mb Dpth:`, `${thick1000500} m`, WhiteColorBase, 4, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`Wet Bulb Globe Temp: `, `${displayTemp(WBGT)} °${metric ? 'C' : 'F'}`, WhiteColorBase, 4, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`DCape:`, `${Math.round(DCape)} J/kg`, GetCapeColor(DCape * 2), 4, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`DParcel Pres:`, `${Math.round(TProf.DCapeProf.StartPres.P)}mb`, WhiteColorBase, 4, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`DownT:`, `${displayTemp(Math.round(DownT))} °${metric ? 'C' : 'F'}`, WhiteColorBase, 4, Coloumns, Scaley, MScaleY, Canv, ctx);
  } else if (Presets['Inset'] == "Severe" || Presets['Inset'] == "Default"){
    Scaley = CreateInsetParams(`SHIP:`, `${SHIP}`, GetSTPColor(SHIP * 2), 4, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`LHP`, `${LHP}`, GetSTPColor(LHP / 3), 4, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`WNDG:`, `${WNDG}`, GetSTPColor(WNDG * 1.1), 4, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`Derecho Comp:`, `${DerechoComp}`, GetSTPColor(DerechoComp / 1.75), 4, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`DCape:`, `${Math.round(DCape)} J/kg`, GetCapeColor(DCape * 2), 4, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`DownT:`, `${displayTemp(Math.round(DownT))} °${metric ? 'C' : 'F'}`, WhiteColorBase, 4, Coloumns, Scaley, MScaleY, Canv, ctx);
  } else if (Presets['Inset'] == 'Ambient'){
    Scaley = CreateInsetParams(`Feels Like:`, `${displayTemp(FeelsLike)} °${metric ? 'C' : 'F'}`, WhiteColorBase, 4, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`Wet Bulb Globe Temp: `, `${displayTemp(WBGT)} °${metric ? 'C' : 'F'}`, WhiteColorBase, 4, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`Rad. Fog Pt.:`, Number.isFinite(RFP) ? `${Math.round(RFP)} C` : "--", WhiteColorBase, 4, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`Fog Threat Val.:`, `${Math.round(100 * FTV)/100} C`, WhiteColorBase, 4, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`Fog Stab. Idx:`, `${Math.round(FSI * 100)/100}`, WhiteColorBase, 4, Coloumns, Scaley, MScaleY, Canv, ctx);
    Scaley = CreateInsetParams(`1k-500mb Dpth:`, `${thick1000500} m`, WhiteColorBase, 4, Coloumns, Scaley, MScaleY, Canv, ctx);
  }
}

/**
 * Calculates a layer mean statistic between two temperature-defined levels.
 * Supports mean vertical motion, relative humidity, precipitable water, and mixing ratio.
 * @param {object} Sounding Sounding analysis object containing the profile and auxiliary data
 * (pressure in hPa, temperatures in C).
 * @param {number} Temp1 First bounding air temperature (in C).
 * @param {number} Temp2 Second bounding air temperature (in C).
 * @param {"Omega"|"RH"|"PWAT"|"MixRat"} Stat Statistic selector (in 1).
 * @returns {number|null|undefined} Mean omega (in microbar/s, negative = upward; NaN without
 * omega data), relative humidity (in %),
 * precipitable water (in in), or mixing ratio (in g/kg); null/undefined follows the selected
 * statistic's underlying calculation.
 */
export function mean_layer_temp(Sounding, Temp1, Temp2, Stat) {
  let Snding = Sounding.Sounding;
  let Top = GetLayerByTemp(Snding, Temp1);
  let Bottom = GetLayerByTemp(Snding, Temp2);

  // Missing when either bounding temperature is not really in the data: OutOfRange, or the
  // top-of-data fallback GetLayerByTemp returns when the temperature is never reached (C2).
  if (!foundTempLevel(Top, Temp1) || !foundTempLevel(Bottom, Temp2)) return Stat == "RH" ? NaN : "--";

  if (Bottom.P > Top.P) {
    Top = GetLayerByTemp(Snding, Temp2);
    Bottom = GetLayerByTemp(Snding, Temp1);
  }

  if (Stat == "Omega") {
    // SHARPpy profile.dgz_meanomeg: pressure-weighted mean omega over the layer
    // (slice OM in Pa/s, negative = upward motion, contract C4), times 10 to give
    // microbar/s. NaN when the profile carries no omega.
    if (!Snding.Slice.some((r) => Number.isFinite(r[7]) && qc(r[7]) && r[7] !== 0)) {
      return NaN;
    }
    let Omega = 0;
    let Wght = 0;
    for (let x = Top.P; x > Bottom.P - 1; x -= 1) {
      let P = GetLayerByPres(Snding, x, "Thermo");
      if (!Number.isFinite(P.OM) || !qc(P.OM)) continue;
      Omega += P.OM * x;
      Wght += x;
    }
    return Wght > 0 ? 10 * Omega / Wght : NaN;
  } else if (Stat == "RH") {
    return mean_relh(Snding, Top.P, Bottom.P);
  } else if (Stat == "PWAT") {
    let pwat = 0;
    let valid = false;
    for (let p = Top.P; p >= Bottom.P; p -= 1) {
      const L1 = GetLayerByPres(Snding, p);
      const L2 = GetLayerByPres(Snding, p - 1);
      if (!L1 || !L2 || L1.OutOfRange || L2.OutOfRange || !qc(L1.D) || !qc(L2.D)) continue;
      const m1 = mixratio(L1.P, L1.D);
      const m2 = mixratio(L2.P, L2.D);
      if (m1 === RMISSD || m2 === RMISSD) continue;
      pwat += ((m1 + m2) / 2) * (L1.P - L2.P) * 0.00040173;
      valid = true;
    }
    return valid ? pwat : NaN;
  } else if (Stat == "MixRat") {
    return sharppy_mean_mixratio(Snding, Top.P, Bottom.P);
  }
}

/**
 * Calculates relative humidity from temperature and dew point; pressure is accepted
 * for compatibility but is not used in the calculation.
 * @param {number} p Pressure (in hPa).
 * @param {number} t Air temperature (in C).
 * @param {number} td Dew-point temperature (in C).
 * @returns {number} Relative humidity (in %).
 */
function relh(p, t, td) {
  return 100 * VaporPressure(td) / VaporPressure(t);
}


/**
 * Calculates a pressure-weighted mean relative humidity between two pressure levels.
 * @param {object} Sounding Sounding profile (pressure in hPa; temperatures in C).
 * @param {number} pbot Bottom pressure (in hPa).
 * @param {number} ptop Top pressure (in hPa).
 * @returns {number} Pressure-weighted mean relative humidity (in %); NaN when ptop has no
 * temperature (above the data top), as SHARPpy's params.mean_relh returns masked.
 */
export function mean_relh(Sounding, pbot, ptop) {
  let RH = 0;
  let Cout = 0;

  const Top = GetLayerByPres(Sounding, ptop, "Thermo");
  if (Top.OutOfRange || !qc(Top.T)) {
    return NaN;
  }

  for (let i = pbot; i > ptop - 1; i--) { // numpy.arange(pbot, ptop - 1, -1): top included
    let Slice = GetLayerByPres(Sounding, i);
    // Levels outside the data or without moisture are masked, as in SHARPpy's ma.average.
    if (Slice.OutOfRange || Slice.T == -9999 || Slice.D == -9999) {
      continue;
    }
    let rh = relh(i, Slice.T, Slice.D);

    RH += (rh * i);
    Cout += i;
  }

  return Cout > 0 ? RH / Cout : NaN;
}

/**
 * Integrates the hypsometric equation through pressure levels to derive heights
 * relative to the lowest profile level (the highest pressure), in either level order.
 * With dewpoints the layer-mean virtual temperature is used, as in MetPy
 * thickness_hydrostatic; without them the given temperatures are used as-is.
 * @param {Array<number>} pressureLevels Ordered profile pressures (in hPa).
 * @param {Array<number>} temperatures Layer temperatures paired with pressureLevels (in K).
 * @param {Array<number>} [dewpoints] Optional dew points paired with pressureLevels (in C).
 * @returns {Array<number>} Heights above the lowest profile level, paired with pressureLevels (in m).
 * @see American Meteorological Society, Glossary of Meteorology, "hypsometric equation",
 * https://glossary.ametsoc.org/wiki/hypsometric_equation/
 */
export function calculateHeightsAboveGround(pressureLevels, temperatures, dewpoints) {
  const R = 287.05;
  const g = 9.80665;
  const n = pressureLevels.length;
  const tv = (i) => dewpoints ? virtemp(pressureLevels[i], temperatures[i] - ZEROCNK, dewpoints[i]) + ZEROCNK : temperatures[i];

  // Heights relative to the first level, accumulated upward: dz = R*Tmean/g * ln(p[i-1]/p[i]).
  const heights = [0];
  let bottom = 0;
  for (let i = 1; i < n; i++) {
    const meanTemp = (tv(i) + tv(i - 1)) / 2;
    const heightDifference =
      ((R * meanTemp) / g) *
      Math.log(pressureLevels[i - 1] / pressureLevels[i]);
    heights.push(heights[i - 1] + heightDifference);
    if (pressureLevels[i] > pressureLevels[bottom]) bottom = i;
  }

  // Make them relative to the lowest level (highest pressure).
  const surfaceHeight = heights[bottom];
  for (let i = 0; i < n; i++) {
    heights[i] -= surfaceHeight;
  }

  return heights;
}
