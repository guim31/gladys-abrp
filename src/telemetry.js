// -----------------------------------------------------------------------------
// What a scene sends, turned into ABRP telemetry, and when to send it.
//
// Gladys gives an integration no access to the states of other devices: the
// values of the car come from a scene, through the "Send car data to ABRP"
// action whose fields hold scene variables (a value read by "Get last state",
// a trigger variable). Each run may carry only some of the values: they are
// merged into the last known ones, and the send rules below decide.
//
// Sending rules (per car):
//   - nothing goes out before a state of charge is known;
//   - a send is due when the SoC, the position, the charging or the parked
//     state changed since the last data point ABRP accepted (the other values
//     ride along with it);
//   - never twice the same data point;
//   - at most one request every 10 s while driving (or right after a change of
//     the charging or parked state), every 5 minutes otherwise.
// -----------------------------------------------------------------------------

export const DRIVING_INTERVAL_MS = 10_000;
export const PARKED_INTERVAL_MS = 5 * 60_000;

// Values that trigger a send when they change (the others ride along).
export const TRIGGER_KEYS = ['soc', 'lat', 'lon', 'is_charging', 'is_parked'];

// Order of the keys in the data point sent to ABRP.
export const TLM_KEYS = [
  'soc',
  'power',
  'speed',
  'lat',
  'lon',
  'is_charging',
  'is_parked',
  'ext_temp',
  'odometer',
  'est_battery_range',
];

const MILE_KM = 1.609344;

const round = (value, decimals) => {
  const factor = 10 ** decimals;
  const result = Math.round(value * factor) / factor;
  return Object.is(result, -0) ? 0 : result;
};

/** A number as a scene renders it: "52", "52.5", "52,5", " -3 ". Null otherwise. */
export function parseNumber(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw !== 'string') {
    return null;
  }
  const text = raw.trim().replace(',', '.');
  if (!/^[-+]?(\d+(\.\d*)?|\.\d+)(e[-+]?\d+)?$/i.test(text)) {
    return null;
  }
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

const TRUE_WORDS = ['1', 'true', 'on', 'yes', 'oui', 'ja', 'si', 'sí'];
const FALSE_WORDS = ['0', 'false', 'off', 'no', 'non', 'nein'];

/** A boolean as a scene renders it (1/0 for a binary feature). Null otherwise. */
export function parseBoolean(raw) {
  if (typeof raw === 'boolean') {
    return raw;
  }
  const text = String(raw).trim().toLowerCase();
  const number = parseNumber(text);
  if (number === 1 || TRUE_WORDS.includes(text)) {
    return true;
  }
  if (number === 0 || FALSE_WORDS.includes(text)) {
    return false;
  }
  return null;
}

/**
 * A position: "48.8566, 2.3522" (a TeslaMate position, a GPS text), "48.8566;2.3522",
 * "48,8566 2,3522". Null when it is not a plausible position.
 */
export function parsePosition(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const text = raw.trim();
  let parts;
  if (text.includes(';')) {
    parts = text.split(';');
  } else if (/,\s/.test(text) || (text.includes(',') && text.includes('.'))) {
    parts = text.split(',');
  } else {
    parts = text.split(/\s+/);
  }
  if (parts.length !== 2) {
    return null;
  }
  const lat = parseNumber(parts[0]);
  const lon = parseNumber(parts[1]);
  if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return null;
  }
  if (lat === 0 && lon === 0) {
    return null;
  }
  return { lat: round(lat, 6), lon: round(lon, 6) };
}

const blank = (raw) => raw === undefined || raw === null || String(raw).trim() === '';

/**
 * The fields of the scene action → the values to merge (ABRP units: %, kW,
 * km/h, °C, km). An empty field is skipped; a field that does not parse, or
 * holds an implausible value, is listed in `invalid`.
 * @param {Record<string, unknown>} fields
 * @param {{ units: 'metric'|'imperial', powerUnit: 'kw'|'w' }} units
 */
export function parseFields(fields = {}, { units = 'metric', powerUnit = 'kw' } = {}) {
  const values = {};
  const invalid = [];
  const imperial = units === 'imperial';
  const numeric = (key, { min, max, convert = (v) => v, decimals = 1, target = key }) => {
    const raw = fields[key];
    if (blank(raw)) {
      return;
    }
    const parsed = parseNumber(raw);
    const value = parsed === null ? null : convert(parsed);
    if (value === null || value < min || value > max) {
      invalid.push(key);
      return;
    }
    values[target] = round(value, decimals);
  };
  numeric('soc', { min: 0, max: 100 });
  numeric('power', {
    min: -1000,
    max: 1000,
    decimals: 2,
    convert: (v) => (powerUnit === 'w' ? v / 1000 : v),
  });
  numeric('speed', { min: 0, max: 400, convert: (v) => (imperial ? v * MILE_KM : v) });
  numeric('ext_temp', {
    min: -60,
    max: 70,
    convert: (v) => (imperial ? ((v - 32) * 5) / 9 : v),
  });
  numeric('odometer', { min: 0, max: 5_000_000, convert: (v) => (imperial ? v * MILE_KM : v) });
  numeric('est_battery_range', {
    min: 0,
    max: 3000,
    convert: (v) => (imperial ? v * MILE_KM : v),
  });
  for (const key of ['is_charging', 'is_parked']) {
    if (!blank(fields[key])) {
      const value = parseBoolean(fields[key]);
      if (value === null) {
        invalid.push(key);
      } else {
        values[key] = value;
      }
    }
  }
  if (!blank(fields.position)) {
    const position = parsePosition(String(fields.position));
    if (position) {
      Object.assign(values, position);
    } else {
      invalid.push('position');
    }
  }
  return { values, invalid };
}

/**
 * The data point sent to ABRP, without `utc`. A charging car draws power: ABRP
 * wants it negative, while most chargers and cars report it positive.
 */
export function buildPoint(latest) {
  const point = {};
  for (const key of TLM_KEYS) {
    if (latest[key] === undefined) {
      continue;
    }
    let value = latest[key];
    if (key === 'power' && latest.is_charging === true && value > 0) {
      value = -value;
    }
    if (typeof value === 'boolean') {
      value = value ? 1 : 0;
    }
    point[key] = value;
  }
  return point;
}

const samePoint = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** True when the car moves, as far as the values tell. */
export const isDriving = (latest) => latest.is_parked === false || (latest.speed ?? 0) > 0;

/**
 * When the next data point is due.
 * @param {object} car { latest, sent, failed, attemptAt, blockedUntil }
 * @returns {null | { at: number, point: object }} null: nothing to send
 */
export function nextSend(car) {
  const { latest, sent } = car;
  if (latest.soc === undefined) {
    return null;
  }
  const point = buildPoint(latest);
  if (sent && samePoint(point, sent)) {
    return null;
  }
  // ABRP refused this very point (key, token, data): wait for new values.
  if (car.failed && samePoint(point, car.failed)) {
    return null;
  }
  const triggered = !sent || TRIGGER_KEYS.some((key) => point[key] !== sent[key]);
  if (!triggered) {
    return null;
  }
  const transition =
    sent && (point.is_parked !== sent.is_parked || point.is_charging !== sent.is_charging);
  const interval = isDriving(latest) || transition ? DRIVING_INTERVAL_MS : PARKED_INTERVAL_MS;
  const at = Math.max(car.attemptAt ? car.attemptAt + interval : 0, car.blockedUntil ?? 0);
  return { at, point };
}
