// -----------------------------------------------------------------------------
// The `cars` widget: content within the core budget, bound to the published
// features, the Gladys name of the car, the error in red.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { WIDGET_KEY } from '../src/hub.js';
import {
  BASE_CONFIG,
  TOKENS,
  carId,
  createDevices,
  createWorld,
  featureId,
  sendData,
} from './helpers/world.js';

async function content(w, settings = {}, language = 'en') {
  const ack = await w.fake.widgetGet(WIDGET_KEY, { settings, language });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  const result = ack.data.content ?? ack.data;
  validateWidgetContent(result);
  return result;
}

const published = (w) =>
  new Set(w.fake.discoveredDevices.flatMap((d) => d.features.map((f) => f.external_id)));

test('two cars: live SoC tiles, one status row each', async (t) => {
  const w = await createWorld({
    config: { ...BASE_CONFIG, car2_token: 'wrong-token', car2_name: 'Zoé' },
  });
  t.after(() => w.close());
  await createDevices(w);
  // The user renamed the first car in Gladys.
  const device = w.gladys.devices.find((d) => d.external_id === carId(w));
  await w.fake.deviceUpdated({ ...device, name: 'Tesla de Camille' });
  await sendData(w, { soc: '72' });
  await sendData(w, { soc: '40' }, 2);
  const result = await content(w);
  const tiles = result.components.filter((c) => c.type === 'value');
  assert.deepEqual(
    tiles.map((c) => [c.label, c.device_feature]),
    [
      ['Tesla de Camille', featureId(w, 'soc', 1)],
      ['Zoé', featureId(w, 'soc', 2)],
    ],
  );
  for (const tile of tiles) {
    assert.ok(published(w).has(tile.device_feature));
  }
  const [status] = result.components.filter((c) => c.type === 'status');
  assert.deepEqual(status.items, [
    { label: 'Tesla de Camille', value: '72 % · 10:00', color: 'success' },
    { label: 'Zoé', value: 'Car token refused by ABRP', color: 'danger' },
  ]);
});

test('one car chosen; a car not added; no configuration', async (t) => {
  const w = await createWorld({ config: { ...BASE_CONFIG, car2_token: TOKENS[1] } });
  t.after(() => w.close());
  let result = await content(w, {}, 'fr');
  assert.match(result.components[0].text, /onglet Découverte/);
  await createDevices(w);
  result = await content(w, { device: carId(w, 2) }, 'de');
  assert.deepEqual(
    result.components.map((c) => c.type),
    ['value', 'status'],
  );
  assert.equal(result.components[0].label, 'SoC in ABRP');
  assert.equal(result.components[1].items[0].value, 'Wartet auf eine Szene');

  const empty = await createWorld({ config: {} });
  t.after(() => empty.close());
  result = await content(empty, {}, 'es');
  assert.match(result.components[0].text, /clave API de ABRP/);
});

test('blocks can be hidden, never both; an old send shows its day', async (t) => {
  const w = await createWorld();
  t.after(() => w.close());
  await createDevices(w);
  await sendData(w, { soc: '55' });
  await w.advance(26 * 3600_000);
  let result = await content(w, { hide: ['tiles'] });
  assert.deepEqual(
    result.components.map((c) => c.type),
    ['status'],
  );
  assert.equal(result.components[0].items[0].value, '55 % · 07/12 10:00');
  result = await content(w, { hide: ['status'] });
  assert.deepEqual(
    result.components.map((c) => c.type),
    ['value'],
  );
  result = await content(w, { hide: ['tiles', 'status'] });
  assert.deepEqual(
    result.components.map((c) => c.type),
    ['status'],
  );
});
