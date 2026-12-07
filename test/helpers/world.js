// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys, the fake ABRP API (a real HTTP
// server on 127.0.0.1), a manual clock and manual timers, with the integration
// wired on top through registerHandlers. `world.advance(ms)` moves the clock
// and runs the timers that came due.
// -----------------------------------------------------------------------------

import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { createClient } from '../../src/abrp/client.js';
import { carIds } from '../../src/devices.js';
import { API_KEY, FakeAbrp, TOKENS } from './fakeAbrp.js';

// The integration logs every change; keep the test output readable.
process.env.LOG_LEVEL ??= 'silent';

// 2026-12-07T10:00:00Z
export const START = Date.UTC(2026, 11, 7, 10, 0, 0);

export function createClock(start = START) {
  const clock = {
    time: start,
    now: () => clock.time,
  };
  return clock;
}

export function createTimers(clock) {
  let next = 1;
  const pending = new Map();
  return {
    pending,
    setTimeout(fn, ms) {
      const id = next++;
      pending.set(id, { at: clock.time + ms, fn });
      return id;
    },
    clearTimeout(id) {
      pending.delete(id);
    },
    setInterval(fn, ms) {
      const id = next++;
      pending.set(id, { at: clock.time + ms, fn, every: ms });
      return id;
    },
    clearInterval(id) {
      pending.delete(id);
    },
  };
}

export const BASE_CONFIG = {
  api_key: API_KEY,
  car1_name: 'Model 3',
  car1_token: TOKENS[0],
  language: 'en',
};

export async function createWorld({
  config = BASE_CONFIG,
  devices = [],
  clock = createClock(),
  dataDir = null,
  connect = true,
  abrp,
} = {}) {
  const api = abrp ?? (await new FakeAbrp().start());
  const timers = createTimers(clock);
  const gladys = createFakeGladys({ config, devices });
  const app = registerHandlers(gladys, {
    client: createClient({ baseUrl: api.url, now: clock.now, timeoutMs: 2000 }),
    now: clock.now,
    timers,
    timeZone: 'UTC',
    dataDir,
  });
  if (connect) {
    await gladys.connect();
    await app.ready;
  }
  const world = {
    gladys,
    fake: gladys.fake,
    abrp: api,
    app,
    hub: app.hub,
    clock,
    timers,
    /** Moves the clock by `ms`, running every timer due on the way. */
    async advance(ms) {
      const end = clock.time + ms;
      for (;;) {
        const due = [...timers.pending.entries()]
          .filter(([, timer]) => timer.at <= end)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) {
          break;
        }
        const [id, timer] = due;
        clock.time = Math.max(clock.time, timer.at);
        if (timer.every) {
          timer.at += timer.every;
        } else {
          timers.pending.delete(id);
        }
        timer.fn();
        await world.idle();
      }
      clock.time = end;
      await world.idle();
    },
    /** Waits for the sends in progress. */
    async idle() {
      await Promise.all([...app.hub.cars.values()].map((car) => car.queue));
    },
    async close() {
      await app.stop();
      if (!abrp) {
        await api.close();
      }
    },
  };
  return world;
}

export const carId = (world, slot = 1) => carIds(world.gladys, slot).device;
export const featureId = (world, key, slot = 1) => carIds(world.gladys, slot).feature(key);

/** Add the discovered devices in Gladys, as the user would. */
export async function createDevices(world) {
  for (const device of world.fake.discoveredDevices) {
    await world.fake.deviceCreated(device);
  }
}

/** Runs the scene action "Send car data to ABRP" for car 1 (or `car`). */
export function sendData(world, fields, slot = 1) {
  return world.fake.sceneAction('send_car_data', { car: carId(world, slot), ...fields });
}

export { API_KEY, FakeAbrp, TOKENS };
