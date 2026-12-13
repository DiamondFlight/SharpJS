/**
 * User settings: the options a viewer remembers between visits.
 *
 * Saved settings are always merged over DEFAULT_SETTINGS and validated key by key, so:
 *   - new options added in a later release start at their default without touching the rest,
 *   - options removed in a later release are dropped quietly,
 *   - a bad or hand-edited value falls back to the default instead of breaking the chart.
 * Bump SETTINGS_VERSION and add a step to MIGRATIONS only when a key changes meaning or name.
 */

export const SETTINGS_VERSION = 2;

const oneOf = (...values) => (v) => values.includes(v);
const isBool = (v) => typeof v === 'boolean';
const PRESET_VALUES = {
  WindLapse: ['auto', 'Default', 'Severe', 'Dryline', 'Elevated', 'Winter', 'Fire'],
  Inset: ['auto', 'Default', 'Severe', 'Ambient', 'Winter', 'Fire'],
  Vertical: ['auto', 'Default', 'Severe', 'Winter', 'Fire'],
  SidePanel: ['auto', 'Graph', 'Tornado', 'Winter'],
};

/** key → validator. Every persisted setting must be listed here. */
export const SETTINGS_SCHEMA = {
  units: oneOf('default', 'metric', 'imperial'),
  skewTSkew: oneOf(0.5, 0.625, 0.75, 0.825),
  showSkewTHGZHighlight: isBool,
  hgzHighlightColor: (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v),
  showSkewTDGZHighlight: isBool,
  dgzHighlightColor: (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v),
  showSkewTTemperatureLines: isBool,
  showSkewTFZL: isBool,
  showSkewTWBZ0: isBool,
  showSkewTMixingRatio: isBool,
  showSkewTDryAdiabats: isBool,
  showSkewTMoistAdiabats: isBool,
  showSkewTEL: isBool,
  showSkewTPBL: isBool,
  showSkewTMaxLapseRate: isBool,
  showSkewTInflowLayer: isBool,
  showSkewTWetBulb: isBool,
  showSkewTVirtualTemperature: isBool,
  showSkewTECapeParcel: isBool,
  showSkewTDCapeParcel: isBool,
  showSkewTLCLLFC: isBool,
  showSkewTHeights: isBool,
  showSkewTParcelPath: isBool,
  showHodographBunkersMotions: isBool,
  showHodographCustomMeanMotions: isBool,
  showHodographCorfidiMotions: isBool,
  showHodographDeviantMotions: isBool,
  showHodographInflowRegion: isBool,
  showPI_ECape: isBool,
  showPI_NCAPE: isBool,
  showPI_CAPE: isBool,
  showPI_3CAPE: isBool,
  showPI_36CAPE: isBool,
  showPI_6CAPE: isBool,
  showPI_SUBDGZCAPE: isBool,
  showPI_DGZCAPE: isBool,
  showPI_SUBHGZCAPE: isBool,
  showPI_HGZCAPE: isBool,
  showPI_CINH: isBool,
  showPI_LCL: isBool,
  showPI_LFC: isBool,
  showPI_EL: isBool,
  showPI_MPL: isBool,
  showPI_LI: isBool,
  hodographRingSpacing: oneOf(10, 20, 40, 0),
  hodographMaxHeight: oneOf(12000, 18000, 24000),
  showHodographMap: isBool,
  hodographNumbers: isBool,
  hodographColorTable: oneOf(0, 1, 2, 3),
  hodographScaleMode: oneOf(0, 1, 2),
  hodographTrimWindProfile: isBool,
  hodographMode: oneOf('Relative', 'Storm'),
  darkMode: isBool,
  readOut: isBool,
  verticalBarsWindSpeed: isBool,
  showStormMotions: isBool,
  showEhiInWindBox: isBool,
  show3DHodograph: isBool,
  show3DHodoArrows: isBool,
  showCapeOnMap: isBool,
  presetOverrides: (v) =>
    v !== null && typeof v === 'object' &&
    Object.entries(PRESET_VALUES).every(([k, allowed]) => v[k] === undefined || allowed.includes(v[k])),
  efScale: oneOf('EF2+', 'EF0+'),
  defaultParcel: oneOf('MU', 'SB', 'ML'),
  defaultMotion: oneOf('RM', 'LM', 'MM', 'US', 'DS', 'DTMR', 'DTML'),
  exportFormat: oneOf('Default', 'SharpJS', 'CM1'),
  // Controls-panel preferences (not used by the chart engine itself)
  surfaceTempUnit: oneOf('F', 'C', 'K'),
  lapseLayerMode: oneOf('Hght', 'Pres'),
  shearLayerMode: oneOf('Hght', 'Pres'),
  collapsedSections: (v) => Array.isArray(v) && v.every((s) => typeof s === 'string') && v.length < 50,
};

export const DEFAULT_SETTINGS = Object.freeze({
  units: 'default',
  skewTSkew: 0.75,
  showSkewTHGZHighlight: true,
  hgzHighlightColor: '#FFFFFF',
  showSkewTDGZHighlight: true,
  dgzHighlightColor: '#FFA500',
  showSkewTTemperatureLines: true,
  showSkewTFZL: true,
  showSkewTWBZ0: true,
  showSkewTMixingRatio: true,
  showSkewTDryAdiabats: true,
  showSkewTMoistAdiabats: true,
  showSkewTEL: true,
  showSkewTPBL: true,
  showSkewTMaxLapseRate: true,
  showSkewTInflowLayer: true,
  showSkewTWetBulb: true,
  showSkewTVirtualTemperature: true,
  showSkewTECapeParcel: true,
  showSkewTDCapeParcel: true,
  showSkewTLCLLFC: true,
  showSkewTHeights: true,
  showSkewTParcelPath: true,
  showHodographBunkersMotions: true,
  showHodographCustomMeanMotions: true,
  showHodographCorfidiMotions: true,
  showHodographDeviantMotions: true,
  showHodographInflowRegion: true,
  showPI_ECape: true,
  showPI_NCAPE: true,
  showPI_CAPE: true,
  showPI_3CAPE: true,
  showPI_36CAPE: false,
  showPI_6CAPE: true,
  showPI_SUBDGZCAPE: false,
  showPI_DGZCAPE: false,
  showPI_SUBHGZCAPE: false,
  showPI_HGZCAPE: false,
  showPI_CINH: true,
  showPI_LCL: true,
  showPI_LFC: true,
  showPI_EL: true,
  showPI_MPL: false,
  showPI_LI: false,
  hodographRingSpacing: 10,
  hodographMaxHeight: 12000,
  showHodographMap: true,
  hodographNumbers: false,
  hodographColorTable: 0,
  hodographScaleMode: 0,
  hodographTrimWindProfile: false,
  hodographMode: 'Relative',
  darkMode: true,
  readOut: true,
  verticalBarsWindSpeed: true,
  showStormMotions: false,
  showEhiInWindBox: false,
  show3DHodograph: false,
  show3DHodoArrows: false,
  showCapeOnMap: true,
  presetOverrides: Object.freeze({ WindLapse: 'auto', Inset: 'auto', Vertical: 'auto', SidePanel: 'auto' }),
  efScale: 'EF2+',
  defaultParcel: 'MU',
  defaultMotion: 'RM',
  exportFormat: 'Default',
  surfaceTempUnit: 'F',
  lapseLayerMode: 'Hght',
  shearLayerMode: 'Hght',
  collapsedSections: Object.freeze([]),
});

export { PRESET_VALUES };

/** Steps from version n to n + 1. MIGRATIONS[1] would upgrade a v1 payload to v2. */
const MIGRATIONS = {
  1: (settings) => {
    const migrated = { ...settings };
    if (migrated.showSkewTTemperatureLines === undefined) {
      migrated.showSkewTTemperatureLines = ![
        migrated.showSkewTMinus10,
        migrated.showSkewTMinus20,
        migrated.showSkewTMinus30,
      ].includes(false);
    }
    delete migrated.showSkewTMinus10;
    delete migrated.showSkewTMinus20;
    delete migrated.showSkewTMinus30;
    return migrated;
  },
};

/** Upgrade a stored payload ({ v, settings }) to the current version. */
export function migrate(payload) {
  if (!payload || typeof payload !== 'object') return {};
  let version = Number.isInteger(payload.v) ? payload.v : 1;
  let settings = payload.settings && typeof payload.settings === 'object' ? { ...payload.settings } : {};
  while (version < SETTINGS_VERSION) {
    const step = MIGRATIONS[version];
    if (step) settings = step(settings);
    version += 1;
  }
  return settings;
}

/**
 * Deep-copy JSON-compatible values while leaving primitives unchanged.
 * @param {*} value Value to copy.
 * @returns {*} A JSON-deep copy of objects or the original primitive value.
 */
function clone(value) {
  return value && typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : value;
}

/**
 * Merge `input` over `base` keeping only known keys with valid values.
 * presetOverrides is merged per preset so a partial object is fine.
 */
export function sanitizeSettings(input, base = DEFAULT_SETTINGS) {
  const out = clone(base);
  if (!input || typeof input !== 'object') return out;
  for (const [key, valid] of Object.entries(SETTINGS_SCHEMA)) {
    if (!(key in input)) continue;
    let value = input[key];
    if (key === 'presetOverrides' && value && typeof value === 'object') {
      value = { ...out.presetOverrides, ...value };
    }
    if (valid(value)) out[key] = clone(value);
  }
  return out;
}

/** Only the keys whose values differ from DEFAULT_SETTINGS (what actually needs storing). */
export function diffFromDefaults(settings) {
  const out = {};
  for (const key of Object.keys(SETTINGS_SCHEMA)) {
    if (JSON.stringify(settings[key]) !== JSON.stringify(DEFAULT_SETTINGS[key])) out[key] = clone(settings[key]);
  }
  return out;
}
