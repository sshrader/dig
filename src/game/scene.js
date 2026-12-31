// The camera, the light, the machines, flying earth and the marks on the ground. The ground is ground.js, an excavator digger.js, a truck
// truck.js and a wash plant plant.js.
import * as THREE from 'three';
import { NEAR, FAR, WAIT, plantAt } from '../../shared/sim.js';
import { makeTerrain } from './ground.js';
import { makeDigger } from './digger.js';
import { makeTruck } from './truck.js';
import { makePlant } from './plant.js';
import { makeSky, makeSite, SUN } from './site.js';

export const COLORS = ['#f0ae00', '#e2521a', '#2a74bd', '#c22a2c', '#3f8f46', '#e8e6dd', '#7a4bb0', '#12988f'], BOT = '#c9a24a';
export const colorOf = (i, bot) => (bot ? BOT : COLORS[i % COLORS.length]);
export const heat = (v) => 'hsl(' + Math.round(215 - 175 * Math.min(1, v / 9)) + ' 88% ' + (v < 0.5 ? 60 : 46) + '%)'; // of a test, in ounces a truck: blue for nothing, gold for plenty
const V = new THREE.Vector3(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), C = new THREE.Color();
const paint = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };

export function makeScene(canvas, touch) {
  const gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }), scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(46, 1, 0.4, 900);
  gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.06; gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFShadowMap; const full = () => Math.min(window.devicePixelRatio || 1, touch ? 1.5 : 2); let ratio = full(), W = 1, H = 1;
  const dome = makeSky(scene, gl); scene.environmentIntensity = 0.62; scene.fog = new THREE.Fog('#b9c6cd', 110, 620); const sun = new THREE.DirectionalLight('#ffe9c8', 4.2); sun.castShadow = true; sun.shadow.mapSize.setScalar(touch ? 1024 : 2048); Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 5, far: 150 }); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.06; scene.add(sun, sun.target);
  const ground = makeTerrain(scene, touch), site = makeSite(scene, touch), h = ground.h, soil = new THREE.MeshStandardMaterial({ color: '#67462c', roughness: 1 });

  /* ---------- machines ---------- */
  let folk = [], mine = -1;
  const label = (text) => { const t = paint(384, 64, (g, w, y) => { g.font = '600 34px Archivo'; const l = Math.min(w - 8, g.measureText(text).width + 34); g.fillStyle = 'rgba(16,38,62,.82)'; g.beginPath(); g.roundRect((w - l) / 2, 6, l, y - 12, 9); g.fill(); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.fillText(text, w / 2, y / 2 + 2, w - 40); }), s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, fog: false, depthWrite: false })); s.scale.set(4.2, 0.7, 1); s.renderOrder = 6; return s; };
  function drop(f) { for (const o of [f.d, f.w, f.q]) { scene.remove(o.root); o.dispose(); } if (f.tag) { scene.remove(f.tag); f.tag.material.map.dispose(); f.tag.material.dispose(); } }
  function person(i, p) { const c = colorOf(i, p.bot), d = makeDigger(c, touch, soil), w = makeTruck(c, touch, soil), at = plantAt(i), q = makePlant(c, touch, soil, at, h), name = p.bot ? p.name + ' (bot)' : p.name, tag = i === mine ? null : label(name); d.root.visible = w.root.visible = false; scene.add(d.root, w.root, q.root); if (tag) { tag.visible = false; scene.add(tag); } return { d, w, q, at, tag, name: i === mine ? 'Your plant' : name }; }
  function people(list, seat) { mine = seat; folk.forEach(drop); folk = list.map((p, i) => person(i, p)); }
  function pose(i, p, dt) {
    const f = folk[i]; if (!f) return; const on = !!p; if (on && !f.d.root.visible) { f.d.reset(); f.w.reset(); } f.d.root.visible = f.w.root.visible = on; if (f.tag) f.tag.visible = on && Math.hypot(p.x - cam.position.x, p.z - cam.position.z) > 7; if (!on) { f.q.update(f.name, f.gold || 0, 0, dt, time, i === mine); return; }
    // A full bucket goes up over the side of the truck or the hopper before it is tipped.
    const w = p.truck, bx = p.x + Math.cos(p.s) * p.r, bz = p.z + Math.sin(p.s) * p.r, over = (p.load > 0 || p.phase === 2) && ((w.st === WAIT && Math.hypot(w.x - bx, w.z - bz) < 3.6) || Math.hypot(f.at.hopper[0] - bx, f.at.hopper[1] - bz) < 3.2); f.d.update({ ...p, lift: over ? 1.7 : 0 }, dt, h, time); if (f.tag) f.tag.position.set(p.x, f.d.root.position.y + 4.3, p.z);
    f.gold = p.gold; f.q.update(f.name, p.gold, p.hop, dt, time, i === mine); const rolls = f.w.update(w, dt, h, time); if (rolls && Math.random() < dt * 14) puff(w.x - Math.cos(w.h) * 2.6, 0.25, w.z - Math.sin(w.h) * 2.6, 0.75);
    if (f.q.running && Math.random() < dt * 9 && Math.hypot(w.x - cam.position.x, w.z - cam.position.z) < 90) { const o = f.q.at(2.6, 2.4, 2.9), a = Math.random() * 6.3; clod(o.x, o.y, o.z, Math.cos(a) * 0.6, 0.4, Math.sin(a) * 0.6, 2.8, 0.06 + Math.random() * 0.08); if (Math.random() < 0.4) { const e = f.q.at(0.6, 0.6, 5.3); cloud(e.x, e.y, e.z, 0.5, '#e6e8e4', 0.35, 0.3, 0.8); } }
    if (Math.abs(p.v) > 1 && Math.random() < dt * 5) puff(p.x - Math.cos(p.h) * 2, 0.2, p.z - Math.sin(p.h) * 2, 0.5); if (Math.random() < dt * (p.phase ? 9 : 2)) { V.set(-1.2, 2.9, 0.42).applyMatrix4(f.d.root.children[0].matrixWorld); smoke(V.x, V.y, V.z, p.phase ? 0.5 : 0.25); }
  }

  /* ---------- earth in the air ---------- */
  const NC = touch ? 260 : 700, clodGeo = new THREE.DodecahedronGeometry(1, 0), clods = new THREE.InstancedMesh(clodGeo, new THREE.MeshStandardMaterial({ roughness: 1 }), NC); clods.setColorAt(0, C.set('#fff')); clods.count = 0; clods.frustumCulled = false; clods.castShadow = !touch; scene.add(clods); let bits = [];
  const TINT = ['#4a3323', '#7a5233', '#a07a4c', '#8d5c37', '#6f6a60'].map((c) => new THREE.Color(c)), tintAt = (d) => TINT[d < 0.25 ? 0 : d < 0.8 ? 1 : d < 1.1 ? 2 : 4];
  function clod(x, y, z, vx, vy, vz, d, s, f = -99) { if (bits.length < NC) bits.push({ x, y, z, vx, vy, vz, s, r: Math.random() * 6, w: (Math.random() - 0.5) * 12, c: tintAt(d), k: 0.75 + Math.random() * 0.5, t: 2.6, f }); }
  const cloudMap = paint(128, 128, (g) => { for (let i = 0; i < 26; i++) { const x = 64 + (Math.random() - 0.5) * 56, y = 64 + (Math.random() - 0.5) * 56, r = 14 + Math.random() * 22, l = g.createRadialGradient(x, y, 0, x, y, r); l.addColorStop(0, 'rgba(255,255,255,.2)'); l.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = l; g.fillRect(0, 0, 128, 128); } }), puffs = Array.from({ length: touch ? 30 : 90 }, () => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudMap, transparent: true, depthWrite: false })); s.visible = false; scene.add(s); return s; }); let nextPuff = 0;
  function cloud(x, y, z, size, color, a, up, life) { const s = puffs[nextPuff++ % puffs.length]; s.visible = true; s.position.set(x, y, z); s.material.color.set(color); s.material.rotation = Math.random() * 6; s.userData = { size, a, up, life, t: 0 }; }
  const puff = (x, up, z, k) => cloud(x, h(x, z) + up, z, 1.6 * k + 0.8, '#b79d78', 0.4, 0.5, 1.5), smoke = (x, y, z, k) => cloud(x, y, z, 0.35, '#4a4a4a', k * 0.7, 1.5, 0.9);
  // The bucket bites, or tips.
  function dug(e, d) { for (let i = 0; i < (touch ? 14 : 34); i++) { const a = Math.random() * 6.3, r = Math.random() * 0.9, x = e.x / 100 + Math.cos(a) * r, z = e.z / 100 + Math.sin(a) * r; clod(x, h(x, z) + 0.1, z, Math.cos(a) * 1.4, 1.2 + Math.random() * 2.6, Math.sin(a) * 1.4, d + Math.random() * 0.5, 0.03 + Math.random() ** 3 * 0.13); } puff(e.x / 100, 0.4, e.z / 100, 0.9); if (near > 0.5 && Math.hypot(e.x / 100 - fx, e.z / 100 - fz) < 12) shake = Math.min(1, shake + 0.28); }
  // floor: how high the earth lands, when it goes into a truck or a hopper. deep: how deep it came from, for its colour.
  function tipped(e, f, floor = -99, deep = -1) { const from = f && folk[f.id] && folk[f.id].d.root.visible ? folk[f.id].d.tip : V.set(e.x / 100, h(e.x / 100, e.z / 100) + 2.4, e.z / 100), n = Math.round((touch ? 24 : 70) * Math.min(1, e.v / 380)), d = ground.deep(e.x / 100, e.z / 100); for (let i = 0; i < n; i++) clod(from.x + (Math.random() - 0.5) * 0.8, from.y - Math.random() * 0.2 + (i / n) * 0.9, from.z + (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.9, -0.5 - Math.random(), (Math.random() - 0.5) * 0.9, deep >= 0 ? deep + Math.random() * 0.3 : 0.3 + Math.random() * 0.9 + Math.max(0, d) * 0.3, 0.04 + Math.random() ** 3 * 0.15, floor); puff(e.x / 100, floor > -50 ? 2 : 0.5, e.z / 100, 1.3); if (floor < -50) puff(e.x / 100 + 0.5, 0.3, e.z / 100, 0.8); }
  const loaded = (e, f, deep) => tipped({ x: e.x * 100, z: e.z * 100, v: e.v }, f, h(e.x, e.z) + 1.5, deep);
  // A truck empties into its hopper.
  function emptied(i) { const f = folk[i]; if (!f || !f.w.root.visible) return; for (let k = 0; k < (touch ? 40 : 120); k++) { const o = f.q.at(-0.4 + Math.random() * 1.2, 1.2 + Math.random() * 1.6, -3.5 + (Math.random() - 0.5) * 2); clod(o.x, o.y, o.z, (Math.random() - 0.5) * 0.8, -Math.random() * 1.5, (Math.random() - 0.5) * 0.8, 1.6 + Math.random(), 0.05 + Math.random() ** 3 * 0.17, h(o.x, o.z) + 0.5); } const o = f.q.at(0.2, 0.9, -3.5); cloud(o.x, o.y, o.z, 3, '#b79d78', 0.45, 0.6, 1.7); }

  /* ---------- flags and rings ---------- */
  const flags = [], waves = [];
  const pole = new THREE.CylinderGeometry(0.014, 0.014, 1.15, 6).translate(0, 0.57, 0), cloth = new THREE.PlaneGeometry(0.44, 0.3).translate(0.22, 1.0, 0), white = new THREE.MeshStandardMaterial({ color: '#e8e8e4', roughness: 0.5 });
  // Your own tests, each marked with a flag that says how many ounces a truck of that ground should give.
  function flag(x, z, v) { const g = new THREE.Group(), n = paint(96, 64, (c, w, y) => { c.fillStyle = heat(v); c.fillRect(0, 0, w, y); c.fillStyle = '#fff'; c.font = '800 44px Archivo'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(v < 10 ? v.toFixed(1) : String(Math.round(v)), w / 2, y / 2 + 3); }), m = new THREE.Mesh(cloth, new THREE.MeshStandardMaterial({ map: n, side: THREE.DoubleSide, roughness: 0.7 })); g.add(new THREE.Mesh(pole, white), m); g.scale.setScalar(1.7); g.position.set(x, h(x, z), z); scene.add(g); flags.push({ g, m, x, z }); if (flags.length > 40) unflag(flags.shift()); }
  const unflag = (f) => { scene.remove(f.g); f.m.material.map.dispose(); f.m.material.dispose(); };
  // A line lying on the ground.
  const loop = (color, width, n = 72) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 2 * 3 + 6), 3)); const idx = []; for (let i = 0; i < n; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); g.setIndex(idx); const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })); m.frustumCulled = false; m.renderOrder = 3; scene.add(m); return { m, set(x, z, rx, rz = rx, a = 0) { const p = g.attributes.position.array, c = Math.cos(a), s = Math.sin(a); for (let i = 0; i <= n; i++) { const t = (i / n) * 6.28318, u = Math.cos(t), v = Math.sin(t); for (const q of [0, 1]) { const e = q ? width : 0, px = u * (rx - e), pz = v * (rz - e), X = x + px * c - pz * s, Z = z + px * s + pz * c; p.set([X, h(X, Z) + 0.07, Z], (i * 2 + q) * 3); } } g.attributes.position.needsUpdate = true; }, gone() { scene.remove(m); g.dispose(); m.material.dispose(); } }; };
  const aimed = loop('#ffffff', 0.09, 48), wave = (x, z, own) => { const l = loop(own ? '#ffffff' : '#9fd0ff', own ? 0.35 : 0.2); waves.push({ l, x, z, t: 0, own }); };
  // Where you want the bucket: the shape of the bite.
  function reticle(p, a, r, ready) { aimed.m.visible = !!p; if (!p) return; const rr = Math.max(NEAR, Math.min(FAR, r)); aimed.set(p.x + Math.cos(a) * rr, p.z + Math.sin(a) * rr, 1.15, 0.76, a); aimed.m.material.opacity = ready ? 0.95 : 0.45; }

  /* ---------- the camera ---------- */
  let focus = null, fx = 0, fz = 0, fy = 0, yaw = 0, near = 0, orbit = 0.7, time = 0, shake = 0, fps = 0, lastDraw = performance.now(), began = lastDraw, step = 0, mode = 'auto'; const times = [];
  const shade = (on) => { sun.castShadow = on; }, res = (r) => { ratio = r; size(); }, STEPS = [[40, () => res(Math.min(ratio, 1))], [26, () => shade(false)], [18, () => res(Math.min(ratio, 0.8))]]; // below this many frames a second, do this
  // auto: as above. sharp: everything on, always. fast: no shadows, one dot for one dot.
  function picture(m) { mode = m; step = 0; began = performance.now(); times.length = 0; shade(m !== 'fast'); res(m === 'fast' ? Math.min(1, full()) : full()); }
  function size() { W = canvas.clientWidth; H = canvas.clientHeight; if (!W || !H) return; gl.setPixelRatio(ratio); gl.setSize(W, H, false); cam.aspect = W / H; cam.fov = cam.aspect < 0.8 ? 62 : 46; cam.updateProjectionMatrix(); } new ResizeObserver(size).observe(canvas); size();
  // at: { x, z, h } to ride behind, or null to look around the site. look: how far the player has turned the view. side, down: how far right and up the middle should sit.
  function draw(dt, at, look = 0, zoom = 1, side = 0, down = 0) {
    time += dt; ground.update(dt); near += ((at ? 1 : 0) - near) * Math.min(1, dt * 2.6); const tall = cam.aspect < 0.8;
    if (at) { const q = near < 0.03 || Math.hypot(at.x - fx, at.z - fz) > 25 ? 1 : 1 - Math.exp(-dt * 9); fx += (at.x - fx) * q; fz += (at.z - fz) * q; fy += (h(at.x, at.z) - fy) * (q === 1 ? 1 : 1 - Math.exp(-dt * 5)); const to = at.h + look, d = Math.atan2(Math.sin(to - yaw), Math.cos(to - yaw)); yaw += d * (q === 1 ? 1 : 1 - Math.exp(-dt * 3.2)); }
    orbit += dt * 0.035; const k = near * near * (3 - 2 * near), c = Math.cos(yaw), s = Math.sin(yaw), back = (tall ? 14.5 : 12.6) * zoom, up = (tall ? 10.8 : 8.4) * zoom, side1 = tall ? 0 : 2.2, e = shake * shake * 0.28; shake = Math.max(0, shake - dt * 2.4);
    const F = focus, sway = F ? F.a + Math.PI - 0.5 + Math.sin(time * 0.15) * 0.4 : orbit, away = F ? 9.5 : 30, mid = F ? [F.mid[0] + Math.cos(F.a + 1.57) * 1.7, h(...F.mid) + 1.6, F.mid[1] + Math.sin(F.a + 1.57) * 1.7] : [-Math.cos(orbit) * 1.5, 0.6, -Math.sin(orbit) * 1.5], far = [(F ? mid[0] : 0) + Math.cos(sway) * away, F ? mid[1] + 4.8 : 13, (F ? mid[2] : 0) + Math.sin(sway) * away], X = fx - c * back - s * side1, Z = fz - s * back + c * side1, own = [X, Math.max(fy + up, h(X, Z) + 2.5), Z]; cam.position.set(far[0] + (own[0] - far[0]) * k + (Math.random() - 0.5) * e, far[1] + (own[1] - far[1]) * k + (Math.random() - 0.5) * e, far[2] + (own[2] - far[2]) * k); const tx = fx + c * 4, tz = fz + s * 4; cam.lookAt(tx * k + mid[0] * (1 - k), (fy + 0.6) * k + mid[1] * (1 - k), tz * k + mid[2] * (1 - k)); cam.setViewOffset(W, H, -side * W, down * H, W, H); dome.position.copy(cam.position);
    const cx = at ? fx + c * 5 : F ? mid[0] : 0, cz = at ? fz + s * 5 : F ? mid[2] : 0, wide = at || F ? 26 : 46; if (sun.shadow.camera.right !== wide) { Object.assign(sun.shadow.camera, { left: -wide, right: wide, top: wide, bottom: -wide }); sun.shadow.camera.updateProjectionMatrix(); } const snap = (wide * 2) / 1024, sx = Math.round(cx / snap) * snap, sz = Math.round(cz / snap) * snap; sun.target.position.set(sx, 0, sz); sun.position.set(sx + SUN.x * 70, SUN.y * 70, sz + SUN.z * 70);
    bits = bits.filter((b) => { b.t -= dt; b.vy -= 9.8 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.r += b.w * dt; const g = Math.max(b.f, h(b.x, b.z)) + b.s * 0.4; if (b.y < g) { b.y = g; b.vx *= 0.3; b.vz *= 0.3; b.vy = 0; b.w = 0; } return b.t > 0; }); bits.forEach((b, i) => { const q = b.s * Math.min(1, b.t * 2); clods.setMatrixAt(i, M.compose(V.set(b.x, b.y, b.z), Q.setFromAxisAngle(S.set(0.6, 0.64, 0.48), b.r), S.set(q, q * 0.8, q * 1.15))); clods.setColorAt(i, C.copy(b.c).multiplyScalar(b.k)); }); clods.count = bits.length; clods.instanceMatrix.needsUpdate = true; clods.instanceColor.needsUpdate = true;
    for (const p of puffs) if (p.visible) { const u = p.userData; u.t += dt; const q = u.t / u.life; if (q >= 1) { p.visible = false; continue; } p.position.y += u.up * dt; p.scale.setScalar(u.size * (0.6 + q * 1.7)); p.material.opacity = u.a * (1 - q) * Math.min(1, q * 8); }
    for (let i = waves.length - 1; i >= 0; i--) { const w = waves[i]; w.t += dt; const q = w.t / 1.1; if (q >= 1) { w.l.gone(); waves.splice(i, 1); continue; } w.l.set(w.x, w.z, 0.4 + q * (w.own ? 3 : 2)); w.l.m.material.opacity = (1 - q) * 0.75; }
    for (const f of flags) { f.g.rotation.y = Math.atan2(cam.position.x - f.x, cam.position.z - f.z); f.g.position.y = h(f.x, f.z); }
    gl.render(scene, cam);
    // Judged on the usual frame over three seconds, so a hiccup while loading does not count. What shows least goes first, and the picture only
    // drops below the screen's own sharpness when it would otherwise be a slide show.
    const now = performance.now(), took = now - lastDraw; lastDraw = now; if (took > 3000) times.length = 0; else times.push(took); // away in another tab
    if (now - began < 5000) times.length = 0; else if (times.reduce((a, b) => a + b, 0) > 3000 && times.length > 5) { fps = 1000 / times.sort((a, b) => a - b)[times.length >> 1]; times.length = 0; if (mode === 'auto' && step < STEPS.length && fps < (ratio > 1 ? 40 : STEPS[step][0])) { STEPS[step++][1](); began = now - 3500; } }
  }
  const dir = new THREE.Vector3(), info = gl.getContext().getExtension('WEBGL_debug_renderer_info'), card = info ? String(gl.getContext().getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  return {
    people, picture, weak: /swiftshader|basic render|llvmpipe|software/i.test(card), load(g, list, seat) { ground.load(g); site.load(h); focus = null; flags.splice(0).forEach(unflag); bits = []; people(list, seat); },
    pose, touched: ground.touched, dug, tipped, loaded, emptied, flag, wave, reticle, look(i) { focus = i === null ? null : plantAt(i); }, draw, sign: site.sign, h, deep: ground.deep, get flags() { return flags; },
    // Where the mouse points on the ground: walks along the line of sight until it goes under.
    aim(px, py) { V.set((px / W) * 2 - 1, 1 - (py / H) * 2, 0.5).unproject(cam); dir.copy(V).sub(cam.position).normalize(); let t = 2, x = 0, z = 0; for (; t < 90; t += 0.35) { x = cam.position.x + dir.x * t; z = cam.position.z + dir.z * t; if (cam.position.y + dir.y * t < h(x, z)) return [x, z]; } return [x, z]; },
    onScreen(x, up, z) { V.set(x, h(x, z) + up, z).project(cam); return [((V.x + 1) / 2) * W, ((1 - V.y) / 2) * H]; }, get yaw() { return yaw; }, get info() { return { calls: gl.info.render.calls, tris: gl.info.render.triangles, shadows: sun.castShadow, ratio, fps: Math.round(fps), picture: mode, card }; }, cam, gl,
  };
}
