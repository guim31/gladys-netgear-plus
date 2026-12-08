// -----------------------------------------------------------------------------
// A fake NETGEAR Plus switch: a real HTTP server on 127.0.0.1 that serves the
// pages captured from real switches (test/fixtures/switches/, from
// py-netgear-plus) and plays their login protocol:
//
//   - "cgi" family (GS308EP, GS108Ev4): GET /login.cgi with a rand, POST
//     /login.cgi with MD5(merge(password, rand)) → cookie SID; pages without
//     the cookie answer "Redirect to Login"; PoE changes need the form hash;
//   - "iss" family (GS316EPP): no /login.cgi, the login page at "/", POST
//     /homepage.html with `LoginPassword` → a page carrying the Gambit token;
//     pages without it answer the script sending to /wmi/login.
//
// The tests change what the pages say (a port down, the PoE of a port off,
// the second capture of the counters), expire the sessions, refuse new ones,
// or take the switch off the network (connections reset).
// -----------------------------------------------------------------------------

import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { hashPassword } from '../../src/netgear/client.js';

const FIXTURES = new URL('../fixtures/switches/', import.meta.url);

export const PASSWORD = 'Sw1tch-Pa55';

const FAMILIES = {
  GS308EP: 'cgi',
  GS108Ev4: 'cgi',
  GS316EPP: 'iss',
};

const CGI_PAGES = {
  '/dashboard.cgi': 'dashboard.cgi',
  '/portStatistics.cgi': 'portStatistics.cgi',
  '/PoEPortConfig.cgi': 'PoEPortConfig.cgi',
  '/getPoePortStatus.cgi': 'getPoePortStatus.cgi',
};

const ISS_PAGES = {
  '/iss/specific/dashboard.html': 'dashboard.html',
  '/iss/specific/interface_stats.html': 'interface_stats.html',
  '/iss/specific/poePortConf.html': 'poePortConf.html',
  '/iss/specific/poePortStatus.html': 'poePortStatus.html',
};

const CGI_REDIRECT = `<html><head><title>Redirect to Login</title>
<script type="text/javascript">top.location.href = "/login.cgi";</script></head><body></body></html>`;
const ISS_REDIRECT = `<html><head><title>NETGEAR SWITCH</title>
<script type="text/javascript">top.location.href = "/wmi/login";</script></head><body></body></html>`;

const readBody = (request) =>
  new Promise((resolve) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });

/** Replace, in the piece of `html` that starts at `start`, up to the next `start`-like marker. */
function inChunk(html, marker, index, replace) {
  const matches = [...html.matchAll(marker)];
  const at = matches[index]?.index;
  if (at === undefined) {
    return html;
  }
  const end = matches[index + 1]?.index ?? html.length;
  return html.slice(0, at) + replace(html.slice(at, end)) + html.slice(end);
}

export class FakeSwitch {
  /**
   * @param {object} [options]
   * @param {'GS308EP'|'GS108Ev4'|'GS316EPP'} [options.model]
   * @param {string} [options.password]
   */
  constructor({ model = 'GS308EP', password = PASSWORD } = {}) {
    this.model = model;
    this.family = FAMILIES[model];
    this.password = password;
    this.capture = 0; // which capture of the counters: 0, then 1
    this.portsDown = new Set();
    this.poeOff = new Set();
    this.poeOn = new Set();
    this.sessions = new Set();
    this.refuseSessions = false;
    this.offline = false;
    this.requests = [];
    this.posts = [];
    this.logins = 0;
    this.server = http.createServer((request, response) => {
      this.handle(request, response).catch((err) => {
        response.writeHead(500);
        response.end(String(err));
      });
    });
    this.sockets = new Set();
    this.server.on('connection', (socket) => {
      this.sockets.add(socket);
      socket.on('close', () => this.sockets.delete(socket));
    });
  }

  async listen() {
    await new Promise((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    this.port = this.server.address().port;
    return this;
  }

  async close() {
    for (const socket of this.sockets) {
      socket.destroy();
    }
    await new Promise((resolve) => this.server.close(resolve));
  }

  /** The address to type in the configuration. */
  get address() {
    return `127.0.0.1:${this.port}`;
  }

  fixture(name) {
    const second = new URL(`${this.model}/1/${name}`, FIXTURES);
    const first = new URL(`${this.model}/${name}`, FIXTURES);
    return readFileSync(this.capture >= 1 && existsSync(second) ? second : first, 'utf8');
  }

  get rand() {
    return /id='rand' value='(\d+)'|id='rand' value="(\d+)"/
      .exec(this.loginPage())
      .slice(1)
      .find(Boolean);
  }

  loginPage() {
    return this.fixture(this.family === 'cgi' ? 'login.cgi' : 'index.htm');
  }

  setPortDown(port, down = true) {
    if (down) {
      this.portsDown.add(port);
    } else {
      this.portsDown.delete(port);
    }
  }

  setPoe(port, on) {
    (on ? this.poeOn : this.poeOff).add(port);
    (on ? this.poeOff : this.poeOn).delete(port);
  }

  expireSessions() {
    this.sessions.clear();
  }

  /** The page as the switch would show it now (ports down, PoE changed). */
  render(name) {
    let html = this.fixture(name);
    if (name === 'dashboard.cgi') {
      for (const port of this.portsDown) {
        html = inChunk(html, /name='isShowPot\d+'/g, port - 1, (chunk) =>
          chunk
            .replace(/<span class="text-success-\d">UP<\/span>/, '<span>AVAILABLE</span>')
            .replace(/class="LinkedSpeed" value="[^"]*"/, 'class="LinkedSpeed" value="No Speed"'),
        );
      }
    }
    if (name === 'dashboard.html') {
      for (const port of this.portsDown) {
        html = inChunk(html, /<div class="port-wrap port-led-wrap">/g, port - 1, (chunk) =>
          chunk
            .replace(/class='status-on-port[^']*'>[^<]*</, "class='status-on-port'>AVAILABLE<")
            .replace(/link-speed-text">[^<]*</, 'link-speed-text">No Speed<'),
        );
      }
    }
    if (name === 'PoEPortConfig.cgi') {
      for (const [ports, value] of [
        [this.poeOff, '0'],
        [this.poeOn, '1'],
      ]) {
        for (const port of ports) {
          html = inChunk(html, /<li class="poe_port_list_item/g, port - 1, (chunk) =>
            chunk.replace(
              /class="hidPortPwr" id="hidPortPwr" value="\d"/,
              `class="hidPortPwr" id="hidPortPwr" value="${value}"`,
            ),
          );
        }
      }
    }
    if (name === 'poePortConf.html') {
      for (const [ports, value] of [
        [this.poeOff, 'Disable'],
        [this.poeOn, 'Enable'],
      ]) {
        for (const port of ports) {
          html = inChunk(html, /<div class="port-wrap port-led-wrap">/g, port - 1, (chunk) =>
            chunk.replace(/admin-state">[^<]*</, `admin-state">${value}<`),
          );
        }
      }
    }
    return html;
  }

  send(response, status, body, headers = {}) {
    response.writeHead(status, { 'Content-Type': 'text/html', ...headers });
    response.end(body);
  }

  async handle(request, response) {
    if (this.offline) {
      request.socket.destroy();
      return;
    }
    const url = new URL(request.url, 'http://switch');
    const body = request.method === 'POST' ? await readBody(request) : '';
    this.requests.push({ method: request.method, path: url.pathname, query: url.search, body });
    if (this.family === 'cgi') {
      return this.handleCgi(request, response, url, new URLSearchParams(body));
    }
    return this.handleIss(request, response, url, new URLSearchParams(body));
  }

  login(response, given, ok) {
    this.logins += 1;
    if (this.refuseSessions) {
      this.send(response, 200, '<html><body>Maximum number of sessions reached.</body></html>');
      return null;
    }
    if (given !== hashPassword(this.password, this.rand)) {
      const page = this.loginPage()
        .replace(
          "<div class='pwdErrStyle'></div>",
          "<div class='pwdErrStyle'>The password is invalid.</div>",
        )
        .replace(
          '<span id="loginPageErrorMsg" class="validationRed"></span>',
          '<span id="loginPageErrorMsg" class="validationRed">Invalid password</span>',
        );
      this.send(response, 200, page);
      return null;
    }
    const token = `T${Math.random().toString(36).slice(2, 12)}`;
    this.sessions.add(token);
    ok(token);
    return token;
  }

  handleCgi(request, response, url, form) {
    const cookie = /SID=([^;]+)/.exec(request.headers.cookie ?? '')?.[1];
    const authenticated = cookie && this.sessions.has(cookie);
    if (url.pathname === '/login.cgi') {
      if (request.method === 'GET') {
        return this.send(response, 200, this.loginPage());
      }
      return this.login(response, form.get('password'), (token) =>
        this.send(response, 200, '<html><head><title>Index</title></head><body></body></html>', {
          'Set-Cookie': `SID=${token}; PATH=/;HttpOnly`,
        }),
      );
    }
    if (url.pathname === '/logout.cgi') {
      this.sessions.delete(cookie);
      return this.send(response, 200, CGI_REDIRECT);
    }
    const page = CGI_PAGES[url.pathname];
    const exists = page && existsSync(new URL(`${this.model}/${page}`, FIXTURES));
    if (!exists) {
      return this.send(response, 404, 'Not Found');
    }
    if (!authenticated) {
      return this.send(response, 200, CGI_REDIRECT);
    }
    if (request.method === 'POST' && url.pathname === '/PoEPortConfig.cgi') {
      const fields = Object.fromEntries(form);
      this.posts.push(fields);
      if (fields.hash !== '0123456789abcdef0123456789abcdef') {
        return this.send(response, 200, 'ERROR');
      }
      if (fields.ACTION === 'Apply') {
        this.setPoe(Number(fields.portID) + 1, fields.ADMIN_MODE === '1');
      }
      return this.send(response, 200, 'SUCCESS');
    }
    return this.send(response, 200, this.render(page));
  }

  handleIss(request, response, url, form) {
    const gambit = url.searchParams.get('Gambit') ?? form.get('Gambit');
    const authenticated = gambit && this.sessions.has(gambit);
    if (url.pathname === '/' || url.pathname === '/index.htm') {
      return this.send(response, 200, this.loginPage());
    }
    if (url.pathname === '/homepage.html' && request.method === 'POST') {
      return this.login(response, form.get('LoginPassword'), (token) =>
        this.send(
          response,
          200,
          `<html><body><form><input type="hidden" name="Gambit" value="${token}"></form></body></html>`,
        ),
      );
    }
    if (url.pathname === '/iss/specific/logout.html') {
      this.sessions.delete(gambit);
      return this.send(response, 200, ISS_REDIRECT);
    }
    const page = ISS_PAGES[url.pathname];
    if (!page) {
      return this.send(response, 404, 'Not Found');
    }
    if (!authenticated) {
      return this.send(response, 200, ISS_REDIRECT);
    }
    if (request.method === 'POST' && url.pathname === '/iss/specific/poePortConf.html') {
      const fields = Object.fromEntries(form);
      this.posts.push(fields);
      if (fields.TYPE === 'submitPoe') {
        this.setPoe(Number(fields.PORT_NO), fields.ADMIN_STATE === '1');
      }
      return this.send(response, 200, 'SUCCESS');
    }
    return this.send(response, 200, this.render(page));
  }
}

/** Start fake switches; closed by the returned `close`. */
export async function startSwitches(...models) {
  const switches = await Promise.all(models.map((model) => new FakeSwitch({ model }).listen()));
  return switches;
}
