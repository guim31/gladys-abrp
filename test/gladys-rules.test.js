// -----------------------------------------------------------------------------
// Conformity with the Gladys core, on every device the integration publishes:
// three cars, in the four languages.
//
// The table (test/fixtures/gladys-feature-table.json) is extracted from the
// core code: a category/type couple missing there shows as "undefined" or
// without icon in Gladys, a poll frequency outside its list is a 400 on
// discovery, a feature without min/max is a 422 on "Add to Gladys".
// Do not loosen this test to make it pass: fix the integration.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { BASE_CONFIG, TOKENS, createWorld } from './helpers/world.js';

const table = JSON.parse(
  await readFile(new URL('./fixtures/gladys-feature-table.json', import.meta.url), 'utf8'),
);

async function discover(language) {
  const world = await createWorld({
    config: {
      ...BASE_CONFIG,
      car2_name: '',
      car2_token: TOKENS[1],
      car3_name: 'Zoé de Camille',
      car3_token: 'another-token',
      language,
    },
  });
  await world.close();
  return world.fake.discoveredDevices;
}

for (const language of ['en', 'fr', 'de', 'es']) {
  test(`every published device follows the Gladys rules (${language})`, async () => {
    const devices = await discover(language);
    assert.equal(devices.length, 3);
    assert.equal(new Set(devices.map((d) => d.external_id)).size, devices.length);

    for (const device of devices) {
      const where = device.name;
      if (device.poll_frequency === undefined) {
        assert.notEqual(device.should_poll, true, `${where}: should_poll without poll_frequency`);
      } else {
        assert.equal(device.should_poll, true, `${where}: poll_frequency without should_poll`);
        assert.ok(table.poll_frequencies_ms.includes(device.poll_frequency));
      }

      assert.ok(device.features.length > 0, `${where}: no feature`);
      const externalIds = new Set();
      const names = new Set();
      for (const feature of device.features) {
        const at = `${where} / ${feature.name}`;
        const pair = table.pairs[`${feature.category}/${feature.type}`];
        assert.ok(pair, `${at}: ${feature.category}/${feature.type} is not a couple Gladys knows`);
        assert.ok(pair.label_en && pair.label_fr && pair.icon, `${at}: couple without label`);
        assert.equal(typeof feature.min, 'number', `${at}: min must be a number`);
        assert.equal(typeof feature.max, 'number', `${at}: max must be a number`);
        assert.ok(Number.isFinite(feature.min) && Number.isFinite(feature.max), `${at}: finite`);
        assert.ok(feature.min <= feature.max, `${at}: min > max`);
        assert.equal(typeof feature.read_only, 'boolean', `${at}: read_only`);
        assert.equal(typeof feature.has_feedback, 'boolean', `${at}: has_feedback`);
        if (feature.unit !== undefined) {
          assert.ok(table.units.includes(feature.unit), `${at}: unknown unit ${feature.unit}`);
          const allowed = table.units_by_category[feature.category];
          if (allowed) {
            assert.ok(allowed.includes(feature.unit), `${at}: ${feature.unit}`);
          }
        }
        assert.ok(!externalIds.has(feature.external_id), `${at}: duplicate external_id`);
        externalIds.add(feature.external_id);
        assert.ok(!names.has(feature.name), `${at}: duplicate feature name on the device`);
        names.add(feature.name);
        assert.ok(feature.name.length <= 40, `${at}: name too long`);
      }
    }
  });
}

test('feature external ids are frozen', async () => {
  const [device] = await discover('en');
  assert.equal(device.external_id, 'ext:test-integration:car:1');
  assert.deepEqual(
    device.features.map((f) => f.external_id),
    ['soc', 'sent_ok', 'last_sent', 'last_error'].map((k) => `ext:test-integration:car:1:${k}`),
  );
  assert.equal(JSON.stringify(device).includes(TOKENS[0]), false, 'no token in the device');
});
