# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-07

### Added

- Sends the state of an electric car to A Better Routeplanner (ABRP) through
  the official telemetry API: state of charge, power, speed, position,
  charging and parked states, outside temperature, odometer and estimated
  range, from the "Send car data to ABRP" scene action.
- Sending rules: on a change of the state of charge, the position, the
  charging or the parked state; never twice the same data point; at most every
  10 s while driving and every 5 minutes when parked; waits as long as ABRP
  asks after a 429.
- Up to three cars, each a device: state of charge sent, last send succeeded,
  last send, last error.
- "Sending to ABRP failed" scene trigger, "Get the next charge from ABRP"
  scene action, "ABRP live data" dashboard widget, "Test the connection".
- Units (metric or imperial, kW or W), texts in English, French, German and
  Spanish.

[Unreleased]: https://github.com/guim31/gladys-abrp/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-abrp/releases/tag/v1.0.0
