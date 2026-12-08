// -----------------------------------------------------------------------------
// The switch client and the readers of its pages, against the fake switch
// (test/helpers/fakeSwitch.js), which serves pages captured from real
// switches and plays their login: the two firmware families, a refused
// password, too many sessions, an expired session, an address that does not
// answer, and the PoE commands (what they post).
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FakeSwitch, PASSWORD } from './helpers/fakeSwitch.js';
import { SwitchClient, hashPassword, looksPoe, merge } from '../src/netgear/client.js';
import { ERROR_KINDS } from '../src/netgear/errors.js';
import {
  cleanText,
  isLoginRedirect,
  parseCgiDashboard,
  parseIssDashboard,
  parseLoginPage,
  speedMbps,
} from '../src/netgear/parse.js';

const fixture = (path) =>
  readFileSync(new URL(`./fixtures/switches/${path}`, import.meta.url), 'utf8');

async function client(t, model, { password = PASSWORD } = {}) {
  const fake = await new FakeSwitch({ model }).listen();
  t.after(() => fake.close());
  return {
    fake,
    client: new SwitchClient({ target: { host: '127.0.0.1', port: fake.port }, password }),
  };
}

test('the password is hashed as the login page of the switch does', () => {
  assert.equal(merge('abc', '12345'), 'a1b2c345');
  assert.equal(merge('', '12'), '12');
  // MD5 of "p1a2s3s4word", computed independently (Python hashlib, py-netgear-plus merge).
  assert.equal(hashPassword('password', '1234'), '6971092b25576d0b9c254b1216deb1fa');
  assert.equal(hashPassword('plain', null), 'plain', 'no rand: the password as typed');
});

test('the login pages of the two families', () => {
  assert.deepEqual(parseLoginPage(fixture('GS308EP/login.cgi')), {
    rand: '990464497',
    form: 'cgi',
    model: 'GS308EP',
  });
  assert.deepEqual(parseLoginPage(fixture('GS316EPP/index.htm')), {
    rand: '1127757600',
    form: 'iss',
    model: 'GS316EPP',
  });
  assert.equal(isLoginRedirect(fixture('GS308EP/dashboard.cgi')), false);
  assert.equal(isLoginRedirect(fixture('GS316EPP/dashboard.html')), false);
  assert.equal(isLoginRedirect(fixture('GS308EP/login.cgi')), true);
});

test('the dashboards: identity and ports', () => {
  const cgi = parseCgiDashboard(fixture('GS308EP/dashboard.cgi'));
  assert.equal(cgi.model, 'GS308EP');
  assert.equal(cgi.serial, '4XA0000000001');
  assert.equal(cgi.firmware, 'V1.0.1.4');
  assert.equal(cgi.ports.length, 8);
  assert.deepEqual(cgi.ports[0], { port: 1, link: true, speedMbps: 1000, name: 'wax610b' });
  assert.deepEqual(cgi.ports[4], { port: 5, link: false, speedMbps: 0, name: '' });
  const iss = parseIssDashboard(fixture('GS316EPP/dashboard.html'));
  assert.equal(iss.model, 'GS316EPP');
  assert.equal(iss.serial, '4XA0000000002');
  assert.equal(iss.firmware, '1.0.4.4');
  assert.equal(iss.ports.length, 16);
  assert.deepEqual(
    iss.ports.filter((p) => p.link).map((p) => [p.port, p.speedMbps]),
    [
      [1, 100],
      [2, 1000],
      [15, 100],
    ],
  );
  assert.equal(speedMbps('2.5G full'), 2500);
  assert.equal(speedMbps('No Speed'), 0);
  assert.equal(cleanText(' a&nbsp;-&nbsp;<b>b</b> &amp; c '), 'a - b & c');
  assert.equal(looksPoe('GS308EP'), true);
  assert.equal(looksPoe('MS108EUP'), true);
  assert.equal(looksPoe('GS108Ev4'), false);
});

test('cgi family: a full reading, PoE included, in one session', async (t) => {
  const { fake, client: c } = await client(t, 'GS308EP');
  const reading = await c.read();
  assert.equal(reading.family, 'cgi');
  assert.equal(reading.model, 'GS308EP');
  assert.equal(reading.ports.length, 8);
  assert.deepEqual(reading.ports[0], {
    port: 1,
    link: true,
    speedMbps: 1000,
    name: 'wax610b',
    rxBytes: 125 * 2 ** 32 + 3349161166,
    txBytes: 58 * 2 ** 32 + 35078204,
    poe: { enabled: true, powerW: 5.8, status: 'Delivering Power' },
  });
  assert.equal(reading.ports[6].poe.enabled, false);
  await c.read();
  assert.equal(fake.logins, 1, 'the session is kept between readings');
});

test('iss family: the Gambit token travels with every page', async (t) => {
  const { fake, client: c } = await client(t, 'GS316EPP');
  const reading = await c.read();
  assert.equal(reading.family, 'iss');
  assert.equal(reading.ports.length, 16);
  assert.equal(reading.ports.filter((p) => p.poe).length, 15);
  assert.equal(reading.ports[15].poe, null, 'port 16 has no PoE');
  assert.deepEqual(reading.ports[0].poe, {
    enabled: true,
    powerW: 1.6,
    status: 'Delivering Power',
  });
  const pages = fake.requests.filter((r) => r.path.startsWith('/iss/specific/'));
  assert.ok(
    pages.every((r) => /Gambit=T/.test(r.query)),
    'Gambit on every page',
  );
  assert.deepEqual(
    fake.requests.slice(0, 3).map((r) => [r.method, r.path]),
    [
      ['GET', '/login.cgi'],
      ['GET', '/wmi/login'],
      ['GET', '/'],
    ],
    'the login page is looked for',
  );
});

test('a switch without PoE is never asked for the PoE pages', async (t) => {
  const { fake, client: c } = await client(t, 'GS108Ev4');
  const reading = await c.read();
  assert.ok(reading.ports.every((p) => p.poe === null));
  assert.equal(fake.requests.filter((r) => /PoE|Poe/.test(r.path)).length, 0);
});

test('a refused password, too many sessions: no session, the right kind', async (t) => {
  const { fake, client: c } = await client(t, 'GS308EP', { password: 'wrong' });
  await assert.rejects(
    c.read(),
    (err) => err.kind === ERROR_KINDS.AUTH && !/wrong/.test(err.message),
  );
  fake.password = 'wrong';
  fake.refuseSessions = true;
  await assert.rejects(c.read(), (err) => err.kind === ERROR_KINDS.SESSIONS);
  const iss = await client(t, 'GS316EPP', { password: 'wrong' });
  await assert.rejects(iss.client.read(), (err) => err.kind === ERROR_KINDS.AUTH);
});

test('an expired session is opened again once', async (t) => {
  for (const model of ['GS308EP', 'GS316EPP']) {
    const { fake, client: c } = await client(t, model);
    await c.read();
    fake.expireSessions();
    const reading = await c.read();
    assert.equal(reading.ports.length > 0, true);
    assert.equal(fake.logins, 2, model);
  }
});

test('nothing at the address, or not a NETGEAR Plus switch', async (t) => {
  const { fake, client: c } = await client(t, 'GS308EP');
  await fake.close();
  await assert.rejects(c.read(), (err) => err.kind === ERROR_KINDS.UNREACHABLE);
  const other = await new FakeSwitch({ model: 'GS308EP' }).listen();
  t.after(() => other.close());
  other.handle = async (request, response) => {
    response.writeHead(404);
    response.end('Not Found');
  };
  const c2 = new SwitchClient({ target: { host: '127.0.0.1', port: other.port }, password: 'x' });
  await assert.rejects(c2.read(), (err) => err.kind === ERROR_KINDS.UNSUPPORTED);
  const offline = await new FakeSwitch({ model: 'GS308EP' }).listen();
  t.after(() => offline.close());
  offline.offline = true;
  const c3 = new SwitchClient({ target: { host: '127.0.0.1', port: offline.port }, password: 'x' });
  await assert.rejects(c3.read(), (err) => err.kind === ERROR_KINDS.UNREACHABLE);
});

test('cgi family: PoE off and on keep the other settings of the port, with the form hash', async (t) => {
  const { fake, client: c } = await client(t, 'GS308EP');
  await c.read();
  await c.setPoe(3, false);
  assert.deepEqual(fake.posts.at(-1), {
    ACTION: 'Apply',
    portID: '2',
    ADMIN_MODE: '0',
    PORT_PRIO: '0',
    POW_MOD: '3',
    POW_LIMT_TYP: '2',
    DETEC_TYP: '2',
    DISCONNECT_TYP: '2',
    hash: '0123456789abcdef0123456789abcdef',
  });
  assert.equal((await c.read()).ports[2].poe.enabled, false);
  await c.setPoe(3, true);
  assert.equal((await c.read()).ports[2].poe.enabled, true);
  await c.cyclePoe(5);
  assert.deepEqual(fake.posts.at(-1), {
    ACTION: 'Reset',
    port4: 'checked',
    hash: '0123456789abcdef0123456789abcdef',
  });
  await assert.rejects(c.setPoe(9, true), (err) => err.kind === ERROR_KINDS.PROTOCOL);
});

test('iss family: PoE commands with the Gambit token', async (t) => {
  const { fake, client: c } = await client(t, 'GS316EPP');
  await c.read();
  await c.setPoe(2, false);
  const post = fake.posts.at(-1);
  assert.equal(post.TYPE, 'submitPoe');
  assert.equal(post.PORT_NO, '2');
  assert.equal(post.ADMIN_STATE, '0');
  assert.equal(post.POWER_LIMIT_VALUE, '300', 'the current limit, 30.0 W');
  assert.match(post.Gambit, /^T/);
  assert.equal((await c.read()).ports[1].poe.enabled, false);
  await c.cyclePoe(3);
  assert.deepEqual(
    { TYPE: fake.posts.at(-1).TYPE, PoePort: fake.posts.at(-1).PoePort },
    { TYPE: 'resetPoe', PoePort: '001000000000000' },
  );
});

test('a refused PoE change is an error, never a silent success', async (t) => {
  const { fake, client: c } = await client(t, 'GS308EP');
  await c.read();
  const original = fake.handleCgi.bind(fake);
  fake.handleCgi = (request, response, url, form) => {
    if (request.method === 'POST' && url.pathname === '/PoEPortConfig.cgi') {
      return fake.send(response, 200, 'ERROR');
    }
    return original(request, response, url, form);
  };
  await assert.rejects(c.setPoe(1, false), (err) => err.kind === ERROR_KINDS.PROTOCOL);
});

test('logout closes the session on the switch', async (t) => {
  const { fake, client: c } = await client(t, 'GS308EP');
  await c.read();
  assert.equal(fake.sessions.size, 1);
  await c.logout();
  assert.equal(fake.sessions.size, 0);
});

test('a failed first PoE probe is not taken for "no PoE"', async (t) => {
  const { fake, client: c } = await client(t, 'GS308EP');
  const original = fake.handleCgi.bind(fake);
  let fail = true;
  fake.handleCgi = (request, response, url, form) =>
    fail && url.pathname === '/PoEPortConfig.cgi'
      ? fake.send(response, 500, 'busy')
      : original(request, response, url, form);
  assert.ok((await c.read()).ports.every((p) => p.poe === null));
  fail = false;
  assert.equal((await c.read()).ports.filter((p) => p.poe).length, 8);
});

test('iss family: no power limit read on the page, no PoE change sent', async (t) => {
  const { fake, client: c } = await client(t, 'GS316EPP');
  await c.read();
  const render = fake.render.bind(fake);
  fake.render = (name) =>
    name === 'poePortConf.html'
      ? render(name).replace(
          /class="bold-title Power-Limit-text">[^<]*</g,
          'class="bold-title Power-Limit-text"><',
        )
      : render(name);
  await assert.rejects(
    c.setPoe(2, false),
    (err) => err.kind === ERROR_KINDS.SETTING_UNREAD && /port 2/.test(err.message),
  );
  assert.equal(fake.posts.length, 0, 'nothing posted');
  await c.cyclePoe(2); // a power cycle sends no limit
  assert.equal(fake.posts.at(-1).TYPE, 'resetPoe');
});
