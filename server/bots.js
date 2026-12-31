'use strict';
// House bots keep the site busy. They are labelled, they go for relics, and they can never dig up a box.
const { ACT, SCAN, NEAR, FAR, turn } = require('../shared/sim');
const NAMES = ['Digger Dan', 'Big Bertha', 'Mudflap', 'Spade Ace', 'Claude Hopper', 'Rusty', 'Sir Digsalot', 'Pebbles', 'Gravel Gus', 'Clay', 'Trench Fred', 'Doug Hole'];
function makeBot(rnd = Math.random) {
  let goal = null, side = rnd() < 0.5 ? 1 : -1, tired = 0, tick = 0, press = 0, slack = 0;
  return function think(g, p) {
    tick++; if (press > 0) press--; if (slack > 0) slack--;
    if (!goal || goal.by >= 0 || tired > 26) { tired = 0; const l = g.finds.filter((f) => !f.box && f.by < 0 && !g.finds.some((b) => b.box && b.by < 0 && Math.hypot(b.x - f.x, b.z - f.z) < 6)); goal = l.length ? l.map((f) => [Math.hypot(f.x - p.x, f.z - p.z) * (0.6 + rnd() * 0.8), f]).sort((a, b) => a[0] - b[0])[0][1] : null; }
    if (!goal) return { go: 0, spin: 0, a: p.h, r: 5, b: 0 };
    const dx = goal.x - p.x, dz = goal.z - p.z, d = Math.hypot(dx, dz), to = Math.atan2(dz, dx), off = turn(p.h, to);
    if (d > 6.6 || d < NEAR + 0.4) { const back = d < 6; return { go: back ? -0.6 : Math.abs(off) < 0.5 ? 0.85 : 0, spin: Math.max(-1, Math.min(1, off * 2)), a: p.h, r: 5, b: tick % 420 === 0 ? SCAN : 0 }; }
    const full = p.load > 0, a = full ? to + side * 1.35 : to, r = full ? 6 : Math.max(NEAR, Math.min(FAR, d)); let b = 0;
    if (p.phase === 0 && !press && !slack) { b = ACT; press = 24; if (!full) tired++; slack = 220 + Math.floor(rnd() * 240); } return { go: 0, spin: 0, a, r, b };
  };
}
module.exports = { makeBot, NAMES };
