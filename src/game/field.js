// The dig as this page sees it. Your own machine is predicted; everybody else is shown a moment late, sliding smoothly between the places the
// server said they were. Every scoop is numbered, so if one goes missing the page notices and asks for the ground again.
import { DT, act, advance, over, newGame, addPlayer, makeGround, play } from '../../shared/sim.js';
import { packInput, readAll, readMe } from '../../shared/wire.js';
import { makePredictor } from './predict.js';
import { makeBot, NAMES } from '../../server/bots.js';
const LATE = 0.13, mix = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

// Lays the server's squeezed changes over the ground as it was at the start.
export async function lay(g, v) {
  const raw = Uint8Array.from(atob(v.z), (c) => c.charCodeAt(0)), d = new Int16Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()), n = g.h.length;
  for (let i = 0; i < n; i++) { g.h[i] = g.first[i] + d[i]; g.loose[i] = d[i + n]; } g.ops = v.ops;
}
export function makeField({ n, ground, seat, input, on, again }) {
  let ws = null, me = null, view = null, shift = null, spare = 0, seq = 0, closed = false, ping = 0, held = null, opened = 0; const seen = new Map(), sent = new Map();
  const note = (id, t, p) => { let l = seen.get(id); if (!l) seen.set(id, (l = [])); if (l.length && t - l[l.length - 1].t0 > 0.5) l.length = 0; l.push({ ...p, t0: t }); if (l.length > 20) l.shift(); };
  function take(e) { if (held) { held.push(e); return; } if (!e.i) return on(e); if (e.i <= ground.ops) return; if (e.i > ground.ops + 1) { held = [e]; refresh(); return; } on(e, play(ground, e)); }
  async function refresh() {
    held = held || []; for (let k = 0; k < 6 && !closed; k++) { try { const v = await (await fetch('/api/ground')).json(); if (v.n !== n) break; await lay(ground, v); again(v); break; } catch (e) { await new Promise((ok) => setTimeout(ok, 800)); } } const l = held; held = null; if (!closed) l.forEach(take);
  }
  function connect() {
    ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/play'); ws.binaryType = 'arraybuffer'; ws.onopen = () => { if (opened++) refresh(); };
    ws.onmessage = (m) => {
      if (typeof m.data === 'string') { JSON.parse(m.data).forEach(take); return; } const d = new DataView(m.data);
      if (d.getUint8(0) === 1) { const v = readAll(d), t = v.tick * DT, s = t - performance.now() / 1000; view = v; shift = shift === null || s > shift ? s : shift + (s - shift) * 0.01; for (const p of v.folk) note(p.id, t, p); return; } // the quickest arrivals say what time it is over there
      const v = readMe(d); if (v.id !== seat()) return; if (sent.has(v.ack)) { const l = performance.now() - sent.get(v.ack); ping = ping ? ping * 0.9 + l * 0.1 : l; for (const k of sent.keys()) if (k <= v.ack) sent.delete(k); } if (!me) me = makePredictor(ground, v, Math.max(seq, v.ack)); me.correct(v);
    };
    ws.onclose = (e) => { if (!closed && e.code !== 4000) setTimeout(() => { if (!closed) connect(); }, 700); if (me) seq = me.seq; me = null; };
  }
  connect();
  return {
    ground, get me() { return me; }, get view() { return view; }, get ping() { return ping; }, close() { closed = true; ws.close(); },
    frame(dt, live) {
      const out = new Map(), now = performance.now() / 1000;
      if (shift !== null) { const t = now + shift - LATE; for (const [id, l] of seen) { if (live && t - l[l.length - 1].t0 > 1.2) continue; let i = l.length - 1; while (i > 0 && l[i - 1].t0 > t) i--; const b = l[i], a = l[i - 1] || b, q = b.t0 > a.t0 ? Math.max(0, Math.min(1, (t - a.t0) / (b.t0 - a.t0))) : 1; out.set(id, { ...b, x: a.x + (b.x - a.x) * q, z: a.z + (b.z - a.z) * q, h: mix(a.h, b.h, q), s: mix(a.s, b.s, q), r: a.r + (b.r - a.r) * q, t: a.phase === b.phase ? a.t + (b.t - a.t) * q : b.t }); } }
      if (me && live) { spare = Math.min(spare + dt, 0.15); while (spare >= DT) { spare -= DT; const r = me.step(input.read(me.body)); if (ws.readyState === 1) { ws.send(packInput(r.seq, r.input)); sent.set(r.seq, performance.now()); if (sent.size > 90) sent.delete(sent.keys().next().value); } } me.ease(dt); }
      const own = out.get(seat()); if (me && own) out.set(seat(), { ...me.at(live ? spare / DT : 1), id: seat(), truck: own.truck, gold: own.gold, hop: own.hop }); return out; // your truck and plant are the server's to move
    },
  };
}
// Something to watch while nobody is digging: bots at work on your own machine.
export function makeShow({ on }) {
  const hex = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join(''), g = newGame(hex(), hex(), 300), n = 6, bots = Array.from({ length: n }, () => { addPlayer(g).bot = true; return makeBot(); }); g.players.forEach((p, i) => { const a = i * 1.05 + 0.4; p.x = Math.cos(a) * (9 + (i % 3) * 6); p.z = Math.sin(a) * (9 + (i % 3) * 6); p.h = p.s = a + 2; p.truck.x = p.x + Math.cos(a) * 6; p.truck.z = p.z + Math.sin(a) * 6; }); let spare = 0;
  // The show's ground is dug by its own rules, so work out afterwards which cells to redraw.
  return { show: true, ground: g.ground, people: g.players.map((_, i) => ({ name: NAMES[i], bot: true })), close() {}, get done() { return over(g); },
    frame(dt) { spare = Math.min(spare + dt, 0.1); while (spare >= DT) { spare -= DT; if (!over(g)) { for (const p of g.players) act(g, p, bots[p.id](g, p)); advance(g); const ev = g.ev; g.ev = []; ev.forEach((e) => on(e, e.i ? { box: around(e) } : null)); } } return new Map(g.players.map((p) => [p.id, { ...p }])); } };
}
const around = (e) => { const c = (v) => Math.max(1, Math.min(199, Math.round((v / 100 + 50) / 0.5))); return [c(e.x - 500), c(e.z - 500), c(e.x + 500), c(e.z + 500)]; };
export { makeGround };
