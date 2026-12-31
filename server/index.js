'use strict';
// DIG. The game at /, how it works at /rules, the owner's office at /office.
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const core = require('./core');
const launch = require('./launch');
const { makeArena } = require('./arena');
const { makeTreasury } = require('./treasury');
const { env, num, off, cfg, isMain, text, isKey, limited, clientIp, send, jsonBody, baseUrl, hostOf, guardAdmin, store, whoIs, cookieFor, esc, short, PUBLIC, DIST, IMG_DIR, META_DIR, DATA_DIR } = core;

const PORT = Number(process.env.PORT) || 3000, log = (...a) => { if (process.env.NODE_ENV !== 'test') console.log(...a); };

/* ---------- everybody listening ---------- */
const streams = new Map(), gone = new Map(), perIp = new Map(); let open = 0; // streams: visitor id -> their open pages
const line = (ev, data) => 'event: ' + ev + '\ndata: ' + JSON.stringify(data) + '\n\n';
const push = (res, s) => { try { if (res.writableLength < 262144) res.write(s); else res.destroy(); } catch (e) { /* closed */ } }; // a page too slow to keep up reconnects and catches up
const cast = (ev, data) => { const s = line(ev, data); for (const set of streams.values()) for (const r of set) push(r, s); };
const tell = (id, ev, data) => { for (const r of streams.get(id) || []) push(r, line(ev, data)); };
const online = (id) => streams.has(id) || Date.now() - (gone.get(id) || 0) < 5000;
function stream(req, res, who) {
  const ip = clientIp(req), n = perIp.get(ip) || 0; if (n >= 12 || open >= 5000) return send(res, 429, { error: 'Too many open pages.' });
  perIp.set(ip, n + 1); open++; if (!streams.has(who.id)) streams.set(who.id, new Set()); streams.get(who.id).add(res);
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write('retry: 1500\n\n' + line('hello', hello(who)));
  res.on('close', () => { open--; const s = streams.get(who.id); if (s) { s.delete(res); if (!s.size) { streams.delete(who.id); gone.set(who.id, Date.now()); setTimeout(() => { if (!streams.has(who.id)) { gone.delete(who.id); if (arena.phase === 'lobby') arena.leave(who.id); } }, 6000).unref(); } } const m = (perIp.get(ip) || 1) - 1; if (m > 0) perIp.set(ip, m); else perIp.delete(ip); });
}
setInterval(() => cast('beat', open), 20000).unref(); // keeps proxies from closing a quiet connection

/* ---------- the pot, the rounds and the records ---------- */
let potTimer = null; const potView = () => ({ ...treasury.view(), coin: coinView() });
const treasury = makeTreasury({ coins: launch.coins, log, onChange: () => { clearTimeout(potTimer); potTimer = setTimeout(() => cast('pot', potView()), 200); } });
const recordStore = store('rounds-' + cfg().cluster + '.json'), rec = Object.assign({ n: 0, rounds: [], players: {} }, recordStore.read());
const arena = makeArena({
  cast, tell, online, first: Math.max(rec.n, treasury.lastRound()) + 1, // a round number is never used twice, because prizes are filed under it
  cfg: { lobbyMs: num('LOBBY_SECONDS', 15, 0.05, 600) * 1000, overMs: num('OVER_SECONDS', 16, 0.05, 120) * 1000, seconds: num('ROUND_SECONDS', 300, 5, 1800), rate: num('SIM_RATE', 1, 0.1, 200), least: off('BOTS') ? 2 : 1, fill: off('BOTS') ? 0 : num('FILL_TO', 5, 0, 12), max: num('MAX_PLAYERS', 24, 2, 32), perIp: num('PER_IP', 2, 1, 1000) },
  prize: () => ({ pot: treasury.pot(), ...treasury.prize() }),
  // The money is written down the moment a box is found, and goes out while the round carries on.
  onFind(n, box, seat, lamports) {
    const p = treasury.award(n, box, seat.wallet, lamports); if (!p) return { ok: false };
    const x = player(seat); x.won += p.lamports; return { ok: true, note: p.state === 'review' ? 'It goes out once the owner has checked the round.' : '' };
  },
  onEnd(r) {
    rec.n = r.n; const { seats, ...keep } = r; rec.rounds.push(keep); rec.rounds = rec.rounds.slice(-60);
    seats.forEach((s, i) => { if (!s.wallet) return; const x = player(s), p = r.people[i]; x.rounds++; x.boxes += p.boxes; x.finds += p.finds; x.moved = Math.round((x.moved + p.moved) * 10) / 10; }); recordStore.write(rec);
  },
});
function player(s) { const x = rec.players[s.wallet] || (rec.players[s.wallet] = { rounds: 0, boxes: 0, finds: 0, moved: 0, won: 0 }); x.name = s.name; x.at = Date.now(); return x; }
const leaders = () => Object.entries(rec.players).map(([w, p]) => ({ wallet: short(w), name: p.name, boxes: p.boxes, moved: p.moved, won: p.won })).filter((p) => p.boxes || p.moved > 5).sort((a, b) => b.boxes - a.boxes || b.moved - a.moved).slice(0, 10);
function coinView() { const c = launch.mainCoin(); if (!c) return null; return { mint: c.mint, symbol: c.symbol || '', img: c.img || '', url: isMain() ? (c.venue === 'launchlab' ? 'https://raydium.io/launchpad/token/?mint=' : 'https://pump.fun/coin/') + c.mint : 'https://explorer.solana.com/address/' + c.mint + '?cluster=devnet' }; }
const hello = (who) => ({ ...arena.snapshot(who.id), pot: potView(), leaders: leaders(), wallet: who.wallet || '', cluster: cfg().cluster, watching: open });

/* ---------- playing ---------- */
const eligible = new Map(); // wallet -> { ok, at }
async function checkWallet(w) {
  const need = Math.round(num('MIN_WALLET_TX', isMain() ? 5 : 0, 0, 100)); if (!need) return true;
  const hit = eligible.get(w); if (hit && Date.now() - hit.at < (hit.ok ? 86400000 : 60000)) return hit.ok;
  const ok = await treasury.used(w, need); if (ok === null) return null; if (eligible.size > 20000) eligible.clear(); eligible.set(w, { ok, at: Date.now() }); return ok;
}
const banned = (w) => w === treasury.address || env('BLOCKED_WALLETS').split(/[\s,]+/).includes(w);
const play = {
  async join(req, res, who, b) {
    if (limited('join:' + clientIp(req), 400)) return send(res, 429, { error: 'Too many tries. Wait a while.' });
    let name = text(b.name, 14).replace(/[^\p{L}\p{N} ._-]/gu, '').trim(); if (core.BAD_NAME.test(name)) return send(res, 400, { error: 'Choose a different name.' });
    if (!name) name = who.wallet ? short(who.wallet) : 'Guest ' + (parseInt(who.id.slice(0, 6), 16) % 900 + 100);
    let ok = false, note = ''; if (who.wallet) { const v = banned(who.wallet) ? false : await checkWallet(who.wallet); ok = v === true; if (!ok) note = v === null ? 'You are in, but Solana did not answer, so your wallet could not be checked for the prize. Join again to retry.' : banned(who.wallet) ? 'You are in. This wallet cannot win prizes.' : 'You are in, but this wallet is too new to win prizes. Use one with some history.'; }
    const r = arena.join({ id: who.id, name, wallet: who.wallet, ip: clientIp(req), eligible: ok }); send(res, r.error ? 409 : 200, { ...r, note });
  },
  leave(req, res, who) { send(res, 200, arena.leave(who.id)); },
  nonce(req, res, who, b) {
    if (!isKey(b.wallet)) return send(res, 400, { error: 'That is not a wallet address.' }); if (limited('nonce:' + clientIp(req), 60)) return send(res, 429, { error: 'Too many tries. Wait a while.' });
    const n = core.newNonce(b.wallet); send(res, 200, { nonce: n, message: core.signInText(hostOf(req), b.wallet, n) });
  },
  signin(req, res, who, b) {
    if (!isKey(b.wallet) || !core.checkSignIn(hostOf(req), b.wallet, String(b.nonce || ''), String(b.signature || ''))) return send(res, 400, { error: 'The signature did not check out. Try again.' });
    arena.leave(who.id); checkWallet(b.wallet).catch(() => {}); send(res, 200, { ok: true, wallet: b.wallet }, { 'Set-Cookie': cookieFor(req, { id: who.id, wallet: b.wallet }) });
  },
  signout(req, res, who) { arena.leave(who.id); send(res, 200, { ok: true }, { 'Set-Cookie': cookieFor(req, { id: who.id }) }); },
};

/* ---------- the office ---------- */
const office = {
  state(req, res) {
    const c = cfg(), warn = [];
    if (treasury.keyError) warn.push(treasury.keyError); else if (!treasury.address) warn.push('There is no prize wallet, so rounds are played for nothing. Run npm run wallet on your own computer and set PRIZE_WALLET_KEY.');
    if (core.adminOpen()) warn.push('ADMIN_OPEN is on, so any password opens this office. It is ignored on mainnet.');
    if (DATA_DIR !== '/data' && !process.env.DATA_DIR) warn.push('There is no volume, so prizes waiting to be paid and all records are lost on each deploy. Attach one at /data.');
    if (!core.privateRpc()) warn.push('Using the public RPC, which often refuses. Set ' + (isMain() ? 'RPC_URL.' : 'DEVNET_RPC_URL.'));
    if (isMain() && !env('PUBLIC_URL')) warn.push('Set PUBLIC_URL to the site\u2019s https address.');
    send(res, 200, { cluster: c.cluster, warn, pot: potView(), rules: treasury.rules(), ...treasury.office(), finds: Object.fromEntries(rec.rounds.flatMap((x) => x.boxes.filter((b) => b.paid).map((b) => [x.n + ':' + b.kind, { ...x.people[b.p], at: b.at }]))), coins: launch.coins(), shut: arena.shut, phase: arena.phase, watching: open, round: arena.n, maxBuy: c.maxBuy, program: core.PROGRAMS[c.cluster], platformId: c.platformId, pump: treasury.address ? { wallet: treasury.address, bps: c.prizeShareBps } : null });
  },
  async claim(req, res) { const r = await treasury.claim(); send(res, r.error ? 409 : 200, r); },
  payout(req, res, b) { const r = treasury.decide(Number(b.round), Number(b.box), b.what); send(res, r.error ? 409 : 200, r); },
  shut(req, res, b) { arena.close(b.on); send(res, 200, { ok: true }); },
  coin(req, res, b) { const r = b.remove ? launch.removeCoin(b) : launch.addCoin(b); cast('pot', potView()); send(res, r.error ? 400 : 200, r); },
};

/* ---------- pages and files ---------- */
const PAGE = { 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin', 'Content-Security-Policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'self'", 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()' };
const TYPES = { '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8' };
const BUILD = (() => { try { return fs.readFileSync(path.join(DIST, 'build.txt'), 'utf8'); } catch (e) { return 'dev'; } })(), zipped = new Map();
function file(req, res, f, extra) {
  let st; try { st = fs.statSync(f); if (!st.isFile()) throw new Error(); } catch (e) { return send(res, 404, 'Not found'); }
  const ext = path.extname(f), etag = '"' + st.size.toString(36) + '-' + Math.round(st.mtimeMs).toString(36) + '"', h = { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache', ETag: etag, ...extra };
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, h); return res.end(); }
  if (/\.(js|css|svg)$/.test(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) { const k = f + etag; if (!zipped.has(k)) zipped.set(k, zlib.gzipSync(fs.readFileSync(f))); h['Content-Encoding'] = 'gzip'; h.Vary = 'Accept-Encoding'; res.writeHead(200, h); return res.end(zipped.get(k)); }
  res.writeHead(200, h); res.end(fs.readFileSync(f));
}
const TITLES = { index: 'DIG: strike the fees', rules: 'How DIG works', office: 'Office' };
function page(req, res, name, who) {
  let html = fs.readFileSync(path.join(PUBLIC, name + '.html'), 'utf8'); const t = TITLES[name], d = 'Drive an excavator, scan the ground and dig up buried boxes full of the coin\u2019s fees, against everybody else on the site. Free to play in your browser.', base = baseUrl(req);
  html = html.replace('<!--HEAD-->', () => `<title>${esc(t)}</title><meta name="description" content="${esc(d)}"><meta property="og:title" content="${esc(t)}"><meta property="og:description" content="${esc(d)}"><meta property="og:url" content="${esc(base)}"><meta name="twitter:card" content="summary"><meta name="theme-color" content="#22262a"><link rel="icon" href="/favicon.svg" type="image/svg+xml">`).split('%B%').join(BUILD);
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache', ...PAGE, ...(who ? {} : { 'Set-Cookie': cookieFor(req, { id: crypto.randomBytes(9).toString('hex') }) }) }); res.end(html);
}

const server = http.createServer(async (req, res) => {
  try {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname), who = whoIs(req); let m;
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (p === '/') return page(req, res, 'index', who); if (p === '/rules') return page(req, res, 'rules', who); if (p === '/office' || p === '/admin') return page(req, res, 'office', who);
      if (p === '/api/health') return send(res, 200, { ok: true });
      if (p === '/api/stream') return who ? stream(req, res, who) : send(res, 401, { error: 'Reload the page.' });
      if (p === '/api/ground') { const q = arena.ground(); return q ? send(res, 200, q) : send(res, 404, { error: 'No round.' }); }
      if (p === '/api/state') return send(res, 200, { ...hello(who || { id: '' }), round: undefined });
      if (p === '/api/rounds') return send(res, 200, rec.rounds.slice().reverse());
      if ((m = /^\/api\/round\/(\d+)$/.exec(p))) { const r = rec.rounds.find((x) => x.n === Number(m[1])); return r ? send(res, 200, r) : send(res, 404, { error: 'That round is not kept any more.' }); }
      if ((m = /^\/images\/([a-f0-9]{16}\.png)$/.exec(p))) return file(req, res, path.join(IMG_DIR, m[1]), { 'Access-Control-Allow-Origin': '*' });
      if ((m = /^\/metadata\/([a-f0-9]{16}\.json)$/.exec(p))) return file(req, res, path.join(META_DIR, m[1]), { 'Access-Control-Allow-Origin': '*' });
      if ((m = /^\/(game|office|launch|rules)\.js$/.exec(p))) return file(req, res, path.join(DIST, m[1] + '.js'));
      if (/^\/(style\.css|favicon\.svg|fonts\/[a-z0-9-]+\.woff2|fonts\/LICENSES\.txt)$/i.test(p)) return file(req, res, path.join(PUBLIC, p), /woff2$/.test(p) ? { 'Cache-Control': 'public, max-age=604800' } : {});
      return send(res, 404, 'Not found');
    }
    if (req.method !== 'POST') return send(res, 405, { error: 'Not allowed.' });
    if ((m = /^\/api\/admin\/([a-z]+)$/.exec(p))) {
      if (!guardAdmin(req, res)) return; if (m[1] === 'metadata') return await launch.metadata(req, res);
      if (!Object.hasOwn(office, m[1])) return send(res, 404, { error: 'Not found.' }); const b = await jsonBody(req, res); if (b) await office[m[1]](req, res, b); return;
    }
    if (p === '/api/rpc/' + cfg().cluster) { if (guardAdmin(req, res)) await launch.rpcProxy(req, res); return; }
    if ((m = /^\/api\/([a-z]+)$/.exec(p)) && Object.hasOwn(play, m[1])) { if (!who) return send(res, 401, { error: 'Reload the page. It needs cookies to know who you are.' }); const b = await jsonBody(req, res, 2048); if (b) await play[m[1]](req, res, who, b); return; }
    send(res, 404, { error: 'Not found.' });
  } catch (e) { log('Request failed:', e.message); if (!res.headersSent) send(res, e instanceof URIError ? 400 : 500, { error: 'That did not work.' }); else res.end(); }
});
// The dig itself runs over a WebSocket, for visitors with our cookie coming from our own page.
const sockets = new WebSocketServer({ noServer: true, maxPayload: 64, perMessageDeflate: false }), wsPerIp = new Map();
server.on('upgrade', (req, socket, head) => {
  const refuse = (m) => { socket.write('HTTP/1.1 ' + m + '\r\nConnection: close\r\n\r\n'); socket.destroy(); }; socket.on('error', () => {});
  let origin = ''; try { origin = new URL(req.headers.origin).host; } catch (e) { /* none */ } const who = whoIs(req), ip = clientIp(req), k = wsPerIp.get(ip) || 0;
  if (req.url !== '/play') return refuse('404 Not Found'); if (!who || (origin !== req.headers.host && origin !== hostOf(req))) return refuse('403 Forbidden'); if (k >= 12) return refuse('429 Too Many Requests');
  sockets.handleUpgrade(req, socket, head, (ws) => { wsPerIp.set(ip, (wsPerIp.get(ip) || 0) + 1); ws.on('close', () => { const m = wsPerIp.get(ip) - 1; if (m > 0) wsPerIp.set(ip, m); else wsPerIp.delete(ip); }); arena.connect(who.id, ws); });
});
server.keepAliveTimeout = 65000;
server.listen(PORT, () => { log('DIG on ' + PORT + ', ' + cfg().cluster + (treasury.address ? ', prize wallet ' + treasury.address + ', payouts ' + treasury.rules().mode : ', no prize wallet')); treasury.start(); });
process.on('SIGTERM', () => { arena.stop(); server.close(); for (const s of streams.values()) for (const r of s) r.end(); setTimeout(() => process.exit(0), 1500).unref(); });
module.exports = { server, arena, treasury };
