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

// Every public HTML page (all are trilingual). Legal/landing pages included.
const PAGES = fs.readdirSync(SITE)
  .filter(f => f.endsWith('.html'))
  .filter(f => !f.startsWith('_'));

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
      injectHead(root, lang, file);
      let out = root.toString();
      if (doctype && !/^\s*<!doctype/i.test(out)) out = doctype + '\n' + out;
      fs.writeFileSync(path.join(SITE, lang, file), out);
      made++;
    }
  }
  console.log('Generated', made, 'language pages from', PAGES.length, 'source pages.');

  // ---- sitemap.xml ----
  const urls = [];
  for (const file of PAGES) {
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
