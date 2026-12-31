// An excavator, about 15 tonnes, built from code. The undercarriage follows the ground, the house slews, and the arm is worked backwards from
// where the bucket has to be, with every hydraulic ram and the bucket linkage following along as they do on a real one.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { IDLE, DIGGING, DIG_TIME, DUMP_TIME } from '../../shared/sim.js';

const RAD = Math.PI / 180, BOOM = 4.7, STICK = 2.7, FOOT = [0.55, 0.62], TR = 0.44, TL = 3.0, PADS = 46, LOOP = 2 * TL + 2 * Math.PI * TR, PITCH = LOOP / PADS; // the foot is measured from the slewing ring
// Finishes: colour, roughness, metalness, and whether it takes the machine's own paint.
export const PAINT = ['#ffffff', 0.34, 0.05, 1], DARK = ['#24272a', 0.62, 0.25, 0], STEEL = ['#5a5d5f', 0.5, 0.75, 0], WORN = ['#8f8d88', 0.36, 0.9, 0], CHROME = ['#e8ecef', 0.1, 1, 0], RUBBER = ['#17181a', 0.9, 0, 0], GREY = ['#3a3f44', 0.5, 0.2, 0], LAMP = ['#fff6dc', 0.15, 0, 0], RED = ['#b3201a', 0.35, 0, 0], AMBER = ['#ff9c1a', 0.25, 0, 0], SEAT = ['#2c2f36', 0.85, 0, 0], VEST = ['#ff7a1a', 0.8, 0, 0], SKIN = ['#b98362', 0.7, 0, 0], HAT = ['#f4f4ef', 0.4, 0, 0];
const col = new THREE.Color();
function bake(geo, [c, rough, metal, paint]) { const g = geo.index ? geo.toNonIndexed() : geo, n = g.attributes.position.count, a = new Float32Array(n * 3), b = new Float32Array(n * 3); col.set(c); for (let i = 0; i < n; i++) { a.set([col.r, col.g, col.b], i * 3); b.set([rough, metal, paint], i * 3); } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.setAttribute('pbr', new THREE.BufferAttribute(b, 3)); g.deleteAttribute('uv'); return g; }
export const kit = () => {
  const l = [], add = (g, f) => { l.push(bake(g, f)); return api; };
  const api = {
    box: (f, x0, x1, y0, y1, z0, z1, r = 0.03) => { const w = x1 - x0, h = y1 - y0, d = z1 - z0; return add((r ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.01, h / 2.01, d / 2.01)) : new THREE.BoxGeometry(w, h, d)).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), f); },
    // A round bar along x, y or z.
    rod: (f, axis, r, len, x, y, z, seg = 14, r2 = r) => { const g = new THREE.CylinderGeometry(r2, r, len, seg); if (axis === 'x') g.rotateZ(-Math.PI / 2); if (axis === 'z') g.rotateX(Math.PI / 2); return add(g.translate(x, y, z), f); },
    pipe: (f, pts, r, seg = 24) => add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', 0.2), seg, r, 6), f),
    // A side view cut out of plate, as thick as z0 to z1.
    plate: (f, pts, z0, z1, bevel = 0.02) => { const s = new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0], p[1]))); return add(new THREE.ExtrudeGeometry(s, { depth: z1 - z0 - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 8 }).translate(0, 0, z0 + bevel), f); },
    raw: add, done: () => mergeGeometries(l),
  }; return api;
};
const curve = (pts, n) => new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], 0)), false, 'centripetal').getPoints(n).map((p) => [p.x, p.y]);

let G = null;
function geometry() {
  if (G) return G; G = {};
  { // undercarriage: frames, rollers, sprockets, blade-less, so it can turn on the spot
    const k = kit(); k.box(DARK, -0.95, 0.95, 0.42, 0.78, -0.9, 0.9, 0.08).rod(STEEL, 'y', 0.72, 0.2, 0, 0.9, 0, 32);
    for (const s of [-1, 1]) { const z = s * 1.22; k.box(DARK, -1.35, 1.35, 0.3, 0.62, z - 0.17, z + 0.17, 0.05).box(PAINT, -0.9, 0.9, 0.44, 0.6, z + s * 0.175 - 0.01, z + s * 0.175 + 0.01, 0); k.rod(STEEL, 'z', 0.34, 0.3, TL / 2, TR, z, 20).rod(DARK, 'z', 0.17, 0.4, TL / 2, TR, z, 16).rod(STEEL, 'z', 0.33, 0.24, -TL / 2, TR, z, 12).rod(PAINT, 'z', 0.2, 0.42, -TL / 2, TR, z, 16); for (let i = 0; i < 6; i++) k.rod(STEEL, 'z', 0.115, 0.34, -1.1 + i * 0.44, 0.17, z, 12); for (const x of [-0.6, 0.6]) k.rod(STEEL, 'z', 0.08, 0.3, x, 0.75, z, 10); for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.283; k.rod(WORN, 'z', 0.018, 0.44, -TL / 2 + Math.cos(a) * 0.14, TR + Math.sin(a) * 0.14, z, 6); } }
    G.base = k.done();
  }
  { // one belt of pads, laid out flat along x. The shader wraps it round.
    const pad = kit().box(STEEL, -PITCH * 0.46, PITCH * 0.46, 0, 0.035, -0.3, 0.3, 0).box(WORN, -PITCH * 0.42, -PITCH * 0.28, 0.03, 0.075, -0.3, 0.3, 0).box(WORN, PITCH * 0.02, PITCH * 0.14, 0.03, 0.06, -0.3, 0.3, 0).box(DARK, -PITCH * 0.5, PITCH * 0.5, -0.07, 0, -0.1, 0.1, 0).done(), all = []; for (let i = 0; i < PADS; i++) { const p = pad.clone(), n = p.attributes.position.count, s = new Float32Array(n).fill(i * PITCH); p.setAttribute('along', new THREE.BufferAttribute(s, 1)); all.push(p); } G.belt = mergeGeometries(all);
  }
  { // the house, from the slewing ring up
    const k = kit(); k.rod(DARK, 'y', 0.68, 0.14, 0, 0.05, 0, 32).box(DARK, -1.95, 1.3, 0.1, 0.32, -1.25, 1.25, 0.05);
    // engine cover, tank and side boxes
    k.box(PAINT, -1.75, -0.45, 0.32, 1.22, -1.28, 1.28, 0.09).box(PAINT, -0.5, 0.55, 0.32, 1.02, 0.42, 1.28, 0.07).box(PAINT, 0.5, 1.3, 0.32, 0.8, 0.48, 1.28, 0.07).box(DARK, -1.6, -0.55, 1.2, 1.3, -1.02, 0.98, 0.05).box(PAINT, -1.45, -0.75, 1.26, 1.4, -0.72, 0.62, 0.06);
    for (let i = 0; i < 9; i++) k.box(DARK, -1.6 + i * 0.09, -1.555 + i * 0.09, 0.5, 1.02, 1.27, 1.295, 0).box(DARK, -1.6 + i * 0.09, -1.555 + i * 0.09, 0.5, 1.02, -1.295, -1.27, 0); for (const z of [-1.29, 1.29]) k.box(GREY, -0.72, -0.62, 0.72, 0.78, z - 0.015, z + 0.015, 0); k.box(GREY, 0.02, 0.14, 0.66, 0.7, 1.275, 1.3, 0).box(GREY, -0.505, -0.495, 0.36, 1.0, 0.5, 1.285, 0);
    // counterweight, rounded in plan like a casting
    { const s = new THREE.Shape(), p = curve([[-1.62, -1.32], [-2.1, -1.26], [-2.42, -0.8], [-2.52, 0], [-2.42, 0.8], [-2.1, 1.26], [-1.62, 1.32]], 28); s.moveTo(p[0][0], p[0][1]); p.slice(1).forEach((q) => s.lineTo(q[0], q[1])); k.raw(new THREE.ExtrudeGeometry(s, { depth: 0.82, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.06, bevelSegments: 3 }).rotateX(Math.PI / 2).translate(0, 1.16, 0), PAINT); k.box(DARK, -2.56, -2.44, 0.34, 0.44, -0.5, 0.5, 0.02); for (const z of [-0.95, 0.95]) k.box(RED, -2.4, -2.3, 0.9, 1.0, z - 0.1, z + 0.1, 0.02); }
    k.rod(GREY, 'y', 0.06, 0.55, -1.2, 1.6, 0.42, 14).rod(DARK, 'y', 0.075, 0.3, -1.2, 1.5, 0.42, 14); k.rod(WORN, 'y', 0.05, 0.05, 0.0, 1.05, 0.95, 12);
    // boom bracket
    for (const z of [-0.24, 0.32]) k.plate(PAINT, [[0.1, 0.2], [1.25, 0.2], [1.2, 0.42], [0.72, 0.82], [0.42, 0.82]], z - 0.02, z + 0.06, 0.008); k.rod(WORN, 'z', 0.07, 0.72, FOOT[0], FOOT[1], 0.05, 16).rod(WORN, 'z', 0.055, 0.8, 1.08, 0.3, 0.05, 14);
    // cab: floor, pillars and roof. The glass is separate.
    const x0 = -0.32, x1 = 1.22, z0 = -1.29, z1 = -0.36, y0 = 0.3, y1 = 2.08; k.box(PAINT, x0, x1, y0, 0.62, z0, z1, 0.05).box(DARK, x0 + 0.02, x1 - 0.02, 0.6, 0.66, z0 + 0.02, z1 - 0.02, 0.01).box(PAINT, x0 - 0.03, x1 + 0.1, y1 - 0.12, y1 + 0.02, z0 - 0.02, z1 + 0.02, 0.05).box(DARK, 0.0, 0.7, y1 + 0.015, y1 + 0.035, z0 + 0.15, z1 - 0.15, 0.01);
    for (const z of [z0 + 0.04, z1 - 0.04]) { k.box(DARK, x0, x0 + 0.1, 0.6, y1 - 0.1, z - 0.04, z + 0.04, 0.02).box(DARK, 0.4, 0.46, 0.6, y1 - 0.1, z - 0.04, z + 0.04, 0.02); k.plate(DARK, [[x1 - 0.08, 0.6], [x1, 0.6], [x1 - 0.02, 1.4], [x1 - 0.14, y1 - 0.08], [x1 - 0.22, y1 - 0.08], [x1 - 0.1, 1.4]], z - 0.035, z + 0.035, 0.006); } k.box(DARK, x0, x0 + 0.06, 0.6, 1.0, z0 + 0.04, z1 - 0.04, 0.01);
    k.box(DARK, 0.42, 0.62, 0.98, 1.02, z0 - 0.02, z0 + 0.0, 0.005).pipe(GREY, [[x1 + 0.02, 0.9, z0 - 0.03], [x1 + 0.08, 1.2, z0 - 0.04], [x1 - 0.02, 1.7, z0 - 0.03]], 0.018, 10); for (const z of [z0 + 0.14, z1 - 0.14]) k.rod(LAMP, 'x', 0.065, 0.03, x1 + 0.125, y1 - 0.04, z, 14).rod(DARK, 'x', 0.08, 0.05, x1 + 0.09, y1 - 0.04, z, 14); k.rod(AMBER, 'y', 0.065, 0.12, x0 + 0.16, y1 + 0.09, -0.82, 14).rod(DARK, 'y', 0.08, 0.04, x0 + 0.16, y1 + 0.03, -0.82, 14).pipe(GREY, [[x1 - 0.05, 1.62, z0 - 0.02], [x1 + 0.12, 1.66, z0 - 0.2], [x1 + 0.12, 1.6, z0 - 0.28]], 0.012, 8).box(DARK, x1 + 0.09, x1 + 0.13, 1.3, 1.62, z0 - 0.38, z0 - 0.2, 0.02);
    // seat, levers and somebody driving
    k.box(SEAT, -0.05, 0.42, 0.72, 0.9, -1.05, -0.6, 0.06).box(SEAT, -0.16, -0.02, 0.85, 1.5, -1.04, -0.61, 0.06).box(DARK, 0.0, 0.5, 0.66, 0.96, -1.18, -1.07, 0.03).box(DARK, 0.0, 0.5, 0.66, 0.96, -0.58, -0.47, 0.03).rod(DARK, 'y', 0.015, 0.22, 0.46, 1.06, -1.12, 8).rod(DARK, 'y', 0.015, 0.22, 0.46, 1.06, -0.53, 8).rod(DARK, 'y', 0.012, 0.5, 0.86, 0.9, -0.76, 8).rod(DARK, 'y', 0.012, 0.5, 0.86, 0.9, -0.88, 8);
    k.box(VEST, 0.0, 0.24, 0.88, 1.36, -1.0, -0.65, 0.09).box(SEAT, 0.05, 0.6, 0.86, 1.0, -0.99, -0.85, 0.06).box(SEAT, 0.05, 0.6, 0.86, 1.0, -0.8, -0.66, 0.06).box(SEAT, 0.48, 0.62, 0.64, 0.98, -0.98, -0.68, 0.05); for (const s of [-1, 1]) k.pipe(VEST, [[0.12, 1.27, -0.825 + s * 0.19], [0.18, 1.06, -0.825 + s * 0.27], [0.45, 1.13, -0.825 + s * 0.285]], 0.055, 8); k.raw(new THREE.SphereGeometry(0.115, 14, 10).scale(1, 1.12, 0.95).translate(0.14, 1.53, -0.825), SKIN).raw(new THREE.SphereGeometry(0.135, 14, 8, 0, 6.3, 0, 1.55).translate(0.13, 1.56, -0.825), HAT).rod(HAT, 'y', 0.16, 0.012, 0.16, 1.57, -0.825, 16);
    // rails and hoses
    k.pipe(GREY, [[0.55, 1.02, 1.24], [0.55, 1.36, 1.24], [-0.4, 1.4, 1.24], [-0.5, 1.2, 1.24]], 0.018, 18).pipe(GREY, [[-1.6, 1.24, 1.2], [-1.6, 1.5, 1.2], [-0.8, 1.5, 1.2], [-0.7, 1.24, 1.2]], 0.018, 18); for (const z of [0.0, 0.08, 0.16]) k.pipe(RUBBER, [[-0.3, 0.95, z], [0.1, 1.15, z], [0.5, 1.05, z], [0.75, 0.95, z]], 0.022, 12);
    G.house = k.done();
    const gl = kit(), P = ['#ffffff', 0, 0, 0]; gl.box(P, x0 + 0.1, 0.4, 0.98, y1 - 0.12, z0 + 0.025, z0 + 0.04, 0).box(P, 0.46, x1 - 0.1, 0.68, y1 - 0.12, z0 + 0.025, z0 + 0.04, 0).box(P, x0 + 0.1, x1 - 0.1, 0.98, y1 - 0.12, z1 - 0.04, z1 - 0.025, 0).box(P, x0 + 0.02, x0 + 0.035, 1.0, y1 - 0.12, z0 + 0.08, z1 - 0.08, 0).plate(P, [[x1 - 0.03, 0.66], [x1 - 0.02, 0.66], [x1 - 0.04, 1.4], [x1 - 0.17, y1 - 0.1], [x1 - 0.18, y1 - 0.1], [x1 - 0.05, 1.4]], z0 + 0.08, z1 - 0.08, 0); G.glass = gl.done();
  }
  { // boom: a bent box section with a pin at each end
    const top = curve([[-0.13, 0.12], [0.5, 0.62], [1.7, 1.28], [2.35, 1.38], [3.4, 0.92], [4.75, 0.17]], 26), low = curve([[4.72, -0.17], [3.5, 0.3], [2.5, 0.68], [1.95, 0.66], [0.9, 0.2], [0.02, -0.18]], 26), k = kit().plate(PAINT, [...top, ...low], -0.2, 0.2, 0.03);
    k.rod(WORN, 'z', 0.08, 0.5, 0, 0, 0, 16).rod(DARK, 'z', 0.17, 0.44, 0, 0, 0, 18).rod(WORN, 'z', 0.07, 0.52, BOOM, 0, 0, 16).rod(DARK, 'z', 0.14, 0.46, BOOM, 0, 0, 18).rod(WORN, 'z', 0.06, 0.86, 2.1, 0.78, 0, 14).rod(DARK, 'z', 0.12, 0.5, 2.1, 0.78, 0, 16); for (const z of [-0.09, 0.09]) k.plate(PAINT, [[2.05, 1.28], [2.65, 1.22], [2.42, 1.6], [2.28, 1.6]], z - 0.025, z + 0.025, 0.006); k.rod(WORN, 'z', 0.045, 0.3, 2.35, 1.5, 0, 12);
    for (const z of [-0.13, 0.13]) k.pipe(STEEL, [[0.5, 0.72, z], [1.7, 1.36, z], [2.35, 1.45, z * 1.3], [3.4, 1.0, z], [4.4, 0.47, z]], 0.02, 26); k.box(LAMP, 2.0, 2.12, 0.56, 0.66, -0.3, -0.22, 0.02); G.boom = k.done();
  }
  { // stick
    const k = kit().plate(PAINT, [[-0.82, 0.02], [-0.8, 0.2], [-0.1, 0.24], [0.25, 0.3], [2.62, 0.13], [2.82, 0.08], [2.82, -0.1], [2.62, -0.13], [0.3, -0.2], [-0.12, -0.18]], -0.15, 0.15, 0.025); k.rod(WORN, 'z', 0.06, 0.42, STICK, 0, 0, 16).rod(DARK, 'z', 0.12, 0.34, STICK, 0, 0, 16).rod(WORN, 'z', 0.045, 0.4, -0.72, 0.1, 0, 12).rod(WORN, 'z', 0.045, 0.4, 2.22, 0.04, 0, 12); for (const z of [-0.08, 0.08]) k.plate(PAINT, [[0.05, 0.24], [0.6, 0.22], [0.4, 0.52], [0.26, 0.52]], z - 0.022, z + 0.022, 0.006); k.rod(WORN, 'z', 0.04, 0.26, 0.33, 0.44, 0, 12).pipe(RUBBER, [[-0.3, 0.3, 0.1], [0.0, 0.42, 0.13], [0.25, 0.4, 0.13]], 0.02, 10); G.stick = k.done();
  }
  { // bucket: pin at 0, teeth at x = 1.3, open towards -y
    const shell = curve([[0.16, -0.1], [-0.12, 0.2], [-0.02, 0.56], [0.3, 0.8], [0.72, 0.74], [1.02, 0.4], [1.16, 0.04]], 22), k = kit(), W = 0.52, off = (d) => shell.map((p, i) => { const a = shell[Math.max(0, i - 1)], b = shell[Math.min(shell.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [p[0] + ((b[1] - a[1]) / l) * -d, p[1] + ((b[0] - a[0]) / l) * d]; });
    k.plate(STEEL, [...shell, ...off(-0.045).reverse()], -W, W, 0.004); for (const s of [-1, 1]) k.plate(DARK, shell, s * W - 0.022, s * W + 0.022, 0.004).plate(WORN, [[1.0, 0.42], [1.2, 0.05], [1.12, -0.02], [0.9, 0.36]], s * W - 0.04, s * W + 0.04, 0.006); k.box(WORN, 1.06, 1.24, -0.005, 0.045, -W - 0.02, W + 0.02, 0.01);
    for (let i = 0; i < 5; i++) { const z = -0.44 + i * 0.22; k.plate(WORN, [[1.12, 0.07], [1.22, 0.07], [1.4, 0.0], [1.22, -0.03], [1.12, -0.03]], z - 0.045, z + 0.045, 0.008); } for (const z of [-0.2, 0.2]) k.plate(DARK, [[-0.12, 0.05], [0.02, -0.12], [0.16, -0.06], [0.12, 0.3], [0.05, 0.56], [-0.06, 0.52]], z - 0.03, z + 0.03, 0.006); k.rod(WORN, 'z', 0.055, 0.5, 0, 0, 0, 14).rod(WORN, 'z', 0.045, 0.5, -0.02, 0.44, 0, 14); for (const x of [0.25, 0.62]) k.box(DARK, x, x + 0.08, 0.72, 0.83, -W, W, 0.01); G.bucket = k.done();
    // a load of earth, heaped above the lip
    const e = mergeVertices(new THREE.IcosahedronGeometry(1, 5).deleteAttribute('uv').deleteAttribute('normal')).scale(0.56, 0.42, 0.5), p = e.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = 1 + 0.12 * Math.sin(x * 19 + z * 23) * Math.sin(y * 17 + z * 13); p.setXYZ(i, x * n + 0.52, y * n + 0.16, z * n); } e.computeVertexNormals(); G.load = e;
  }
  for (const [name, r, len, rod] of [['boomRam', 0.085, 1.25, 1.3], ['stickRam', 0.09, 1.65, 1.75], ['bucketRam', 0.07, 1.35, 1.3]]) { G[name] = [kit().rod(DARK, 'x', r, len, len / 2 + 0.06, 0, 0, 16).rod(GREY, 'x', r * 1.16, 0.09, len + 0.03, 0, 0, 16).rod(WORN, 'z', r * 0.95, r * 2.1, 0, 0, 0, 14).pipe(RUBBER, [[0.18, r, 0], [0.3, r + 0.05, 0], [len - 0.2, r + 0.04, 0], [len - 0.08, r, 0]], 0.016, 10).done(), kit().rod(CHROME, 'x', r * 0.55, rod, rod / 2 + 0.05, 0, 0, 14).rod(WORN, 'z', r * 0.85, r * 2, 0, 0, 0, 14).done()]; }
  { const link = (len, z) => { const k = kit(); for (const s of [-1, 1]) k.box(DARK, -0.05, len + 0.05, -0.045, 0.045, s * z - 0.02, s * z + 0.02, 0.015); return k.rod(WORN, 'z', 0.035, z * 2 + 0.08, len, 0, 0, 10).done(); }; G.rocker = link(0.56, 0.2); G.link = link(0.5, 0.12); }
  return G;
}
export function machineMaterial(paint, belt) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, envMapIntensity: 1 }), u = { paint: { value: new THREE.Color(paint) }, roll: { value: 0 } }; m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 pbr; varying vec3 vPbr; varying vec3 vO;' + (belt ? '\nattribute float along; uniform float roll;' : '')).replace('#include <begin_vertex>', '#include <begin_vertex>\nvPbr = pbr; vO = position;');
    if (belt) s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', `
      float q = mod(along + roll, ${LOOP.toFixed(5)}), T = ${TL.toFixed(3)}, R = ${TR.toFixed(3)}, A = 3.14159265 * R; vec2 c; float t;
      if (q < T) { c = vec2(T * .5 - q, 0.); t = 3.14159265; } else if (q < T + A) { t = 3.14159265 - (q - T) / R; c = vec2(-T * .5 - sin((q - T) / R) * R, R - cos((q - T) / R) * R); } else if (q < 2. * T + A) { c = vec2(-T * .5 + q - T - A, 2. * R); t = 0.; } else { float e = (q - 2. * T - A) / R; t = -e; c = vec2(T * .5 + sin(e) * R, R + cos(e) * R); }
      mat2 turn = mat2(cos(t), sin(t), -sin(t), cos(t)); vec3 objectNormal = vec3(turn * normal.xy, normal.z);`).replace('#include <begin_vertex>', 'vec3 transformed = vec3(turn * position.xy + c, position.z);').replace('vO = position;', 'vO = transformed;').replace('vec3 transformed = vec3(turn * position.xy + c, position.z);', 'vec3 transformed = vec3(turn * position.xy + c, position.z); vPbr = pbr; vO = transformed;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vPbr; varying vec3 vO; uniform vec3 paint;
      float h1(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); } float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(h1(i), h1(i + vec3(1,0,0)), f.x), mix(h1(i + vec3(0,1,0)), h1(i + vec3(1,1,0)), f.x), f.y), mix(mix(h1(i + vec3(0,0,1)), h1(i + vec3(1,0,1)), f.x), mix(h1(i + vec3(0,1,1)), h1(i + vec3(1,1,1)), f.x), f.y), f.z); } float grime;`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, paint, vPbr.z); grime = smoothstep(.52, .8, n3(vO * 2.6) * .4 + n3(vO * 9.) * .35 + n3(vO * 31.) * .25); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.25, .17, .10), grime * (vPbr.y > .95 ? .1 : .34));')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(vPbr.x, .95, grime * .7);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vPbr.y * (1. - grime * .7);');
  }; m.customProgramCacheKey = () => 'digger' + (belt ? 'b' : ''); return m;
}
// Lettering on the boom and the counterweight, in a colour that shows on the machine's own.
const DECALS = {}, decal = (ink) => DECALS[ink] || (DECALS[ink] = (() => { const c = document.createElement('canvas'); c.width = 512; c.height = 160; const g = c.getContext('2d'); g.fontStretch = 'expanded'; g.font = '900 150px Archivo'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = ink; g.fillText('DIG 15', 256, 88, 500); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }); })()), decalGeo = new THREE.PlaneGeometry(1, 0.3125);
export const glass = new THREE.MeshStandardMaterial({ color: '#8fb0b8', roughness: 0.04, metalness: 0.0, transparent: true, opacity: 0.26, envMapIntensity: 2.2, depthWrite: false });

// Where the wrist should be, against where the bucket is wanted: [time, forward, up from the ground, bucket angle]
const OPEN = [0, 1.95, -78], CARRY = [-0.1, 2.55, -188], DIGS = [[0, ...OPEN], [0.3, 0.8, 1.14, -66], [0.62, 0, 0.72, -104], [0.92, -0.55, 1.0, -165], [DIG_TIME, ...CARRY]], DUMPS = [[0, ...CARRY], [0.38, 0.35, 2.6, -62], [0.6, 0.35, 2.5, -40], [DUMP_TIME, ...OPEN]];
const key = (l, t) => { let i = 1; while (i < l.length - 1 && l[i][0] < t) i++; const a = l[i - 1], b = l[i], k = Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0]))), q = k * k * (3 - 2 * k); return [1, 2, 3].map((n) => a[n] + (b[n] - a[n]) * q); };
const V = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), E = new THREE.Vector3(), Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion();
const spot = (g, a, x, y, out) => { const c = Math.cos(a), s = Math.sin(a); out[0] = g[0] + x * c - y * s; out[1] = g[1] + x * s + y * c; return out; };

export function makeDigger(paint, touch, soilMat) {
  const g = geometry(), mat = machineMaterial(paint), root = new THREE.Group(), house = new THREE.Group(), mesh = (geo, m = mat, to = house) => { const o = new THREE.Mesh(geo, m); o.castShadow = !touch; o.receiveShadow = true; to.add(o); return o; }; root.add(house); house.position.y = 1.0;
  mesh(g.base, mat, root); const belts = [-1, 1].map((s) => { const m = machineMaterial(paint, true), o = mesh(g.belt, m, root); o.position.z = s * 1.22; o.castShadow = false; o.frustumCulled = false; return m; }); mesh(g.house); const gl = mesh(g.glass, glass); gl.castShadow = false; gl.renderOrder = 2;
  const boom = mesh(g.boom), stick = mesh(g.stick), bucket = mesh(g.bucket), load = mesh(g.load, soilMat, bucket), ram = (n, z) => { const l = [mesh(g[n][0]), mesh(g[n][1])]; l.forEach((o) => { o.position.z = z; }); return l; }, rams = [ram('boomRam', -0.3), ram('boomRam', 0.4), ram('stickRam', 0.05), ram('bucketRam', 0.05)], rocker = mesh(g.rocker), link = mesh(g.link); for (const o of [boom, stick, bucket, rocker, link]) o.position.z = 0.05; load.visible = false;
  { const l = new THREE.Color(paint).getHSL({}).l, m = decal(l > 0.7 || (l > 0.4 && /^#(f0|c9)/.test(paint)) ? '#1b1f22' : '#f7f8f5'), put = (to, w, x, y, z, ry, rz) => { const o = new THREE.Mesh(decalGeo, m); o.scale.setScalar(w); o.position.set(x, y, z); o.rotation.set(0, ry, rz, 'YXZ'); to.add(o); }; put(boom, 1.05, 3.1, 0.82, 0.206, 0, -0.42); put(boom, 1.05, 3.1, 0.82, -0.206, Math.PI, 0.42); put(house, 1.15, -2.585, 0.78, 0, -Math.PI / 2, 0); }
  let wx = 5, wy = 2, th = -1.4, roll = [0, 0], last = null, fill = 0, bounce = 0, tilt = new THREE.Quaternion(); const put = (o, p, a) => { o.position.x = p[0]; o.position.y = p[1]; o.rotation.z = a; }, stretch = (r, a, b) => { const t = Math.atan2(b[1] - a[1], b[0] - a[0]); put(r[0], a, t); put(r[1], b, t + Math.PI); };
  const pin = [0, 0], el = [0, 0], wr = [0, 0], A = [0, 0], B = [0, 0], C = [0, 0], D = [0, 0]; const tip = new THREE.Vector3();
  return {
    root, tip, dispose() { mat.dispose(); belts.forEach((m) => m.dispose()); },
    paint(c) { mat.userData.u.paint.value.set(c); belts.forEach((m) => m.userData.u.paint.value.set(c)); },
    // p: { x, z, h, s, r, v, phase, t, load }, ground: the height of the ground at a place
    update(p, dt, ground, time) {
      // stand on the ground, leaning with it
      const c = Math.cos(p.h), s = Math.sin(p.h), f = ground(p.x + c * 1.6, p.z + s * 1.6), b = ground(p.x - c * 1.6, p.z - s * 1.6), r = ground(p.x - s * 1.2, p.z + c * 1.2), l = ground(p.x + s * 1.2, p.z - c * 1.2); V.set(-(f - b) / 3.2, 1, -(r - l) / 2.4).normalize(); // up, in the machine's own axes
      Q.setFromAxisAngle(UP, -p.h).multiply(Q2.setFromUnitVectors(UP, V)); const first = !last; if (first) tilt.copy(Q); else tilt.slerp(Q, 1 - Math.exp(-dt * 10)); root.quaternion.copy(tilt); const y = (f + b + r + l) / 4; root.position.set(p.x, first ? y : root.position.y + (y - root.position.y) * (1 - Math.exp(-dt * 12)), p.z);
      const spin = first ? 0 : Math.atan2(Math.sin(p.h - last.h), Math.cos(p.h - last.h)), go = first ? 0 : (p.x - last.x) * c + (p.z - last.z) * s; if (Math.abs(go) < 2) { roll[0] += go + spin * 1.22; roll[1] += go - spin * 1.22; } belts.forEach((m, i) => { m.userData.u.roll.value = ((roll[i] % LOOP) + LOOP) % LOOP; });
      const work = p.phase !== IDLE || Math.abs(go) > 0.002; bounce += ((p.phase === DIGGING && p.t > 0.3 && p.t < 0.95 ? 1 : 0) - bounce) * Math.min(1, dt * 8); house.rotation.set(0, p.h - p.s, 0); house.position.y = 1.0 + Math.sin(time * 61 + p.x) * (work ? 0.0035 : 0.0015); root.rotateZ(Math.sin(time * 23) * 0.006 * bounce);
      // the arm
      const k = p.phase === DIGGING ? key(DIGS, p.t) : p.phase !== IDLE ? key(DUMPS, p.t) : p.load > 0 ? CARRY : OPEN, bx = p.x + Math.cos(p.s) * p.r, bz = p.z + Math.sin(p.s) * p.r, gy = ground(bx, bz), mid = ground(p.x + Math.cos(p.s) * (p.r - 1.5), p.z + Math.sin(p.s) * (p.r - 1.5)), up = p.phase === DIGGING ? gy : Math.max(gy, mid - 0.8) + (p.lift || 0);
      V.set(bx, up, bz).sub(root.position).applyQuaternion(Q.copy(root.quaternion).invert()); const reach = p.r + k[0], high = V.y - house.position.y + k[1], q = first ? 1 : 1 - Math.exp(-dt * (p.phase === IDLE ? 7 : 16)); wx += (reach - wx) * q; wy += (high - wy) * q; th += (k[2] * RAD - th) * q;
      pin[0] = FOOT[0]; pin[1] = FOOT[1]; let dx = wx - pin[0], dy = wy - pin[1], d = Math.hypot(dx, dy); const far = BOOM + STICK - 0.05; if (d > far) { dx *= far / d; dy *= far / d; d = far; } if (d < 2.4) { dx *= 2.4 / d; dy *= 2.4 / d; d = 2.4; }
      const a1 = Math.atan2(dy, dx) + Math.acos((BOOM * BOOM + d * d - STICK * STICK) / (2 * BOOM * d)); spot(pin, a1, BOOM, 0, el); wr[0] = pin[0] + dx; wr[1] = pin[1] + dy; const a2 = Math.atan2(wr[1] - el[1], wr[0] - el[0]); put(boom, pin, a1); put(stick, el, a2); put(bucket, wr, th);
      A[0] = 1.08; A[1] = 0.3; spot(pin, a1, 2.1, 0.78, B); stretch(rams[0], A, B); stretch(rams[1], A, B); spot(pin, a1, 2.35, 1.5, A); spot(el, a2, -0.72, 0.1, B); stretch(rams[2], A, B);
      // bucket linkage: a rocker on the stick and a link to the bucket, meeting where the ram pushes
      spot(el, a2, 2.22, 0.04, C); spot(wr, th, -0.02, 0.44, D); { const ex = D[0] - C[0], ey = D[1] - C[1], e = Math.max(0.12, Math.min(1.05, Math.hypot(ex, ey))), t = Math.atan2(ey, ex), v = Math.acos(Math.max(-1, Math.min(1, (0.56 * 0.56 + e * e - 0.25) / (2 * 0.56 * e)))), j = t + v; spot(C, j, 0.56, 0, B); put(rocker, C, j); put(link, B, Math.atan2(D[1] - B[1], D[0] - B[0])); spot(el, a2, 0.33, 0.44, A); stretch(rams[3], A, B); }
      const want = p.load > 0 && !(p.phase !== IDLE && p.phase !== DIGGING && p.t > 0.3) ? 0.62 + 0.38 * Math.min(1, p.load / 380) : 0; fill += (want - fill) * Math.min(1, dt * 14); load.visible = fill > 0.05; load.scale.setScalar(Math.max(0.05, fill)); root.updateMatrixWorld(true); tip.set(1.1, 0, 0).applyMatrix4(bucket.matrixWorld);
      last = { x: p.x, z: p.z, h: p.h };
    },
    reset() { last = null; },
  };
}
