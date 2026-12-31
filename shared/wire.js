'use strict';
// What travels during a round, packed small. Shared by both sides so they cannot disagree.
const TAU = Math.PI * 2, wrap = (a) => ((a % TAU) + TAU) % TAU, u16 = (a) => Math.floor((wrap(a) / TAU) * 65536) % 65536, clamp = (v) => Math.max(-1, Math.min(1, v));
// The page rounds its own inputs the same way before using them, so its prediction starts from exactly what the server will see.
const tidy = (i) => ({ go: Math.round(clamp(i.go) * 100) / 100, spin: Math.round(clamp(i.spin) * 100) / 100, a: (u16(i.a) / 65536) * TAU, r: Math.round(Math.max(0, Math.min(10, i.r)) * 25) / 25, b: i.b & 3 });
function packInput(seq, i) { const v = new DataView(new ArrayBuffer(10)); v.setUint32(0, seq); v.setInt8(4, Math.round(i.go * 100)); v.setInt8(5, Math.round(i.spin * 100)); v.setUint16(6, Math.round((i.a / TAU) * 65536) % 65536); v.setUint8(8, Math.round(i.r * 25)); v.setUint8(9, i.b); return v.buffer; }
function readInput(v) { return v.byteLength === 10 ? { seq: v.getUint32(0), go: clamp(v.getInt8(4) / 100), spin: clamp(v.getInt8(5) / 100), a: (v.getUint16(6) / 65536) * TAU, r: v.getUint8(8) / 25, b: v.getUint8(9) & 3 } : null; }
const EACH = 15, ME = 50;
// Type 1: every machine on the site, the same for everybody. There is nothing secret about where a digger is.
function packAll(g) {
  const l = g.players.filter((p) => !p.off), v = new DataView(new ArrayBuffer(8 + l.length * EACH)); v.setUint8(0, 1); v.setUint32(1, g.ticks); v.setUint16(5, Math.max(0, Math.ceil(g.seconds - g.t))); v.setUint8(7, l.length); let o = 8;
  for (const p of l) { v.setUint8(o, p.id); v.setInt16(o + 1, Math.round(p.x * 100)); v.setInt16(o + 3, Math.round(p.z * 100)); v.setUint16(o + 5, u16(p.h)); v.setUint16(o + 7, u16(p.s)); v.setUint8(o + 9, Math.round(p.r * 25)); v.setUint8(o + 10, p.phase); v.setUint8(o + 11, Math.round(Math.max(0, p.t) * 100)); v.setUint8(o + 12, Math.round(p.load / 2)); v.setInt16(o + 13, Math.round(p.v * 100)); o += EACH; } return v.buffer;
}
function readAll(v) { const n = v.getUint8(7), r = { tick: v.getUint32(1), left: v.getUint16(5), folk: [] }; for (let i = 0, o = 8; i < n; i++, o += EACH) r.folk.push({ id: v.getUint8(o), x: v.getInt16(o + 1) / 100, z: v.getInt16(o + 3) / 100, h: (v.getUint16(o + 5) / 65536) * TAU, s: (v.getUint16(o + 7) / 65536) * TAU, r: v.getUint8(o + 9) / 25, phase: v.getUint8(o + 10), t: v.getUint8(o + 11) / 100, load: v.getUint8(o + 12) * 2, v: v.getInt16(o + 13) / 100 }); return r; }
// Type 2: your own machine, exactly, and the last of your inputs that has been played.
const KEYS = ['x', 'z', 'h', 's', 'r', 'v', 't', 'wait'];
function packMe(g, p, ack) { const v = new DataView(new ArrayBuffer(ME)); v.setUint8(0, 2); v.setUint32(1, g.ticks); v.setUint32(5, ack); v.setUint8(9, p.id); v.setUint8(10, p.phase); v.setUint16(11, p.load); v.setUint8(13, p.held); KEYS.forEach((k, i) => v.setFloat32(14 + i * 4, p[k])); return v.buffer; }
function readMe(v) { const r = { tick: v.getUint32(1), ack: v.getUint32(5), id: v.getUint8(9), phase: v.getUint8(10), load: v.getUint16(11), held: v.getUint8(13) }; KEYS.forEach((k, i) => { r[k] = v.getFloat32(14 + i * 4); }); return r; }
module.exports = { KEYS, tidy, packInput, readInput, packAll, readAll, packMe, readMe };
