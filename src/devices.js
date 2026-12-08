// -----------------------------------------------------------------------------
// The Gladys device of a switch (category/type couples of the core table, see
// test/gladys-rules.test.js):
//
//   - online (input/binary): the switch answered the last reading;
//   - total PoE power (energy-sensor/power, W), on a PoE switch;
//   - per port: link (input/binary, 1 = cable connected and link up), speed
//     of the link (datarate/rate, Mbit/s, 0 without link), traffic received
//     and sent (datarate/rate, Mbit/s, from the byte counters of two readings);
//   - per PoE port: PoE power (switch/binary, 1 = enabled), controllable only
//     when "Allow PoE control" is ticked, and the power it delivers (W).
//
// Identity (external id, permanent): the serial number of the switch, else
// its MAC address, never the address typed in the configuration.
// Published with should_poll: false: the integration reads the switches on
// its own timer (src/hub.js).
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_FEATURE_UNITS,
} from '@gladysassistant/integration-sdk';

export const DEVICE_TYPE = 'switch';

// Display bounds: the fastest port of a NETGEAR Plus switch is 10 Gbit/s, and
// no PoE port delivers more than 90 W (802.3bt), no switch more than 500 W.
export const MAX_RATE_MBPS = 10_000;
export const MAX_PORT_POWER_W = 100;
export const MAX_TOTAL_POWER_W = 1000;

// Feature keys: permanent once published.
export const FEATURE_KEYS = Object.freeze({
  ONLINE: 'online',
  POE_TOTAL: 'poe_power',
});

/** The key of a port feature: `port_3_link`, `port_3_poe_power`... */
export const portKey = (port, what) => `port_${port}_${what}`;

export const PORT_FEATURES = Object.freeze({
  LINK: 'link',
  SPEED: 'speed',
  RX: 'rx',
  TX: 'tx',
  POE: 'poe',
  POE_POWER: 'poe_power',
});

// Feature names, in the language chosen in the configuration (Gladys does
// not tell a device integration the user's language). Frozen at creation.
export const NAMES = {
  en: {
    online: 'Online',
    poeTotal: 'PoE power (total)',
    link: (port) => `Port ${port} link`,
    speed: (port) => `Port ${port} speed`,
    rx: (port) => `Port ${port} received`,
    tx: (port) => `Port ${port} sent`,
    poe: (port) => `Port ${port} PoE`,
    poePower: (port) => `Port ${port} PoE power`,
  },
  fr: {
    online: 'En ligne',
    poeTotal: 'Puissance PoE (totale)',
    link: (port) => `Port ${port} lien`,
    speed: (port) => `Port ${port} vitesse`,
    rx: (port) => `Port ${port} reçu`,
    tx: (port) => `Port ${port} envoyé`,
    poe: (port) => `Port ${port} PoE`,
    poePower: (port) => `Port ${port} puissance PoE`,
  },
  de: {
    online: 'Online',
    poeTotal: 'PoE-Leistung (gesamt)',
    link: (port) => `Port ${port} Verbindung`,
    speed: (port) => `Port ${port} Geschwindigkeit`,
    rx: (port) => `Port ${port} empfangen`,
    tx: (port) => `Port ${port} gesendet`,
    poe: (port) => `Port ${port} PoE`,
    poePower: (port) => `Port ${port} PoE-Leistung`,
  },
  es: {
    online: 'En línea',
    poeTotal: 'Potencia PoE (total)',
    link: (port) => `Puerto ${port} enlace`,
    speed: (port) => `Puerto ${port} velocidad`,
    rx: (port) => `Puerto ${port} recibido`,
    tx: (port) => `Puerto ${port} enviado`,
    poe: (port) => `Puerto ${port} PoE`,
    poePower: (port) => `Puerto ${port} potencia PoE`,
  },
};

export const names = (language) => NAMES[language] ?? NAMES.en;

/** A text usable in an external id: lowercase letters, digits and underscores. */
export function slugify(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}

/** The platform id of a switch: its serial number, else its MAC address, else its address. */
export function switchPlatformId(info, address) {
  return (
    slugify(info.serial) ||
    (info.mac ? `mac_${slugify(info.mac)}` : '') ||
    `host_${slugify(address)}`
  );
}

export const switchIds = (gladys, id) => gladys.externalIds(DEVICE_TYPE, id);

/** The id of the switch of a Gladys device (its external id), or null. */
export function switchIdOf(gladys, externalId) {
  if (typeof externalId !== 'string') {
    return null;
  }
  const prefix = gladys.externalIds(DEVICE_TYPE, '').device;
  return externalId.startsWith(prefix) && externalId.length > prefix.length
    ? externalId.slice(prefix.length)
    : null;
}

/** The feature key and port of a feature external id: { key, port, what }. */
export function parseFeatureKey(gladys, id, featureExternalId) {
  const prefix = switchIds(gladys, id).feature('');
  if (typeof featureExternalId !== 'string' || !featureExternalId.startsWith(prefix)) {
    return null;
  }
  const key = featureExternalId.slice(prefix.length);
  const match = /^port_(\d+)_(.+)$/.exec(key);
  return match ? { key, port: Number(match[1]), what: match[2] } : { key, port: null, what: key };
}

/** The name of the switch: the one set in its web interface, else its model. */
export function switchName(info) {
  const model = info.model ? `NETGEAR ${info.model}` : 'NETGEAR';
  const name = String(info.name ?? '').trim();
  return (name && name !== info.model ? name : model).slice(0, 60);
}

const sensor = (definition) => ({
  read_only: true,
  has_feedback: false,
  keep_history: true,
  ...definition,
});

/**
 * The discovery payload of a switch.
 * @param {object} gladys
 * @param {object} info { id, model, name, serial, firmware, mac, address, ports: [{ port, poe }] }
 * @param {object} options { language, allowPoeControl }
 */
export function buildSwitchDevice(gladys, info, { language, allowPoeControl }) {
  const ids = switchIds(gladys, info.id);
  const n = names(language);
  const feature = (key, name, definition) => ({
    ...definition,
    name,
    external_id: ids.feature(key),
  });
  const binary = (key, name) =>
    feature(
      key,
      name,
      sensor({
        category: DEVICE_FEATURE_CATEGORIES.INPUT,
        type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
        min: 0,
        max: 1,
      }),
    );
  const rate = (key, name) =>
    feature(
      key,
      name,
      sensor({
        category: DEVICE_FEATURE_CATEGORIES.DATARATE,
        type: DEVICE_FEATURE_TYPES.DATARATE.RATE,
        unit: DEVICE_FEATURE_UNITS.MEGABITS_PER_SECOND,
        min: 0,
        max: MAX_RATE_MBPS,
      }),
    );
  const power = (key, name, max) =>
    feature(
      key,
      name,
      sensor({
        category: DEVICE_FEATURE_CATEGORIES.ENERGY_SENSOR,
        type: DEVICE_FEATURE_TYPES.ENERGY_SENSOR.POWER,
        unit: DEVICE_FEATURE_UNITS.WATT,
        min: 0,
        max,
      }),
    );

  const poePorts = info.ports.filter((port) => port.poe);
  const features = [binary(FEATURE_KEYS.ONLINE, n.online)];
  if (poePorts.length > 0) {
    features.push(power(FEATURE_KEYS.POE_TOTAL, n.poeTotal, MAX_TOTAL_POWER_W));
  }
  for (const { port, poe } of info.ports) {
    features.push(
      binary(portKey(port, PORT_FEATURES.LINK), n.link(port)),
      rate(portKey(port, PORT_FEATURES.SPEED), n.speed(port)),
      rate(portKey(port, PORT_FEATURES.RX), n.rx(port)),
      rate(portKey(port, PORT_FEATURES.TX), n.tx(port)),
    );
    if (poe) {
      features.push(
        feature(portKey(port, PORT_FEATURES.POE), n.poe(port), {
          category: DEVICE_FEATURE_CATEGORIES.SWITCH,
          type: DEVICE_FEATURE_TYPES.SWITCH.BINARY,
          min: 0,
          max: 1,
          read_only: !allowPoeControl,
          has_feedback: allowPoeControl,
          keep_history: true,
        }),
        power(portKey(port, PORT_FEATURES.POE_POWER), n.poePower(port), MAX_PORT_POWER_W),
      );
    }
  }
  return {
    name: switchName(info),
    external_id: ids.device,
    model: info.model ? `NETGEAR ${info.model}`.slice(0, 60) : undefined,
    should_poll: false,
    params: [
      { name: 'SWITCH_ADDRESS', value: info.address },
      ...(info.serial ? [{ name: 'SERIAL_NUMBER', value: info.serial }] : []),
    ],
    features,
  };
}

/** The value of a param of a device received from Gladys. */
export const paramOf = (device, name) =>
  (device?.params ?? []).find((param) => param.name === name)?.value ?? null;
