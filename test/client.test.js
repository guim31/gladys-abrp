// -----------------------------------------------------------------------------
// The ABRP client against the fake API (a real HTTP server on 127.0.0.1) and
// the answers recorded from the real one.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  DEFAULT_RETRY_AFTER_MS,
  ERROR_KINDS,
  classify,
  createClient,
  parseRetryAfter,
} from '../src/abrp/client.js';
import { API_KEY, FakeAbrp, TOKENS } from './helpers/fakeAbrp.js';

async function setup(t) {
  const abrp = await new FakeAbrp().start();
  t.after(() => abrp.close());
  return { abrp, client: createClient({ baseUrl: abrp.url, timeoutMs: 2000 }) };
}

test('send: the data point arrives as the documentation describes it', async (t) => {
  const { abrp, client } = await setup(t);
  await client.send(API_KEY, TOKENS[0], { utc: 1765101600, soc: 55.5 });
  assert.deepEqual(abrp.points, [{ token: TOKENS[0], tlm: { utc: 1765101600, soc: 55.5 } }]);
  const [request] = abrp.requests;
  assert.equal(request.headers['content-type'], 'application/x-www-form-urlencoded');
  assert.ok(!request.path.includes(TOKENS[0]) && !request.path.includes(API_KEY));
});

test('the real answer to an unknown key is an API key error', async () => {
  const body = JSON.parse(
    await readFile(new URL('./fixtures/abrp/send-unauthorized-key.json', import.meta.url), 'utf8'),
  );
  assert.equal(classify(401, body), ERROR_KINDS.API_KEY);
});

test('errors: key, token, 429 with Retry-After, server down', async (t) => {
  const { abrp, client } = await setup(t);
  await assert.rejects(client.send('wrong', TOKENS[0], { soc: 1 }), {
    kind: ERROR_KINDS.API_KEY,
    detail: 'Unauthorized Key',
    status: 401,
  });
  await assert.rejects(client.send(API_KEY, 'wrong', { soc: 1 }), {
    kind: ERROR_KINDS.TOKEN,
    detail: 'Token not found',
  });
  abrp.failure = 'rate_limit';
  abrp.retryAfter = '42';
  await assert.rejects(client.send(API_KEY, TOKENS[0], { soc: 1 }), {
    kind: ERROR_KINDS.RATE_LIMIT,
    retryAfterMs: 42_000,
  });
  abrp.failure = 'down';
  await assert.rejects(client.send(API_KEY, TOKENS[0], { soc: 1 }), (err) => {
    assert.equal(err.kind, ERROR_KINDS.UNREACHABLE);
    assert.ok(!err.message.includes(TOKENS[0]) && !err.message.includes(API_KEY));
    return true;
  });
});

test('a server that answers something else than JSON', async () => {
  const client = createClient({
    baseUrl: 'http://x/1',
    fetch: async () => new Response('<html>Bad gateway</html>', { status: 502 }),
  });
  await assert.rejects(client.send(API_KEY, TOKENS[0], {}), {
    kind: ERROR_KINDS.UNREACHABLE,
    detail: 'HTTP 502',
  });
  const odd = createClient({
    baseUrl: 'http://x/1',
    fetch: async () => Response.json({ status: 'error', errortext: 'Invalid telemetry\nline' }),
  });
  await assert.rejects(odd.send(API_KEY, TOKENS[0], {}), {
    kind: ERROR_KINDS.REJECTED,
    detail: 'Invalid telemetry line',
  });
});

test('get_next_charge: the documented answer, and a plan without a charge', async (t) => {
  const { abrp, client } = await setup(t);
  assert.equal(await client.getNextCharge(API_KEY, TOKENS[0]), 86);
  abrp.nextCharge = null;
  assert.equal(await client.getNextCharge(API_KEY, TOKENS[0]), null);
});

test('Retry-After: seconds, HTTP date, missing', () => {
  assert.equal(parseRetryAfter('5'), 5000);
  assert.equal(parseRetryAfter('0'), 1000);
  assert.equal(parseRetryAfter('99999'), 3_600_000);
  assert.equal(parseRetryAfter(new Date(70_000).toUTCString(), 10_000), 60_000);
  assert.equal(parseRetryAfter(null), DEFAULT_RETRY_AFTER_MS);
  assert.equal(parseRetryAfter('soon'), DEFAULT_RETRY_AFTER_MS);
});
