// -----------------------------------------------------------------------------
// Texts the integration sends to Gladys: connection status, device feature
// names and states, action messages, scene event variables. Four languages,
// the four of the Gladys interface; German says "du", Spanish "usted".
// test/i18n.test.js checks every table.
// -----------------------------------------------------------------------------

import { ERROR_KINDS } from './abrp/client.js';

export const LANGUAGE_FALLBACK = 'en';

/** The text of a multi-language object in `language`, English otherwise. */
export const pick = (texts, language) => texts[language] ?? texts[LANGUAGE_FALLBACK];

/** A failure shown in red: Gladys displays what a handler throws in red, what it returns in green. */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

export const INIT_FAILED = {
  en: 'Initialization failed, check the integration logs.',
  fr: "L'initialisation a échoué, consultez les logs de l'intégration.",
  de: 'Initialisierung fehlgeschlagen, sieh dir die Protokolle der Integration an.',
  es: 'La inicialización ha fallado, consulte los registros de la integración.',
};

export const CONNECTION_TEXT = {
  noKey: {
    en: 'Enter the ABRP API key in the configuration (see the documentation).',
    fr: "Saisissez la clé d'API ABRP dans la configuration (voir la documentation).",
    de: 'Gib den ABRP-API-Schlüssel in der Konfiguration ein (siehe Dokumentation).',
    es: 'Introduzca la clave API de ABRP en la configuración (consulte la documentación).',
  },
  invalidKey: {
    en: 'The API key holds spaces or is too long: check the copy.',
    fr: "La clé d'API contient des espaces ou est trop longue : vérifiez la copie.",
    de: 'Der API-Schlüssel enthält Leerzeichen oder ist zu lang: Prüfe die Kopie.',
    es: 'La clave API contiene espacios o es demasiado larga: revise la copia.',
  },
  noCar: {
    en: 'Enter the token of at least one car (ABRP app, Live data, Generic).',
    fr: "Saisissez le jeton d'au moins une voiture (appli ABRP, Données en direct, Generic).",
    de: 'Gib das Token mindestens eines Autos ein (ABRP-App, Live-Daten, Generic).',
    es: 'Introduzca el token de al menos un coche (app ABRP, Datos en vivo, Generic).',
  },
};

// One short explanation per error kind of the client (≤ 40 characters: it
// also fills a status row of the widget).
export const ERROR_TEXT = {
  [ERROR_KINDS.API_KEY]: {
    en: 'API key refused by ABRP',
    fr: "Clé d'API refusée par ABRP",
    de: 'API-Schlüssel von ABRP abgelehnt',
    es: 'Clave API rechazada por ABRP',
  },
  [ERROR_KINDS.TOKEN]: {
    en: 'Car token refused by ABRP',
    fr: 'Jeton de la voiture refusé par ABRP',
    de: 'Auto-Token von ABRP abgelehnt',
    es: 'Token del coche rechazado por ABRP',
  },
  [ERROR_KINDS.RATE_LIMIT]: {
    en: 'Too many requests, ABRP asks to wait',
    fr: 'Trop de requêtes : ABRP fait patienter',
    de: 'Zu viele Anfragen, ABRP bittet zu warten',
    es: 'Demasiadas peticiones, ABRP pide esperar',
  },
  [ERROR_KINDS.UNREACHABLE]: {
    en: 'ABRP does not answer',
    fr: 'ABRP ne répond pas',
    de: 'ABRP antwortet nicht',
    es: 'ABRP no responde',
  },
  [ERROR_KINDS.REJECTED]: {
    en: 'Data refused by ABRP',
    fr: 'Données refusées par ABRP',
    de: 'Daten von ABRP abgelehnt',
    es: 'Datos rechazados por ABRP',
  },
};

/** The error of a car, in words, with what ABRP said when it adds something. */
export function describeError(error, language) {
  const base = pick(ERROR_TEXT[error.kind] ?? ERROR_TEXT[ERROR_KINDS.REJECTED], language);
  const useful =
    error.detail &&
    ![ERROR_KINDS.RATE_LIMIT, ERROR_KINDS.UNREACHABLE].includes(error.kind) &&
    !/^HTTP \d+$/.test(error.detail);
  return useful ? `${base} (${error.detail})`.slice(0, 160) : base;
}

// Names of the device features: frozen at creation in Gladys.
export const FEATURE_NAMES = {
  soc: {
    en: 'State of charge sent',
    fr: 'Niveau de charge envoyé',
    de: 'Gesendeter Ladestand',
    es: 'Nivel de carga enviado',
  },
  sent_ok: {
    en: 'Last send succeeded',
    fr: 'Dernier envoi réussi',
    de: 'Letzter Versand erfolgreich',
    es: 'Último envío correcto',
  },
  last_sent: {
    en: 'Last send',
    fr: 'Dernier envoi',
    de: 'Letzter Versand',
    es: 'Último envío',
  },
  last_error: {
    en: 'Last error',
    fr: 'Dernière erreur',
    de: 'Letzter Fehler',
    es: 'Último error',
  },
};

export const STATE_TEXT = {
  never: { en: 'Never', fr: 'Jamais', de: 'Nie', es: 'Nunca' },
  none: { en: 'None', fr: 'Aucune', de: 'Keiner', es: 'Ninguno' },
};

/** Default name of a car without a name in the configuration. */
export const carName = (slot, language) =>
  `ABRP ${pick({ en: 'car', fr: 'voiture', de: 'Auto', es: 'coche' }, language)} ${slot}`;

export const ACTION_TEXT = {
  unknownCar: {
    en: 'This car is no longer in the configuration of the ABRP integration.',
    fr: "Cette voiture n'est plus dans la configuration de l'intégration ABRP.",
    de: 'Dieses Auto ist nicht mehr in der Konfiguration der ABRP-Integration.',
    es: 'Este coche ya no está en la configuración de la integración ABRP.',
  },
  noKey: CONNECTION_TEXT.noKey,
  noSoc: {
    en: 'No state of charge yet: fill in the SoC field (a scene variable) at least once.',
    fr: 'Aucun niveau de charge connu : remplissez le champ SoC (une variable de scène) au moins une fois.',
    de: 'Noch kein Ladestand: Fülle das Feld SoC (eine Szenenvariable) mindestens einmal aus.',
    es: 'Aún no hay nivel de carga: rellene el campo SoC (una variable de escena) al menos una vez.',
  },
  invalid: {
    en: 'Value not understood, check these fields:',
    fr: 'Valeur incomprise, vérifiez ces champs :',
    de: 'Wert nicht verstanden, prüfe diese Felder:',
    es: 'Valor no válido, revise estos campos:',
  },
  sendFailed: {
    en: 'Not sent to ABRP:',
    fr: 'Non envoyé à ABRP :',
    de: 'Nicht an ABRP gesendet:',
    es: 'No enviado a ABRP:',
  },
  noPlan: {
    en: 'ABRP has no next charge for this car: plan a route with a charging stop first.',
    fr: "ABRP n'a pas de prochaine recharge pour cette voiture : planifiez d'abord un trajet avec un arrêt de recharge.",
    de: 'ABRP hat keine nächste Ladung für dieses Auto: Plane zuerst eine Route mit Ladestopp.',
    es: 'ABRP no tiene próxima carga para este coche: planifique antes una ruta con una parada de carga.',
  },
  testOk: {
    en: 'ABRP accepts the API key and the token of:',
    fr: "ABRP accepte la clé d'API et le jeton de :",
    de: 'ABRP akzeptiert den API-Schlüssel und das Token von:',
    es: 'ABRP acepta la clave API y el token de:',
  },
  testFailed: {
    en: 'ABRP refused:',
    fr: 'ABRP a refusé :',
    de: 'ABRP hat abgelehnt:',
    es: 'ABRP ha rechazado:',
  },
};

/** Field names shown in the "check these fields" message (labels of the action). */
export const FIELD_LABELS = {
  soc: { en: 'SoC', fr: 'SoC', de: 'SoC', es: 'SoC' },
  power: { en: 'Power', fr: 'Puissance', de: 'Leistung', es: 'Potencia' },
  speed: { en: 'Speed', fr: 'Vitesse', de: 'Geschwindigkeit', es: 'Velocidad' },
  position: { en: 'Position', fr: 'Position', de: 'Position', es: 'Posición' },
  is_charging: { en: 'Charging', fr: 'En charge', de: 'Lädt', es: 'Cargando' },
  is_parked: { en: 'Parked', fr: 'Garée', de: 'Geparkt', es: 'Aparcado' },
  ext_temp: {
    en: 'Outside temperature',
    fr: 'Température extérieure',
    de: 'Außentemperatur',
    es: 'Temperatura exterior',
  },
  odometer: { en: 'Odometer', fr: 'Odomètre', de: 'Kilometerstand', es: 'Odómetro' },
  est_battery_range: {
    en: 'Estimated range',
    fr: 'Autonomie estimée',
    de: 'Geschätzte Reichweite',
    es: 'Autonomía estimada',
  },
};

/** "label: a, b" in every language. */
export function withList(head, items) {
  const result = {};
  for (const language of Object.keys(head)) {
    const separator = language === 'fr' ? ' ' : '';
    const list = items.map((item) => (typeof item === 'string' ? item : pick(item, language)));
    result[language] = `${head[language].replace(/ ?:$/, '')}${separator}: ${list.join(', ')}`;
  }
  return result;
}

/** A date for the "Last send" feature, in the language and time zone of Gladys. */
export function formatDate(ms, language, timeZone) {
  return new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : language, {
    dateStyle: 'short',
    timeStyle: 'medium',
    timeZone,
  }).format(new Date(ms));
}

/** A time of day (widget, error feature). */
export function formatTime(ms, language, timeZone) {
  return new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : language, {
    timeStyle: 'short',
    timeZone,
  }).format(new Date(ms));
}

/** The time of a send for the widget: the time only today, the day and the time otherwise. */
export function formatShort(ms, nowMs, language, timeZone) {
  const locale = language === 'en' ? 'en-GB' : language;
  const day = (value) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeZone }).format(new Date(value));
  const time = formatTime(ms, language, timeZone);
  if (day(ms) === day(nowMs)) {
    return time;
  }
  const date = new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: '2-digit',
    timeZone,
  }).format(new Date(ms));
  return `${date} ${time}`;
}
