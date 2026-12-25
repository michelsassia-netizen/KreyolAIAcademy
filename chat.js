// Shared chat client for KreyòlAIHub demos.
// Talks to the Cloudflare Worker proxy that fronts Claude.
(function(){
  // site/config.js is the single source of truth (read at call time).
  function cfg(key, dflt){ return (window.KAH_CONFIG && window.KAH_CONFIG[key]) || dflt; }
  const DEFAULT_WORKER = 'https://kreyolaihubproxy.kreyolaihub.workers.dev';
  const MODEL_FALLBACK = 'claude-sonnet-5-6';

  // Grann, Lakay & Lekòl need accurate, nuanced Kreyòl, so they use a stronger model for quality.
  const KREYOL_MODEL = cfg('KREYOL_MODEL', 'claude-sonnet-5-6');   // set in config.js

  // The persona INSTRUCTIONS now live server-side in the Cloudflare Worker and are
  // requested by `promptId` (must match the worker's PROMPTS keys). The browser no
  // longer ships the prompt text, so it cannot be read or overridden by visitors.
  const PERSONAS = {
    grann:     { promptId: 'grann',     model: KREYOL_MODEL, placeholder: "Ekri yon mesaj pou Grann…", lang: "ht" },
    lekol:     { promptId: 'lekol',     model: KREYOL_MODEL, placeholder: "Ekri yon kestyon devwa…", lang: "ht" },
    lakay:     { promptId: 'lakay',     model: KREYOL_MODEL, placeholder: "Pale ak Lakay nan Kreyòl…", lang: "ht" },
    grannfull: { promptId: 'grannfull', model: KREYOL_MODEL, placeholder: "Pale ak Grann nan Kreyòl, Franse, oswa Angle…", lang: "ht" }
  };

  // Build a UI handler for every <form class="chat-input" data-bot="X">
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('form.chat-input[data-bot]').forEach(form => {
      attachChat(form);
    });
  });

  function attachChat(form) {
    const bot = form.getAttribute('data-bot');
    const persona = PERSONAS[bot];
    if (!persona) return;
    const panel = form.closest('.chat-panel') || form.closest('.grann-chat') || form.parentElement;
    const body  = panel.querySelector('.chat-body') || document.getElementById('gbody');
    const input = form.querySelector('input[type="text"]');
    const button = form.querySelector('button[type="submit"]');
    const quick  = panel.querySelector('.chat-quick') || document.getElementById('gquick');
    input.setAttribute('placeholder', persona.placeholder || input.placeholder);

    const history = []; // {role:'user'|'assistant', content:'...'}

    function append(role, content, opts={}) {
      const wrap = document.createElement('div');
      wrap.className = 'msg ' + (role === 'user' ? 'user' : 'ai') + (opts.typing ? ' typing' : '');
      const av = document.createElement('span');
      av.className = 'av';
      if (role === 'user') {
        av.style.background = 'rgba(0,45,98,0.12)';
        av.textContent = '🧑🏾';
      } else {
        if (bot === 'grann' || bot === 'grannfull') {
          av.style.background = 'rgba(244,195,0,0.2)';
          av.textContent = '👵🏾';
        } else if (bot === 'lakay') {
          av.style.background = 'rgba(255,77,94,0.18)';
          av.textContent = '🗣️';
        } else {
          av.style.background = 'rgba(0,45,98,0.12)';
          av.textContent = '📚';
        }
      }
      const bubble = document.createElement('div');
      bubble.className = 'bubble';
      if (opts.typing) {
        bubble.innerHTML = '<span class="dot"></span><span class="dot"></span><span class="dot"></span>';
      } else {
        if (role === 'ai' && window.kahRenderReply) window.kahRenderReply(bubble, content);
        else bubble.textContent = content;
      }
      wrap.appendChild(av); wrap.appendChild(bubble);
      body.appendChild(wrap);
      body.scrollTop = body.scrollHeight;
      return wrap;
    }

    async function send(text) {
      if (!text.trim()) return;
      append('user', text);
      history.push({ role: 'user', content: text });
      input.value = '';
      input.disabled = true;
      button.disabled = true;
      const typing = append('ai', '', { typing: true });

      let reply = '', limited = false;
      try {
        reply = await window.kahAskAI(cfg('WORKER_URL', DEFAULT_WORKER), persona.model || MODEL_FALLBACK, { promptId: persona.promptId }, history);
      } catch (e) {
        const lim = window.kahLimitMessage && window.kahLimitMessage(e.status);
        if (lim) { reply = lim; limited = true; }
        else reply = '⚠️ Pa ka kontakte Grann/Lekòl AI kounye a. Tcheke koneksyon w. (' + e.message + ')';
      }
      typing.remove();
      const ok = !limited && reply && reply.indexOf('⚠️') !== 0;
      append('ai', reply || '⚠️ Repons lan pa rive. Eseye ankò nan yon ti moman.');
      if (ok) history.push({ role: 'assistant', content: reply }); else history.pop();
      input.disabled = false;
      button.disabled = false;
      input.focus();
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      send(input.value);
    });

    if (quick) {
      quick.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-q]');
        if (!b) return;
        send(b.getAttribute('data-q'));
      });
    }
  }
})();
