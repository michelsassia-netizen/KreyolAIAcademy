// Generates /fr/ and /en/ copies of every trilingual page, pre-rendered in that
// language, with canonical + hreflang tags. Also injects hreflang into the root
// (Kreyòl) pages and regenerates sitemap.xml.
//
// Run:  node generate-i18n.js /home/claude/site
const fs = require('fs');
const path = require('path');
const { parse } = require('node-html-parser');

const SITE = process.argv[2] || __dirname;
const BASE = 'https://kreyolaihub.com/';
const LANGS = ['fr', 'en'];
const LOCALE = { kw: 'ht_HT', fr: 'fr_FR', en: 'en_US' };

// Per-page, per-language <title> + meta description (the text Google shows in
// search results). Kreyòl keeps whatever the source page already has.
const META = {
  "index.html": {
    fr: { t: "KreyòlAIHub — L'IA en créole haïtien. Des possibilités sans limite.", d: "Une plateforme d'intelligence artificielle en créole haïtien. Apprenez, créez, travaillez et développez vos idées avec une IA qui parle votre langue — gratuit, en créole, français et anglais." },
    en: { t: "KreyòlAIHub — AI in Haitian Creole. Limitless possibilities.", d: "An artificial intelligence platform in Haitian Creole. Learn, create, work and build ideas with AI that speaks your language — free, in Kreyòl, French and English." } },
  "about.html": {
    fr: { t: "À propos de KreyòlAIHub — Fondatrice & mission", d: "À propos de KreyòlAIHub, où les Haïtiens apprennent et utilisent l'IA en créole : notre mission, notre fondatrice, notre façon de travailler et notre engagement pour une IA responsable et vérifiée par des humains." },
    en: { t: "About KreyòlAIHub — Founder & Mission", d: "About KreyòlAIHub, where Haitians learn and use AI in Kreyòl: our mission, our founder, how we work, and our commitment to responsible, human-reviewed AI." } },
  "academy.html": {
    fr: { t: "Académie d'IA en créole haïtien — Apprendre l'IA gratuitement | KreyòlAIHub", d: "Apprenez l'IA en créole haïtien à partir de zéro. Une académie d'IA gratuite et structurée : 30 leçons sur les fondamentaux, ChatGPT, Claude et l'écriture de prompts — avec certificat." },
    en: { t: "AI Academy in Haitian Creole — Learn AI Free | KreyòlAIHub", d: "Learn AI in Haitian Creole from zero. A free, structured AI academy: 30 lessons covering AI fundamentals, ChatGPT, Claude and prompt writing — with a certificate." } },
  "accessibility.html": {
    fr: { t: "Accessibilité | KreyòlAIHub", d: "L'engagement de KreyòlAIHub pour un site web accessible à tous." },
    en: { t: "Accessibility | KreyòlAIHub", d: "KreyòlAIHub's commitment to an accessible website for everyone." } },
  "ai-in-haiti.html": {
    fr: { t: "L'IA en Haïti — Le guide complet de l'intelligence artificielle en créole | KreyòlAIHub", d: "Le guide complet de l'IA en Haïti : ce qu'est l'intelligence artificielle, comment les Haïtiens peuvent l'utiliser, et comment apprendre l'IA en créole haïtien." },
    en: { t: "AI in Haiti — The Complete Guide to Artificial Intelligence in Kreyòl | KreyòlAIHub", d: "The complete guide to AI in Haiti: what artificial intelligence is, how Haitians can use it, and how to learn AI in Haitian Creole." } },
  "ai-pou-biznis-ayiti.html": {
    fr: { t: "5 façons dont l'IA peut aider votre entreprise en Haïti | KreyòlAIHub", d: "5 façons concrètes dont l'IA peut aider votre entreprise haïtienne : chatbots WhatsApp en créole, contenu marketing, automatisation, traduction et service client." },
    en: { t: "5 Ways AI Can Help Your Business in Haiti | KreyòlAIHub", d: "5 practical ways AI can help your Haitian business: WhatsApp chatbots in Kreyòl, marketing content, automation, translation and customer service." } },
  "aprann-ai-an-kreyol.html": {
    fr: { t: "Apprendre l'IA en créole haïtien — Cours d'IA gratuit pour les Haïtiens | KreyòlAIHub", d: "Apprenez l'IA en créole haïtien à partir de zéro, gratuitement. Un cours d'IA en créole pour débutants : 30 leçons, ChatGPT, Claude et un certificat." },
    en: { t: "Learn AI in Haitian Creole — Free AI Course for Haitians | KreyòlAIHub", d: "Learn AI in Haitian Creole from zero, free. An AI course in Kreyòl for beginners: 30 lessons, ChatGPT, Claude and a certificate." } },
  "best-ai-for-haitians.html": {
    fr: { t: "Quelle est la meilleure IA pour les Haïtiens ? ChatGPT, Claude et Gemini | KreyòlAIHub", d: "Quelle IA est la meilleure pour les Haïtiens ? Une comparaison simple de ChatGPT, Claude et Gemini — laquelle comprend le créole, laquelle est gratuite, et par laquelle commencer." },
    en: { t: "What's the Best AI for Haitians? ChatGPT, Claude and Gemini | KreyòlAIHub", d: "Which AI is best for Haitians? A plain-language comparison of ChatGPT, Claude and Gemini — which understands Haitian Creole, which is free, and which to start with." } },
  "blog.html": {
    fr: { t: "Blog — Articles sur l'IA en créole haïtien | KreyòlAIHub", d: "Articles et guides sur l'intelligence artificielle en créole haïtien : ChatGPT, outils d'IA, business et plus encore." },
    en: { t: "Blog — Articles about AI in Haitian Creole | KreyòlAIHub", d: "Articles and guides about AI in Haitian Creole: ChatGPT, AI tools, business and more." } },
  "chatbot-ayiti.html": {
    fr: { t: "Chatbot pour entreprise en Haïti — Chatbot IA WhatsApp (créole) | KreyòlAIHub", d: "Obtenez un chatbot WhatsApp pour votre entreprise haïtienne qui répond aux clients 24/7 en créole — WhatsApp, Messenger et web." },
    en: { t: "Chatbot for Business in Haiti — WhatsApp AI Chatbot (Kreyòl) | KreyòlAIHub", d: "Get a WhatsApp chatbot for your Haitian business that answers customers 24/7 in Kreyòl — WhatsApp, Messenger and web." } },
  "chatgpt-an-kreyol.html": {
    fr: { t: "Comment utiliser ChatGPT en créole haïtien — Guide pour débuter | KreyòlAIHub", d: "Un guide pour débutants sur l'utilisation de ChatGPT en créole haïtien : créer un compte, écrire en créole, exemples de prompts, astuces et limites." },
    en: { t: "How to Use ChatGPT in Haitian Creole — A Beginner's Guide | KreyòlAIHub", d: "A beginner's guide to using ChatGPT in Haitian Creole: how to create an account, type in Kreyòl, example prompts, tips and limits." } },
  "community.html": {
    fr: { t: "Communauté haïtienne d'IA — Apprendre et bâtir ensemble | KreyòlAIHub", d: "Rejoignez une communauté haïtienne qui apprend et bâtit l'avenir avec l'IA — groupe WhatsApp, ateliers et projets, en créole." },
    en: { t: "Haitian AI Community — Learn & Build Together | KreyòlAIHub", d: "Join a Haitian community learning and building the future with AI — WhatsApp group, workshops and projects, in Kreyòl." } },
  "consulting.html": {
    fr: { t: "Conseil en IA pour les entreprises haïtiennes | KreyòlAIHub", d: "Conseil en IA et solutions d'IA sur mesure pour les entreprises et organisations haïtiennes — en créole, français et anglais." },
    en: { t: "AI Consulting for Haitian Businesses | KreyòlAIHub", d: "AI consulting and custom AI solutions for Haitian businesses and organizations — in Kreyòl, French and English." } },
  "grann.html": {
    fr: { t: "Grann AI — L'IA grand-mère haïtienne en créole | KreyòlAIHub", d: "Parlez avec Grann AI, une tendre grand-mère haïtienne qui offre proverbes, contes Krik-Krak et sagesse en créole, français et anglais." },
    en: { t: "Grann AI — Haitian Grandmother AI in Kreyòl | KreyòlAIHub", d: "Talk to Grann AI, a warm Haitian grandmother offering proverbs, Krik-Krak stories and wisdom in Kreyòl, French and English." } },
  "lakay.html": {
    fr: { t: "Lakay Pale — Pratiquez le créole haïtien avec l'IA | KreyòlAIHub", d: "Lakay Pale est un ami IA qui parle un créole haïtien naturel. Pratiquez la conversation, apprenez des expressions et parlez chaque jour — gratuit." },
    en: { t: "Lakay Pale — Practice Haitian Creole with AI | KreyòlAIHub", d: "Lakay Pale is an AI friend who speaks natural Haitian Creole. Practice conversation, learn expressions and chat every day — free." } },
  "lekol.html": {
    fr: { t: "Lekòl AI — Un professeur numérique en créole haïtien | KreyòlAIHub", d: "Lekòl AI est un professeur numérique patient qui explique les devoirs étape par étape en créole haïtien : maths, sciences, histoire, langues — gratuit." },
    en: { t: "Lekòl AI — A Digital Tutor in Haitian Creole | KreyòlAIHub", d: "Lekòl AI is a patient digital tutor that explains homework step by step in Haitian Creole: math, science, history, languages — free." } },
  "pake-prompt.html": {
    fr: { t: "Pack de prompts gratuit | KreyòlAIHub", d: "15 prompts d'IA prêts à copier, en créole haïtien." },
    en: { t: "Free Prompt Pack | KreyòlAIHub", d: "15 ready-to-copy AI prompts, in Haitian Creole." } },
  "privacy.html": {
    fr: { t: "Politique de confidentialité | KreyòlAIHub", d: "Comment KreyòlAIHub collecte, utilise et protège vos informations." },
    en: { t: "Privacy Policy | KreyòlAIHub", d: "How KreyòlAIHub collects, uses and protects your information." } },
  "terms.html": {
    fr: { t: "Conditions d'utilisation | KreyòlAIHub", d: "Les conditions d'utilisation du site, des cours et des outils d'IA de KreyòlAIHub." },
    en: { t: "Terms of Use | KreyòlAIHub", d: "The terms for using KreyòlAIHub's website, courses and AI tools." } },
  "tools.html": {
    fr: { t: "Outils d'IA en créole haïtien — Grann AI, Lekòl, Lakay Pale | KreyòlAIHub", d: "Essayez des assistants IA en direct en créole haïtien : Grann AI (sagesse et proverbes haïtiens), Lekòl AI (aide aux devoirs) et Lakay Pale (pratique du créole)." },
    en: { t: "AI Tools in Haitian Creole — Grann AI, Lekòl, Lakay Pale | KreyòlAIHub", d: "Try live AI assistants in Haitian Creole: Grann AI (Haitian wisdom & proverbs), Lekòl AI (homework tutor) and Lakay Pale (Creole practice)." } },
};

// Every public HTML page (all are trilingual). Legal/landing pages included.
const PAGES = fs.readdirSync(SITE)
  .filter(f => f.endsWith('.html'))
  .filter(f => !f.startsWith('_'))
  .filter(f => !/^google[0-9a-f]+\.html$/i.test(f)) // Search Console verification file — leave verbatim
  .filter(f => !/^akademi-(leson-\d+|30-jou)\.html$/.test(f)); // generated crawlable lesson pages (built separately below)

// --- helpers -------------------------------------------------------------
function selfUrl(lang, file) {
  const rootPath = (file === 'index.html') ? '' : file;
  const prefix = (lang === 'kw') ? '' : (lang + '/');
  return BASE + prefix + rootPath;
}
function altLinks(file) {
  return [
    `<link rel="alternate" hreflang="ht" href="${selfUrl('kw', file)}">`,
    `<link rel="alternate" hreflang="fr" href="${selfUrl('fr', file)}">`,
    `<link rel="alternate" hreflang="en" href="${selfUrl('en', file)}">`,
    `<link rel="alternate" hreflang="x-default" href="${selfUrl('kw', file)}">`,
  ].join('\n');
}

const RESOURCE_SKIP = /^(https?:)?\/\/|^#|^mailto:|^tel:|^data:|^javascript:|^\//i;
const ASSETS_RE = /(?<![\/\w.])assets\//g;

// Rewrite one href/src value for a subdirectory page.
function rewriteRef(v, lang) {
  if (!v || RESOURCE_SKIP.test(v)) return v;
  // A link to another page (.html) → keep it in this language's folder.
  if (/\.html(\b|$|[#?])/.test(v)) return '/' + lang + '/' + v;
  // Any other relative resource (css/js/img/font, incl. assets/…) → absolute root.
  return '/' + v;
}

function translateAndRewrite(root, lang) {
  // 1) translate every tagged element to this language (keep the data-* attrs).
  root.querySelectorAll('[data-' + lang + ']').forEach(el => {
    const tr = el.getAttribute('data-' + lang);
    if (tr != null) el.set_content(tr);
  });
  // placeholders
  root.querySelectorAll('[data-' + lang + '-placeholder]').forEach(el => {
    const ph = el.getAttribute('data-' + lang + '-placeholder');
    if (ph != null) el.setAttribute('placeholder', ph);
  });
  // 2) rewrite href/src + inline style + data-* asset refs on every element.
  root.querySelectorAll('*').forEach(el => {
    ['href', 'src'].forEach(a => {
      if (el.hasAttribute(a)) el.setAttribute(a, rewriteRef(el.getAttribute(a), lang));
    });
    const attrs = el.attributes;
    for (const k in attrs) {
      if (k === 'style' || k.startsWith('data-')) {
        const val = attrs[k];
        if (val && ASSETS_RE.test(val)) el.setAttribute(k, val.replace(ASSETS_RE, '/assets/'));
      }
    }
  });
  // 3) rewrite asset refs inside <style> and <script> text.
  root.querySelectorAll('style, script').forEach(el => {
    if (el.textContent && ASSETS_RE.test(el.textContent)) {
      el.set_content(el.textContent.replace(ASSETS_RE, '/assets/'));
    }
  });
}

function injectHead(root, lang, file) {
  const head = root.querySelector('head');
  if (!head) return;
  head.querySelectorAll('link[rel="canonical"]').forEach(e => e.remove());
  head.querySelectorAll('link[rel="alternate"]').forEach(e => { if (e.getAttribute('hreflang')) e.remove(); });
  const self = selfUrl(lang, file);
  const block =
    `\n<link rel="canonical" href="${self}">\n` + altLinks(file) + '\n';
  head.insertAdjacentHTML('beforeend', block);
  const og = head.querySelector('meta[property="og:url"]');
  if (og) og.setAttribute('content', self);
  const ogl = head.querySelector('meta[property="og:locale"]');
  if (ogl) ogl.setAttribute('content', LOCALE[lang]);
}

// Translate <title> + description/og/twitter meta for a language page.
function applyMeta(root, lang, file) {
  const m = META[file] && META[file][lang];
  if (!m) return;
  const head = root.querySelector('head');
  if (!head) return;
  const titleEl = head.querySelector('title');
  if (titleEl) titleEl.set_content(m.t);
  const set = (sel, val) => { const el = head.querySelector(sel); if (el) el.setAttribute('content', val); };
  set('meta[name="description"]', m.d);
  set('meta[property="og:title"]', m.t);
  set('meta[property="og:description"]', m.d);
  set('meta[name="twitter:title"]', m.t);
  set('meta[name="twitter:description"]', m.d);
}

// ===== Crawlable Academy lesson pages (static, SEO-friendly, alongside the app) =====
const COURSE_NAME = { kw: '30 Jou pou Aprann AI', fr: "30 Jours pour Apprendre l'AI", en: '30 Days to Learn AI' };
const SECMAP = {
  'Fondasyon AI': { fr: 'Fondations IA', en: 'AI Foundations' },
  'Zouti & Premye Lajan': { fr: 'Outils & Premiers revenus', en: 'Tools & First Income' },
  'Lajan ak AI': { fr: "Gagner avec l'IA", en: 'Money with AI' },
  'Zouti Konkrè': { fr: 'Outils concrets', en: 'Concrete Tools' },
  'Dominasyon Mache': { fr: 'Domination du marché', en: 'Market Domination' },
};
const LL = {
  lesson:  { kw: 'Leson', fr: 'Leçon', en: 'Lesson' },
  analogy: { kw: 'Analoji', fr: 'Analogie', en: 'Analogy' },
  example: { kw: 'Egzanp reyèl', fr: 'Exemple réel', en: 'Real example' },
  money:   { kw: 'Fason pou fè lajan', fr: 'Comment gagner', en: 'Ways to earn' },
  academy: { kw: 'Akademi', fr: 'Académie', en: 'Academy' },
  all:     { kw: 'Tout leson yo', fr: 'Toutes les leçons', en: 'All lessons' },
  prev:    { kw: '← Leson anvan', fr: '← Leçon précédente', en: '← Previous lesson' },
  next:    { kw: 'Pwochen leson →', fr: 'Leçon suivante →', en: 'Next lesson →' },
  cta:     { kw: 'Kòmanse kou entèaktif la — gratis', fr: 'Commencer le cours interactif — gratuit', en: 'Start the interactive course — free' },
  ctaNote: { kw: 'Fè quiz yo, swiv pwogrè ou, epi jwenn yon sètifika.', fr: 'Faites les quiz, suivez votre progression et obtenez un certificat.', en: 'Take the quizzes, track your progress, and earn a certificate.' },
  intro:   { kw: '30 leson gratis an Kreyòl pou aprann entèlijans atifisyèl (AI) depi zewo — ak egzanp reyèl ak fason konkrè pou fè lajan.', fr: "30 leçons gratuites en créole pour apprendre l'intelligence artificielle (IA) à partir de zéro — avec des exemples réels et des moyens concrets de gagner de l'argent.", en: '30 free lessons in Haitian Creole to learn artificial intelligence (AI) from zero — with real examples and concrete ways to earn.' },
  libTitle:{ kw: 'Tout leson yo', fr: 'Toutes les leçons', en: 'All the lessons' },
};
function secLabel(sec, l) { if (l === 'kw') return sec; const m = SECMAP[sec]; return (m && m[l]) || sec; }
function escT(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function escA(s) { return escT(s).replace(/"/g, '&quot;'); }
function lessonWritePath(lang, file) { return lang === 'kw' ? path.join(SITE, file) : path.join(SITE, lang, file); }

function lessonHead(lang, file, title, desc, extraJsonLd) {
  const self = selfUrl(lang, file);
  return `<!DOCTYPE html>
<html lang="${lang === 'kw' ? 'ht' : lang}"><head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escT(title)}</title>
<meta name="description" content="${escA(desc)}">
<link rel="canonical" href="${self}">
${altLinks(file)}
<meta name="robots" content="index, follow, max-image-preview:large">
<meta name="author" content="KreyòlAIHub">
<meta property="og:type" content="article">
<meta property="og:site_name" content="KreyòlAIHub">
<meta property="og:title" content="${escA(title)}">
<meta property="og:description" content="${escA(desc)}">
<meta property="og:url" content="${self}">
<meta property="og:locale" content="${LOCALE[lang]}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Archivo:wght@600;700;800;900&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/styles.css">
<style>
  .lsn{max-width:820px;margin:0 auto;padding:40px 20px 72px}
  .lsn .crumb{font:700 12px/1.4 Archivo,system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--green,#2E7D54);margin-bottom:12px}
  .lsn .crumb a{color:inherit;text-decoration:none}
  .lsn h1{font-family:Archivo,system-ui,sans-serif;font-weight:900;font-size:clamp(28px,5vw,40px);line-height:1.1;margin:0 0 8px;color:var(--ink,#15120D)}
  .lsn .meta{color:var(--muted,#6b6456);font-size:14px;margin-bottom:28px}
  .lsn section{margin:0 0 18px;padding:22px 24px;border:1px solid var(--line,#e7e2d6);border-radius:16px;background:var(--surface,#fffdf8)}
  .lsn section h2{font-family:Archivo,system-ui,sans-serif;font-weight:800;font-size:16px;margin:0 0 8px;color:var(--ink,#15120D)}
  .lsn section p{margin:0;font-size:17px;line-height:1.65;color:#2c2820}
  .lsn .money ul{margin:0;padding-left:20px}.lsn .money li{font-size:16px;line-height:1.75;color:#2c2820}
  .lsn .cta{display:block;text-align:center;margin:28px 0 8px;padding:16px 22px;border-radius:14px;background:var(--ink,#15120D);color:#fff;font-family:Archivo,system-ui,sans-serif;font-weight:800;font-size:16px;text-decoration:none}
  .lsn .cta small{display:block;font-weight:500;font-size:12.5px;opacity:.82;margin-top:4px}
  .lsn .nav-lsn{display:flex;justify-content:space-between;gap:12px;margin-top:24px;font-family:Archivo,system-ui,sans-serif;font-weight:700;font-size:14px}
  .lsn .nav-lsn a{color:var(--green,#2E7D54);text-decoration:none}
  .lsn .back{display:inline-block;margin-top:22px;font-size:13px;color:var(--muted,#6b6456)}
  .lsn-list{list-style:none;padding:0;margin:0 0 26px;display:grid;gap:8px}
  .lsn-list a{display:flex;align-items:center;gap:12px;padding:13px 16px;border:1px solid var(--line,#e7e2d6);border-radius:12px;background:var(--surface,#fffdf8);color:var(--ink,#15120D);text-decoration:none;font-size:16px}
  .lsn-list a:hover{border-color:var(--green,#2E7D54)}
  .lsn-list .n{display:inline-grid;place-items:center;width:28px;height:28px;flex:0 0 auto;border-radius:8px;background:var(--green,#2E7D54);color:#fff;font-family:Archivo,system-ui,sans-serif;font-weight:800;font-size:13px}
  .lsn h2.sec{font-family:Archivo,system-ui,sans-serif;font-weight:800;font-size:15px;letter-spacing:.04em;text-transform:uppercase;color:var(--green,#2E7D54);margin:26px 0 12px}
</style>
<script type="application/ld+json">
${JSON.stringify(extraJsonLd, null, 2)}
</script>
</head>
<body data-page="academy">
<div id="nav-mount"></div>`;
}
const LESSON_FOOT = `<div id="footer-mount"></div>
<script src="/config.js"></script>
<script src="/partials.js"></script>
</body></html>`;

function lessonPage(L, lang, total) {
  const file = `akademi-leson-${L.id}.html`;
  const lab = k => LL[k][lang] || LL[k].kw;
  const title = L.title[lang] || L.title.kw;
  const courseN = COURSE_NAME[lang] || COURSE_NAME.kw;
  const lessonTxt = L.lesson[lang] || L.lesson.kw;
  const analogy = L.analogy[lang] || L.analogy.kw;
  const example = L.example[lang] || L.example.kw;
  const money = L.money[lang] || L.money.kw || [];
  const secL = secLabel(L.sec, lang);
  const pageTitle = `${title} — ${lab('lesson')} ${L.id} · ${courseN} | KreyòlAIHub`;
  const desc = lessonTxt.slice(0, 155);
  const idx = 'akademi-30-jou.html';
  const jsonld = {
    '@context': 'https://schema.org', '@type': 'LearningResource',
    name: title, inLanguage: lang === 'kw' ? 'ht' : lang, url: selfUrl(lang, file),
    learningResourceType: 'lesson', educationalLevel: 'Beginner', teaches: title,
    isPartOf: { '@type': 'Course', name: courseN, url: selfUrl(lang, 'academy.html') },
    provider: { '@type': 'Organization', name: 'KreyòlAIHub', url: 'https://kreyolaihub.com/' },
  };
  const moneyLis = money.map(m => `<li>${escT(m)}</li>`).join('');
  const prev = L.id > 1 ? `<a href="akademi-leson-${L.id - 1}.html">${escT(lab('prev'))}</a>` : '<span></span>';
  const next = L.id < total ? `<a href="akademi-leson-${L.id + 1}.html">${escT(lab('next'))}</a>` : '<span></span>';
  return lessonHead(lang, file, pageTitle, desc, jsonld) + `
<article class="lsn">
  <div class="crumb"><a href="academy.html">${escT(lab('academy'))}</a> › <a href="${idx}">${escT(courseN)}</a> › ${escT(lab('lesson'))} ${L.id}</div>
  <h1>${L.icon} ${escT(title)}</h1>
  <div class="meta">${escT(lab('lesson'))} ${L.id} / ${total} · ${escT(secL)}</div>
  <section><h2>📘 ${escT(lab('lesson'))}</h2><p>${escT(lessonTxt)}</p></section>
  <section><h2>💡 ${escT(lab('analogy'))}</h2><p>${escT(analogy)}</p></section>
  <section><h2>🌍 ${escT(lab('example'))}</h2><p>${escT(example)}</p></section>
  <section class="money"><h2>💰 ${escT(lab('money'))}</h2><ul>${moneyLis}</ul></section>
  <a class="cta" href="academy.html">${escT(lab('cta'))}<small>${escT(lab('ctaNote'))}</small></a>
  <div class="nav-lsn">${prev}${next}</div>
  <a class="back" href="${idx}">${escT(lab('all'))}</a>
</article>
` + LESSON_FOOT;
}

function lessonIndexPage(lessons, lang) {
  const file = 'akademi-30-jou.html';
  const lab = k => LL[k][lang] || LL[k].kw;
  const courseN = COURSE_NAME[lang] || COURSE_NAME.kw;
  const pageTitle = `${courseN} — ${lab('libTitle')} | KreyòlAIHub`;
  const desc = lab('intro');
  const groups = []; const seen = {};
  lessons.forEach(L => { if (!seen[L.sec]) { seen[L.sec] = []; groups.push([L.sec, seen[L.sec]]); } seen[L.sec].push(L); });
  const body = groups.map(([sec, ls]) => {
    const items = ls.map(L => `<li><a href="akademi-leson-${L.id}.html"><span class="n">${L.id}</span><span>${L.icon} ${escT(L.title[lang] || L.title.kw)}</span></a></li>`).join('');
    return `<h2 class="sec">${escT(secLabel(sec, lang))}</h2><ul class="lsn-list">${items}</ul>`;
  }).join('\n');
  const jsonld = {
    '@context': 'https://schema.org', '@type': 'Course', name: courseN,
    description: desc, inLanguage: lang === 'kw' ? 'ht' : lang, url: selfUrl(lang, file),
    provider: { '@type': 'Organization', name: 'KreyòlAIHub', url: 'https://kreyolaihub.com/' },
    isAccessibleForFree: true,
    hasCourseInstance: { '@type': 'CourseInstance', courseMode: 'online', inLanguage: lang === 'kw' ? 'ht' : lang },
  };
  return lessonHead(lang, file, pageTitle, desc, jsonld) + `
<article class="lsn">
  <div class="crumb"><a href="academy.html">${escT(lab('academy'))}</a> › ${escT(courseN)}</div>
  <h1>${escT(courseN)}</h1>
  <div class="meta">${escT(desc)}</div>
  <a class="cta" href="academy.html">${escT(lab('cta'))}<small>${escT(lab('ctaNote'))}</small></a>
  ${body}
</article>
` + LESSON_FOOT;
}

function buildLessons() {
  const win = {};
  new Function('window', fs.readFileSync(path.join(SITE, 'lessons.js'), 'utf8'))(win);
  const lessons = win.KAH_LESSONS || [];
  if (!lessons.length) { console.warn('No lessons found — skipping lesson pages.'); return []; }
  const total = lessons.length;
  const files = ['akademi-30-jou.html'].concat(lessons.map(L => `akademi-leson-${L.id}.html`));
  let n = 0;
  for (const lang of ['kw', 'fr', 'en']) {
    fs.writeFileSync(lessonWritePath(lang, 'akademi-30-jou.html'), lessonIndexPage(lessons, lang)); n++;
    for (const L of lessons) { fs.writeFileSync(lessonWritePath(lang, `akademi-leson-${L.id}.html`), lessonPage(L, lang, total)); n++; }
  }
  console.log('Generated', n, 'crawlable lesson pages (', files.length, 'x 3 languages ).');
  return files;
}

function build() {
  LANGS.forEach(l => fs.mkdirSync(path.join(SITE, l), { recursive: true }));
  let made = 0;
  for (const file of PAGES) {
    const raw = fs.readFileSync(path.join(SITE, file), 'utf8');
    const doctype = (raw.match(/^\s*<!doctype[^>]*>/i) || [''])[0];

    // ---- root (Kreyòl): only add canonical + hreflang ----
    {
      const root = parse(raw, { comment: true });
      injectHead(root, 'kw', file);
      fs.writeFileSync(path.join(SITE, file), root.toString());
    }

    // ---- /fr/ and /en/ ----
    for (const lang of LANGS) {
      const root = parse(raw, { comment: true });
      const htmlEl = root.querySelector('html');
      if (htmlEl) htmlEl.setAttribute('lang', lang);
      translateAndRewrite(root, lang);
      applyMeta(root, lang, file);
      injectHead(root, lang, file);
      let out = root.toString();
      if (doctype && !/^\s*<!doctype/i.test(out)) out = doctype + '\n' + out;
      fs.writeFileSync(path.join(SITE, lang, file), out);
      made++;
    }
  }
  console.log('Generated', made, 'language pages from', PAGES.length, 'source pages.');

  // ---- crawlable Academy lesson pages ----
  const lessonFiles = buildLessons();

  // ---- sitemap.xml ----
  const urls = [];
  for (const file of PAGES.concat(lessonFiles)) {
    const entry = ['kw', 'fr', 'en'].map(l =>
      `    <xhtml:link rel="alternate" hreflang="${l === 'kw' ? 'ht' : l}" href="${selfUrl(l, file)}"/>`
    ).concat(`    <xhtml:link rel="alternate" hreflang="x-default" href="${selfUrl('kw', file)}"/>`).join('\n');
    for (const l of ['kw', 'fr', 'en']) {
      urls.push(
        `  <url>\n    <loc>${selfUrl(l, file)}</loc>\n${entry}\n  </url>`
      );
    }
  }
  const sitemap =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n` +
    urls.join('\n') + `\n</urlset>\n`;
  fs.writeFileSync(path.join(SITE, 'sitemap.xml'), sitemap);
  console.log('Wrote sitemap.xml with', urls.length, 'URLs.');
}

build();
