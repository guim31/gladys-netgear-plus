// -----------------------------------------------------------------------------
// The hub against fake switches and the SDK's fake Gladys: discovery, states
// and traffic rates, the scene triggers, the connection status, the PoE
// commands (refused unless allowed), the scene actions, the widget and the
// connection test.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { configFor, createAll, createWorld, ids, later } from './helpers/world.js';

async function world(t, options) {
  const w = await createWorld(options);
  t.after(() => w.close());
  return w;
}

const poeFeature = (w, port, model = 'GS308EP') => {
  const device = w.fake.discoveredDevices.find(
    (d) => d.external_id === ids(w.gladys, model).device,
  );
  return {
    device,
    feature: device.features.find((f) => f.external_id.endsWith(`port_${port}_poe`)),
  };
};

test('a switch is discovered with its ports, and its states published once added', async (t) => {
  const w = await world(t);
  const [device] = w.fake.discoveredDevices;
  assert.equal(device.name, 'NETGEAR GS308EP');
  assert.equal(device.model, 'NETGEAR GS308EP');
  assert.equal(device.should_poll, false);
  assert.deepEqual(device.params, [
    { name: 'SWITCH_ADDRESS', value: w.switch.address },
    { name: 'SERIAL_NUMBER', value: '4XA0000000001' },
  ]);
  // online, PoE total, 8 × (link, speed, rx, tx), 8 × (PoE, PoE power)
  assert.equal(device.features.length, 2 + 8 * 4 + 8 * 2);
  assert.equal(w.fake.states.length, 0, 'nothing published before the device is added');
  await createAll(w);
  const id = ids(w.gladys);
  assert.equal(w.fake.lastState(id.feature('online')), 1);
  assert.equal(w.fake.lastState(id.feature('port_1_link')), 1);
  assert.equal(w.fake.lastState(id.feature('port_5_link')), 0);
  assert.equal(w.fake.lastState(id.feature('port_5_speed')), 0);
  assert.equal(w.fake.lastState(id.feature('port_1_speed')), 1000);
  assert.equal(w.fake.lastState(id.feature('poe_power')), 20.3);
  assert.equal(w.fake.lastState(id.feature('port_7_poe')), 0);
  assert.equal(w.fake.lastState(id.feature('port_1_rx')), undefined, 'a rate needs two readings');
  // The second capture of the counters, one minute later: Mbit/s.
  w.switch.capture = 1;
  await later(w, 1);
  assert.equal(w.fake.lastState(id.feature('port_1_rx')), 0.32);
  assert.equal(w.fake.lastState(id.feature('port_1_tx')), 0.27);
  assert.equal(w.fake.lastState(id.feature('port_5_rx')), 0);
  // Nothing changed: nothing published again.
  const count = w.fake.states.length;
  await later(w, 1);
  assert.ok(
    w.fake.states.length - count <= 16,
    'only the rates (now 0) are published again, not the unchanged values',
  );
});

test('the states are published again when the device is added after its first reading', async (t) => {
  const w = await world(t);
  await later(w, 1);
  const [device] = w.fake.discoveredDevices;
  await w.fake.deviceCreated(device);
  assert.equal(w.fake.lastState(ids(w.gladys).feature('port_1_link')), 1);
  assert.ok(w.fake.widgetRefreshes.includes('switch'));
});

test('"port down" fires once per transition, with the port and its name', async (t) => {
  const w = await world(t);
  w.switch.setPortDown(3);
  await later(w, 1);
  await later(w, 1);
  const events = w.fake.sceneEvents.filter((e) => e.key === 'port_down');
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].data, {
    switch: ids(w.gladys).device,
    switch_name: 'NETGEAR GS308EP',
    port: 3,
    port_name: 'nas',
  });
  w.switch.setPortDown(3, false);
  await later(w, 1);
  assert.equal(w.fake.sceneEvents.filter((e) => e.key === 'port_down').length, 1);
});

test('"switch unreachable" after two readings without answer, then "switch reachable again"', async (t) => {
  const w = await world(t);
  await createAll(w);
  w.switch.offline = true;
  await later(w, 1);
  assert.equal(w.fake.sceneEvents.length, 0, 'one missed reading is not an outage');
  await later(w, 1);
  const down = w.fake.sceneEvents.filter((e) => e.key === 'switch_unreachable');
  assert.equal(down.length, 1);
  assert.equal(down[0].data.switch, ids(w.gladys).device);
  assert.equal(down[0].data.switch_name, 'NETGEAR GS308EP');
  assert.equal(w.fake.lastState(ids(w.gladys).feature('online')), 0);
  assert.equal(
    w.fake.transports.at(-1)?.transport ?? w.fake.transports.at(-1)?.[0]?.transport,
    'unreachable',
  );
  await later(w, 1);
  assert.equal(w.fake.sceneEvents.filter((e) => e.key === 'switch_unreachable').length, 1);
  w.switch.offline = false;
  await later(w, 10);
  const back = w.fake.sceneEvents.filter((e) => e.key === 'switch_back');
  assert.equal(back.length, 1);
  assert.equal(back[0].data.down_minutes, 12);
  assert.equal(w.fake.lastState(ids(w.gladys).feature('online')), 1);
  // The integration stays "connected": an unreachable switch shows on its device.
  assert.equal(w.fake.connectionStatus.connected, true);
});

test('connection status: what is missing, in the four languages', async (t) => {
  const empty = await world(t, { config: {} });
  assert.equal(empty.fake.connectionStatus.connected, false);
  assert.match(empty.fake.connectionStatus.message.fr, /adresse et le mot de passe/);
  const invalid = await world(t, { config: { hosts: 'https://bad host', password: 'x' } });
  assert.match(invalid.fake.connectionStatus.message.en, /not understood/);
  const noPassword = await world(t, { config: { hosts: '192.0.2.5' } });
  assert.match(noPassword.fake.connectionStatus.message.de, /Kein Passwort für 192\.0\.2\.5/);
});

test('a refused password is shown, not retried at every reading', async (t) => {
  const w = await world(t, { extraConfig: { password: 'wrong' } });
  const status = w.fake.connectionStatus;
  assert.equal(status.connected, false);
  assert.deepEqual(Object.keys(status.message).sort(), ['de', 'en', 'es', 'fr']);
  assert.match(status.message.fr, /mot de passe refusé/);
  const logins = w.switch.logins;
  await later(w, 1);
  await later(w, 1);
  assert.equal(w.switch.logins, logins, 'no new attempt before the retry delay');
  await later(w, 5);
  assert.equal(w.switch.logins, logins + 1);
});

test('PoE control off (the default): every command is refused in red', async (t) => {
  const w = await world(t);
  await createAll(w);
  const { device, feature } = poeFeature(w, 1);
  assert.equal(feature.read_only, true);
  const ack = await w.fake.setValue(device, feature, 0);
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /Autoriser la commande du PoE/);
  for (const [key, fields] of [
    ['set_poe_port', { switch: device.external_id, port: 1, state: 'off' }],
    ['power_cycle_poe_port', { switch: device.external_id, port: 1 }],
  ]) {
    const sceneAck = await w.fake.sceneAction(key, fields);
    assert.equal(sceneAck.success, false, key);
    assert.match(sceneAck.error.fr, /commande du PoE est désactivée/, key);
  }
  assert.equal(w.switch.posts.length, 0, 'nothing reached the switch');
});

test('PoE control allowed: the feature, the scene actions and their failures', async (t) => {
  const w = await world(t, { extraConfig: { allow_poe_control: true } });
  await createAll(w);
  const { device, feature } = poeFeature(w, 2);
  assert.equal(feature.read_only, false);
  assert.equal(feature.has_feedback, true);
  let ack = await w.fake.setValue(device, feature, 0);
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.equal(w.fake.lastState(feature.external_id), 0, 'shown at once');
  await later(w, 1);
  assert.equal(w.fake.lastState(feature.external_id), 0, 'confirmed by the next reading');
  assert.equal(w.fake.sceneEvents.filter((e) => e.key === 'port_down').length, 0);

  ack = await w.fake.sceneAction('set_poe_port', {
    switch: device.external_id,
    port: 2,
    state: 'on',
  });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  ack = await w.fake.sceneAction('power_cycle_poe_port', { switch: device.external_id, port: 4 });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.equal(w.switch.posts.at(-1).ACTION, 'Reset');

  // A port without PoE, an unknown switch, a read-only feature: refused in red.
  ack = await w.fake.sceneAction('power_cycle_poe_port', { switch: device.external_id, port: 12 });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /port 12 de ce switch n'a pas de PoE/);
  ack = await w.fake.sceneAction('power_cycle_poe_port', { switch: 'ext:other:switch:x', port: 1 });
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /Switch not found/);
  const link = device.features.find((f) => f.external_id.endsWith('port_1_link'));
  ack = await w.fake.setValue(device, link, 0);
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /Lecture seule/);

  // The switch refuses: a red message naming the switch.
  w.switch.offline = true;
  ack = await w.fake.sceneAction('power_cycle_poe_port', { switch: device.external_id, port: 1 });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /ne répond pas/);
});

test('a PoE command never fires "port down" for its port (no scene loop)', async (t) => {
  const w = await world(t, { extraConfig: { allow_poe_control: true } });
  await createAll(w);
  const { device } = poeFeature(w, 1);
  await w.fake.sceneAction('power_cycle_poe_port', { switch: device.external_id, port: 1 });
  w.switch.setPortDown(1);
  w.switch.setPortDown(2);
  await later(w, 1);
  const events = w.fake.sceneEvents.filter((e) => e.key === 'port_down');
  assert.deepEqual(
    events.map((e) => e.data.port),
    [2],
    'port 2 went down on its own, port 1 after the command',
  );
});

test('the widget: valid content, the restart button only when PoE control is allowed', async (t) => {
  const off = await world(t);
  let ack = await off.fake.widgetGet('switch', { settings: {}, language: 'fr' });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.deepEqual(validateWidgetContent(ack.data.content), []);
  assert.equal(
    ack.data.content.components.some((c) => c.type === 'button'),
    false,
  );
  const status = ack.data.content.components.find((c) => c.type === 'status');
  assert.equal(status.items.length, 5, 'the connected ports');
  assert.equal(status.items[0].label, 'Port 1 · wax610b');
  assert.equal(status.items[0].value, '1000 Mbit/s · 5.8 W');

  const on = await world(t, { extraConfig: { allow_poe_control: true } });
  ack = await on.fake.widgetGet('switch', { settings: { ports: 'all' }, language: 'en' });
  assert.deepEqual(validateWidgetContent(ack.data.content), []);
  assert.equal(ack.data.content.components.find((c) => c.type === 'status').items.length, 8);
  const button = ack.data.content.components.find((c) => c.type === 'button');
  assert.equal(button.action.confirm, true);
  assert.equal(button.action.fields[0].options.length, 8);
  ack = await on.fake.widgetAction('switch', 'power_cycle', button.action.params, {
    settings: {},
    values: { port: '3' },
  });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.equal(on.switch.posts.at(-1).port2, 'checked');
  ack = await on.fake.widgetAction('switch', 'power_cycle', button.action.params, { settings: {} });
  assert.equal(ack.success, false, 'an older core sends no values');
  ack = await on.fake.widgetGet('switch', { settings: { show_restart: false }, language: 'en' });
  assert.equal(
    ack.data.content.components.some((c) => c.type === 'button'),
    false,
  );
});

test('the widget of a 16-port switch, and of an unreachable one', async (t) => {
  const w = await world(t, { models: ['GS316EPP'] });
  let ack = await w.fake.widgetGet('switch', { settings: { ports: 'all' }, language: 'de' });
  assert.deepEqual(validateWidgetContent(ack.data.content), []);
  assert.equal(ack.data.content.components.find((c) => c.type === 'status').items.length, 10);
  assert.ok(ack.data.content.components.some((c) => c.text === '+6 weitere Ports'));
  w.switch.offline = true;
  await later(w, 1);
  ack = await w.fake.widgetGet('switch', { settings: {}, language: 'es' });
  assert.deepEqual(validateWidgetContent(ack.data.content), []);
  assert.ok(
    ack.data.content.components.some((c) => c.type === 'text' && /no responde/.test(c.text)),
  );
});

test('"Test the connection" reports every switch, and fails in red when one fails', async (t) => {
  const w = await world(t, { models: ['GS308EP', 'GS316EPP'] });
  let ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.match(
    ack.data.message.fr,
    /NETGEAR GS308EP \(127\.0\.0\.1:\d+\) : GS308EP, firmware V1\.0\.1\.4, 5 ports actifs sur 8/,
  );
  assert.match(ack.data.message.fr, /PoE : 1\.6 W sur 15 ports/);
  w.switches[1].password = 'changed';
  ack = await w.fake.action('test_connection', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /password refused by the switch/);
});

test('a switch removed from the configuration is logged out', async (t) => {
  const w = await world(t, { models: ['GS308EP', 'GS108Ev4'] });
  assert.equal(w.switches[1].sessions.size, 1);
  await w.fake.configUpdated(configFor([w.switches[0]], { language: 'en' }));
  assert.equal(w.switches[1].sessions.size, 0);
  assert.equal(w.fake.discoveredDevices.length, 1);
});

test('set_poe_port takes "on" or "off" only: anything else never cuts the power', async (t) => {
  const w = await world(t, { extraConfig: { allow_poe_control: true } });
  await createAll(w);
  const { device } = poeFeature(w, 1);
  let ack = await w.fake.sceneAction('set_poe_port', {
    switch: device.external_id,
    port: 1,
    state: 'ON',
  });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  assert.equal(w.switch.posts.at(-1).ADMIN_MODE, '1');
  const posts = w.switch.posts.length;
  ack = await w.fake.sceneAction('set_poe_port', {
    switch: device.external_id,
    port: 1,
    state: '1',
  });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /État du PoE incompris/);
  assert.equal(w.switch.posts.length, posts);
});

test('no "port down" burst when a switch comes back from an outage', async (t) => {
  const w = await world(t);
  w.switch.offline = true;
  await later(w, 1);
  await later(w, 1);
  w.switch.offline = false;
  for (const port of [1, 2, 3, 4]) {
    w.switch.setPortDown(port); // the devices are still starting
  }
  await later(w, 1);
  assert.equal(w.fake.sceneEvents.filter((e) => e.key === 'port_down').length, 0);
});

test('a session is closed before the client is dropped, and an unsupported switch is not retried at once', async (t) => {
  const w = await world(t);
  const fake = w.switch;
  const original = fake.handleCgi.bind(fake);
  fake.handleCgi = (request, response, url, form) =>
    url.pathname === '/dashboard.cgi'
      ? fake.send(response, 404, 'Not Found')
      : original(request, response, url, form);
  fake.expireSessions();
  await later(w, 1);
  assert.equal(fake.sessions.size, 0, 'logged out');
  const logins = fake.logins;
  await later(w, 1);
  assert.equal(fake.logins, logins, 'not retried before the delay');
  assert.match(w.fake.connectionStatus.message.en, /not supported/);
});

test('the traffic rates are published on a real change only, within 240 states a minute', async (t) => {
  const w = await world(t, { models: ['GS316EPP', 'GS308EP', 'GS108Ev4'] });
  await createAll(w);
  for (const s of w.switches) {
    s.capture = 1;
  }
  w.hub.sent = [];
  await later(w, 0.5);
  await later(w, 0.5);
  assert.ok(w.hub.sent.length <= 240, `${w.hub.sent.length} states in a minute`);
});

test('PoE pages failing for one reading: the PoE features stay, nothing published without them', async (t) => {
  const w = await world(t, { connect: false });
  const fake = w.switch;
  const original = fake.handleCgi.bind(fake);
  let fail = true;
  fake.handleCgi = (request, response, url, form) =>
    fail && url.pathname === '/PoEPortConfig.cgi'
      ? fake.send(response, 500, 'busy')
      : original(request, response, url, form);
  await w.gladys.connect();
  await w.app.ready;
  assert.equal(w.fake.discoveredDevices.length, 0, 'not published while its PoE is unknown');
  fail = false;
  await later(w, 1);
  const count = () =>
    w.fake.discoveredDevices[0].features.filter((f) => f.external_id.endsWith('_poe')).length;
  assert.equal(count(), 8);
  const publications = w.fake.requests.filter((r) => /discover/.test(r.path)).length;
  fail = true;
  w.hub.switches.values().next().value.client.hasPoe = null; // a new probe, as after a new login
  await later(w, 1);
  assert.equal(count(), 8, 'the PoE features of the last reading are kept');
  assert.equal(
    w.fake.requests.filter((r) => /discover/.test(r.path)).length,
    publications,
    'no new publication without PoE',
  );
});

test('a traffic rate going to 0 or leaving 0 is always published', async (t) => {
  const w = await world(t);
  await createAll(w);
  const rx = ids(w.gladys).feature('port_1_rx');
  const state = w.hub.switches.values().next().value;
  state.rates.set(1, { rx: 0.05, tx: 0 });
  await w.hub.publishStates();
  assert.equal(w.fake.lastState(rx), 0.05, 'from 0');
  state.rates.set(1, { rx: 0, tx: 0 });
  await w.hub.publishStates();
  assert.equal(w.fake.lastState(rx), 0, 'to 0');
  state.rates.set(1, { rx: 0.03, tx: 0 });
  await w.hub.publishStates();
  state.rates.set(1, { rx: 0.06, tx: 0 });
  await w.hub.publishStates();
  assert.equal(w.fake.lastState(rx), 0.03, 'a small move stays under the dead band');
});

test('a PoE command refused because the power limit is unreadable says so, in red', async (t) => {
  const w = await world(t, { models: ['GS316EPP'], extraConfig: { allow_poe_control: true } });
  await createAll(w);
  const render = w.switch.render.bind(w.switch);
  w.switch.render = (name) =>
    name === 'poePortConf.html'
      ? render(name).replace(
          /class="bold-title Power-Limit-text">[^<]*</g,
          'class="bold-title Power-Limit-text"><',
        )
      : render(name);
  const device = w.fake.discoveredDevices[0];
  const ack = await w.fake.sceneAction('set_poe_port', {
    switch: device.external_id,
    port: 1,
    state: 'off',
  });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /limite de puissance du port illisible.*commande non envoyée/);
  assert.equal(w.switch.posts.length, 0);
});
