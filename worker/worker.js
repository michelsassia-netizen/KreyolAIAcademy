/**
 * KreyòlAIHub — Cloudflare Worker (protected version, December 2026)
 *
 *   POST /            → Claude chat (Anthropic Messages API)
 *   POST /transcribe  → speech-to-text (Whisper) for the voice mic
 *
 * What protects your credits:
 *   1. Only requests coming from your own website are accepted.
 *   2. Only the AI models your site uses are allowed.
 *   3. Each visitor has a limit per minute and per day.
 *   4. The whole site has a limit per day.
 *   5. Very long messages and large recordings are refused.
 *
 * SECRETS (already set in Cloudflare — keep them as they are):
 *   ANTHROPIC_API_KEY   required for chat
 *   OPENAI_API_KEY      required for voice
 *   Optional: STT_BASE, STT_MODEL (e.g. to use Groq for voice)
 *
 * DATABASE: a D1 database bound with the variable name  DB  keeps the daily
 * counts. Without it the site still works, but the limits are only approximate.
 */

// ── Settings you can change ──────────────────────────────────────────────────
const ALLOWED_ORIGINS = ['https://kreyolaihub.com', 'https://www.kreyolaihub.com'];
const ALLOWED_MODELS = ['claude-haiku-4-5-20251001', 'claude-sonnet-5'];
const LIMITS = {
  perMinute: 10,     // messages one visitor can send per minute
  perDay: 60,        // messages one visitor can send per day
  siteChat: 500,     // chat messages per day for the whole site
  siteVoice: 100,    // voice recordings per day for the whole site
};
const MAX_REPLY_TOKENS = 1024;
const MAX_MESSAGE_CHARS = 6000;            // longest single message a visitor can send
const MAX_SYSTEM_CHARS = 8000;
const MAX_HISTORY_CHARS = 24000;           // older messages are dropped past this
const MAX_HISTORY_MESSAGES = 20;
const MAX_BODY_BYTES = 400 * 1024;
const MAX_AUDIO_BYTES = 3 * 1024 * 1024;
// ─────────────────────────────────────────────────────────────────────────────

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = ALLOWED_ORIGINS.includes(origin);
    const cors = {
      'Access-Control-Allow-Origin': allowed ? origin : ALLOWED_ORIGINS[0],
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
    };
    if (!allowed) return fail('forbidden', 'This service only works on kreyolaihub.com.', 403, cors);
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (request.method !== 'POST') return fail('method', 'POST only.', 405, cors);

    const path = new URL(request.url).pathname;
    try {
      if (path === '/transcribe') return await handleTranscribe(request, env, cors);
      if (path === '/') return await handleChat(request, env, cors);
      return fail('not_found', 'Not found.', 404, cors);
    } catch (e) {
      console.error('worker error:', e && e.message);
      return fail('server', 'Something went wrong. Please try again.', 500, cors);
    }
  },
};

function json(obj, status, cors) {
  return new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}
function fail(code, message, status, cors) { return json({ error: { code, message } }, status, cors); }

// Reads a body without ever holding more than `max` bytes. Returns null if too big.
async function readLimited(request, max) {
  if (Number(request.headers.get('Content-Length') || 0) > max) return null;
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { await reader.cancel(); return null; }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.byteLength; }
  return all;
}

// ── Limits ───────────────────────────────────────────────────────────────────
const memory = new Map();   // backup counter, used if the database is missing or down
let tableReady = false;

async function addOne(env, key, day) {
  if (env.DB) {
    try {
      if (!tableReady) {
        await env.DB.prepare('CREATE TABLE IF NOT EXISTS usage (k TEXT PRIMARY KEY, day TEXT NOT NULL, n INTEGER NOT NULL)').run();
        await env.DB.prepare('DELETE FROM usage WHERE day < ?').bind(day).run();   // keep today only
        tableReady = true;
      }
      const row = await env.DB
        .prepare('INSERT INTO usage (k, day, n) VALUES (?, ?, 1) ON CONFLICT(k) DO UPDATE SET n = n + 1 RETURNING n')
        .bind(key, day).first();
      return row.n;
    } catch (e) { tableReady = false; console.error('usage database:', e && e.message); }
  }
  if (memory.size > 5000) memory.clear();
  const n = (memory.get(key) || 0) + 1;
  memory.set(key, n);
  return n;
}

// A one-way code for the visitor that changes every day; the IP itself is never stored.
async function visitorId(request, env, day) {
  let ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (ip.includes(':')) {                       // IPv6: count the household, not each address
    const [head, tail] = ip.split('::');
    const h = head ? head.split(':') : [];
    const t = tail ? tail.split(':') : [];
    const full = tail === undefined ? h : [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t];
    ip = full.slice(0, 4).join(':');
  }
  const bytes = new TextEncoder().encode(day + '|' + ip + '|' + (env.ANTHROPIC_API_KEY || ''));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
}

// Returns an error response when a limit is reached, otherwise null.
async function checkLimits(request, env, cors, kind) {
  const now = new Date().toISOString();
  const day = now.slice(0, 10);
  const who = await visitorId(request, env, day);
  if (await addOne(env, `m:${now.slice(0, 16)}:${who}`, day) > LIMITS.perMinute)
    return fail('limit_minute', 'Too many messages. Please wait a minute.', 429, cors);
  if (await addOne(env, `d:${day}:${who}`, day) > LIMITS.perDay)
    return fail('limit_person', 'You have reached today’s free limit. Come back tomorrow.', 429, cors);
  const siteMax = kind === 'voice' ? LIMITS.siteVoice : LIMITS.siteChat;
  if (await addOne(env, `s:${day}:${kind}`, day) > siteMax)
    return fail('limit_site', 'The free service is full for today. Come back tomorrow.', 429, cors);
  return null;
}

// ── Claude chat ──────────────────────────────────────────────────────────────
async function handleChat(request, env, cors) {
  if (!env.ANTHROPIC_API_KEY) return fail('config', 'Server missing ANTHROPIC_API_KEY secret.', 500, cors);

  const raw = await readLimited(request, MAX_BODY_BYTES);
  if (!raw) return fail('too_long', 'Message is too long.', 413, cors);
  let body;
  try { body = JSON.parse(new TextDecoder().decode(raw)); } catch { body = null; }
  if (!body || typeof body !== 'object') return fail('bad_request', 'Invalid JSON body.', 400, cors);

  const model = body.model || ALLOWED_MODELS[0];
  if (!ALLOWED_MODELS.includes(model)) return fail('bad_model', 'This AI model is not allowed.', 400, cors);

  const system = body.system === undefined ? '' : body.system;
  if (typeof system !== 'string' || system.length > MAX_SYSTEM_CHARS) return fail('bad_request', 'Invalid instructions.', 400, cors);

  let messages = Array.isArray(body.messages) ? body.messages : [];
  const valid = messages.length > 0 && messages.every(m =>
    m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim());
  if (!valid || messages[messages.length - 1].role !== 'user') return fail('bad_request', 'Invalid messages.', 400, cors);
  if (messages[messages.length - 1].content.length > MAX_MESSAGE_CHARS) return fail('too_long', 'Message is too long.', 413, cors);

  // Keep only the recent part of long conversations, always starting with the visitor.
  messages = messages.slice(-MAX_HISTORY_MESSAGES).map(m => ({ role: m.role, content: m.content.slice(0, MAX_MESSAGE_CHARS) }));
  let total = messages.reduce((sum, m) => sum + m.content.length, 0);
  while (messages.length > 1 && (total > MAX_HISTORY_CHARS || messages[0].role !== 'user')) total -= messages.shift().content.length;

  const blocked = await checkLimits(request, env, cors, 'chat');
  if (blocked) return blocked;

  const wanted = Math.floor(Number(body.max_tokens)) || 600;
  const payload = { model, max_tokens: Math.min(Math.max(wanted, 1), MAX_REPLY_TOKENS), messages };
  if (system) payload.system = system;

  const upstream = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify(payload),
  });
  if (!upstream.ok) {
    console.error('Anthropic', upstream.status, (await upstream.text()).slice(0, 500));   // details stay in your logs
    return fail('ai_unavailable', 'The AI is not available right now.', 502, cors);
  }
  return new Response(upstream.body, { status: 200, headers: { ...cors, 'Content-Type': 'application/json' } });
}

// ── Speech-to-text (Whisper) ─────────────────────────────────────────────────
async function handleTranscribe(request, env, cors) {
  if (!env.OPENAI_API_KEY) return fail('config', 'Server missing OPENAI_API_KEY secret.', 500, cors);

  const raw = await readLimited(request, MAX_AUDIO_BYTES + 10 * 1024);
  if (!raw) return fail('too_long', 'Recording is too long.', 413, cors);
  let form;
  try { form = await new Response(raw, { headers: { 'Content-Type': request.headers.get('Content-Type') || '' } }).formData(); }
  catch { return fail('bad_request', 'Expected a recording.', 400, cors); }
  const file = form.get('file');
  if (!file || typeof file === 'string' || !file.size) return fail('bad_request', 'Missing recording.', 400, cors);

  const blocked = await checkLimits(request, env, cors, 'voice');
  if (blocked) return blocked;

  const out = new FormData();
  out.append('file', file, 'audio.webm');
  out.append('model', env.STT_MODEL || 'whisper-1');
  out.append('response_format', 'json');
  // Whisper's Haitian Creole support is partial; a language hint still helps.
  const lang = form.get('language');
  if (['ht', 'fr', 'en'].includes(lang)) out.append('language', lang);
  const prompt = form.get('prompt');
  if (typeof prompt === 'string' && prompt) out.append('prompt', prompt.slice(0, 500));

  const base = (env.STT_BASE || 'https://api.openai.com/v1').replace(/\/$/, '');
  const upstream = await fetch(base + '/audio/transcriptions', {
    method: 'POST', headers: { Authorization: 'Bearer ' + env.OPENAI_API_KEY }, body: out,
  });
  if (!upstream.ok) {
    console.error('Speech-to-text', upstream.status, (await upstream.text()).slice(0, 500));
    return fail('ai_unavailable', 'Voice is not available right now.', 502, cors);
  }
  return new Response(upstream.body, { status: 200, headers: { ...cors, 'Content-Type': 'application/json' } });
}
