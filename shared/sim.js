'use strict';
// The digging rules, without drawing or network. The ground is a grid of heights in whole centimetres, half a metre apart. Whole
// numbers, so that the server and every page that plays the same scoops in the same order end up with exactly the same ground.
//
// Distances are metres and times are seconds. x goes east, z goes south, and angles turn from x towards z.
const TICK = 30, DT = 1 / TICK, CELL = 0.5, N = 201, HALF = 50, EDGE = 47.5;
const DRIVE = 5.2, TURN = 1.15, SWING = 2.1, SLIDE = 4.6, NEAR = 3.4, FAR = 7.4, BODY = 2.1;
const DIG_TIME = 1.25, DIG_AT = 0.62, DUMP_TIME = 0.85, DUMP_AT = 0.4, SCAN_WAIT = 3;
const ACT = 1, SCAN = 2, SEND = 4, FULL = 480; // buttons; and a full bucket, in cells times centimetres (400 is a cubic metre)
const IDLE = 0, DIGGING = 1, DUMPING = 2, PAY = 110, BOTTOM = 240; // the gravel with gold in it starts PAY cm down and ends on bedrock, at BOTTOM
const CUT = 105, LOOSE = 36; // how much higher than the next cell cut ground and loose spoil can stand before they slide, in cm
const HOLDS = 2400, SPEED = 9, WASH = 150, SLOTS = 28; // a truck takes five buckets; metres a second; what a plant washes in a second; plants round the pit
const WAIT = 0, HAUL = 1, BACK = 2, TIP = 3, COME = 4; // what a truck is doing
const SHARES = [0.5, 0.3, 0.2], LEAST = 1; // how the prize is split, and the ounces somebody needs to win any of it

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
// The gold, in ounces. Only the server has these two lists. tot is what each column of undug ground holds, more of it the nearer to bedrock,
// and mix is what lies in the loose earth on top. It goes wherever the earth goes: none is made and none is lost.
const part = (d) => { const f = Math.max(0, Math.min(1, (d - PAY) / (BOTTOM - PAY))); return f * f; };
const under = (g, k, m) => { const a = g.first[k] - g.h[k] + g.loose[k]; return g.tot[k] * (part(a + m) - part(a)); };
// Ground that stands too steeply slides to the cells below it. box: [i0, j0, i1, j1], grown as the slide spreads.
const AROUND = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.41], [-1, 1, 1.41], [1, -1, 1.41], [-1, -1, 1.41]];
function settle(g, box) {
  const { h, loose } = g; let [i0, j0, i1, j1] = box;
  for (let pass = 0; pass < 60; pass++) {
    let moved = false, a0 = i0, b0 = j0, a1 = i1, b1 = j1;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * N + i; let best = -1, over = 0;
      for (const [x, z, d] of AROUND) { const p = i + x, q = j + z; if (p < 1 || q < 1 || p > N - 2 || q > N - 2) continue; const o = q * N + p, e = h[k] - h[o] - Math.round((loose[k] > 0 ? LOOSE : CUT) * d); if (e > over) { over = e; best = o; } }
      if (best < 0 || over < 2) continue; let m = Math.ceil(over / 2); if (loose[k] > 0) m = Math.min(m, loose[k]); if (g.tot) { let q; if (loose[k] > 0) { q = (g.mix[k] * m) / loose[k]; g.mix[k] -= q; } else q = under(g, k, m); g.mix[best] += q; } if (loose[k] >= m) loose[k] -= m; h[k] -= m; h[best] += m; loose[best] += m; moved = true;
      const p = best % N, q = (best - p) / N; if (p <= a0) a0 = Math.max(1, p - 1); if (p >= a1) a1 = Math.min(N - 2, p + 1); if (q <= b0) b0 = Math.max(1, q - 1); if (q >= b1) b1 = Math.min(N - 2, q + 1);
    }
    [i0, j0, i1, j1] = [a0, b0, a1, b1]; if (!moved) break;
  }
  return [i0, j0, i1, j1];
}
const boxAt = (x, z, r) => { const c = (v) => Math.max(1, Math.min(N - 2, v)); return [c(Math.floor((x - r + HALF) / CELL)), c(Math.floor((z - r + HALF) / CELL)), c(Math.ceil((x + r + HALF) / CELL)), c(Math.ceil((z + r + HALF) / CELL))]; };
// One scoop: a bite 2.3 metres long and 1.5 wide, dragged towards the machine. x and z in cm, a in 256ths of a turn. Returns how much came out,
// the gold in it, and which cells changed.
function scoop(g, xc, zc, a256) {
  const x = xc / 100, z = zc / 100, a = (a256 / 256) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), box = boxAt(x, z, 1.3); let out = 0, gold = 0; g.ops++;
  for (let j = box[1]; j <= box[3]; j++) for (let i = box[0]; i <= box[2]; i++) {
    const dx = i * CELL - HALF - x, dz = j * CELL - HALF - z, u = (dx * c + dz * s) / 1.15, v = (dz * c - dx * s) / 0.76, e = u * u + v * v; if (e >= 1) continue;
    const k = j * N + i, d = Math.min(Math.round(66 * Math.sqrt(1 - e)), g.h[k] - (g.first[k] - BOTTOM), FULL - out); // never more than the bucket holds
    if (d <= 0) continue; if (g.tot) { const l = Math.min(d, g.loose[k]); if (l > 0) { const q = (g.mix[k] * l) / g.loose[k]; g.mix[k] -= q; gold += q; } if (d > l) gold += under(g, k, d - l); } g.h[k] -= d; g.loose[k] = Math.max(0, g.loose[k] - d); out += d;
  }
  return { out, gold, box: settle(g, box) };
}
// Empties a bucket: a heap that slumps to the slope loose earth stands at. Nothing is lost.
function heap(g, xc, zc, amount, gold = 0) {
  const x = xc / 100, z = zc / 100, box = boxAt(x, z, 1.1), l = []; let sum = 0; g.ops++;
  for (let j = box[1]; j <= box[3]; j++) for (let i = box[0]; i <= box[2]; i++) { const w = 1.1 - Math.hypot(i * CELL - HALF - x, j * CELL - HALF - z); if (w > 0) { l.push([j * N + i, w]); sum += w; } }
  let left = amount; for (const [k, w] of l) { const m = Math.floor((amount * w) / sum); g.h[k] += m; g.loose[k] += m; left -= m; if (g.tot) g.mix[k] += (gold * w) / sum; } if (l.length) { const k = l[l.length >> 1][0]; g.h[k] += left; g.loose[k] += left; } return { box: settle(g, box) };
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

/* ---------- where the gold is ---------- */
// Three old stream beds wind across the site, each with rich and poor stretches. They are worked out from the secret seed alone, so once that is
// published after the round anybody can check that the gold was where it should be.
function lodes(secret) {
  const r = makeRng(secret); return [0, 1, 2].map((n) => {
    const flat = (n + (r() < 0.5 ? 1 : 0)) % 2, off = (n - 1) * 27 + (r() - 0.5) * 14, waves = [[5 + r() * 6, 0.05 + r() * 0.03, r() * 6.28], [2 + r() * 3, 0.13 + r() * 0.06, r() * 6.28]], rich = [[0.09 + r() * 0.05, r() * 6.28], [0.23 + r() * 0.1, r() * 6.28]], pts = [];
    for (let t = -50; t <= 50; t += 1) { const v = off + waves.reduce((a, [m, f, p]) => a + Math.sin(t * f + p) * m, 0), w = 0.5 + 0.5 * Math.sin(t * rich[0][0] + rich[0][1]) * Math.sin(t * rich[1][0] + rich[1][1]); pts.push(flat ? [t, v, w] : [v, t, w]); } return pts;
  });
}
function salt(g, secret) {
  const l = lodes(secret); g.tot = new Float32Array(N * N); g.mix = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = i * CELL - HALF, z = j * CELL - HALF; let v = 0.004; for (const pts of l) { let d = 1e9, w = 0; for (const p of pts) { const e = (p[0] - x) ** 2 + (p[1] - z) ** 2; if (e < d) { d = e; w = p[2]; } } v += Math.exp(-d / 18) * (0.1 + 0.75 * w * w) + Math.exp(-d / 150) * 0.045; } g.tot[j * N + i] = v; }
  return g;
}
// A test of the ground at one spot: how many ounces a truck of its gravel would give, counting only what is still there.
function test(g, x, z) {
  const box = boxAt(x, z, 1.6); let s = 0, n = 0; for (let j = box[1]; j <= box[3]; j++) for (let i = box[0]; i <= box[2]; i++) { if (Math.hypot(i * CELL - HALF - x, j * CELL - HALF - z) > 1.6) continue; const k = j * N + i; s += under(g, k, BOTTOM) + g.mix[k]; n++; }
  return n ? Math.round(((s / n) * HOLDS * 10) / (BOTTOM - PAY)) / 10 : 0;
}

/* ---------- wash plants and trucks ---------- */
const ALONG = [0, -39, 39, -13, 13, -26, 26];
// Where plant n stands, just outside the diggable ground: its middle, the way out of the pit, the hopper, and where a truck stops and backs up to.
function plantAt(n) {
  const k = ((n % SLOTS) + SLOTS) % SLOTS, a = (k % 4) * (Math.PI / 2), c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a)), u = ALONG[k >> 2], at = (out, side) => [c * (52 + out) - s * (u + side), s * (52 + out) + c * (u + side)];
  return { a, mid: at(0, 0), hopper: at(0.8, -3.5), dock: at(-3.4, -3.5), turn: at(-8.5, -3.5), start: at(-12, 3) };
}
const level = (g, x, z) => heightAt(g, x, z);
// The best place beside a machine for its truck: flat, not where the bucket is working, and not far to go.
function parkBy(g, p) {
  let best = null, least = 1e9; const y = level(g.ground, p.x, p.z), w = p.truck;
  for (const da of [1.57, -1.57, 2.3, -2.3, 0.95, -0.95, 3.14]) { const a = p.h + da, x = p.x + Math.cos(a) * 6.1, z = p.z + Math.sin(a) * 6.1; if (Math.abs(x) > 48 || Math.abs(z) > 48) continue; let cost = Math.hypot(x - w.x, z - w.z) * 0.06 + Math.max(0, 1.1 - Math.abs(turn(p.s, a))) * 1.6; for (const [u, v] of [[0, 0], [2, 0], [-2, 0], [0, 1.4], [0, -1.4]]) cost += Math.abs(level(g.ground, x + u, z + v) - y) * 1.1; for (const o of g.players) if (o !== p && !o.off && (Math.hypot(o.x - x, o.z - z) < 4.5 || Math.hypot(o.truck.x - x, o.truck.z - z) < 4.5)) cost += 3; if (cost < least) { least = cost; best = [x, z]; } }
  return best || [w.x, w.z];
}
// Drives towards a place, steering round holes, heaps and machines. A truck can always climb through if there is no way round, slowly.
function steer(g, p, to, speed) {
  const w = p.truck, dx = to[0] - w.x, dz = to[1] - w.z, d = Math.hypot(dx, dz), aim = Math.atan2(dz, dx); let best = aim, least = 1e9; const y = level(g.ground, w.x, w.z);
  for (const da of [0, 0.35, -0.35, 0.75, -0.75, 1.2, -1.2, 1.7, -1.7]) { const a = aim + da; let cost = Math.abs(da) * 0.9 + Math.abs(turn(w.h, a)) * 0.25; for (const m of [2.6, 5.2]) { if (m > d + 1.5) break; const x = w.x + Math.cos(a) * m, z = w.z + Math.sin(a) * m; cost += Math.min(3, Math.abs(level(g.ground, x, z) - y) * 2.2); if (Math.abs(x) > 50 || Math.abs(z) > 50) cost += 4; for (const o of g.players) if (!o.off && Math.hypot(o.x - x, o.z - z) < 3.8) cost += 2.5; } if (cost < least) { least = cost; best = a; } }
  const off = turn(w.h, w.lost > 5 ? aim : best); w.h += Math.max(-1.9 * DT, Math.min(1.9 * DT, off)); const c = Math.cos(w.h), s = Math.sin(w.h), up = Math.abs(level(g.ground, w.x + c * 2, w.z + s * 2) - level(g.ground, w.x - c * 2, w.z - s * 2)) / 4, want = Math.min(speed, 1.2 + d * 1.3) * (Math.abs(off) > 0.7 ? 0.35 : 1) * Math.max(0.3, 1 - up * 1.1);
  w.v += Math.max(-10 * DT, Math.min(6 * DT, want - w.v)); w.x += c * w.v * DT; w.z += s * w.v * DT; if (d < w.near - 0.4) { w.near = d; w.lost = 0; } else w.lost += DT; return d;
}
const go = (w, st) => { w.st = st; w.t = 0; w.lost = 0; w.near = 1e9; w.to = null; };
function drive(g, p) {
  const w = p.truck, plant = plantAt(p.slot); w.t += DT;
  if (w.st === WAIT) { w.v = 0; if (w.load >= HOLDS - 150) { if (w.t > 0.7) go(w, HAUL); } else if (Math.hypot(w.x - p.x, w.z - p.z) > 9.5) go(w, COME); }
  else if (w.st === HAUL) { if (steer(g, p, plant.turn, SPEED * 0.9) < 1.6) go(w, BACK); }
  else if (w.st === BACK) { const off = turn(w.h, plant.a + Math.PI); w.h += Math.max(-1.9 * DT, Math.min(1.9 * DT, off)); const dx = plant.dock[0] - w.x, dz = plant.dock[1] - w.z, d = Math.hypot(dx, dz); if (Math.abs(off) < 0.3) { const m = Math.min(d, 3.4 * DT); w.v = -3.4; if (d > 0.01) { w.x += (dx / d) * m; w.z += (dz / d) * m; } } else w.v = 0; if (d < 0.1 && Math.abs(off) < 0.05) go(w, TIP); }
  else if (w.st === TIP) { w.v = 0; if (w.t >= 1.3 && w.load > 0) { p.hop += w.load; p.hopGold += w.gold; p.trucks++; g.ev.push({ k: 'tip', p: p.id, v: w.load }); w.load = 0; w.gold = 0; } if (w.t >= 2.4) go(w, COME); }
  else { if (!w.to || w.t > 1) { w.to = parkBy(g, p); w.t = 0; } if (steer(g, p, w.to, SPEED) < 1 && Math.abs(w.v) < 3) go(w, WAIT); }
}

/* ---------- a round ---------- */
function newGame(landSeed, secret, seconds) { return { land: landSeed, secret, seconds, ground: salt(makeGround(landSeed), secret), t: 0, ticks: 0, players: [], ev: [] }; }
// Everybody starts in front of their own plant, facing the pit, with a truck beside them.
function addPlayer(g) {
  const id = g.players.length, slot = id % SLOTS, q = plantAt(slot), [x, z] = q.start, h = q.a + Math.PI, p = { ...newBody(x, z, h), id, slot, off: false, wait: 0, scans: 0, scoops: 0, moved: 0, trucks: 0, pay: 0, gold: 0, hop: 0, hopGold: 0, scanHeld: 0, sendHeld: 0 };
  p.truck = { x: x + Math.cos(h - 1.57) * 6.1, z: z + Math.sin(h - 1.57) * 6.1, h, v: 0, st: WAIT, t: 0, load: 0, gold: 0, lost: 0, near: 1e9, to: null }; g.players.push(p); return p;
}
const weigh = (p) => p.gold + p.hopGold; // whatever has reached the plant counts, washed or not
function act(g, p, inp) {
  const done = moveBody(p, inp, g.ground), w = p.truck; p.wait = Math.max(0, p.wait - DT); const [bx, bz] = bucketAt(p), x = Math.round(bx * 100), z = Math.round(bz * 100);
  const scan = inp.b & SCAN && !p.scanHeld; p.scanHeld = inp.b & SCAN ? 1 : 0; if (scan && p.wait < 1e-4) { p.wait = SCAN_WAIT; p.scans++; g.ev.push({ k: 'scan', p: p.id, x: bx, z: bz }, { k: 'echo', to: p.id, x: bx, z: bz, v: test(g.ground, bx, bz) }); }
  // Send the truck off as it is, or if it is empty, call it closer.
  const send = inp.b & SEND && !p.sendHeld; p.sendHeld = inp.b & SEND ? 1 : 0; if (send) { if (w.st === WAIT) go(w, w.load > 0 ? HAUL : COME); else if (w.st === COME && w.load > 0) go(w, HAUL); }
  if (!done) return;
  if (done === 'dump') {
    const v = p.load, gold = p.pay, q = plantAt(p.slot).hopper; p.load = 0; p.pay = 0;
    if (w.st === WAIT && w.load < HOLDS - 150 && Math.hypot(w.x - bx, w.z - bz) < 2.7) { w.load += v; w.gold += gold; w.t = 0; g.ev.push({ k: 'load', p: p.id, x: bx, z: bz, v }); return; }
    if (Math.hypot(q[0] - bx, q[1] - bz) < 2.3) { p.hop += v; p.hopGold += gold; g.ev.push({ k: 'load', p: p.id, x: bx, z: bz, v }); return; }
    heap(g.ground, x, z, v, gold); g.ev.push({ k: 'dump', i: g.ground.ops, p: p.id, x, z, v }); return;
  }
  const a = ((Math.round((p.s / (Math.PI * 2)) * 256) % 256) + 256) % 256, r = scoop(g.ground, x, z, a); p.load = r.out; p.pay = r.gold; p.scoops++; p.moved += p.load; g.ev.push({ k: 'dig', i: g.ground.ops, p: p.id, x, z, a });
}
const BLANK = { go: 0, spin: 0, a: 0, r: 5, b: 0 };
function advance(g) {
  g.ticks++; g.t = g.ticks * DT; const on = g.players.filter((p) => !p.off);
  for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) { const a = on[i], b = on[j], dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz); if (d >= BODY * 2) continue; const m = (BODY * 2 - d) / 2, c = d > 0.01 ? dx / d : 1, s = d > 0.01 ? dz / d : 0; a.x -= c * m; a.z -= s * m; b.x += c * m; b.z += s * m; for (const p of [a, b]) { p.x = Math.max(-EDGE, Math.min(EDGE, p.x)); p.z = Math.max(-EDGE, Math.min(EDGE, p.z)); } }
  for (const p of g.players) {
    // The plant runs whatever is in its hopper.
    if (p.hop > 0) { const m = Math.min(p.hop, WASH * DT), q = (p.hopGold * m) / p.hop; p.hop -= m; p.hopGold -= q; p.gold += q; if (p.hop < 0.01) { p.gold += p.hopGold; p.hop = p.hopGold = 0; } }
    if (p.off) continue; drive(g, p); const w = p.truck; for (const o of on) { const dx = w.x - o.x, dz = w.z - o.z, d = Math.hypot(dx, dz); if (d < 3.7 && d > 0.01) { w.x += (dx / d) * (3.7 - d) * 0.3; w.z += (dz / d) * (3.7 - d) * 0.3; } }
  }
}
const over = (g) => g.t >= g.seconds;

module.exports = { TICK, DT, CELL, N, HALF, EDGE, NEAR, FAR, BODY, DIG_TIME, DIG_AT, DUMP_TIME, DUMP_AT, SCAN_WAIT, ACT, SCAN, SEND, FULL, PAY, BOTTOM, HOLDS, SLOTS, WAIT, HAUL, BACK, TIP, COME, SHARES, LEAST, IDLE, DIGGING, DUMPING, BLANK, makeRng, makeGround, heightAt, cellAt, scoop, heap, play, turn, newBody, moveBody, bucketAt, lodes, salt, test, plantAt, newGame, addPlayer, weigh, act, advance, over };
