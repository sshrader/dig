'use strict';
// The digging rules, without drawing or network. The ground is a grid of heights in whole centimetres, half a metre apart. Whole
// numbers, so that the server and every page that plays the same scoops in the same order end up with exactly the same ground.
//
// Distances are metres and times are seconds. x goes east, z goes south, and angles turn from x towards z.
const TICK = 30, DT = 1 / TICK, CELL = 0.5, N = 201, HALF = 50, EDGE = 47.5;
const DRIVE = 5.2, TURN = 1.15, SWING = 2.1, SLIDE = 4.6, NEAR = 3.4, FAR = 7.4, BODY = 2.1;
const DIG_TIME = 1.25, DIG_AT = 0.62, DUMP_TIME = 0.85, DUMP_AT = 0.4, SCAN_WAIT = 3.5, SCAN_RANGE = 20;
const ACT = 1, SCAN = 2, FULL = 480; // buttons; and a full bucket, in cells times centimetres (400 is a cubic metre)
const IDLE = 0, DIGGING = 1, DUMPING = 2, BOTTOM = 420;
const CUT = 105, LOOSE = 36; // how much higher than the next cell cut ground and loose spoil can stand before they slide, in cm
const RELICS = [['Old boot', 5], ['Clay pot', 15], ['Horseshoe', 10], ['Dinosaur bone', 40], ['Ammonite', 25], ['Milk churn', 10], ['Ship\u2019s bell', 30], ['Garden gnome', 20]];
const BOXES = [['Safe', 0.5], ['Strongbox', 0.3], ['Cash tin', 0.2]]; // and the share of the round's prize in each

function makeRng(hex) { // sfc32
  let [a, b, c, d] = [0, 8, 16, 24].map((i) => parseInt(hex.slice(i, i + 8), 16) | 0);
  const next = () => { const t = (((a + b) | 0) + d) | 0; d = (d + 1) | 0; a = b ^ (b >>> 9); b = (c + (c << 3)) | 0; c = (c << 21) | (c >>> 11); c = (c + t) | 0; return (t >>> 0) / 4294967296; };
  for (let i = 0; i < 15; i++) next(); return next;
}

/* ---------- the ground ---------- */
function makeGround(landSeed) {
  const r = makeRng(landSeed), w = Array.from({ length: 5 }, (_, i) => [0.03 + r() * 0.05 + i * 0.02, 0.03 + r() * 0.05 + i * 0.02, r() * 6.28, r() * 6.28, 34 / (1 + i * 0.9)]), first = new Int16Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = i * CELL - HALF, z = j * CELL - HALF; let y = 0; for (const [a, b, p, q, m] of w) y += Math.sin(x * a + p) * Math.cos(z * b + q) * m; first[j * N + i] = Math.round(y); }
  return { h: first.slice(), first, loose: new Uint16Array(N * N), ops: 0 };
}
const cellAt = (x, z) => Math.max(0, Math.min(N - 1, Math.round((z + HALF) / CELL))) * N + Math.max(0, Math.min(N - 1, Math.round((x + HALF) / CELL)));
function heightAt(g, x, z) { // metres
  const a = Math.max(0, Math.min(N - 1.001, (x + HALF) / CELL)), b = Math.max(0, Math.min(N - 1.001, (z + HALF) / CELL)), i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j, k = j * N + i, h = g.h;
  return ((h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + N] * (1 - u) + h[k + N + 1] * u) * v) / 100;
}
// Ground that stands too steeply slides to the cells below it. box: [i0, j0, i1, j1], grown as the slide spreads.
const AROUND = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.41], [-1, 1, 1.41], [1, -1, 1.41], [-1, -1, 1.41]];
function settle(g, box) {
  const { h, loose } = g; let [i0, j0, i1, j1] = box;
  for (let pass = 0; pass < 60; pass++) {
    let moved = false, a0 = i0, b0 = j0, a1 = i1, b1 = j1;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * N + i; let best = -1, over = 0;
      for (const [x, z, d] of AROUND) { const p = i + x, q = j + z; if (p < 1 || q < 1 || p > N - 2 || q > N - 2) continue; const o = q * N + p, e = h[k] - h[o] - Math.round((loose[k] > 0 ? LOOSE : CUT) * d); if (e > over) { over = e; best = o; } }
      if (best < 0 || over < 2) continue; let m = Math.ceil(over / 2); if (loose[k] > 0) m = Math.min(m, loose[k]); if (loose[k] >= m) loose[k] -= m; h[k] -= m; h[best] += m; loose[best] += m; moved = true;
      const p = best % N, q = (best - p) / N; if (p <= a0) a0 = Math.max(1, p - 1); if (p >= a1) a1 = Math.min(N - 2, p + 1); if (q <= b0) b0 = Math.max(1, q - 1); if (q >= b1) b1 = Math.min(N - 2, q + 1);
    }
    [i0, j0, i1, j1] = [a0, b0, a1, b1]; if (!moved) break;
  }
  return [i0, j0, i1, j1];
}
const boxAt = (x, z, r) => { const c = (v) => Math.max(1, Math.min(N - 2, v)); return [c(Math.floor((x - r + HALF) / CELL)), c(Math.floor((z - r + HALF) / CELL)), c(Math.ceil((x + r + HALF) / CELL)), c(Math.ceil((z + r + HALF) / CELL))]; };
// One scoop: a bite 2.3 metres long and 1.5 wide, dragged towards the machine. x and z in cm, a in 256ths of a turn. Returns how much came out
// and which cells changed.
function scoop(g, xc, zc, a256) {
  const x = xc / 100, z = zc / 100, a = (a256 / 256) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), box = boxAt(x, z, 1.3); let out = 0; g.ops++;
  for (let j = box[1]; j <= box[3]; j++) for (let i = box[0]; i <= box[2]; i++) {
    const dx = i * CELL - HALF - x, dz = j * CELL - HALF - z, u = (dx * c + dz * s) / 1.15, v = (dz * c - dx * s) / 0.76, e = u * u + v * v; if (e >= 1) continue;
    const k = j * N + i, d = Math.min(Math.round(66 * Math.sqrt(1 - e)), g.h[k] - (g.first[k] - BOTTOM), FULL - out); // never more than the bucket holds
    if (d <= 0) continue; g.h[k] -= d; g.loose[k] = Math.max(0, g.loose[k] - d); out += d;
  }
  return { out, box: settle(g, box) };
}
// Empties a bucket: a heap that slumps to the slope loose earth stands at. Nothing is lost.
function heap(g, xc, zc, amount) {
  const x = xc / 100, z = zc / 100, box = boxAt(x, z, 1.1), l = []; let sum = 0; g.ops++;
  for (let j = box[1]; j <= box[3]; j++) for (let i = box[0]; i <= box[2]; i++) { const w = 1.1 - Math.hypot(i * CELL - HALF - x, j * CELL - HALF - z); if (w > 0) { l.push([j * N + i, w]); sum += w; } }
  let left = amount; for (const [k, w] of l) { const m = Math.floor((amount * w) / sum); g.h[k] += m; g.loose[k] += m; left -= m; } if (l.length) { const k = l[l.length >> 1][0]; g.h[k] += left; g.loose[k] += left; } return { box: settle(g, box) };
}
const play = (g, op) => (op.k === 'dig' ? scoop(g, op.x, op.z, op.a) : heap(g, op.x, op.z, op.v));

/* ---------- a machine ---------- */
const turn = (from, to) => { let d = (to - from) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const newBody = (x, z, h) => ({ x, z, h, s: h, r: 5, v: 0, phase: IDLE, t: 0, load: 0, held: 0 });
// One input: { go, spin } from -1 to 1 for the tracks, a and r for where the bucket should be, b the buttons. s is where the cab points in the world.
// Returns 'dig' or 'dump' at the moment the bucket bites or tips.
function moveBody(p, inp, g) {
  let done = null; const press = inp.b & ACT && !p.held; p.held = inp.b & ACT ? 1 : 0;
  if (p.phase === IDLE) {
    const want = inp.go * DRIVE; p.v += Math.max(-9 * DT, Math.min(9 * DT, want - p.v)); const w = inp.spin * TURN * DT; p.h += w; p.s += w; // the cab comes round with the tracks
    if (Math.abs(p.v) > 0.01) { const c = Math.cos(p.h), s = Math.sin(p.h), dir = Math.sign(p.v), up = (heightAt(g, p.x + c * dir * 1.7, p.z + s * dir * 1.7) - heightAt(g, p.x - c * dir * 1.7, p.z - s * dir * 1.7)) / 3.4, k = Math.max(0.22, Math.min(1.12, 1 - up * 1.15)), m = p.v * k * DT; p.x = Math.max(-EDGE, Math.min(EDGE, p.x + c * m)); p.z = Math.max(-EDGE, Math.min(EDGE, p.z + s * m)); }
    const d = turn(p.s, inp.a), e = Math.max(NEAR, Math.min(FAR, inp.r)) - p.r; p.s += Math.max(-SWING * DT, Math.min(SWING * DT, d)); p.r += Math.max(-SLIDE * DT, Math.min(SLIDE * DT, e));
    // A press before the arm has got there waits for it.
    if (press) p.t = -1.6; if (p.t < 0) { p.t = Math.min(0, p.t + DT); if (Math.abs(d) < 0.09 && Math.abs(e) < 0.3) { p.phase = p.load > 0 ? DUMPING : DIGGING; p.t = 0; p.v = 0; } }
  } else {
    const at = p.phase === DIGGING ? DIG_AT : DUMP_AT, was = p.t; p.t += DT; if (was < at && p.t >= at) done = p.phase === DIGGING ? 'dig' : 'dump'; if (p.t >= (p.phase === DIGGING ? DIG_TIME : DUMP_TIME)) { p.phase = IDLE; p.t = 0; }
  }
  return done;
}
const bucketAt = (p) => [p.x + Math.cos(p.s) * p.r, p.z + Math.sin(p.s) * p.r];

/* ---------- what is buried ---------- */
// Worked out from the secret seed alone, so once that is published after the round anybody can check the boxes were where they should be.
function bury(secret, landSeed) {
  const r = makeRng(secret), g = makeGround(landSeed), out = [], put = (kind, box, gap, lo, hi) => {
    for (let k = 0; k < 400; k++) { const x = Math.round((r() - 0.5) * 2 * 42 * 100) / 100, z = Math.round((r() - 0.5) * 2 * 42 * 100) / 100, deep = Math.round(lo + r() * (hi - lo)); if (k < 399 && out.some((o) => Math.hypot(o.x - x, o.z - z) < (o.box && box ? gap : 4))) continue; out.push({ id: out.length, kind, box, x, z, deep, top: g.first[cellAt(x, z)] - deep, by: -1 }); return; }
  };
  for (let i = 0; i < BOXES.length; i++) put(i, true, 24, 160, 280); for (let i = 0; i < 26; i++) put(Math.floor(r() * RELICS.length), false, 4, 45, 150); return out;
}
// How strongly the scanner answers at a place, 0 to 100. A little off, but always by the same amount in the same spot, so asking again there is no help.
function echo(finds, secret, x, z) {
  let d = 99; for (const f of finds) if (f.box && f.by < 0) d = Math.min(d, Math.hypot(f.x - x, f.z - z)); if (d >= SCAN_RANGE) return 0;
  let n = parseInt(secret.slice(32, 40), 16) ^ Math.imul(Math.floor(x / 2) + 99, 73856093) ^ Math.imul(Math.floor(z / 2) + 99, 19349663); n = Math.imul(n ^ (n >>> 13), 1274126177); const off = (((n ^ (n >>> 16)) >>> 0) / 4294967296 - 0.5) * 9;
  return Math.max(1, Math.min(100, Math.round(100 * (1 - d / SCAN_RANGE) + off * Math.min(1, d / 4))));
}

/* ---------- a round ---------- */
function newGame(landSeed, secret, seconds) { return { land: landSeed, secret, seconds, ground: makeGround(landSeed), finds: bury(secret, landSeed), t: 0, ticks: 0, players: [], ev: [], hinted: false }; }
// Everybody starts near the fence, facing the middle.
function addPlayer(g) {
  const id = g.players.length; let best = [0, 0], far = -1; for (let k = 0; k < 32; k++) { const a = (k / 32) * Math.PI * 2 + id * 0.05, x = Math.cos(a) * 41, z = Math.sin(a) * 41, d = g.players.reduce((m, p) => (p.off ? m : Math.min(m, Math.hypot(p.x - x, p.z - z))), 99); if (d > far + 0.01) { far = d; best = [x, z]; } }
  const p = { ...newBody(best[0], best[1], Math.atan2(-best[1], -best[0])), id, off: false, wait: 0, scans: 0, scoops: 0, moved: 0, points: 0, finds: 0, boxes: 0, scanHeld: 0, near: 0 }; g.players.push(p); return p;
}
function act(g, p, inp) {
  const done = moveBody(p, inp, g.ground); p.wait = Math.max(0, p.wait - DT);
  const scan = inp.b & SCAN && !p.scanHeld; p.scanHeld = inp.b & SCAN ? 1 : 0; if (scan && p.wait < 1e-4) { p.wait = SCAN_WAIT; p.scans++; g.ev.push({ k: 'scan', p: p.id, x: p.x, z: p.z }, { k: 'echo', to: p.id, x: p.x, z: p.z, v: echo(g.finds, g.secret, p.x, p.z) }); }
  if (!done) return; const [bx, bz] = bucketAt(p), x = Math.round(bx * 100), z = Math.round(bz * 100);
  if (done === 'dump') { const v = p.load; p.load = 0; heap(g.ground, x, z, v); g.ev.push({ k: 'dump', i: g.ground.ops, p: p.id, x, z, v }); return; }
  const a = ((Math.round((p.s / (Math.PI * 2)) * 256) % 256) + 256) % 256, r = scoop(g.ground, x, z, a); p.load = r.out; p.scoops++; p.moved += p.load; g.ev.push({ k: 'dig', i: g.ground.ops, p: p.id, x, z, a });
  // The scoop that uncovers something wins it.
  for (const f of g.finds) if (f.by < 0 && Math.abs(f.x - bx) < 1.6 && Math.abs(f.z - bz) < 1.6 && g.ground.h[cellAt(f.x, f.z)] <= f.top) { if (f.box && p.bot) continue; f.by = p.id; f.at = g.t; if (f.box) p.boxes++; else { p.finds++; p.points += RELICS[f.kind][1]; } g.ev.push({ k: 'find', id: f.id, p: p.id, box: f.box, kind: f.kind, x: f.x, z: f.z, y: f.top }); }
}
const BLANK = { go: 0, spin: 0, a: 0, r: 5, b: 0 };
function advance(g) {
  g.ticks++; g.t = g.ticks * DT; const on = g.players.filter((p) => !p.off);
  for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) { const a = on[i], b = on[j], dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz); if (d >= BODY * 2) continue; const m = (BODY * 2 - d) / 2, c = d > 0.01 ? dx / d : 1, s = d > 0.01 ? dz / d : 0; a.x -= c * m; a.z -= s * m; b.x += c * m; b.z += s * m; for (const p of [a, b]) { p.x = Math.max(-EDGE, Math.min(EDGE, p.x)); p.z = Math.max(-EDGE, Math.min(EDGE, p.z)); } }
  // For the last minute and a half everybody is shown roughly where to look.
  if (!g.hinted && g.seconds - g.t <= 90) { g.hinted = true; const r = makeRng(g.secret.slice(16) + g.secret.slice(0, 16)); g.hints = g.finds.filter((f) => f.box && f.by < 0).map((f) => { const a = r() * 6.28, d = r() * 6; return { id: f.id, x: Math.round((f.x + Math.cos(a) * d) * 10) / 10, z: Math.round((f.z + Math.sin(a) * d) * 10) / 10, r: 9 }; }); g.ev.push({ k: 'hint', list: g.hints }); }
}
const over = (g) => g.t >= g.seconds || g.finds.every((f) => !f.box || f.by >= 0);

module.exports = { TICK, DT, CELL, N, HALF, EDGE, NEAR, FAR, BODY, DIG_TIME, DIG_AT, DUMP_TIME, DUMP_AT, SCAN_WAIT, SCAN_RANGE, ACT, SCAN, FULL, IDLE, DIGGING, DUMPING, RELICS, BOXES, BLANK, makeRng, makeGround, heightAt, cellAt, scoop, heap, play, turn, newBody, moveBody, bucketAt, bury, echo, newGame, addPlayer, act, advance, over };
