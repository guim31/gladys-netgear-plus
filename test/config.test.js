// -----------------------------------------------------------------------------
// Normalization of the configuration: addresses, the two password groups,
// interval, PoE control and language.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, normalizeConfig, parseHost } from '../src/config.js';

test('addresses as typed', () => {
  assert.deepEqual(parseHost('192.0.2.10'), { host: '192.0.2.10', port: 80, label: '192.0.2.10' });
  assert.deepEqual(parseHost(' http://Switch.lan:8080/ '), {
    host: 'switch.lan',
    port: 8080,
    label: 'switch.lan:8080',
  });
  for (const bad of ['', 'https://192.0.2.10', 'admin:pw@192.0.2.10', '192.0.2.10/x', 'a b']) {
    assert.equal(parseHost(bad), null, bad);
  }
});

test('two groups of switches, each with its password; duplicates and blanks handled', () => {
  const config = normalizeConfig({
    hosts: '192.0.2.10, 192.0.2.11;192.0.2.10\nnot/valid',
    password: ' secret ',
    hosts_2: '192.0.2.11 192.0.2.12',
    password_2: 'other',
  });
  assert.deepEqual(
    config.switches.map((s) => [s.label, s.password]),
    [
      ['192.0.2.10', ' secret '],
      ['192.0.2.11', ' secret '],
      ['192.0.2.12', 'other'],
    ],
  );
  assert.deepEqual(config.invalidHosts, ['not/valid']);
  assert.deepEqual(normalizeConfig({ hosts: '192.0.2.10' }).noPassword, ['192.0.2.10']);
  assert.deepEqual(normalizeConfig({ hosts: 'admin:pw@192.0.2.10' }).invalidHosts, ['…@…']);
});

test('defaults, and values from older form engines', () => {
  const config = normalizeConfig({});
  assert.equal(config.pollIntervalMs, Number(DEFAULT_CONFIG.poll_interval) * 1000);
  assert.equal(config.allowPoeControl, false);
  assert.equal(config.language, 'fr');
  assert.equal(normalizeConfig({ allow_poe_control: 'true' }).allowPoeControl, true);
  assert.equal(normalizeConfig({ poll_interval: '300' }).pollIntervalMs, 300_000);
  assert.equal(normalizeConfig({ poll_interval: '7' }).pollIntervalMs, 60_000);
  assert.equal(normalizeConfig({ language: 'it' }).language, 'fr');
});
