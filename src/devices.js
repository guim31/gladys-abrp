// -----------------------------------------------------------------------------
// One Gladys device per car of the configuration: what the integration last
// sent to ABRP, and whether it worked. Every feature is read-only: the values
// of the car come in through the scene action (src/scenes.js).
//
// External ids: `car:<slot>` (slot 1 to 3 of the configuration). The token
// is a secret, it never appears in an id. Feature keys are frozen.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as C,
  DEVICE_FEATURE_TYPES as T,
  DEVICE_FEATURE_UNITS as U,
} from '@gladysassistant/integration-sdk';
import { FEATURE_NAMES, carName, pick } from './texts.js';

export const DEVICE_TYPE = 'car';

export const FEATURES = {
  soc: {
    category: C.ELECTRICAL_VEHICLE_BATTERY,
    type: T.ELECTRICAL_VEHICLE_BATTERY.BATTERY_LEVEL,
    unit: U.PERCENT,
    min: 0,
    max: 100,
  },
  sent_ok: { category: C.INPUT, type: T.INPUT.BINARY, min: 0, max: 1 },
  last_sent: { category: C.TEXT, type: T.TEXT.TEXT, min: 0, max: 0 },
  last_error: { category: C.TEXT, type: T.TEXT.TEXT, min: 0, max: 0 },
};

export const carIds = (gladys, slot) => gladys.externalIds(DEVICE_TYPE, String(slot));

/** The slot of a device external id, null for another id. */
export function slotOf(gladys, externalId) {
  const match = /^car:(\d+)$/.exec(String(externalId).slice(gladys.externalId('').length));
  return match ? Number(match[1]) : null;
}

/**
 * @param {object} gladys the SDK client (for the ids)
 * @param {{ slot: number, name: string }} car
 * @param {string} language
 */
export function buildDevice(gladys, car, language) {
  const ids = carIds(gladys, car.slot);
  return {
    name: car.name || carName(car.slot, language),
    external_id: ids.device,
    // The integration pushes its states itself; nothing to poll.
    should_poll: false,
    features: Object.entries(FEATURES).map(([key, feature]) => ({
      name: pick(FEATURE_NAMES[key], language),
      external_id: ids.feature(key),
      read_only: true,
      has_feedback: false,
      keep_history: key === 'soc',
      ...feature,
    })),
  };
}
