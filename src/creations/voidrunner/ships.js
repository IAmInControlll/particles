import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { glow, lightStrip, canvasTexture, rng, sign, lightCone } from "./kit.js";
import { surface, boxUV, craft, craftParts, prop } from "./models.js";

// Flyable hulls and the structures they fly around. Every ship builder
// returns a Group with nose toward -Z.
// userData carries what the flight mode needs: nozzle and muzzle
// positions in local space, and setThrust(0..1) to drive the engine glow.

// Skin a row of superellipse cross-sections along Z into one smooth hull.
// Section: [z, halfWidth, halfHeight, centreY = 0, exponent = 2.4, centreX = 0].
// Exponent 2 is an ellipse; higher values square the section off.
export function loft(sections, { seg = 28, capStart = true, capEnd = true } = {}) {
  const pos = [], uv = [], idx = [];
  const n = sections.length;
  const z0 = sections[0][0], z1 = sections[n - 1][0];
  const ring = (sec, out) => {
    const [z, w, h, y = 0, e = 2.4, x = 0] = sec;
    for (let j = 0; j <= seg; j++) {
      const a = (j / seg) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      out.push(x + Math.sign(c) * Math.abs(c) ** (2 / e) * w, y + Math.sign(s) * Math.abs(s) ** (2 / e) * h, z);
      uv.push(j / seg, (z - z0) / (z1 - z0));
    }
  };
  for (const sec of sections) ring(sec, pos);
  const row = seg + 1;
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * row + j, b = a + 1, c = a + row, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const skinVerts = pos.length / 3;
  const cap = (sec, flip) => {
    const base = pos.length / 3;
    ring(sec, pos);
    const [z, , , y = 0, , x = 0] = sec;
    const centre = pos.length / 3;
    pos.push(x, y, z);
    uv.push(0.5, 0.5);
    for (let j = 0; j < seg; j++) idx.push(centre, flip ? base + j + 1 : base + j, flip ? base + j : base + j + 1);
  };
  if (capStart) cap(sections[0], true);
  if (capEnd) cap(sections[n - 1], false);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // the UV seam duplicates a column of vertices; give both copies one normal
  const nm = g.attributes.normal;
  for (let i = 0; i < skinVerts / row; i++) {
    const a = i * row, b = a + seg;
    const x = nm.getX(a) + nm.getX(b), y = nm.getY(a) + nm.getY(b), z = nm.getZ(a) + nm.getZ(b);
    const l = Math.hypot(x, y, z) || 1;
    nm.setXYZ(a, x / l, y / l, z / l);
    nm.setXYZ(b, x / l, y / l, z / l);
  }
  return g;
}

// Flat plate from an outline in the XZ plane, thickness along Y.
function plate(outline, thick, bevel = 0.03) {
  const s = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, z)));
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1 });
  g.rotateX(Math.PI / 2);
  g.translate(0, thick / 2, 0);
  return g;
}

// Upright fin from an outline in the ZY plane, thickness along X.
function fin(outline, thick, bevel = 0.02) {
  const s = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1 });
  g.rotateY(-Math.PI / 2);
  g.translate(thick / 2, 0, 0);
  return g;
}

function retile(tex, u, v) {
  const t = tex.clone();
  t.repeat.set(u, v);
  t.needsUpdate = true;
  return t;
}

const hdr = (hex, k) => new THREE.Color(hex).multiplyScalar(k);

// Build a ship out of many pieces but draw it as a few. Pieces are grouped by
// `chunk`, and each chunk becomes one mesh per material, pivoting about its
// own middle, so a ship also comes apart along its chunks when it blows up.
function assembly() {
  const chunks = new Map(), o = new THREE.Object3D();
  const queue = (chunk, mat, geo) => {
    const key = `${chunk}|${mat.uuid}`;
    if (!chunks.has(key)) chunks.set(key, { mat, list: [] });
    chunks.get(key).list.push(geo);
  };
  const place = (g, [x = 0, y = 0, z = 0] = [], [rx = 0, ry = 0, rz = 0] = [], mirror = false) => {
    o.position.set(x, y, z);
    o.rotation.set(rx, ry, rz);
    o.updateMatrix();
    g.applyMatrix4(o.matrix);
    if (!mirror) return g;
    const m = g.clone().scale(-1, 1, 1), p = m.attributes;
    for (const a of [p.position, p.normal, p.uv]) for (let i = 0; i < a.count; i += 3) for (let k = 0; k < a.itemSize; k++) {
      const t = a.getComponent(i, k);
      a.setComponent(i, k, a.getComponent(i + 1, k));
      a.setComponent(i + 1, k, t);
    }
    return m;
  };
  const A = {
    // geometry in a tiled material; both = also mirrored across X
    add(mat, geo, at, rot, { chunk = "hull", both = false } = {}) {
      const g = place(boxUV(geo, mat.userData.tile), at, rot);
      queue(chunk, mat, g);
      if (both) queue(`${chunk}-`, mat, place(g.clone(), [], [], true));
      return A;
    },
    // a real spacecraft part, repainted
    part(name, len, mat, at, rot, { chunk = "hull", both = false, only } = {}) {
      const [[, geo]] = craftParts(name, len, { mat, only });
      place(geo, at, rot);
      queue(chunk, mat, geo);
      if (both) queue(`${chunk}-`, mat, place(geo.clone(), [], [], true));
      return A;
    },
    build(g = new THREE.Group()) {
      const c = new THREE.Vector3();
      for (const { mat, list } of chunks.values()) {
        const geo = mergeGeometries(list);
        geo.computeBoundingBox();
        geo.boundingBox.getCenter(c);
        const m = new THREE.Mesh(geo.translate(-c.x, -c.y, -c.z), mat);
        m.position.copy(c);
        m.castShadow = m.receiveShadow = true;
        g.add(m);
      }
      return g;
    },
  };
  return A;
}

// Shared paint. Made once, after the surfaces have loaded.
let paints;
const paint = () => (paints ??= {
  courier: surface("metal_plate_02", { color: "#f3efe2", tile: 5, metal: 0.25, rough: 0.75, bump: 0.7 }),
  orange: surface("green_metal_rust", { color: "#ff6a1c", tile: 3, metal: 0.2, rough: 0.8 }),
  steel: surface("green_metal_rust", { color: "#b3b7b9", tile: 3, metal: 0.8, rough: 0.6, bump: 0.6 }),
  dark: surface("metal_plate_02", { color: "#4a4e52", tile: 2.5, metal: 0.6, rough: 0.7 }),
  gnaw: surface("metal_plate_02", { color: "#8f6a55", tile: 4, metal: 0.35, rough: 0.9, bump: 1.3 }),
  gnawRed: surface("green_metal_rust", { color: "#c8432a", tile: 3.5, metal: 0.2, rough: 0.9, bump: 1.3 }),
  gnawBare: surface("rusty_metal_02", { color: "#c9c4ba", tile: 3, metal: 0.45, rough: 0.8 }),
  ribbed: surface("factory_wall", { color: "#b29a78", tile: 3, metal: 0.3, rough: 0.8, bump: 1.4, side: THREE.DoubleSide }),
});

// Additive exhaust flame: a tapered tube, bright where it faces the eye,
// fading toward the tail. Length is driven by scaling the mesh along Z.
function flame(radius, color) {
  const geo = new THREE.CylinderGeometry(radius * 0.12, radius, 1, 20, 6, true);
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0, 0.5);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uCol: { value: new THREE.Color(color) }, uPow: { value: 1 } },
    vertexShader: /* glsl */ `
      varying float vT; varying vec3 vN; varying vec3 vV;
      void main() {
        vT = position.z;
        vN = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uCol; uniform float uPow;
      varying float vT; varying vec3 vN; varying vec3 vV;
      void main() {
        float face = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
        float a = face * pow(clamp(1.0 - vT, 0.0, 1.0), 1.8) * uPow;
        gl_FragColor = vec4(mix(uCol, vec3(1.0), 0.55 * (1.0 - vT)) * a * 3.0, 1.0);
      }`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  return new THREE.Mesh(geo, mat);
}

// One engine exhaust: hot disc, dark nozzle ring, flame and halo.
function nozzle(radius, color, parts) {
  const g = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.86, 24), new THREE.MeshBasicMaterial({ color: hdr(color, 2) }));
  const lip = new THREE.Mesh(new THREE.TorusGeometry(radius, radius * 0.14, 8, 28), new THREE.MeshStandardMaterial({ color: "#14171a", metalness: 0.9, roughness: 0.35 }));
  const fl = flame(radius * 0.8, color);
  const halo = glow(color, radius * 7, 0.5);
  halo.position.z = 0.3;
  g.add(disc, lip, fl, halo);
  parts.push({ disc, fl, halo, color: new THREE.Color(color), radius });
  return g;
}

function thrustSetter(parts, idle) {
  const set = (k) => {
    for (const p of parts) {
      p.disc.material.color.copy(p.color).multiplyScalar(0.7 + k * 3.2);
      p.fl.scale.z = p.radius * (1.5 + k * 9);
      p.fl.material.uniforms.uPow.value = 0.15 + k * 0.85;
      p.halo.material.color.copy(p.color).multiplyScalar(0.08 + k * 0.55);
      p.halo.scale.setScalar(p.radius * (5 + k * 6));
      p.fl.visible = p.halo.visible = p.disc.visible = k > 0;
    }
  };
  set(idle);
  return set;
}

// The Kestrel: a light courier. ~14 m long, belly gear resting on y = 0
// so the hangar can park it on a pad without an offset.
export function buildKestrel() {
  const g = new THREE.Group();
  const { courier: hullSkin, courier: hullFlat, orange: paintM, dark, steel } = paint();
  const glass = new THREE.MeshStandardMaterial({ color: "#04101a", metalness: 1, roughness: 0.06, emissive: "#0b3247", emissiveIntensity: 0.5 });
  const add = (geo, mat, x = 0, y = 0, z = 0, to = g) => {
    const m = new THREE.Mesh(mat.userData.tile ? boxUV(geo, mat.userData.tile) : geo, mat);
    m.position.set(x, y, z);
    to.add(m);
    return m;
  };

  add(loft([
    [-7.0, 0.06, 0.05, 1.2, 2], [-6.4, 0.28, 0.17, 1.21, 2.2], [-5.2, 0.58, 0.36, 1.26, 2.4],
    [-3.8, 0.88, 0.54, 1.33, 2.6], [-2.2, 1.12, 0.68, 1.4, 2.8], [-0.4, 1.28, 0.76, 1.45, 3],
    [1.6, 1.32, 0.78, 1.46, 3], [3.6, 1.2, 0.72, 1.46, 3], [5.2, 0.95, 0.58, 1.47, 2.8], [6.2, 0.7, 0.42, 1.48, 2.6],
  ], { seg: 36 }), hullSkin);
  // painted collar behind the nose, canopy blister, dorsal spine
  add(loft([[-5.5, 0.535, 0.335, 1.25, 2.4], [-5.0, 0.64, 0.4, 1.27, 2.4]], { capStart: false, capEnd: false }), paintM);
  add(loft([
    [-4.9, 0.05, 0.04, 1.52, 2], [-4.3, 0.4, 0.25, 1.63, 2], [-3.3, 0.62, 0.42, 1.8, 2.1],
    [-2.3, 0.66, 0.46, 1.9, 2.1], [-1.3, 0.54, 0.36, 1.95, 2], [-0.3, 0.18, 0.1, 1.95, 2],
  ], { seg: 24 }), glass);
  add(loft([[-0.8, 0.08, 0.05, 2.12, 4], [0.4, 0.34, 0.2, 2.2, 4], [4.6, 0.36, 0.24, 2.22, 4], [6.1, 0.2, 0.12, 2.2, 4]], { seg: 16 }), dark);
  for (const sx of [-1, 1]) {
    const s = lightStrip(3.6, "#ffb347", 3, 0.045);
    s.rotation.y = Math.PI / 2;
    s.position.set(sx * 0.375, 2.24, 2.6);
    g.add(s);
  }

  // everything that exists once per side is built for +X and mirrored
  const parts = [];
  const side = new THREE.Group();
  const wing = [[0.45, -5.0], [1.25, -1.4], [5.4, 3.0], [5.55, 4.7], [3.4, 4.6], [1.2, 5.6], [0.45, 5.6]];
  add(plate(wing, 0.17, 0.05), hullFlat, 0, 1.22, 0, side);
  add(plate([[4.3, 1.95], [4.75, 2.43], [4.75, 4.6], [4.3, 4.58]], 0.03, 0), paintM, 0, 1.33, 0, side);
  add(plate([[1.5, -1.0], [2.0, -0.45], [2.0, 0.4], [1.5, 0.4]], 0.03, 0), dark, 0, 1.33, 0, side);
  // wingtip rail and gun
  add(new THREE.BoxGeometry(0.24, 0.24, 2.7), paintM, 5.5, 1.22, 3.7, side);
  const gun = add(new THREE.CylinderGeometry(0.06, 0.08, 2.2, 10), dark, 5.5, 1.22, 1.5, side);
  gun.rotation.x = Math.PI / 2;
  // engine nacelle with intake lip
  add(loft([[1.1, 0.42, 0.42, 1.58, 2, 1.85], [1.7, 0.74, 0.72, 1.58, 2.2, 1.85], [4.6, 0.8, 0.78, 1.58, 2.2, 1.85], [6.3, 0.72, 0.7, 1.58, 2, 1.85], [6.9, 0.6, 0.6, 1.58, 2, 1.85]], { seg: 24 }), hullSkin, 0, 0, 0, side);
  const lipM = add(new THREE.TorusGeometry(0.52, 0.09, 8, 24), dark, 1.85, 1.58, 1.28, side);
  lipM.scale.z = 2;
  const cy = lightStrip(2.2, "#6fe3ff", 3, 0.04);
  cy.rotation.y = Math.PI / 2;
  cy.position.set(2.66, 1.58, 3.6);
  side.add(cy);
  const nz = nozzle(0.56, "#7fd8ff", parts);
  nz.position.set(1.85, 1.58, 6.92);
  side.add(nz);
  // canted tail fin on the nacelle
  const tail = add(fin([[3.8, 0], [6.7, 0], [7.25, 2.0], [6.4, 2.0]], 0.1), hullFlat, 1.85, 2.2, 0, side);
  tail.rotation.z = -0.38;
  const tailTip = add(fin([[6.1, 1.55], [7.13, 1.55], [7.25, 2.0], [6.4, 2.0]], 0.13, 0), paintM, 1.85, 2.2, 0, side);
  tailTip.rotation.z = -0.38;
  g.add(side);
  const mirror = side.clone();
  mirror.scale.x = -1;
  g.add(mirror);
  // clone() shares the nozzle meshes' materials but not the part records
  mirror.traverse((o) => {
    if (o.isGroup && o.children.length === 4 && o.children[2].material?.uniforms?.uPow) {
      const [disc, , fl, halo] = o.children;
      disc.material = disc.material.clone();
      fl.material = fl.material.clone();
      halo.material = halo.material.clone();
      parts.push({ disc, fl, halo, color: new THREE.Color("#7fd8ff"), radius: 0.56 });
    }
  });

  const navL = glow("#ff3b3b", 0.9, 1.6), navR = glow("#4dff88", 0.9, 1.6), strobe = glow("#ffffff", 0.7, 1.4);
  navL.position.set(-5.5, 1.3, 5.0);
  navR.position.set(5.5, 1.3, 5.0);
  strobe.position.set(0, 2.36, 6.0);
  g.add(navL, navR, strobe);
  const lights = { navL, navR, strobe };

  // landing gear: down in the hangar, hidden in flight
  const gear = new THREE.Group();
  for (const [x, z, h] of [[0, -3.9, 0.82], [-1.5, 2.6, 0.72], [1.5, 2.6, 0.72]]) {
    const strut = add(new THREE.CylinderGeometry(0.07, 0.09, h, 8), dark, x, h / 2, z, gear);
    strut.castShadow = true;
    add(new THREE.BoxGeometry(0.34, 0.08, 0.9), dark, x, 0.04, z, gear);
  }
  g.add(gear);

  g.traverse((o) => { if (o.isMesh && o.material.isMeshStandardMaterial) { o.castShadow = true; o.receiveShadow = true; } });
  g.userData = {
    gear,
    engines: [new THREE.Vector3(-1.85, 1.58, 7.0), new THREE.Vector3(1.85, 1.58, 7.0)],
    muzzles: [new THREE.Vector3(-5.5, 1.22, 0.3), new THREE.Vector3(5.5, 1.22, 0.3)],
    centre: new THREE.Vector3(0, 1.45, 0),
    lights,
    setThrust: thrustSetter(parts, 0.08),
  };
  return g;
}

// The Gnaw build ships from whatever they tow home: spent boosters, satellite
// buses, docking frames. Nothing matches and everything is bolted.

// Jackal: a satellite bus with a booster slung beside it and one swept blade.
export function buildRaider() {
  const p = paint(), A = assembly();
  A.part("agena", 12.5, p.gnaw, [-1.3, 0, -0.6], [0, Math.PI, 0]);
  A.part("srb", 10.5, p.gnawBare, [1.7, 0.1, 0.6], [0, 0, 0], { chunk: "pod" });
  A.part("docking", 4.4, p.dark, [0.2, 0, 1.6], [0, Math.PI / 2, 0]);
  A.add(p.gnawRed, plate([[2.2, 3.6], [2.3, 0.8], [6.9, -4.6], [7.2, -4.2], [3.9, 3.9]], 0.16, 0.05), [0, 0.15, 0], [0, 0, 0.2], { chunk: "blade" });
  A.add(p.ribbed, plate([[-2.0, 0.4], [-4.6, 3.0], [-4.6, 4.8], [-2.0, 4.7]], 0.14, 0.04), [0, -0.1, 0], [0, 0, 0.12], { chunk: "stub" });
  A.add(p.gnawRed, fin([[0.6, 0], [4.8, 0], [5.6, 2.5], [4.7, 2.3]], 0.12), [-1.3, 0.8, 0], [0, 0, 0.1], { chunk: "fin" });
  A.add(p.ribbed, fin([[0, 0], [3.6, 0], [4.4, -2.3], [3.4, -2.3]], 0.12), [-1.6, -0.8, 0], [0, 0, -0.3], { chunk: "fin" });
  for (const x of [-0.35, 0.35]) A.add(p.dark, new THREE.CylinderGeometry(0.07, 0.1, 4.2, 10), [0.35 + x, -0.75, -4.6], [Math.PI / 2, 0, 0], { chunk: "guns" });
  A.add(p.dark, new THREE.BoxGeometry(1.3, 0.7, 2.6), [0.35, -0.75, -2], [], { chunk: "guns" });
  const g = A.build(), parts = [];
  const big = nozzle(0.62, "#ff6a2c", parts), small = nozzle(0.46, "#ff6a2c", parts);
  big.position.set(-1.3, 0, 5.7);
  small.position.set(1.7, 0.1, 5.9);
  g.add(big, small);
  // a stern lamp keeps the ship readable when it is a few pixels across
  const beacon = glow("#ff5a30", 6, 0.35);
  beacon.position.set(0, 0, 6);
  g.add(beacon);
  g.userData = {
    engines: [new THREE.Vector3(-1.3, 0, 5.9), new THREE.Vector3(1.7, 0.1, 6.1)],
    muzzle: new THREE.Vector3(0.35, -0.75, -6.8),
    setThrust: thrustSetter(parts, 0.7),
  };
  return g;
}

// ---------- exteriors ----------
// Structure builders return a Group in a local frame. userData carries
// dock { pos, normal } in local space, colliders (local spheres, plus an
// optional torus { c, axis, R, r }) and tick(t) for lights and rotation.

const adder = (root) => (geo, mat, x = 0, y = 0, z = 0, to = root) => {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  to.add(m);
  return m;
};

// Plating for the big structures. Their lofts and lathes carry 0..1 UVs, so the
// repeat counts are given per hull instead of per metre.
function hullMaterial({ base, u = 4, v = 4, metal = 0.55, rough = 0.85, side = THREE.FrontSide, tex = "metal_plate_02" }) {
  const m = surface(tex, { color: base, metal, rough, bump: 1.2, side });
  for (const k of ["map", "normalMap", "roughnessMap"]) m[k] = retile(m[k], u, v);
  m.metalnessMap = m.roughnessMap;
  return m;
}

// Rows of lit windows in runs, the way occupied decks read from outside.
function windowTexture({ cols = 96, rows = 4, lit = 0.55, warm = "#ffc477", cool = "#9fe8ff", seed = 1 } = {}) {
  const r = rng(seed);
  const w = 1024, h = 64 * rows;
  return canvasTexture(w, h, (g) => {
    g.fillStyle = "#000";
    g.fillRect(0, 0, w, h);
    const cw = w / cols, ch = h / rows;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols;) {
        const run = 2 + Math.floor(r() * 9);
        const on = r() < lit;
        const col = r() < 0.15 ? cool : warm;
        for (let k = 0; k < run && x < cols; k++, x++) {
          if (!on || r() < 0.12) continue;
          g.globalAlpha = 0.5 + r() * 0.5;
          g.fillStyle = col;
          g.fillRect(x * cw + cw * 0.18, y * ch + ch * 0.28, cw * 0.64, ch * 0.44);
        }
      }
    }
  });
}

function windowBand(radius, height, tex, u, intensity = 2.4) {
  const geo = new THREE.CylinderGeometry(radius, radius, height, 96, 1, true);
  return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    color: "#14181b", metalness: 0.85, roughness: 0.28, emissive: "#ffffff", emissiveMap: retile(tex, u, 1), emissiveIntensity: intensity, side: THREE.DoubleSide,
  }));
}

function lamp(color, size, intensity = 2) {
  const s = glow(color, size, intensity);
  s.material.fog = false;
  return s;
}

function blinker(lamps, period, duty = 0.12, phase = 0) {
  return (t) => {
    const on = ((t / period + phase) % 1) < duty;
    for (const l of lamps) l.material.opacity = on ? 1 : 0.06;
  };
}

// Solar cells: dark blue squares on a silver grid.
const solarTexture = (() => {
  let t;
  return () => t || (t = canvasTexture(256, 256, (g) => {
    g.fillStyle = "#9aa3ab";
    g.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const l = 18 + ((x * 7 + y * 13) % 5) * 3;
      g.fillStyle = `rgb(${l * 0.5 | 0},${l * 0.8 | 0},${l * 2.2 | 0})`;
      g.fillRect(x * 32 + 2, y * 32 + 2, 28, 28);
    }
  }));
})();

// Radiator ribs: hot stripes that glow faintly through the bloom.
const ribTexture = (() => {
  let t;
  return () => t || (t = canvasTexture(256, 64, (g) => {
    g.fillStyle = "#000";
    g.fillRect(0, 0, 256, 64);
    for (let x = 0; x < 256; x += 16) {
      const gr = g.createLinearGradient(x, 0, x + 16, 0);
      gr.addColorStop(0, "#000"); gr.addColorStop(0.5, "#fff"); gr.addColorStop(1, "#000");
      g.fillStyle = gr;
      g.fillRect(x + 3, 4, 10, 56);
    }
  }));
})();

function radiator(w, h, heat = 0.5) {
  const tex = retile(ribTexture(), Math.max(1, Math.round(w / 6)), 1);
  return new THREE.Mesh(
    new THREE.BoxGeometry(w, h, 0.35),
    new THREE.MeshStandardMaterial({ color: "#3a3f44", metalness: 0.7, roughness: 0.45, map: tex, emissive: "#ff5a1f", emissiveMap: tex, emissiveIntensity: heat }),
  );
}

// Torn hull end at z: girders and plates sticking out at bad angles.
function tornEnd(add, z, radius, mat, dark, seed, dir = 1) {
  const r = rng(seed);
  for (let i = 0; i < 14; i++) {
    const a = r() * Math.PI * 2, rr = radius * (0.4 + r() * 0.7);
    const len = 3 + r() * 9;
    const m = add(new THREE.BoxGeometry(0.5 + r() * 0.6, 0.5 + r() * 0.6, len), r() < 0.5 ? dark : mat, Math.cos(a) * rr, Math.sin(a) * rr, z + dir * len * 0.4);
    m.rotation.set((r() - 0.5) * 0.9, (r() - 0.5) * 0.9, r() * 3);
  }
  for (let i = 0; i < 6; i++) {
    const a = r() * Math.PI * 2;
    const m = add(new THREE.BoxGeometry(3 + r() * 5, 0.25, 2 + r() * 4), mat, Math.cos(a) * radius * 0.9, Math.sin(a) * radius * 0.9, z + dir * r() * 2);
    m.rotation.set(r() * 3, r() * 3, a);
  }
  const scar = add(new THREE.CircleGeometry(radius * 0.92, 24), new THREE.MeshStandardMaterial({ color: "#050505", roughness: 1 }), 0, 0, z + dir * 0.05);
  if (dir < 0) scar.rotation.y = Math.PI;
}

// Anchor Station: home. A spindle along Z (fore end -Z faces Delta), a
// slowly turning habitat ring around its waist, solar wings forward and
// the hangar bay on the aft module, opening upward.
export function buildAnchor() {
  const g = new THREE.Group();
  const add = adder(g);
  const hull = hullMaterial({ base: "#a3aab0", seam: "#596066", seed: 31, u: 12, v: 6 });
  const hullB = hullMaterial({ base: "#868d93", seam: "#41474c", seed: 32, u: 2, v: 2 });
  const ringMat = hullMaterial({ base: "#b4babf", seam: "#5c6369", seed: 33, u: 48, v: 1, side: THREE.DoubleSide });
  const dark = new THREE.MeshStandardMaterial({ color: "#1b1f23", metalness: 0.85, roughness: 0.4 });
  const amber = "#ffb347";
  const wins = windowTexture({ seed: 5, lit: 0.6 });

  add(loft([
    [-100, 6, 6, 0, 2], [-94, 15, 15, 0, 2], [-84, 18, 18, 0, 2], [-30, 18, 18, 0, 2], [-25, 25, 25, 0, 2.2],
    [25, 25, 25, 0, 2.2], [30, 19, 19, 0, 2], [72, 19, 19, 0, 2], [78, 23, 23, 0, 2.6], [126, 23, 23, 0, 2.6], [134, 12, 12, 0, 2],
  ], { seg: 48 }), hull);
  for (const [z, h, u, rad] of [[-57, 40, 4, 18.25], [51, 30, 3, 19.25], [0, 10, 5, 25.3]]) {
    const b = windowBand(rad, h, wins, u, 2.2);
    b.rotation.x = Math.PI / 2;
    b.position.z = z;
    g.add(b);
  }

  // habitat ring and spokes turn together
  const ring = new THREE.Group();
  g.add(ring);
  const prof = [[138, -12], [141, -15], [159, -15], [163, -11], [163, 11], [159, 15], [141, 15], [138, 12], [138, -12]].map(([x, y]) => new THREE.Vector2(x, y));
  const ringGeo = new THREE.LatheGeometry(prof, 180);
  ringGeo.rotateX(Math.PI / 2);
  add(ringGeo, ringMat, 0, 0, 0, ring);
  for (const [rad, h, u, k] of [[163.25, 15, 22, 2.4], [137.75, 11, 18, 1.8]]) {
    const b = windowBand(rad, h, wins, u, k);
    b.rotation.x = Math.PI / 2;
    ring.add(b);
  }
  const ringLamps = [];
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const arm = new THREE.Group();
    arm.rotation.z = a - Math.PI / 2;
    ring.add(arm);
    add(new THREE.CylinderGeometry(3, 3, 114, 16), hullB, 0, 81, 0, arm);
    add(new THREE.CylinderGeometry(4.2, 4.2, 6, 16), dark, 0, 30, 0, arm);
    add(new THREE.CylinderGeometry(4.2, 4.2, 6, 16), dark, 0, 134, 0, arm);
    const s = lightStrip(100, amber, 2.5, 0.35);
    s.rotation.z = Math.PI / 2;
    s.position.set(3.1, 82, 0);
    arm.add(s);
    const holder = new THREE.Group();
    holder.rotation.z = a;
    const l = lamp("#ff3b3b", 10, 2);
    l.position.set(0, 164, 0);
    holder.add(l);
    ring.add(holder);
    ringLamps.push(l);
  }

  // solar wings on the fore mast
  add(new THREE.CylinderGeometry(1.6, 1.6, 200, 12), dark, 0, 0, -74).rotation.z = Math.PI / 2;
  const solar = new THREE.MeshStandardMaterial({ map: retile(solarTexture(), 6, 2), metalness: 0.45, roughness: 0.5 });
  for (const sx of [-1, 1]) for (const zo of [-14, 14]) add(new THREE.BoxGeometry(70, 0.5, 22), solar, sx * 62, 0, -74 + zo).rotation.x = 0.35;
  // radiators on the aft spindle
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const rad = radiator(30, 16, 0.35);
    rad.position.set(Math.cos(a) * 28, Math.sin(a) * 28, 52);
    rad.rotation.set(0, Math.PI / 2, 0);
    rad.rotateOnWorldAxis(new THREE.Vector3(0, 0, 1), a);
    g.add(rad);
  }
  add(new THREE.CylinderGeometry(0.4, 0.8, 40, 8), dark, 0, 0, -120).rotation.x = Math.PI / 2;
  const dish = add(new THREE.SphereGeometry(10, 24, 12, 0, Math.PI * 2, 0, 0.9), hullB.clone(), 0, -26, -60);
  dish.material.side = THREE.DoubleSide;
  dish.rotation.x = Math.PI * 0.8;

  // hangar module on the aft spindle, bay opening upward
  add(new THREE.BoxGeometry(40, 16, 46), hullB, 0, 24, 102);
  const bay = canvasTexture(256, 256, (c) => {
    const gr = c.createRadialGradient(128, 128, 10, 128, 128, 180);
    gr.addColorStop(0, "#ffe2ae"); gr.addColorStop(0.5, "#c9781f"); gr.addColorStop(1, "#2a1606");
    c.fillStyle = gr;
    c.fillRect(0, 0, 256, 256);
    c.strokeStyle = "rgba(0,0,0,.55)";
    c.lineWidth = 3;
    for (let i = 16; i < 256; i += 32) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, 256); c.stroke(); c.beginPath(); c.moveTo(0, i); c.lineTo(256, i); c.stroke(); }
    c.fillStyle = "rgba(0,0,0,.6)";
    c.fillRect(96, 40, 64, 120);
  });
  add(new THREE.PlaneGeometry(30, 36), new THREE.MeshBasicMaterial({ map: bay, color: new THREE.Color(1.6, 1.6, 1.6), toneMapped: false }), 0, 32.1, 102).rotation.x = -Math.PI / 2;
  for (const sx of [-1, 1]) {
    const s = lightStrip(36, amber, 4, 0.5);
    s.rotation.y = Math.PI / 2;
    s.position.set(sx * 16, 32.3, 102);
    g.add(s);
  }
  for (const sz of [-1, 1]) {
    const s = lightStrip(32, amber, 4, 0.5);
    s.position.set(0, 32.3, 102 + sz * 19);
    g.add(s);
  }
  const shaftUp = lightCone(15, 70, amber, 0.07);
  shaftUp.rotation.x = Math.PI;
  shaftUp.position.set(0, 32, 102);
  g.add(shaftUp);
  // painted on the spindle twice, readable from either end
  for (const [z, flip] of [[-68, 0], [-44, Math.PI]]) {
    const name = sign("ANCHOR STATION", 46, { fg: amber, intensity: 1.6 });
    name.rotation.set(-Math.PI / 2, 0, flip);
    name.position.set(0, 18.4, z);
    g.add(name);
  }

  const tipL = lamp("#ff3b3b", 8, 2), tipR = lamp("#4dff88", 8, 2), aftL = lamp("#ffffff", 6, 2);
  tipL.position.set(-100, 0, -74);
  tipR.position.set(100, 0, -74);
  aftL.position.set(0, 0, 138);
  g.add(tipL, tipR, aftL);
  const blinkA = blinker([tipL, tipR], 1.6, 0.14);
  const blinkB = blinker(ringLamps, 2.4, 0.1, 0.5);
  const blinkC = blinker([aftL], 1.1, 0.08);

  const colliders = [];
  for (let z = -96; z <= 130; z += 16) colliders.push({ c: new THREE.Vector3(0, 0, z), r: Math.abs(z) < 28 ? 26 : 22 });
  colliders.push({ c: new THREE.Vector3(0, 22, 102), r: 16 });
  g.userData = {
    dock: { pos: new THREE.Vector3(0, 52, 102), normal: new THREE.Vector3(0, 1, 0) },
    colliders,
    torus: { c: new THREE.Vector3(), axis: new THREE.Vector3(0, 0, 1), R: 150, r: 16 },
    tick(t) {
      ring.rotation.z = t * 0.018;
      blinkA(t); blinkB(t); blinkC(t);
    },
  };
  return g;
}

// Delta Transfer: a working cargo hub. Vertical core along Y, container
// racks on both flanks, a truss arm to the docking collar along +Z.
// Most of its beacon buoys are dark: that is the plot.
export function buildDelta() {
  const g = new THREE.Group();
  const add = adder(g);
  const hull = hullMaterial({ base: "#8f8d86", seam: "#45443f", seed: 41, u: 8, v: 6, stripes: true, side: THREE.DoubleSide });
  const steel = hullMaterial({ base: "#6b6f72", seam: "#2f3234", seed: 42, u: 1, v: 1 });
  const dark = new THREE.MeshStandardMaterial({ color: "#191b1d", metalness: 0.85, roughness: 0.45 });
  const pink = "#ff9ad5", cyan = "#6fe3ff";
  const wins = windowTexture({ seed: 9, lit: 0.45, warm: "#ffd2a8", cool: "#ff9ad5" });

  // the hub: real station modules, with a lit window drum round the middle
  const core = craft("gateway", 176);
  core.rotation.set(Math.PI / 2, 0, 0);
  g.add(core);
  add(new THREE.CylinderGeometry(15, 15, 30, 48), hull, 0, 2, 0);
  for (const y of [-14, 18]) add(new THREE.CylinderGeometry(16.4, 16.4, 2, 48), steel, 0, y, 0);
  const band = windowBand(15.3, 20, wins, 3, 1.8);
  band.position.y = 4;
  g.add(band);
  const eq = add(new THREE.TorusGeometry(34, 2.6, 12, 64), steel, 0, -18, 0);
  eq.rotation.x = Math.PI / 2;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    add(new THREE.BoxGeometry(17, 2, 2), dark, Math.cos(a) * 25.5, -18, Math.sin(a) * 25.5).rotation.y = -a;
  }
  const eqStrip = new THREE.Mesh(new THREE.TorusGeometry(34, 0.35, 6, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(pink).multiplyScalar(3), toneMapped: false }));
  eqStrip.rotation.x = Math.PI / 2;
  eqStrip.position.y = -15.4;
  g.add(eqStrip);

  // truss arm to the docking collar
  const L0 = 16, L1 = 82, mid = (L0 + L1) / 2;
  for (const [x, y] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) add(new THREE.BoxGeometry(0.9, 0.9, L1 - L0), steel, x, y, mid);
  for (let z = L0 + 4; z < L1; z += 8) {
    add(new THREE.BoxGeometry(8.8, 0.6, 0.6), dark, 0, 4, z);
    add(new THREE.BoxGeometry(8.8, 0.6, 0.6), dark, 0, -4, z);
    add(new THREE.BoxGeometry(0.6, 8.8, 0.6), dark, 4, 0, z);
    add(new THREE.BoxGeometry(0.6, 8.8, 0.6), dark, -4, 0, z);
  }
  add(new THREE.CylinderGeometry(2.4, 2.4, L1 - L0, 16), hull, 0, 0, mid).rotation.x = Math.PI / 2;
  for (const [x, y, c] of [[-4.6, 4.6, pink], [4.6, 4.6, cyan]]) {
    const s = lightStrip(L1 - L0, c, 3, 0.25);
    s.rotation.y = Math.PI / 2;
    s.position.set(x, y, mid);
    g.add(s);
  }
  add(new THREE.CylinderGeometry(11, 11, 6, 32), dark, 0, 0, L1 + 1).rotation.x = Math.PI / 2;
  add(new THREE.TorusGeometry(9.5, 1.4, 10, 40), dark, 0, 0, L1 + 4.2);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(11.2, 0.3, 6, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color(pink).multiplyScalar(4), toneMapped: false }));
  collar.position.z = L1 + 4.3;
  g.add(collar);

  // container racks on both flanks
  const ribs = canvasTexture(128, 128, (c) => {
    c.fillStyle = "#d8d8d8";
    c.fillRect(0, 0, 128, 128);
    for (let x = 0; x < 128; x += 8) { c.fillStyle = "rgba(0,0,0,.22)"; c.fillRect(x, 0, 3, 128); }
    c.fillStyle = "rgba(0,0,0,.35)";
    c.fillRect(0, 0, 128, 6); c.fillRect(0, 122, 128, 6);
  });
  const palette = ["#8a4a30", "#3d5d63", "#9c978c", "#8f7a3c", "#4d5a3c", "#6a3a32", "#46506a", "#70706a"];
  const r = rng(77);
  const slots = [];
  for (const sx of [-1, 1]) for (let i = 0; i < 2; i++) for (let j = 0; j < 6; j++) for (let k = 0; k < 3; k++) {
    if (r() < 0.14) continue;
    slots.push([sx * (31 + i * 5.6), -14 + j * 5.6, -14 + k * 13.5]);
  }
  const boxes = new THREE.InstancedMesh(new THREE.BoxGeometry(5, 5, 12), new THREE.MeshStandardMaterial({ map: ribs, metalness: 0.45, roughness: 0.6 }), slots.length);
  const m4 = new THREE.Matrix4(), col = new THREE.Color();
  slots.forEach(([x, y, z], i) => {
    boxes.setMatrixAt(i, m4.makeTranslation(x, y, z));
    boxes.setColorAt(i, col.set(palette[Math.floor(r() * palette.length)]));
  });
  g.add(boxes);
  for (const sx of [-1, 1]) {
    for (const y of [-17, 19]) add(new THREE.BoxGeometry(14, 1, 42), dark, sx * 33.8, y, 0);
    for (const z of [-21, 21]) add(new THREE.BoxGeometry(1, 37, 1), dark, sx * 40, 1, z);
    for (const y of [-17, 19]) add(new THREE.BoxGeometry(16, 1.6, 1.6), steel, sx * 21, y, 0);
    const rad = radiator(22, 12, 0.3);
    rad.rotation.set(0, Math.PI / 2, Math.PI / 2);
    rad.position.set(sx * 6, 60, 0);
    g.add(rad);
  }
  add(new THREE.CylinderGeometry(0.4, 0.6, 40, 8), dark, 0, 68, 0);
  for (const [x, z, h] of [[8, 4, 14], [-6, 9, 10], [3, -10, 18]]) add(new THREE.CylinderGeometry(0.25, 0.35, h, 6), dark, x, 48 + h / 2, z);
  const dish = add(new THREE.SphereGeometry(7, 20, 10, 0, Math.PI * 2, 0, 0.85), steel.clone(), -9, 52, -4);
  dish.material.side = THREE.DoubleSide;
  dish.rotation.set(-0.9, 0.4, 0);
  add(new THREE.CylinderGeometry(0.4, 0.6, 24, 8), dark, 0, -71, 0);
  const topL = lamp(pink, 9, 2.2), botL = lamp(pink, 7, 2);
  topL.position.y = 88;
  botL.position.y = -83;
  g.add(topL, botL);

  add(new THREE.BoxGeometry(35, 9, 0.8), dark, 0, 27, 21);
  const name = sign("DELTA TRANSFER", 32, { fg: pink, intensity: 2.2, font: "700 58px 'Segoe UI', sans-serif" });
  name.position.set(0, 27, 21.5);
  g.add(name);

  // beacon buoys: four dead, two still blinking
  const live = [];
  const br = rng(5);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.4;
    const b = new THREE.Group();
    b.position.set(Math.cos(a) * 230, (br() - 0.5) * 80, Math.sin(a) * 230);
    g.add(b);
    add(new THREE.CylinderGeometry(1.6, 1.6, 7, 10), steel, 0, 0, 0, b);
    add(new THREE.ConeGeometry(1.6, 3, 10), dark, 0, 5, 0, b);
    const dead = i % 3 !== 0;
    add(new THREE.SphereGeometry(0.9, 12, 8), dead ? dark : new THREE.MeshBasicMaterial({ color: new THREE.Color(pink).multiplyScalar(3), toneMapped: false }), 0, 7, 0, b);
    if (!dead) {
      const l = lamp(pink, 14, 1.6);
      l.position.y = 7;
      b.add(l);
      live.push(l);
    }
  }
  const blinkTop = blinker([topL, botL], 1.4, 0.15);
  const blinkLive = blinker(live, 3.1, 0.1);

  const colliders = [];
  for (let y = -48; y <= 48; y += 16) colliders.push({ c: new THREE.Vector3(0, y, 0), r: 20 });
  for (const sx of [-1, 1]) for (const z of [-12, 12]) for (const y of [-6, 12]) colliders.push({ c: new THREE.Vector3(sx * 34, y, z), r: 13 });
  for (let z = 26; z <= 80; z += 12) colliders.push({ c: new THREE.Vector3(0, 0, z), r: 7 });
  g.userData = {
    dock: { pos: new THREE.Vector3(0, 0, 112), normal: new THREE.Vector3(0, 0, 1) },
    colliders,
    tick(t) {
      blinkTop(t);
      blinkLive(t);
      collar.material.color.set(pink).multiplyScalar(1.4 + Math.sin(t * 3) * 0.5);
    },
  };
  return g;
}

function stencilTexture(text, sub) {
  return canvasTexture(1024, 256, (c) => {
    c.clearRect(0, 0, 1024, 256);
    c.fillStyle = "rgba(225,220,205,.8)";
    c.font = "800 150px 'Segoe UI', sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(text, 512, 110);
    c.font = "600 42px Consolas, monospace";
    c.fillText(sub, 512, 222);
    // six years of micrometeorite pitting
    c.globalCompositeOperation = "destination-out";
    const r = rng(9);
    for (let i = 0; i < 900; i++) {
      c.fillStyle = `rgba(0,0,0,${0.3 + r() * 0.7})`;
      c.beginPath();
      c.arc(r() * 1024, r() * 256, 1 + r() * 5, 0, 7);
      c.fill();
    }
  });
}

// The Blackbird: a colony carrier six years dead. Nose -Z. The habitat
// ring is broken and the aft section (Orren's) was cut loose and drifts
// apart from the spine. The forward airlock on +X is the only lit thing.
export function buildBlackbird() {
  const g = new THREE.Group();
  const add = adder(g);
  const hull = hullMaterial({ base: "#8d9993", seam: "#202624", seed: 51, u: 6, v: 12, metal: 0.7, rough: 0.78 });
  const hullB = hullMaterial({ base: "#737c78", seam: "#181c1b", seed: 52, u: 2, v: 2, metal: 0.7, rough: 0.8 });
  const dark = new THREE.MeshStandardMaterial({ color: "#121514", metalness: 0.8, roughness: 0.6 });
  const red = "#ff3020", amber = "#ffb347";

  add(loft([[-134, 3, 2.5, 0, 2], [-128, 11, 8, 0, 2.2], [-116, 17, 12, 0, 2.6], [-98, 19, 14, 0, 2.8], [-86, 16, 12, 0, 2.6], [-78, 8, 8, 0, 3]], { seg: 40 }), hull);
  add(loft([[-127, 6, 2, 6.6, 2.4], [-118, 9, 3, 9.6, 2.6], [-108, 8, 2.4, 11.6, 2.6]], { seg: 24 }), new THREE.MeshStandardMaterial({ color: "#05080a", metalness: 1, roughness: 0.1 }));
  add(loft([[-80, 7, 7, 0, 4], [34, 7, 7, 0, 4]], { seg: 24, capEnd: false }), hull);
  tornEnd(add, 34, 7, hullB, dark, 3, 1);

  // broken habitat ring: three spokes and a missing arc
  const ring = add(new THREE.TorusGeometry(50, 5.5, 14, 96, Math.PI * 1.55), hull, 0, 0, -40);
  ring.rotation.z = 0.9;
  for (const a of [1.3, 3.4, 5.3]) {
    const s = add(new THREE.CylinderGeometry(1.8, 1.8, 43, 10), hullB, Math.cos(a) * 28, Math.sin(a) * 28, -40);
    s.rotation.z = a - Math.PI / 2;
  }
  for (const [end, dir] of [[0.9, -1], [0.9 + Math.PI * 1.55, 1]]) {
    const sub = new THREE.Group();
    sub.position.set(Math.cos(end) * 50, Math.sin(end) * 50, -40);
    sub.rotation.set(0, 0, end);
    sub.rotateX(-Math.PI / 2);
    g.add(sub);
    tornEnd(adder(sub), 0, 5.5, hullB, dark, Math.round(end * 10), dir);
  }
  // cargo pods, a few missing
  // colony tanks, a few torn away; the line's orange band on some
  const pr = rng(19);
  const p = paint(), A = assembly();
  for (let z = -66; z <= 24; z += 15) for (let k = 0; k < 4; k++) {
    if (pr() < 0.22) continue;
    const a = (k * Math.PI) / 2 + Math.PI / 4;
    const at = [Math.cos(a) * 12.5, Math.sin(a) * 12.5, z];
    if (pr() < 0.5) A.part("agena", 15, p.steel, at, [0, 0, a]);
    else A.part("tank", 19, pr() < 0.5 ? p.orange : p.gnawBare, at, [0, 0, a]);
  }
  for (let z = -73; z <= 32; z += 15) A.add(p.dark, new THREE.TorusGeometry(12.5, 0.5, 8, 40), [0, 0, z]);
  A.part("gateway", 44, p.steel, [0, 20, -98], [0, 0, 0]).part("tdrsb", 34, p.steel, [0, -17, -100], [Math.PI, 0, 0]);
  A.build(g);
  // a row of command-deck windows, nearly all dark; Mags keeps one deck warm
  const winTex = windowTexture({ cols: 48, rows: 1, lit: 0.07, warm: "#ffb070", seed: 13 });
  for (const sx of [-1, 1]) {
    const w = add(new THREE.PlaneGeometry(40, 1.6), new THREE.MeshStandardMaterial({ color: "#0a0c0d", roughness: 0.3, metalness: 0.8, emissive: "#ffffff", emissiveMap: winTex, emissiveIntensity: 3 }), sx * 18.6, 6.2, -104);
    w.rotation.y = sx * Math.PI / 2;
    w.rotation.x = -sx * 0.05;
  }
  const stencil = new THREE.MeshStandardMaterial({ map: stencilTexture("BLACKBIRD", "CCV-0417  ·  DRIFT COLONY LINE"), transparent: true, roughness: 0.85, metalness: 0.2, depthWrite: false });
  for (const sx of [-1, 1]) add(new THREE.PlaneGeometry(34, 8.5), stencil, sx * 19.3, 1, -100).rotation.y = sx * Math.PI / 2;

  // forward airlock on +X: the one lit thing on the hull
  const lock = new THREE.Group();
  lock.position.set(18, 0, -100);
  g.add(lock);
  const la = adder(lock);
  la(new THREE.CylinderGeometry(4.6, 5.2, 4, 20), hullB, 2, 0, 0).rotation.z = Math.PI / 2;
  la(new THREE.TorusGeometry(4.4, 0.6, 8, 24), dark, 4.1, 0, 0).rotation.y = Math.PI / 2;
  const lockRing = new THREE.Mesh(new THREE.TorusGeometry(5.1, 0.18, 6, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(amber).multiplyScalar(3), toneMapped: false }));
  lockRing.position.x = 4.2;
  lockRing.rotation.y = Math.PI / 2;
  lock.add(lockRing);
  const beacon = lamp(amber, 26, 1.4);
  beacon.position.set(6, 7, 0);
  lock.add(beacon);

  // Orren's section: cut loose, tumbling slowly aft of the spine
  const aft = new THREE.Group();
  aft.position.set(34, -26, 30);
  aft.rotation.set(0.35, 0.5, 0.8);
  g.add(aft);
  const aa = adder(aft);
  aa(loft([[40, 7, 7, 0, 4], [76, 7, 7, 0, 4]], { seg: 24, capStart: false }), hull);
  tornEnd(aa, 40, 7, hullB, dark, 7, -1);
  aa(loft([[74, 12, 10, 0, 3], [80, 18, 15, 0, 3.2], [108, 18, 15, 0, 3.2], [116, 14, 11, 0, 3]], { seg: 32 }), hull);
  for (const [x, y] of [[-8, -6], [8, -6], [-8, 6], [8, 6]]) {
    aa(new THREE.CylinderGeometry(4.2, 5.4, 6, 18, 1, true), dark, x, y, 119).rotation.x = Math.PI / 2;
    aa(new THREE.TorusGeometry(5.4, 0.5, 8, 24), dark, x, y, 122);
  }
  for (let z = 46; z <= 70; z += 12) for (let k = 0; k < 4; k++) {
    if (pr() < 0.3) continue;
    const a = (k * Math.PI) / 2 + Math.PI / 4;
    aa(new THREE.BoxGeometry(9, 9, 11), hullB, Math.cos(a) * 13, Math.sin(a) * 13, z).rotation.z = a;
  }

  // emergency lights still running on batteries
  const reds = [];
  for (const [x, y, z, to] of [[0, 15, -112, g], [0, -15, -96, g], [0, 8, 10, g], [0, 0, 98, aft], [18, 0, 92, aft]]) {
    const l = lamp(red, 8, 1.6);
    l.position.set(x, y, z);
    to.add(l);
    reds.push(l);
  }
  for (const z of [-60, -20, 20]) {
    const s = lightStrip(8, red, 1.6, 0.25);
    s.rotation.y = Math.PI / 2;
    s.position.set(7.1, 0, z);
    g.add(s);
  }
  const blinkR = blinker(reds, 2.8, 0.18);

  g.traverse((o) => { if (o.isMesh && o.material.isMeshStandardMaterial) { o.castShadow = true; o.receiveShadow = true; } });
  g.updateMatrixWorld(true);
  const colliders = [];
  for (const [z, r] of [[-124, 10], [-110, 17], [-94, 17]]) colliders.push({ c: new THREE.Vector3(0, 0, z), r });
  for (let z = -76; z <= 30; z += 12) colliders.push({ c: new THREE.Vector3(0, 0, z), r: 15 });
  for (let z = 44; z <= 116; z += 12) colliders.push({ c: aft.localToWorld(new THREE.Vector3(0, 0, z)), r: z > 76 ? 19 : 15 });
  g.userData = {
    dock: { pos: new THREE.Vector3(48, 0, -100), normal: new THREE.Vector3(1, 0, 0) },
    colliders,
    torus: { c: new THREE.Vector3(0, 0, -40), axis: new THREE.Vector3(0, 0, 1), R: 50, r: 6 },
    tick(t) {
      blinkR(t);
      const p = 0.5 + 0.5 * Math.sin(t * 2.2);
      beacon.material.opacity = 0.25 + p * 0.75;
      beacon.scale.setScalar(20 + p * 12);
      lockRing.material.color.set(amber).multiplyScalar(1.5 + p * 2);
    },
  };
  return g;
}

// ---------- the Graveyard ----------

function hash3(x, y, z) {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}
function vnoise(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const l = (a, b, k) => a + (b - a) * k;
  const h = (a, b, c) => hash3(ix + a, iy + b, iz + c);
  return l(l(l(h(0, 0, 0), h(1, 0, 0), u), l(h(0, 1, 0), h(1, 1, 0), u), v), l(l(h(0, 0, 1), h(1, 0, 1), u), l(h(0, 1, 1), h(1, 1, 1), u), v), w);
}

function rockGeometry(seed, detail = 3) {
  let geo = new THREE.IcosahedronGeometry(1, detail);
  geo.deleteAttribute("normal");
  geo.deleteAttribute("uv");
  geo = mergeVertices(geo);
  const p = geo.attributes.position;
  const colors = new Float32Array(p.count * 3);
  const v = new THREE.Vector3();
  const sq = [1 + hash3(seed, 1, 2) * 0.6, 0.7 + hash3(seed, 3, 4) * 0.3, 0.75 + hash3(seed, 5, 6) * 0.4];
  const ridge = (x, y, z) => 1 - Math.abs(vnoise(x, y, z) * 2 - 1);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = vnoise(v.x * 1.5 + seed * 7, v.y * 1.5, v.z * 1.5) * 0.5 + ridge(v.x * 3.5 + seed, v.y * 3.5, v.z * 3.5) * 0.24 + ridge(v.x * 9, v.y * 9 + seed, v.z * 9) * 0.07;
    const crater = Math.max(0, vnoise(v.x * 2.4 - seed, v.y * 2.4 + 3, v.z * 2.4) - 0.6) * 1.2;
    const k = 0.62 + n - crater;
    p.setXYZ(i, v.x * k * sq[0], v.y * k * sq[1], v.z * k * sq[2]);
    const shade = 0.1 + n * 0.17 - crater * 0.08 + vnoise(v.x * 9, v.y * 9, v.z * 9 + seed) * 0.07;
    const rust = vnoise(v.x * 2 + 9, v.y * 2, v.z * 2 + seed);
    colors.set([shade * (1.05 + rust * 0.35), shade * (0.95 + rust * 0.05), shade * 0.88], i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

// Asteroids around the origin in a thick, ragged disc. Returns the group,
// a list of { pos, r } for collisions (local space) and tick(t).
export function buildRocks({ count = 420, big = 10, seed = 3, inner = 150, outer = 1050, thick = 170 } = {}) {
  const g = new THREE.Group();
  const r = rng(seed);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.05 });
  const kinds = [[rockGeometry(7, 5), big], ...[1, 2, 3].map((k) => [rockGeometry(k, 3), Math.ceil((count - big) / 3)])];
  const meshes = kinds.map(([geo, n]) => {
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    g.add(m);
    return m;
  });
  const rocks = [];
  const col = new THREE.Color();
  meshes.forEach((mesh, kind) => {
    for (let slot = 0; slot < mesh.count; slot++) {
      const isBig = kind === 0;
      const a = r() * Math.PI * 2;
      const d = inner + Math.pow(r(), 0.8) * (outer - inner) + (isBig ? 150 : 0);
      const size = isBig ? 30 + r() * 30 : 2 + Math.pow(r(), 3.2) * 20;
      const pos = new THREE.Vector3(Math.cos(a) * d, (r() + r() + r() - 1.5) * thick * (isBig ? 0.6 : 1), Math.sin(a) * d);
      const rock = {
        pos, r: size * 1.05, size, mesh, slot,
        axis: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), spin: (r() - 0.5) * (isBig ? 0.02 : 0.3), phase: r() * 6,
      };
      rocks.push(rock);
      const tone = 0.75 + r() * 0.45;
      mesh.setColorAt(slot, col.setRGB(tone, tone * (0.92 + r() * 0.1), tone * (0.88 + r() * 0.1)));
    }
  });
  const q = new THREE.Quaternion(), s = new THREE.Vector3(), m4 = new THREE.Matrix4();
  const tick = (t) => {
    for (const k of rocks) {
      q.setFromAxisAngle(k.axis, k.phase + t * k.spin);
      k.mesh.setMatrixAt(k.slot, m4.compose(k.pos, q, s.setScalar(k.size)));
    }
    for (const m of meshes) m.instanceMatrix.needsUpdate = true;
  };
  tick(0);
  return { group: g, rocks, tick };
}

// A torn-off piece of some older ship, for the Graveyard.
export function buildHulkPiece(seed) {
  const r = rng(seed), p = paint(), A = assembly();
  const shell = surface("metal_plate_02", { color: ["#77736b", "#66757a", "#85695a"][seed % 3], tile: 9, metal: 0.6, rough: 0.9, bump: 1.4, side: THREE.DoubleSide });
  const w = 5 + r() * 5, len = 22 + r() * 26;
  const kind = seed % 3;
  if (kind === 0) A.part("tank", len * 1.2, shell, [0, 0, 0]);
  else if (kind === 1) A.add(shell, new THREE.CylinderGeometry(w, w, len, 28, 1, true, 0, 4.4), [], [Math.PI / 2, 0, 0]);
  else A.part("srb", len * 1.5, shell, [0, 0, 0]);
  A.part("docking", w * 2.6, p.steel, [w * 0.3, 0, -len * 0.45], [r() * 2, r() * 2, 0]);
  A.part("gateway", w * 2.2, p.gnawBare, [0, w * 0.4, len * 0.3], [r() * 3, r() * 3, 0], { only: /HALO|I-Hab$/ });
  // a buckled frame where the skin has gone
  for (let i = 0; i < 9; i++) A.add(p.steel, new THREE.TorusGeometry(w * 0.96, 0.22, 6, 26, 4 + r() * 2), [0, 0, (i / 8 - 0.5) * len * 0.95], [0, 0, r() * 0.6]);
  const g = A.build();
  g.userData.r = len * 0.6;
  return g;
}

// ---------- encounter pieces ----------

// Relay four: a real relay satellite, scaled up, with one antenna mast sawn
// through and left hanging by its cable.
export function buildRelay() {
  const p = paint(), g = new THREE.Group(), A = assembly();
  const bus = craft("tdrsb", 64);
  bus.rotation.y = Math.PI / 2;
  g.add(bus);
  const mast = (len, at, rot, chunk) => {
    const lattice = [];
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) lattice.push(new THREE.CylinderGeometry(0.13, 0.13, len, 8).translate(x, len / 2, z));
    for (let y = 1; y < len - 1; y += 2.4) for (let k = 0; k < 4; k++) {
      const b = new THREE.CylinderGeometry(0.07, 0.07, 3.1, 6).rotateZ(Math.PI / 4).translate(0, y + 1, 1).rotateY((k * Math.PI) / 2);
      lattice.push(b, new THREE.CylinderGeometry(0.08, 0.08, 2, 6).rotateZ(Math.PI / 2).translate(0, y, 1).rotateY((k * Math.PI) / 2));
    }
    A.add(p.steel, mergeGeometries(lattice), at, rot, { chunk });
  };
  mast(9, [0, 5, 0], [0, 0, 0], "stub");
  mast(21, [3.4, 15, 0.5], [0.3, 0.4, -1.2], "fallen");
  A.part("docking", 7, p.steel, [0, 3, 0], [Math.PI / 2, 0, 0], { chunk: "stub" });
  A.build(g);
  const name = new THREE.Mesh(new THREE.PlaneGeometry(8, 2), new THREE.MeshStandardMaterial({ map: stencilTexture("RELAY 4", "ANCHOR LINES"), transparent: true, depthWrite: false, roughness: 0.8 }));
  name.position.set(0, -0.5, 4.6);
  g.add(name);
  const red = lamp("#ff3b22", 5, 1.2);
  red.position.set(0, 14.6, 0);
  g.add(red);
  const blink = blinker([red], 1.3, 0.3);
  g.userData = {
    dock: { pos: new THREE.Vector3(0, 6, 46), normal: new THREE.Vector3(0, 0, 1) },
    colliders: [{ c: new THREE.Vector3(), r: 9 }, { c: new THREE.Vector3(0, 12, 0), r: 4 }, { c: new THREE.Vector3(-18, 0, 0), r: 6 }, { c: new THREE.Vector3(18, 0, 0), r: 6 }],
    tick(t) { blink(t); g.rotation.z = Math.sin(t * 0.05) * 0.06; },
  };
  return g;
}

// Lancer: a survey boom turned into one very long gun, with a fuel tank
// strapped either side to feed it.
export function buildLancer() {
  const p = paint(), A = assembly();
  A.part("srb", 19, p.gnawBare, [0, 0, -4], [0, 0, 0], { chunk: "gun" });
  A.part("docking", 7.5, p.dark, [0, 0, 1.4], [0, 0, Math.PI / 2]);
  A.part("agena", 9, p.gnaw, [0, 1.5, 3.2], [0, Math.PI, 0]);
  A.part("tank", 9, p.gnawRed, [5.4, 0, 2], [0, 0, 0], { chunk: "tank", both: true });
  for (const z of [-0.4, 4]) A.add(p.steel, new THREE.BoxGeometry(11, 0.34, 0.8), [0, 0, z], [], { chunk: "spar" });
  for (const z of [-12, -10, -8]) A.add(p.gnawRed, new THREE.TorusGeometry(0.95, 0.2, 8, 24), [0, 0, z], [], { chunk: "gun" });
  const g = A.build(), parts = [];
  for (const s of [-1, 1]) { const n = nozzle(0.62, "#ff6a2c", parts); n.position.set(s * 5.4, 0, 6.6); g.add(n); }
  const eye = glow("#fff1d6", 3, 1.6);
  eye.position.set(0, 0, -14);
  g.add(eye);
  g.userData = { engines: [new THREE.Vector3(-5.4, 0, 6.8), new THREE.Vector3(5.4, 0, 6.8)], muzzle: new THREE.Vector3(0, 0, -14), eye, setThrust: thrustSetter(parts, 0.5) };
  return g;
}

// Mule: a drop tank and two boosters behind a plough.
export function buildMule() {
  const p = paint(), A = assembly();
  A.part("tank", 21, p.gnawRed, [0, 0, 1.5], [0, 0, 0]);
  A.part("srb", 17, p.gnawBare, [3.6, -0.6, 2.5], [0, 0, 0], { chunk: "booster", both: true });
  A.part("docking", 8.4, p.dark, [0, 0, -6], [0, 0, 0], { chunk: "plough" });
  const blade = surface("metal_plate_02", { color: "#c9c2b0", tile: 4, metal: 0.5, rough: 0.7, bump: 1.4, side: THREE.DoubleSide });
  A.add(blade, new THREE.CylinderGeometry(9.5, 9.5, 9, 28, 1, true, Math.PI - 0.66, 1.32), [0, 0, 0.4], [], { chunk: "plough" });
  for (const y of [-3.4, 0, 3.4]) A.add(p.steel, new THREE.TorusGeometry(9.6, 0.24, 8, 24, 1.32), [0, y, 0.4], [Math.PI / 2, 0, -Math.PI / 2 - 0.66], { chunk: "plough" });
  A.add(p.ribbed, new THREE.BoxGeometry(2.4, 2.2, 6), [4.6, 2.6, 0], [], { chunk: "rack", both: true });
  for (const x of [4.05, 5.15]) for (const y of [2.1, 3.1]) A.add(p.dark, new THREE.CylinderGeometry(0.42, 0.42, 0.5, 16), [x, y, -3.1], [Math.PI / 2, 0, 0], { chunk: "rack", both: true });
  const g = A.build(), parts = [];
  for (const x of [-3.6, 3.6]) { const n = nozzle(0.95, "#ff6a2c", parts); n.position.set(x, -0.6, 11); g.add(n); }
  g.userData = { engines: [new THREE.Vector3(-3.6, -0.6, 11.3), new THREE.Vector3(3.6, -0.6, 11.3)], muzzle: new THREE.Vector3(0, 3, -4), setThrust: thrustSetter(parts, 0.5) };
  return g;
}

// The Tithe: the Blackbird's severed tail, six years later, with a wheelhouse
// at the front and four turrets where the cargo tanks used to hang.
export function buildTithe() {
  const p = paint(), g = new THREE.Group(), add = adder(g), A = assembly();
  const old = surface("metal_plate_02", { color: "#7f8a83", tile: 13, metal: 0.55, rough: 0.9, bump: 1.4 });
  A.add(old, loft([[-40, 5, 4, 1, 3.4], [-34, 9, 7, 1, 3.4], [-28, 9, 8, 0, 4], [22, 9, 8, 0, 4], [27, 17, 13, 0, 3.2], [46, 17, 13, 0, 3.2], [52, 13, 10, 0, 3]], { seg: 36 }));
  const glass = new THREE.MeshStandardMaterial({ color: "#120a06", metalness: 0.9, roughness: 0.15, emissive: "#ff8a3a", emissiveIntensity: 0.25 });
  add(loft([[-41, 4, 0.6, 3.6, 3], [-35, 7.2, 2, 5.4, 3], [-29, 7, 2.4, 7.4, 3]], { seg: 24 }), glass);
  // six years of additions: tanks, a second reactor, frames, radio masts
  A.part("tank", 34, p.gnawRed, [6.5, 10.5, 4], [0, 0.05, 0]).part("srb", 40, p.gnawBare, [-6, 11, 2], [0, -0.03, 0]);
  A.part("gateway", 30, p.gnaw, [0, -12, -6], [0, 0, 0], { only: /HALO|I-Hab$|ERMXL|Airlock$/ });
  A.part("docking", 17, p.dark, [0, 9, -20], [0, 0, 0]).part("docking", 22, p.dark, [0, 0, 24], [0, 0, Math.PI / 2]);
  A.part("tdrsb", 40, p.steel, [0, 20, 36], [0, 0, 0]);
  for (const [w, h, d, x, y, z] of [[0.6, 10, 16, 9.5, 1, 6], [0.6, 11, 14, -9.5, -1, -14]]) A.add(p.ribbed, new THREE.BoxGeometry(w, h, d), [x, y, z], [0, 0, 0.02]);
  A.add(p.ribbed, new THREE.BoxGeometry(0.7, 15, 14), [17.3, 1, 38], [], { chunk: "skirt", both: true });
  for (const z of [-24, -12, 0, 12]) A.add(p.steel, new THREE.BoxGeometry(19.4, 17.2, 0.5), [0, 0, z]);
  const name = new THREE.MeshStandardMaterial({ map: stencilTexture("BLACKBIRD", "CCV-0417 AFT"), transparent: true, roughness: 0.9, depthWrite: false });
  for (const s of [-1, 1]) add(new THREE.PlaneGeometry(11, 2.75), name, s * 9.12, 3, -6).rotation.y = (s * Math.PI) / 2;

  const turrets = [[-11, 7, -20], [11, 7, -20], [-11, -7, 8], [11, -7, 8]].map(([x, y, z]) => {
    const t = new THREE.Group(), base = assembly(), top = assembly(), head = new THREE.Group();
    t.position.set(x, y, z);
    base.add(p.gnawRed, new THREE.CylinderGeometry(2.7, 3, 1.6, 28)).add(p.dark, new THREE.CylinderGeometry(2.2, 2.2, 3, 24)).part("docking", 5, p.steel, [-Math.sign(x) * 2.4, 0, 0], [0, Math.PI / 2, 0]);
    base.build(t);
    top.add(p.gnaw, loft([[-2.6, 1.2, 0.7, 0, 5], [-1.6, 1.7, 1.3, 0, 5], [1.8, 1.7, 1.4, 0, 5], [2.4, 1.2, 1, 0, 5]], { seg: 24 }), [0, 0.2, 0]);
    for (const bx of [-0.8, 0.8]) {
      top.add(p.dark, new THREE.CylinderGeometry(0.24, 0.3, 6.6, 14), [bx, 0, -5], [Math.PI / 2, 0, 0]);
      top.add(p.steel, new THREE.CylinderGeometry(0.42, 0.42, 1.5, 14), [bx, 0, -3.2], [Math.PI / 2, 0, 0]).add(p.steel, new THREE.CylinderGeometry(0.38, 0.38, 0.7, 14), [bx, 0, -8.1], [Math.PI / 2, 0, 0]);
    }
    top.build(head);
    t.add(head);
    const eye = add(new THREE.BoxGeometry(0.7, 0.3, 0.1), new THREE.MeshBasicMaterial({ color: hdr("#ff3b1c", 3) }), 0, 0.9, -2.5, head);
    g.add(t);
    return { group: t, head, eye };
  });
  // vents: shut behind plates until the turrets are gone
  const hot = new THREE.MeshBasicMaterial({ color: hdr("#ff7a26", 1.7) });
  const vents = [-1, 1].map((s) => {
    const v = new THREE.Group(), L = assembly();
    v.position.set(s * 17.8, 0, 36);
    v.rotation.y = (s * Math.PI) / 2;
    add(new THREE.PlaneGeometry(9.4, 11.4), hot, 0, 0, 0.05, v);
    L.add(p.dark, new THREE.BoxGeometry(10.6, 0.8, 1.2), [0, 6, 0.4]).add(p.dark, new THREE.BoxGeometry(10.6, 0.8, 1.2), [0, -6, 0.4]).add(p.dark, new THREE.BoxGeometry(0.8, 12, 1.2), [5, 0, 0.4], [], { both: true });
    for (let i = -3; i <= 3; i++) L.add(p.steel, new THREE.BoxGeometry(9.4, 1.1, 0.12), [0, i * 1.6, 0.6], [0.7, 0, 0]);
    L.build(v);
    v.add(glow("#ff7a26", 20, 0.6));
    v.visible = false;
    g.add(v);
    return v;
  });
  const parts = [];
  for (const [x, y] of [[-8, -5], [8, -5], [-8, 5], [8, 5]]) { const n = nozzle(3.4, "#ff6a2c", parts); n.position.set(x, y, 52.2); g.add(n); }
  A.build(g);
  g.userData = {
    turrets, vents, spheres: [[-34, 9], [-18, 11], [-2, 11], [14, 11], [30, 17], [45, 17]].map(([z, r]) => ({ c: new THREE.Vector3(0, 0, z), r })),
    engines: [new THREE.Vector3(-8, 0, 53), new THREE.Vector3(8, 0, 53)], muzzle: new THREE.Vector3(0, 10, -20), setThrust: thrustSetter(parts, 0.4),
  };
  return g;
}

// Contact mine: a cast shell bolted round its waist, eight lead horns.
export function buildMine() {
  const p = paint(), A = assembly();
  const cast = surface("green_metal_rust", { color: "#5d5a53", tile: 2.4, metal: 0.5, rough: 0.9, bump: 1.6 });
  A.add(cast, new THREE.SphereGeometry(1.8, 36, 24)).add(cast, new THREE.CylinderGeometry(2.02, 2.02, 0.3, 40));
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; A.add(p.steel, new THREE.CylinderGeometry(0.09, 0.09, 0.5, 6), [Math.cos(a) * 1.92, 0, Math.sin(a) * 1.92]); }
  for (const y of [-1, 1]) for (let i = 0; i < 4; i++) {
    const a = (i / 4 + (y > 0 ? 0.125 : 0)) * Math.PI * 2, d = new THREE.Vector3(Math.cos(a), y * 0.75, Math.sin(a)).normalize();
    const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d));
    A.add(p.dark, new THREE.CylinderGeometry(0.34, 0.4, 0.22, 16), d.clone().multiplyScalar(1.85).toArray(), [e.x, e.y, e.z]);
    A.add(p.gnawRed, new THREE.CapsuleGeometry(0.15, 0.55, 4, 12), d.clone().multiplyScalar(2.2).toArray(), [e.x, e.y, e.z]);
  }
  A.add(p.steel, new THREE.TorusGeometry(0.4, 0.09, 8, 20), [0, 2.1, 0]);
  const g = A.build(), l = lamp("#ff3b22", 7, 1.4);
  g.add(l);
  g.userData.lamp = l;
  return g;
}

// Loose freight ("salvage") or a repair chest, at a size you can fly into.
const FREIGHT = [["portable_generator", 4.4], ["old_military_crate", 5], ["propane_tank", 3.8], ["industrial_storage_cart", 5], ["metal_toolbox", 4]];
let nextFreight = 0;
export function buildPickup(kind) {
  const g = new THREE.Group();
  const [name, size] = kind === "repair" ? ["metal_tool_chest", 4.2] : FREIGHT[nextFreight++ % FREIGHT.length];
  const o = prop(name, { size });
  o.position.y = -o.size.y / 2;
  g.add(o, lamp(kind === "repair" ? "#fff0d8" : "#ff9a4a", 8, 0.35));
  return g;
}
