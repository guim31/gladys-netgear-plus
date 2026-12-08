// -----------------------------------------------------------------------------
// The hub: every switch of the configuration, read on a timer of the
// container (the interval chosen in the configuration), its states published
// to Gladys when they change, its scene events fired on transitions, and the
// PoE commands (only when "Allow PoE control" is ticked).
//
// Gladys never polls these devices (should_poll: false): Gladys 5.2 does not
// reliably poll external devices (GladysAssistant/Gladys#3198), and the scene
// events must fire even for a switch whose device was not added.
// (Structure adapted from guim31/gladys-fortinet.)
// -----------------------------------------------------------------------------

import { DEVICE_TRANSPORTS, createLogger } from '@gladysassistant/integration-sdk';
import {
  FEATURE_KEYS,
  MAX_RATE_MBPS,
  PORT_FEATURES,
  buildSwitchDevice,
  parseFeatureKey,
  portKey,
  switchIdOf,
  switchIds,
  switchName,
  switchPlatformId,
} from './devices.js';
import { SwitchClient } from './netgear/client.js';
import { ERROR_KINDS, NetgearError } from './netgear/errors.js';
import {
  ACTION_TEXT,
  ActionFailure,
  CONNECTION_TEXT,
  ERROR_TEXT,
  REPORT_TEXT,
  inEvery,
  pick,
} from './texts.js';

const logger = createLogger({ name: 'netgear-plus-hub' });

export const WIDGET_KEYS = Object.freeze({
  SWITCH: 'switch',
});

// Scene trigger keys (manifest `scene_triggers`): permanent once published.
export const TRIGGERS = Object.freeze({
  PORT_DOWN: 'port_down',
  UNREACHABLE: 'switch_unreachable',
  BACK: 'switch_back',
});

export const HUB_TIMINGS = {
  // A refused password is tried again this late, not at every reading: the
  // switch may lock its web interface after a few failed logins.
  authRetryMs: 5 * 60_000,
  // An unchanged value is published again this often, so Gladys never shows
  // it as "no recent value".
  heartbeatMs: 6 * 60 * 60_000,
  readTimeoutMs: 10_000,
};

const MAX_STATES_PER_REQUEST = 100;
// What this integration sends at most per minute: the core takes 300.
const STATES_PER_MINUTE = 240;
// A traffic rate is published again when it moves by 0.1 Mbit/s or 10 %.
const RATE_DEADBAND_MBPS = 0.1;
// Readings in a row without an answer before "switch unreachable" fires: one
// timeout under load is not an outage.
const UNREACHABLE_READINGS = 2;
// "Port down" events per switch and reading at most: a reboot of the switch
// in front of a whole floor never floods the scenes.
const MAX_PORT_EVENTS = 8;

const round = (value, decimals) => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

/** What a switch is known by: address, password and the language-free state. */
class SwitchState {
  constructor(target) {
    this.target = target; // { host, port, label, password }
    this.client = null;
    this.info = null; // identity and port list, kept across outages
    this.reading = null; // the last successful reading
    this.counters = null; // { at, ports: Map(port → { rx, tx }) }
    this.rates = new Map(); // port → { rx, tx } in Mbit/s
    this.links = new Map(); // port → link up, for "port down"
    this.quiet = new Map(); // port → time until which "port down" stays silent
    this.reachable = null;
    this.error = null;
    this.failures = 0;
    this.downSince = null;
    this.downFired = false;
    this.retryAfter = 0;
    this.everReached = false;
  }
}

const targetKey = (target) => `${target.label}\u0000${target.password}`;

export class NetgearHub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake Gladys)
   * @param {object} [options.seams] { request } network seam (tests)
   * @param {boolean} [options.timers] periodic timer (off in tests)
   * @param {object} [options.timings] HUB_TIMINGS overrides
   * @param {() => number} [options.now]
   */
  constructor({ gladys, seams = {}, timers = true, timings, now }) {
    this.gladys = gladys;
    this.seams = seams;
    this.timersEnabled = timers;
    this.timings = { ...HUB_TIMINGS, ...timings };
    this.now = now ?? (() => Date.now());
    this.config = null;
    /** @type {Map<string, SwitchState>} by address label */
    this.switches = new Map();
    /** Last value published per feature external id: { key, at }. */
    this.published = new Map();
    this.transports = new Map();
    this.connection = null;
    this.discoveryKey = null;
    this.pollTimer = null;
    this.polling = null;
    this.stopped = false;
    /** Problems already logged, by key: repeats go to debug. */
    this.warned = new Set();
  }

  // --- Logs ------------------------------------------------------------------
  // Info keeps the lifecycle only (switch connected, lost, back, a command). A
  // problem that repeats every reading is logged once, then at debug.

  problem(key, message, level = 'warn') {
    if (this.warned.has(key)) {
      logger.debug(message);
      return;
    }
    this.warned.add(key);
    logger[level](message);
  }

  resolved(key) {
    this.warned.delete(key);
  }

  // --- Lifecycle -------------------------------------------------------------

  async start(config) {
    await this.reconfigure(config);
  }

  /** Gladys reconnected (it restarted): send everything again. */
  async resync(config) {
    this.published.clear();
    this.transports.clear();
    this.connection = null;
    this.discoveryKey = null;
    await this.reconfigure(config);
  }

  async reconfigure(config) {
    await this.polling?.catch(() => {});
    const previous = this.config;
    this.config = config;
    const next = new Map();
    const kept = new Map([...this.switches.values()].map((s) => [targetKey(s.target), s]));
    for (const target of config.switches) {
      const known = kept.get(targetKey(target));
      if (known) {
        kept.delete(targetKey(target));
        next.set(target.label, known);
      } else {
        next.set(target.label, new SwitchState(target));
      }
    }
    // Switches removed (or whose password changed): close their session.
    await Promise.all([...kept.values()].map((s) => s.client?.logout().catch(() => {})));
    this.switches = next;
    if (
      previous &&
      (previous.language !== config.language || previous.allowPoeControl !== config.allowPoeControl)
    ) {
      this.discoveryKey = null;
    }
    try {
      await this.pollAll();
    } finally {
      // Whatever happened, the timer keeps reading.
      this.schedulePoll();
    }
  }

  async stop() {
    this.stopped = true;
    clearTimeout(this.pollTimer);
    await this.polling?.catch(() => {});
    await Promise.all([...this.switches.values()].map((s) => s.client?.logout().catch(() => {})));
  }

  configured() {
    return this.switches.size > 0;
  }

  schedulePoll() {
    clearTimeout(this.pollTimer);
    if (!this.timersEnabled || this.stopped || !this.configured()) {
      return;
    }
    this.pollTimer = setTimeout(async () => {
      try {
        await this.pollAll();
        this.resolved('poll');
      } catch (err) {
        this.problem('poll', `Reading failed: ${err.message}`, 'error');
      }
      this.schedulePoll();
    }, this.config.pollIntervalMs);
  }

  // --- Reading the switches ------------------------------------------------------

  /** One reading of every switch; concurrent calls share it. */
  pollAll() {
    this.polling ??= this.poll().finally(() => {
      this.polling = null;
    });
    return this.polling;
  }

  /** Gladys asks for a refresh (onPoll): a reading covers every switch. */
  async pollDevice() {
    if (!this.timersEnabled || !this.pollTimer) {
      await this.pollAll();
    }
  }

  async poll() {
    const widgetsBefore = this.widgetSignature();
    await Promise.all([...this.switches.values()].map((state) => this.pollSwitch(state)));
    await this.publishDevices();
    await this.publishStates();
    await this.publishTransports();
    await this.publishConnectionStatus();
    if (this.widgetSignature() !== widgetsBefore) {
      this.gladys.requestWidgetRefresh(WIDGET_KEYS.SWITCH);
    }
  }

  /** What the widget shows, to ask for a refresh only when it changes. */
  widgetSignature() {
    return JSON.stringify(
      [...this.switches.values()].map((s) => [
        s.reachable,
        s.error?.kind,
        (s.reading?.ports ?? []).map((p) => [p.link, p.speedMbps, p.poe?.enabled]),
      ]),
    );
  }

  /** Forget the client of a switch, closing its session (a switch holds very few). */
  async dropClient(state) {
    const client = state.client;
    state.client = null;
    await client?.logout().catch(() => {});
  }

  createClient(state) {
    return new SwitchClient({
      target: state.target,
      password: state.target.password,
      timeoutMs: this.timings.readTimeoutMs,
      request: this.seams.request,
    });
  }

  async pollSwitch(state) {
    if (this.now() < state.retryAfter) {
      return;
    }
    state.client ??= this.createClient(state);
    let reading;
    try {
      reading = await state.client.read();
    } catch (err) {
      if (!(err instanceof NetgearError)) {
        throw err;
      }
      await this.applyFailure(state, err);
      return;
    }
    await this.applyReading(state, reading, this.now());
  }

  label(state) {
    return state.info ? `${switchName(state.info)} (${state.target.label})` : state.target.label;
  }

  async applyFailure(state, err) {
    const wasError = state.error?.kind;
    state.error = { kind: err.kind, message: err.message };
    state.reachable = false;
    // One warning when the problem starts (or changes), not one per reading.
    if (wasError !== err.kind) {
      logger.warn(`Switch ${this.label(state)}: ${err.message}`);
    } else {
      logger.debug(`Switch ${this.label(state)}: ${err.message} (again)`);
    }
    if (
      err.kind === ERROR_KINDS.AUTH ||
      err.kind === ERROR_KINDS.SESSIONS ||
      err.kind === ERROR_KINDS.UNSUPPORTED
    ) {
      // Nothing changes before a reconfiguration or a while: no login at every reading.
      state.retryAfter = this.now() + this.timings.authRetryMs;
    }
    if (err.kind !== ERROR_KINDS.UNREACHABLE) {
      // Start again from the login page next time, closing the session first.
      await this.dropClient(state);
    }
    // The traffic rates restart from the next two readings, and the first
    // reading after an outage is the reference of "port down" (no burst while
    // the devices start again).
    state.counters = null;
    state.links = new Map();
    if (state.everReached) {
      state.failures += 1;
      state.downSince ??= this.now();
      if (state.failures === UNREACHABLE_READINGS && !state.downFired) {
        state.downFired = true;
        await this.fire(TRIGGERS.UNREACHABLE, {
          switch: this.deviceIdOf(state),
          switch_name: this.nameOf(state),
          reason: err.message.slice(0, 100),
        });
      }
    }
  }

  async applyReading(state, reading, at) {
    if (reading.poeSkipped) {
      // The PoE pages failed this time: keep what the last reading said, so
      // the device does not lose its PoE features for one reading.
      const previous = new Map((state.reading?.ports ?? []).map((port) => [port.port, port.poe]));
      reading = {
        ...reading,
        ports: reading.ports.map((port) => ({ ...port, poe: previous.get(port.port) ?? null })),
      };
      // Never read yet: the switch is not published until its PoE is known.
      state.poePending = !state.reading;
    } else {
      state.poePending = false;
    }
    const id = switchPlatformId(reading, state.target.label);
    if (state.info && state.info.id !== id) {
      logger.info(`Switch ${this.label(state)}: another switch answers at this address`);
      state.counters = null;
      state.links = new Map();
      state.everReached = false;
    }
    state.info = {
      id,
      model: reading.model,
      name: reading.name,
      serial: reading.serial,
      firmware: reading.firmware,
      mac: reading.mac,
      address: state.target.label,
      ports: reading.ports.map((port) => ({ port: port.port, poe: Boolean(port.poe) })),
    };
    if (state.error) {
      logger.info(`Switch ${this.label(state)}: connection restored`);
    } else if (state.reachable !== true) {
      logger.info(
        `Switch ${this.label(state)}: connected (${reading.model ?? '?'}, firmware ${
          reading.firmware ?? '?'
        }, ${reading.ports.length} ports)`,
      );
    }
    if (state.downFired) {
      const downMinutes = Math.round((at - (state.downSince ?? at)) / 60_000);
      await this.fire(TRIGGERS.BACK, {
        switch: this.deviceIdOf(state),
        switch_name: this.nameOf(state),
        down_minutes: downMinutes,
      });
    }
    state.error = null;
    state.reachable = true;
    state.retryAfter = 0;
    state.everReached = true;
    state.failures = 0;
    state.downSince = null;
    state.downFired = false;
    state.reading = reading;

    this.updateRates(state, reading, at);
    await this.detectPortsDown(state, reading);
  }

  /** Traffic in Mbit/s from the byte counters of two readings; none after a counter reset. */
  updateRates(state, reading, at) {
    const previous = state.counters;
    const seconds = previous ? (at - previous.at) / 1000 : 0;
    const counters = new Map();
    state.rates = new Map();
    for (const port of reading.ports) {
      counters.set(port.port, { rx: port.rxBytes, tx: port.txBytes });
      const before = previous?.ports.get(port.port);
      if (!before || seconds <= 0) {
        continue;
      }
      const rate = (now, then) =>
        now === null || then === null || now < then
          ? null
          : Math.min(MAX_RATE_MBPS, round(((now - then) * 8) / seconds / 1e6, 2));
      state.rates.set(port.port, {
        rx: rate(port.rxBytes, before.rx),
        tx: rate(port.txBytes, before.tx),
      });
    }
    state.counters = { at, ports: counters };
  }

  /** "Port down": a link up at the previous reading, down now. */
  async detectPortsDown(state, reading) {
    let fired = 0;
    const hadLinks = state.links.size > 0;
    for (const port of reading.ports) {
      const before = state.links.get(port.port);
      state.links.set(port.port, port.link);
      if (!hadLinks || before !== true || port.link) {
        continue;
      }
      if ((state.quiet.get(port.port) ?? 0) > this.now()) {
        // Down because of a PoE command of the integration: a scene bound to
        // "port down" that restarts the port would otherwise loop.
        logger.debug(`Switch ${this.label(state)}: port ${port.port} down after a PoE command`);
        continue;
      }
      logger.info(`Switch ${this.label(state)}: port ${port.port} down`);
      if (fired < MAX_PORT_EVENTS) {
        fired += 1;
        await this.fire(TRIGGERS.PORT_DOWN, {
          switch: this.deviceIdOf(state),
          switch_name: this.nameOf(state),
          port: port.port,
          port_name: port.name ?? '',
        });
      }
    }
  }

  async fire(key, data) {
    try {
      await this.gladys.publishSceneEvent(key, data);
      this.resolved('scene-event');
    } catch (err) {
      this.problem('scene-event', `Scene event ${key} refused: ${err.message}`);
    }
  }

  // --- Devices -------------------------------------------------------------------

  /** The switch devices the user added to Gladys. */
  createdDevices() {
    return (this.gladys.devices ?? []).filter((device) =>
      switchIdOf(this.gladys, device.external_id),
    );
  }

  deviceIdOf(state) {
    return state.info ? switchIds(this.gladys, state.info.id).device : '';
  }

  /** The name given in Gladys to the switch, else the one of its web interface. */
  nameOf(state) {
    const device = state.info
      ? this.createdDevices().find((d) => d.external_id === this.deviceIdOf(state))
      : null;
    if (device?.name) {
      return device.name;
    }
    return state.info ? switchName(state.info) : state.target.label;
  }

  /** The state of a switch, from the external id of its Gladys device. */
  stateOfDevice(externalId) {
    const id = switchIdOf(this.gladys, externalId);
    if (!id) {
      return null;
    }
    return [...this.switches.values()].find((state) => state.info?.id === id) ?? null;
  }

  async publishDevices({ force = false } = {}) {
    if ([...this.switches.values()].some((state) => state.poePending)) {
      return; // a switch whose PoE is not known yet: the next reading publishes
    }
    const seen = new Set();
    const devices = [];
    for (const state of this.switches.values()) {
      if (!state.info || seen.has(state.info.id)) {
        continue; // the same switch typed twice
      }
      seen.add(state.info.id);
      devices.push(buildSwitchDevice(this.gladys, state.info, this.config));
    }
    const key = JSON.stringify(devices);
    if (!force && key === this.discoveryKey) {
      return;
    }
    try {
      await this.gladys.publishDiscoveredDevices(devices);
      this.discoveryKey = key;
      this.resolved('discovery');
    } catch (err) {
      this.problem('discovery', `Discovered devices refused: ${err.message}`);
    }
  }

  /** "Search" in the Discovery tab: read the switches, publish everything again. */
  async rediscover() {
    await this.pollAll();
    await this.publishDevices({ force: true });
  }

  /** The user added a device: its states sent before were dropped by Gladys. */
  async onDeviceCreated(device) {
    for (const feature of device.features ?? []) {
      this.published.delete(feature.external_id);
    }
    this.transports.delete(device.external_id);
    await this.publishStates();
    await this.publishTransports();
    this.gladys.requestWidgetRefresh(WIDGET_KEYS.SWITCH);
  }

  /** Renamed or deleted in Gladys: the widget shows the names of Gladys. */
  onDeviceChanged(device) {
    if (switchIdOf(this.gladys, device?.external_id)) {
      this.gladys.requestWidgetRefresh(WIDGET_KEYS.SWITCH);
    }
  }

  // --- Publishing to Gladys ------------------------------------------------------------

  /** Total PoE power of a reading, in watts. */
  static poeTotal(reading) {
    return round(
      reading.ports.reduce((sum, port) => sum + (port.poe?.powerW ?? 0), 0),
      1,
    );
  }

  /** Every value to publish: { externalId, value }. */
  stateEntries() {
    const entries = [];
    const add = (externalId, value, rate = false) => {
      if (value !== null && value !== undefined && Number.isFinite(value)) {
        entries.push({ externalId, value, rate });
      }
    };
    for (const state of this.switches.values()) {
      if (!state.info || state.reachable === null) {
        continue;
      }
      const ids = switchIds(this.gladys, state.info.id);
      add(ids.feature(FEATURE_KEYS.ONLINE), state.reachable ? 1 : 0);
      if (!state.reachable || !state.reading) {
        continue;
      }
      const { reading } = state;
      if (reading.ports.some((port) => port.poe)) {
        add(ids.feature(FEATURE_KEYS.POE_TOTAL), NetgearHub.poeTotal(reading));
      }
      for (const port of reading.ports) {
        const feature = (what) => ids.feature(portKey(port.port, what));
        add(feature(PORT_FEATURES.LINK), port.link ? 1 : 0);
        add(feature(PORT_FEATURES.SPEED), port.speedMbps);
        const rates = state.rates.get(port.port);
        add(feature(PORT_FEATURES.RX), rates?.rx, true);
        add(feature(PORT_FEATURES.TX), rates?.tx, true);
        if (port.poe) {
          add(feature(PORT_FEATURES.POE), port.poe.enabled ? 1 : 0);
          add(feature(PORT_FEATURES.POE_POWER), round(port.poe.powerW ?? 0, 1));
        }
      }
    }
    return entries;
  }

  /** Publish the values that changed (or whose heartbeat is due), for the added devices only. */
  async publishStates() {
    const created = new Set(
      (this.gladys.devices ?? []).flatMap((device) =>
        (device.features ?? []).map((feature) => feature.external_id),
      ),
    );
    const now = this.now();
    const changed = (last, value, rate) =>
      rate
        ? // A traffic rate moves at every reading: only a real change counts,
          // and always a start or a stop (to or from 0).
          (value === 0) !== (last.value === 0) ||
          Math.abs(value - last.value) >= Math.max(RATE_DEADBAND_MBPS, last.value * 0.1)
        : last.value !== value;
    const wanted = this.stateEntries().filter(({ externalId, value, rate }) => {
      if (!created.has(externalId)) {
        return false; // Gladys would drop it, and count it in its quota
      }
      const last = this.published.get(externalId);
      return !last || changed(last, value, rate) || now - last.at >= this.timings.heartbeatMs;
    });
    // The core takes 300 states a minute: keep a margin, links and PoE first,
    // the traffic rates after (a rate left out goes at the next reading).
    this.sent = (this.sent ?? []).filter((at) => now - at < 60_000);
    const room = Math.max(0, STATES_PER_MINUTE - this.sent.length);
    const due = [
      ...wanted.filter((entry) => !entry.rate),
      ...wanted.filter((entry) => entry.rate),
    ].slice(0, room);
    if (due.length < wanted.length) {
      this.problem('budget', `${wanted.length - due.length} states postponed (300 a minute)`);
    } else {
      this.resolved('budget');
    }
    for (let at = 0; at < due.length; at += MAX_STATES_PER_REQUEST) {
      const batch = due.slice(at, at + MAX_STATES_PER_REQUEST);
      try {
        await this.gladys.publishStates(
          batch.map(({ externalId, value }) => ({
            device_feature_external_id: externalId,
            state: value,
          })),
        );
        for (const { externalId, value } of batch) {
          this.published.set(externalId, { value, at: now });
          this.sent.push(now);
        }
        this.resolved('states');
      } catch (err) {
        this.problem('states', `States refused by Gladys: ${err.message}`);
      }
    }
  }

  async publishTransports() {
    const entries = [];
    for (const state of this.switches.values()) {
      if (!state.info || state.reachable === null) {
        continue;
      }
      const id = this.deviceIdOf(state);
      const transport = state.reachable ? DEVICE_TRANSPORTS.LOCAL : DEVICE_TRANSPORTS.UNREACHABLE;
      if (this.transports.get(id) !== transport) {
        entries.push({ external_id: id, transport });
      }
    }
    if (entries.length === 0) {
      return;
    }
    try {
      await this.gladys.publishTransports(entries);
      for (const entry of entries) {
        this.transports.set(entry.external_id, entry.transport);
      }
      this.resolved('transports');
    } catch (err) {
      this.problem('transports', `Transports refused: ${err.message}`);
    }
  }

  /**
   * The status under the integration name: an error when the configuration
   * is incomplete, when a switch refuses the password (or another
   * configuration problem), or when no switch answers. A switch that is only
   * unreachable shows on its device (transport badge), not here.
   */
  connectionStatus() {
    const config = this.config;
    if (config.invalidHosts.length > 0) {
      return {
        connected: false,
        message: inEvery((language) =>
          CONNECTION_TEXT.invalidHosts[language](config.invalidHosts.join(', ')),
        ),
      };
    }
    if (config.noPassword.length > 0) {
      return {
        connected: false,
        message: inEvery((language) =>
          CONNECTION_TEXT.noPassword[language](config.noPassword.join(', ')),
        ),
      };
    }
    if (!this.configured()) {
      return { connected: false, message: CONNECTION_TEXT.noSwitch };
    }
    const states = [...this.switches.values()];
    if (states.every((state) => state.reachable === null)) {
      return { connected: false, message: CONNECTION_TEXT.connecting };
    }
    const misconfigured = states.find(
      (state) => state.error && state.error.kind !== ERROR_KINDS.UNREACHABLE,
    );
    const failing = misconfigured ?? (states.some((state) => state.reachable) ? null : states[0]);
    if (failing) {
      return { connected: false, message: this.failureOf(failing) };
    }
    return { connected: true };
  }

  async publishConnectionStatus() {
    const status = this.connectionStatus();
    const key = JSON.stringify(status);
    if (key === this.connection) {
      return;
    }
    try {
      await this.gladys.setConnectionStatus(status.connected, status.message);
      this.connection = key;
      this.resolved('connection-status');
    } catch (err) {
      this.problem('connection-status', `Connection status refused: ${err.message}`);
    }
  }

  /** Why a switch cannot be read, in the four languages: "<address>: <reason>". */
  failureOf(state) {
    const kind = state.error?.kind ?? ERROR_KINDS.UNREACHABLE;
    return inEvery((language) =>
      ACTION_TEXT.failed[language](state.target.label, pick(ERROR_TEXT[kind], language)),
    );
  }

  // --- PoE commands ---------------------------------------------------------------------

  /**
   * Check a PoE command: control allowed, switch known and read, port with PoE.
   * @returns {{ state: SwitchState, name: string }}
   */
  poeTarget(deviceExternalId, port) {
    if (!this.config.allowPoeControl) {
      throw new ActionFailure(ACTION_TEXT.controlDisabled);
    }
    const state = this.stateOfDevice(deviceExternalId);
    if (!state) {
      throw new ActionFailure(ACTION_TEXT.unknownSwitch);
    }
    if (!state.reading) {
      throw new ActionFailure(state.error ? this.failureOf(state) : ACTION_TEXT.notRead);
    }
    const number = Number(port);
    const known = state.reading.ports.find((p) => p.port === number);
    if (!Number.isInteger(number) || !known?.poe) {
      throw new ActionFailure(inEvery((language) => ACTION_TEXT.notPoe[language](port)));
    }
    return { state, port: number, name: this.nameOf(state) };
  }

  /** Run a command on the switch; a refusal becomes a red message naming the switch. */
  async runCommand(state, name, port, fn) {
    state.client ??= this.createClient(state);
    // No "port down" for this port during the next readings (no scene loop).
    state.quiet.set(port, this.now() + Math.max(5 * 60_000, 3 * this.config.pollIntervalMs));
    try {
      await fn(state.client);
    } catch (err) {
      if (!(err instanceof NetgearError)) {
        throw err;
      }
      logger.warn(`Switch ${this.label(state)}: ${err.message}`);
      if (err.kind !== ERROR_KINDS.UNREACHABLE && err.kind !== ERROR_KINDS.SETTING_UNREAD) {
        await this.dropClient(state);
      }
      throw new ActionFailure(
        inEvery((language) =>
          ACTION_TEXT.failed[language](name, pick(ERROR_TEXT[err.kind], language)),
        ),
      );
    }
  }

  /** Turn the PoE of a port on or off. */
  async setPoe(deviceExternalId, port, on) {
    const target = this.poeTarget(deviceExternalId, port);
    await this.runCommand(target.state, target.name, target.port, (client) =>
      client.setPoe(target.port, on),
    );
    logger.info(
      `Switch ${this.label(target.state)}: PoE of port ${target.port} turned ${on ? 'on' : 'off'}`,
    );
    // Shown at once; the next reading confirms it.
    const known = target.state.reading.ports.find((p) => p.port === target.port);
    known.poe = { ...known.poe, enabled: on, powerW: on ? known.poe.powerW : 0 };
    await this.publishStates();
    this.gladys.requestWidgetRefresh(WIDGET_KEYS.SWITCH);
    return inEvery((language) =>
      (on ? ACTION_TEXT.poeOn : ACTION_TEXT.poeOff)[language](target.name, target.port),
    );
  }

  /** Cut the PoE of a port for a moment: restarts the device it powers. */
  async cyclePoe(deviceExternalId, port) {
    const target = this.poeTarget(deviceExternalId, port);
    await this.runCommand(target.state, target.name, target.port, (client) =>
      client.cyclePoe(target.port),
    );
    logger.info(`Switch ${this.label(target.state)}: port ${target.port} power cycled`);
    return inEvery((language) => ACTION_TEXT.cycled[language](target.name, target.port));
  }

  /** A command from a device feature (onSetValue): only the PoE of a port. */
  async setValue(device, feature, value) {
    const state = this.stateOfDevice(device?.external_id);
    const parsed = state ? parseFeatureKey(this.gladys, state.info.id, feature?.external_id) : null;
    if (!parsed || parsed.what !== PORT_FEATURES.POE) {
      throw new ActionFailure(ACTION_TEXT.readOnly);
    }
    return this.setPoe(device.external_id, parsed.port, Number(value) === 1);
  }

  // --- Report ---------------------------------------------------------------------------

  /** "Test the connection": log in to every switch again, read it, report. */
  async testConnection() {
    if (!this.configured()) {
      throw new ActionFailure(this.connectionStatus().message);
    }
    await this.polling?.catch(() => {});
    for (const state of this.switches.values()) {
      await state.client?.logout().catch(() => {});
      state.client = null;
      state.retryAfter = 0;
    }
    await this.pollAll();
    const report = inEvery((language) => this.report(language));
    if ([...this.switches.values()].some((state) => !state.reachable)) {
      throw new ActionFailure(report);
    }
    return report;
  }

  report(language) {
    const text = REPORT_TEXT[language];
    const lines = [];
    for (const state of this.switches.values()) {
      if (!state.reachable || !state.reading) {
        lines.push(text.failed(state.target.label, pick(ERROR_TEXT[state.error?.kind], language)));
        continue;
      }
      const { reading } = state;
      lines.push(
        text.ok(
          this.nameOf(state),
          state.target.label,
          reading.model ?? '?',
          reading.firmware ?? '?',
          reading.ports.filter((port) => port.link).length,
          reading.ports.length,
        ),
      );
      const poePorts = reading.ports.filter((port) => port.poe);
      if (poePorts.length > 0) {
        lines.push(text.poe(NetgearHub.poeTotal(reading), poePorts.length));
      }
    }
    if (this.config.allowPoeControl) {
      lines.push(text.control);
    }
    return lines.join('\n').slice(0, 2000);
  }
}
