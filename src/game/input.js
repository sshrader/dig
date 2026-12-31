// Keyboard and mouse, or two thumbs. Gives { go, spin, a, r, b } whenever it is asked: how to drive, and where the bucket should be.
import { ACT, SCAN, NEAR, FAR, IDLE } from '../../shared/sim.js';
import { $ } from '../ui.js';
export function makeInput(canvas, scene, live) {
  const keys = new Set(), at = { x: innerWidth / 2, y: innerHeight / 2 }, L = { id: null, x: 0, y: 0 }, A = { id: null, x: 0, y: 0 }; let look = 0, zoom = 1, turning = null, touched = false, want = 0, scan = 0, side = 0, reach = 5.4, aim = { a: 0, r: 5 };
  const typing = (e) => /INPUT|TEXTAREA|SELECT/.test(e.target.tagName), used = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyE', 'KeyF']);
  const press = () => { want = performance.now() + 700; }, ping = () => { scan = performance.now() + 250; };
  addEventListener('keydown', (e) => { if (typing(e) || e.ctrlKey || e.metaKey || e.altKey || !used.has(e.code)) return; if (live()) { e.preventDefault(); if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); if (!e.repeat) { if (e.code === 'Space') press(); if (e.code === 'KeyE' || e.code === 'KeyF') ping(); } } keys.add(e.code); }); addEventListener('keyup', (e) => keys.delete(e.code)); addEventListener('blur', () => keys.clear());
  addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse') return; if (turning !== null) { look += (e.clientX - turning) * 0.006; turning = e.clientX; } at.x = e.clientX; at.y = e.clientY; }); canvas.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse' || !live()) return; at.x = e.clientX; at.y = e.clientY; if (e.button === 0) press(); else turning = e.clientX; }); addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse' && e.button) turning = null; }); canvas.addEventListener('contextmenu', (e) => e.preventDefault()); canvas.addEventListener('wheel', (e) => { if (live()) { e.preventDefault(); zoom = Math.max(0.65, Math.min(1.7, zoom * (1 + e.deltaY * 0.0009))); } }, { passive: false });
  // Thumbs: wherever the left one lands is the middle of the driving stick. The right one pushes the bucket around.
  const REACH = 52, sides = [[L, $('stickL')], [A, $('stickR')]], place = (el, s) => { el.style.transform = 'translate(' + (s.ox || 0) + 'px,' + (s.oy || 0) + 'px)'; el.firstElementChild.style.transform = 'translate(' + s.x * REACH + 'px,' + s.y * REACH + 'px)'; };
  canvas.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') return; if (!touched) { touched = true; document.body.classList.add('touch'); } const [s, el] = sides[e.clientX < innerWidth / 2 ? 0 : 1]; if (s.id !== null || !live()) return; e.preventDefault(); s.id = e.pointerId; const r = el.parentElement.getBoundingClientRect(), hx = r.left + el.offsetLeft + el.offsetWidth / 2, hy = r.top + el.offsetTop + el.offsetHeight / 2; s.sx = e.clientX; s.sy = e.clientY; s.ox = e.clientX - hx; s.oy = e.clientY - hy; s.x = s.y = 0; el.classList.add('held'); place(el, s); });
  addEventListener('pointermove', (e) => { for (const [s, el] of sides) if (s.id === e.pointerId) { let x = (e.clientX - s.sx) / REACH, y = (e.clientY - s.sy) / REACH; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } s.x = x; s.y = y; place(el, s); } }); const lift = (e) => { for (const [s, el] of sides) if (s.id === e.pointerId) { s.id = null; s.x = s.y = s.ox = s.oy = 0; el.classList.remove('held'); place(el, s); } }; addEventListener('pointerup', lift); addEventListener('pointercancel', lift);
  $('digb').addEventListener('pointerdown', (e) => { e.preventDefault(); press(); }); $('scanb').addEventListener('pointerdown', (e) => { e.preventDefault(); ping(); });
  const k = (...l) => (l.some((c) => keys.has(c)) ? 1 : 0), ease = (v) => (Math.abs(v) < 0.15 ? 0 : Math.sign(v) * ((Math.abs(v) - 0.15) / 0.85)); let down = false;
  return {
    get touched() { return touched; }, get look() { return look + (touched ? side * 0.45 : 0); }, get zoom() { return zoom; }, get aim() { return aim; },
    read(me) {
      let go = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown'), spin = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft'), b = 0; if (L.id !== null) { go = -ease(L.y); spin = ease(L.x); } if (go < 0) spin = -spin; // backing up steers like a car
      if (touched) { if (A.id !== null) { side += ease(A.x) * 0.062; reach = Math.max(NEAR, Math.min(FAR, reach - ease(A.y) * 0.13)); } side = Math.atan2(Math.sin(side), Math.cos(side)); aim = { a: me.h + side, r: reach }; }
      else { const [x, z] = scene.aim(at.x, at.y); aim = { a: Math.atan2(z - me.z, x - me.x), r: Math.max(NEAR, Math.min(FAR, Math.hypot(x - me.x, z - me.z))) }; if (go || spin) look *= 0.97; }
      const now = performance.now(); if (want > now && me.phase === IDLE && !down) { b |= ACT; want = 0; down = true; } else down = false; if (scan > now) { if (me.wait < 0.02) scan = 0; b |= SCAN; }
      return { go, spin, a: aim.a, r: aim.r, b };
    },
    release() { keys.clear(); want = scan = 0; turning = null; for (const [s, el] of sides) { s.id = null; s.x = s.y = s.ox = s.oy = 0; el.classList.remove('held'); place(el, s); } }, reset() { look = side = 0; reach = 5.4; },
  };
}
