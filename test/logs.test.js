// -----------------------------------------------------------------------------
// The logs the Gladys supervisor keeps: at the info level, only the life
// cycle. Normal sends write nothing; a failure that repeats writes one line,
// then one when it heals; neither the key nor a token ever appears.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  API_KEY,
  BASE_CONFIG,
  TOKENS,
  createDevices,
  createWorld,
  sendData,
} from './helpers/world.js';

function captureLogs(t, level = 'info') {
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = level;
  const lines = [];
  for (const stream of ['log', 'error']) {
    t.mock.method(console, stream, (...args) => lines.push(args.join(' ')));
  }
  t.after(() => {
    process.env.LOG_LEVEL = previous;
  });
  return lines;
}

test('a drive and a charge write nothing at the info level', async (t) => {
  const w = await createWorld();
  t.after(() => w.close());
  await createDevices(w);
  const lines = captureLogs(t);
  for (let i = 0; i < 30; i += 1) {
    await sendData(w, { soc: String(80 - i), position: `45.1, 5.${i}`, is_parked: '0' });
    await w.advance(5000);
  }
  for (let i = 0; i < 10; i += 1) {
    await sendData(w, { soc: String(50 + i), is_parked: '1', is_charging: '1' });
    await w.advance(120_000);
  }
  assert.ok(w.abrp.points.length > 15);
  assert.deepEqual(lines, []);
});

test('an outage writes one line, its end another, without secrets', async (t) => {
  const w = await createWorld();
  t.after(() => w.close());
  await createDevices(w);
  const lines = captureLogs(t, 'debug');
  w.abrp.failure = 'down';
  for (let i = 0; i < 5; i += 1) {
    await sendData(w, { soc: String(50 + i), is_parked: '0' });
    await w.advance(10_000);
  }
  w.abrp.failure = null;
  await sendData(w, { soc: '70' });
  await w.advance(10_000);
  const all = lines.join('\n');
  assert.ok(!all.includes(API_KEY) && !all.includes(TOKENS[0]), 'no secret, even in debug');
  process.env.LOG_LEVEL = 'info';
  lines.length = 0;
  w.abrp.failure = 'down';
  for (let i = 0; i < 5; i += 1) {
    await sendData(w, { soc: String(10 + i), is_parked: '0' });
    await w.advance(10_000);
  }
  w.abrp.failure = null;
  await sendData(w, { soc: '90' });
  await w.advance(10_000);
  assert.equal(lines.length, 2, lines.join('\n'));
  assert.match(lines[0], /Car 1: ABRP refused the data \(unreachable/);
  assert.match(lines[1], /Car 1: ABRP accepts the data again/);
});

test('a configuration change writes one line', async (t) => {
  const w = await createWorld();
  t.after(() => w.close());
  const lines = captureLogs(t);
  await w.fake.configUpdated({ ...BASE_CONFIG, car2_token: TOKENS[1] });
  assert.equal(lines.length, 1);
  assert.match(lines[0], /Configuration updated: 2 car\(s\)/);
});
