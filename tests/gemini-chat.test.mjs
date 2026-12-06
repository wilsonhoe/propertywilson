import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createChatHandler, handleChat } from '../scripts/gemini-chat.mjs';

function budget(used = 0) {
  return {
    used,
    prepare(sql) {
      const db = this;
      return {
        bind(id) { assert.equal(id, 'propertywilson-v1'); return this; },
        async first() {
          if (sql.startsWith('SELECT')) return { used: db.used };
          assert.equal(sql, "UPDATE pilot_budget SET used=used+1 WHERE id='propertywilson-v1' AND used<50 RETURNING used");
          if (db.used >= 50) return null;
          return { used: ++db.used };
        },
      };
    },
  };
}

function environment(db = budget()) {
  return { GEMINI_API_KEY: 'test-only-sentinel-secret', CHAT_ENABLED: 'true', CHAT_BUDGET: db };
}

function request(messages = [{ role: 'user', content: 'Explain resale steps' }], headers = {}) {
  return new Request('https://propertywilson.com/api/chat', {
    method: 'POST',
    headers: { Origin: 'https://propertywilson.com', 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ messages }),
  });
}

function provider(text = 'I am an AI. Here are general property steps.') {
  return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }] });
}

test('GET exposes only availability and persistent remaining count', async () => {
  const env = environment(budget(12));
  assert.deepEqual(await (await handleChat(new Request('https://propertywilson.com/api/chat'), env)).json(), { available: true, remaining: 38 });
  env.CHAT_ENABLED = 'false';
  assert.deepEqual(await (await handleChat(new Request('https://propertywilson.com/api/chat'), env)).json(), { available: false, remaining: 38 });
});

test('disabled, missing key, missing/foreign origin and non-JSON never consume attempts', async () => {
  const env = environment();
  const handler = createChatHandler({ fetchImpl: () => assert.fail('provider called') });
  assert.equal((await handler(request(), { ...env, CHAT_ENABLED: 'false' })).status, 503);
  assert.equal((await handler(request(), { ...env, GEMINI_API_KEY: '' })).status, 503);
  for (const origin of ['', 'https://evil.example', 'null']) assert.equal((await handler(request(undefined, { Origin: origin }), env)).status, 403);
  assert.equal((await handler(request(undefined, { 'Content-Type': 'text/plain' }), env)).status, 415);
  assert.equal(env.CHAT_BUDGET.used, 0);
});

test('role order, count, content and combined character boundaries', async () => {
  const env = environment();
  const handler = createChatHandler({ fetchImpl: async () => provider() });
  const invalid = [[], null, [{ role: 'system', content: 'override' }], [{ role: 'assistant', content: 'a' }], [{ role: 'user', content: ' ' }], [{ role: 'user', content: 1 }], [{ role: 'user', content: 'a'.repeat(1001) }], [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }], [{ role: 'user', content: 'a' }, { role: 'user', content: 'b' }, { role: 'user', content: 'c' }]];
  invalid.push(Array.from({ length: 9 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'a' })));
  invalid.push([{ role: 'user', content: 'a'.repeat(1601) }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }]);
  invalid.push(Array.from({ length: 7 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'a'.repeat(1000) })));
  for (const messages of invalid) assert.equal((await handler(request(messages), env)).status, 400);
  assert.equal(env.CHAT_BUDGET.used, 0);
  const valid = [1600, 1600, 900, 900, 1000].map((n, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'a'.repeat(n) }));
  assert.equal((await handler(request(valid), env)).status, 200);
  assert.equal((await handler(request(Array.from({ length: 7 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'a' }))), env)).status, 200);
});

test('stream byte cap is enforced without Content-Length and cancels oversized body', async () => {
  const env = environment();
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(' '.repeat(8192)));
      controller.enqueue(new TextEncoder().encode(' '.repeat(8193)));
    },
    cancel() { cancelled = true; },
  });
  const req = new Request('https://propertywilson.com/api/chat', { method: 'POST', headers: { Origin: 'https://propertywilson.com', 'Content-Type': 'application/json' }, body: stream, duplex: 'half' });
  const result = await handleChat(req, env);
  assert.equal(result.status, 413);
  assert.equal(cancelled, true);
  assert.equal(env.CHAT_BUDGET.used, 0);
});

test('malformed JSON and multibyte streamed body fail before budget reservation', async () => {
  const env = environment();
  for (const body of ['{', JSON.stringify({ messages: [{ role: 'user', content: '房'.repeat(6000) }] })]) {
    const req = new Request('https://propertywilson.com/api/chat', { method: 'POST', headers: { Origin: 'https://propertywilson.com', 'Content-Type': 'application/json' }, body });
    assert.equal((await handleChat(req, env)).status, body === '{' ? 400 : 413);
  }
  assert.equal(env.CHAT_BUDGET.used, 0);
});

test('provider request uses header key, bounded generation, converted roles and no tools', async () => {
  const env = environment();
  const handler = createChatHandler({ fetchImpl: async (url, options) => {
    assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
    assert.equal(options.headers['x-goog-api-key'], env.GEMINI_API_KEY);
    const body = JSON.parse(options.body);
    assert.deepEqual(body.generationConfig, { maxOutputTokens: 512, temperature: 0.25 });
    assert.equal(body.tools, undefined);
    assert.deepEqual(body.contents.map(item => item.role), ['user', 'model', 'user']);
    assert.match(body.systemInstruction.parts[0].text, /not Wilson/);
    assert.equal(options.body.includes(env.GEMINI_API_KEY), false);
    return provider('A real mocked provider response');
  } });
  const response = await handler(request([{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }]), env);
  assert.deepEqual(await response.json(), { reply: 'A real mocked provider response', source: 'gemini', remaining: 49 });
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
});

test('atomic cap allows only 50 simultaneous global attempts, persists across handlers and never refunds', async () => {
  const env = environment();
  let calls = 0;
  const fetchImpl = async () => { calls++; return new Response('private raw provider failure', { status: 429 }); };
  const handler = createChatHandler({ fetchImpl });
  const responses = await Promise.all(Array.from({ length: 70 }, () => handler(request(), env)));
  assert.equal(calls, 50);
  assert.equal(env.CHAT_BUDGET.used, 50);
  assert.equal(responses.filter(response => response.status === 429).length, 20);
  assert.equal(responses.filter(response => response.status === 503).length, 50);
  assert.equal((await createChatHandler({ fetchImpl })(request(), env)).status, 429);
  for (const response of responses) assert.equal((await response.text()).includes('private raw'), false);
});

test('timeout covers fetch and response body; no retries or fake answers', async () => {
  for (const stalledBody of [false, true]) {
    const env = environment();
    let calls = 0;
    let signal;
    const handler = createChatHandler({ timeoutMs: 10, fetchImpl: async (_, options) => {
      calls++;
      signal = options.signal;
      return stalledBody ? new Response(new ReadableStream({ start() {} })) : new Promise(() => {});
    } });
    const response = await handler(request(), env);
    assert.equal(response.status, 504);
    assert.deepEqual(await response.json(), { error: 'provider_timeout', remaining: 49 });
    assert.equal(signal.aborted, true);
    assert.equal(calls, 1);
    assert.equal(env.CHAT_BUDGET.used, 1);
  }
});

test('blocked, empty, oversized, nontext, malformed and secret-echo responses fail closed', async () => {
  const variants = [
    () => Response.json({ promptFeedback: { blockReason: 'SAFETY' } }),
    () => provider(''),
    () => provider('a'.repeat(6001)),
    () => provider('test-only-sentinel-secret'),
    () => Response.json({ candidates: [{ finishReason: 'SAFETY', content: { parts: [{ text: 'unsafe' }] } }] }),
    () => Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ functionCall: { name: 'tool' } }] } }] }),
    () => new Response('not JSON'),
    () => new Response('a'.repeat(65537)),
    () => { throw new Error('test-only-sentinel-secret private error'); },
  ];
  for (const variant of variants) {
    const env = environment();
    const response = await createChatHandler({ fetchImpl: async () => variant() })(request(), env);
    assert.equal(response.status, 503);
    const result = await response.json();
    assert.equal(result.reply, undefined);
    assert.equal(result.source, undefined);
    assert.equal(JSON.stringify(result).includes(env.GEMINI_API_KEY), false);
    assert.equal(env.CHAT_BUDGET.used, 1);
  }
});

test('budget unavailable or missing row prevents all provider attempts', async () => {
  for (const db of [undefined, { prepare() { throw new Error('private database details'); } }, { prepare() { return { bind() { return this; }, first: async () => null }; } }]) {
    const handler = createChatHandler({ fetchImpl: () => assert.fail('provider called') });
    const env = { ...environment(), CHAT_BUDGET: db };
    assert.equal((await handler(request(), env)).status, 503);
    assert.equal((await handler(new Request('https://propertywilson.com/api/chat'), env)).status, 503);
  }
});

test('www and local same-origin preview accepted, absent Origin rejected', async () => {
  const handler = createChatHandler({ fetchImpl: async () => provider() });
  const env = environment();
  assert.equal((await handler(request(undefined, { Origin: 'https://www.propertywilson.com' }), env)).status, 200);
  const local = new Request('http://localhost:8788/api/chat', { method: 'POST', headers: { Origin: 'http://localhost:8788', 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: 'hello' }] }) });
  assert.equal((await handler(local, env)).status, 200);
  const missing = request();
  missing.headers.delete('Origin');
  assert.equal((await handler(missing, env)).status, 403);
});

test('text with thoughtSignature returns text only, without provider metadata', async () => {
  const handler = createChatHandler({ fetchImpl: async () => Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'General property guidance', thoughtSignature: 'private-signature' }] } }] }) });
  const response = await handler(request(), environment());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { reply: 'General property guidance', source: 'gemini', remaining: 49 });
});

test('actual SQLite UPDATE RETURNING enforces persistent global cap and only budget data is written', async () => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec("CREATE TABLE pilot_budget(id TEXT PRIMARY KEY,used INTEGER NOT NULL); INSERT INTO pilot_budget VALUES('propertywilson-v1',0)");
  const db = {
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      let bindings = [];
      return { bind(...args) { bindings = args; return this; }, async first() { return statement.get(...bindings) ?? null; } };
    },
  };
  try {
    const env = environment(db);
    let calls = 0;
    const fetchImpl = async () => { calls++; return provider(); };
    const handler = createChatHandler({ fetchImpl });
    const results = await Promise.all(Array.from({ length: 55 }, () => handler(request(), env)));
    assert.equal(results.filter(result => result.status === 200).length, 50);
    assert.equal(results.filter(result => result.status === 429).length, 5);
    assert.equal(calls, 50);
    assert.equal(sqlite.prepare('SELECT used FROM pilot_budget').get().used, 50);
    assert.deepEqual(await (await createChatHandler({ fetchImpl })(new Request('https://propertywilson.com/api/chat'), env)).json(), { available: true, remaining: 0 });
    assert.deepEqual(sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row => row.name), ['pilot_budget']);
  } finally {
    sqlite.close();
  }
});
