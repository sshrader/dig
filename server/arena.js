'use strict';
// Runs the rounds: a short lobby, the dig, the result, for ever. Knows nothing about HTTP or Solana.
//
// Where the boxes are never leaves this process until somebody digs one up, the last minute's hints, or the round is over. Pages send only what
// their player is pressing. Every scoop is played here first and then sent out, so everybody's ground stays the same.
const crypto = require('crypto'), zlib = require('zlib');
const S = require('../shared/sim'), W = require('../shared/wire');
const { makeBot, NAMES } = require('./bots');
const BURST = 8; // how many late inputs may be caught up at once
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex'), hex = () => crypto.randomBytes(32).toString('hex');

// opts: { cast(event, data), tell(id, event, data), online(id), prize() -> { lamports, need }, onFind(round, box, seat, lamports) -> note, onEnd(result), cfg }
function makeArena(opts) {
  const c = { lobbyMs: 15000, overMs: 16000, seconds: 300, fill: 5, least: 1, max: 24, perIp: 2, rate: 1, watchers: 400, lastCall: 45, ...opts.cfg };
  const queue = new Map(), lines = new Map(); // lines: visitor id -> their open connection to the dig
  let phase = 'lobby', until = 0, n = opts.first || 1, round = null, timer = null, loop = null, shut = false, lastOver = null;
  const left = () => (until ? Math.max(0, until - Date.now()) : null);
  const later = (ms, fn) => { clearTimeout(timer); until = Date.now() + ms; timer = setTimeout(() => { try { fn(); } catch (e) { console.error('Round stopped:', e); reset(); } }, ms); };

  const person = (q) => ({ name: q.name, bot: !!q.bot, wallet: !!q.eligible });
  const lobbyView = () => ({ n, left: phase === 'lobby' ? left() : null, max: c.max, fill: c.fill, shut, least: c.least, people: [...queue.values()].map(person) });
  // A round pays only once enough different signed-in wallets have joined it. People may still join while it runs, so this can change until the end.
  const wallets = () => new Set(round.seats.filter((x) => x.eligible && x.wallet).map((x) => x.wallet)).size;
  const prizeView = () => ({ ...round.prize, wallets: wallets() });
  const buried = () => round.g.finds.map((f) => (f.by >= 0 ? { id: f.id, box: f.box, kind: f.kind, p: f.by, x: f.x, z: f.z, y: f.top, paid: f.paid || 0 } : null)).filter(Boolean);
  // The ground as it is now: the changes since the start, squeezed.
  function groundView() { const { ground: q } = round.g, d = new Int16Array(q.h.length * 2); for (let i = 0; i < q.h.length; i++) { d[i] = q.h[i] - q.first[i]; d[i + q.h.length] = q.loose[i]; } return { ops: q.ops, z: zlib.deflateRawSync(Buffer.from(d.buffer)).toString('base64') }; }
  const roundView = (full) => ({ n: round.n, land: round.g.land, commit: round.commit, seconds: c.seconds, left: Math.max(0, c.seconds - round.g.t), prize: prizeView(), people: round.seats.map(person), found: buried(), hints: round.g.hints || null, ground: full && round.g.ground.ops ? groundView() : null });
  const seatOf = (id) => (round ? round.seats.findIndex((x) => x.id === id) : -1);
  const snapshot = (id) => ({ phase, lobby: lobbyView(), round: round ? roundView(true) : null, over: phase === 'over' ? lastOver : null, me: { seat: seatOf(id), queued: queue.has(id) } });

  /* ---------- joining ---------- */
  function consider() {
    if (phase !== 'lobby') return;
    if (shut || queue.size < c.least) { if (until) { clearTimeout(timer); until = 0; } } else if (!until) later(c.lobbyMs, start);
    opts.cast('lobby', lobbyView());
  }
  const canDropIn = () => phase === 'live' && c.seconds - round.g.t > c.lastCall && round.seats.filter((x) => !x.bot).length < c.max;
  function join(q) {
    if (shut) return { error: 'The site is closed for now. Come back soon.' };
    const s = seatOf(q.id); if (s >= 0 && phase === 'live') return { error: 'You are already digging.' };
    const others = [...queue.values(), ...(phase === 'live' ? round.seats.filter((x) => !x.bot && opts.online(x.id)) : [])].filter((x) => x.id !== q.id);
    if (others.filter((x) => x.ip === q.ip).length >= c.perIp) return { error: 'Only ' + c.perIp + ' players can join from one connection.' };
    // One seat for each wallet.
    if (q.wallet) { if (phase === 'live' && round.seats.some((x) => x.wallet === q.wallet)) return { error: 'Your wallet is already digging in this round, from another window.' }; for (const x of [...queue.values()]) if (x.id !== q.id && x.wallet === q.wallet) { queue.delete(x.id); opts.tell(x.id, 'left', { why: 'Your wallet joined from another window.' }); } }
    if (canDropIn()) { queue.delete(q.id); sit(q); opts.tell(q.id, 'seat', { seat: round.seats.length - 1 }); opts.cast('people', { people: round.seats.map(person), prize: prizeView() }); return { ok: true, seat: round.seats.length - 1 }; }
    queue.set(q.id, q); consider(); return { ok: true };
  }
  function leave(id) { if (queue.delete(id)) consider(); return { ok: true }; }
  function sit(q) { const p = S.addPlayer(round.g); p.bot = !!q.bot; round.seats.push({ ...q }); const l = lines.get(q.id); if (l) { l.q = []; l.credit = BURST; } }

  function start() {
    const seated = [...queue.values()].filter((q) => opts.online(q.id)).slice(0, c.max); for (const q of [...queue.values()]) if (!opts.online(q.id) || seated.includes(q)) queue.delete(q.id);
    until = 0; if (seated.length < c.least || shut) { for (const q of seated) queue.set(q.id, q); return consider(); }
    // The size of the prize is fixed now. The fingerprint of where the boxes are is published now, and the secret itself after the round.
    const p = opts.prize(), secret = hex();
    round = { n, commit: sha(secret), seats: [], g: S.newGame(hex(), secret, c.seconds), prize: { lamports: p.lamports, pot: Math.max(p.pot || 0, p.lamports), need: p.need, shares: S.BOXES.map(([, s]) => Math.floor(p.lamports * s)) } };
    const names = NAMES.slice().sort(() => Math.random() - 0.5); seated.forEach(sit); for (let i = 0; round.seats.length < c.fill; i++) sit({ id: 'bot' + i, name: names[i % names.length], bot: true, think: makeBot() });
    round.seats.forEach((x, i) => { if (!x.bot) opts.tell(x.id, 'seat', { seat: i }); }); phase = 'live'; opts.cast('round', roundView(false)); dig();
  }

  /* ---------- the dig ---------- */
  function dig() {
    const t0 = performance.now(); let done = 0; for (const l of lines.values()) { l.q = []; l.credit = BURST; }
    const wake = () => {
      loop = setTimeout(wake, 1000 / S.TICK / 2); const due = Math.floor(((performance.now() - t0) / 1000) * S.TICK * c.rate);
      try { if (due - done > 15 * c.rate) done = due - Math.ceil(c.rate); while (done < due && phase === 'live') { done++; tick(); } } catch (e) { console.error('Round stopped:', e); reset(); }
    }; wake();
  }
  function tick() {
    const { g, seats } = round;
    for (const p of g.players) {
      const x = seats[p.id]; if (x.bot) { S.act(g, p, x.think(g, p)); continue; } const l = lines.get(x.id);
      // Somebody who has been gone a while is driven off the site, and comes back where they were.
      if (l) { x.gone = 0; p.off = false; } else { x.gone = (x.gone || 0) + 1; if (x.gone > 25 * S.TICK) p.off = true; if (!p.off && p.phase) S.act(g, p, { ...S.BLANK, a: p.s, r: p.r }); continue; }
      // One input a tick. A few late ones may be caught up, but over time nobody gets more turns than there were ticks.
      l.credit = Math.min(BURST, l.credit + 1); for (let i = 0; i < 3 && l.q.length && l.credit >= 1; i++) { const inp = l.q.shift(); l.credit--; l.ack = inp.seq; S.act(g, p, inp); if (l.q.length < 2) break; }
    }
    S.advance(g); const ev = g.ev; g.ev = []; const out = [];
    for (const e of ev) { if (e.k === 'echo') { const l = lines.get(seats[e.to].id); if (l && l.ws.readyState === 1) l.ws.send(JSON.stringify([{ k: 'echo', x: e.x, z: e.z, v: e.v }])); continue; } if (e.k === 'find' && e.box) award(e); out.push(e); }
    const text = out.length ? JSON.stringify(out, (k, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v)) : null, all = g.ticks % 2 ? null : Buffer.from(W.packAll(g));
    for (const [id, l] of lines) { if (l.ws.readyState !== 1) continue; if (text) l.ws.send(text); if (l.ws.bufferedAmount > 1048576) { l.ws.terminate(); continue; } if (l.ws.bufferedAmount > 16384) continue; if (!all) continue; l.ws.send(all); const s = seatOf(id); if (s >= 0 && !g.players[s].off) l.ws.send(Buffer.from(W.packMe(g, g.players[s], l.ack))); }
    if (S.over(g)) finish();
  }
  // Somebody has dug up a box. It pays if they are signed in with a wallet that may win, and enough wallets are playing.
  function award(e) {
    const f = round.g.finds[e.id], x = round.seats[e.p], share = round.prize.shares[f.kind], ok = share > 0 && x.eligible && x.wallet && wallets() >= round.prize.need; e.paid = 0; e.note = '';
    if (ok) { try { const r = opts.onFind(round.n, f.kind, x, share); if (r && r.ok) { f.paid = e.paid = share; e.note = r.note || ''; } else e.note = 'It could not be paid, so it stays in the pot.'; } catch (err) { console.error('Could not record a prize:', err); e.note = 'It could not be recorded, so it stays in the pot.'; } }
    else if (share > 0) e.note = !x.wallet ? 'Not signed in, so it stays in the pot.' : !x.eligible ? 'This wallet can\u2019t win prizes, so it stays in the pot.' : 'Too few signed-in wallets, so it stays in the pot.';
  }

  function finish() {
    clearTimeout(loop); const { g, seats } = round, score = (p) => p.boxes * 1000 + p.points + p.moved / 400, order = g.players.slice().sort((a, b) => score(b) - score(a)).map((p) => p.id);
    const result = { n: round.n, at: Date.now(), seconds: Math.round(g.t), land: g.land, secret: g.secret, commit: round.commit, order, prize: prizeView(), people: seats.map((x, i) => { const p = g.players[i]; return { ...person(x), boxes: p.boxes, finds: p.finds, points: p.points, scoops: p.scoops, scans: p.scans, moved: Math.round(p.moved / 40) / 10 }; }), boxes: g.finds.filter((f) => f.box).map((f) => ({ kind: f.kind, x: f.x, z: f.z, deep: f.deep, p: f.by, at: f.at ? Math.round(f.at) : null, paid: f.paid || 0 })) };
    phase = 'over'; n++; lastOver = result; try { opts.onEnd({ ...result, seats }); } catch (e) { console.error('Could not save round ' + round.n + ':', e); }
    later(c.overMs, reset); opts.cast('over', lastOver);
  }
  function reset() { clearTimeout(timer); clearTimeout(loop); phase = 'lobby'; until = 0; round = null; consider(); }

  function connect(id, ws) {
    const old = lines.get(id); if (!old && lines.size >= c.watchers + c.max) return ws.close(1013, 'full'); if (old) old.ws.close(4000, 'replaced');
    const l = { ws, q: [], ack: 0, credit: BURST }; lines.set(id, l);
    ws.on('message', (d, binary) => { if (!binary || l.q.length >= 30) return; const b = Buffer.isBuffer(d) ? d : Buffer.from(d), i = W.readInput(new DataView(b.buffer, b.byteOffset, b.byteLength)); if (i && i.seq > l.ack && (!l.q.length || i.seq > l.q[l.q.length - 1].seq)) l.q.push(i); });
    ws.on('close', () => { if (lines.get(id) === l) lines.delete(id); }); ws.on('error', () => ws.terminate());
  }

  return {
    join, leave, snapshot, connect, ground: () => (round ? { n: round.n, ...groundView(), found: buried(), hints: round.g.hints || null } : null),
    get phase() { return phase; }, get n() { return n; }, get round() { return round; },
    close(v) { shut = !!v; if (shut) for (const id of [...queue.keys()]) { queue.delete(id); opts.tell(id, 'left', { why: 'The site is closed for now.' }); } consider(); },
    get shut() { return shut; }, stop() { clearTimeout(timer); clearTimeout(loop); for (const l of lines.values()) l.ws.close(1001); },
  };
}
module.exports = { makeArena };
