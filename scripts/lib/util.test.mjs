import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyHttpStatus, getJson, getText } from './util.js';

test('classifies scraper HTTP failure statuses', () => {
  assert.equal(classifyHttpStatus(403), 'blocked_403');
  assert.equal(classifyHttpStatus(404), 'not_found_404');
  assert.equal(classifyHttpStatus(429), 'rate_limit_429');
  assert.equal(classifyHttpStatus(503), 'server_5xx');
});

test('matches request headers to response type and limits concurrency per hostname', async () => {
  const originalFetch = globalThis.fetch;
  let active = 0;
  let peak = 0;
  globalThis.fetch = async (_url, options) => {
    assert.match(options.headers.Accept, /text\/html/);
    assert.equal(options.headers.Referer, 'https://request.test/source');
    active++;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 5));
    active--;
    return new Response('<html></html>');
  };
  try {
    const requestBatch = () => Promise.all(Array.from({ length: 8 }, () => getText('https://host-limit.test/page', {
        retries: 0,
        perHostLimit: 2,
        referer: 'https://request.test/source',
      })));
    await requestBatch();
    await requestBatch();
    assert.equal(peak, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('retries 5xx and rate-limit responses and uses JSON Accept headers', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (_url, options) => {
    calls++;
    assert.match(options.headers.Accept, /application\/json/);
    if (calls === 1) return new Response('', { status: 503, headers: { 'Retry-After': '0' } });
    if (calls === 2) return new Response('', { status: 429, headers: { 'Retry-After': '0' } });
    return new Response('{"ok":true}', { headers: { 'Content-Type': 'application/json' } });
  };
  try {
    assert.deepEqual(await getJson('https://retry.test/data', { retries: 2 }), { ok: true });
    assert.equal(calls, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('does not retry forbidden requests and exposes the HTTP category', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response('', { status: 403 });
  };
  try {
    await assert.rejects(getText('https://blocked.test/page', { retries: 3 }), (error) => {
      assert.equal(error.category, 'blocked_403');
      assert.equal(error.status, 403);
      return true;
    });
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('keeps response cookies for the next request in the same adapter session', async () => {
  const originalFetch = globalThis.fetch;
  const cookieJar = new Map();
  let calls = 0;
  globalThis.fetch = async (_url, options) => {
    calls++;
    if (calls === 1) {
      assert.equal(options.headers.Cookie, undefined);
      return new Response('page', { headers: { 'Set-Cookie': 'session=abc; Path=/' } });
    }
    assert.equal(options.headers.Cookie, 'session=abc');
    return new Response('api');
  };
  try {
    await getText('https://cookie.test/page', { cookieJar, retries: 0 });
    await getText('https://cookie.test/api', { cookieJar, retries: 0 });
    assert.equal(cookieJar.get('session'), 'abc');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
