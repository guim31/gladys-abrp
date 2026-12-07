// -----------------------------------------------------------------------------
// A fake Iternio telemetry API on 127.0.0.1, as its documentation describes it
// (https://documenter.getpostman.com/view/7396339/SWTK5a8w): GET or POST,
// url-encoded parameters, API key in `api_key` or `Authorization: APIKEY …`,
// JSON answers `{ "status": "ok", … }`.
//
// Recorded from the real API (test/fixtures/abrp/): an unknown key is a 401
// `{"status": "error", "errortext": "Unauthorized Key"}`. Not documented, so
// modelled: an unknown token (HTTP 200, status "error", "Token not found"),
// and a 429 with Retry-After.
// -----------------------------------------------------------------------------

import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

export const API_KEY = '00000000-1111-2222-3333-444444444444';
export const TOKENS = [
  'aaaaaaaa-0000-4000-8000-000000000001',
  'aaaaaaaa-0000-4000-8000-000000000002',
];

const fixture = (name) =>
  readFileSync(new URL(`../fixtures/abrp/${name}`, import.meta.url), 'utf8').trim();

export class FakeAbrp {
  constructor() {
    this.points = []; // { token, tlm }
    this.requests = []; // { path, method }
    this.nextCharge = 86;
    // null | 'rate_limit' | 'down'
    this.failure = null;
    this.retryAfter = '30';
    this.server = createServer((req, res) => this.handle(req, res));
  }

  async start() {
    await new Promise((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    this.url = `http://127.0.0.1:${this.server.address().port}/1`;
    return this;
  }

  async close() {
    this.server.closeAllConnections?.();
    await new Promise((resolve) => this.server.close(resolve));
  }

  async handle(req, res) {
    let body = '';
    for await (const chunk of req) {
      body += chunk;
    }
    const url = new URL(req.url, 'http://x');
    const params = new URLSearchParams(url.search);
    if (req.method === 'POST' && body) {
      for (const [key, value] of new URLSearchParams(body)) {
        params.set(key, value);
      }
    }
    this.requests.push({ path: url.pathname, method: req.method, headers: req.headers, body });
    if (this.failure === 'down') {
      req.socket.destroy();
      return;
    }
    const send = (status, payload, headers = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
      res.end(typeof payload === 'string' ? payload : JSON.stringify(payload));
    };
    if (this.failure === 'rate_limit') {
      send(
        429,
        { status: 'error', errortext: 'Too many requests' },
        { 'Retry-After': this.retryAfter },
      );
      return;
    }
    const header = req.headers.authorization ?? '';
    const key = header.startsWith('APIKEY ') ? header.slice(7) : params.get('api_key');
    if (key !== API_KEY) {
      send(401, fixture('send-unauthorized-key.json'));
      return;
    }
    const token = params.get('token');
    if (!TOKENS.includes(token)) {
      send(200, { status: 'error', errortext: 'Token not found' });
      return;
    }
    if (url.pathname === '/1/tlm/send') {
      let tlm;
      try {
        tlm = JSON.parse(params.get('tlm'));
      } catch {
        send(200, { status: 'error', errortext: 'Invalid tlm' });
        return;
      }
      this.points.push({ token, tlm });
      send(200, { status: 'ok' });
      return;
    }
    if (url.pathname === '/1/tlm/get_next_charge') {
      if (this.nextCharge === 86) {
        send(200, fixture('get-next-charge.json'));
      } else {
        send(200, { status: 'ok', result: { next_charge: this.nextCharge } });
      }
      return;
    }
    send(404, { status: 'error', errortext: 'Not found' });
  }
}
