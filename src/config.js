// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
//
// The switches are typed by address, in two groups that each have their own
// password: most installations use one password for every switch. A password
// lives in a `secret` field only: an address carrying credentials is refused
// rather than kept in a plain text field. (Adapted from guim31/gladys-dahua.)
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

// Reading intervals offered in the configuration, in seconds. A reading is
// four pages of the web interface (two without PoE).
export const POLL_INTERVALS = ['30', '60', '120', '300'];

export const DEFAULT_CONFIG = {
  hosts: '',
  password: '',
  hosts_2: '',
  password_2: '',
  poll_interval: '60',
  allow_poe_control: false,
  language: 'fr',
};

// A host name or an IPv4 address; an IPv6 address goes between brackets.
const HOST_PATTERN = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/i;

/**
 * One address as typed: `192.0.2.10`, `192.0.2.10:8080`, `http://switch.lan`.
 * The web interface of these switches is plain HTTP.
 * @returns {{ host: string, port: number, label: string } | null} null when unusable
 */
export function parseHost(raw) {
  const text = String(raw ?? '').trim();
  if (!text || text.includes('@')) {
    return null;
  }
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`;
  let url;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' || url.username || url.password) {
    return null;
  }
  if (url.pathname !== '/' || url.search || url.hash) {
    return null;
  }
  const ipv6 = url.hostname.startsWith('[') && url.hostname.endsWith(']');
  if (!ipv6 && !HOST_PATTERN.test(url.hostname)) {
    return null;
  }
  const host = ipv6 ? url.hostname.slice(1, -1) : url.hostname.toLowerCase();
  const port = url.port ? Number(url.port) : 80;
  return { host, port, label: url.port ? `${url.hostname}:${url.port}` : url.hostname };
}

/**
 * The addresses of a field: separated by commas, semicolons, spaces or new
 * lines, duplicates dropped.
 */
export function parseHosts(raw) {
  const hosts = [];
  const invalid = [];
  const seen = new Set();
  const text = typeof raw === 'string' ? raw : '';
  for (const entry of text.split(/[\s,;]+/).filter(Boolean)) {
    const host = parseHost(entry);
    if (!host) {
      // Never the entry itself in a message: it may hold a password.
      invalid.push(entry.includes('@') ? '…@…' : entry.slice(0, 60));
    } else if (!seen.has(host.label)) {
      seen.add(host.label);
      hosts.push(host);
    }
  }
  return { hosts, invalid };
}

// A boolean field may arrive as a string from older form engines.
const flag = (value, fallback) =>
  value === undefined || value === null || value === ''
    ? fallback
    : value === true || value === 'true';

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  // A password may legitimately start or end with a space: kept as typed.
  const secret = (key) => (typeof source[key] === 'string' ? source[key] : '');
  const switches = [];
  const invalidHosts = [];
  // Addresses typed without a password: never contacted (a refused login
  // counts towards the lockout of the switch).
  const noPassword = [];
  const seen = new Set();
  for (const suffix of ['', '_2']) {
    const parsed = parseHosts(source[`hosts${suffix}`]);
    invalidHosts.push(...parsed.invalid);
    for (const host of parsed.hosts) {
      if (seen.has(host.label)) {
        continue; // the first group wins
      }
      seen.add(host.label);
      if (!secret(`password${suffix}`)) {
        noPassword.push(host.label);
        continue;
      }
      switches.push({ ...host, password: secret(`password${suffix}`) });
    }
  }
  const interval = String(source.poll_interval ?? '');
  const language = typeof source.language === 'string' ? source.language.trim() : '';
  return {
    switches,
    invalidHosts,
    noPassword,
    pollIntervalMs:
      Number(POLL_INTERVALS.includes(interval) ? interval : DEFAULT_CONFIG.poll_interval) * 1000,
    allowPoeControl: flag(source.allow_poe_control, DEFAULT_CONFIG.allow_poe_control),
    language: LANGUAGES.includes(language) ? language : DEFAULT_CONFIG.language,
  };
}
