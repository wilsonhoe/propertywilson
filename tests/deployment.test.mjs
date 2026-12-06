import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { verifyChatbot } from '../scripts/verify-chatbot.mjs';

const stylesheet = '<link rel="stylesheet" href="/assets/chatbot/chatbot.css">';
const script = '<script src="/assets/chatbot/chatbot.js" defer></script>';
const html = `<html><head>${stylesheet}</head><body>${script}</body></html>`;

function fixture(change = () => {}) {
  const calls = [];
  return {
    calls,
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      const path = new URL(url).pathname;
      const result = path === '/api/property-chat'
        ? { body: JSON.stringify({ available: true, remaining: 46 }), type: 'application/json', status: 200 }
        : { body: path.startsWith('/assets/') ? 'asset' : html, type: path.startsWith('/assets/') ? 'text/plain' : 'text/html', status: 200 };
      change(result, url);
      return new Response(result.body, { status: result.status, headers: { 'Content-Type': result.type } });
    }
  };
}

test('deployment verification checks both hosts, four pages, assets and API without provider POSTs', async () => {
  const f = fixture();
  const result = await verifyChatbot(f);
  assert.equal(result.length, 14);
  assert.equal(f.calls.length, 14);
  for (const host of ['propertywilson.com', 'www.propertywilson.com']) {
    assert.equal(f.calls.filter(call => new URL(call.url).hostname === host).length, 7);
  }
  assert.ok(f.calls.every(call => call.options.method === undefined && call.options.cache === 'no-store'));
});

test('missing, duplicate, misplaced and non-deferred widget tags fail deployment verification', async () => {
  for (const broken of [html.replace(script, ''), html.replace(stylesheet, ''), html.replace(script, script + script), html.replace(script, script.replace(' defer', '')), `<html><head></head><body>${stylesheet}${script}</body></html>`]) {
    const f = fixture((result, url) => {
      if (new URL(url).pathname === '/tools/') result.body = broken;
    });
    await assert.rejects(verifyChatbot(f), /https:\/\/propertywilson.com\/tools\/:/);
  }
});

test('unavailable, malformed and non-JSON API status fail deployment verification', async () => {
  for (const status of [{ available: false, remaining: 46 }, { available: true, remaining: '46' }, { available: true, remaining: -1 }, { available: true, remaining: 51 }]) {
    const f = fixture((result, url) => {
      if (new URL(url).pathname === '/api/property-chat') result.body = JSON.stringify(status);
    });
    await assert.rejects(verifyChatbot(f), /chatbot unavailable or invalid budget status/);
  }
  const f = fixture((result, url) => {
    if (new URL(url).pathname === '/api/property-chat') result.type = 'text/html';
  });
  await assert.rejects(verifyChatbot(f), /expected JSON status/);
  const exhausted = fixture((result, url) => {
    if (new URL(url).pathname === '/api/property-chat') result.body = JSON.stringify({ available: true, remaining: 0 });
  });
  assert.equal((await verifyChatbot(exhausted))[0].remaining, 0);
});

test('non-HTML public pages fail instead of accepting status200 alone', async () => {
  const f = fixture((result, url) => {
    if (new URL(url).pathname === '/') result.type = 'application/json';
  });
  await assert.rejects(verifyChatbot(f), /expected HTML/);
});

test('HTTP failures on assets or www and network failures reject instead of passing', async () => {
  for (const failedUrl of ['https://propertywilson.com/assets/chatbot/chatbot.js', 'https://www.propertywilson.com/']) {
    const f = fixture((result, url) => {
      if (url === failedUrl) result.status = 404;
    });
    await assert.rejects(verifyChatbot(f), /expected HTTP 200, received 404/);
  }
  await assert.rejects(verifyChatbot({ fetchImpl: async () => { throw new Error('DNS failure'); } }), /DNS failure/);
});

test('CLI exits nonzero when status verification fails', () => {
  const preload = 'globalThis.fetch = async () => new Response("unavailable", {status:503});';
  const result = spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(preload)}`, fileURLToPath(new URL('../scripts/verify-chatbot.mjs', import.meta.url))], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /FAIL: .*expected HTTP 200, received 503/);
});
