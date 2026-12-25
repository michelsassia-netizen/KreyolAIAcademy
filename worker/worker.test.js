// Runs the Worker in Cloudflare's local runtime with fake keys and fake AI services.
// Nothing is deployed and nothing is spent:  cd worker && npm ci && npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Miniflare, Response, convertV4MiniflareOptions } from 'miniflare';

const SITE = 'https://kreyolaihub.com';

async function start(t, vars = {}, { counter = true } = {}) {
  const calls = [];
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    scriptPath: fileURLToPath(new URL('./worker.js', import.meta.url)),
    compatibilityDate: '2024-11-01',
    bindings: { ANTHROPIC_API_KEY: 'fake-key', OPENAI_API_KEY: 'fake-key', RL_PER_MIN: '1000', RL_PER_DAY: '1000', ...vars },
    durableObjects: counter ? { RATE_LIMITER: { className: 'RateLimiter', useSQLite: true } } : {},
    async outboundService(request) {
      const url = new URL(request.url);
      const isChat = url.hostname === 'api.anthropic.com';
      calls.push({ host: url.hostname, body: isChat || url.hostname === 'alerts.test' ? await request.json() : null });
      if (vars.UPSTREAM_FAILS) return new Response('secret upstream detail', { status: 500 });
      return Response.json(isChat ? { content: [{ type: 'text', text: 'Bonjou!' }], stop_reason: 'end_turn' } : { text: 'bonjou' });
    },
  }));
  t.after(() => mf.dispose());
  const chat = (body = {}, { ip = '1.1.1.1', origin = SITE } = {}) => mf.dispatchFetch('https://worker.test/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip, ...(origin ? { Origin: origin } : {}) },
    body: typeof body === 'string' ? body : JSON.stringify({ messages: [{ role: 'user', content: 'Bonjou' }], ...body }),
  });
  const voice = async (file = new Blob(['audio'])) => {
    const form = new FormData();
    form.append('file', file, 'a.webm');
    const encoded = new globalThis.Response(form);
    return mf.dispatchFetch('https://worker.test/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': encoded.headers.get('Content-Type'), Origin: SITE, 'CF-Connecting-IP': '1.1.1.1' },
      body: Buffer.from(await encoded.arrayBuffer()),
    });
  };
  return { mf, calls, chat, voice };
}
const statuses = async list => (await Promise.all(list)).map(r => r.status);
const count = (list, value) => list.filter(x => x === value).length;

test('site-wide cap holds exactly under simultaneous requests', async t => {
  const { calls, chat } = await start(t, { RL_SITE_CHAT_PER_DAY: '20' });
  const got = await statuses(Array.from({ length: 60 }, (_, i) => chat({}, { ip: `10.0.0.${i}` })));
  assert.equal(count(got, 200), 20);
  assert.equal(count(got, 429), 40);
  assert.equal(calls.length, 20);
});

test('per-minute and per-day limits apply to each visitor separately', async t => {
  for (const limit of ['RL_PER_MIN', 'RL_PER_DAY']) {
    const { chat } = await start(t, { [limit]: '5' });
    assert.equal(count(await statuses(Array.from({ length: 12 }, () => chat())), 200), 5, limit);
    assert.equal((await chat({}, { ip: '2.2.2.2' })).status, 200, limit);
  }
});

test('IPv6 addresses in one network share a limit', async t => {
  const { chat } = await start(t, { RL_PER_DAY: '1' });
  assert.equal((await chat({}, { ip: '2001:db8:1:2::1' })).status, 200);
  assert.equal((await chat({}, { ip: '2001:db8:1:2:9:9:9:9' })).status, 429);
  assert.equal((await chat({}, { ip: '2001:db8:1:3::1' })).status, 200);
});

test('refuses to spend when the counter is missing', async t => {
  const { calls, chat, voice } = await start(t, {}, { counter: false });
  assert.equal((await chat()).status, 503);
  assert.equal((await voice()).status, 503);
  assert.equal(calls.length, 0);
});

test('other websites are refused, and bad requests cost nothing', async t => {
  const { calls, chat } = await start(t, { RL_SITE_CHAT_PER_DAY: '1' });
  assert.equal((await chat({}, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await chat({}, { origin: null })).status, 403);
  assert.equal((await chat('not json')).status, 400);
  assert.equal((await chat('null')).status, 400);
  assert.equal((await chat({ messages: [] })).status, 400);
  assert.equal((await chat({ promptId: 'nope' })).status, 400);
  assert.equal((await chat('x'.repeat(200000))).status, 413);
  assert.equal((await chat({ messages: [{ role: 'user', content: 'x'.repeat(30000) }] })).status, 413);
  assert.equal(calls.length, 0);
  assert.equal((await chat()).status, 200); // none of the above used the single allowed request
});

test('model and reply length are locked', async t => {
  const { calls, chat } = await start(t);
  await chat({ model: 'some-expensive-model', max_tokens: 999999 });
  assert.equal(calls[0].body.model, 'claude-sonnet-5-6');
  assert.equal(calls[0].body.max_tokens, 1024);
});

test('both the current website and the updated one work', async t => {
  const { calls, chat } = await start(t);
  assert.equal((await chat({ system: 'Old site instructions' })).status, 200);
  assert.equal(calls[0].body.system, 'Old site instructions');
  for (const promptId of ['grann', 'lekol', 'lakay', 'grannfull']) {
    assert.equal((await chat({ promptId, system: 'ignored' })).status, 200);
    const { system } = calls.at(-1).body;
    assert.ok(system.length > 500 && !system.includes('ignored'), promptId);
  }
});

test('long conversations keep going from the most recent messages', async t => {
  const { calls, chat } = await start(t);
  const messages = Array.from({ length: 61 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `${i} ` + 'x'.repeat(1000) }));
  assert.equal((await chat({ messages })).status, 200);
  const sent = calls[0].body.messages;
  assert.equal(sent[0].role, 'user');
  assert.ok(sent.at(-1).content.startsWith('60 '));
});

test('voice works and has its own cap', async t => {
  const { chat, voice } = await start(t, { RL_SITE_VOICE_PER_DAY: '2' });
  const first = await voice();
  assert.deepEqual([first.status, await first.json()], [200, { text: 'bonjou' }]);
  assert.deepEqual([(await voice()).status, (await voice()).status, (await chat()).status], [200, 429, 200]);
});

test('AI errors do not leak details', async t => {
  const { chat } = await start(t, { UPSTREAM_FAILS: '1' });
  const res = await chat();
  assert.equal(res.status, 502);
  assert.ok(!(await res.text()).includes('secret'));
});

test('alerts are sent once at 80% and once at the cap', async t => {
  const { calls, chat } = await start(t, { RL_SITE_CHAT_PER_DAY: '10', ALERT_WEBHOOK: 'https://alerts.test/' });
  for (let i = 0; i < 12; i++) await chat();
  await new Promise(r => setTimeout(r, 200));
  assert.deepEqual(calls.filter(c => c.host === 'alerts.test').map(c => c.body.text.match(/\d+\/\d+/)[0]), ['8/10', '10/10']);
});
