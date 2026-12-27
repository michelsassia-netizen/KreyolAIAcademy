# Rate limiting — status & how to confirm it's active

**Good news: the rate-limiting code is already deployed** in the live
Worker (`kreyolaihub2`). It enforces, per visitor IP:

- **15 requests per minute** → HTTP 429
- **10 requests per day** → HTTP 429
- **100 requests per day across all users** (a spend cap) → HTTP 503

The website already turns those 429/503 responses into a friendly
"wait a moment and try again" message in Kreyòl / Français / English.

## The one thing to confirm: the KV binding

The limits are counted in a KV namespace the Worker reads as `env.RL`.
**If that namespace isn't bound, the Worker silently falls back to weak
per-isolate counting** (it resets constantly, so it barely protects you).

A namespace titled **`RL`** already exists in your account
(id `448941c4acf94f2a8cf95bf170e49fcf`). You just need to make sure it's
bound to the Worker. Two ways:

### Option A — Dashboard (30 seconds, no redeploy)
1. Cloudflare dashboard → **Workers & Pages → kreyolaihub2 → Settings → Bindings**.
2. Look for a **KV namespace** binding with **Variable name `RL`**.
   - If it's there → ✅ you're fully protected, nothing to do.
   - If it's missing → **Add binding → KV namespace** → Variable name `RL`
     → choose namespace **RL** → **Save**.

### Option B — wrangler (uses the repo config, which now includes the binding)
```
cd worker
wrangler deploy
```
`wrangler.toml` now declares the `RL` binding, so a deploy wires it up.
(Your secrets `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` stay as they are —
deploying code doesn't touch them.)

## Tuning (optional)
Change the numbers without editing code by setting Worker **Variables**
(Settings → Variables), or uncomment the `[vars]` block in `wrangler.toml`:
`RL_PER_MIN`, `RL_PER_DAY`, `RL_GLOBAL_PER_DAY`. Set `STRICT_PROMPTS=true`
to require the server-side `promptId` and ignore any client system prompt.
