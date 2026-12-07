// -----------------------------------------------------------------------------
// Client of the Iternio telemetry API, the one behind "Live data" in A Better
// Routeplanner (https://documenter.getpostman.com/view/7396339/SWTK5a8w).
//
//   POST https://api.iternio.com/1/tlm/send       token, tlm (JSON)
//   POST https://api.iternio.com/1/tlm/get_next_charge  token
//
// The API key goes in the `Authorization: APIKEY <key>` header and the user
// token in the form body, so neither ends up in a URL that an error message or
// a proxy log could show. Answers seen on the real API (7/12/2026):
//   - unknown API key: HTTP 401 `{"status": "error", "errortext": "Unauthorized Key"}`
//   - success: `{"status": "ok", ...}`
// Other problems come as a status other than "ok", often with HTTP 200.
// -----------------------------------------------------------------------------

export const API_BASE = 'https://api.iternio.com/1';

export const REQUEST_TIMEOUT_MS = 10_000;

export const ERROR_KINDS = {
  API_KEY: 'api_key',
  TOKEN: 'token',
  RATE_LIMIT: 'rate_limit',
  UNREACHABLE: 'unreachable',
  REJECTED: 'rejected',
};

// Retry-After missing or unreadable on a 429: wait this long (ms).
export const DEFAULT_RETRY_AFTER_MS = 60_000;

export class AbrpError extends Error {
  /**
   * @param {string} kind one of ERROR_KINDS
   * @param {string} detail what ABRP said (never a secret)
   * @param {object} [extra] { status, retryAfterMs }
   */
  constructor(kind, detail, extra = {}) {
    super(`${kind}: ${detail}`);
    this.kind = kind;
    this.detail = detail;
    this.status = extra.status;
    this.retryAfterMs = extra.retryAfterMs;
  }
}

/** ABRP texts are short; keep them so, without control characters. */
export function cleanDetail(text) {
  return [...String(text ?? '')]
    .map((char) => (char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127 ? ' ' : char))
    .join('')
    .replace(/ +/g, ' ')
    .trim()
    .slice(0, 120);
}

/** Retry-After in seconds or as an HTTP date, in ms; the default otherwise. */
export function parseRetryAfter(value, now = Date.now()) {
  if (value === null || value === undefined || value === '') {
    return DEFAULT_RETRY_AFTER_MS;
  }
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(Math.max(seconds * 1000, 1000), 3_600_000);
  }
  const date = Date.parse(value);
  if (Number.isFinite(date)) {
    return Math.min(Math.max(date - now, 1000), 3_600_000);
  }
  return DEFAULT_RETRY_AFTER_MS;
}

/** Sorts an error answer into one of the kinds. */
export function classify(status, body) {
  const detail = errorDetail(body);
  if (status === 429) {
    return ERROR_KINDS.RATE_LIMIT;
  }
  if (status >= 500) {
    return ERROR_KINDS.UNREACHABLE;
  }
  if (/token/i.test(detail)) {
    return ERROR_KINDS.TOKEN;
  }
  if (status === 401 || status === 403 || /api.?key|unauthori[sz]ed key/i.test(detail)) {
    return ERROR_KINDS.API_KEY;
  }
  return ERROR_KINDS.REJECTED;
}

/** What ABRP says in an error answer: `errortext`, `error` or `errors`. */
export function errorDetail(body) {
  const raw = body?.errortext ?? body?.error ?? body?.errors;
  if (raw === undefined || raw === null) {
    return '';
  }
  if (typeof raw === 'object') {
    return cleanDetail(Array.isArray(raw) ? raw.join(', ') : JSON.stringify(raw));
  }
  return cleanDetail(raw);
}

/**
 * @param {object} options
 * @param {string} [options.baseUrl] API root (tests point it to a local fake)
 * @param {typeof fetch} [options.fetch]
 * @param {number} [options.timeoutMs]
 * @param {() => number} [options.now]
 */
export function createClient({
  baseUrl = API_BASE,
  fetch: fetchImpl = globalThis.fetch,
  timeoutMs = REQUEST_TIMEOUT_MS,
  now = Date.now,
} = {}) {
  async function call(path, { apiKey, method = 'GET', query, form }) {
    const url = new URL(`${baseUrl}/${path}`);
    for (const [key, value] of Object.entries(query ?? {})) {
      url.searchParams.set(key, value);
    }
    const init = {
      method,
      headers: { Authorization: `APIKEY ${apiKey}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    };
    if (form) {
      init.headers['Content-Type'] = 'application/x-www-form-urlencoded';
      init.body = new URLSearchParams(form).toString();
    }
    let response;
    try {
      response = await fetchImpl(url, init);
    } catch (err) {
      // The message of a fetch error never holds the body, but may hold the
      // URL: keep only its name and cause code.
      const code = err?.cause?.code ?? err?.name ?? 'network error';
      throw new AbrpError(ERROR_KINDS.UNREACHABLE, cleanDetail(code));
    }
    const text = await response.text().catch(() => '');
    let body;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    if (response.status === 429) {
      throw new AbrpError(ERROR_KINDS.RATE_LIMIT, 'HTTP 429', {
        status: 429,
        retryAfterMs: parseRetryAfter(response.headers.get('retry-after'), now()),
      });
    }
    if (!response.ok || !body || body.status !== 'ok') {
      const kind = classify(response.status, body);
      const detail =
        errorDetail(body) ||
        (body ? `status ${cleanDetail(body.status)}` : `HTTP ${response.status}`);
      throw new AbrpError(kind, detail, { status: response.status });
    }
    return body;
  }

  return {
    /**
     * Sends one data point. `tlm` is the telemetry object (utc in seconds).
     * @returns {Promise<object>} the answer of ABRP
     */
    send(apiKey, token, tlm) {
      return call('tlm/send', {
        apiKey,
        method: 'POST',
        form: { token, tlm: JSON.stringify(tlm) },
      });
    },

    /**
     * The state of charge the next charge of the active plan should reach.
     * @returns {Promise<number|null>} percent, null when the plan has none
     */
    async getNextCharge(apiKey, token) {
      const body = await call('tlm/get_next_charge', {
        apiKey,
        method: 'POST',
        form: { token },
      });
      const value = Number(body?.result?.next_charge);
      return body?.result?.next_charge === null ||
        body?.result?.next_charge === undefined ||
        !Number.isFinite(value)
        ? null
        : value;
    },
  };
}
