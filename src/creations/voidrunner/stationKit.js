import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { canvasTexture, glowTexture, rng } from "./kit.js";
import { surface, prop } from "./models.js";

// Building blocks for Anchor Station: a static-geometry batcher with XZ
// collision, the material palette, room shells with shared door gaps,
// procedural screen/sign/decal textures and the sky outside the windows.

export const SKIN = 0.15;

function tiledBox(w, h, d, tile, ou, ov) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++)
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      uv.setXY(i, (uv.getX(i) * dims[f][0]) / tile + ou, (uv.getY(i) * dims[f][1]) / tile + ov);
    }
  return g;
}

// Static geometry is queued per material and per 12 m square of deck, and
// merged on flush(), so a room costs a handful of draw calls and the rooms
// behind you cost none.
// Positions are (x, bottomY, z) for boxes and upright cylinders.
export function createBuilder(scene) {
  const batches = new Map();
  const walls = [];
  const frames = [new THREE.Matrix4()];
  const yaws = [0];
  const o3 = new THREE.Object3D();
  const v = new THREE.Vector3();
  const r = rng(77);
  const cur = () => frames[frames.length - 1];

  const B = {
    walls,
    geo(mat, g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
      o3.position.set(x, y, z);
      o3.rotation.set(rx, ry, rz);
      o3.updateMatrix();
      g.applyMatrix4(o3.matrix).applyMatrix4(cur());
      const p = o3.position.applyMatrix4(cur()), key = `${mat.uuid}|${Math.round(p.x / 12)}|${Math.round(p.z / 12)}`;
      if (!batches.has(key)) batches.set(key, { mat, list: [] });
      batches.get(key).list.push(g);
    },
    box(mat, w, h, d, x, y, z, o = {}) {
      const g = mat.userData.tile ? tiledBox(w, h, d, mat.userData.tile, r(), r()) : new THREE.BoxGeometry(w, h, d);
      B.geo(mat, g, x, y + h / 2, z, o.rx || 0, o.ry || 0, o.rz || 0);
      if (o.solid) B.solid(x, z, w, d, o.ry || 0);
    },
    // cushions, mattresses, worktops: a box with its edges worn round
    soft(mat, w, h, d, x, y, z, o = {}) {
      B.geo(mat, new RoundedBoxGeometry(w, h, d, 3, o.r ?? Math.min(w, h, d) * 0.4), x, y + h / 2, z, o.rx || 0, o.ry || 0, o.rz || 0);
    },
    // a modelled prop standing at (x, y, z); solid by default when on the floor
    put(name, x, z, ry = 0, { y = 0, solid = y === 0, ...o } = {}) {
      const p = prop(name, o);
      B.place(p, x, y, z, ry);
      if (solid) B.solid(x, z, p.size.x, p.size.z, ry);
      return p;
    },
    cyl(mat, rad, h, x, y, z, o = {}) {
      const g = new THREE.CylinderGeometry(o.top ?? rad, rad, h, o.seg ?? 14, 1, !!o.open);
      if (o.axis === "x") B.geo(mat, g, x, y, z, 0, 0, Math.PI / 2);
      else if (o.axis === "z") B.geo(mat, g, x, y, z, Math.PI / 2, 0, 0);
      else B.geo(mat, g, x, y + h / 2, z, o.rx || 0, 0, o.rz || 0);
      if (o.solid) B.solid(x, z, rad * 2, rad * 2, 0);
    },
    ball(mat, rad, x, y, z, sx = 1, sy = 1, sz = 1) {
      const g = new THREE.SphereGeometry(rad, 12, 9);
      g.scale(sx, sy, sz);
      B.geo(mat, g, x, y, z);
    },
    // footprint of a (possibly rotated) local box, stored as a world AABB
    solid(x, z, w, d, ry = 0) {
      let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
      const c = Math.cos(ry), s = Math.sin(ry);
      for (const [dx, dz] of [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]) {
        v.set(x + dx * c + dz * s, 0, z - dx * s + dz * c).applyMatrix4(cur());
        minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x);
        minZ = Math.min(minZ, v.z); maxZ = Math.max(maxZ, v.z);
      }
      walls.push({ minX, maxX, minZ, maxZ });
    },
    block(minX, maxX, minZ, maxZ) { walls.push({ minX, maxX, minZ, maxZ }); },
    at(x, y, z, ry, fn) {
      o3.position.set(x, y, z);
      o3.rotation.set(0, ry, 0);
      o3.updateMatrix();
      frames.push(cur().clone().multiply(o3.matrix));
      yaws.push(yaws[yaws.length - 1] + ry);
      fn();
      frames.pop();
      yaws.pop();
    },
    world(x, y, z) { return new THREE.Vector3(x, y, z).applyMatrix4(cur()); },
    place(obj, x, y, z, ry = 0) {
      obj.position.set(x, y, z).applyMatrix4(cur());
      obj.rotation.y = ry + yaws[yaws.length - 1];
      scene.add(obj);
      return obj;
    },
    flush() {
      for (const { mat, list } of batches.values()) {
        const merged = mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));
        for (const g of list) g.dispose();
        const mesh = new THREE.Mesh(merged, mat);
        const lit = !!mat.isMeshStandardMaterial;
        mesh.castShadow = lit && !mat.userData.noCast;
        mesh.receiveShadow = lit;
        mesh.matrixAutoUpdate = false;
        if (mat.userData.order) mesh.renderOrder = mat.userData.order;
        scene.add(mesh);
      }
      batches.clear();
    },
  };
  return B;
}

export function createMats() {
  const cache = new Map();
  const memo = (key, make) => cache.get(key) || (cache.set(key, make()), cache.get(key));
  const col = (c, k) => new THREE.Color(c).multiplyScalar(k);

  const M = {
    // unlit, pushed past the bloom threshold
    emis: (c, k = 2.2) => memo(`e${c}${k}`, () => new THREE.MeshBasicMaterial({ color: col(c, k), toneMapped: false })),
    paint: (c, rough = 0.62, metal = 0.1) => memo(`p${c}${rough}${metal}`, () => new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal })),
    // additive floor/wall light pool
    pool: (c, k = 0.3) =>
      memo(`g${c}${k}`, () => {
        const m = new THREE.MeshBasicMaterial({ map: glowTexture(), color: col(c, k), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false, fog: false });
        m.userData.order = 2;
        return m;
      }),
  };

  M.wallWarm = surface("green_metal_rust", { color: "#c9b592", tile: 2.6, metal: 0.15, rough: 0.9 });
  M.wallCorr = surface("metal_plate_02", { color: "#b4b5ab", tile: 2.4, metal: 0.1, rough: 1.7 });
  M.wallMess = surface("green_metal_rust", { color: "#b9bd9c", tile: 3, metal: 0.15, rough: 0.9 });
  M.wallDark = surface("metal_plate_02", { color: "#6b7d8a", tile: 3, metal: 0.1, rough: 1.7 });
  M.wallBay = surface("factory_wall", { color: "#9aa09c", tile: 3, metal: 0.25, rough: 0.9 });
  M.wallHangar = surface("factory_wall", { color: "#a5b0b3", tile: 4, metal: 0.3, rough: 0.9 });
  M.floorDeck = surface("metal_plate", { color: "#777d80", tile: 1.4, metal: 0.6, rough: 0.8 });
  M.floorWarm = surface("rubber_tiles", { color: "#b9a68e", tile: 2 });
  M.floorDark = surface("rubber_tiles", { color: "#8f9aa3", tile: 2 });
  M.floorHangar = surface("hangar_concrete_floor", { color: "#ffffff", tile: 5, metal: 0 });
  M.ceil = surface("metal_plate_02", { color: "#5a5e5e", tile: 3, metal: 0.1, rough: 2 });

  M.floorMess = new THREE.MeshStandardMaterial({
    map: canvasTexture(256, 256, (g) => {
      const rr = rng(9);
      for (let y = 0; y < 4; y++)
        for (let x = 0; x < 4; x++) {
          const l = 6 * (rr() - 0.5);
          g.fillStyle = (x + y) % 2 ? `rgb(${96 + l},${88 + l},${72 + l})` : `rgb(${46 + l},${72 + l},${74 + l})`;
          g.fillRect(x * 64, y * 64, 64, 64);
          g.strokeStyle = "rgba(0,0,0,.35)";
          g.strokeRect(x * 64 + 0.5, y * 64 + 0.5, 63, 63);
        }
      for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(0,0,0,${rr() * 0.08})`; g.fillRect(rr() * 256, rr() * 256, 2 + rr() * 4, 1 + rr() * 2); }
    }),
    roughness: 0.45, metalness: 0.15,
  });
  M.floorMess.userData.tile = 2.4;

  M.hazard = new THREE.MeshStandardMaterial({
    map: canvasTexture(128, 128, (g) => {
      g.fillStyle = "#17181a"; g.fillRect(0, 0, 128, 128);
      g.fillStyle = "#e0a21c";
      for (let s = -128; s < 256; s += 64) { g.beginPath(); g.moveTo(s, 128); g.lineTo(s + 32, 128); g.lineTo(s + 160, 0); g.lineTo(s + 128, 0); g.fill(); }
      const rr = rng(4);
      for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(0,0,0,${rr() * 0.25})`; g.fillRect(rr() * 128, rr() * 128, 2 + rr() * 6, 1 + rr() * 2); }
    }),
    roughness: 0.6, metalness: 0.2,
  });
  M.hazard.userData.tile = 0.6;

  M.metal = surface("green_metal_rust", { color: "#6b7175", tile: 1.6, metal: 0.7, rough: 0.7, bump: 0.5 });
  M.dark = surface("metal_plate_02", { color: "#30343a", tile: 1.8, metal: 0.4, rough: 0.8, bump: 0.6 });
  M.steel = surface("green_metal_rust", { color: "#c9ced0", tile: 1.6, metal: 0.85, rough: 0.5, bump: 0.4 });
  M.rubber = M.paint("#0e0f10", 0.95, 0);
  M.orange = M.paint("#c8641e", 0.5, 0.25);
  M.yellow = M.paint("#d9a11b", 0.5, 0.25);
  M.teal = M.paint("#1f6f73", 0.55, 0.2);
  M.red = M.paint("#a8281e", 0.5, 0.2);
  M.cream = M.paint("#d8cfb8", 0.7, 0);
  M.white = M.paint("#e6e8e6", 0.55, 0.05);
  M.navy = M.paint("#232c40", 0.8, 0);
  M.wood = M.paint("#6e4a2c", 0.65, 0);
  M.glass = new THREE.MeshStandardMaterial({ color: "#9fd6ff", transparent: true, opacity: 0.1, roughness: 0.04, metalness: 0.9, depthWrite: false });
  M.glass.userData.noCast = true;
  return M;
}

// Door and window gaps are shared: every room shell that has a wall on a
// gap's line cuts it, so adjoining rooms always agree on their openings.
// gap = { axis: "x" | "z" (the direction the wall runs), at, a, b, h, sill?, block? }
// `line({axis, line, into, a, b, h})` is called for every full-height stretch
// so the caller can put structure on it (see bulkhead.js).
export function shell(B, gaps, room, wallMat, floorMat, ceilMat, line) {
  const { x0, x1, z0, z1, h } = room;
  B.box(floorMat, x1 - x0, 0.2, z1 - z0, (x0 + x1) / 2, -0.2, (z0 + z1) / 2);
  B.box(ceilMat, x1 - x0 + SKIN * 2, 0.2, z1 - z0 + SKIN * 2, (x0 + x1) / 2, h, (z0 + z1) / 2);
  const sides = [
    ["x", z0 - SKIN / 2, x0 - SKIN, x1 + SKIN, 1],
    ["x", z1 + SKIN / 2, x0 - SKIN, x1 + SKIN, -1],
    ["z", x0 - SKIN / 2, z0, z1, 1],
    ["z", x1 + SKIN / 2, z0, z1, -1],
  ];
  for (const [axis, at, from, to, into] of sides) {
    const seg = (a, b, y0, y1, collide) => {
      if (b - a < 0.01 || y1 - y0 < 0.01) return;
      const mid = (a + b) / 2;
      if (axis === "x") B.box(wallMat, b - a, y1 - y0, SKIN, mid, y0, at);
      else B.box(wallMat, SKIN, y1 - y0, b - a, at, y0, mid);
      if (!collide) return;
      axis === "x" ? B.block(a, b, at - SKIN / 2, at + SKIN / 2) : B.block(at - SKIN / 2, at + SKIN / 2, a, b);
      line?.({ axis, line: at + (into * SKIN) / 2, into, a, b, h });
    };
    const cut = gaps.filter((g) => g.axis === axis && Math.abs(g.at - at) < 0.2 && g.b > from && g.a < to).sort((p, q) => p.a - q.a);
    let c = from;
    for (const g of cut) {
      seg(c, g.a, 0, h, true);
      seg(g.a, g.b, g.h, h, false);
      if (g.sill) seg(g.a, g.b, 0, g.sill, false);
      if (g.sill || g.block) axis === "x" ? B.block(g.a, g.b, at - SKIN / 2, at + SKIN / 2) : B.block(at - SKIN / 2, at + SKIN / 2, g.a, g.b);
      c = g.b;
    }
    seg(c, to, 0, h, true);
  }
}

// Portal frame filling the wall cavity around a gap, plus a threshold plate.
export function portal(B, M, g, { depth = 0.44, frame = M.metal, strip = "#ffb347", jamb = 0.12 } = {}) {
  const w = g.b - g.a, mid = (g.a + g.b) / 2;
  const put = (bw, bh, bd, along, y) => (g.axis === "x" ? B.box(frame, bw, bh, bd, along, y, g.at) : B.box(frame, bd, bh, bw, g.at, y, along));
  put(jamb, g.h, depth, g.a - jamb / 2 + 0.02, 0);
  put(jamb, g.h, depth, g.b + jamb / 2 - 0.02, 0);
  put(w + jamb * 2, 0.14, depth, mid, g.h - 0.02);
  if (!g.sill) g.axis === "x" ? B.box(M.dark, w, 0.212, 0.34, mid, -0.2, g.at) : B.box(M.dark, 0.34, 0.212, w, g.at, -0.2, mid);
  if (strip) {
    const e = M.emis(strip, 2.4);
    for (const s of [-1, 1]) g.axis === "x" ? B.box(e, w - 0.1, 0.025, 0.02, mid, g.h - 0.05, g.at + s * (depth / 2 + 0.005)) : B.box(e, 0.02, 0.025, w - 0.1, g.at + s * (depth / 2 + 0.005), g.h - 0.05, mid);
  }
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
}

// Backed wayfinding sign. arrow: "l" | "r" | "u" draws a chevron on that side.
export function plaque(text, { w = 1.6, h = 0.36, fg = "#ffb347", bg = "#101316", sub = "", arrow = "", k = 1.9, clear = false } = {}) {
  const px = 300;
  const cw = Math.round(w * px), ch = Math.round(h * px);
  const tex = canvasTexture(cw, ch, (g) => {
    if (!clear) {
      g.fillStyle = "#ddd0ae"; g.fillRect(0, 0, cw, ch);
      g.fillStyle = fg === "#59e0e8" ? "#2f6f7a" : fg === "#7cf0a8" ? "#4c7a4a" : "#c4551c"; g.fillRect(0, ch * 0.86, cw, ch * 0.14);
    }
    const pad = ch * 0.3;
    let tx = cw / 2;
    if (arrow) {
      const ax = arrow === "l" ? pad + ch * 0.12 : cw - pad - ch * 0.12, s = ch * 0.2;
      g.strokeStyle = "#1d1c19"; g.lineWidth = ch * 0.09; g.lineCap = "round"; g.lineJoin = "round";
      g.beginPath();
      if (arrow === "l") { g.moveTo(ax + s * 0.6, ch / 2 - s); g.lineTo(ax - s * 0.6, ch / 2); g.lineTo(ax + s * 0.6, ch / 2 + s); }
      else if (arrow === "r") { g.moveTo(ax - s * 0.6, ch / 2 - s); g.lineTo(ax + s * 0.6, ch / 2); g.lineTo(ax - s * 0.6, ch / 2 + s); }
      else { g.moveTo(ax - s, ch / 2 + s * 0.6); g.lineTo(ax, ch / 2 - s * 0.6); g.lineTo(ax + s, ch / 2 + s * 0.6); }
      g.stroke();
      tx += arrow === "l" ? ch * 0.22 : -ch * 0.22;
    }
    g.fillStyle = clear ? fg : "#1d1c19";
    g.textAlign = "center"; g.textBaseline = "middle";
    const size = sub ? ch * 0.42 : ch * 0.52;
    g.font = `700 ${size}px 'Bahnschrift', 'Segoe UI', sans-serif`;
    try { g.letterSpacing = `${size * 0.12}px`; } catch {}
    g.fillText(text, tx, sub ? ch * 0.4 : ch * 0.54, cw - pad * 2.4);
    if (sub) {
      g.globalAlpha = 0.7;
      g.font = `500 ${ch * 0.2}px 'Bahnschrift', 'Segoe UI', sans-serif`;
      g.fillText(sub, tx, ch * 0.76, cw - pad * 2);
    }
  });
  const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, color: new THREE.Color().setScalar(clear ? k : k * 0.42), transparent: clear, depthWrite: !clear });
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
}

const TEAL = "#59e0e8", AMBER = "#ffb347", RED = "#ff4a3a", GREEN = "#7cf0a8";

function uiFrame(g, w, h, title, col = TEAL, right = "") {
  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, "#03151c"); bg.addColorStop(1, "#010a0e");
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = "rgba(90,220,230,.07)"; g.lineWidth = 1;
  for (let x = 0; x < w; x += 32) { g.beginPath(); g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, h); g.stroke(); }
  for (let y = 0; y < h; y += 32) { g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(w, y + 0.5); g.stroke(); }
  g.fillStyle = col; g.font = "600 22px Consolas, monospace"; g.textBaseline = "top"; g.textAlign = "left";
  g.fillText(title, 18, 14);
  g.textAlign = "right"; g.globalAlpha = 0.6; g.fillText(right, w - 18, 14); g.globalAlpha = 1; g.textAlign = "left";
  g.fillRect(18, 44, w - 36, 2);
}

// Screen content. Every kind is drawn once; life comes from the scene
// (flicker, the hologram), not from re-rasterising canvases.
export function screenTexture(kind, seed = 1) {
  const r = rng(seed);
  const big = kind === "network";
  const w = big ? 1024 : 512, h = big ? 512 : 320;
  return canvasTexture(w, h, (g) => {
    if (kind === "network") {
      uiFrame(g, w, h, "BEACON NETWORK // DELTA TRANSFER", TEAL, "4 OF 12 DARK");
      const cx = 600, cy = 285;
      g.strokeStyle = "rgba(90,224,232,.35)"; g.lineWidth = 1.5;
      for (const rad of [70, 130, 190]) { g.beginPath(); g.ellipse(cx, cy, rad * 1.5, rad, 0, 0, 7); g.stroke(); }
      g.fillStyle = "rgba(255,74,58,.1)";
      g.beginPath(); g.ellipse(840, 180, 150, 90, -0.4, 0, 7); g.fill();
      g.strokeStyle = "rgba(255,74,58,.5)"; g.setLineDash([6, 6]); g.stroke(); g.setLineDash([]);
      g.fillStyle = RED; g.font = "16px Consolas, monospace"; g.fillText("GRAVEYARD FIELD", 770, 120);
      const pts = [];
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 + 0.2, rad = i % 2 ? 190 : 130;
        pts.push([cx + Math.cos(a) * rad * 1.5, cy + Math.sin(a) * rad, [0, 1, 10, 11].includes(i)]);
      }
      pts.forEach(([x, y, dead], i) => {
        const [nx, ny, nd] = pts[(i + 1) % 12];
        g.strokeStyle = dead || nd ? "rgba(255,74,58,.35)" : "rgba(90,224,232,.5)";
        g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
        g.beginPath(); g.moveTo(x, y); g.lineTo(cx, cy); g.globalAlpha = 0.35; g.stroke(); g.globalAlpha = 1;
      });
      pts.forEach(([x, y, dead], i) => {
        g.fillStyle = dead ? RED : TEAL;
        g.beginPath(); g.arc(x, y, dead ? 6 : 7, 0, 7); g.fill();
        if (dead) { g.strokeStyle = RED; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 13, 0, 7); g.stroke(); }
        g.font = "13px Consolas, monospace";
        g.fillText(`D-${String(i + 1).padStart(2, "0")}`, x + 12, y - 16);
      });
      g.fillStyle = AMBER; g.beginPath(); g.arc(cx, cy, 12, 0, 7); g.fill();
      g.font = "600 18px Consolas, monospace"; g.fillText("DELTA", cx + 18, cy - 8);
      g.strokeStyle = AMBER; g.lineWidth = 2; g.setLineDash([10, 8]);
      g.beginPath(); g.moveTo(90, 430); g.quadraticCurveTo(300, 400, cx, cy); g.stroke(); g.setLineDash([]);
      g.fillStyle = AMBER; g.fillRect(80, 420, 20, 20); g.fillText("ANCHOR", 110, 424);
      g.fillStyle = TEAL; g.font = "15px Consolas, monospace";
      ["RELAY SWEEP 04:12", "LAST CONTACT D-11 03:27", "LAST CONTACT D-01 03:51", "CAUSE: UNKNOWN"].forEach((s, i) => {
        g.fillStyle = i === 3 ? RED : TEAL; g.fillText(s, 30, 70 + i * 24);
      });
    } else if (kind === "list") {
      uiFrame(g, w, h, "BEACON STATUS", TEAL, "LIVE");
      g.font = "17px Consolas, monospace";
      for (let i = 0; i < 12; i++) {
        const dead = [0, 1, 10, 11].includes(i), y = 58 + i * 21;
        g.fillStyle = dead ? RED : i % 2 ? TEAL : "#9ff3f7";
        g.fillText(`D-${String(i + 1).padStart(2, "0")}`, 20, y);
        g.fillText(dead ? "NO SIGNAL" : "NOMINAL", 110, y);
        g.globalAlpha = 0.6;
        g.fillRect(250, y + 5, dead ? 6 : 60 + r() * 170, 8);
        g.globalAlpha = 1;
      }
    } else if (kind === "pads") {
      uiFrame(g, w, h, "ANCHOR TRAFFIC", AMBER, "PADS");
      g.font = "19px Consolas, monospace";
      [["PAD 1", "WREN", "OUT ON RUN", TEAL], ["PAD 2", "KESTREL", "FUELLED", GREEN], ["PAD 3", "---", "SEALED", "#60727a"]].forEach(([p, s, st, c], i) => {
        const y = 66 + i * 58;
        g.fillStyle = AMBER; g.fillText(p, 20, y);
        g.fillStyle = "#e8eef0"; g.fillText(s, 110, y);
        g.fillStyle = c; g.fillText(st, 250, y);
        g.globalAlpha = 0.25; g.fillRect(20, y + 30, w - 40, 1); g.globalAlpha = 1;
      });
      g.fillStyle = AMBER; g.font = "16px Consolas, monospace";
      g.fillText("NEXT DEP  KESTREL > DELTA TRANSFER", 20, 250);
      g.fillStyle = TEAL; g.fillText("CARGO  MED-07  PRIORITY", 20, 276);
    } else if (kind === "wave") {
      uiFrame(g, w, h, "CARRIER BAND 7", TEAL, "STATIC");
      g.strokeStyle = TEAL; g.lineWidth = 2; g.beginPath();
      for (let x = 20; x < w - 20; x += 3) {
        const env = 0.25 + 0.75 * Math.pow(Math.sin(x * 0.012 + 1), 2);
        const y = 180 + (r() - 0.5) * 150 * env;
        x === 20 ? g.moveTo(x, y) : g.lineTo(x, y);
      }
      g.stroke();
      g.strokeStyle = RED; g.lineWidth = 2; g.beginPath();
      for (let x = 20; x < w - 20; x += 6) { const y = 180 + Math.sin(x * 0.05) * 16 * Math.sin(x * 0.007); x === 20 ? g.moveTo(x, y) : g.lineTo(x, y); }
      g.stroke();
      g.fillStyle = RED; g.font = "15px Consolas, monospace"; g.fillText("UNREGISTERED CARRIER UNDER NOISE FLOOR", 20, 285);
    } else if (kind === "menu") {
      const bg = g.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, "#1c1206"); bg.addColorStop(1, "#0c0703");
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      g.fillStyle = AMBER; g.textBaseline = "top"; g.font = "700 34px 'Bahnschrift', 'Segoe UI', sans-serif";
      g.fillText("MESS  /  TODAY", 22, 18);
      g.fillRect(22, 62, w - 44, 3);
      g.font = "22px Consolas, monospace";
      [["BROTH NOODLES", "2 CR"], ["RED RICE + EGG", "3 CR"], ["DRIFT DUMPLINGS", "3 CR"], ["SYNTH-COFFEE", "FREE"], ["REAL COFFEE", "ASK LEN"]].forEach(([a, b], i) => {
        g.fillStyle = i === 3 ? "#ffe2a8" : AMBER;
        g.textAlign = "left"; g.fillText(a, 22, 86 + i * 42);
        g.textAlign = "right"; g.fillText(b, w - 22, 86 + i * 42);
      });
      g.textAlign = "left";
    } else if (kind === "manifest") {
      uiFrame(g, w, h, "CARGO MANIFEST", AMBER, "BAY 01");
      g.font = "17px Consolas, monospace";
      [["MED-07", "DELTA TRANSFER", "PRIORITY", GREEN], ["HYD-22", "ANCHOR MESS", "HOLD", TEAL], ["PRT-113", "PAD 1 / WREN", "HOLD", TEAL], ["FUEL-A", "PAD 2", "LOADED", "#9ff3f7"], ["SCR-40", "RECLAIM", "QUEUE", "#60727a"], ["PRT-09", "DELTA TRANSFER", "DELAYED", RED]].forEach(([a, b, c, co], i) => {
        const y = 62 + i * 38;
        if (i === 0) { g.fillStyle = "rgba(124,240,168,.14)"; g.fillRect(12, y - 6, w - 24, 32); }
        g.fillStyle = i ? "#c6d6da" : GREEN; g.fillText(a, 20, y);
        g.fillStyle = "#8fa4aa"; g.fillText(b, 130, y);
        g.fillStyle = co; g.fillText(c, 370, y);
      });
    } else if (kind === "vend") {
      const bg = g.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, "#35103a"); bg.addColorStop(1, "#0b1a33");
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      const cols = ["#ff5fa2", "#59e0e8", "#ffd166", "#7cf0a8", "#ff8a4a"];
      for (let y = 0; y < 4; y++) for (let x = 0; x < 7; x++) {
        g.fillStyle = cols[Math.floor(r() * 5)];
        roundRect(g, 28 + x * 66, 22 + y * 72, 44, 54, 8); g.fill();
        g.fillStyle = "rgba(255,255,255,.4)"; g.fillRect(34 + x * 66, 30 + y * 72, 8, 30);
      }
    } else {
      // terminal: scrolling log
      uiFrame(g, w, h, kind.toUpperCase(), TEAL, "");
      g.font = "15px Consolas, monospace";
      for (let i = 0; i < 12; i++) {
        g.fillStyle = r() < 0.12 ? AMBER : r() < 0.08 ? RED : "rgba(120,235,240,.85)";
        const len = 8 + Math.floor(r() * 40);
        let s = "";
        for (let k = 0; k < len; k++) s += r() < 0.18 ? " " : "0123456789ABCDEF:/-."[Math.floor(r() * 20)];
        g.fillText(s, 20, 58 + i * 21);
      }
    }
  });
}

export function screen(kind, w, h, { k = 1.5, seed = 1 } = {}) {
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: screenTexture(kind, seed), toneMapped: false, color: new THREE.Color(k, k, k) }));
}

export function posterTexture(n) {
  return canvasTexture(256, 360, (g) => {
    if (n === 0) {
      const bg = g.createLinearGradient(0, 0, 0, 360);
      bg.addColorStop(0, "#0d2a3a"); bg.addColorStop(0.6, "#c95f2c"); bg.addColorStop(1, "#f2c36b");
      g.fillStyle = bg; g.fillRect(0, 0, 256, 360);
      g.fillStyle = "#f7e2b0"; g.beginPath(); g.arc(128, 200, 70, 0, 7); g.fill();
      g.strokeStyle = "#0d2a3a"; g.lineWidth = 5;
      for (let i = -2; i < 3; i++) { g.beginPath(); g.moveTo(58, 200 + i * 20); g.lineTo(198, 200 + i * 20); g.stroke(); }
      g.strokeStyle = "#f7e2b0"; g.lineWidth = 4; g.beginPath(); g.ellipse(128, 200, 120, 22, -0.3, 0, 7); g.stroke();
      g.fillStyle = "#fff4d6"; g.font = "700 34px 'Bahnschrift', sans-serif"; g.textAlign = "center";
      g.fillText("VISIT CALDER", 128, 60); g.font = "500 15px 'Bahnschrift', sans-serif"; g.fillText("STORM SEASON ALL YEAR", 128, 330);
    } else if (n === 1) {
      g.fillStyle = "#1a1d22"; g.fillRect(0, 0, 256, 360);
      g.fillStyle = "#e0a21c"; g.fillRect(0, 0, 256, 70); g.fillRect(0, 300, 256, 60);
      g.fillStyle = "#17181a"; g.font = "800 40px 'Bahnschrift', sans-serif"; g.textAlign = "center"; g.fillText("CHECK", 128, 52);
      g.fillStyle = "#e8eef0"; g.font = "800 44px 'Bahnschrift', sans-serif"; g.fillText("YOUR", 128, 150); g.fillText("SEALS", 128, 200);
      g.font = "600 17px 'Bahnschrift', sans-serif"; g.fillText("412 DAYS SINCE LAST BREACH", 128, 250);
      g.fillStyle = "#17181a"; g.font = "700 20px 'Bahnschrift', sans-serif"; g.fillText("ANCHOR SAFETY BOARD", 128, 338);
    } else {
      g.fillStyle = "#d9cdb0"; g.fillRect(0, 0, 256, 360);
      const rr = rng(n * 7 + 3);
      for (let i = 0; i < 9; i++) {
        g.save(); g.translate(30 + rr() * 150, 30 + rr() * 250); g.rotate((rr() - 0.5) * 0.3);
        g.fillStyle = ["#f4f1e6", "#ffe08a", "#bfe3e6", "#f6b9a8"][Math.floor(rr() * 4)];
        g.fillRect(0, 0, 70, 56);
        g.fillStyle = "rgba(20,20,30,.6)";
        for (let l = 0; l < 4; l++) g.fillRect(8, 10 + l * 10, 20 + rr() * 34, 3);
        g.fillStyle = "#b3261e"; g.beginPath(); g.arc(35, 5, 4, 0, 7); g.fill();
        g.restore();
      }
    }
  });
}

export function rugTexture() {
  return canvasTexture(256, 160, (g) => {
    g.fillStyle = "#7a2f22"; g.fillRect(0, 0, 256, 160);
    g.strokeStyle = "#d9a441"; g.lineWidth = 5; g.strokeRect(10, 10, 236, 140);
    g.strokeStyle = "#1f4f55"; g.lineWidth = 8; g.strokeRect(24, 24, 208, 112);
    g.fillStyle = "#d9a441";
    for (let i = 0; i < 6; i++) { g.save(); g.translate(48 + i * 32, 80); g.rotate(Math.PI / 4); g.fillRect(-10, -10, 20, 20); g.restore(); }
    const rr = rng(2);
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${rr() * 0.15})`; g.fillRect(rr() * 256, rr() * 160, 1, 3); }
  });
}

// Painted landing pad: ring, number, approach chevrons. Transparent canvas.
export function padTexture(label) {
  return canvasTexture(1024, 1024, (g) => {
    g.clearRect(0, 0, 1024, 1024);
    g.translate(512, 512);
    g.strokeStyle = "rgba(226,170,40,.85)"; g.lineWidth = 16;
    g.beginPath(); g.arc(0, 0, 470, 0, 7); g.stroke();
    g.setLineDash([40, 28]); g.lineWidth = 8; g.strokeStyle = "rgba(230,236,238,.55)";
    g.beginPath(); g.arc(0, 0, 420, 0, 7); g.stroke(); g.setLineDash([]);
    g.strokeStyle = "rgba(230,236,238,.5)"; g.lineWidth = 6;
    g.beginPath(); g.moveTo(-90, 0); g.lineTo(90, 0); g.moveTo(0, -90); g.lineTo(0, 90); g.stroke();
    g.fillStyle = "rgba(226,170,40,.8)";
    for (let i = 0; i < 4; i++) { const y = 150 + i * 66; g.beginPath(); g.moveTo(-70, y); g.lineTo(0, y + 40); g.lineTo(70, y); g.lineTo(70, y + 22); g.lineTo(0, y + 62); g.lineTo(-70, y + 22); g.fill(); }
    g.fillStyle = "rgba(230,236,238,.75)"; g.font = "800 230px 'Bahnschrift', sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(label, 0, -230);
    g.globalCompositeOperation = "destination-out";
    const rr = rng(8);
    for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(0,0,0,${rr() * 0.5})`; g.fillRect((rr() - 0.5) * 1000, (rr() - 0.5) * 1000, 3 + rr() * 26, 2 + rr() * 5); }
  });
}

export function decal(tex, w, h, { opacity = 1 } = {}) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, transparent: true, opacity, roughness: 0.7, metalness: 0.1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  m.receiveShadow = true;
  m.renderOrder = 1;
  return m;
}

// Soft slanted shaft of light (window or hangar mouth), brightest at its source.
export function shaft(w, len, color, opacity = 0.2) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uCol: { value: new THREE.Color(color) }, uOp: { value: opacity } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 uCol; uniform float uOp; varying vec2 vUv;
      void main(){ float e = smoothstep(0.0, 0.3, vUv.x) * smoothstep(1.0, 0.7, vUv.x);
        float a = uOp * e * pow(max(vUv.y, 0.0), 1.6) * smoothstep(1.0, 0.94, vUv.y); gl_FragColor = vec4(uCol * a, 1.0); }`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, len), mat);
  m.renderOrder = 3;
  return m;
}

export function forceField(w, h) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uSize: { value: new THREE.Vector2(w, h) } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec2 uSize; varying vec2 vUv;
      void main(){
        vec2 p = vUv * uSize;
        vec2 d = min(vUv, 1.0 - vUv) * uSize;
        float edge = exp(-min(d.x, d.y) * 1.6);
        float sweep = exp(-abs(fract(vUv.y * 1.0 - uTime * 0.07) - 0.5) * 26.0);
        float ripple = 0.5 + 0.5 * sin(p.x * 0.9 + sin(p.y * 0.7 + uTime * 0.8) * 2.0 - uTime * 0.6);
        float a = 0.012 + edge * 0.3 + sweep * 0.05 + ripple * 0.02;
        gl_FragColor = vec4(vec3(0.25, 0.85, 1.0) * a, 1.0);
      }`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  m.renderOrder = 4;
  m.tick = (t) => (mat.uniforms.uTime.value = t);
  return m;
}

const NOISE = /* glsl */ `
  float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
  float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 1.7; a *= 0.5; } return s; }`;

// Everything outside the hull: stars, the gas giant Calder with its ring,
// and the Drift, a glittering debris band. The group rides the camera, so
// it reads as infinitely far without a huge far plane.
export const CALDER_DIR = new THREE.Vector3(0.3, 0.1, 1).normalize();
export const SUN_DIR = new THREE.Vector3(-0.82, 0.42, -0.18).normalize();

// `day` scales Calder's lit face: seen through a window it needs less than from open space.
export function createSky(scene, { day = 1 } = {}) {
  const sky = new THREE.Group();
  const r = rng(1234);
  const dirOnSphere = () => {
    const u = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - u * u);
    return [Math.cos(a) * s, u, Math.sin(a) * s];
  };

  const pointsMat = (twinkle) =>
    new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uPx: { value: Math.min(devicePixelRatio, 1.5) } },
      vertexShader: /* glsl */ `
        attribute vec4 col; uniform float uTime, uPx; varying vec3 vCol;
        void main(){
          float tw = ${twinkle ? "0.25 + 0.75 * pow(0.5 + 0.5 * sin(uTime * (0.6 + col.a * 2.4) + col.a * 90.0), 3.0)" : "0.85 + 0.15 * sin(uTime * 0.7 + col.a * 50.0)"};
          vCol = col.rgb * tw;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = (1.2 + col.a * 1.9) * uPx;
        }`,
      fragmentShader: `varying vec3 vCol; void main(){ vec2 d = gl_PointCoord - 0.5; float a = exp(-dot(d, d) * 9.0); gl_FragColor = vec4(vCol * a, 1.0); }`,
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    });
  const cloud = (n, place, tint, twinkle) => {
    const p = new Float32Array(n * 3), c = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const [x, y, z] = place();
      p.set([x, y, z], i * 3);
      c.set(tint(), i * 4);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    g.setAttribute("col", new THREE.BufferAttribute(c, 4));
    const pts = new THREE.Points(g, pointsMat(twinkle));
    pts.frustumCulled = false;
    sky.add(pts);
    return pts;
  };

  const stars = cloud(2600, () => dirOnSphere().map((k) => k * 520), () => {
    const b = Math.pow(r(), 5) * 3.2 + 0.25, w = r();
    return [b * (0.75 + w * 0.3), b * 0.85, b * (1.05 - w * 0.3), r()];
  }, false);

  // The Drift: a tilted band of debris catching the light.
  const tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.42, 0.3, -0.38));
  const v = new THREE.Vector3();
  const gauss = () => (r() + r() + r() - 1.5) * 0.9;
  const drift = cloud(2200, () => {
    const a = Math.PI * (0.05 + 0.9 * r()) + gauss() * 0.2;
    v.set(Math.cos(a), gauss() * 0.075 - 0.12, Math.sin(a)).normalize().applyQuaternion(tilt).multiplyScalar(480);
    return [v.x, v.y, v.z];
  }, () => {
    const b = Math.pow(r(), 3) * 3.4 + 0.3;
    return r() < 0.3 ? [b, b * 0.72, b * 0.38, r()] : [b * 0.55, b * 0.95, b, r()];
  }, true);
  for (let i = 0; i < 9; i++) {
    const a = Math.PI * (0.1 + 0.8 * (i / 8));
    v.set(Math.cos(a), -0.12, Math.sin(a)).normalize().applyQuaternion(tilt).multiplyScalar(470);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(i % 3 ? "#1b5f78" : "#5a3a78").multiplyScalar(0.16), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
    s.position.copy(v);
    s.scale.set(300, 110, 1);
    sky.add(s);
  }

  const R = 150;
  const calderPos = CALDER_DIR.clone().multiplyScalar(430);
  const planet = new THREE.Mesh(
    new THREE.SphereGeometry(R, 64, 48),
    new THREE.ShaderMaterial({
      uniforms: { uSun: { value: SUN_DIR }, uTime: { value: 0 }, uDay: { value: day } },
      vertexShader: `varying vec3 vObj; varying vec3 vN; varying vec3 vW;
        void main(){ vObj = position; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uSun; uniform float uTime, uDay; varying vec3 vObj; varying vec3 vN; varying vec3 vW;
        ${NOISE}
        void main(){
          vec3 p = normalize(vObj);
          vec3 q = vec3(p.x * 2.2, p.y * 8.0, p.z * 2.2);
          q.x += uTime * 0.012;
          float turb = fbm(q * 1.4 + fbm(q * 3.1) * 0.9);
          float band = sin(p.y * 24.0 + turb * 5.0) * 0.5 + 0.5;
          float wide = sin(p.y * 7.0 - turb * 3.0 + 1.3) * 0.5 + 0.5;
          vec3 c = mix(vec3(0.03, 0.16, 0.24), vec3(0.12, 0.46, 0.56), band);
          c = mix(c, vec3(0.78, 0.9, 0.86), pow(wide, 3.0) * 0.75);
          c = mix(c, vec3(0.95, 0.62, 0.3), smoothstep(0.6, 0.78, fbm(q * 2.6 + 9.0)) * 0.55 * (1.0 - wide));
          vec3 n = normalize(vN);
          float nl = dot(n, uSun);
          float day = smoothstep(-0.12, 0.6, nl);
          vec3 view = normalize(cameraPosition - vW);
          float rim = pow(1.0 - max(dot(n, view), 0.0), 2.6);
          vec3 col = (c * (day * 1.55 + 0.012) + vec3(0.25, 0.75, 1.0) * rim * (day * 0.9 + 0.04)) * uDay;
          float storm = step(0.93, noise(q * 5.0 + floor(uTime * 3.0))) * (1.0 - day) * smoothstep(0.6, 0.75, fbm(q * 2.0));
          col += vec3(0.5, 0.7, 1.0) * storm * 0.6;
          gl_FragColor = vec4(col, 1.0);
        }`,
    }),
  );
  planet.position.copy(calderPos);
  planet.rotation.set(0.25, 0.4, -0.3);
  const halo = new THREE.Mesh(
    new THREE.SphereGeometry(R * 1.05, 48, 32),
    new THREE.ShaderMaterial({
      uniforms: { uSun: { value: SUN_DIR } },
      vertexShader: `varying vec3 vN; varying vec3 vW; void main(){ vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform vec3 uSun; varying vec3 vN; varying vec3 vW;
        void main(){ vec3 n = normalize(vN); float f = pow(clamp(dot(n, normalize(vW - cameraPosition)) * 3.3, 0.0, 1.0), 2.0);
          float day = smoothstep(-0.3, 0.5, dot(n, uSun)); gl_FragColor = vec4(vec3(0.2, 0.65, 1.0) * f * (0.1 + day) * 0.9, 1.0); }`,
      side: THREE.BackSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    }),
  );
  halo.position.copy(calderPos);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(R * 1.32, R * 2.25, 128, 1),
    new THREE.ShaderMaterial({
      uniforms: { uR: { value: R }, uSun: { value: SUN_DIR }, uC: { value: calderPos } },
      vertexShader: `varying vec3 vP; varying vec3 vW; void main(){ vP = position; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `
        uniform float uR; uniform vec3 uSun; uniform vec3 uC; varying vec3 vP; varying vec3 vW;
        float h(float x){ return fract(sin(x * 91.7) * 43758.5); }
        void main(){
          float rr = length(vP.xy) / uR;
          float k = (rr - 1.32) / 0.93;
          float b = 0.0;
          b += 0.5 * mix(h(floor(rr * 22.0)), h(floor(rr * 22.0) + 1.0), smoothstep(0.0, 1.0, fract(rr * 22.0)));
          b += 0.5 * h(floor(rr * 90.0));
          float gap = smoothstep(0.02, 0.06, abs(k - 0.42));
          float a = b * gap * smoothstep(0.0, 0.06, k) * smoothstep(1.0, 0.8, k);
          // the planet's shadow falls across the far side of the ring
          vec3 rel = vW - cameraPosition - uC;
          float along = dot(rel, uSun);
          float off = length(rel - uSun * along);
          float lit = along > 0.0 ? 1.0 : smoothstep(uR * 0.95, uR * 1.05, off);
          gl_FragColor = vec4(mix(vec3(0.5, 0.75, 0.8), vec3(0.95, 0.85, 0.7), b) * a * (0.06 + 0.5 * lit), 1.0);
        }`,
      side: THREE.DoubleSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    }),
  );
  ring.position.copy(calderPos);
  ring.rotation.set(Math.PI / 2 - 0.22, 0.12, 0);
  sky.add(planet, halo, ring);

  // Far traffic: one slow running light crossing in front of Calder.
  const ship = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color("#ffd9a0").multiplyScalar(2.5), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
  ship.scale.setScalar(3.2);
  sky.add(ship);

  sky.traverse((o) => { o.frustumCulled = false; o.renderOrder = -10; });
  scene.add(sky);
  let t = 0;
  return {
    group: sky,
    update(dt, cam) {
      t += dt;
      sky.position.copy(cam);
      stars.material.uniforms.uTime.value = t;
      drift.material.uniforms.uTime.value = t;
      planet.material.uniforms.uTime.value = t;
      const k = (t * 0.012) % 1;
      ship.position.set(-260 + k * 520, 30 + Math.sin(k * 3.1) * 40, 300);
      ship.material.opacity = Math.sin(k * Math.PI);
    },
  };
}
