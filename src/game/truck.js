// A rock truck, built like the excavator from code: cab, chassis, six wheels that roll and a bed that tips.
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { kit, machineMaterial, glass, PAINT, DARK, STEEL, WORN, RUBBER, GREY, LAMP, RED, AMBER, SEAT, CHROME } from './digger.js';
import { TIP, HOLDS } from '../../shared/sim.js';
const HINGE = [-2.55, 1.06], R = 0.66; let G = null;
function geometry() {
  if (G) return G; G = {};
  { const k = kit(); k.box(DARK, -2.9, 3.0, 0.78, 1.04, -0.42, 0.42, 0.04).box(GREY, 0.95, 1.25, 0.6, 1.2, -0.7, 0.7, 0.05);
    k.box(PAINT, 1.95, 3.35, 0.72, 1.55, -1.12, 1.12, 0.12).box(PAINT, 1.0, 2.15, 0.85, 1.35, -1.15, 1.15, 0.08).box(DARK, 3.28, 3.42, 0.55, 0.8, -1.2, 1.2, 0.04); for (let i = 0; i < 6; i++) k.box(DARK, 3.33, 3.375, 0.88 + i * 0.09, 0.93 + i * 0.09, -0.55, 0.55, 0); for (const z of [-0.88, 0.88]) k.rod(LAMP, 'x', 0.1, 0.05, 3.37, 1.12, z, 16).rod(DARK, 'x', 0.13, 0.04, 3.355, 1.12, z, 16);
    k.box(PAINT, 1.02, 2.22, 2.42, 2.54, -0.98, 0.98, 0.05); for (const z of [-0.93, 0.93]) for (const x of [1.08, 2.12]) k.box(DARK, x - 0.05, x + 0.05, 1.3, 2.46, z - 0.05, z + 0.05, 0.02); k.box(DARK, 1.04, 1.1, 1.3, 1.75, -0.9, 0.9, 0).box(SEAT, 1.25, 1.75, 1.42, 1.6, -0.25, 0.25, 0.05).box(SEAT, 1.2, 1.34, 1.55, 2.15, -0.24, 0.24, 0.05).rod(DARK, 'x', 0.17, 0.03, 1.98, 1.72, 0, 18);
    k.rod(CHROME, 'y', 0.05, 1.0, 0.88, 2.0, 0.95, 12).rod(AMBER, 'y', 0.07, 0.12, 1.5, 2.6, 0, 14); for (const z of [-1, 1]) k.pipe(GREY, [[2.15, 2.1, z * 0.98], [2.4, 2.15, z * 1.25], [2.4, 2.0, z * 1.3]], 0.015, 8).box(DARK, 2.36, 2.42, 1.75, 2.12, z * 1.3 - 0.08, z * 1.3 + 0.08, 0.02).box(DARK, 1.35, 1.75, 0.42, 0.47, z * 1.08 - 0.12, z * 1.08 + 0.12, 0.01).box(DARK, 1.55, 2.5, 1.33, 1.4, z * 1.1 - 0.16, z * 1.1 + 0.16, 0.02); for (const x of [2.35, -0.75, -2.2]) k.rod(STEEL, 'z', 0.13, 1.9, x, R, 0, 12); k.box(RED, -2.95, -2.9, 0.85, 0.95, -0.38, -0.2, 0).box(RED, -2.95, -2.9, 0.85, 0.95, 0.2, 0.38, 0); G.body = k.done(); }
  { const k = kit(); for (const z of [-1.02, 1.02]) { k.rod(RUBBER, 'z', R, 0.44, 0, 0, z, 28).rod(PAINT, 'z', 0.33, 0.46, 0, 0, z, 18).rod(DARK, 'z', 0.15, 0.5, 0, 0, z, 12); for (let i = 0; i < 18; i++) { const a = (i / 18) * 6.283; k.raw(new THREE.BoxGeometry(0.09, 0.1, 0.42).translate(0, R, 0).rotateZ(a).translate(0, 0, z), RUBBER); } for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.283; k.rod(WORN, 'z', 0.03, 0.49, Math.cos(a) * 0.23, Math.sin(a) * 0.23, z, 6); } } G.wheels = k.done(); }
  { // the bed, measured from its hinge at the back
    const k = kit(), side = [[-0.45, 0.12], [3.3, 0.02], [3.55, 1.12], [0.1, 0.95], [-0.62, 0.38]]; k.box(PAINT, -0.4, 3.4, 0.02, 0.14, -1.12, 1.12, 0.02); for (const z of [-1.24, 1.16]) k.plate(PAINT, side, z, z + 0.09, 0.008); for (const z of [-1.29, 1.24]) for (const x of [0.35, 1.15, 1.95, 2.75]) k.box(PAINT, x, x + 0.1, 0.1, 0.98, z, z + 0.06, 0.01); k.plate(PAINT, [[3.28, 0.05], [3.4, 0.05], [3.68, 1.3], [3.56, 1.3]], -1.2, 1.2, 0.01).box(PAINT, 3.5, 4.35, 1.2, 1.29, -1.1, 1.1, 0.02).box(WORN, -0.42, 3.25, 0.135, 0.155, -1.08, 1.08, 0).rod(WORN, 'z', 0.08, 1.0, 0, -0.02, 0, 12).box(DARK, 0, 3.2, -0.1, 0.03, -0.42, -0.26, 0.01).box(DARK, 0, 3.2, -0.1, 0.03, 0.26, 0.42, 0.01); G.bed = k.done();
    const e = mergeVertices(new THREE.IcosahedronGeometry(1, 8).deleteAttribute('uv').deleteAttribute('normal')), p = e.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = 1 + 0.045 * Math.sin(x * 9 + z * 11) + 0.03 * Math.sin(z * 19 + y * 15 + x * 7) + 0.02 * Math.sin(x * 37 - z * 31); p.setXYZ(i, x * 1.62 * n, Math.max(-0.2, y * 0.72 * n), z * 1.08 * Math.min(1.02, n)); } e.computeVertexNormals(); G.load = e; }
  { const gl = kit(), P = ['#fff', 0, 0, 0]; gl.box(P, 2.13, 2.15, 1.56, 2.42, -0.88, 0.88, 0); for (const z of [-0.94, 0.94]) gl.box(P, 1.13, 2.07, 1.5, 2.42, z - 0.01, z + 0.01, 0); gl.box(P, 1.07, 1.08, 1.75, 2.42, -0.88, 0.88, 0); G.glass = gl.done(); }
  { const k = kit(); k.rod(DARK, 'x', 0.09, 1.2, 0.6, 0, 0, 14); G.ram = k.done(); const q = kit(); q.rod(CHROME, 'x', 0.055, 1.3, 0.65, 0, 0, 12); G.rod = q.done(); }
  return G;
}
const V = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion();
export function makeTruck(paint, touch, soil) {
  const g = geometry(), mat = machineMaterial(paint), root = new THREE.Group(), mesh = (geo, m = mat, to = root) => { const o = new THREE.Mesh(geo, m); o.castShadow = !touch; o.receiveShadow = true; to.add(o); return o; }; mesh(g.body); const gl = mesh(g.glass, glass); gl.castShadow = false; gl.renderOrder = 2;
  const axles = [2.35, -0.75, -2.2].map((x) => { const o = mesh(g.wheels); o.position.set(x, R, 0); return o; }), bed = mesh(g.bed), load = mesh(g.load, soil, bed), rams = [-0.34, 0.34].map((z) => { const a = mesh(g.ram), b = mesh(g.rod); a.position.set(0.5, 0.95, z); b.position.z = z; return [a, b]; }); bed.position.set(HINGE[0], HINGE[1], 0); load.position.set(1.6, 0.2, 0);
  let last = null, up = 0, fill = 0; const tilt = new THREE.Quaternion();
  return {
    root, bed, dispose() { mat.dispose(); }, reset() { last = null; },
    // w: { x, z, h, st, load }
    update(w, dt, ground, time) {
      const c = Math.cos(w.h), s = Math.sin(w.h), f = ground(w.x + c * 2.3, w.z + s * 2.3), b = ground(w.x - c * 1.5, w.z - s * 1.5), r = ground(w.x - s, w.z + c), l = ground(w.x + s, w.z - c), first = !last; V.set(-(f - b) / 3.8, 1, -(r - l) / 2).normalize(); Q.setFromAxisAngle(UP, -w.h).multiply(Q2.setFromUnitVectors(UP, V)); if (first) tilt.copy(Q); else tilt.slerp(Q, 1 - Math.exp(-dt * 9)); root.quaternion.copy(tilt); const y = (f * 1.5 + b * 2.3) / 3.8; root.position.set(w.x, first ? y : root.position.y + (y - root.position.y) * (1 - Math.exp(-dt * 11)), w.z);
      const go = first ? 0 : (w.x - last.x) * c + (w.z - last.z) * s; if (Math.abs(go) < 2) for (const a of axles) a.rotation.z -= go / R; const moving = Math.abs(go) > 0.003; if (moving) root.position.y += Math.sin(time * 19 + w.x) * 0.012;
      up += ((w.st === TIP ? 1 : 0) - up) * Math.min(1, dt * (w.st === TIP ? 2.6 : 2)); const e = up * up * (3 - 2 * up) * 0.98; bed.rotation.z = e; for (const [a, d] of rams) { const x = HINGE[0] + Math.cos(e) * 2.7 - Math.sin(e) * -0.05, yy = HINGE[1] + Math.sin(e) * 2.7 - 0.05, t = Math.atan2(yy - 0.8, x + 0.55); a.position.set(-0.55, 0.8, a.position.z); a.rotation.z = t; d.position.set(x, yy, d.position.z); d.rotation.z = t + Math.PI; }
      const want = Math.min(1, w.load / (HOLDS * 0.95)); fill += (want - fill) * Math.min(1, dt * (want < fill ? 2.2 : 7)); load.visible = fill > 0.02; load.scale.set(0.55 + fill * 0.45, 0.2 + fill * 0.95, 0.65 + fill * 0.35); load.position.x = 1.6 - e * 1.6; last = { x: w.x, z: w.z }; return moving;
    },
  };
}
