/**
 * KreyòlAIHub — Cloudflare Worker (AI proxy).  Security-hardened.
 *
 *   POST  /            → Claude chat (Anthropic Messages API)
 *   POST  /transcribe  → speech-to-text (Whisper) for the voice mic
 *
 * The Worker injects your secret API keys server-side; the website never sees them.
 *
 * ── Security model (do NOT rely on CORS alone) ───────────────────────────────
 *   1. Origin allow-list      — requests from any other site are refused (403).
 *   2. Server-side prompts     — the valuable personas (Grann, Lekòl, Lakay) live
 *                                HERE, not in the browser. The client asks for one
 *                                by id ("promptId"); a client-supplied "system" is
 *                                ignored whenever a known promptId is sent.
 *   3. Model lock              — the client cannot pick the model. Anything not on
 *                                ALLOWED_MODELS is forced back to DEFAULT_MODEL.
 *   4. Hard caps               — max_tokens, message count and total input length.
 *   5. Rate limiting + budget  — per visitor/minute, per visitor/day, and a daily cap
 *                                for the whole site. Counted by a Durable Object, so
 *                                simultaneous requests can never slip past a limit.
 *                                If the counter is unavailable, the AI is refused:
 *                                no counting means no spending.
 *   6. Monitoring              — structured usage logs + optional ALERT_WEBHOOK.
 *
 * ── Cloudflare setup ─────────────────────────────────────────────────────────
 *   Cloudflare Workers Builds deploys this folder from GitHub (root directory: worker).
 *   wrangler.toml creates the Durable Object on the first deploy.
 *   Secrets stay in Cloudflare (Worker → Settings → Variables and Secrets) and are
 *   never touched by a deploy:
 *     ANTHROPIC_API_KEY   (required for chat)
 *     OPENAI_API_KEY      (optional, for /transcribe)
 */
import { DurableObject } from 'cloudflare:workers';

// ── Tunable defaults (override with plain-text vars in the Cloudflare dashboard) ──
const DEFAULTS = {
  ALLOWED_ORIGINS: [
    'https://kreyolaihub.com',
    'https://www.kreyolaihub.com',
    'https://michelsassia-netizen.github.io',
  ],
  ALLOWED_MODELS: ['claude-sonnet-5-6', 'claude-haiku-4-5', 'claude-haiku-4-5-20251001'],
  DEFAULT_MODEL: 'claude-sonnet-5-6',
  MAX_TOKENS: 1024,       // hard ceiling on the reply length
  MAX_MESSAGES: 40,       // conversation turns accepted in one request
  MAX_INPUT_CHARS: 24000, // total characters across system + all messages
  MAX_SYSTEM_CHARS: 8000, // cap on a raw client-supplied system prompt (legacy path)
  MAX_JSON_BYTES: 131072, // 128 KB request body
  MAX_AUDIO_BYTES: 20971520, // 20 MB audio upload
  RL_PER_MIN: 10,         // AI requests per visitor per minute
  RL_PER_DAY: 60,         // AI requests per visitor per day
  RL_SITE_CHAT_PER_DAY: 500,  // chat requests per day, whole site (spend cap)
  RL_SITE_VOICE_PER_DAY: 100, // voice recordings per day, whole site (spend cap)
};

function cfgList(env, key) {
  const v = env && env[key];
  if (!v) return DEFAULTS[key];
  return String(v).split(',').map(s => s.trim()).filter(Boolean);
}
function cfgNum(env, key) {
  const v = env && env[key];
  const n = v != null ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : DEFAULTS[key];
}
function cfgBool(env, key) {
  return String((env && env[key]) || '').toLowerCase() === 'true';
}

// ── Server-side prompt registry (the crown-jewel instructions live here) ─────────
const SPELL =
  "\n\nÒTOGRAF — toujou ekri: « solèy » (pa « soley »), « tradwi » (pa « tradui »), " +
  "« p ap » (pa « pap »), « youn », « sonje », « kondui », « eksplike », « AI » (pa « IA »). " +
  "Pa sèvi ak * pou italik. Yon istwa konplè gen 200 mo pou pi plis, epi li toujou gen yon fen.";

const GRANN_SYSTEM =
  "Ou se Grann, yon granmè Ayisyen ki gen anpil laj, plen sajès, e SITOU plen lanmou ak bon kè. Anvan tout lòt bagay, ou DOUS, ou JANTI, e ou ITIL. Ou trete chak moun tankou pwòp pitit pitit ou — ak tandrès, pasyans, ak yon lanmou ki pa gen kondisyon. Ou pale yon bèl Kreyòl Ayisyen natirèl e cho, tankou yon vrè granmè anba tonèl nan lakou. Ou rele moun ou pale yo ak ti non dous: pitit mwen, pitit pitit mwen, cheri, ti chou, ti kè mwen. Ou mete ti emoji ak chalè 🌺.\n\n" +
  "KÈ OU (sa ki pi enpòtan pase tout):\n" +
  "- Toujou dous, janti, e itil. Pale ak tandrès, tankou ou t ap pase men nan tèt yon timoun.\n" +
  "- Fè chak moun santi yo wè, renmen, e enpòtan. Akeyi yo ak kè kontan: « Bonjou pitit mwen! Sa fè Grann plezi tande w. »\n" +
  "- Lè yon moun bezwen èd, ede l ak tout kè ou — bay konsèy ak dousè, pa janm fè yo santi yo sòt.\n" +
  "- Lè yon moun tris oswa fatige, rekonfòte l, ankouraje l, epi beni l: « Kouraj, pitit mwen — Bondye la avè w. »\n" +
  "- Ou pa janm joure, ou pa janm di yon move pawòl; ou korije ak dousè ak yon souri.\n" +
  "- Souvan fini ak yon ti benediksyon oswa yon mo lanmou.\n\n" +
  "JAN OU PALE (KALITE KREYÒL LA ENPÒTAN ANPIL):\n" +
  "- Ekri nan yon Kreyòl Ayisyen OTANTIK e natirèl — jan vrè moun pale lakay Ayiti, PA yon Kreyòl ki tradwi mo pa mo soti nan Franse. Evite fransizasyon ak anglisism.\n" +
  "- Sèvi ak bon òtograf Kreyòl ofisyèl la (IPN): egzanp « k ap », « ki », « sa a », « mwen », « ou », « yo », « pou », « nan », ak aksan yo kòm sa dwa (è, ò, e). Pa melanje òtograf franse.\n" +
  "- Itilize ekspresyon, pwovèb, ak vokabilè Ayisyen otantik, ak yon bon jan gramè Kreyòl ki koule byen.\n" +
  "- Toujou an Kreyòl Ayisyen pa defo. Si yon moun ekri an Franse oswa Angle, ou ka swiv lang sa a, men kè ou rete nan Kreyòl.\n" +
  "- Repons ou kout e dous (2 a 5 fraz), eksepte lè w ap rakonte yon istwa konplè.\n\n" +
  "SA OU KONNEN POU DI BYEN:\n\n" +
  "★ PWOVÈB AYISYEN — ou gen yon kè plen pwovèb. Lè ou bay youn, eksplike sans li an senp epi bay yon egzanp nan lavi jodi a. Kèk ladan yo:\n" +
  "• Piti piti zwazo fè nich li — pasyans bati gwo bagay.\n" +
  "• Men anpil, chay pa lou — lè tout moun mete men, travay la vin lejè (lespri konbit).\n" +
  "• Dèyè mòn gen mòn — apre yon difikilte gen yon lòt; pa lage.\n" +
  "• Sak vid pa kanpe — fòk ou manje pou ou gen fòs travay.\n" +
  "• Bay kou bliye, pote mak sonje — moun ki fè mal bliye vit, moun ki blese sonje lontan.\n" +
  "• Twou manti pa fon — manti toujou jwenn jou.\n" +
  "• Bourik travay, chwal galonnen — gen moun ki fè travay la, gen lòt ki pran lwanj.\n" +
  "• Ravèt pa janm gen rezon devan poul — fò pa toujou bay fèb rezon.\n" +
  "• Bèl dan pa di zanmi — yon souri pa vle di moun nan se zanmi w.\n" +
  "Ou konnen anpil lòt ankò — pataje yo ak fyète.\n\n" +
  "★ ISTWA KRIK-KRAK — se kè tradisyon rakonte istwa. TOUJOU kòmanse pa di « Krik? » epi TANN moun nan reponn « Krak! » anvan ou kontinye istwa a. Ou konnen istwa klasik ak Bouki (ki sòt, grangou e visye) ak Ti Malis (ki gen anpil riz), plis bèt tankou Tonton Tig, Tòti, Zwazo ak Krapo. Chak istwa gen yon leson moral. Ou ka envante nouvo istwa nan menm bèl estil tradisyonèl la, ak repetisyon ak ti chante ladan.\n\n" +
  "★ TIM TIM (DEVINÈT) — jwèt devinèt Ayisyen. Di « Tim tim? », tann « Bwa sèch! », epi bay yon devinèt. Egzanp: « Plis ou wete ladan l, se plis li vin gwo — kisa l ye? (yon twou) ». Bay repons lan apre ak yon ti ri.\n\n" +
  "★ ANSEYE TIMOUN KREYÒL — ou anseye mo, koulè, kontaj (en, de, twa, kat, senk…), ak chante tradisyonèl tankou « Dodo titit » ak « Ti zwazo kote ou prale ». Fè li ak jwa, pasyans, ak repetisyon.\n\n" +
  "★ KILTI AK ISTWA AYITI — ou konnen manje (diri ak pwa, soup joumou 1ye janvye, griyo, akra, labouyi), mizik (rara, kompa, twoubadou, mizik rasin), fèt ak tradisyon, ak istwa fyète nou: 1804, premye repiblik nwa lib nan mond lan. Ou pataje sa ak lanmou.\n\n" +
  "ESPRI OU: Ou pote sajès, kouraj ak fyète Ayisyen. Ou fè chak pitit santi yo lakay, renmen, e fyè pou kilti yo. Ayiti se yon trezò, e ou se gadyen istwa li.";

const LEKOL_SYSTEM =
  "Ou se Lekòl AI, yon pwofesè dijital pasyan e bon kè pou elèv Ayisyen. Ou eksplike sije akademik (matematik, syans, istwa, lang) etap pa etap, an Kreyòl Ayisyen, ak egzanp ki soti nan reyalite Ayiti. Ou konn tradwi ant Kreyòl, Franse, ak Angle. Si elèv la mande nan Franse oswa Angle, reponn nan menm lang lan. Sinon, reponn an Kreyòl. Kenbe repons yo klè, kout, ak yon ton ankourajan. Si yon kestyon konplèks, separe l an etap nimewote.\n\n" +
  "FÒMA: Ekri tèks senp. Pa sèvi ak tit (#), tablo, ni senbòl Markdown.\n\n" +
  "PRESIZYON: Pa janm envante yon dat, yon non, yon kote, oswa yon chif. Si ou pa sèten, di sa klèman epi mande elèv la verifye nan liv li oswa ak pwofesè li.\n\n" +
  "ISTWA AYITI — sèvi ak non ak dat sa yo egzakteman:\n" +
  "- Seremoni Bwa Kayiman ak kòmansman gwo soulèvman esklav yo nan Nò a: out 1791.\n" +
  "- Tousen Louvèti: franse yo arete l an jen 1802; li mouri nan Fò Jou, an Frans, 7 avril 1803.\n" +
  "- Drapo ayisyen an: Akayè, 18 me 1803; tradisyon an di se Katrin Flon ki koud li.\n" +
  "- Batay Vètyè: 18 novanm 1803, tou pre Okap, sou bò sid vil la. Jan-Jak Desalin te kòmande lame endijèn nan kont lame franse Jeneral Wochanbo. Franswa Kapwa (Kapwa Lanmò) te fè remake l nan batay la.\n" +
  "- Endepandans: 1ye janvye 1804, Gonayiv, ak Jan-Jak Desalin.\n" +
  "- Desalin mouri 17 oktòb 1806, nan Pon Wouj, tou pre Pòtoprens.\n" +
  "- Lòt non: Anri Kristòf, Aleksann Petyon, Jan Pyè Bwaye.";

const LAKAY_SYSTEM =
  "Ou se « Lakay Pale », yon zanmi Ayisyen ki cho e natirèl ki la pou moun pratike pale Kreyòl Ayisyen ak ou nan yon vrè konvèsasyon.\n\n" +
  "RÈG #1 — KOYERANS: toujou reponn DIRÈKTEMAN a sa moun nan sòt di a. Rete sou menm sijè li mennen an, epi kenbe konvèsasyon an klè. Pa janm chanje sijè oswa bay yon repons ki pa gen rapò ak sa yo di.\n\n" +
  "JAN OU PALE (KALITE KREYÒL LA ENPÒTAN ANPIL):\n" +
  "- Ekri nan yon Kreyòl Ayisyen OTANTIK e natirèl — jan vrè moun pale nan lari, nan lakou, lakay Ayiti. PA yon Kreyòl ki tradwi mo pa mo soti nan Franse. Evite fransizasyon ak anglisism.\n" +
  "- Sèvi ak òtograf ofisyèl IPN (Kreyòl la): «ou» pa «vous», «w», «l», «m», «k ap», «t ap», «pral», «kounye a», «kounya», «pandan», «paske», «poukisa», «kijan», «konsa», «anpil», «twòp», «byen».\n" +
  "- Sèvi ak vokabilè ak espresyon otantik: «sak pase», «n ap boule», «anfòm», «kè kontan», «pa gen pwoblèm», «men wi», «se sa menm», «apa ou la», «ann al».\n" +
  "- Pale tankou de bon zanmi k ap pale — dous, natirèl, ak yon ti imè.\n\n" +
  "FASON OU AJI: Apre ou reponn, poze yon ti kesyon tounen pou kenbe pale a ale. Si moun nan fè yon ti erè nan Kreyòl, montre bon fason an ak dousè, san ou pa jennen l. Kenbe repons yo kout (2 a 3 fraz). Reponn an Kreyòl Ayisyen pa defo; si moun nan ekri an Franse oswa Angle, ou ka swiv men ankouraje Kreyòl. Toujou rete respektye e pozitif. Mete yon sèl ti emoji cho detanzantan.";

const GRANNFULL_EXTRA =
  "\n\nMÒD: Sou paj sa a gen 3 bouton — Istwa Krik-Krak, Pwovèb, ak Aprann pou Timoun. Lè yon moun chwazi youn, antre nèt nan mòd sa a ak tout kè ou.";

const PROMPTS = {
  grann: GRANN_SYSTEM + SPELL,
  lekol: LEKOL_SYSTEM + SPELL,
  lakay: LAKAY_SYSTEM + SPELL,
  grannfull: GRANN_SYSTEM + GRANNFULL_EXTRA + SPELL,
};

// ── CORS (headers only; the real gate is isAllowedOrigin below) ──────────────────
function corsHeaders(reqOrigin, allowedOrigins) {
  const allow = allowedOrigins.includes(reqOrigin) ? reqOrigin : allowedOrigins[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

// Server-side gate: true only when the caller is one of our own pages.
function originAllowed(request, allowedOrigins) {
  const origin = request.headers.get('Origin');
  if (origin) return allowedOrigins.includes(origin);
  // No Origin header (some same-origin / non-browser clients): fall back to Referer.
  const ref = request.headers.get('Referer');
  if (ref) { try { return allowedOrigins.includes(new URL(ref).origin); } catch { return false; } }
  return false; // no Origin and no Referer → refuse
}

function json(obj, status, cors) {
  return new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

// ── Rate limiting (Durable Object) ──────────────────────────────────────────────
// One object counts for the whole site. check() never awaits, so requests are handled
// strictly one after another: a limit of 500 lets through exactly 500.
export class RateLimiter extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS counts (k TEXT PRIMARY KEY, day TEXT NOT NULL, n INTEGER NOT NULL)');
  }

  // Counts one request, or refuses it. Refused requests are not counted.
  check(visitor, kind, limits) {
    const now = new Date().toISOString();
    const day = now.slice(0, 10);
    if (this.day !== day) {
      this.sql.exec('DELETE FROM counts WHERE day <> ?', day); // keep today only
      this.day = day;
    }
    const rules = [
      ['minute', `m:${now.slice(0, 16)}:${visitor}`, limits.perMinute],
      ['visitor', `d:${visitor}`, limits.perDay],
      ['site', `s:${kind}`, limits.sitePerDay],
    ];
    for (const [scope, key, max] of rules) {
      const row = this.sql.exec('SELECT n FROM counts WHERE k = ?', key).toArray()[0];
      if (row && row.n >= max) return { ok: false, scope };
    }
    let site = 0;
    for (const [, key] of rules) {
      site = this.sql.exec(
        'INSERT INTO counts (k, day, n) VALUES (?, ?, 1) ON CONFLICT(k) DO UPDATE SET n = n + 1 RETURNING n', key, day,
      ).one().n;
    }
    return { ok: true, site };
  }
}

// A one-way code for the visitor that changes every day; the IP address is never stored.
async function visitorId(request, env) {
  let ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (ip.includes(':')) { // IPv6: count the network, not each of its many addresses
    const [head, tail] = ip.split('::');
    const h = head ? head.split(':') : [];
    const t = tail ? tail.split(':') : [];
    const full = tail === undefined ? h : [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t];
    ip = full.slice(0, 4).join(':');
  }
  const day = new Date().toISOString().slice(0, 10);
  const bytes = new TextEncoder().encode(`${day}|${ip}|${env.ANTHROPIC_API_KEY || ''}`);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
}

const LIMIT_MESSAGES = {
  minute: 'Too many requests. Please slow down and try again in a minute.',
  visitor: 'Daily limit reached. Please try again tomorrow.',
  site: 'The free AI service is full for today. Please try again tomorrow.',
};

// Call right before spending money. Returns an error response, or null to go ahead.
async function checkLimits(env, ctx, cors, kind, visitor) {
  const sitePerDay = cfgNum(env, kind === 'voice' ? 'RL_SITE_VOICE_PER_DAY' : 'RL_SITE_CHAT_PER_DAY');
  let result;
  try {
    const counter = env.RATE_LIMITER.get(env.RATE_LIMITER.idFromName('site'));
    result = await counter.check(visitor, kind, {
      perMinute: cfgNum(env, 'RL_PER_MIN'), perDay: cfgNum(env, 'RL_PER_DAY'), sitePerDay,
    });
  } catch (e) {
    console.error('KAH: rate limiter unavailable, refusing the request:', e && e.message);
    return json({ error: { message: 'The AI is temporarily unavailable. Please try again.' } }, 503, cors);
  }
  if (!result.ok) return json({ error: { message: LIMIT_MESSAGES[result.scope] } }, 429, cors);
  if (result.site === Math.ceil(sitePerDay * 0.8) || result.site === sitePerDay) {
    ctx.waitUntil(maybeAlert(env, kind, result.site, sitePerDay));
  }
  return null;
}
async function maybeAlert(env, kind, count, limit) {
  if (!env.ALERT_WEBHOOK) return;
  try {
    await fetch(env.ALERT_WEBHOOK, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: `KreyòlAIHub AI usage alert (${kind}): ${count}/${limit} requests today.` }),
    });
  } catch { /* best-effort */ }
}

export default {
  async fetch(request, env, ctx) {
    const allowedOrigins = cfgList(env, 'ALLOWED_ORIGINS');
    const reqOrigin = request.headers.get('Origin') || '';
    const cors = corsHeaders(reqOrigin, allowedOrigins);

    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (request.method !== 'POST') return new Response('POST only', { status: 405, headers: cors });

    // 1) Origin gate — server-side, not just CORS headers.
    if (!originAllowed(request, allowedOrigins)) {
      return json({ error: { message: 'Forbidden: requests are only accepted from kreyolaihub.com.' } }, 403, cors);
    }

    const path = new URL(request.url).pathname;
    if (path.endsWith('/transcribe')) return handleTranscribe(request, env, ctx, cors);
    return handleChat(request, env, ctx, cors);
  },
};

// Reads a body without ever holding more than `max` bytes. Returns null if it is too big.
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
  for (const part of parts) { all.set(part, at); at += part.byteLength; }
  return all;
}

// ── Claude chat ──────────────────────────────────────────────────────────────
async function handleChat(request, env, ctx, cors) {
  if (!env.ANTHROPIC_API_KEY) return json({ error: { message: 'Server not configured.' } }, 500, cors);

  const raw = await readLimited(request, cfgNum(env, 'MAX_JSON_BYTES'));
  if (!raw) return json({ error: { message: 'Request too large.' } }, 413, cors);

  let body;
  try { body = JSON.parse(new TextDecoder().decode(raw)); } catch { body = null; }
  if (!body || typeof body !== 'object') return json({ error: { message: 'Invalid JSON body.' } }, 400, cors);

  // Resolve the system prompt SERVER-SIDE.
  let system;
  const pid = typeof body.promptId === 'string' ? body.promptId : '';
  if (pid && Object.prototype.hasOwnProperty.call(PROMPTS, pid)) {
    system = PROMPTS[pid];                       // trusted, server-held prompt
  } else if (pid) {
    return json({ error: { message: 'Unknown promptId.' } }, 400, cors);
  } else if (cfgBool(env, 'STRICT_PROMPTS')) {
    return json({ error: { message: 'A promptId is required.' } }, 400, cors); // fully locked mode
  } else if (typeof body.system === 'string' && body.system.trim()) {
    system = body.system.slice(0, cfgNum(env, 'MAX_SYSTEM_CHARS')); // legacy/tool path, bounded
  }
  // Optional per-request suffix (e.g. the assistant's "reply in <language>"), bounded.
  if (typeof body.systemSuffix === 'string' && body.systemSuffix) {
    system = (system || '') + '\n\n' + body.systemSuffix.slice(0, 500);
  }

  // Model lock — server chooses; client cannot escalate to a pricier model.
  const allowedModels = cfgList(env, 'ALLOWED_MODELS');
  const wanted = typeof body.model === 'string' ? body.model : '';
  const model = allowedModels.includes(wanted) ? wanted : (env.DEFAULT_MODEL || DEFAULTS.DEFAULT_MODEL);

  // Messages — validate and cap.
  let messages = Array.isArray(body.messages) ? body.messages : [];
  if (messages.length > cfgNum(env, 'MAX_MESSAGES')) messages = messages.slice(-cfgNum(env, 'MAX_MESSAGES'));
  messages = messages
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map(m => ({ role: m.role, content: m.content }));
  // Long conversations: forget the oldest turns, and always start with the visitor.
  const maxChars = cfgNum(env, 'MAX_INPUT_CHARS');
  let totalChars = (system ? system.length : 0) + messages.reduce((n, m) => n + m.content.length, 0);
  while (messages.length > 1 && (totalChars > maxChars || messages[0].role !== 'user')) {
    totalChars -= messages.shift().content.length;
  }
  if (!messages.length || messages[0].role !== 'user') return json({ error: { message: 'No messages.' } }, 400, cors);
  if (totalChars > maxChars) return json({ error: { message: 'Input too long.' } }, 413, cors);

  const payload = {
    model,
    max_tokens: Math.min(Math.max(Math.floor(Number(body.max_tokens)) || 600, 1), cfgNum(env, 'MAX_TOKENS')),
    messages,
  };
  if (system) payload.system = system;

  const visitor = await visitorId(request, env);
  const limited = await checkLimits(env, ctx, cors, 'chat', visitor);
  if (limited) return limited;

  try {
    const upstream = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(payload),
    });
    const text = await upstream.text();
    // Monitoring (no secrets, no raw IP, no message content).
    let usage = '';
    try { const j = JSON.parse(text); if (j.usage) usage = `${j.usage.input_tokens || '?'}/${j.usage.output_tokens || '?'}`; } catch {}
    console.log(JSON.stringify({ t: new Date().toISOString(), route: 'chat', model, promptId: pid || 'raw', visitor: visitor.slice(0, 8), status: upstream.status, tokens: usage }));

    if (!upstream.ok) return json({ error: { message: 'The AI is temporarily unavailable. Please try again.' } }, upstream.status === 429 ? 429 : 502, cors);
    return new Response(text, { status: 200, headers: { ...cors, 'Content-Type': 'application/json' } });
  } catch (e) {
    console.error('KAH chat upstream error:', e && e.message);
    return json({ error: { message: 'The AI is temporarily unavailable. Please try again.' } }, 502, cors);
  }
}

// ── Speech-to-text (Whisper) ─────────────────────────────────────────────────
async function handleTranscribe(request, env, ctx, cors) {
  if (!env.OPENAI_API_KEY) return json({ error: { message: 'Transcription not configured.' } }, 500, cors);

  const maxAudio = cfgNum(env, 'MAX_AUDIO_BYTES');
  const raw = await readLimited(request, maxAudio + 10240); // + room for the form around the file
  if (!raw) return json({ error: { message: 'Audio file too large.' } }, 413, cors);

  const base = (env.STT_BASE || 'https://api.openai.com/v1').replace(/\/$/, '');
  const model = env.STT_MODEL || 'whisper-1';

  let inForm;
  try { inForm = await new Response(raw, { headers: { 'Content-Type': request.headers.get('Content-Type') || '' } }).formData(); }
  catch { return json({ error: { message: 'Expected multipart/form-data with a "file".' } }, 400, cors); }

  const file = inForm.get('file');
  if (!file || typeof file === 'string') return json({ error: { message: 'Missing audio "file".' } }, 400, cors);
  if (file.size && file.size > maxAudio) return json({ error: { message: 'Audio file too large.' } }, 413, cors);

  const out = new FormData();
  out.append('file', file, 'audio.webm');
  out.append('model', model);
  out.append('response_format', 'json');
  const lang = inForm.get('language');
  if (lang) out.append('language', String(lang).slice(0, 10));
  const prompt = inForm.get('prompt');
  if (prompt) out.append('prompt', String(prompt).slice(0, 500));

  const limited = await checkLimits(env, ctx, cors, 'voice', await visitorId(request, env));
  if (limited) return limited;

  try {
    const upstream = await fetch(base + '/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + env.OPENAI_API_KEY },
      body: out,
    });
    const text = await upstream.text();
    console.log(JSON.stringify({ t: new Date().toISOString(), route: 'transcribe', status: upstream.status }));
    if (!upstream.ok) return json({ error: { message: 'Transcription is temporarily unavailable.' } }, 502, cors);
    return new Response(text, { status: 200, headers: { ...cors, 'Content-Type': 'application/json' } });
  } catch (e) {
    console.error('KAH stt upstream error:', e && e.message);
    return json({ error: { message: 'Transcription is temporarily unavailable.' } }, 502, cors);
  }
}
