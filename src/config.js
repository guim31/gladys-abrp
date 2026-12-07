// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// Number of cars the configuration offers (car1_… to car3_…). The slot number
// is the platform id of the device: it never changes.
export const CAR_SLOTS = [1, 2, 3];

export const UNIT_SYSTEMS = ['metric', 'imperial'];
export const POWER_UNITS = ['kw', 'w'];

export const DEFAULT_CONFIG = {
  api_key: '',
  car1_name: '',
  car1_token: '',
  car2_name: '',
  car2_token: '',
  car3_name: '',
  car3_token: '',
  units: 'metric',
  power_unit: 'kw',
  language: 'fr',
};

/** A key or a token as pasted: blanks trimmed; null when empty or not plausible. */
export function parseSecret(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const value = raw.trim();
  if (!value || value.length > 200 || /\s/.test(value)) {
    return null;
  }
  return value;
}

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const text = (key) => (typeof source[key] === 'string' ? source[key].trim() : '');
  const pick = (key, list) => (list.includes(source[key]) ? source[key] : DEFAULT_CONFIG[key]);
  const cars = [];
  for (const slot of CAR_SLOTS) {
    const token = parseSecret(source[`car${slot}_token`]);
    if (token) {
      cars.push({ slot, name: text(`car${slot}_name`).slice(0, 60), token });
    }
  }
  return {
    apiKey: parseSecret(source.api_key),
    apiKeyInvalid: Boolean(text('api_key')) && !parseSecret(source.api_key),
    cars,
    units: pick('units', UNIT_SYSTEMS),
    powerUnit: pick('power_unit', POWER_UNITS),
    language: pick('language', LANGUAGES),
  };
}
