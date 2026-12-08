# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-08

### Added

- NETGEAR Plus switches (GS305EP, GS308EP, GS316EP, GS108Ev4…) read through
  their web interface, two firmware families ("cgi" and "iss" pages), several
  switches in two password groups.
- One device per switch: online, total PoE power, and per port its link, its
  speed, its traffic received and sent, its PoE state and PoE power.
- PoE control, off by default: turn the PoE of a port on or off, restart a PoE
  port, from the device, the scene actions or the widget.
- Scene triggers: switch port down, switch unreachable, switch reachable again.
- The "NETGEAR switch" dashboard widget, with a button to restart a PoE port.
- "Test the connection", and documentation in English, French, German and
  Spanish.

[Unreleased]: https://github.com/guim31/gladys-netgear-plus/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-netgear-plus/releases/tag/v1.0.0
