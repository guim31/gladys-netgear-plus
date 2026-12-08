# NETGEAR Plus switches for Gladys Assistant

An external integration for [Gladys Assistant](https://gladysassistant.com)
that reads **NETGEAR Plus switches** (Smart Managed Plus, formerly ProSAFE
Plus: GS305EP, GS308EP, GS316EP, GS108Ev4…) through their web interface, over
your local network (these switches have no API):

- one device per switch: online, total PoE power, and for each port its link,
  its speed, its traffic received and sent (Mbit/s), and on a PoE port its PoE
  state and the power it delivers;
- **PoE control**, off by default: turn the PoE of a port on or off, restart a
  PoE port (power cycle), from the device, a scene or the widget;
- **scene triggers**: switch port down, switch unreachable, switch reachable
  again; **scene actions**: turn the PoE of a port on or off, restart a PoE
  port;
- a **dashboard widget**: the ports of a switch, its PoE power, a button to
  restart a PoE port.

Two firmware families are supported: the "cgi" pages (GS305EP(P),
GS308EP(P), GS108Ev4, GS308Ev4) and the "iss" pages (GS316EP(P)). Older
`*.htm` firmware (GS105E, GS108Ev3, GS308E v1–v3), the JGS5xx family and the
MS305E/MS308E are not supported.

Not to be confused with
[William-De71/gladys-netgear](https://github.com/William-De71/gladys-netgear),
which covers NETGEAR **routers**: this one covers the Plus **switches**.

> **Developed without the hardware: feedback welcome.** It was built and
> tested against a fake switch that serves pages captured from real switches
> (by the py-netgear-plus project) and plays their login, not against a real
> switch. Please report what you see in the
> [issues](https://github.com/guim31/gladys-netgear-plus/issues) or on the
> [Gladys forum](https://community.gladysassistant.com).

## Requirements

- Gladys Assistant 5.2.0 or later.
- NETGEAR Plus switches reachable from Gladys in HTTP, with a fixed address,
  and the password of their web interface.

## Installation

In Gladys: **Integrations → Install from GitHub**, with the address of this
repository: `https://github.com/guim31/gladys-netgear-plus`. Then type the
addresses of the switches and their password, click **Test the connection**,
and add the switches from the **Discovery** tab. The full documentation is in
[docs/en.md](docs/en.md) (also in [French](docs/fr.md), [German](docs/de.md)
and [Spanish](docs/es.md)).

## Limits

- Some models hold a single web session: logging in from a browser may log
  the integration out (it logs in again at the next reading), and the other
  way round.
- The traffic is an average over the refresh interval (30 s to 5 min).
- VLANs, port settings, LEDs and the reboot of the switch are not managed.
- The web interface is plain HTTP: the password travels as an MD5 hash, the
  session in clear, as with the browser.

## Development

```bash
npm ci
npm run format:check && npm run lint && npm test
npx -y github:GladysAssistant/integration-store --skip-image-check .
```

The tests run against the fake Gladys of the SDK and a fake switch, a real
HTTP server on 127.0.0.1 (`test/helpers/fakeSwitch.js`) serving the pages in
`test/fixtures/switches/` (anonymized: addresses, serial numbers, MAC
addresses, names). Project rules: [CLAUDE.md](CLAUDE.md).

## Credits

- [py-netgear-plus](https://github.com/foxey/py-netgear-plus) (Apache-2.0), by
  Michiel Fokke and its contributors, the library of the Home Assistant
  "NETGEAR Plus" integration: the login (password hashed with the "rand" of
  the login page), the pages of each firmware family, and the captured pages
  used as test fixtures.
- Cover: the NETGEAR logo, from
  [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Netgear_logo_2014.svg)
  (public domain as a simple logo; a trademark of NETGEAR, Inc.).
- Started from the official
  [Gladys integration template](https://github.com/GladysAssistant/integration-template-js).

This integration is not affiliated with NETGEAR. NETGEAR, ProSAFE and Smart
Managed Plus are trademarks of NETGEAR, Inc.

## License

[Apache-2.0](LICENSE)
