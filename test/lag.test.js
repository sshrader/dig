'use strict';
// Plays the page's prediction against the server's rules over a pretend line with delay, jitter and out-of-step clocks, while the ground is being
// dug, and measures how far the two ever disagree. Nothing here waits: time is counted, not spent.
const assert = require('node:assert'), S = require('../shared/sim'), W = require('../shared/wire');
(async () => {
  const { makePredictor } = await import('../src/game/predict.js');
  for (const [ping, jitter] of [[40, 5], [120, 25], [250, 60]]) {
    const g = S.newGame('ab'.repeat(32), 'cd'.repeat(32), 1e9), me = S.addPlayer(g), there = S.makeGround(g.land); me.x = me.z = 0; const up = [], down = [], q = []; let pr = null, credit = 8, ack = 0, worst = 0, sum = 0, n = 0, lastUp = 0, lastDown = 0, tServer = 0, tPage = 7, inp = null; const delay = () => ping / 2 + Math.random() * jitter, view = () => W.packMe(g, me, ack);
    pr = makePredictor(there, W.readMe(new DataView(view())));
    for (let t = 0; t < 90000; t++) {
      if (t >= tPage) { tPage += 1000 / 30; if (!inp || Math.random() < 0.05) inp = { go: Math.random() * 2 - 1, spin: Math.random() * 2 - 1, a: Math.random() * 6.28, r: 3 + Math.random() * 5, b: 0 }; inp = { ...inp, b: Math.random() < 0.1 ? 1 : 0 }; const r = pr.step(inp); lastUp = Math.max(lastUp, t + delay()); up.push([lastUp, W.packInput(r.seq, r.input)]); }
      while (up.length && up[0][0] <= t) q.push(W.readInput(new DataView(up.shift()[1])));
      if (t >= tServer) { tServer += 1000 / 30; credit = Math.min(8, credit + 1); for (let i = 0; i < 3 && q.length && credit >= 1; i++) { const x = q.shift(); credit--; ack = x.seq; S.act(g, me, x); if (q.length < 2) break; } const ev = JSON.parse(JSON.stringify(g.ev)); g.ev = []; lastDown = Math.max(lastDown, t + delay()); down.push([lastDown, view(), ev]); }
      while (down.length && down[0][0] <= t) { const [, v, ev] = down.shift(); for (const e of ev) if (e.i) { assert.equal(e.i, there.ops + 1); S.play(there, e); } pr.correct(W.readMe(new DataView(v))); worst = Math.max(worst, pr.off); sum += pr.off; n++; }
    }
    for (const [, , ev] of down) for (const e of ev) if (e.i) S.play(there, e); assert.deepEqual(there.h, g.ground.h, 'both sides have the same ground'); assert.deepEqual(there.loose, g.ground.loose);
    assert.ok(worst < 0.35 && sum / n < 0.01, 'prediction is off by ' + worst + ', usually ' + sum / n); assert.ok(me.scoops > 10); console.log('Ping ' + ping + ' ms, jitter ' + jitter + ' ms: ' + g.ground.ops + ' scoops and dumps, the same ground on both sides. Your machine is at most ' + (worst * 100).toFixed(1) + ' cm from where the server has it, on average ' + ((sum / n) * 100).toFixed(2) + ' cm');
  }
  // Everybody's places survive being packed small.
  const g = S.newGame('12'.repeat(32), '34'.repeat(32), 300); for (let i = 0; i < 24; i++) S.addPlayer(g); g.players[3].load = 310; g.players[3].gold = 12.34; Object.assign(g.players[3].truck, { st: 3, load: 950 }); const v = W.readAll(new DataView(W.packAll(g))); assert.equal(v.folk.length, 24); v.folk.forEach((f, i) => { assert.ok(Math.hypot(f.x - g.players[i].x, f.z - g.players[i].z) < 0.02); }); assert.equal(v.folk[3].load, 310); assert.equal(v.folk[3].gold, 12.34); assert.equal(v.folk[3].truck.st, 3); assert.equal(v.folk[3].truck.load, 1000); v.folk.forEach((f, i) => assert.ok(Math.hypot(f.truck.x - g.players[i].truck.x, f.truck.z - g.players[i].truck.z) < 0.02)); assert.ok(W.packAll(g).byteLength < 620);
})().catch((e) => { console.error(e); process.exit(1); });
