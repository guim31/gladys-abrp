# Security policy

## Reporting a vulnerability

Please do **not** report a security problem in a public issue, pull request or
forum post.

Report it privately through GitHub instead: open the **Security** tab of this
repository, then **Report a vulnerability**.

No such button? Private reporting is not enabled yet: open an issue that only
asks the maintainers for a private contact, without any detail of the problem,
and send the report there.

Include, when you can:

- the version of the integration and of Gladys;
- what an attacker can do, and the steps to reproduce it;
- the log lines that help (remove tokens, passwords and addresses first).

The fix ships as a new version of the integration, and the advisory is
published once users can update.

## Supported versions

Only the latest release receives security fixes: update the integration from
Gladys before reporting a problem.

## Scope

In scope: the code of this repository and the Docker image it publishes.

What the integration handles:

- the ABRP API key and the token of each car, stored by Gladys in the
  configuration of the integration (secret fields), sent only to
  `api.iternio.com` over HTTPS, in a header and in the request body, never in
  a URL nor in the logs;
- `/data/cars.json`: per car, the last values received from the scenes (state
  of charge, position…, dropped after 30 minutes at restart), the last data
  point sent and the last error. No key, no token;
- network: outgoing HTTPS to `api.iternio.com` only.

Out of scope: Gladys Assistant itself (see its
[security policy](https://github.com/GladysAssistant/Gladys/security/policy)),
and ABRP / Iternio, which receive the position of the car by design.
