// KreyòlAIHub — live AI configuration (single source of truth).
//
// 1) Deploy the Cloudflare Worker in /worker (see DEPLOY.md), then
// 2) paste your Worker URL below. Until then, demos fall back to sample output.
//
// The Worker holds your ANTHROPIC_API_KEY server-side; the website never sees it.
window.KAH_CONFIG = {
  // Your deployed Cloudflare Worker (e.g. https://kreyolaihubproxy.YOURNAME.workers.dev)
  WORKER_URL: 'https://kreyolaihub2.kreyolaihub.workers.dev',
  // Newest Claude Sonnet (December 2026). Every AI tool on the site uses this one line.
  KREYOL_MODEL: 'claude-sonnet-5-6',
  // Formspree endpoint that collects academy signups (name + email) for your newsletter.
  // Create a free form at formspree.io, then paste its URL here (e.g. https://formspree.io/f/xxxxxx).
  FORMSPREE_URL: 'https://formspree.io/f/xojnlklz',
  // Google Analytics 4 Measurement ID (looks like G-XXXXXXXXXX). Leave empty to disable.
  // Get it at analytics.google.com → Admin → Data Streams → your web stream.
  GA_ID: 'G-T9S2DKKHHR',
  // Social links shown in the footer. Leave empty to hide the icon.
  INSTAGRAM_URL: 'https://www.instagram.com/kreyolaihub/',
  YOUTUBE_URL: 'https://www.youtube.com/@kreyolaihub',
  TIKTOK_URL: 'https://www.tiktok.com/@kreyolaihub'
};
