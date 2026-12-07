// -----------------------------------------------------------------------------
// The integration end to end: the SDK's fake Gladys on one side, the fake
// Iternio API (a real HTTP server) on the other. Sending rules, merging,
// conversions, errors (bad key, bad token, 429, API down), device states,
// scene trigger, restart.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BASE_CONFIG,
  FakeAbrp,
  START,
  TOKENS,
  carId,
  createClock,
  createDevices,
  createWorld,
  featureId,
  sendData,
} from './helpers/world.js';

async function world(t, options = {}) {
  const w = await createWorld(options);
  t.after(() => w.close());
  await createDevices(w);
  return w;
}

const lastPoint = (w) => w.abrp.points.at(-1)?.tlm;

test('one device per configured car, connection OK, nothing sent at start', async (t) => {
  const w = await world(t, {
    config: { ...BASE_CONFIG, car2_token: TOKENS[1], car3_name: 'No token' },
  });
  assert.deepEqual(
    w.fake.discoveredDevices.map((d) => d.name),
    ['Model 3', 'ABRP car 2'],
  );
  assert.equal(w.fake.connectionStatus.connected, true);
  assert.equal(w.abrp.requests.length, 0);
  // Created devices get their states at once: never sent yet.
  assert.equal(w.fake.lastState(featureId(w, 'last_sent')), 'Never');
  assert.equal(w.fake.lastState(featureId(w, 'last_error')), 'None');
});

test('the first values go out at once, with utc in seconds and the ABRP keys', async (t) => {
  const w = await world(t);
  const ack = await sendData(w, {
    soc: '81,5',
    power: '-0.4',
    speed: '0',
    position: '48.8566, 2.3522',
    is_charging: '0',
    is_parked: '1',
    ext_temp: '7.2',
    odometer: '23456.7',
    est_battery_range: '402',
  });
  assert.deepEqual(ack, { success: true, data: { outputs: { sent: true } } });
  assert.equal(w.abrp.points.length, 1);
  assert.deepEqual(w.abrp.points[0], {
    token: TOKENS[0],
    tlm: {
      utc: START / 1000,
      soc: 81.5,
      power: -0.4,
      speed: 0,
      lat: 48.8566,
      lon: 2.3522,
      is_charging: 0,
      is_parked: 1,
      ext_temp: 7.2,
      odometer: 23456.7,
      est_battery_range: 402,
    },
  });
  // Neither the key nor the token in the URL.
  const request = w.abrp.requests.at(-1);
  assert.equal(request.path, '/1/tlm/send');
  assert.equal(request.method, 'POST');
  assert.equal(request.headers.authorization, `APIKEY ${BASE_CONFIG.api_key}`);
  assert.equal(w.fake.lastState(featureId(w, 'soc')), 81.5);
  assert.equal(w.fake.lastState(featureId(w, 'sent_ok')), 1);
  assert.equal(w.fake.lastState(featureId(w, 'last_sent')), '07/12/2026, 10:00:00');
});

test('parked: a new SoC waits, a plug-in goes at once with the latest values', async (t) => {
  const w = await world(t);
  await sendData(w, { soc: '50', is_parked: '1' });
  await w.advance(60_000);
  assert.deepEqual((await sendData(w, { soc: '51' })).data.outputs, { sent: false });
  await w.advance(60_000);
  // The charging state changed: the 10 s rule, long over.
  assert.deepEqual((await sendData(w, { is_charging: '1', power: '7.4' })).data.outputs, {
    sent: true,
  });
  assert.equal(w.abrp.points.length, 2);
  assert.deepEqual(
    { ...lastPoint(w), utc: undefined },
    { utc: undefined, soc: 51, power: -7.4, is_charging: 1, is_parked: 1 },
  );
  // The timer of the 5-minute slot has nothing left to send.
  await w.advance(600_000);
  assert.equal(w.abrp.points.length, 2);
});

test('parked without a state change: one send per 5 minutes at most, the last values', async (t) => {
  const w = await world(t);
  await sendData(w, { soc: '50', is_parked: '1', is_charging: '1', power: '7' });
  for (const soc of ['51', '52', '53']) {
    await w.advance(60_000);
    assert.deepEqual((await sendData(w, { soc })).data.outputs, { sent: false });
  }
  assert.equal(w.abrp.points.length, 1);
  await w.advance(119_000);
  assert.equal(w.abrp.points.length, 1);
  await w.advance(1000);
  assert.equal(w.abrp.points.length, 2);
  assert.equal(lastPoint(w).soc, 53);
  assert.equal(lastPoint(w).utc, START / 1000 + 300);
  // Charging: the power goes negative, as ABRP wants it.
  assert.equal(lastPoint(w).power, -7);
});

test('a charging or parked state change goes within 10 s', async (t) => {
  const w = await world(t);
  await sendData(w, { soc: '50', is_parked: '1', is_charging: '0' });
  await w.advance(2000);
  assert.deepEqual((await sendData(w, { is_charging: 'on', power: '11' })).data.outputs, {
    sent: false,
  });
  await w.advance(8000);
  assert.equal(w.abrp.points.length, 2);
  assert.equal(lastPoint(w).is_charging, 1);
});

test('driving: every 10 s at most, never twice the same point', async (t) => {
  const w = await world(t);
  await sendData(w, { soc: '80', is_parked: '0', speed: '90', position: '45.1, 5.1' });
  for (let i = 1; i <= 9; i += 1) {
    await w.advance(1000);
    await sendData(w, { position: `45.1, 5.1${i}`, speed: String(90 + i) });
  }
  assert.equal(w.abrp.points.length, 1);
  await w.advance(1000);
  assert.equal(w.abrp.points.length, 2);
  assert.equal(lastPoint(w).lon, 5.19);
  assert.equal(lastPoint(w).speed, 99);
  // Same values again: nothing, even much later.
  await sendData(w, { position: '45.1, 5.19', speed: '99' });
  await w.advance(600_000);
  assert.equal(w.abrp.points.length, 2);
});

test('a value that is not a trigger rides along with the next send only', async (t) => {
  const w = await world(t);
  await sendData(w, { soc: '60', is_parked: '1' });
  await w.advance(600_000);
  assert.deepEqual((await sendData(w, { ext_temp: '3' })).data.outputs, { sent: false });
  await w.advance(600_000);
  assert.equal(w.abrp.points.length, 1);
  assert.deepEqual((await sendData(w, { soc: '59' })).data.outputs, { sent: true });
  assert.equal(lastPoint(w).ext_temp, 3);
});

test('units: W, miles, mph and °F are converted', async (t) => {
  const w = await world(t, { config: { ...BASE_CONFIG, units: 'imperial', power_unit: 'w' } });
  await sendData(w, {
    soc: '70',
    power: '15000',
    speed: '60',
    ext_temp: '50',
    odometer: '1000',
    est_battery_range: '200',
  });
  assert.deepEqual(
    { ...lastPoint(w), utc: undefined },
    {
      utc: undefined,
      soc: 70,
      power: 15,
      speed: 96.6,
      ext_temp: 10,
      odometer: 1609.3,
      est_battery_range: 321.9,
    },
  );
});

test('red messages: no SoC yet, a value not understood, a car not configured', async (t) => {
  const w = await world(t, { config: { ...BASE_CONFIG, language: 'fr' } });
  let ack = await sendData(w, { position: '45.1, 5.1' });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /Aucun niveau de charge/);
  ack = await sendData(w, { soc: '120', position: 'somewhere', is_parked: 'maybe' });
  assert.equal(ack.success, false);
  assert.equal(ack.error.fr, 'Valeur incomprise, vérifiez ces champs : SoC, Garée, Position');
  assert.equal(ack.error.en, 'Value not understood, check these fields: SoC, Parked, Position');
  ack = await w.fake.sceneAction('send_car_data', { car: carId(w, 3), soc: '50' });
  assert.equal(ack.success, false);
  assert.match(ack.error.de, /nicht mehr in der Konfiguration/);
  assert.equal(w.abrp.points.length, 0);
});

test('a token refused: red message, device states, one trigger per new error', async (t) => {
  const w = await world(t, { config: { ...BASE_CONFIG, car1_token: 'wrong-token' } });
  const ack = await sendData(w, { soc: '50' });
  assert.equal(ack.success, false);
  assert.equal(ack.error.en, 'Not sent to ABRP: Car token refused by ABRP (Token not found)');
  assert.equal(w.fake.lastState(featureId(w, 'sent_ok')), 0);
  assert.equal(
    w.fake.lastState(featureId(w, 'last_error')),
    '10:00 Car token refused by ABRP (Token not found)',
  );
  assert.deepEqual(w.fake.sceneEvents, [
    {
      key: 'send_failed',
      data: {
        car: carId(w),
        car_name: 'Model 3',
        kind: 'token',
        error: 'Car token refused by ABRP (Token not found)',
      },
    },
  ]);
  // Not retried on its own; the next values retry, without a new trigger.
  await w.advance(3600_000);
  assert.equal(w.abrp.requests.length, 1);
  await sendData(w, { soc: '49' });
  assert.equal(w.abrp.requests.length, 2);
  assert.equal(w.fake.sceneEvents.length, 1);
  // The user fixes the token: the next values go, the state turns OK.
  await w.fake.configUpdated({ ...BASE_CONFIG });
  assert.deepEqual((await sendData(w, { soc: '48' })).data.outputs, { sent: true });
  assert.equal(w.fake.lastState(featureId(w, 'sent_ok')), 1);
});

test('an API key refused: the configuration screen says it, the test is red', async (t) => {
  const w = await world(t, { config: { ...BASE_CONFIG, api_key: 'not-the-key' } });
  const ack = await sendData(w, { soc: '50' });
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /API key refused by ABRP \(Unauthorized Key\)/);
  assert.deepEqual(w.fake.connectionStatus, {
    connected: false,
    message: {
      en: 'API key refused by ABRP (Unauthorized Key)',
      fr: "Clé d'API refusée par ABRP (Unauthorized Key)",
      de: 'API-Schlüssel von ABRP abgelehnt (Unauthorized Key)',
      es: 'Clave API rechazada por ABRP (Unauthorized Key)',
    },
  });
  const test = await w.fake.action('test_connection', {});
  assert.equal(test.success, false);
  assert.match(test.error.fr, /^ABRP a refusé : Model 3 \(Clé d'API refusée/);
});

test('429: waits for Retry-After, then sends the latest values on its own', async (t) => {
  const w = await world(t);
  w.abrp.failure = 'rate_limit';
  w.abrp.retryAfter = '120';
  const ack = await sendData(w, { soc: '50', is_parked: '0', speed: '50' });
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /Too many requests/);
  w.abrp.failure = null;
  await sendData(w, { soc: '49' });
  await w.advance(119_000);
  assert.equal(w.abrp.points.length, 0);
  assert.equal(w.abrp.requests.length, 1);
  await w.advance(1000);
  assert.equal(w.abrp.points.length, 1);
  assert.equal(lastPoint(w).soc, 49);
  assert.equal(w.fake.lastState(featureId(w, 'sent_ok')), 1);
});

test('ABRP down: red, retried on the next slot, then OK', async (t) => {
  const w = await world(t);
  w.abrp.failure = 'down';
  const ack = await sendData(w, { soc: '50', is_parked: '1' });
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /ABRP does not answer/);
  assert.equal(w.fake.sceneEvents.at(-1).data.kind, 'unreachable');
  w.abrp.failure = null;
  await w.advance(300_000);
  assert.equal(w.abrp.points.length, 1);
});

test('test_connection reads the next charge of every car, without sending data', async (t) => {
  const w = await world(t, { config: { ...BASE_CONFIG, car2_token: TOKENS[1] } });
  const ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, true);
  assert.equal(
    ack.data.message.en,
    'ABRP accepts the API key and the token of: Model 3, ABRP car 2',
  );
  assert.equal(w.abrp.points.length, 0);
});

test('get_next_charge: the value of the plan, red without one', async (t) => {
  const w = await world(t);
  assert.deepEqual(await w.fake.sceneAction('get_next_charge', { car: carId(w) }), {
    success: true,
    data: { outputs: { next_charge: 86 } },
  });
  w.abrp.nextCharge = null;
  const ack = await w.fake.sceneAction('get_next_charge', { car: carId(w) });
  assert.equal(ack.success, false);
  assert.match(ack.error.es, /no tiene próxima carga/);
});

test('a device added later gets every state at once, and the widget a refresh', async (t) => {
  const w = await createWorld();
  t.after(() => w.close());
  await sendData(w, { soc: '64' });
  assert.equal(w.fake.lastState(featureId(w, 'soc')), undefined);
  const refreshes = w.fake.widgetRefreshes.length;
  await createDevices(w);
  assert.equal(w.fake.lastState(featureId(w, 'soc')), 64);
  assert.equal(w.fake.lastState(featureId(w, 'sent_ok')), 1);
  assert.ok(w.fake.widgetRefreshes.length > refreshes);
});

test('unchanged states are re-sent every 12 hours (heartbeat)', async (t) => {
  const w = await world(t);
  await sendData(w, { soc: '64' });
  const count = () =>
    w.fake.states.filter((s) => s.device_feature_external_id === featureId(w, 'soc')).length;
  const before = count();
  await w.advance(11 * 3600_000);
  assert.equal(count(), before);
  await w.advance(2 * 3600_000);
  assert.equal(count(), before + 1);
});

test('a restart keeps recent values and the last send, drops old positions', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'gladys-abrp-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const abrp = await new FakeAbrp().start();
  t.after(() => abrp.close());

  const first = await createWorld({ dataDir: dir, abrp });
  await createDevices(first);
  await sendData(first, { soc: '64', position: '45.1, 5.1', is_parked: '1' });
  await first.close();
  const saved = JSON.parse(await readFile(join(dir, 'cars.json'), 'utf8'));
  assert.equal(saved[1].latest.soc, 64);
  assert.equal(JSON.stringify(saved).includes(TOKENS[0]), false, 'no token on disk');

  // 10 minutes later: a position alone is enough, the SoC is known.
  const devices = first.fake.discoveredDevices;
  const second = await createWorld({
    dataDir: dir,
    abrp,
    devices,
    clock: createClock(START + 10 * 60_000),
  });
  t.after(() => second.close());
  assert.equal(second.fake.lastState(featureId(second, 'last_sent')), '07/12/2026, 10:00:00');
  assert.deepEqual((await sendData(second, { position: '45.2, 5.2' })).data.outputs, {
    sent: true,
  });
  assert.equal(lastPoint(second).soc, 64);

  // Two hours later: the old values are gone.
  await second.close();
  const third = await createWorld({
    dataDir: dir,
    abrp,
    devices,
    clock: createClock(START + 3 * 3600_000),
  });
  t.after(() => third.close());
  const ack = await sendData(third, { position: '45.3, 5.3' });
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /No state of charge yet/);
});

test('a damaged state file is ignored', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'gladys-abrp-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, 'cars.json'), '{oops');
  const w = await world(t, { dataDir: dir });
  assert.deepEqual((await sendData(w, { soc: '10' })).data.outputs, { sent: true });
});

test('missing API key or car: the configuration screen says what to enter', async (t) => {
  let w = await world(t, { config: { car1_token: TOKENS[0], language: 'fr' } });
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.match(w.fake.connectionStatus.message.fr, /clé d'API ABRP/);
  assert.equal((await sendData(w, { soc: '1' })).success, false);
  w = await world(t, { config: { api_key: BASE_CONFIG.api_key } });
  assert.match(w.fake.connectionStatus.message.en, /token of at least one car/);
  assert.deepEqual(w.fake.discoveredDevices, []);
});

test('two cars sending at once both reach /data', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'gladys-abrp-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const w = await world(t, { dataDir: dir, config: { ...BASE_CONFIG, car2_token: TOKENS[1] } });
  const lines = [];
  t.mock.method(console, 'error', (...args) => lines.push(args.join(' ')));
  await Promise.all([sendData(w, { soc: '41' }), sendData(w, { soc: '42' }, 2)]);
  await w.hub.saving;
  const saved = JSON.parse(await readFile(join(dir, 'cars.json'), 'utf8'));
  assert.equal(saved[1].sent.soc, 41);
  assert.equal(saved[2].sent.soc, 42);
  assert.deepEqual(lines, []);
});

test('a point waiting for its slot survives a restart', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'gladys-abrp-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const abrp = await new FakeAbrp().start();
  t.after(() => abrp.close());
  const first = await createWorld({ dataDir: dir, abrp });
  await sendData(first, { soc: '60', is_parked: '1' });
  await first.advance(60_000);
  assert.deepEqual((await sendData(first, { soc: '61' })).data.outputs, { sent: false });
  await first.close();
  const second = await createWorld({
    dataDir: dir,
    abrp,
    clock: createClock(START + 120_000),
  });
  t.after(() => second.close());
  await second.advance(179_000);
  assert.equal(abrp.points.length, 1);
  await second.advance(1000);
  assert.equal(abrp.points.length, 2);
  assert.equal(abrp.points[1].tlm.soc, 61);
});

test('a key fixed after a refusal: status back at once, the pending point sent', async (t) => {
  const w = await world(t, { config: { ...BASE_CONFIG, api_key: 'not-the-key' } });
  await sendData(w, { soc: '50', is_parked: '1' });
  assert.equal(w.fake.connectionStatus.connected, false);
  // The same values again: not sent twice to a refusing ABRP.
  await w.advance(600_000);
  await sendData(w, { soc: '50' });
  assert.equal(w.abrp.requests.length, 1);
  await w.fake.configUpdated({ ...BASE_CONFIG });
  assert.equal(w.fake.connectionStatus.connected, true);
  await w.advance(0);
  assert.equal(w.abrp.points.length, 1);
  assert.equal(w.fake.lastState(featureId(w, 'sent_ok')), 1);
});

test('a successful connection test clears a key refusal', async (t) => {
  const w = await world(t);
  Object.assign(w.hub.cars.get(1), {
    status: 'api_key',
    error: { kind: 'api_key', detail: 'Unauthorized Key', at: START },
  });
  await w.hub.publishConnection();
  assert.equal(w.fake.connectionStatus.connected, false);
  assert.equal((await w.fake.action('test_connection', {})).success, true);
  assert.equal(w.fake.connectionStatus.connected, true);
});
