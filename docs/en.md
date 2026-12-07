# A Better Routeplanner (ABRP)

This integration sends the state of your electric car to
[A Better Routeplanner](https://abetterrouteplanner.com) (ABRP), with the
official "Live data" telemetry API of Iternio, the company behind ABRP. Your
routes then start from the real state of charge, and ABRP adjusts its plan to
the consumption of the drive.

The values come from your other Gladys integrations (TeslaMate, Tesla, Renault,
a charger, an OBD dongle…): a Gladys scene reads them and passes them to the
**Send car data to ABRP** action. Gladys does not let an integration read the
devices of another one, so the scene is the bridge.

Developed without an ABRP API key: feedback welcome on
[GitHub](https://github.com/guim31/gladys-abrp/issues). It was tested against a
local server that follows the API documentation; the answer of ABRP to a wrong
API key was checked on the real service.

## What you need

- An ABRP account, with your car in the ABRP app.
- A **telemetry API key**: free, Iternio gives it on request at
  contact@iternio.com ("Telemetry API key for the Gladys Assistant
  integration").
- The **token** of each car: in the ABRP app, open the settings of the car,
  then **Live data**, choose **Generic** and copy the token.
- A Gladys integration that knows the state of charge of the car.

## Getting started

### 1. Configure the integration

- **ABRP API key**: the telemetry key from Iternio.
- **Car 1** to **Car 3**: for each car, a **Name** (the device name in Gladys)
  and its **ABRP token**. The first car is required, the other two are
  optional.
- **Units**: the units of the values your scenes pass (km, km/h and °C, or
  miles, mph and °F). The integration converts them for ABRP.
- **Power unit**: kW or W. While charging, the power is sent negative, as ABRP
  expects, even if your charger reports it positive.
- **Language of the messages**: language of the device names, of the errors
  and of the scene variables.

**Test the connection** checks the key and every token with ABRP, without
sending any data.

### 2. Add the cars

Each configured car appears in the **Discover** tab: add it to see what was
sent and whether it worked.

### 3. Create the scene

Example with TeslaMate (the names of your features may differ):

1. Trigger: **Device state change**, on the battery level of the car. Add a
   second trigger on its position if you want the position to follow while
   driving.
2. Action **Get device value** of the features to send, in one group: battery
   level, position, charging, outside temperature…
3. Action **Send car data to ABRP**: choose the car, then fill each field with
   the value read just before, e.g. `{{0.0.last_value}}` for the battery level.
   A text feature (the TeslaMate position) reads with
   `{{0.1.last_value_string}}`.

Empty fields keep their last value: a scene may send only some of the values.

## The devices

One device per car, with:

- **State of charge sent**: the last state of charge ABRP accepted;
- **Last send succeeded**: 1 when the last request worked, 0 otherwise;
- **Last send**: date and time of the last data point ABRP accepted;
- **Last error**: the time and the reason of the last refusal.

## Sending rules

- Nothing is sent before a state of charge is known.
- A data point goes out when the state of charge, the position, the charging
  state or the parked state changes. The other values (power, speed,
  temperature, odometer, range) go with it.
- Never twice the same data point.
- At most one request every 10 seconds while driving (or right after the car
  is plugged in, unplugged, parked or leaves), every 5 minutes otherwise. A
  value that arrives in between is sent at the next slot. The integration
  knows the car is driving from the **Parked (1/0)** field (0) or a **Speed**
  above zero: without either, it keeps the 5-minute rate.
- After a "Too many requests" answer, the integration waits as long as ABRP
  asks (one minute by default), then sends the latest values on its own. When
  ABRP does not answer, it tries again at the next slot.

## Dashboard

The **ABRP live data** widget shows, per car, the state of charge known by
ABRP (live) and the time of the last send, or the error in red. Choose a car
in its settings to show only that one, and **Hide** the tiles or the status
rows if you want.

## Scenes

### Triggers

**Sending to ABRP failed**: ABRP refused the data of a car, or does not
answer. It fires once per new kind of error, not at every attempt. Filters:
the car and the kind of error (API key refused, car token refused, too many
requests, ABRP does not answer, data refused). Variables: the car, the error
message, the kind of error.

### Actions

**Send car data to ABRP**: fields **Car**, **SoC (%)**, **Power**, **Speed**,
**Position** (latitude and longitude, `48.8566, 2.3522`), **Charging (1/0)**,
**Parked (1/0)**, **Outside temperature**, **Odometer**, **Estimated range**.
Every field accepts scene variables. Output: **Sent now** (false when the
values are kept for the next slot or did not change). A value not understood,
a car without a state of charge or a refusal from ABRP fails the action in
red.

**Get the next charge from ABRP**: the state of charge the next charge of the
active ABRP plan should reach. Output: **Charge to (%)**, e.g. for the charge
limit of the car. Fails in red when the plan has no charge.

## Troubleshooting

- **"API key refused by ABRP"**: check the key from Iternio. It is not the
  token of the car.
- **"Car token refused by ABRP"**: copy the Generic token again from the ABRP
  app; a new token replaces the old one.
- **"No state of charge yet"**: the scene must fill the SoC field at least
  once, then after any restart longer than 30 minutes.
- **"Value not understood"**: the message lists the fields. A variable that
  points to a feature without a value is sent empty and simply skipped.
- **The position does not move in ABRP**: the scene must also run when the
  position changes (second trigger), not only on the state of charge.

## Limits

- Up to three cars per installation.
- The data is only as fresh as the values Gladys receives: ABRP asks for a
  point every 5 to 10 seconds while driving, which few Gladys integrations
  provide.
- The fast charging flag, the battery temperature and the tyre pressures are
  not sent (Gladys limits an action to 10 fields).
- The values kept between two scenes (last 30 minutes) live in `/data`, on the
  Gladys server. The position goes to the servers of Iternio, like with any
  ABRP live data source.
- Not affiliated with Iternio or A Better Routeplanner.
