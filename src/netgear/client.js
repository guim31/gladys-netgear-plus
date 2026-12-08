// -----------------------------------------------------------------------------
// The client of one NETGEAR Plus switch, through its web interface (these
// switches have no API): login with the password hashed with the random value
// of the login page, then the pages of its firmware family (src/netgear/parse.js).
//
//   - Login (py-netgear-plus, netgear_crypt.merge_hash): MD5 of the password
//     and the "rand" of the login page interleaved character by character.
//     The cgi family posts it as `password` to /login.cgi and gets a cookie
//     (SID, or GS108SID on older firmware); the iss family posts it as
//     `LoginPassword` to /homepage.html and gets a token ("Gambit") in the
//     page, sent back with every request.
//   - One request at a time per switch: their web server is small, and a
//     change must read the page that carries the current settings and the
//     form hash right before posting.
//   - The session is kept between readings (a switch holds very few sessions)
//     and opened again when a page answers with the login page.
// -----------------------------------------------------------------------------

import { createHash } from 'node:crypto';
import { ERROR_KINDS, NetgearError } from './errors.js';
import { httpRequest } from './http.js';
import {
  isLoginRedirect,
  isMaxSessions,
  parseCgiDashboard,
  parseCgiPoeConfig,
  parseCgiPoeStatus,
  parseCgiStatistics,
  parseGambit,
  parseHash,
  parseIssDashboard,
  parseIssPoeConfig,
  parseIssPoeStatus,
  parseIssStatistics,
  parseLoginError,
  parseLoginPage,
} from './parse.js';

export const FAMILIES = Object.freeze({ CGI: 'cgi', ISS: 'iss' });

// Where the login page may be: cgi family, MS108EUP, then the home page.
const LOGIN_PAGES = ['/login.cgi', '/wmi/login', '/'];

export const PAGES = {
  [FAMILIES.CGI]: {
    login: '/login.cgi',
    dashboard: '/dashboard.cgi',
    statistics: '/portStatistics.cgi',
    poeConfig: '/PoEPortConfig.cgi',
    poeStatus: '/getPoePortStatus.cgi',
    logout: '/logout.cgi',
  },
  [FAMILIES.ISS]: {
    login: '/homepage.html',
    dashboard: '/iss/specific/dashboard.html',
    statistics: '/iss/specific/interface_stats.html',
    poeConfig: '/iss/specific/poePortConf.html',
    poeStatus: '/iss/specific/poePortStatus.html?GetData=TRUE',
    logout: '/iss/specific/logout.html',
  },
};

const PARSERS = {
  [FAMILIES.CGI]: {
    dashboard: parseCgiDashboard,
    statistics: parseCgiStatistics,
    poeConfig: parseCgiPoeConfig,
    poeStatus: parseCgiPoeStatus,
  },
  [FAMILIES.ISS]: {
    dashboard: parseIssDashboard,
    statistics: parseIssStatistics,
    poeConfig: parseIssPoeConfig,
    poeStatus: parseIssPoeStatus,
  },
};

const SESSION_COOKIES = ['SID', 'GS108SID'];

/** Interleave two strings character by character (netgear_crypt.merge). */
export function merge(first, second) {
  const a = [...String(first ?? '')];
  const b = [...String(second ?? '')];
  let result = '';
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    result += (a[i] ?? '') + (b[i] ?? '');
  }
  return result;
}

/** The password as the login form sends it: MD5 of password and rand merged. */
export function hashPassword(password, rand) {
  if (!rand) {
    return password; // a firmware without rand takes the password as typed
  }
  return createHash('md5').update(merge(password, rand), 'utf8').digest('hex');
}

const form = (fields) =>
  new URLSearchParams(Object.entries(fields).map(([k, v]) => [k, String(v)]));

/** A model with PoE: a "P" after the port count (GS305EP, GS316EPP, MS108EUP, JGS516PE). */
export const looksPoe = (model) => /\d+[a-z]*p/i.test(String(model ?? ''));

export class SwitchClient {
  /**
   * @param {object} options
   * @param {{ host: string, port: number }} options.target
   * @param {string} options.password
   * @param {number} [options.timeoutMs]
   * @param {Function} [options.request] seam (tests): same contract as httpRequest
   */
  constructor({ target, password, timeoutMs = 10_000, request = httpRequest }) {
    this.target = target;
    this.password = password;
    this.timeoutMs = timeoutMs;
    this.request = request;
    this.family = null;
    this.model = null;
    this.session = null; // { cookie: 'SID=…', gambit: string|null }
    this.hasPoe = null; // unknown until the first reading
    this.chain = Promise.resolve();
  }

  /** Run `fn` after the request in progress: one exchange at a time with the switch. */
  exclusive(fn) {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => {});
    return run;
  }

  async send(path, { method = 'GET', fields = null } = {}) {
    const headers = { Referer: `http://${this.target.host}/` };
    let fullPath = path;
    let body = null;
    if (this.session?.cookie) {
      headers.Cookie = this.session.cookie;
    }
    const gambit = this.session?.gambit;
    if (method === 'GET' && gambit) {
      fullPath += `${path.includes('?') ? '&' : '?'}Gambit=${encodeURIComponent(gambit)}`;
    }
    if (fields) {
      body = form(gambit ? { Gambit: gambit, ...fields } : fields).toString();
    }
    return this.request({
      host: this.target.host,
      port: this.target.port,
      path: fullPath,
      method,
      headers,
      body,
      timeoutMs: this.timeoutMs,
    });
  }

  /** Find the login page, then log in. */
  async login() {
    this.session = null;
    let page = null;
    let answered = false;
    for (const path of LOGIN_PAGES) {
      const response = await this.send(path);
      answered = true;
      if (response.status !== 200) {
        continue;
      }
      const parsed = parseLoginPage(response.text);
      if (parsed.form) {
        page = parsed;
        break;
      }
    }
    if (!page) {
      throw new NetgearError(
        ERROR_KINDS.UNSUPPORTED,
        answered ? 'no NETGEAR Plus login page at this address' : 'no answer',
      );
    }
    this.family = page.form;
    this.model = page.model;
    const hashed = hashPassword(this.password, page.rand);
    const response =
      this.family === FAMILIES.CGI
        ? await this.send(PAGES.cgi.login, { method: 'POST', fields: { password: hashed } })
        : await this.send(PAGES.iss.login, { method: 'POST', fields: { LoginPassword: hashed } });

    if (this.family === FAMILIES.CGI) {
      for (const header of response.setCookies) {
        const match = /^\s*([^=;\s]+)=([^;]*)/.exec(header);
        if (match && SESSION_COOKIES.includes(match[1]) && match[2]) {
          this.session = { cookie: `${match[1]}=${match[2]}`, gambit: null };
          return;
        }
      }
    } else {
      const gambit = response.status === 200 ? parseGambit(response.text) : null;
      if (gambit) {
        this.session = { cookie: `gambitCookie=${gambit}`, gambit };
        return;
      }
    }
    if (isMaxSessions(response.text)) {
      throw new NetgearError(ERROR_KINDS.SESSIONS, 'maximum number of sessions reached');
    }
    if (response.status !== 200) {
      throw new NetgearError(ERROR_KINDS.PROTOCOL, `login answered HTTP ${response.status}`, {
        status: response.status,
      });
    }
    const shown = parseLoginError(response.text);
    throw new NetgearError(
      ERROR_KINDS.AUTH,
      shown ? `password refused (${shown.slice(0, 80)})` : 'password refused',
    );
  }

  /** A page of the switch, the session opened again once if it has expired. */
  async page(path, { method = 'GET', fields = null } = {}) {
    if (!this.session) {
      await this.login();
    }
    let response = await this.send(path, { method, fields });
    if (response.status === 200 && isLoginRedirect(response.text)) {
      await this.login();
      response = await this.send(path, { method, fields });
      if (response.status === 200 && isLoginRedirect(response.text)) {
        throw new NetgearError(ERROR_KINDS.PROTOCOL, `${path.split('?')[0]}: session refused`);
      }
    }
    if (response.status !== 200) {
      throw new NetgearError(
        response.status === 404 ? ERROR_KINDS.UNSUPPORTED : ERROR_KINDS.PROTOCOL,
        `${path.split('?')[0]} answered HTTP ${response.status}`,
        { status: response.status },
      );
    }
    return response.text;
  }

  /**
   * One reading of the switch: identity, ports, traffic counters, PoE.
   * @returns {Promise<object>} { family, model, name, serial, firmware, mac, ports }
   */
  read() {
    return this.exclusive(async () => {
      if (!this.session) {
        await this.login();
      }
      const pages = PAGES[this.family];
      const parsers = PARSERS[this.family];
      const dashboard = parsers.dashboard(await this.page(pages.dashboard));
      if (dashboard.ports.length === 0) {
        throw new NetgearError(ERROR_KINDS.UNSUPPORTED, 'no port found on the dashboard');
      }
      const statistics = parsers.statistics(await this.page(pages.statistics));
      const poe = await this.readPoe(dashboard.model ?? this.model);
      const poeSkipped = Boolean(poe?.skipped);
      const ports = dashboard.ports.map((port) => {
        const counters = statistics.get(port.port);
        const config = poe?.config?.get(port.port);
        const status = poe?.status?.get(port.port);
        return {
          ...port,
          rxBytes: counters?.rxBytes ?? null,
          txBytes: counters?.txBytes ?? null,
          poe: config
            ? {
                enabled: config.enabled,
                powerW: config.enabled ? (status?.powerW ?? 0) : 0,
                status: status?.status ?? '',
              }
            : null,
        };
      });
      return {
        family: this.family,
        // The PoE pages failed this time: the PoE of the ports is unknown, not absent.
        poeSkipped,
        model: dashboard.model ?? this.model,
        name: dashboard.name,
        serial: dashboard.serial,
        firmware: dashboard.firmware,
        mac: dashboard.mac,
        ports,
      };
    });
  }

  /** The PoE pages, when the switch has them (probed once). */
  async readPoe(model) {
    if (this.hasPoe === false) {
      return null;
    }
    if (this.hasPoe === null && !looksPoe(model)) {
      this.hasPoe = false;
      return null;
    }
    const pages = PAGES[this.family];
    const parsers = PARSERS[this.family];
    try {
      const config = parsers.poeConfig(await this.page(pages.poeConfig));
      if (config.size === 0) {
        this.hasPoe = false;
        return null;
      }
      const status = parsers.poeStatus(await this.page(pages.poeStatus));
      this.hasPoe = true;
      return { config, status };
    } catch (err) {
      // Only a missing page says "no PoE". Another failure of the first probe
      // skips the PoE of this reading, and the next reading probes again.
      if (this.hasPoe === null && err.status === 404) {
        this.hasPoe = false;
        return null;
      }
      if (this.hasPoe === null && err.kind !== ERROR_KINDS.UNREACHABLE) {
        return { skipped: true };
      }
      throw err;
    }
  }

  /** Post a PoE change built from the current configuration page; "SUCCESS" expected. */
  async postPoe(build) {
    const pages = PAGES[this.family];
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const html = await this.page(pages.poeConfig);
      const config = PARSERS[this.family].poeConfig(html);
      const fields = build(config, parseHash(html));
      const path = pages.poeConfig;
      const response = await this.send(path, { method: 'POST', fields });
      if (response.status === 200 && response.text.trim() === 'SUCCESS') {
        return;
      }
      if (response.status === 200 && isLoginRedirect(response.text) && attempt === 0) {
        await this.login();
        continue;
      }
      throw new NetgearError(
        ERROR_KINDS.PROTOCOL,
        `PoE change refused (HTTP ${response.status}${
          response.status === 200 ? `, ${response.text.trim().slice(0, 40) || 'empty'}` : ''
        })`,
        { status: response.status },
      );
    }
  }

  /** The PoE port settings, or a PROTOCOL error when the port has no PoE. */
  static poePort(config, port) {
    const current = config.get(port);
    if (!current) {
      throw new NetgearError(ERROR_KINDS.PROTOCOL, `port ${port} has no PoE`);
    }
    return current;
  }

  /** Turn the power of a PoE port on or off, its other settings unchanged. */
  setPoe(port, on) {
    return this.exclusive(async () => {
      if (!this.session) {
        await this.login();
      }
      await this.postPoe((config, hash) => {
        const current = SwitchClient.poePort(config, port);
        if (this.family === FAMILIES.ISS) {
          // The form sends the limit back: a guessed one would change it.
          if (!Number.isFinite(current.limitW)) {
            throw new NetgearError(
              ERROR_KINDS.SETTING_UNREAD,
              `power limit of port ${port} not found on the PoE page, command not sent`,
            );
          }
          return {
            TYPE: 'submitPoe',
            PORT_NO: port,
            // The limit in tenths of a watt; the others keep their value.
            POWER_LIMIT_VALUE: Math.round(current.limitW * 10),
            PRIORITY: 'NOTSET',
            POWER_MODE: 'NOTSET',
            POWER_LIMIT_TYPE: 'NOTSET',
            DETECTION: 'NOTSET',
            ADMIN_STATE: on ? 1 : 0,
            DISCONNECT_TYPE: 'NOTSET',
          };
        }
        // The fields of the "PoE > Config" form, sent back exactly as read; a
        // default (py-netgear-plus) only for a field the page does not show.
        return {
          ACTION: 'Apply',
          portID: port - 1,
          ADMIN_MODE: on ? 1 : 0,
          PORT_PRIO: current.priority ?? '0',
          POW_MOD: current.powerMode ?? '3',
          POW_LIMT_TYP: current.limitType ?? '2',
          DETEC_TYP: current.detection ?? '2',
          DISCONNECT_TYP: current.longerDetect ?? '2',
          hash: hash ?? '',
        };
      });
      this.hasPoe = true;
    });
  }

  /** Cut the power of a PoE port for a moment (the "Power Cycle" of the web interface). */
  cyclePoe(port) {
    return this.exclusive(async () => {
      if (!this.session) {
        await this.login();
      }
      await this.postPoe((config, hash) => {
        SwitchClient.poePort(config, port);
        if (this.family === FAMILIES.ISS) {
          const ports = [...config.keys()].sort((a, b) => a - b);
          return {
            TYPE: 'resetPoe',
            PoePort: ports.map((p) => (p === port ? '1' : '0')).join(''),
          };
        }
        return { ACTION: 'Reset', [`port${port - 1}`]: 'checked', hash: hash ?? '' };
      });
    });
  }

  /** Close the session (best effort): the switch holds very few. */
  logout() {
    return this.exclusive(async () => {
      if (!this.session || !this.family) {
        return;
      }
      try {
        await this.send(PAGES[this.family].logout);
      } catch {
        // gone already
      }
      this.session = null;
    });
  }
}
