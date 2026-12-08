# NETGEAR Plus switches

Follows your **NETGEAR Plus switches** (Smart Managed Plus, formerly ProSAFE
Plus) on your local network, through their web interface: the link and the
traffic of each port, the power each PoE port delivers, and, if you allow it,
the PoE of a port turned on, off or restarted.

> **Developed without the hardware: feedback welcome.** The integration was
> tested against a fake switch that serves pages captured from real switches
> (from the py-netgear-plus project), not against a real switch. Please report
> what you see in the [issues](https://github.com/guim31/gladys-netgear-plus/issues)
> or on the Gladys forum.

This integration is not affiliated with NETGEAR.

## What you need

- Gladys Assistant 5.2.0 or later.
- One or more NETGEAR Plus switches of the two supported firmware families:
  - the "cgi" family: GS305EP, GS305EPP, GS308EP, GS308EPP, GS108Ev4,
    GS308Ev4;
  - the "iss" family: GS316EP, GS316EPP (MS108EUP probably too).
- The password of their web interface (printed under the switch until you
  change it), and a fixed address for each switch in your router.

Older firmware (GS105E, GS108Ev3, GS308E up to v3, pages `*.htm`), the
JGS516PE/JGS524 family and the MS305E/MS308E (JSON API) are not supported: the
connection test says so.

## Set up

### The configuration

- **Switch addresses**: the IP addresses of the switches, separated by commas
  (`192.168.1.20, 192.168.1.21`). Plain HTTP, port 80 unless you type another
  one (`192.168.1.20:8080`).
- **Password**: the password of the web interface of these switches.
- **Switch addresses (2)** and **Password (2)**: optional, a second group of
  switches with another password.
- **Refresh interval**: how often each switch is read, 1 minute by default.
- **Allow PoE control**: off by default. Ticked, Gladys can turn the PoE of a
  port on or off and restart a port: a camera or an access point powered by
  the switch loses its power. Untick it to stay read only.
- **Language of the names**: the language of the feature names, set when a
  switch is added to Gladys.

Then use **Test the connection**: it logs in to every switch again and gives,
for each one, its model, its firmware and its ports up, or what goes wrong.

### Adding the switches

Each switch that answers appears in the **Discovery** tab of the integration.
Add it: its features receive their values at the next reading.

## The devices

One device per switch, named as in its web interface (or after its model). It
is identified by its serial number: changing its address keeps its history.

### The switch

- **Online**: 1 while the switch answers.
- **PoE power (total)**: the power delivered by all the PoE ports, in watts.

### The ports

For each port (the names say "Port 3 link", "Port 3 speed"…):

- **link**: 1 when a cable is connected and the link is up;
- **speed**: the speed of the link in Mbit/s, 0 without link;
- **received** and **sent**: the traffic of the port in Mbit/s, averaged over
  the refresh interval (from the byte counters of two readings);
- on a PoE port, **PoE**: 1 when its PoE is enabled (a switch you can use
  only when PoE control is allowed), and **PoE power**: what it delivers, in
  watts.

After ticking or unticking **Allow PoE control**, use **Update** on the switch
in the Discovery tab so that the PoE features follow.

## Dashboard

The **NETGEAR switch** widget shows a switch (the one chosen in its settings,
else the first one): the ports up, the total PoE power, then a row per
connected port with its speed and its PoE power ("All the ports" in
**Ports shown** lists every port, 10 at most). **Show the PoE power** hides the
PoE figures. When PoE control is allowed, a **Restart a PoE port** button asks
for the port, then for a confirmation; **Show the restart button** hides it.

## Scenes

### Triggers

- **Switch port down**: a port with a link at the previous reading has lost
  it (cable unplugged, device off or crashed). Filters: the switch and the
  port, empty for any. Variables: the switch, the port and its name. A PoE
  command of the integration never fires it for its port, during a few
  minutes.
- **Switch unreachable**: a switch no longer answers, two readings in a row.
  Variables: the switch and the reason.
- **Switch reachable again**: it answers again, with the length of the outage
  in minutes.

### Actions

Both are refused (the scene logs it and continues) unless **Allow PoE
control** is ticked:

- **Turn the PoE of a port on or off**: the switch, the port number, on or off.
- **Restart a PoE port**: cuts the PoE of the port for a moment; the device it
  powers restarts.

### Scene ideas

- "Switch port down" on the port of a camera → a notification with
  `{{triggerEvent.data.port_name}}`.
- Every night at 1 am, **Turn the PoE of a port on or off** off on the port of
  an access point, on again at 7 am.
- An access point no longer answers a ping → **Restart a PoE port**.

## How often the switches are read

Every refresh interval, each switch is read: its dashboard page, its port
statistics and, on a PoE model, its two PoE pages. The session is kept between
two readings. Only the values that change are sent to Gladys.

## Troubleshooting

- **Password refused by the switch**: check the password in the web interface
  of the switch. After a refusal, the integration waits 5 minutes before
  trying again (a switch may lock its interface after a few failed logins).
- **Too many sessions open**: these switches hold very few sessions. Log out
  of the web interface in your browser, or wait for its session to expire.
- **Model or firmware not supported**: the switch answers, but not with the
  pages of the two supported families (see "What you need").
- **The switch does not answer at this address**: check the address and that
  Gladys reaches the network of the switch.
- With `LOG_LEVEL=debug`, the logs show every reading.

## Limits

- The web interface of a NETGEAR Plus switch has one session at a time on
  some models: logging in from your browser may log the integration out, and
  the other way round. The integration logs in again at the next reading.
- The password travels on your network as an MD5 hash and the session
  in plain HTTP: this is how the switch works.
- The traffic is an average over the refresh interval, not an instant value.
- Ports, PoE and names are read; VLANs, port settings, LEDs and the reboot of
  the switch are not managed.
- Credits: the protocol and the captured pages come from
  [py-netgear-plus](https://github.com/foxey/py-netgear-plus) (Apache 2.0),
  the library of the Home Assistant "NETGEAR Plus" integration.
