'use strict';
// House bots keep the site busy. They are labelled, they can come top of the weigh-in, and they can never win any of the prize.
const { ACT, NEAR, FAR, WAIT, BOTTOM, HOLDS, turn, test, cellAt } = require('../shared/sim');
const NAMES = ['Digger Dan', 'Big Bertha', 'Mudflap', 'Spade Ace', 'Claude Hopper', 'Rusty', 'Sir Digsalot', 'Pebbles', 'Gravel Gus', 'Clay', 'Trench Fred', 'Doug Hole'];
function makeBot(rnd = Math.random) {
  let goal = null, digs = 0, press = 0, slack = 0, pace = 80 + rnd() * 110, turnBy = rnd() * 6;
  // Prospecting, more or less: looks at a few places and settles on the best of them.
  const pick = (g, p) => { let best = null, most = -1; for (let i = 0; i < 5; i++) { const x = Math.max(-44, Math.min(44, p.x + (rnd() - 0.5) * 50)), z = Math.max(-44, Math.min(44, p.z + (rnd() - 0.5) * 50)), v = test(g.ground, x, z) * (0.6 + rnd() * 0.8) - (g.players.some((o) => o !== p && Math.hypot(o.x - x, o.z - z) < 10) ? 5 : 0); if (v > most) { most = v; best = [x, z]; } } return best; };
  return function think(g, p) {
    if (press > 0) press--; if (slack > 0) slack--; const w = p.truck;
    if (!goal || digs > 34) { goal = pick(g, p); digs = 0; }
    const dx = goal[0] - p.x, dz = goal[1] - p.z, d = Math.hypot(dx, dz), to = Math.atan2(dz, dx), off = turn(p.h, to);
    if (d > 6.4 || d < 4) { const back = d < 5; return { go: back ? -0.6 : Math.abs(off) < 0.5 ? 0.85 : 0, spin: Math.max(-1, Math.min(1, off * 2)), a: p.h, r: 5, b: 0 }; }
    let a, r;
    if (p.load > 0) { const tx = w.x - p.x, tz = w.z - p.z, td = Math.hypot(tx, tz); if (p.pay > 0.25 && w.load < HOLDS - 150) { if (w.st !== WAIT || td > FAR + 1.5) return { go: 0, spin: 0, a: p.s, r: 6, b: 0 }; a = Math.atan2(tz, tx); r = Math.max(NEAR, Math.min(FAR, td)); } else { const ta = Math.atan2(tz, tx), side = turn(to, ta) > 0 ? -1 : 1; a = to + side * 1.5; r = 6.6; } }
    else { const n = digs + turnBy, x = goal[0] + Math.cos(n * 2.4) * 0.9, z = goal[1] + Math.sin(n * 2.4) * 0.9; a = Math.atan2(z - p.z, x - p.x); r = Math.max(NEAR, Math.min(FAR, Math.hypot(x - p.x, z - p.z))); }
    let b = 0; if (p.phase === 0 && !press && !slack) { b = ACT; press = 24; if (!(p.load > 0)) { digs++; const k = cellAt(goal[0], goal[1]); if (g.ground.first[k] - g.ground.h[k] > BOTTOM - 8) digs += 3; } slack = Math.round(pace * (0.6 + rnd() * 0.8)); }
    return { go: 0, spin: 0, a, r, b };
  };
}
module.exports = { makeBot, NAMES };
