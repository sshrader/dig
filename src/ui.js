export const $ = (id) => document.getElementById(id);
export function el(tag, cls, ...kids) { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter((k) => k != null && k !== '')); return e; }
export const btn = (text, fn, cls = 'b') => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; };
export const link = (text, href, cls = '') => { const a = el('a', cls, text); a.href = href; if (/^https:/.test(href)) { a.target = '_blank'; a.rel = 'noopener'; } return a; };
export const short = (a) => (a ? a.slice(0, 4) + '\u2026' + a.slice(-4) : '');
export const sol = (n) => { const v = n / 1e9; return (v >= 100 ? v.toFixed(1) : v >= 1 ? v.toFixed(2) : v.toFixed(3)); };
export const b64 = (u) => btoa(String.fromCharCode(...u));
export const provider = () => { const p = window.phantom && window.phantom.solana; return p && p.isPhantom ? p : window.solana || window.solflare || null; };
export const post = (path, body) => fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }).then((r) => r.json().catch(() => ({})).then((j) => ({ ok: r.ok, ...j })), () => ({ ok: false, error: 'The server did not answer. Check your connection.' }));
