import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { surface, boxUV } from "./models.js";
import { rng } from "./kit.js";

// Ship architecture. Bare room shells are lined with repeating structure:
// a rib every bay, a kicked-out skirt, a sloped cove under the ceiling, and
// between them one of a handful of panels. The result has no flat walls and
// no square corners, which is most of what separates a ship from a house.
//
// Everything is built facing +Z with the wall face at z = 0, then queued on
// a stationKit builder, so a whole deck is a few draw calls.
const BAY = 1.35, RIB = 0.15, SKIRT = 0.42, COVE = 0.66, LOW = 4;

const round = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 1, Math.min(r, d / 2 - 0.001, w / 2 - 0.001, h / 2 - 0.001));
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);

export function linerMats(M, { pad = "#d9ccab", panel = "#b9b39c", frame = "#5a5c57", dirt = 0 } = {}) {
  const grime = dirt ? 1.5 : 0.9;
  return {
    pad: surface("green_metal_rust", { color: pad, tile: 1.7, metal: 0, rough: 1.1, bump: 0.25 }),
    panel: surface("metal_plate_02", { color: panel, tile: 2.2, metal: 0.05, rough: 1.5, bump: grime }),
    frame: surface("green_metal_rust", { color: frame, tile: 1.5, metal: 0.35, rough: 0.9, bump: 0.6 }),
    dark: surface("metal_plate_02", { color: "#2e3030", tile: 1.5, metal: 0.2, rough: 1.4 }),
    pipe: surface("rusty_metal_02", { color: dirt ? "#a98f78" : "#c9c0b2", tile: 1.2, metal: 0.4, rough: 0.9 }),
    warm: surface("green_metal_rust", { color: "#b5592a", tile: 1.4, metal: 0.15, rough: 0.9, bump: 0.5 }),
    emis: M.emis,
    dirt,
  };
}

// Side profile (distance from wall, height) pushed out to a thickness.
function profile(points, thick, bevel = 0.012) {
  const s = new THREE.Shape(points.map(([d, y]) => new THREE.Vector2(d, y)));
  return new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, steps: 1 }).translate(0, 0, -thick / 2).rotateY(-Math.PI / 2);
}

const PANELS = {
  // quilted pads, two by three
  pads(put, L, w, y0, y1) {
    const rows = Math.max(2, Math.round((y1 - y0) / 0.55)), ph = (y1 - y0) / rows, pw = w / 2;
    put(L.dark, box(w, y1 - y0, 0.02), 0, (y0 + y1) / 2, 0.012);
    for (let r = 0; r < rows; r++) for (const s of [-1, 1]) put(L.pad, round(pw - 0.025, ph - 0.025, 0.09, 0.04), (s * pw) / 2, y0 + ph * (r + 0.5), 0.045);
  },
  // a pressed sheet with a recessed belt line and quarter-turn fasteners
  slab(put, L, w, y0, y1) {
    const belt = y0 + (y1 - y0) * 0.42;
    put(L.panel, round(w - 0.02, belt - y0 - 0.04, 0.07, 0.02), 0, (y0 + belt) / 2, 0.035);
    put(L.panel, round(w - 0.02, y1 - belt - 0.06, 0.07, 0.02), 0, (y1 + belt) / 2 + 0.02, 0.035);
    put(L.warm, box(w - 0.02, 0.05, 0.03), 0, belt, 0.02);
    for (const s of [-1, 1]) for (const y of [y0 + 0.08, belt - 0.1, belt + 0.12, y1 - 0.08]) put(L.frame, new THREE.CylinderGeometry(0.018, 0.018, 0.02, 10).rotateX(Math.PI / 2), s * (w / 2 - 0.08), y, 0.075);
  },
  louvre(put, L, w, y0, y1) {
    const mid = y0 + (y1 - y0) * 0.5;
    put(L.dark, box(w, mid - y0, 0.02), 0, (y0 + mid) / 2, 0.012);
    const n = Math.round((mid - y0) / 0.085);
    for (let i = 0; i < n; i++) put(L.frame, box(w - 0.1, 0.075, 0.012).rotateX(-0.7), 0, y0 + ((i + 0.5) * (mid - y0)) / n, 0.05);
    for (const s of [-1, 1]) put(L.frame, round(0.06, mid - y0, 0.1, 0.015), s * (w / 2 - 0.03), (y0 + mid) / 2, 0.05);
    put(L.pad, round(w - 0.02, y1 - mid - 0.03, 0.09, 0.04), 0, (y1 + mid) / 2 + 0.01, 0.045);
  },
  // the cover is off: pipes, a junction box, a bundle of cable
  service(put, L, w, y0, y1, r) {
    const h = y1 - y0, mid = (y0 + y1) / 2;
    put(L.dark, box(w, h, 0.02), 0, mid, 0.012);
    for (const [x, rad, m] of [[-0.36, 0.055, L.pipe], [-0.2, 0.035, L.warm], [-0.1, 0.035, L.pipe], [0.4, 0.05, L.pipe]]) {
      put(m, new THREE.CylinderGeometry(rad, rad, h, 12), x, mid, 0.07);
      for (const k of [0.2, 0.75]) put(L.frame, new THREE.CylinderGeometry(rad + 0.018, rad + 0.018, 0.05, 12), x, y0 + h * k, 0.07);
    }
    const by = y0 + h * (0.35 + r() * 0.25);
    put(L.frame, round(0.3, 0.42, 0.13, 0.02), 0.14, by, 0.065);
    put(L.panel, round(0.24, 0.3, 0.02, 0.008), 0.14, by + 0.03, 0.135);
    put(L.emis(r() < 0.6 ? "#ffb347" : "#7cf0a8", 1.4), box(0.03, 0.015, 0.01), 0.07, by - 0.16, 0.135);
    for (let i = 0; i < 5; i++) put(L.dark, new THREE.CylinderGeometry(0.011, 0.011, y1 - by - 0.2, 6), 0.06 + i * 0.035, (y1 + by + 0.2) / 2, 0.05);
  },
  // instruments: keys, lamps and dials nobody has labelled properly
  instruments(put, L, w, y0, y1, r) {
    const cy = y0 + (y1 - y0) * 0.52;
    PANELS.slab(put, L, w, y0, y1);
    put(L.dark, round(w * 0.78, 0.58, 0.1, 0.03), 0, cy, 0.08);
    for (let row = 0; row < 3; row++) for (let c = 0; c < 9; c++) {
      if (r() < 0.25) continue;
      const lit = r() < (L.dirt ? 0.06 : 0.3);
      put(lit ? L.emis(["#ffb347", "#ffe2b0", "#ff5a30"][Math.floor(r() * 3)], 1.1) : L.pad, box(0.05, 0.035, 0.03), (c - 4) * 0.085, cy - 0.2 + row * 0.07, 0.14);
    }
    for (const x of [-0.26, -0.06, 0.14]) {
      put(L.frame, new THREE.CylinderGeometry(0.075, 0.08, 0.04, 20).rotateX(Math.PI / 2), x, cy + 0.14, 0.14);
      put(L.pad, new THREE.CylinderGeometry(0.058, 0.058, 0.01, 20).rotateX(Math.PI / 2), x, cy + 0.14, 0.162);
      put(L.warm, box(0.006, 0.05, 0.006).translate(0, 0.02, 0).rotateZ(r() * 4 - 2), x, cy + 0.14, 0.17);
    }
  },
};
const MIX = {
  quarters: ["pads", "pads", "slab", "pads", "louvre"],
  corridor: ["pads", "slab", "service", "pads", "louvre", "instruments", "pads"],
  work: ["slab", "instruments", "service", "slab", "louvre"],
  hold: ["slab", "service", "slab", "louvre"],
};

// Line one straight stretch of wall. axis/line/a/b as in stationKit.shell;
// `into` is +1 or -1, the side the room is on.
export function lineWall(B, L, { axis, line, into, a, b, h, mix = "corridor", seed = 1 }) {
  const len = b - a;
  if (len < 0.3) return;
  const r = rng(seed * 131 + Math.round((line * 7 + a * 13) * 10)), yaw = axis === "x" ? (into > 0 ? 0 : Math.PI) : (into * Math.PI) / 2;
  const n = Math.max(1, Math.round(len / BAY)), bay = len / n, low = h <= LOW, top = low ? h : 2.9;
  const queue = (at) => {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    return (mat, g, x, y, z) => {
      const geo = mat.userData.tile ? boxUV(g, mat.userData.tile) : g;
      const wx = x * c + z * s, wz = -x * s + z * c;
      B.geo(mat, geo, (axis === "x" ? at : line) + wx, y, (axis === "x" ? line : at) + wz, 0, yaw, 0);
    };
  };
  const rib = low
    ? [[0, 0], [0.27, 0], [0.27, 0.1], [0.14, SKIRT + 0.04], [0.14, h - COVE - 0.08], [0.56, h - 0.14], [0.56, h], [0, h]]
    : [[0, 0], [0.34, 0], [0.34, 0.14], [0.2, 0.6], [0.2, h], [0, h]];
  for (let i = 0; i <= n; i++) {
    const put = queue(a + Math.min(len - RIB / 2, Math.max(RIB / 2, i * bay)));
    put(L.frame, profile(rib, RIB), 0, 0, 0);
    // lightening holes read as structure, not trim
    if (low) for (const y of [0.8, 1.35, 1.9]) put(L.dark, new THREE.CylinderGeometry(0.032, 0.032, RIB + 0.03, 12).rotateZ(Math.PI / 2), 0, y, 0.095);
  }
  for (let i = 0; i < n; i++) {
    const put = queue(a + (i + 0.5) * bay), w = bay - RIB;
    if (w < 0.12) continue;
    put(L.dark, box(w, Math.hypot(SKIRT, 0.15), 0.05).rotateX(-Math.atan(0.15 / SKIRT)), 0, SKIRT / 2, 0.13);
    put(L.frame, round(w, 0.07, 0.12, 0.02), 0, SKIRT + 0.035, 0.07);
    const y1 = top - (low ? COVE + 0.1 : 0.12), y0 = SKIRT + 0.08;
    const kinds = MIX[mix];
    if (w > 0.7) PANELS[kinds[Math.floor(r() * kinds.length)]](put, L, w, y0, y1, r);
    else put(L.panel, round(w, y1 - y0, 0.07, 0.02), 0, (y0 + y1) / 2, 0.035);
    put(L.frame, round(w, 0.08, 0.13, 0.025), 0, y1 + 0.05, 0.07);
    if (!low) continue;
    // the cove: pads, or a vent, or a lamp set into the slope
    const lean = Math.atan(0.44 / (COVE - 0.1)), cl = Math.hypot(0.44, COVE - 0.1);
    put(L.panel, round(w, cl, 0.06, 0.02).rotateX(lean), 0, h - COVE / 2 - 0.05, 0.27);
    const kind = r();
    if (kind < 0.35) for (let k = -2; k <= 2; k++) put(L.dark, box(w * 0.7, 0.028, 0.03).rotateX(lean), 0, h - COVE / 2 - 0.05 + k * 0.07, 0.27 + 0.035 + k * 0.055);
    else if (kind < 0.6) put(L.warm, round(w * 0.6, 0.16, 0.05, 0.02).rotateX(lean), 0, h - COVE / 2 - 0.05, 0.305);
  }
}

// Ceiling: deep cross-beams on the bay pitch, ducts and pipes hung below.
export function lineCeiling(B, L, { x0, x1, z0, z1, h, seed = 1 }) {
  const alongX = x1 - x0 >= z1 - z0, len = alongX ? x1 - x0 : z1 - z0, wid = alongX ? z1 - z0 : x1 - x0;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, low = h <= LOW, r = rng(seed * 77);
  // u runs along the room, v across it
  const put = (mat, g, u, y, v) => B.geo(mat, mat.userData.tile ? boxUV(g, mat.userData.tile) : g, cx + (alongX ? u : v), y, cz + (alongX ? v : -u), 0, alongX ? 0 : Math.PI / 2, 0);
  const pitch = low ? BAY : 3.2, n = Math.max(1, Math.round(len / pitch)), drop = low ? 0.13 : 0.45;
  for (let i = 0; i <= n; i++) put(L.frame, round(RIB, drop, wid - 0.1, 0.02), -len / 2 + Math.min(len - 0.08, Math.max(0.08, (i * len) / n)), h - drop / 2, 0);
  if (low) for (let i = 0; i < n; i++) {
    const w = len / n - RIB, cols = Math.max(1, Math.round((wid - 1.2) / 1.5)), cw = (wid - 1.2) / cols;
    if (cw > 0.4) for (let c = 0; c < cols; c++) if (r() < 0.75) put(r() < 0.3 ? L.pad : L.panel, round(w - 0.06, 0.05, cw - 0.08, 0.02), -len / 2 + ((i + 0.5) * len) / n, h - 0.03, -wid / 2 + 0.6 + (c + 0.5) * cw);
  }
  // a fat duct one side of the middle, a rack of pipes the other
  const rad = low ? 0.15 : 0.32, y = h - drop - rad * (low ? 0.4 : 1.1), dv = wid > 3.4 ? wid * 0.27 : 0.52;
  const tube = (mat, rr, v, yy) => put(mat, new THREE.CylinderGeometry(rr, rr, len - 0.1, 16).rotateZ(Math.PI / 2), 0, yy, v);
  tube(L.panel, rad, dv, y);
  for (let u = -len / 2 + 0.6; u < len / 2; u += 1.8) {
    put(L.frame, new THREE.CylinderGeometry(rad + 0.02, rad + 0.02, 0.07, 16).rotateZ(Math.PI / 2), u, y, dv);
    put(L.frame, box(0.03, rad * 2 + 0.06, 0.03), u, h - rad, dv + rad + 0.01);
  }
  [[0.045, L.warm], [0.03, L.pipe], [0.055, L.pipe], [0.022, L.dark], [0.022, L.dark]].forEach(([rr, mat], i) => tube(mat, rr * (low ? 1 : 1.8), -dv - 0.13 + i * 0.1 * (low ? 1 : 1.8), h - drop - 0.05));
}

// A door you step through: a thick collar with its corners cut off.
// `g` is a gap as in stationKit (axis, at, a, b, h).
export function collar(B, L, g, { depth = 0.74, lamp = "#ffb347" } = {}) {
  const w = g.b - g.a, h = g.h, cut = Math.min(0.3, w * 0.2), rim = 0.3;
  const oct = (hw, y0, y1, c, S) => { const s = new S(); s.moveTo(-hw, y0); s.lineTo(hw, y0); s.lineTo(hw, y1 - c); s.lineTo(hw - c, y1); s.lineTo(-hw + c, y1); s.lineTo(-hw, y1 - c); s.closePath(); return s; };
  const ring = (grow, d, bevel) => {
    const s = oct(w / 2 + grow, 0, h + grow * 0.9, cut + grow * 0.5, THREE.Shape);
    const hole = [[-w / 2, 0.001], [-w / 2, h - cut], [-w / 2 + cut, h], [w / 2 - cut, h], [w / 2, h - cut], [w / 2, 0.001]];
    s.holes.push(new THREE.Path(hole.map(([x, y]) => new THREE.Vector2(x, y))));
    return new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 }).translate(0, 0, -d / 2);
  };
  const yaw = g.axis === "x" ? 0 : Math.PI / 2, mid = (g.a + g.b) / 2;
  const put = (mat, geo, x, y, z) => { geo.translate(x, y, z); B.geo(mat, mat.userData.tile ? boxUV(geo, mat.userData.tile) : geo, g.axis === "x" ? mid : g.at, 0, g.axis === "x" ? g.at : mid, 0, yaw, 0); };
  put(L.frame, ring(rim, depth, 0.03), 0, 0, 0);
  put(L.warm, ring(0.1, depth + 0.1, 0.015), 0, 0, 0);
  put(L.dark, box(w, 0.03, depth + 0.1), 0, 0.005, 0);
  for (const s of [-1, 1]) {
    const z = s * (depth / 2 + 0.05);
    put(L.emis(lamp, 1.3), box(Math.min(0.5, w * 0.4), 0.025, 0.03), 0, h + 0.17, z);
    for (const k of [-1, 1]) for (const y of [0.5, 1.2, 1.75]) put(L.dark, new THREE.CylinderGeometry(0.025, 0.025, 0.03, 6).rotateX(Math.PI / 2), k * (w / 2 + 0.2), y, z - s * 0.01);
  }
}

// Anything flat that hangs on a wall gets a housing deep enough to clear
// the ribs, so signs and screens look fitted rather than pasted on.
export function housed(o, mat, out = 0.17) {
  const { width: w, height: h } = o.geometry.parameters;
  const m = new THREE.Mesh(boxUV(round(w + 0.09, h + 0.09, out, 0.025), mat.userData.tile), mat);
  m.position.z = -out / 2 - 0.008;
  m.castShadow = m.receiveShadow = true;
  o.add(m);
  o.translateZ(out);
  return o;
}
