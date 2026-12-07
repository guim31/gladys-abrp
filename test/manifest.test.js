// -----------------------------------------------------------------------------
// Consistency checks between `gladys-assistant-integration.json` and the code.
// The manifest is validated by the store indexer, but nothing there can know
// which handlers the code actually registers — these tests keep both in sync.
// (Adapted from guim31/gladys-emoncms.)
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DEFAULT_CONFIG, LANGUAGES, POWER_UNITS, UNIT_SYSTEMS } from '../src/config.js';
import { ERROR_KINDS } from '../src/abrp/client.js';
import { TRIGGERS, WIDGET_KEY } from '../src/hub.js';
import { SCENE_ACTIONS } from '../src/scenes.js';
import { WIDGETS } from '../src/widgets.js';
import { FIELD_LABELS } from '../src/texts.js';
import { BASE_CONFIG, carId, createDevices, createWorld, sendData } from './helpers/world.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

const allFields = [
  ...(manifest.config_schema ?? []),
  ...[
    ...(manifest.actions ?? []),
    ...(manifest.scene_triggers ?? []),
    ...(manifest.scene_actions ?? []),
  ].flatMap((item) => item.fields ?? []),
  ...(manifest.widgets ?? []).flatMap((widget) => widget.settings ?? []),
];

const CAPABILITY_FIELDS = ['scene_triggers', 'scene_actions', 'widgets'];
const keysOf = (list) => (list ?? []).map((entry) => entry.key);

function minGladysVersion() {
  const match = manifest.gladys_version.match(/>=\s*(\d+)\.(\d+)\.(\d+)/);
  assert.ok(match, 'gladys_version must declare a minimum version');
  return match.slice(1).map(Number);
}

function isAtLeast(version, required) {
  for (let i = 0; i < required.length; i += 1) {
    if (version[i] !== required[i]) {
      return version[i] > required[i];
    }
  }
  return true;
}

async function world(t, options) {
  const w = await createWorld(options);
  t.after(() => w.close());
  await createDevices(w);
  return w;
}

test('identity: name, image, cover, cloud transport, vehicles category', () => {
  assert.equal(manifest.name, 'A Better Routeplanner');
  assert.equal(manifest.type, 'device');
  assert.match(manifest.docker_image, /^ghcr\.io\/guim31\/gladys-abrp:/);
  assert.equal(
    manifest.cover_image,
    'https://raw.githubusercontent.com/guim31/gladys-abrp/main/cover.png',
  );
  assert.deepEqual(manifest.transports, ['cloud']);
  assert.deepEqual(manifest.categories, ['vehicles']);
});

test('every manifest action has a handler', async (t) => {
  const w = await world(t);
  assert.deepEqual(keysOf(manifest.actions), ['test_connection']);
  const ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, true, JSON.stringify(ack.error));
});

test('categories, scene triggers, scene actions and widgets: Gladys >= 5.1.0', () => {
  assert.ok(manifest.categories.length >= 1 && manifest.categories.length <= 3);
  assert.deepEqual(
    CAPABILITY_FIELDS.filter((field) => manifest[field] !== undefined),
    CAPABILITY_FIELDS,
  );
  assert.ok(isAtLeast(minGladysVersion(), [5, 1, 0]));
});

test('every scene_actions key has a handler, and returns the declared outputs', async (t) => {
  assert.deepEqual(keysOf(manifest.scene_actions).sort(), Object.keys(SCENE_ACTIONS).sort());
  const w = await world(t);
  const fields = {
    send_car_data: { car: carId(w), soc: '50' },
    get_next_charge: { car: carId(w) },
  };
  for (const action of manifest.scene_actions) {
    const ack = await w.fake.sceneAction(action.key, fields[action.key]);
    assert.equal(ack.success, true, `${action.key}: ${JSON.stringify(ack.error)}`);
    assert.deepEqual(Object.keys(ack.data.outputs).sort(), keysOf(action.outputs).sort());
    for (const output of action.outputs) {
      assert.equal(typeof ack.data.outputs[output.key], output.type, `${action.key}.${output.key}`);
    }
  }
});

test('the fields of "Send car data" are the values the code reads, all optional strings', () => {
  const action = manifest.scene_actions.find((a) => a.key === 'send_car_data');
  assert.ok(action.fields.length <= 10, 'Gladys accepts 10 fields at most');
  const [car, ...values] = action.fields;
  assert.equal(car.key, 'car');
  assert.equal(car.source, 'devices');
  assert.equal(car.required, true);
  assert.deepEqual(keysOf(values).sort(), Object.keys(FIELD_LABELS).sort());
  for (const field of values) {
    // Only string fields receive the scene variables ({{…}}).
    assert.equal(field.type, 'string', field.key);
    assert.notEqual(field.required, true, field.key);
    assert.deepEqual(
      Object.values(field.label).map((label) => label.replace(/ \(.*\)$/, '')),
      Object.values(FIELD_LABELS[field.key]),
      `${field.key}: the error message names the field as the form does`,
    );
  }
});

test('the scene trigger: filters and variables are in the event data', async (t) => {
  assert.deepEqual(keysOf(manifest.scene_triggers), Object.values(TRIGGERS));
  const w = await world(t, { config: { ...BASE_CONFIG, car1_token: 'wrong' } });
  await sendData(w, { soc: '50' });
  const trigger = manifest.scene_triggers[0];
  const event = w.fake.sceneEvents.find((e) => e.key === trigger.key);
  assert.ok(event);
  for (const key of [...keysOf(trigger.fields), ...keysOf(trigger.variables)]) {
    assert.ok(key in event.data, `"${key}" is in the event data`);
  }
  for (const variable of trigger.variables) {
    assert.equal(typeof event.data[variable.key], variable.type, variable.key);
  }
  const kinds = trigger.fields.find((f) => f.key === 'kind').options.map((o) => o.value);
  assert.deepEqual(kinds.sort(), Object.values(ERROR_KINDS).sort());
});

test('every widgets key has a handler', async (t) => {
  assert.deepEqual(keysOf(manifest.widgets), [WIDGET_KEY]);
  assert.deepEqual(Object.keys(WIDGETS), [WIDGET_KEY]);
  const w = await world(t);
  for (const settings of [{}, { device: carId(w) }]) {
    const ack = await w.fake.widgetGet(WIDGET_KEY, { settings });
    assert.equal(ack.success, true, ack.error);
  }
});

test('config_schema defaults and options stay consistent with the code', () => {
  for (const field of manifest.config_schema) {
    if (field.default !== undefined) {
      assert.equal(DEFAULT_CONFIG[field.key], field.default, field.key);
    }
  }
  const options = (key) =>
    manifest.config_schema.find((f) => f.key === key).options.map((o) => o.value);
  assert.deepEqual(options('language'), LANGUAGES);
  assert.deepEqual(options('units'), UNIT_SYSTEMS);
  assert.deepEqual(options('power_unit'), POWER_UNITS);
  assert.deepEqual(
    Object.keys(DEFAULT_CONFIG).sort(),
    manifest.config_schema
      .filter((f) => f.type !== 'section')
      .map((f) => f.key)
      .sort(),
  );
  for (const field of manifest.config_schema.filter((f) => /api_key|token/.test(f.key))) {
    assert.equal(field.type, 'secret', `${field.key} is a secret field`);
    assert.equal(field.default, undefined, 'a secret field takes no default');
  }
});

test('section fields are purely presentational', () => {
  const sections = manifest.config_schema.filter((f) => f.type === 'section');
  assert.ok(sections.length > 0);
  for (const section of sections) {
    assert.equal(section.required, undefined);
    assert.equal(section.default, undefined);
    assert.equal(section.placeholder, undefined);
    assert.ok(!(section.key in DEFAULT_CONFIG));
    for (const link of section.links ?? []) {
      assert.match(link.url, /^https:\/\//);
    }
  }
});

test('dynamic selects declare a source, no static options and no default', () => {
  const dynamicSelects = allFields.filter((f) => f.source !== undefined);
  assert.ok(dynamicSelects.length > 0);
  for (const field of dynamicSelects) {
    assert.equal(field.source, 'devices');
    assert.equal(field.options, undefined);
    assert.equal(field.default, undefined);
  }
});

test('trigger filters are never boolean; actions have no secret nor required field', () => {
  for (const trigger of manifest.scene_triggers) {
    for (const field of trigger.fields ?? []) {
      assert.notEqual(field.type, 'boolean');
    }
  }
  for (const action of manifest.actions ?? []) {
    for (const field of action.fields ?? []) {
      assert.notEqual(field.type, 'secret');
      assert.notEqual(field.required, true);
    }
  }
});

test('the manifest version is the package version, and the image is tagged with it', () => {
  assert.equal(manifest.version, pkg.version);
  assert.ok(manifest.docker_image.endsWith(`:${manifest.version}`));
});

test('the catalog description holds 10 to 100 characters per language', () => {
  for (const [lang, text] of Object.entries(manifest.description)) {
    assert.ok(text.length >= 10 && text.length <= 100, `description.${lang}: ${text.length}`);
  }
});
