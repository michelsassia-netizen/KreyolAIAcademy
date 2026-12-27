# Enabling rate limiting on the KreyòlAIHub Worker

This protects your Anthropic bill from abuse by capping how many AI
requests a single visitor (IP) can make per minute. The site frontend
**already** handles the `429` response — it shows a friendly "wait a
moment and try again" message in Kreyòl / Français / English — so once you
turn this on, everything works end to end.

Nothing here changes your API keys.

## 1. Create a KV namespace
Cloudflare dashboard → **Workers & Pages → KV → Create namespace**
- Name: `kreyolaihub_ratelimit`
- Copy the **Namespace ID** it shows you.

## 2. Bind it to the Worker
Open your Worker (**kreyolaihub2**) → **Settings → Bindings → Add binding → KV namespace**
- Variable name: `RL`
- KV namespace: `kreyolaihub_ratelimit`
- Save.

(Or in `wrangler.toml`:)
```toml
[[kv_namespaces]]
binding = "RL"
id = "PASTE_NAMESPACE_ID_HERE"
```

## 3. Add the check to the Worker code
In `worker.js`, inside `handleChat(...)`, right after the
`if (!env.ANTHROPIC_API_KEY) ...` line, paste:

```js
  // --- Rate limit: max RL_MAX chat requests per IP per RL_WINDOW seconds ---
  const RL_MAX = 20;      // allowed requests per window (tune to taste)
  const RL_WINDOW = 60;   // window length in seconds (KV minimum is 60)
  if (env.RL) {           // only active once the KV binding "RL" exists
    const ip = request.headers.get('CF-Connecting-IP') || 'anon';
    const key = 'rl:' + ip;
    const count = parseInt((await env.RL.get(key)) || '0', 10);
    if (count >= RL_MAX) {
      return json({ error: { message: 'Rate limit exceeded. Please slow down.' } }, 429, cors);
    }
    await env.RL.put(key, String(count + 1), { expirationTtl: RL_WINDOW });
  }
```

## 4. Deploy
```
wrangler deploy worker/worker.js --name kreyolaihub2
```
(or click **Save and Deploy** in the dashboard editor.)

## Notes
- The limit is **per IP, per minute**. 20/min is generous for a real
  learner but stops a script hammering the endpoint. Lower `RL_MAX` if you
  see abuse; raise it if real users hit it.
- KV is eventually consistent, so the count is approximate — perfect for
  abuse mitigation, not for exact billing.
- The code is written so that **if the `RL` binding is missing, nothing
  happens** — the Worker behaves exactly as it does today. So it's safe to
  paste the code first and add the binding later.
