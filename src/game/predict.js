// Your own machine, moved here and now with the server's own code. When the server's answer arrives it is taken as the truth, the inputs it
// had not seen yet are played again on top, and any difference is smoothed away instead of jumping.
import { newBody, moveBody } from '../../shared/sim.js';
import { tidy, KEYS } from '../../shared/wire.js';
const ALL = [...KEYS, 'phase', 'load', 'held'];
export function makePredictor(ground, at, firstSeq = 0) {
  const p = newBody(0, 0, 0); for (const k of ALL) p[k] = at[k]; let pending = [], seq = firstSeq, o = { ...p }, ex = 0, ez = 0;
  const move = (i) => { const d = moveBody(p, i, ground); if (d === 'dig') p.load = 300; else if (d === 'dump') p.load = 0; return d; }; // the server says exactly how much came out
  const mix = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
  return {
    body: p, pay: 0, truckGold: 0, truckLoad: 0, get seq() { return seq; }, off: 0,
    step(raw) { const i = tidy(raw); o = { ...p }; const did = move(i); pending.push([++seq, i]); if (pending.length > 90) pending.shift(); return { seq, input: i, did }; },
    correct(v) {
      this.pay = v.pay; this.truckGold = v.truckGold; this.truckLoad = v.truckLoad;
      const x = p.x, z = p.z; pending = pending.filter((q) => q[0] > v.ack); for (const k of ALL) p[k] = v[k]; for (const [, i] of pending) move(i);
      const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz); this.off = d; o.x -= dx; o.z -= dz; if (d < 4) { ex += dx; ez += dz; } else ex = ez = 0;
    },
    ease(dt) { const k = Math.exp(-dt * 10); ex *= k; ez *= k; },
    at: (k) => ({ ...p, x: o.x + (p.x - o.x) * k + ex, z: o.z + (p.z - o.z) * k + ez, h: mix(o.h, p.h, k), s: mix(o.s, p.s, k), r: o.r + (p.r - o.r) * k, t: p.phase === o.phase ? o.t + (p.t - o.t) * k : p.t }),
  };
}
