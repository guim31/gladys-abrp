# A Better Routeplanner (ABRP) for Gladys Assistant

A [Gladys Assistant](https://gladysassistant.com) external integration that
sends the state of your electric car to
[A Better Routeplanner](https://abetterrouteplanner.com) (ABRP), through the
official "Live data" telemetry API of Iternio. ABRP then plans from the real
state of charge, position and charging state of the car.

Gladys does not let an integration read the devices of another one, so the
values come from a Gladys scene: it reads them from your car integration
(TeslaMate, Tesla, Renault, a charger…) and passes them to the **Send car data
to ABRP** scene action. The integration merges what each scene sends,
converts the units and decides what to send:

- a data point when the state of charge, the position, the charging state or
  the parked state changes, never twice the same one;
- at most every 10 seconds while driving, every 5 minutes when parked;
- after a 429, it waits as long as ABRP asks, then sends the latest values.

It also gives one device per car (state of charge sent, last send OK, time of
the last send, last error), a dashboard widget, a "Sending to ABRP failed"
scene trigger and a "Get the next charge from ABRP" scene action (the charge
goal of the active plan, e.g. for the charge limit of the car).

**Developed without an ABRP API key: feedback welcome.** It was tested against
a local server that follows the API documentation; the answer of the real API
to a wrong key was checked (HTTP 401 `Unauthorized Key`). Up to three cars.

User documentation: [English](docs/en.md) · [Français](docs/fr.md) ·
[Deutsch](docs/de.md) · [Español](docs/es.md).

## Requirements

- Gladys Assistant **5.1.0** or later.
- An ABRP account, and the **Generic** live data token of each car (ABRP app,
  car settings, Live data).
- A telemetry **API key**, free from Iternio on request at
  contact@iternio.com.

## Installation

In Gladys: **Integrations → Install from GitHub**, then enter
`https://github.com/guim31/gladys-abrp`. Fill in the API key and the token of
each car, add the cars from the **Discover** tab, then create the scene (see
the documentation).

## Limits

- The data is only as fresh as what the scenes send; ABRP asks for a point
  every 5 to 10 seconds while driving.
- No OAuth: the token is copied from the ABRP app.
- Fast charging flag, battery temperature and tyre pressures are not sent
  (Gladys allows 10 fields per scene action).
- The position of the car goes to the servers of Iternio, as with any ABRP live
  data source.

## Development

```bash
npm ci
npm test              # node --test, fake Gladys + local fake ABRP API
npm run lint
npm run format:check
npx -y github:GladysAssistant/integration-store --skip-image-check .
```

See [`CLAUDE.md`](CLAUDE.md) for the architecture and the pitfalls. Releases go
through **Actions → Release** (see [`CHANGELOG.md`](CHANGELOG.md)).

## Credits

- API: [Iternio telemetry API](https://documenter.getpostman.com/view/7396339/SWTK5a8w).
- Field mapping inspired by
  [fetzu/teslamate-abrp](https://github.com/fetzu/teslamate-abrp) (MIT) and
  [LM1LC3N7/gladys-teslamate](https://github.com/LM1LC3N7/gladys-teslamate)
  for the names on the car side. No code copied.
- Cover: the official ABRP app icon (App Store listing of Iternio Planning AB),
  used to identify the service.
- Built on the official
  [integration template](https://github.com/GladysAssistant/integration-template-js)
  and [SDK](https://github.com/GladysAssistant/integration-sdk-js).

Not affiliated with Iternio or A Better Routeplanner. "A Better Routeplanner"
and "ABRP" are trademarks of their owner.

## License

Apache-2.0, see [LICENSE](LICENSE).
