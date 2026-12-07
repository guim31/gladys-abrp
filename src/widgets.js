// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): `cars`.
//
// The use case: before leaving, a glance tells whether ABRP has the real state
// of charge of the car, and since when — or why it does not (token refused,
// ABRP down), something a device tile does not say.
//
//   - one live tile per car: the state of charge last accepted by ABRP, bound
//     to the device feature (follows the states without a refresh);
//   - one status row per car: the time of the last send, or the error.
// A car chosen in the settings narrows the widget to it.
//
// Budget (8 components, 2 texts): at most 3 tiles and 1 status list. Each
// block can be hidden in the settings (`hide`).
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { carIds, slotOf } from './devices.js';
import { WIDGET_KEY } from './hub.js';
import { ERROR_TEXT, formatShort, pick } from './texts.js';

export const TEXT = {
  noConfig: {
    en: 'No car yet: enter the ABRP API key and the token of a car in the configuration.',
    fr: "Aucune voiture pour l'instant : saisissez la clé d'API ABRP et le jeton d'une voiture dans la configuration.",
    de: 'Noch kein Auto: Gib den ABRP-API-Schlüssel und das Token eines Autos in der Konfiguration ein.',
    es: 'Aún no hay ningún coche: introduzca la clave API de ABRP y el token de un coche en la configuración.',
  },
  notAdded: {
    en: 'Add the car from the Discover tab of the integration first.',
    fr: "Ajoutez d'abord la voiture depuis l'onglet Découverte de l'intégration.",
    de: 'Füge das Auto zuerst im Tab „Entdecken“ der Integration hinzu.',
    es: 'Añada primero el coche desde la pestaña Descubrir de la integración.',
  },
  soc: { en: 'SoC in ABRP', fr: 'SoC dans ABRP', de: 'SoC in ABRP', es: 'SoC en ABRP' },
  waiting: {
    en: 'Waiting for a scene',
    fr: 'En attente d’une scène',
    de: 'Wartet auf eine Szene',
    es: 'Esperando una escena',
  },
};

const text = (key, language) => pick(TEXT[key], language);

function statusRow(hub, car, language) {
  const label = hub.displayName(car).slice(0, 40);
  if (car.status && car.status !== 'ok') {
    return {
      label,
      value: pick(ERROR_TEXT[car.status] ?? ERROR_TEXT.rejected, language).slice(0, 40),
      color: WIDGET_COLORS.DANGER,
    };
  }
  if (car.successAt) {
    return {
      label,
      value:
        `${car.sent?.soc ?? '?'} % · ${formatShort(car.successAt, hub.now(), language, hub.timeZone)}`.slice(
          0,
          40,
        ),
      color: WIDGET_COLORS.SUCCESS,
    };
  }
  return { label, value: text('waiting', language), color: WIDGET_COLORS.NEUTRAL };
}

export const WIDGETS = {
  [WIDGET_KEY]: {
    async get(hub, { settings = {}, language = 'en' } = {}) {
      let cars = [...hub.cars.values()].filter((car) => hub.createdDevice(car));
      if (!hub.config?.apiKey || hub.cars.size === 0) {
        return {
          ttl_seconds: 300,
          components: [{ type: 'text', text: text('noConfig', language) }],
        };
      }
      if (settings.device) {
        const slot = slotOf(hub.gladys, settings.device);
        cars = cars.filter((car) => car.slot === slot);
      }
      if (cars.length === 0) {
        return {
          ttl_seconds: 60,
          components: [{ type: 'text', text: text('notAdded', language) }],
        };
      }
      // Blocks the user chose to hide; never both (an empty widget says nothing).
      const hidden = Array.isArray(settings.hide) ? settings.hide : [];
      const showTiles = !hidden.includes('tiles');
      const showStatus = !hidden.includes('status') || !showTiles;
      const tiles = cars.slice(0, 3).map((car) => ({
        type: 'value',
        label: (cars.length === 1 ? text('soc', language) : hub.displayName(car)).slice(0, 24),
        device_feature: carIds(hub.gladys, car.slot).feature('soc'),
        icon: 'battery-charging',
      }));
      const components = showTiles ? tiles : [];
      if (showStatus) {
        components.push({
          type: 'status',
          items: cars.map((car) => statusRow(hub, car, language)),
        });
      }
      return { ttl_seconds: 60, components };
    },
  },
};
