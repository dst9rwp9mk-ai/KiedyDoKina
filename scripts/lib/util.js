// Wspólne narzędzia scrapera: HTTP z ponawianiem, limit współbieżności, normalizacja tekstu.

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const hostLimits = new Map();

async function acquireHost(hostname, limit) {
  let state = hostLimits.get(hostname);
  if (!state) {
    state = { active: 0, queue: [] };
    hostLimits.set(hostname, state);
  }
  if (state.active >= limit) {
    await new Promise((resolve) => state.queue.push(resolve));
  } else {
    state.active++;
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const next = state.queue.shift();
    if (next) {
      next();
    } else {
      state.active--;
      if (state.active === 0) hostLimits.delete(hostname);
    }
  };
}

export function classifyHttpStatus(status) {
  if (status === 403) return 'blocked_403';
  if (status === 404) return 'not_found_404';
  if (status === 429) return 'rate_limit_429';
  if (status >= 500) return 'server_5xx';
  return 'http_error';
}

export class RequestError extends Error {
  constructor(message, { category = 'network', status = null, fatal = false, retryAfter = null } = {}) {
    super(message);
    this.name = 'RequestError';
    this.category = category;
    this.status = status;
    this.fatal = fatal;
    this.retryAfter = retryAfter;
  }
}

function retryDelay(error, attempt) {
  if (error.retryAfter != null) return Math.min(15000, error.retryAfter);
  return Math.min(8000, 500 * (attempt + 1) ** 2);
}

function storeCookies(cookieJar, response) {
  if (!(cookieJar instanceof Map)) return;
  const cookies = response.headers.getSetCookie?.() ||
    (response.headers.get('set-cookie') ? [response.headers.get('set-cookie')] : []);
  for (const cookie of cookies) {
    const separator = cookie.indexOf('=');
    if (separator <= 0) continue;
    const name = cookie.slice(0, separator).trim();
    const value = cookie.slice(separator + 1).split(';', 1)[0];
    if (value) cookieJar.set(name, value);
    else cookieJar.delete(name);
  }
}

function retryAfterMs(response) {
  const value = response.headers.get('retry-after');
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
}

export async function request(url, {
  as = 'text',
  headers = {},
  retries = 2,
  timeout = 30000,
  allow404 = false,
  referer,
  perHostLimit = 3,
  cookieJar,
} = {}) {
  let lastError;
  const parsedUrl = new URL(url);
  for (let attempt = 0; attempt <= retries; attempt++) {
    const releaseHost = await acquireHost(parsedUrl.hostname, perHostLimit);
    try {
      const requestHeaders = {
        'User-Agent': UA,
        'Accept-Language': 'pl-PL,pl;q=0.9',
        Accept: as === 'json'
          ? 'application/json, text/plain, */*'
          : as === 'html'
            ? 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
            : '*/*',
        ...headers,
      };
      if (referer) requestHeaders.Referer = referer;
      if (cookieJar instanceof Map && cookieJar.size) {
        requestHeaders.Cookie = [...cookieJar].map(([name, value]) => `${name}=${value}`).join('; ');
      }
      const res = await fetch(url, {
        headers: requestHeaders,
        signal: AbortSignal.timeout(timeout),
        redirect: 'follow',
      });
      storeCookies(cookieJar, res);
      if (res.status === 404 && allow404) return null;
      if (res.status === 204) return null;
      if (!res.ok) {
        const category = classifyHttpStatus(res.status);
        const fatal = res.status >= 400 && res.status < 500 && res.status !== 429;
        throw new RequestError(`HTTP ${res.status} ${url}`, {
          category,
          status: res.status,
          fatal,
          retryAfter: retryAfterMs(res),
        });
      }
      if (as === 'json') {
        try {
          return await res.json();
        } catch (error) {
          if (error instanceof SyntaxError) {
            throw new RequestError(`Nieprawidłowa odpowiedź JSON ${url}`, {
              category: 'invalid_response',
              fatal: true,
            });
          }
          throw error;
        }
      }
      if (as === 'buffer') return Buffer.from(await res.arrayBuffer());
      return await res.text();
    } catch (err) {
      lastError = err instanceof RequestError
        ? err
        : new RequestError(err.message || String(err), { category: 'network' });
      if (lastError.fatal || attempt === retries) break;
      await sleep(retryDelay(lastError, attempt));
    } finally {
      releaseHost();
    }
  }
  throw lastError;
}

export const getJson = (url, opts) => request(url, { ...opts, as: 'json' });
export const getText = (url, opts) => request(url, { ...opts, as: 'html' });
export const getBuffer = (url, opts) => request(url, { ...opts, as: 'buffer' });

/** Mapowanie z limitem współbieżności; błędy pojedynczych elementów nie wywracają całości. */
export async function pMap(items, fn, concurrency = 4) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      try {
        out[idx] = await fn(items[idx], idx);
      } catch (err) {
        out[idx] = undefined;
        console.warn(`  ! ${err.message}`);
      }
    }
  });
  await Promise.all(workers);
  return out;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', bdquo: '„', rdquo: '”', ldquo: '“', oacute: 'ó', laquo: '«', raquo: '»', reg: '®' };

export function decodeEntities(s = '') {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

/** HTML → czysty tekst z zachowaniem akapitów. */
export function htmlToText(html = '') {
  if (!html) return '';
  const t = html
    .replace(/\s+/g, ' ') // surowe łamania wierszy w źródle to nie akapity
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h\d)>/gi, '\n\n')
    .replace(/<[^>]+>/g, '');
  return decodeEntities(t)
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export const clean = (s) => decodeEntities(String(s ?? '')).replace(/\s+/g, ' ').trim();

/** Klucz porównawczy tytułu: bez ogonków, wielkości liter i interpunkcji. */
export function norm(s = '') {
  return String(s)
    .toLowerCase()
    .replace(/ł/g, 'l')
    .replace(/ø/g, 'o')
    .replace(/đ/g, 'd')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\u0400-\u04ff]+/g, ' ')
    .trim();
}

export function slugify(s = '') {
  return norm(s).replace(/[\u0400-\u04ff]+/g, '').trim().replace(/\s+/g, '-').slice(0, 70) || 'film';
}

/** Nazwiska (ostatnie człony) z listy osób – do porównywania reżyserów. */
export function surnames(list = []) {
  return list
    .map((p) => norm(p).split(' ').filter(Boolean).pop())
    .filter((x) => x && x.length > 2);
}

export function splitPeople(s) {
  if (!s) return [];
  return clean(s)
    .split(/\s*[,;]\s*|\s+i\s+(?=[A-ZŻŹĆĄŚĘŁÓŃ])/)
    .map((x) => x.trim())
    .filter((x) => x && x.length < 60);
}

export const uniq = (arr) => [...new Set(arr.filter(Boolean))];

/** Dzisiejsza data i godzina w strefie Europe/Warsaw jako „YYYY-MM-DDTHH:MM”. */
export function nowWarsaw() {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date())
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
