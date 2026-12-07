// -----------------------------------------------------------------------------
// Parsing of the scene fields and the sending rules, without any server.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DRIVING_INTERVAL_MS,
  PARKED_INTERVAL_MS,
  buildPoint,
  nextSend,
  parseBoolean,
  parseFields,
  parseNumber,
  parsePosition,
} from '../src/telemetry.js';
import { normalizeConfig, parseSecret } from '../src/config.js';

test('numbers as a scene renders them', () => {
  assert.equal(parseNumber('52'), 52);
  assert.equal(parseNumber(' 52,5 '), 52.5);
  assert.equal(parseNumber('-3.25'), -3.25);
  assert.equal(parseNumber(12), 12);
  for (const bad of ['', 'abc', '12 %', '{{0.0.last_value}}', 'NaN', null, undefined, Infinity]) {
    assert.equal(parseNumber(bad), null, String(bad));
  }
});

test('booleans: 1/0 of a binary feature, words in four languages', () => {
  for (const yes of ['1', 'true', 'ON', 'oui', 'ja', 'sí', true, '1.0']) {
    assert.equal(parseBoolean(yes), true, String(yes));
  }
  for (const no of ['0', 'false', 'off', 'non', 'nein', 'no', false]) {
    assert.equal(parseBoolean(no), false, String(no));
  }
  for (const bad of ['2', 'maybe', 'charging']) {
    assert.equal(parseBoolean(bad), null, bad);
  }
});

test('positions: TeslaMate text, semicolon, decimal commas', () => {
  assert.deepEqual(parsePosition('48.857, 2.352'), { lat: 48.857, lon: 2.352 });
  assert.deepEqual(parsePosition('48.857,2.352'), { lat: 48.857, lon: 2.352 });
  assert.deepEqual(parsePosition('48,857;2,352'), { lat: 48.857, lon: 2.352 });
  assert.deepEqual(parsePosition('48,857 2,352'), { lat: 48.857, lon: 2.352 });
  assert.deepEqual(parsePosition('-33.8688197, 151.2092955'), {
    lat: -33.86882,
    lon: 151.209296,
  });
  for (const bad of ['48.857', '91, 2', '45, 181', '0, 0', 'Paris', '1, 2, 3', '48,8, 2,3']) {
    assert.equal(parsePosition(bad), null, bad);
  }
});

test('fields: empty ones skipped, implausible ones listed', () => {
  assert.deepEqual(parseFields({ soc: '', power: null, speed: '  ' }), { values: {}, invalid: [] });
  assert.deepEqual(parseFields({ soc: '101', speed: '-1', is_charging: 'x', position: 'here' }), {
    values: {},
    invalid: ['soc', 'speed', 'is_charging', 'position'],
  });
});

const car = (latest, extra = {}) => ({ latest, sent: null, attemptAt: 0, ...extra });

test('nothing goes out without a state of charge', () => {
  assert.equal(nextSend(car({ lat: 1, lon: 2 })), null);
});

test('the first point goes at once; an identical one never', () => {
  const c = car({ soc: 50 });
  assert.deepEqual(nextSend(c), { at: 0, point: { soc: 50 } });
  c.sent = { soc: 50 };
  c.attemptAt = 1000;
  assert.equal(nextSend(c), null);
});

test('intervals: 10 s driving or on a state change, 5 minutes parked', () => {
  const sent = { soc: 50, is_parked: 1, is_charging: 0 };
  const base = { sent, attemptAt: 1_000_000 };
  assert.equal(
    nextSend(car({ soc: 49, is_parked: true, is_charging: false }, base)).at,
    1_000_000 + PARKED_INTERVAL_MS,
  );
  assert.equal(
    nextSend(car({ soc: 50, is_parked: false, is_charging: false }, base)).at,
    1_000_000 + DRIVING_INTERVAL_MS,
  );
  assert.equal(
    nextSend(car({ soc: 50, is_parked: true, is_charging: true }, base)).at,
    1_000_000 + DRIVING_INTERVAL_MS,
  );
  assert.equal(
    nextSend(car({ soc: 49, speed: 30 }, { sent: { soc: 50 }, attemptAt: 5000 })).at,
    5000 + DRIVING_INTERVAL_MS,
  );
  // A 429 pushes the slot back.
  assert.equal(
    nextSend(car({ soc: 49 }, { sent: { soc: 50 }, attemptAt: 0, blockedUntil: 9e6 })).at,
    9e6,
  );
});

test('a change of a value that is not a trigger waits for one', () => {
  assert.equal(nextSend(car({ soc: 50, ext_temp: 4 }, { sent: { soc: 50, ext_temp: 3 } })), null);
});

test('charging power goes negative, booleans as 1/0', () => {
  assert.deepEqual(buildPoint({ soc: 1, power: 7, is_charging: true }), {
    soc: 1,
    power: -7,
    is_charging: 1,
  });
  assert.deepEqual(buildPoint({ soc: 1, power: -3, is_charging: false }), {
    soc: 1,
    power: -3,
    is_charging: 0,
  });
});

test('configuration: cars with a token only, secrets trimmed, defaults', () => {
  const config = normalizeConfig({
    api_key: ' key ',
    car1_name: ' Zoé ',
    car1_token: ' t1 ',
    car2_name: 'No token',
    car3_token: 't3',
    units: 'parsecs',
    language: 'it',
  });
  assert.equal(config.apiKey, 'key');
  assert.deepEqual(config.cars, [
    { slot: 1, name: 'Zoé', token: 't1' },
    { slot: 3, name: '', token: 't3' },
  ]);
  assert.equal(config.units, 'metric');
  assert.equal(config.powerUnit, 'kw');
  assert.equal(config.language, 'fr');
  assert.equal(parseSecret('two words'), null);
  assert.equal(normalizeConfig({ api_key: 'two words' }).apiKeyInvalid, true);
  assert.equal(normalizeConfig().apiKey, null);
});
