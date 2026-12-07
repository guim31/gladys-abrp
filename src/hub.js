// -----------------------------------------------------------------------------
// The integration's state: the cars of the configuration, their last values,
// the sends to ABRP (src/telemetry.js decides when), the devices and their
// states, the scene trigger and what the widget shows.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { ERROR_KINDS, createClient } from './abrp/client.js';
import { buildDevice, carIds, slotOf } from './devices.js';
import { createIssueLog } from './logs.js';
import { createStore } from './store.js';
import { TLM_KEYS, nextSend, parseFields } from './telemetry.js';
import {
  ACTION_TEXT,
  ActionFailure,
  CONNECTION_TEXT,
  FIELD_LABELS,
  STATE_TEXT,
  carName,
  describeError,
  formatDate,
  formatTime,
  pick,
  withList,
} from './texts.js';

const logger = createLogger({ name: 'abrp' });

export const WIDGET_KEY = 'cars';
export const TRIGGERS = { SEND_FAILED: 'send_failed' };

// Re-send unchanged states this often, so Gladys never shows "no recent value".
export const HEARTBEAT_MS = 12 * 3600_000;
const HEARTBEAT_CHECK_MS = 3600_000;

// Values received longer ago than this are not kept across a restart: an old
// position must not reach ABRP as the current one.
export const RESTORE_MAX_AGE_MS = 30 * 60_000;

// Errors worth a retry on their own: the others wait for new values.
const TRANSIENT = [ERROR_KINDS.RATE_LIMIT, ERROR_KINDS.UNREACHABLE];

const defaultTimers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (handle) => clearInterval(handle),
};

export class AbrpHub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the fake one)
   * @param {object} [options.client] ABRP client (src/abrp/client.js)
   * @param {() => number} [options.now]
   * @param {object} [options.timers] setTimeout/clearTimeout/setInterval/clearInterval
   * @param {string} [options.timeZone] time zone of the dates shown (TZ of Gladys)
   * @param {string|null} [options.dataDir] where to keep the state, null: memory only
   */
  constructor({ gladys, client, now = Date.now, timers, timeZone, dataDir = '/data' }) {
    this.gladys = gladys;
    this.client = client ?? createClient({ now });
    this.now = now;
    this.timers = timers ?? defaultTimers;
    this.timeZone = timeZone ?? process.env.TZ ?? undefined;
    this.store = createStore(dataDir);
    this.issues = createIssueLog(logger);
    this.config = null;
    /** @type {Map<number, object>} slot → car state */
    this.cars = new Map();
    this.heartbeat = null;
    this.stopped = false;
  }

  // --- Lifecycle ---------------------------------------------------------------

  async start(config) {
    const saved = await this.store.load();
    this.apply(config, saved);
    await this.publishDevices();
    await this.publishConnection();
    await this.publishAllStates();
    this.heartbeat = this.timers.setInterval(() => {
      this.publishAllStates().catch((err) => logger.debug('Heartbeat failed', err));
    }, HEARTBEAT_CHECK_MS);
    logger.info(`ABRP: ${this.cars.size} car(s) configured`);
  }

  /** Gladys came back: it may have lost the discovered devices and states. */
  async resync(config) {
    this.apply(config);
    this.gladys.forgetPublishedStates();
    await this.publishDevices();
    await this.publishConnection();
    await this.publishAllStates();
  }

  async reconfigure(config) {
    this.apply(config);
    await this.publishDevices();
    await this.publishConnection();
    await this.publishAllStates();
    await this.persist();
    this.refreshWidget();
    logger.info(`Configuration updated: ${this.cars.size} car(s)`);
  }

  stop() {
    this.stopped = true;
    if (this.heartbeat) {
      this.timers.clearInterval(this.heartbeat);
      this.heartbeat = null;
    }
    for (const car of this.cars.values()) {
      this.cancelTimer(car);
    }
    return Promise.resolve();
  }

  /** Takes a new configuration, keeping the state of the cars still there. */
  apply(config, saved = null) {
    this.config = config;
    const next = new Map();
    for (const { slot, name, token } of config.cars) {
      const car = this.cars.get(slot) ?? this.restore(slot, saved?.[slot]);
      if (car.token && car.token !== token) {
        // Another ABRP vehicle: what was sent for the old one says nothing.
        car.sent = null;
        car.attemptAt = 0;
        car.blockedUntil = 0;
      }
      car.name = name;
      car.token = token;
      next.set(slot, car);
    }
    for (const [slot, car] of this.cars) {
      if (!next.has(slot)) {
        this.cancelTimer(car);
      }
    }
    this.cars = next;
  }

  restore(slot, saved) {
    const car = {
      slot,
      name: '',
      token: '',
      latest: {},
      receivedAt: 0,
      sent: null,
      attemptAt: 0,
      blockedUntil: 0,
      successAt: 0,
      status: null,
      error: null,
      timer: null,
      queue: Promise.resolve(),
    };
    if (saved && typeof saved === 'object') {
      if (typeof saved.successAt === 'number') {
        car.successAt = saved.successAt;
      }
      if (saved.error && typeof saved.error.kind === 'string') {
        car.error = {
          kind: saved.error.kind,
          detail: String(saved.error.detail ?? ''),
          at: Number(saved.error.at) || 0,
        };
      }
      if (saved.status === 'ok' || Object.values(ERROR_KINDS).includes(saved.status)) {
        car.status = saved.status;
      }
      const fresh = this.now() - Number(saved.receivedAt) < RESTORE_MAX_AGE_MS;
      if (fresh && saved.latest && typeof saved.latest === 'object') {
        for (const key of TLM_KEYS) {
          if (saved.latest[key] !== undefined) {
            car.latest[key] = saved.latest[key];
          }
        }
        car.receivedAt = Number(saved.receivedAt);
        car.sent = saved.sent && typeof saved.sent === 'object' ? saved.sent : null;
      }
    }
    return car;
  }

  async persist() {
    const data = {};
    for (const [slot, car] of this.cars) {
      data[slot] = {
        latest: car.latest,
        receivedAt: car.receivedAt,
        sent: car.sent,
        successAt: car.successAt,
        status: car.status,
        error: car.error,
      };
    }
    try {
      await this.store.save(data);
    } catch (err) {
      this.issues.fail(
        'store',
        'warn',
        'Cannot write /data, the state will not survive a restart',
        err,
      );
      return;
    }
    this.issues.ok('store', 'The state is written to /data again');
  }

  // --- Gladys side -------------------------------------------------------------

  get language() {
    return this.config?.language ?? 'fr';
  }

  async publishDevices() {
    const devices = [...this.cars.values()].map((car) =>
      buildDevice(this.gladys, car, this.language),
    );
    await this.gladys.publishDiscoveredDevices(devices);
  }

  async publishConnection() {
    const { apiKey, apiKeyInvalid, cars } = this.config;
    let problem = null;
    if (apiKeyInvalid) {
      problem = CONNECTION_TEXT.invalidKey;
    } else if (!apiKey) {
      problem = CONNECTION_TEXT.noKey;
    } else if (cars.length === 0) {
      problem = CONNECTION_TEXT.noCar;
    }
    if (problem) {
      await this.gladys.setConnectionStatus(false, problem);
      return;
    }
    const refused = [...this.cars.values()].find((car) => car.status === ERROR_KINDS.API_KEY);
    if (refused) {
      await this.gladys.setConnectionStatus(false, {
        en: describeError(refused.error, 'en'),
        fr: describeError(refused.error, 'fr'),
        de: describeError(refused.error, 'de'),
        es: describeError(refused.error, 'es'),
      });
      return;
    }
    await this.gladys.setConnectionStatus(true);
  }

  /** The device of a car, as the user created it in Gladys (undefined when not added). */
  createdDevice(car) {
    const id = carIds(this.gladys, car.slot).device;
    return this.gladys.devices.find((device) => device.external_id === id);
  }

  /** The name the user gave the car in Gladys, else the configured one. */
  displayName(car) {
    return this.createdDevice(car)?.name || car.name || carName(car.slot, this.language);
  }

  statesOf(car) {
    const ids = carIds(this.gladys, car.slot);
    const language = this.language;
    const states = [
      {
        device_feature_external_id: ids.feature('last_sent'),
        text: car.successAt
          ? formatDate(car.successAt, language, this.timeZone)
          : pick(STATE_TEXT.never, language),
      },
      {
        device_feature_external_id: ids.feature('last_error'),
        text: car.error
          ? `${formatTime(car.error.at, language, this.timeZone)} ${describeError(car.error, language)}`
          : pick(STATE_TEXT.none, language),
      },
    ];
    if (car.sent?.soc !== undefined) {
      states.push({ device_feature_external_id: ids.feature('soc'), state: car.sent.soc });
    }
    if (car.status) {
      states.push({
        device_feature_external_id: ids.feature('sent_ok'),
        state: car.status === 'ok' ? 1 : 0,
      });
    }
    return states;
  }

  /** States of the cars added in Gladys: only what changed. */
  async publishAllStates() {
    for (const car of this.cars.values()) {
      await this.publishCar(car);
    }
  }

  /**
   * The states of a car added in Gladys, only what changed; everything again
   * once every 12 hours, so Gladys never shows "no recent value".
   */
  async publishCar(car) {
    const device = this.createdDevice(car);
    if (!device) {
      return;
    }
    const full = this.now() - (car.publishedAt ?? 0) >= HEARTBEAT_MS;
    if (full) {
      this.gladys.forgetPublishedStates(device.external_id);
    }
    try {
      await this.gladys.publishChangedStates(this.statesOf(car));
      if (full) {
        car.publishedAt = this.now();
      }
      this.issues.ok('publish', 'States reach Gladys again');
    } catch (err) {
      this.issues.fail('publish', 'warn', 'Cannot publish the states to Gladys', err);
    }
  }

  /** A device was added (or updated): its states were dropped until now. */
  async onDeviceCreated(device) {
    const slot = slotOf(this.gladys, device.external_id);
    const car = this.cars.get(slot);
    if (car) {
      car.publishedAt = 0;
      await this.publishCar(car);
    }
    this.refreshWidget();
  }

  onDeviceDeleted() {
    this.refreshWidget();
  }

  refreshWidget() {
    try {
      this.gladys.requestWidgetRefresh(WIDGET_KEY);
    } catch (err) {
      logger.debug('Widget refresh not sent', err);
    }
  }

  // --- Scene actions -------------------------------------------------------------

  carOf(externalId) {
    const car = this.cars.get(slotOf(this.gladys, externalId));
    if (!car) {
      throw new ActionFailure(ACTION_TEXT.unknownCar);
    }
    if (!this.config.apiKey) {
      throw new ActionFailure(ACTION_TEXT.noKey);
    }
    return car;
  }

  /** Runs `fn` after the previous operation on the same car. */
  serial(car, fn) {
    const run = car.queue.then(fn, fn);
    car.queue = run.catch(() => {});
    return run;
  }

  /**
   * "Send car data to ABRP": merges the values, then sends now, later or not
   * at all (src/telemetry.js). Resolves { sent } — true when ABRP got a data
   * point now; throws when that send failed.
   */
  update(fields = {}) {
    const car = this.carOf(fields.car);
    const { values, invalid } = parseFields(fields, this.config);
    if (invalid.length) {
      throw new ActionFailure(
        withList(
          ACTION_TEXT.invalid,
          invalid.map((key) => FIELD_LABELS[key]),
        ),
      );
    }
    return this.serial(car, async () => {
      Object.assign(car.latest, values);
      if (Object.keys(values).length) {
        car.receivedAt = this.now();
      }
      if (car.latest.soc === undefined) {
        throw new ActionFailure(ACTION_TEXT.noSoc);
      }
      const due = nextSend(car);
      if (!due) {
        logger.debug(`${this.logName(car)}: nothing new to send`);
        return { sent: false };
      }
      if (due.at > this.now()) {
        this.schedule(car, due.at);
        return { sent: false };
      }
      const error = await this.send(car, due.point);
      if (error) {
        throw new ActionFailure(withList(ACTION_TEXT.sendFailed, [this.errorText(error)]));
      }
      return { sent: true };
    });
  }

  /** "Get the next charge from ABRP": the SoC the next charge of the plan should reach. */
  async nextCharge(fields = {}) {
    const car = this.carOf(fields.car);
    let value;
    try {
      value = await this.client.getNextCharge(this.config.apiKey, car.token);
    } catch (err) {
      throw new ActionFailure(
        withList(ACTION_TEXT.sendFailed, [this.errorText(this.toError(err))]),
      );
    }
    if (value === null) {
      throw new ActionFailure(ACTION_TEXT.noPlan);
    }
    logger.info(`${this.logName(car)}: next charge to ${value} %`);
    return { next_charge: value };
  }

  /** "Test the connection": the key and every token, without sending data. */
  async testConnection() {
    if (this.config.apiKeyInvalid) {
      throw new ActionFailure(CONNECTION_TEXT.invalidKey);
    }
    if (!this.config.apiKey) {
      throw new ActionFailure(CONNECTION_TEXT.noKey);
    }
    if (this.cars.size === 0) {
      throw new ActionFailure(CONNECTION_TEXT.noCar);
    }
    const ok = [];
    const failed = [];
    for (const car of this.cars.values()) {
      try {
        await this.client.getNextCharge(this.config.apiKey, car.token);
        ok.push(this.displayName(car));
      } catch (err) {
        const error = this.toError(err);
        failed.push(this.errorText(error, this.displayName(car)));
        if (error.kind === ERROR_KINDS.API_KEY) {
          break;
        }
      }
    }
    logger.info(`Connection test: ${ok.length} car(s) accepted, ${failed.length} refused`);
    if (failed.length) {
      throw new ActionFailure(withList(ACTION_TEXT.testFailed, failed));
    }
    return withList(ACTION_TEXT.testOk, ok);
  }

  // --- Sending -------------------------------------------------------------------

  logName(car) {
    return `Car ${car.slot}`;
  }

  toError(err) {
    if (err?.kind) {
      return {
        kind: err.kind,
        detail: err.detail ?? '',
        at: this.now(),
        retryAfterMs: err.retryAfterMs,
      };
    }
    logger.error('Unexpected error while calling ABRP', err);
    return { kind: ERROR_KINDS.UNREACHABLE, detail: '', at: this.now() };
  }

  /** An error as a multi-language text, prefixed with the car name if given. */
  errorText(error, name) {
    const result = {};
    for (const language of ['en', 'fr', 'de', 'es']) {
      const text = describeError(error, language);
      result[language] = name ? `${name} (${text})` : text;
    }
    return result;
  }

  cancelTimer(car) {
    if (car.timer) {
      this.timers.clearTimeout(car.timer.handle);
      car.timer = null;
    }
  }

  schedule(car, at) {
    if (this.stopped || (car.timer && car.timer.at <= at)) {
      return;
    }
    this.cancelTimer(car);
    const handle = this.timers.setTimeout(
      () => {
        car.timer = null;
        this.serial(car, () => this.sendIfDue(car)).catch((err) =>
          logger.error('Scheduled send failed', err),
        );
      },
      Math.max(at - this.now(), 0),
    );
    car.timer = { at, handle };
  }

  async sendIfDue(car) {
    if (this.stopped || this.cars.get(car.slot) !== car) {
      return;
    }
    const due = nextSend(car);
    if (!due) {
      return;
    }
    if (due.at > this.now()) {
      this.schedule(car, due.at);
      return;
    }
    await this.send(car, due.point);
  }

  /**
   * One request to ABRP; updates the car, its states, the trigger and the logs.
   * @returns {Promise<object|null>} the error, null on success
   */
  async send(car, point) {
    this.cancelTimer(car);
    const now = this.now();
    car.attemptAt = now;
    const tlm = { utc: Math.floor(now / 1000), ...point };
    let error = null;
    try {
      await this.client.send(this.config.apiKey, car.token, tlm);
    } catch (err) {
      error = this.toError(err);
    }
    const previous = car.status;
    if (error) {
      car.status = error.kind;
      car.error = { kind: error.kind, detail: error.detail, at: error.at };
      if (error.kind === ERROR_KINDS.RATE_LIMIT) {
        car.blockedUntil = now + error.retryAfterMs;
      }
      this.issues.fail(
        `send:${car.slot}`,
        'warn',
        `${this.logName(car)}: ABRP refused the data (${error.kind}${error.detail ? `: ${error.detail}` : ''})`,
      );
      if (previous !== error.kind) {
        await this.fireFailure(car, error);
      }
      if (TRANSIENT.includes(error.kind)) {
        const due = nextSend(car);
        if (due) {
          this.schedule(car, due.at);
        }
      }
    } else {
      car.status = 'ok';
      car.sent = point;
      car.successAt = now;
      this.issues.ok(`send:${car.slot}`, `${this.logName(car)}: ABRP accepts the data again`);
      logger.debug(`${this.logName(car)}: sent soc=${point.soc}`);
    }
    if (
      previous !== car.status &&
      (previous === ERROR_KINDS.API_KEY || car.status === ERROR_KINDS.API_KEY)
    ) {
      await this.publishConnection().catch((err) => logger.debug('Status not sent', err));
    }
    await this.publishCar(car);
    await this.persist();
    this.refreshWidget();
    return error;
  }

  async fireFailure(car, error) {
    try {
      await this.gladys.publishSceneEvent(TRIGGERS.SEND_FAILED, {
        car: carIds(this.gladys, car.slot).device,
        car_name: this.displayName(car),
        kind: error.kind,
        error: describeError(error, this.language),
      });
    } catch (err) {
      logger.warn('Scene trigger not sent', err);
    }
  }
}
