import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';

const source = readFileSync(new URL('../assets/chatbot/chatbot.js', import.meta.url), 'utf8');

function harness({ viewport } = {}) {
  let document;
  class Element {
    constructor(tag) {
      this.tagName = tag;
      this.children = [];
      this.attributes = {};
      this.listeners = {};
      this.value = '';
      this.hidden = false;
      this.isConnected = true;
      this.textContent = '';
      this.style = { values: new Map(), setProperty(name, value) { this.values.set(name, value); } };
    }
    set innerHTML(_) { throw new Error('Unsafe rendering'); }
    get textContent() { return this.text + this.children.map(child => child.textContent).join(''); }
    set textContent(value) { this.text = value; this.children = []; }
    append(...nodes) { this.children.push(...nodes); }
    setAttribute(name, value) { this.attributes[name] = value; }
    addEventListener(name, callback) { (this.listeners[name] ||= []).push(callback); }
    focus() { document.activeElement = this; }
    async fire(name, props = {}) {
      for (const callback of this.listeners[name] || []) await callback({ preventDefault() {}, ...props });
    }
  }
  const body = new Element('body');
  const listeners = {};
  const all = () => {
    const result = [];
    const walk = node => {
      result.push(node);
      for (const child of node.children) walk(child);
    };
    walk(body);
    return result;
  };
  document = {
    body,
    readyState: 'complete',
    activeElement: body,
    createElement: tag => new Element(tag),
    getElementById: id => all().find(node => node.id === id),
    addEventListener: (name, callback) => { listeners[name] = callback; }
  };
  const calls = [];
  const responses = [];
  const timers = new Map();
  let timerId = 0;
  const context = vm.createContext({
    document, AbortController, URL, visualViewport: viewport,
    setTimeout: (callback, ms) => { assert.equal(ms, 25000); timers.set(++timerId, callback); return timerId; },
    clearTimeout: id => timers.delete(id),
    fetch: async (url, options) => {
      calls.push({ url, options });
      assert.equal(url, '/api/property-chat');
      const response = responses.shift();
      if (typeof response === 'function') return response(options);
      if (response instanceof Error) throw response;
      if (!response) throw new Error('Missing fixture');
      return { ok: response.ok !== false, json: async () => response.data };
    }
  });
  vm.runInContext(source, context);
  const get = name => all().find(node => node.className?.split(' ').includes(`pw-chat-${name}`));
  const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
  const open = async (remaining = 50) => {
    responses.push({ data: { available: true, remaining } });
    get('launcher').focus();
    await get('launcher').fire('click');
    await flush();
  };
  const submit = async text => {
    get('input').value = text;
    await get('input').fire('input');
    await get('form').fire('submit');
  };
  return { document, get, calls, responses, open, submit, flush, timers, context, listeners, all };
}

test('no request on load; open checks status; Escape and close return focus; duplicate mount is ignored', async () => {
  const h = harness();
  assert.equal(h.calls.length, 0);
  await h.open();
  assert.equal(h.calls.length, 1);
  assert.equal(h.get('panel').hidden, false);
  assert.equal(h.get('launcher').attributes['aria-expanded'], 'true');
  assert.equal(h.document.activeElement, h.get('close'));
  h.listeners.keydown({ key: 'Escape', preventDefault() {} });
  assert.equal(h.get('panel').hidden, true);
  assert.equal(h.document.activeElement, h.get('launcher'));
  await h.open();
  await h.get('close').fire('click');
  assert.equal(h.document.activeElement, h.get('launcher'));
  vm.runInContext(source, h.context);
  assert.equal(h.document.body.children.length, 1);
});

test('starter only fills input; replies render literal text and validated contract; no persistence', async () => {
  const h = harness();
  await h.open();
  await h.get('starter').fire('click');
  assert.match(h.get('input').value, /HDB/);
  assert.equal(h.calls.length, 1);
  h.responses.push({ data: { reply: '<img src=x onerror=alert(1)>', source: 'gemini', remaining: 49 } });
  await h.submit('Compare HDB and condo');
  const post = h.calls[1];
  assert.equal(post.options.method, 'POST');
  assert.deepEqual(JSON.parse(post.options.body), { messages: [{ role: 'user', content: 'Compare HDB and condo' }] });
  assert.equal(h.get('message-assistant').children[1].textContent, '<img src=x onerror=alert(1)>');
  assert.equal(h.get('input').value, '');
  assert.equal(h.timers.size, 0);
  assert.match(h.get('notice').textContent, /Messages go to Google Gemini/);
  assert.equal(h.get('handoff').href, 'https://wa.me/6591448211');
});

test('pending prevents duplicate submission; timeout aborts without resubmission and preserves input', async () => {
  const h = harness();
  await h.open();
  h.responses.push(options => new Promise((resolve, reject) => {
    options.signal.addEventListener('abort', () => {
      const error = new Error('Aborted');
      error.name = 'AbortError';
      reject(error);
    });
  }));
  h.get('input').value = 'My question';
  const pending = h.get('form').fire('submit');
  await h.flush();
  assert.equal(h.get('send').disabled, true);
  assert.equal(h.get('input').readOnly, true);
  await h.get('form').fire('submit');
  assert.equal(h.calls.length, 2);
  [...h.timers.values()][0]();
  await pending;
  assert.match(h.get('error').textContent, /25 seconds/);
  assert.equal(h.get('input').value, 'My question');
  assert.equal(h.get('send').disabled, true);
  assert.equal(h.get('retry').hidden, false);
  assert.equal(h.calls.length, 2);
});

test('unavailable, exhausted, malformed and non-2xx states never fabricate replies', async () => {
  const h = harness();
  h.responses.push({ data: { available: false, remaining: 50 } });
  await h.get('launcher').fire('click');
  await h.flush();
  await h.submit('hello');
  assert.equal(h.calls.length, 1);
  assert.match(h.get('status').textContent, /unavailable/);
  h.responses.push({ data: { available: true, remaining: 0 } });
  await h.get('retry').fire('click');
  assert.match(h.get('status').textContent, /fully used/);
  assert.equal(h.get('send').disabled, true);
  await h.get('close').fire('click');
  await h.open();
  h.responses.push({ ok: false, data: { error: 'Quota exhausted', code: 'LIMIT' } });
  await h.submit('test');
  assert.equal(h.get('message-assistant'), undefined);
  assert.equal(h.get('error').hidden, false);
  h.responses.push({ data: { available: 'yes', remaining: 9 } });
  await h.get('retry').fire('click');
  assert.equal(h.get('send').disabled, true);
  assert.match(h.get('status').textContent, /not confirmed/);
});

test('history is bounded to seven, starts user, each <=1600 and total <=6000; input limit enforced', async () => {
  const h = harness();
  await h.open();
  for (let index = 0; index < 9; index++) {
    h.responses.push({ data: { reply: 'a'.repeat(3000), source: 'gemini', remaining: 49 - index } });
    await h.submit('u'.repeat(1000));
    const { messages } = JSON.parse(h.calls.at(-1).options.body);
    assert.ok(messages.length <= 7);
    assert.equal(messages[0].role, 'user');
    assert.equal(messages.at(-1).role, 'user');
    assert.ok(messages.every(message => message.content.length <= 1600));
    assert.ok(messages.reduce((n, message) => n + message.content.length, 0) <= 6000);
  }
  const before = h.calls.length;
  await h.submit('x'.repeat(1001));
  await h.submit('  ');
  assert.equal(h.calls.length, before);
});

test('last reply exhausts pilot and disables further sends', async () => {
  const h = harness();
  await h.open(1);
  h.responses.push({ data: { reply: 'Final reply', source: 'gemini', remaining: 0 } });
  await h.submit('hello');
  assert.match(h.get('status').textContent, /fully used/);
  assert.equal(h.get('send').disabled, true);
  await h.submit('another');
  assert.equal(h.calls.length, 2);
});

test('assistant replies format headings, lists, emphasis and safe links without HTML insertion', async () => {
  const h = harness();
  await h.open();
  h.responses.push({ data: { reply: '### Reviewing the tenancy agreement\n\nCheck the **important terms** first.\n\n* **Diplomatic clause:** Read the notice period.\n* Confirm *responsibilities* and `dates`.\n\n1. Review the agreement.\n2. Check [HDB guidance](https://www.hdb.gov.sg/).', source: 'gemini', remaining: 45 } });
  await h.submit('What should I check before renting?');
  const content = h.get('message-assistant').children[1];
  assert.equal(content.children[0].tagName, 'h3');
  assert.equal(content.children[0].textContent, 'Reviewing the tenancy agreement');
  const list = content.children.find(node => node.tagName === 'ul');
  assert.equal(list.children.length, 2);
  assert.equal(list.children[0].children[0].tagName, 'strong');
  assert.equal(list.children[0].children[0].textContent, 'Diplomatic clause:');
  assert.equal(content.children.find(node => node.tagName === 'ol').children.length, 2);
  const link = h.all().find(node => node.tagName === 'a' && node.textContent === 'HDB guidance');
  assert.equal(link.href, 'https://www.hdb.gov.sg/');
  assert.equal(link.rel, 'noopener noreferrer');
  assert.equal(content.textContent.includes('**'), false);
  assert.equal(content.textContent.includes('###'), false);
  assert.equal(h.get('starters').hidden, true);
});

test('assistant links reject executable schemes and user text remains literal', async () => {
  const h = harness();
  await h.open();
  h.responses.push({ data: { reply: '[Bad link](javascript:alert) [Data link](data:text/html,evil) [Invalid](http://[) <svg onload=alert(1)>\n\nVisit https://www.hdb.gov.sg/.', source: 'gemini', remaining: 45 } });
  await h.submit('**Literal user message**');
  assert.equal(h.get('message-user').children[1].textContent, '**Literal user message**');
  const content = h.get('message-assistant').children[1];
  assert.match(content.textContent, /javascript:alert/);
  assert.match(content.textContent, /<svg onload=alert\(1\)>/);
  assert.equal(h.all().some(node => node.tagName === 'svg'), false);
  assert.equal(h.all().some(node => node.tagName === 'a' && /^(javascript|data):/.test(node.href || '')), false);
  assert.ok(h.all().some(node => node.tagName === 'a' && node.href === 'https://www.hdb.gov.sg/'));
});

test('visual viewport resize and pan update the panel geometry for an on-screen keyboard', () => {
  const events = {};
  const viewport = { height: 667, offsetTop: 0, addEventListener(name, callback) { events[name] = callback; } };
  const h = harness({ viewport });
  const root = h.document.body.children[0];
  assert.equal(root.style.values.get('--pw-viewport-height'), '667px');
  viewport.height = 320;
  events.resize();
  assert.equal(root.style.values.get('--pw-viewport-height'), '320px');
  viewport.offsetTop = 42;
  events.scroll();
  assert.equal(root.style.values.get('--pw-viewport-top'), '42px');
});
