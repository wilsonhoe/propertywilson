import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { setTimeout } from 'node:timers/promises';
import { kill } from 'node:process';

const root = fileURLToPath(new URL('../', import.meta.url));
const stylesheet = '<link rel="stylesheet" href="/assets/chatbot/chatbot.css">';
const script = '<script src="/assets/chatbot/chatbot.js" defer></script>';
let directory;
let process;
let origin;
let output = '';

before(async () => {
  directory = await mkdtemp(join(tmpdir(), 'propertywilson-worker-test-'));
  const entry = join(directory, 'worker.mjs');
  await writeFile(entry, `import worker from ${JSON.stringify(join(root, 'scripts/chat-worker.mjs'))};
export default { async fetch(request, env) {
  const url = new URL(request.url);
  const html = (await request.text()).replaceAll('__FIXTURE_ORIGIN__', url.origin);
  return worker.fetch(new Request(request.url), { ...env, ASSETS: { fetch: async () => new Response(html, { status: Number(url.searchParams.get('status') ?? 200), headers: { 'Content-Type': url.searchParams.get('type') ?? 'text/html', 'X-Fixture': 'preserved' } }) } });
} };`);
  const socket = createServer();
  await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  origin = `http://127.0.0.1:${port}`;
  process = spawn('npx', ['wrangler', 'dev', entry, '--config', join(root, 'config/wrangler.jsonc'), '--port', String(port), '--persist-to', join(directory, 'state'), '--show-interactive-dev-session', 'false'], { cwd: root, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  process.stdout.on('data', data => { output += data; });
  process.stderr.on('data', data => { output += data; });
  for (let attempt = 0; attempt < 150; attempt++) {
    if (process.exitCode !== null) throw new Error(`Wrangler exited: ${output}`);
    try {
      await fetch(origin);
      return;
    } catch {
      await setTimeout(200);
    }
  }
  throw new Error(`Wrangler did not become ready: ${output}`);
}, { timeout: 35000 });

after(async () => {
  if (process) {
    for (const signal of ['SIGTERM', 'SIGKILL']) {
      try {
        kill(-process.pid, signal);
      } catch (error) {
        if (error.code !== 'ESRCH') throw error;
      }
      if (signal === 'SIGTERM' && process.exitCode === null) await Promise.race([new Promise(resolve => process.once('exit', resolve)), setTimeout(2000)]);
    }
    process.stdout.destroy();
    process.stderr.destroy();
  }
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function responseFor(path, html, options = {}) {
  const url = new URL(path, origin);
  for (const [key, value] of Object.entries(options)) url.searchParams.set(key, value);
  return fetch(url, { method: 'POST', body: html });
}

test('real HTMLRewriter injects exactly once on every public page and preserves original HTML', async () => {
  for (const path of ['/', '/tools/', '/bto-vs-resale/', '/hdb-grants/']) {
    const original = await readFile(join(root, path, 'index.html'), 'utf8');
    const response = await responseFor(path, original);
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('X-Fixture'), 'preserved');
    assert.equal(html.split(stylesheet).length - 1, 1);
    assert.equal(html.split(script).length - 1, 1);
    assert.ok(html.indexOf(stylesheet) < html.indexOf('</head>'));
    assert.ok(html.indexOf(script) < html.indexOf('</body>'));
    assert.equal(html.replace(stylesheet, '').replace(script, ''), original);
  }
});

test('real HTMLRewriter replaces existing duplicate tags, including query strings and absolute URLs', async () => {
  const html = `<html><head>${stylesheet}${stylesheet}<link href="__FIXTURE_ORIGIN__/assets/chatbot/chatbot.css?v=old" rel="stylesheet"><link rel="stylesheet" href="/assets/site.css"><link href="http://[invalid" rel="stylesheet"></head><body>${script}${script}<script src="__FIXTURE_ORIGIN__/assets/chatbot/chatbot.js?v=old"></script><script src="https://example.com/assets/chatbot/chatbot.js"></script><p>Preserve me</p></body></html>`;
  const response = await responseFor('/tools/', html);
  const result = await response.text();
  assert.equal(result.split(stylesheet).length - 1, 1);
  assert.equal(result.split(script).length - 1, 1);
  assert.equal(result.includes('v=old'), false, result);
  assert.ok(result.includes('<link rel="stylesheet" href="/assets/site.css">'));
  assert.ok(result.includes('<link href="http://[invalid" rel="stylesheet">'));
  assert.ok(result.includes('<script src="https://example.com/assets/chatbot/chatbot.js"></script>'));
  assert.ok(result.includes('<p>Preserve me</p>'));
});

test('assets retain body, status and headers, while the API bypasses asset lookup', async () => {
  const asset = await responseFor('/assets/example.txt', 'asset-body', { type: 'text/plain', status: '404' });
  assert.equal(asset.status, 404);
  assert.equal(asset.headers.get('X-Fixture'), 'preserved');
  assert.equal(await asset.text(), 'asset-body');
  const api = await responseFor('/api/property-chat', '<html><head></head><body>Do not serve</body></html>');
  assert.equal(api.headers.get('X-Fixture'), null);
  assert.match(api.headers.get('Content-Type'), /application\/json/);
  assert.equal((await api.json()).error, 'budget_unavailable');
});
