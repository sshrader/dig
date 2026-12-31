// The ground you dig. One mesh whose heights follow the rules' ground, sliding to each change instead of jumping, and a material that shows
// what is underneath: packed surface, topsoil, clay, the grey gravel with the gold in it, and bedrock, by how deep the cut is. Loose spoil looks loose.
import * as THREE from 'three';
import { N, HALF, CELL } from '../../shared/sim.js';

// Tiling noise, drawn once: fine grain, pebbles and broad patches in the three channels.
function gritTexture(size) {
  const lattice = (n) => Float32Array.from({ length: n * n }, () => Math.random()), smooth = (t) => t * t * (3 - 2 * t);
  const layer = (n) => { const l = lattice(n); return (x, y) => { const a = (x / size) * n, b = (y / size) * n, i = Math.floor(a), j = Math.floor(b), u = smooth(a - i), v = smooth(b - j), g = (p, q) => l[(q % n) * n + (p % n)]; return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v; }; };
  const a = [8, 16, 32, 64, 128].map(layer), broad = [4, 8, 16].map(layer), stones = Array.from({ length: 260 }, () => [Math.random() * size, Math.random() * size, 2 + Math.random() ** 3 * 9, 0.6 + Math.random() * 0.4, Math.random() * 3.14]), peb = new Float32Array(size * size);
  for (const [x, y, r, k, t] of stones) for (let j = -Math.ceil(r); j <= r; j++) for (let i = -Math.ceil(r); i <= r; i++) { const u = i * Math.cos(t) + j * Math.sin(t), v = (j * Math.cos(t) - i * Math.sin(t)) * 1.35, d = 1 - (u * u + v * v) / (r * r); if (d <= 0) continue; const p = ((Math.floor(y + j) + size) % size) * size + ((Math.floor(x + i) + size) % size); peb[p] = Math.max(peb[p], d * d * (3 - 2 * d) * k); }
  const d = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const k = y * size + x; let f = 0, w = 0.5, s = 0; for (const l of a) { f += l(x, y) * w; s += w; w *= 0.72; } const b = broad[0](x, y) * 0.5 + broad[1](x, y) * 0.3 + broad[2](x, y) * 0.2; d[k * 4] = Math.max(0, Math.min(255, ((f / s - 0.5) * 1.9 + 0.5) * 255)); d[k * 4 + 1] = peb[k] * 255; d[k * 4 + 2] = Math.max(0, Math.min(255, ((b - 0.5) * 1.8 + 0.5) * 255)); d[k * 4 + 3] = 255; }
  const t = new THREE.DataTexture(d, size, size); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}
const RIM = []; for (let i = 0; i < 8; i++) for (const r of [2, 5]) RIM.push([Math.round(Math.cos(i * 0.785) * r), Math.round(Math.sin(i * 0.785) * r), r * 0.5]);
const c = (s) => { const v = new THREE.Color(s); return `vec3(${v.r.toFixed(4)}, ${v.g.toFixed(4)}, ${v.b.toFixed(4)})`; };
export function soilMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 0 }), grit = { value: gritTexture(512) };
  m.onBeforeCompile = (s) => {
    s.uniforms.tGrit = grit;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 soil; varying vec3 vSoil; varying vec3 vW; varying vec3 vWN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSoil = soil; vW = position; vWN = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D tGrit; varying vec3 vSoil; varying vec3 vW; varying vec3 vWN;
      vec3 tri(vec3 p, vec3 w) { return texture2D(tGrit, p.xz).rgb * w.y + texture2D(tGrit, p.zy).rgb * w.x + texture2D(tGrit, p.xy).rgb * w.z; }
      float soilBump, soilWet;`)
      .replace('#include <color_fragment>', `
      vec3 wn = abs(normalize(vWN)); wn = pow(wn, vec3(4.)); wn /= wn.x + wn.y + wn.z;
      vec3 near = tri(vW * .62, wn), mid = tri(vW * .17 + .37, wn); vec2 far = texture2D(tGrit, vW.xz * .021).bg;
      float loose = clamp(vSoil.y * 5., 0., 1.), deep = vSoil.x - vW.y, d = deep + (mid.b - .5) * .28 + (near.r - .5) * .1, cut = smoothstep(.03, .14, deep + (near.r - .5) * .06);
      vec3 packed = mix(${c('#8d7a5e')}, ${c('#a8987c')}, mid.r) * (.82 + .36 * near.r); packed = mix(packed, ${c('#6f5f49')}, smoothstep(.45, .75, far.x) * .6);
      packed = mix(packed, ${c('#aaa59a')}, smoothstep(.35, .8, near.g) * .7);
      float edge = max(abs(vW.x), abs(vW.z)), green = smoothstep(.70, .86, far.x * .6 + mid.b * .4 + smoothstep(62., 84., edge) * .5);
      packed = mix(packed, mix(${c('#535e30')}, ${c('#7f8449')}, near.r * .5 + far.x * .5) * (.8 + .35 * mid.r), green * (.3 + .6 * smoothstep(.3, .6, near.r + smoothstep(66., 84., edge) * .5)));
      vec3 layer = ${c('#3d2c1f')}; layer = mix(layer, ${c('#8c5732')}, smoothstep(.2, .34, d)); layer = mix(layer, ${c('#a9784a')}, smoothstep(.72, .86, d)); float gravel = smoothstep(1.02, 1.16, d); layer = mix(layer, mix(${c('#6d6e68')}, ${c('#8b8778')}, mid.r), gravel); layer = mix(layer, ${c('#a8a59a')}, gravel * smoothstep(.25, .7, near.g)); layer = mix(layer, ${c('#5f5548')}, gravel * smoothstep(.35, .8, mid.g) * .8); float rock = smoothstep(2.24, 2.34, d + (mid.r - .5) * .06); layer = mix(layer, mix(${c('#33383d')}, ${c('#4d545a')}, mid.r), rock);
      layer *= .78 + .3 * near.r + .22 * mid.r - .12 * sin(d * 38. + mid.r * 7.) * wn.x - .12 * sin(d * 38. + mid.r * 7.) * wn.z; layer = mix(layer, ${c('#8f8a80')}, smoothstep(.45, .9, near.g) * .55);
      vec3 heap = mix(${c('#5d3f29')}, ${c('#96693f')}, clamp(mid.r * .9 + near.r * .35 - .1, 0., 1.)) * (.66 + .6 * near.r); heap = mix(heap, ${c('#8d867a')}, smoothstep(.4, .9, near.g) * .5);
      vec3 ground = mix(mix(packed, layer, cut), heap, loose);
      soilWet = cut * (1. - loose) * smoothstep(.3, 2.6, deep); ground *= 1. - soilWet * .22 - .1 * cut;
      float fine = smoothstep(.02, .006, length(fwidth(vW))); // grain smaller than a dot on the screen only makes specks
      soilBump = near.r * (.026 + .04 * loose + .02 * cut) * (.35 + .65 * fine) + near.g * .022 * fine + mid.r * (.05 + .07 * loose) + mid.g * .05 * max(loose, cut);
      diffuseColor.rgb *= ground * (1. - .35 * vSoil.z);`)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= 1. - .75 * vSoil.z; reflectedLight.indirectSpecular *= 1. - .9 * vSoil.z;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = 1. - soilWet * .38;')
      .replace('#include <normal_fragment_maps>', `
      { vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1); vec3 g = sign(det) * (dFdx(soilBump) * r1 + dFdy(soilBump) * r2); normal = normalize(abs(det) * normal - g * smoothstep(90., 20., length(vViewPosition))); }`);
  };
  return m;
}

export function makeTerrain(scene, touch) {
  const mat = soilMaterial(), pos = new Float32Array(N * N * 3), nor = new Float32Array(N * N * 3), soil = new Float32Array(N * N * 3), index = new Uint32Array((N - 1) * (N - 1) * 6), shown = new Float32Array(N * N); let g = null, box = null;
  for (let j = 0, q = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) { const k = j * N + i; if ((i + j) % 2) index.set([k, k + N, k + 1, k + 1, k + N, k + N + 1], q); else index.set([k, k + N, k + N + 1, k, k + N + 1, k + 1], q); q += 6; }
  const geo = new THREE.BufferGeometry(), at = (a, n) => { const b = new THREE.BufferAttribute(a, n); b.setUsage(THREE.DynamicDrawUsage); return b; }; geo.setAttribute('position', at(pos, 3)); geo.setAttribute('normal', at(nor, 3)); geo.setAttribute('soil', at(soil, 3)); geo.setIndex(new THREE.BufferAttribute(index, 1)); geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 80);
  const mesh = new THREE.Mesh(geo, mat); mesh.receiveShadow = true; mesh.castShadow = !touch; mesh.frustumCulled = false; scene.add(mesh);
  // Outside the pit the ground carries on from the edge and rolls away into fields.
  const steps = [0, 0.6, 2, 5, 11, 24, 50, 100, 190, 330], rim = []; for (let i = 0; i < N - 1; i++) rim.push([i, 0]); for (let j = 0; j < N - 1; j++) rim.push([N - 1, j]); for (let i = N - 1; i > 0; i--) rim.push([i, N - 1]); for (let j = N - 1; j > 0; j--) rim.push([0, j]);
  const oPos = new Float32Array(rim.length * steps.length * 3), oGeo = new THREE.BufferGeometry(), oIdx = []; oGeo.setAttribute('position', new THREE.BufferAttribute(oPos, 3)); oGeo.setAttribute('soil', new THREE.BufferAttribute(new Float32Array(rim.length * steps.length * 3), 3));
  for (let s = 0; s < steps.length - 1; s++) for (let i = 0; i < rim.length; i++) { const n = (i + 1) % rim.length, a = s * rim.length + i, b = s * rim.length + n, e = a + rim.length, f = b + rim.length; oIdx.push(a, b, e, b, f, e); } oGeo.setIndex(oIdx); const outer = new THREE.Mesh(oGeo, mat); outer.receiveShadow = true; outer.frustumCulled = false; scene.add(outer);
  const roll = (x, z) => Math.sin(x * 0.021 + 1) * Math.cos(z * 0.018) * 3 + Math.sin(x * 0.008 - z * 0.011) * 7;
  function outside(x, z) { const cx = Math.max(-HALF, Math.min(HALF, x)), cz = Math.max(-HALF, Math.min(HALF, z)), d = Math.hypot(x - cx, z - cz), k = Math.min(1, Math.max(0, d - 12) / 60), i = Math.round((cx + HALF) / CELL), j = Math.round((cz + HALF) / CELL); return (g ? g.first[j * N + i] / 100 : 0) * (1 - k) + roll(x, z) * k * k * 0.6; }

  function write(i0, j0, i1, j1) {
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * N + i; pos[k * 3 + 1] = shown[k]; soil[k * 3 + 1] = g.loose[k] / 100; }
    for (let j = Math.max(0, j0 - 1); j <= Math.min(N - 1, j1 + 1); j++) for (let i = Math.max(0, i0 - 1); i <= Math.min(N - 1, i1 + 1); i++) { const k = j * N + i, x = shown[k - (i ? 1 : 0)] - shown[k + (i < N - 1 ? 1 : 0)], z = shown[k - (j ? N : 0)] - shown[k + (j < N - 1 ? N : 0)], l = Math.hypot(x, 1, z); nor[k * 3] = x / l; nor[k * 3 + 1] = 1 / l; nor[k * 3 + 2] = z / l; }
    // How much sky each spot cannot see, judged by how far the ground around stands above it.
    const c = (v) => Math.max(0, Math.min(N - 1, v)); for (let j = c(j0 - 5); j <= c(j1 + 5); j++) for (let i = c(i0 - 5); i <= c(i1 + 5); i++) { const k = j * N + i, y = shown[k]; let s = 0; for (const [u, v, d] of RIM) s += Math.max(0, Math.min(1.4, (shown[c(j + v) * N + c(i + u)] - y) / d - 0.06)); soil[k * 3 + 2] = Math.min(0.85, s / 13); }
    const a = c(j0 - 5) * N, n = (c(j1 + 5) + 1) * N - a; for (const [name, w] of [['position', 3], ['normal', 3], ['soil', 3]]) { const t = geo.attributes[name]; t.addUpdateRange(a * w, n * w); t.needsUpdate = true; }
  }
  return {
    load(ground) {
      g = ground; box = null; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i; shown[k] = g.h[k] / 100; pos[k * 3] = i * CELL - HALF; pos[k * 3 + 2] = j * CELL - HALF; soil[k * 3] = g.first[k] / 100; } write(0, 0, N - 1, N - 1);
      const os = oGeo.attributes.soil.array; steps.forEach((d, s) => rim.forEach(([i, j], q) => { const x = i * CELL - HALF, z = j * CELL - HALF, l = Math.max(Math.abs(x), Math.abs(z)), dx = Math.abs(x) > HALF - 0.01 ? Math.sign(x) : (x / l) * 0.9 * Math.min(1, d / 40), dz = Math.abs(z) > HALF - 0.01 ? Math.sign(z) : (z / l) * 0.9 * Math.min(1, d / 40), px = x + dx * d, pz = z + dz * d, k = s * rim.length + q, y = outside(px, pz); oPos.set([px, y, pz], k * 3); os[k * 3] = y; })); oGeo.attributes.position.needsUpdate = oGeo.attributes.soil.needsUpdate = true; oGeo.computeVertexNormals(); { const n = oGeo.attributes.normal.array; for (let q = 0; q < rim.length; q++) { const k = rim[q][1] * N + rim[q][0]; n.set(nor.subarray(k * 3, k * 3 + 3), q * 3); } }
    },
    touched(b) { box = box ? [Math.min(box[0], b[0]), Math.min(box[1], b[1]), Math.max(box[2], b[2]), Math.max(box[3], b[3])] : b.slice(); },
    update(dt) {
      if (!box) return; const q = 1 - Math.exp(-dt * 9); let still = true; const [i0, j0, i1, j1] = box; for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * N + i, to = g.h[k] / 100, d = to - shown[k]; if (Math.abs(d) < 0.004) shown[k] = to; else { shown[k] += d * q; still = false; } } write(i0, j0, i1, j1); if (still) box = null;
    },
    h(x, z) { if (Math.abs(x) >= HALF || Math.abs(z) >= HALF) return outside(x, z); const a = Math.min(N - 1.001, (x + HALF) / CELL), b = Math.min(N - 1.001, (z + HALF) / CELL), i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j, k = j * N + i; return (shown[k] * (1 - u) + shown[k + 1] * u) * (1 - v) + (shown[k + N] * (1 - u) + shown[k + N + 1] * u) * v; },
    deep(x, z) { const i = Math.round((x + HALF) / CELL), j = Math.round((z + HALF) / CELL), k = Math.max(0, Math.min(N - 1, j)) * N + Math.max(0, Math.min(N - 1, i)); return g ? (g.first[k] - g.h[k]) / 100 : 0; },
  };
}
