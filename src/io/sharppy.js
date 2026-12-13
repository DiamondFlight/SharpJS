/**
 * SHARPpy-style text parser (also CM1 input_sounding and Chaser Archive JSON).
 * Produces the SharpJS sounding object used everywhere else:
 *
 *   { Title, STitle, Location, Sounding: { P, H, T, D, W, TW, DW, Slice, OMEGA, SRW }, DWL, TWL, WWL, Len }
 *
 * Each Slice row is [pres mb, hght m, temp C, dwpt C, wdir deg, wspd kt, wetbulb C, omega].
 * Pure functions: no DOM, no network.
 */
import { VirtTemp, wetbulb } from '../calc/skewtCalcs.js';
import { lerp } from './general.js';

/**
 * Convert wind speed from meters per second to knots.
 * @param {number} n Wind speed (in m/s).
 * @returns {number} Wind speed (in kt).
 */
function MPStoKTS(n){
  return n * 1.94384;
}

/**
 * Test for the missing-value marker (or a value that did not parse).
 * @param {number} v Value to test.
 * @returns {boolean} Whether v is -9999 or not a finite number.
 */
function isMissing(v) {
  return v == -9999 || !Number.isFinite(v);
}

// CM1's own constants (constants.F), so a CM1 file is read back with the base state CM1 builds.
const CM1_RD = 287.04;
const CM1_CP = 1005.7;
const CM1_RV = 461.5;
const CM1_G = 9.81;
const CM1_P00 = 1000.0;

/**
 * Virtual potential temperature as CM1 defines it.
 * @param {number} theta Potential temperature (in K).
 * @param {number} qv_gkg Water-vapor mixing ratio (in g/kg).
 * @returns {number} Virtual potential temperature (in K).
 */
function cm1ThetaV(theta, qv_gkg) {
  const qv = qv_gkg / 1000;
  return theta * (1 + qv * CM1_RV / CM1_RD) / (1 + qv);
}

/**
 * Convert potential temperature to air temperature at a pressure level.
 * @param {number} theta Potential temperature (in K).
 * @param {number} p Pressure (in hPa).
 * @returns {number} Air temperature (in °C).
 * @see https://glossary.ametsoc.org/wiki/potential-temperature/
 */
function tempCFromTheta(theta, p) {
  return theta * Math.pow(p / CM1_P00, CM1_RD / CM1_CP) - 273.15;
}

/**
 * Derive dewpoint from water-vapor mixing ratio and pressure.
 * @param {number} qv Water-vapor mixing ratio (in g/kg).
 * @param {number} p Pressure (in hPa).
 * @returns {number} Dewpoint temperature (in °C).
 */
function dewpointCFromQv(qv, p) {
  const eps = 0.62195691;
  const w = qv / 1000.0; 
  const e = (w * p) / (eps + w);
  const ln = Math.log(Math.max(e, 1e-12) / 6.112);
  return (243.5 * ln) / (17.67 - ln);
}

/**
 * Convert CM1 surface metadata and profile rows into pressure-level records.
 * @param {number[]} header Surface pressure (hPa), potential temperature (K), and mixing ratio (g/kg).
 * @param {string[]} lines CM1 sounding lines; profile height is in m, theta in K, mixing ratio in g/kg, and wind components in m/s.
 * @returns {object[]} Profile records with pressure (in hPa), height (in m), temperature/dewpoint (in °C), direction (in degrees), and speed (in m/s).
 */
function parseCM1Sounding(header, lines) {
  const [sfcP, sfcTheta, sfcQV] = header;

  // Integrate the Exner function upward with the layer-mean virtual potential temperature,
  // pi(k) = pi(k-1) - g*dz / (cp * (thv(k) + thv(k-1)) / 2), the way CM1 builds its base state.
  let currentPi = Math.pow(sfcP / CM1_P00, CM1_RD / CM1_CP);
  let currentZ = 0;
  let currentThv = cm1ThetaV(sfcTheta, sfcQV);

  const rows = lines.slice(1).filter((line) => line.trim() !== "").map(line => {
    const [hght, tta, qv, u, v] = line.trim().split(/\s+/).map(Number);

    const thv = cm1ThetaV(tta, qv);
    const pi = currentPi - CM1_G * (hght - currentZ) / (CM1_CP * 0.5 * (thv + currentThv));
    const p = CM1_P00 * Math.pow(pi, CM1_CP / CM1_RD);

    const tmpC = tempCFromTheta(tta, p);
    const dewC = dewpointCFromQv(qv, p);

    const speed = Math.hypot(u, v);
    const dir =  (270 - Math.atan2(v, u) * 180 / Math.PI) % 360;

    currentPi = pi;
    currentZ = hght;
    currentThv = thv;

    return {
      p: p,
      hght: hght,
      tmpC: tmpC,
      dewC: dewC,
      dir: dir,
      speed: speed,
    };
  });

  // The header line is the surface state (z = 0). The file has no surface wind, so the surface
  // level takes the lowest level's wind.
  if (rows.length > 0 && rows[0].hght > 0) {
    rows.unshift({
      p: sfcP,
      hght: 0,
      tmpC: tempCFromTheta(sfcTheta, sfcP),
      dewC: dewpointCFromQv(sfcQV, sfcP),
      dir: rows[0].dir,
      speed: rows[0].speed,
    });
  }
  return rows;
}

/**
 * Convert a CM1 input_sounding text file into SHARPpy raw sounding text.
 * @param {string} Text CM1 sounding text.
 * @returns {string} SHARPpy-format sounding text.
 */
function breakdownCM1(Text){
  const lines = Text.trim().split('\n');

  const header = lines[0].trim().split(/\s+/).map(Number);
  
  const TrueProfiles = parseCM1Sounding(header, lines);

  let InfoString = "";
  
  for (let i = 0; i < TrueProfiles.length; i++) {
    let PC = TrueProfiles[i].p;
    let HC = TrueProfiles[i].hght;
    let TC = TrueProfiles[i].tmpC;
    let DC = TrueProfiles[i].dewC;
    let WDC = TrueProfiles[i].dir;
    let WSC = MPStoKTS(TrueProfiles[i].speed);
    InfoString += ` ${PC},\t${HC},\t${TC},\t${DC},\t${WDC},\t${WSC},\t${0}\n`;
  }

  let Title = "No Title Provided";

  let txt = `%TITLE%
  ${Title}
      LEVEL       HGHT       TEMP       DWPT       WDIR       WSPD       OMEGA
  --------------------------------------------------------------------------------
  %RAW%
  ${InfoString}%END%`;
  return txt;
}

/**
 * Parse supported sounding text and construct the normalized SharpJS sounding object.
 * @param {string} text SHARPpy, Chaser Archive JSON, or CM1 sounding text.
 * @returns {object|false} Parsed sounding with level arrays and metadata (pressure in hPa, height in m, temperature/dewpoint in °C, direction in degrees, wind speed in kt), or false when text is null.
 */
export function Process(text) {
  let Json = {
    Sounding: {
      T: [],
      D: [],
      W: [],
      H: [],
      P: [],
      TW: [],
      SRW: [],
      DW: [],
      Slice: [],
      OMEGA: [],
    },
    Len: 0,
    Location: false,
  };

  let Info = text;
  if (Info == null) {
    console.error("Error reading the file");
    return false;
  }


  if (Info.includes('"level"')){
    //ChaserArchive
    let True_Info = JSON.parse(text);
    let InfoString = "";
    for (let i = 0; i < True_Info["hght"].length; i++) {
      let PC = True_Info["level"][i];
      let HC = True_Info["hght"][i];
      let TC = True_Info["temp"][i];
      let DC = True_Info["dwpt"][i];
      let WDC = True_Info['wdir'][i];
      let WSC = True_Info['wspd'][i];
      InfoString += ` ${PC},\t${HC},\t${TC},\t${DC},\t${WDC},\t${WSC},\t${0}\n`;
    }

    let Title = "No Title Provided";

    let txt = `%TITLE%
    ${Title}
        LEVEL       HGHT       TEMP       DWPT       WDIR       WSPD       OMEGA
    --------------------------------------------------------------------------------
    %RAW%
    ${InfoString}%END%`;
    Info = txt;
  } else if(Info.includes("%START%")){
    //SHARPPY
  } else if (!/\p{L}/u.test(Info)) {
    //CM1
    Info = breakdownCM1(Info);
  } else if (Info.includes("#")){
    //ICGB: not supported yet
  }
  //Build the Return JSON Object
  let Lines = Info.split("\n");
  let Split = Info.split("%RAW%");

  if (Info.includes("%LOCATION%")){
    let loc = Info.split("%LOCATION%")[1].split("%RAW%\n")[0].replace(/[^0-9+,.-]/g, "").split(",");
    let Lat = Number(loc[0]);
    let Lon = Number(loc[1]);
    Json.Location = [Lat, Lon];
    Json.Location2 = [Lat, -Lon];
    Json.Coords = { lat:Lat, lon:Lon };
  }

  Json.Title = Lines[1];
  Json.STitle = Lines[1];

  // e.g. "WRF FORECAST AT: 35.22N, 97.44W" -> lat 35.22, lon -97.44
  const WrfAt = Lines[1].indexOf("WRF") > -1 ? /AT:\s*([\d.]+)\s*([NS])\s*,\s*([\d.]+)\s*([EW])/i.exec(Lines[1]) : null;
  if (WrfAt){
    let Lat = parseFloat(WrfAt[1]) * (WrfAt[2].toUpperCase() == "S" ? -1 : 1);
    let Lon = parseFloat(WrfAt[3]) * (WrfAt[4].toUpperCase() == "W" ? -1 : 1);

    Json.Location = [Lat, Lon];
    Json.Location2 = [Lat, -Lon];
    Json.Coords = { lat:Lat, lon:Lon };
  }
  

  Split = Split[1].split("%END%");
  let PL = Split[0].split("\n");
  // let PL = Pr[1].split("%END%");

  Json.Len = PL.length;

  let DWL = 0;
  let TWL = 0;
  let WWL = 0;

  let SFCLayer = 9999;
  for (let i = 0; i < PL.length; i++) {
    let Ln = PL[i].split(",");

    if (Ln.length == 1) {
      continue;
    }


    for (let x = 0; x < Ln.length; x++) {
      Ln[x] = parseFloat(Ln[x]);
      if (x > 0 && isNaN(Ln[x])) Ln[x] = -9999;
    }

    if (Ln.length == 6){
      Ln[Ln.length] = wetbulb(parseFloat(Ln[0]), parseFloat(Ln[2]), parseFloat(Ln[3]))
      Ln[Ln.length] = 0
    } else {
      Ln.splice(Ln.length-1, 0, wetbulb(parseFloat(Ln[0]), parseFloat(Ln[2]), parseFloat(Ln[3])))
    }
    

    if (Ln[2] == -9999 && Ln[3] == -9999 && Ln[4] == -9999 && Ln[5] == -9999) {
      continue;
    }

    // A level without a pressure cannot be placed in the profile.
    if (isMissing(Ln[0]) || Ln[0] <= 0) {
      continue;
    }

    Json.Sounding.P.push(parseFloat(Ln[0]));
    Json.Sounding.H.push(parseFloat(Ln[1]));
    Json.Sounding.T.push(parseFloat(Ln[2]));
    Json.Sounding.D.push(parseFloat(Ln[3]));

    if (parseFloat(Ln[2]) != -9999 && !isNaN(parseFloat(Ln[2]))) {
      Json.Sounding.TW.push(
        { T: parseFloat(Ln[2]), VT: VirtTemp(Ln, Ln[0], true, true), WB: Ln[6], P: parseFloat(Ln[0]), H: parseFloat(Ln[1]) }
      );
      TWL += 1;

      SFCLayer = Math.min(SFCLayer, i);
    };

    if (parseFloat(Ln[3]) != -9999 && !isNaN(parseFloat(Ln[3]))) {
      Json.Sounding.DW.push(
        { D: parseFloat(Ln[3]), P: parseFloat(Ln[0]), H: parseFloat(Ln[1]) }
      );
      DWL += 1;

      SFCLayer = Math.min(SFCLayer, i);
    };

    Json.Sounding.Slice.push(Ln);
    Json.Sounding.OMEGA.push(Ln[7]/10);    
  }

  Json.DWL = DWL;
  Json.TWL = TWL;


  //Fix -9999 Missing data
  // Each column is filled on its own, the way SHARPpy masks each field separately: height, T, Td
  // and omega linearly in ln(p) between the nearest valid values of that column, and winds through
  // their u/v components (never the raw direction). A value that is not bracketed by valid data of
  // its own column (e.g. winds above the last wind report) stays -9999 (missing).
  const SL = Json.Sounding.Slice;
  const fillColumn = (valid, fill) => {
    let lo = -1;
    for (let i = 0; i < SL.length; i++) {
      if (valid[i]) {
        lo = i;
        continue;
      }
      let hi = i + 1;
      while (hi < SL.length && !valid[hi]) hi++;
      if (lo < 0 || hi >= SL.length) continue;
      const f = SL[lo][0] == SL[hi][0] ? 0 : Math.log(SL[lo][0] / SL[i][0]) / Math.log(SL[lo][0] / SL[hi][0]);
      fill(i, lo, hi, f);
    }
  };

  const observedT = SL.map((row) => !isMissing(row[2]));
  const observedD = SL.map((row) => !isMissing(row[3]));

  for (const x of [1, 2, 3, 7]) {
    fillColumn(SL.map((r) => !isMissing(r[x])), (i, lo, hi, f) => {
      SL[i][x] = lerp(SL[lo][x], SL[hi][x], f);
    });
  }

  const U = SL.map((r) => -r[5] * Math.sin(r[4] * Math.PI / 180));
  const V = SL.map((r) => -r[5] * Math.cos(r[4] * Math.PI / 180));
  const windValid = SL.map((r) => !isMissing(r[4]) && !isMissing(r[5]));
  SL.forEach((r, i) => {
    if (!windValid[i]) {
      r[4] = -9999;
      r[5] = -9999;
    }
  });
  fillColumn(windValid, (i, lo, hi, f) => {
    const u = lerp(U[lo], U[hi], f);
    const v = lerp(V[lo], V[hi], f);
    SL[i][4] = (Math.atan2(-u, -v) * 180 / Math.PI + 360) % 360;
    SL[i][5] = Math.hypot(u, v);
  });

  Json.Sounding.FilledT = SL
    .filter((row, i) => !observedT[i] && !isMissing(row[2]))
    .map((row) => row[0]);
  Json.Sounding.FilledD = SL
    .filter((row, i) => !observedD[i] && !isMissing(row[3]))
    .map((row) => row[0]);

  for (let i = 0; i < SL.length; i++) {
    const r = SL[i];
    r[6] = isMissing(r[2]) || isMissing(r[3]) ? -9999 : wetbulb(r[0], r[2], r[3]);
    Json.Sounding.H[i] = r[1];
    Json.Sounding.T[i] = r[2];
    Json.Sounding.D[i] = r[3];
    Json.Sounding.OMEGA[i] = r[7] / 10;
  }

  for (let i = 0; i < Json.Sounding.Slice.length; i++) {
    let Ln = Json.Sounding.Slice[i];
    Json.Sounding.W.push(
      { WD: parseFloat(Ln[4]), WS: parseFloat(Ln[5]), H: parseFloat(Ln[1]) }
    );
    WWL += 1;
  }

  Json.WWL = WWL;

  return Json;
}
