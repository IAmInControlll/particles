import * as THREE from "three";
import { environment, crewFigure, objectiveMarker, lightCone, glow, canvasTexture, lightStrip } from "./kit.js";
import { createWalker } from "./walker.js";
import { createMotes } from "./fx.js";
import { buildKestrel } from "./ships.js";
import { createBuilder, createMats, shell, portal, plaque, screen, posterTexture, rugTexture, padTexture, decal, shaft, forceField, createSky } from "./stationKit.js";

// Anchor Station: one deck, west to east. Quarters, then the corridor with
// the mess (south, Calder window) and Dispatch (north), the Cargo Bay, and
// the hangar whose force-field mouth opens south onto Calder.
// +z is "outward": the sky module puts Calder there.

const ROOMS = {
  quarters: { x0: -10.85, x1: -4.15, z0: -3.4, z1: 3.4, h: 2.8 },
  corridor: { x0: -3.85, x1: 25.85, z0: -1.4, z1: 1.4, h: 3 },
  mess: { x0: -2, x1: 8, z0: 1.7, z1: 9.5, h: 3.2 },
  dispatch: { x0: 10, x1: 20, z0: -10, z1: -1.7, h: 3.6 },
  cargo: { x0: 12, x1: 25.85, z0: 1.7, z1: 13, h: 5 },
  hangar: { x0: 26.15, x1: 62, z0: -16, z1: 16, h: 12 },
};

// Openings shared by the walls on either side (see stationKit.shell).
const DOOR = {
  quarters: { axis: "z", at: -4, a: -0.65, b: 0.65, h: 2.3 },
  mess: { axis: "x", at: 1.55, a: 0.5, b: 2.5, h: 2.4 },
  dispatch: { axis: "x", at: -1.55, a: 14, b: 16, h: 2.5 },
  cargo: { axis: "x", at: 1.55, a: 18, b: 20.6, h: 2.8 },
  hangar: { axis: "z", at: 26, a: -1, b: 1, h: 2.6 },
  cargoHangar: { axis: "z", at: 26, a: 9, b: 11.6, h: 3.2 },
};
const WINDOW = {
  quarters: { axis: "x", at: 3.475, a: -9.4, b: -5.6, h: 2.3, sill: 0.9 },
  mess: { axis: "x", at: 9.575, a: -1.2, b: 7.2, h: 2.8, sill: 0.75 },
};
const MOUTH = { axis: "x", at: 16.075, a: 30, b: 58, h: 10, block: true };
const GAPS = [...Object.values(DOOR), ...Object.values(WINDOW), MOUTH];

const KESTREL_AT = new THREE.Vector3(50, 0, 1.5);

// yaw that makes the walker look from (x, z) toward (tx, tz)
const yawTo = (x, z, tx, tz) => Math.atan2(-(tx - x), -(tz - z));
const SPAWNS = {
  bunk: { x: -8.6, z: 1.2, yaw: yawTo(-8.6, 1.2, -4, -0.2) },
  hangar: { x: 38, z: -10, yaw: yawTo(38, -10, 51, 9) },
};

const CREW = {
  rhea: { suit: "#3a3550", accent: "#ffb347", visor: "#ffd28a", seed: 4, at: [15, -6.3], rest: [15, -2] },
  len: { suit: "#2f3c55", accent: "#b9c4ff", visor: "#b9c4ff", seed: 7, at: [28.9, -6.2], rest: [33, -6.2] },
  tavi: { suit: "#4d4232", accent: "#7cf0a8", visor: "#7cf0a8", seed: 12, at: [41.2, -3.6], rest: [46, -1] },
  cook: { suit: "#cfc6b0", accent: "#ff8a4a", visor: "#ffd166", seed: 21, at: [7.35, 5], rest: [3, 5] },
  mags: { suit: "#3f4a57", accent: "#a8503a", visor: "#ff9a7a", seed: 7, at: [40.6, -7.4], rest: [38, -10] },
};

export function createStation(ctx) {
  const { renderer, story, ui } = ctx;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#010204");
  scene.environment = environment(renderer);
  scene.environmentIntensity = 0.25;
  scene.fog = new THREE.FogExp2("#0a0f14", 0.012);
  const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 1400);

  const B = createBuilder(scene);
  const M = createMats();
  for (const [m, k] of [[M.wallWarm, 0.62], [M.wallCorr, 0.55], [M.wallMess, 0.7], [M.wallBay, 0.8], [M.wallHangar, 0.8]]) m.color.setScalar(k);
  M.floorHangar.roughness = M.floorDeck.roughness = 0.72;
  M.wallCorr.roughness = 0.95;
  const sky = createSky(scene, { day: 0.6 });
  const ticks = [];
  const add = (o, x, y, z, ry = 0) => { o.position.set(x, y, z); o.rotation.y = ry; scene.add(o); return o; };
  const point = (c, i, d, x, y, z) => add(new THREE.PointLight(c, i, d, 2), x, y, z);
  // Wall-mounted plane: face "n" looks toward -z, "s" +z, "e" +x, "w" -x.
  const FACE = { s: 0, n: Math.PI, e: Math.PI / 2, w: -Math.PI / 2 };
  const mount = (o, x, y, z, f) => add(o, x, y, z, FACE[f]);

  shell(B, GAPS, ROOMS.quarters, M.wallWarm, M.floorWarm, M.ceil);
  shell(B, GAPS, ROOMS.corridor, M.wallCorr, M.floorDeck, M.ceil);
  shell(B, GAPS, ROOMS.mess, M.wallMess, M.floorMess, M.ceil);
  shell(B, GAPS, ROOMS.dispatch, M.wallDark, M.floorDark, M.ceil);
  shell(B, GAPS, ROOMS.cargo, M.wallBay, M.floorDeck, M.ceil);
  shell(B, GAPS, ROOMS.hangar, M.wallHangar, M.floorHangar, M.ceil);
  for (const g of Object.values(DOOR)) portal(B, M, g);
  for (const g of Object.values(WINDOW)) portal(B, M, g, { strip: "#59e0e8", depth: 0.5 });
  portal(B, M, MOUTH, { depth: 0.9, jamb: 0.6, strip: "#59e0e8", frame: M.dark });
  for (const g of Object.values(WINDOW)) {
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(g.b - g.a, g.h - g.sill), M.glass);
    add(glass, (g.a + g.b) / 2, (g.h + g.sill) / 2, g.at);
  }

  const items = [];
  const item = (id, ev, label, pos, o = {}) => items.push({ id, ev, label, pos, ...o });

  // ---------------------------------------------------------------- quarters
  {
    const { x0, x1, z0, z1, h } = ROOMS.quarters;
    // double bunk along the north wall
    const bx = -8.2, bz = z0 + 0.55;
    for (const y of [0.42, 1.55]) {
      B.box(M.metal, 2.1, 0.12, 1.0, bx, y, bz);
      B.box(M.cream, 1.95, 0.16, 0.86, bx, y + 0.12, bz);
      B.box(M.white, 0.5, 0.1, 0.6, bx - 0.7, y + 0.28, bz);
      B.box(M.navy, 1.2, 0.06, 0.88, bx + 0.3, y + 0.28, bz, { rz: 0.02 });
    }
    for (const sx of [-1, 1]) B.box(M.metal, 0.06, 2.2, 0.06, bx + sx * 1.03, 0, bz + 0.47);
    B.box(M.metal, 0.06, 0.06, 1.0, bx, 1.0, bz + 0.47);
    B.solid(bx, bz, 2.1, 1.0);
    B.box(M.emis("#ffb070", 1.6), 1.8, 0.03, 0.03, bx, 1.5, bz + 0.48);
    B.box(M.emis("#ffb070", 1.6), 1.8, 0.03, 0.03, bx, 2.62, bz + 0.48);
    // desk + lamp + chair by the window
    B.box(M.wood, 1.4, 0.06, 0.6, -5.6, 0.74, z1 - 0.9);
    B.box(M.metal, 0.06, 0.74, 0.5, -6.25, 0, z1 - 0.9);
    B.box(M.metal, 0.06, 0.74, 0.5, -4.95, 0, z1 - 0.9);
    B.solid(-5.6, z1 - 0.9, 1.4, 0.6);
    B.cyl(M.dark, 0.08, 0.04, -5.1, 0.8, z1 - 0.95);
    B.cyl(M.metal, 0.012, 0.35, -5.1, 0.82, z1 - 0.95);
    B.ball(M.emis("#ffc58a", 3), 0.06, -5.1, 1.16, z1 - 0.95);
    B.box(M.navy, 0.45, 0.06, 0.45, -5.7, 0.45, z1 - 1.55);
    B.box(M.navy, 0.45, 0.5, 0.06, -5.7, 0.45, z1 - 1.78);
    B.cyl(M.metal, 0.03, 0.45, -5.7, 0, z1 - 1.55);
    B.box(M.cream, 0.28, 0.02, 0.2, -5.85, 0.78, z1 - 0.85, { ry: 0.3 });
    B.cyl(M.white, 0.04, 0.1, -5.3, 0.77, z1 - 0.75);
    // locker bank on the west wall
    for (let i = 0; i < 3; i++) {
      const lz = -1.5 + i * 0.62;
      B.box(i === 1 ? M.teal : M.metal, 0.55, 2.0, 0.58, x0 + 0.3, 0, lz);
      B.box(M.dark, 0.02, 0.5, 0.36, x0 + 0.58, 1.4, lz);
      B.box(M.steel, 0.03, 0.18, 0.03, x0 + 0.59, 1.0, lz + 0.2);
    }
    B.solid(x0 + 0.3, -0.88, 0.58, 1.9);
    item("locker", "use:locker", "Open locker", new THREE.Vector3(x0 + 0.6, 1.2, -0.88), { range: 2.2 });
    // rug, posters, ceiling light
    const rug = decal(rugTexture(), 2.4, 1.5);
    rug.rotation.x = -Math.PI / 2;
    add(rug, -7.2, 0.012, 0.6);
    const p0 = decal(posterTexture(0), 0.62, 0.87);
    mount(p0, -6.2, 1.65, z0 + 0.01, "s");
    const p2 = decal(posterTexture(2), 0.62, 0.87);
    mount(p2, x1 - 0.01, 1.6, 2.3, "w");
    B.box(M.emis("#ffd6a0", 1.7), 2.6, 0.03, 0.16, -7.5, h - 0.05, 0);
    B.box(M.dark, 0.2, 0.3, 6.6, x1 - 0.12, h - 0.3, 0);
    // window: Calder light spilling in
    const ws = shaft(3.4, 2.5, "#5fd0ff", 0.1);
    ws.rotation.x = 0.9;
    add(ws, -7.5, 0.83, 2.2);
    item("window", "use:window", "Look outside", new THREE.Vector3(-7.5, 1.6, z1 + 0.05), { range: 2.6 });
    point("#ffb070", 7, 8, -9.6, 1.4, -2.2);
    point("#59cfff", 10, 9, -7.5, 2.1, 2.7);
    point("#ffd6a0", 5, 8, -7.5, 2.5, 0);
  }

  // ---------------------------------------------------------------- corridor
  {
    const { x0, x1, z0, z1, h } = ROOMS.corridor;
    const len = x1 - x0, mid = (x0 + x1) / 2;
    // ceiling light tube, pipe runs, amber floor guides
    B.box(M.emis("#d8ecff", 1.1), len - 1, 0.04, 0.12, mid, h - 0.05, 0);
    for (const s of [-1, 1]) {
      B.cyl(M.metal, 0.07, len, mid, h - 0.32, s * (z1 - 0.12), { axis: "x" });
      B.cyl(s > 0 ? M.teal : M.red, 0.045, len, mid, h - 0.5, s * (z1 - 0.1), { axis: "x" });
      B.box(M.emis("#ffb347", 1.6), len, 0.012, 0.03, mid, 0.006, s * (z1 - 0.25));
      for (let x = x0 + 1; x < x1; x += 3) B.box(M.dark, 0.14, h, 0.14, x, 0, s * (z1 - 0.06));
    }
    // signs
    const sign = (text, x, z, f, o) => mount(plaque(text, o), x, 2.65, z, f);
    sign("CREW QUARTERS", x0 + 0.02, 0, "e", { w: 1.4, h: 0.3 });
    sign("MESS", DOOR.mess.a + 1, z1 - 0.02, "n", { w: 1.2, h: 0.3 });
    sign("DISPATCH", 15, z0 + 0.02, "s", { w: 1.5, h: 0.3, fg: "#59e0e8" });
    sign("CARGO BAY", 19.3, z1 - 0.02, "n", { w: 1.6, h: 0.3 });
    sign("HANGAR  PADS 1-2", x1 - 0.02, 0, "w", { w: 1.8, h: 0.32 });
    mount(plaque("DISPATCH", { w: 1.5, h: 0.24, arrow: "r", fg: "#59e0e8", sub: "MESS  /  CARGO  /  HANGAR" }), -1.5, 1.7, z0 + 0.02, "s");
    mount(plaque("HANGAR", { w: 1.3, h: 0.22, arrow: "r" }), 9.2, 1.7, z1 - 0.02, "n");
    const ps = decal(posterTexture(1), 0.62, 0.87);
    mount(ps, 11.3, 1.55, z0 + 0.01, "s");
    // public log terminal between mess and Dispatch
    B.box(M.dark, 0.9, 1.1, 0.25, 6.8, 0.6, z0 + 0.13);
    B.box(M.metal, 0.3, 0.6, 0.2, 6.8, 0, z0 + 0.12);
    mount(screen("deck two log", 0.78, 0.48, { seed: 5 }), 6.8, 1.2, z0 + 0.27, "s");
    B.solid(6.8, z0 + 0.13, 0.9, 0.25);
    item("log", "use:log", "Read terminal log", new THREE.Vector3(6.8, 1.2, z0 + 0.3));
    point("#cfe6ff", 9, 11, 3, 2.6, 0);
    point("#cfe6ff", 9, 11, 17, 2.6, 0);
  }

  // ---------------------------------------------------------------- mess
  {
    const { x0, x1, z0, z1, h } = ROOMS.mess;
    // galley counter on the east wall, the cook behind it
    B.box(M.steel, 0.8, 0.95, 4.4, 6.5, 0, 5.2);
    B.box(M.wood, 0.9, 0.05, 4.5, 6.5, 0.95, 5.2);
    B.solid(6.5, 5.2, 0.9, 4.5);
    B.box(M.metal, 0.5, 0.9, 4.4, x1 - 0.25, 0, 5.2);
    B.block(6.05, x1, 2.95, 7.45);
    for (let i = 0; i < 3; i++) B.box(M.dark, 0.45, 0.06, 1.2, x1 - 0.3, 1.5 + i * 0.4, 3.8 + i * 0.2);
    B.cyl(M.steel, 0.16, 0.3, 6.4, 1.0, 4.0);
    B.cyl(M.steel, 0.12, 0.22, 6.5, 1.0, 6.4);
    B.cyl(M.orange, 0.05, 0.12, 6.3, 1.0, 5.6);
    mount(screen("menu", 1.6, 1.0, { k: 1.4 }), x1 - 0.01, 2.15, 5.2, "w");
    // pendant lamps over the counter
    for (const z of [3.8, 5.2, 6.6]) {
      B.cyl(M.dark, 0.008, 0.9, 6.5, h - 0.9, z);
      B.cyl(M.dark, 0.2, 0.18, 6.5, h - 1.05, z, { top: 0.06, open: true });
      B.ball(M.emis("#ffc27a", 3), 0.07, 6.5, h - 1.06, z);
    }
    // tables along the window
    for (const [tx, tz] of [[0, 7.6], [3.4, 7.6], [0, 4.4]]) {
      B.box(M.cream, 1.6, 0.06, 0.9, tx, 0.74, tz);
      B.cyl(M.metal, 0.06, 0.74, tx, 0, tz);
      for (const s of [-1, 1]) {
        B.box(M.teal, 1.6, 0.08, 0.38, tx, 0.44, tz + s * 0.75);
        B.box(M.metal, 1.4, 0.44, 0.06, tx, 0, tz + s * 0.75);
      }
      B.solid(tx, tz, 1.7, 1.9);
      B.cyl(M.white, 0.045, 0.1, tx - 0.4, 0.77, tz + 0.15);
      B.box(M.orange, 0.3, 0.03, 0.22, tx + 0.3, 0.77, tz - 0.1);
    }
    // plants and a vending machine by the door
    for (const px of [x0 + 0.4, 5.2]) {
      B.cyl(M.dark, 0.26, 0.5, px, 0, z1 - 0.45, { top: 0.3 });
      for (let k = 0; k < 6; k++) B.ball(M.leaf, 0.22, px + Math.sin(k * 2.4) * 0.16, 0.7 + k * 0.08, z1 - 0.45 + Math.cos(k * 2.4) * 0.16, 1, 1.5, 1);
      B.solid(px, z1 - 0.45, 0.6, 0.6);
    }
    B.box(M.dark, 0.9, 1.9, 0.7, x0 + 0.5, 0, 2.6);
    B.solid(x0 + 0.5, 2.6, 0.9, 0.7);
    mount(screen("vend", 0.7, 1.0, { k: 1.3, seed: 3 }), x0 + 0.96, 1.2, 2.6, "e");
    B.box(M.emis("#ffd6a0", 1.7), 3, 0.03, 0.16, 1.6, h - 0.05, 5.5);
    const ws = shaft(7.6, 3, "#5fd0ff", 0.08);
    ws.rotation.x = 0.9;
    add(ws, 3, 0.87, 8.3);
    item("cook", "talk:cook", "Talk to the cook", new THREE.Vector3(7.35, 1.55, 5), { range: 2.6 });
    item("window", "use:window", "Look outside", new THREE.Vector3(3, 1.6, z1 + 0.05), { range: 2.6 });
    point("#ffc078", 14, 12, 4.5, 2.6, 4.5);
    point("#59cfff", 9, 10, 2, 2.3, 8.8);
  }

  // ---------------------------------------------------------------- dispatch
  const holo = new THREE.Group();
  {
    const { x0, x1, z0, h } = ROOMS.dispatch;
    // the beacon network wall
    B.box(M.dark, 6.6, 3.4, 0.2, 15, 0.45, z0 + 0.1);
    mount(screen("network", 6.2, 3.1, { k: 1.25 }), 15, 2.15, z0 + 0.21, "s");
    B.box(M.emis("#59e0e8", 2), 6.6, 0.03, 0.04, 15, 0.45, z0 + 0.22);
    // Rhea's desk with its screens facing her
    B.box(M.dark, 4.2, 0.9, 0.9, 15, 0, -5.2);
    B.box(M.metal, 4.4, 0.06, 1.0, 15, 0.9, -5.2);
    B.box(M.emis("#ffb347", 1.1), 4.2, 0.02, 0.02, 15, 0.86, -4.69);
    B.solid(15, -5.2, 4.4, 1.0);
    for (const [sx, kind, seed] of [[-1.5, "list", 2], [1.5, "wave", 3]]) {
      B.box(M.dark, 0.95, 0.62, 0.05, 15 + sx, 1.0, -5.5, { rx: 0 });
      const s = screen(kind, 0.88, 0.55, { seed, k: 1.3 });
      s.position.set(15 + sx, 1.31, -5.53);
      s.rotation.y = Math.PI;
      scene.add(s);
      const back = screen(kind, 0.88, 0.55, { seed, k: 0.35 });
      back.position.set(15 + sx, 1.31, -5.47);
      scene.add(back);
    }
    // hologram of the Delta beacon ring above the desk
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.006, 6, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color("#59e0e8").multiplyScalar(2.5), toneMapped: false }));
    ring.rotation.x = Math.PI / 2;
    holo.add(ring);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const dead = [0, 1, 10, 11].includes(i);
      const b = new THREE.Mesh(new THREE.OctahedronGeometry(0.035), new THREE.MeshBasicMaterial({ color: new THREE.Color(dead ? "#ff4a3a" : "#59e0e8").multiplyScalar(3), toneMapped: false }));
      b.position.set(Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42);
      holo.add(b);
    }
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.07), new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffb347").multiplyScalar(3), toneMapped: false, wireframe: true }));
    holo.add(core, glow("#59e0e8", 1.6, 0.35));
    // on its own pedestal by the door, so it never hides Rhea's face
    B.cyl(M.dark, 0.45, 0.8, 18.2, 0, -3.6, { top: 0.35, solid: true });
    B.cyl(M.emis("#59e0e8", 1.6), 0.36, 0.02, 18.2, 0.8, -3.6);
    add(holo, 18.2, 1.3, -3.6);
    const cone = lightCone(0.5, 0.5, "#59e0e8", 0.25);
    cone.rotation.x = Math.PI;
    add(cone, 18.2, 0.82, -3.6);
    // side consoles
    for (const [sx, kind] of [[x0 + 0.45, "pads"], [x1 - 0.45, "relay sweep"]]) {
      B.box(M.dark, 0.8, 0.85, 2.6, sx, 0, -6.5);
      B.box(M.metal, 0.9, 0.05, 2.7, sx, 0.85, -6.5);
      B.solid(sx, -6.5, 0.9, 2.7);
      mount(screen(kind, 1.5, 0.94, { seed: 9 }), sx + (sx < 15 ? -0.36 : 0.36), 1.65, -6.5, sx < 15 ? "e" : "w");
    }
    B.box(M.navy, 0.5, 0.08, 0.5, 11.6, 0.5, -6.5);
    B.cyl(M.metal, 0.03, 0.5, 11.6, 0, -6.5);
    // the Blackbird memorial by the door
    mount(plaque("BLACKBIRD", { w: 1.1, h: 0.42, sub: "40 ABOARD. WE KEEP THE LIGHT ON.", fg: "#e8d8b8", bg: "#15110c", k: 1.2 }), x0 + 0.02, 1.7, -3.2, "e");
    B.box(M.dark, 0.25, 0.04, 0.5, x0 + 0.13, 1.25, -3.2);
    B.ball(M.emis("#ffb050", 3), 0.03, x0 + 0.13, 1.33, -3.2);
    add(glow("#ffb050", 0.6, 0.5), x0 + 0.13, 1.34, -3.2);
    B.box(M.emis("#59e0e8", 1.2), 9.6, 0.03, 0.03, 15, h - 0.4, z0 + 0.05);
    point("#59dfe8", 16, 12, 15, 2.3, -8.3);
    point("#ffb347", 5, 6, 15, 1.9, -4.2);
  }

  // ---------------------------------------------------------------- cargo bay
  const crate = new THREE.Group();
  {
    const { x0, x1, z1, h } = ROOMS.cargo;
    const label = canvasTexture(256, 160, (g) => {
      g.fillStyle = "#e8e2d2"; g.fillRect(0, 0, 256, 160);
      g.fillStyle = "#b3261e"; g.fillRect(24, 48, 64, 20); g.fillRect(46, 26, 20, 64);
      g.fillStyle = "#17181a"; g.font = "800 44px Bahnschrift, sans-serif"; g.fillText("MED-07", 104, 74);
      g.font = "600 18px Consolas, monospace"; g.fillText("DELTA TRANSFER", 104, 104); g.fillText("PRIORITY  KEEP COLD", 24, 140);
    });
    const shellM = new THREE.MeshStandardMaterial({ color: "#d9dcd6", roughness: 0.45, metalness: 0.3 });
    const bodyM = new THREE.MeshStandardMaterial({ color: "#e8e6df", roughness: 0.5, metalness: 0.2 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.62, 0.62), bodyM);
    body.position.y = 0.31;
    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.08, 0.66), shellM);
    lid.position.y = 0.64;
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.35), new THREE.MeshStandardMaterial({ map: label, roughness: 0.6 }));
    tag.position.set(0, 0.32, 0.312);
    const tag2 = tag.clone();
    tag2.position.z = -0.312;
    tag2.rotation.y = Math.PI;
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 0.02), new THREE.MeshBasicMaterial({ color: new THREE.Color("#7cf0a8").multiplyScalar(3), toneMapped: false }));
    led.position.set(0.3, 0.55, 0.315);
    crate.add(body, lid, tag, tag2, led);
    crate.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    // hover cart under it
    B.box(M.yellow, 1.3, 0.12, 0.9, 19.3, 0.32, 6.5);
    B.box(M.dark, 1.1, 0.2, 0.7, 19.3, 0.12, 6.5);
    B.box(M.emis("#ffb347", 2.2), 1.0, 0.02, 0.6, 19.3, 0.05, 6.5);
    B.cyl(M.metal, 0.025, 0.9, 18.7, 0.44, 6.1);
    B.cyl(M.metal, 0.025, 0.9, 18.7, 0.44, 6.9);
    B.cyl(M.metal, 0.025, 0.8, 18.7, 1.32, 6.5, { axis: "z" });
    B.solid(19.3, 6.5, 1.3, 0.9);
    add(crate, 19.4, 0.44, 6.5, 0.2);
    const cl = add(new THREE.SpotLight("#e8f4ff", 25, 9, 0.38, 0.6, 2), 19.3, h - 0.3, 6.5);
    cl.target.position.set(19.3, 0, 6.5);
    scene.add(cl.target);
    const cone = lightCone(1.6, h - 0.4, "#e8f4ff", 0.08);
    add(cone, 19.3, h - 0.3, 6.5);
    // container stacks and racks
    const cont = (col, x, z, ry, y = 0) => {
      const m = M.paint(col, 0.6, 0.35);
      B.box(m, 2.6, 1.3, 1.25, x, y, z, { ry, solid: y === 0 });
      for (let k = -1; k <= 1; k++) B.box(M.dark, 0.05, 1.2, 1.28, x + k * 0.85 * Math.cos(ry), y + 0.05, z - k * 0.85 * Math.sin(ry), { ry });
    };
    cont("#2f6f8a", 14.3, 11.7, 0); cont("#a8541e", 14.3, 11.7, 0, 1.3); cont("#2f6f8a", 17.2, 11.7, 0);
    cont("#6b7a3a", 23.8, 3.3, Math.PI / 2); cont("#a8281e", 23.8, 3.3, Math.PI / 2, 1.3);
    cont("#3a4f6a", 22.2, 3.3, Math.PI / 2);
    for (let r = 0; r < 2; r++) {
      const rz = 9.6 - r * 2.2;
      for (const y of [0.05, 1.2, 2.35]) B.box(M.metal, 3.6, 0.08, 1.0, 14, y, rz);
      for (const sx of [-1.75, 1.75]) B.box(M.yellow, 0.08, 3.2, 1.0, 14 + sx, 0, rz);
      B.solid(14, rz, 3.6, 1.0);
      for (let k = 0; k < 7; k++) {
        const w = 0.4 + ((k * 37 + r * 11) % 5) * 0.08;
        const lvl = [0.13, 1.28, 2.43][k % 3];
        B.box(k % 2 ? M.cream : M.orange, w, 0.36 + (k % 3) * 0.08, 0.6, 12.8 + k * 0.38, lvl, rz);
      }
    }
    // overhead crane rail
    B.box(M.yellow, x1 - x0 - 0.6, 0.3, 0.3, (x0 + x1) / 2, h - 0.6, 6.5);
    B.box(M.dark, 0.6, 0.4, 0.6, 22, h - 1.0, 6.5);
    B.cyl(M.metal, 0.015, 1.6, 22, h - 2.6, 6.5);
    mount(screen("manifest", 1.6, 1.0, { k: 1.3 }), x0 + 0.02, 1.7, 5.2, "e");
    mount(plaque("BAY 01", { w: 1.2, h: 0.3 }), x0 + 0.02, 2.6, 5.2, "e");
    mount(plaque("HANGAR", { w: 1.3, h: 0.28, arrow: "r" }), x1 - 0.02, 3.6, 10.3, "w");
    B.box(M.hazard, 3, 0.012, 0.3, 19.3, 0, 2.3);
    item("crate", "use:crate", "Collect crate MED-07", new THREE.Vector3(19.4, 0.9, 6.5), { range: 2.4, when: () => story.id === "crate" });
    point("#ff9d47", 22, 16, 15.5, 4.2, 6.5);
    point("#ff9d47", 14, 12, 23, 4.2, 9.5);
  }

  // ---------------------------------------------------------------- hangar
  let ff, kestrel;
  const ladderSpot = new THREE.Vector3();
  {
    const { x0, x1, z0, z1, h } = ROOMS.hangar;
    // pads
    for (const [n, px] of [["1", 36], ["2", KESTREL_AT.x]]) {
      const d = decal(padTexture(n), 12.5, 12.5, { opacity: 0.9 });
      d.rotation.set(-Math.PI / 2, 0, Math.PI);
      add(d, px, 0.015, KESTREL_AT.z);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + 0.39;
        B.box(M.emis(n === "2" ? "#7cf0a8" : "#ffb347", 2), 0.22, 0.03, 0.22, px + Math.cos(a) * 6.3, 0, KESTREL_AT.z + Math.sin(a) * 6.3);
      }
    }
    // roof gantries with floods
    for (let gx = 30; gx <= 58; gx += 7) {
      B.box(M.dark, 0.5, 0.7, z1 - z0, gx, h - 0.7, 0);
      for (let gz = -12; gz <= 12; gz += 8) {
        B.box(M.metal, 0.7, 0.25, 0.7, gx, h - 0.95, gz);
        B.box(M.emis("#ffe2b8", 2.6), 0.55, 0.03, 0.55, gx, h - 0.97, gz);
      }
    }
    for (const px of [36, KESTREL_AT.x]) {
      const c = lightCone(4.6, h - 1, "#ffd7a0", 0.06);
      add(c, px, h - 1, KESTREL_AT.z - 1);
    }
    // walls: ribs, catwalk, signage
    for (let z = z0 + 2; z < z1; z += 4) {
      B.box(M.dark, 0.5, h, 0.5, x1 - 0.25, 0, z);
      B.box(M.dark, 0.5, h, 0.5, x0 + 0.25, 0, z, {});
    }
    for (let x = x0 + 3; x < x1; x += 4) B.box(M.dark, 0.5, h, 0.5, x, 0, z0 + 0.25);
    B.box(M.metal, x1 - x0, 0.12, 1.4, (x0 + x1) / 2, 5, z0 + 0.7);
    B.box(M.metal, x1 - x0, 1.0, 0.04, (x0 + x1) / 2, 5.12, z0 + 1.38);
    B.box(M.emis("#ffb347", 1.8), x1 - x0, 0.03, 0.03, (x0 + x1) / 2, 5.0, z0 + 1.41);
    mount(plaque("PAD 2", { w: 3.2, h: 0.8, fg: "#7cf0a8", sub: "KESTREL  /  FUELLED" }), KESTREL_AT.x, 7.5, z0 + 0.02, "s");
    mount(plaque("PAD 1", { w: 3.2, h: 0.8, sub: "WREN  /  OUT ON RUN" }), 36, 7.5, z0 + 0.02, "s");
    mount(plaque("ANCHOR STATION", { w: 7, h: 1.0, fg: "#e8eef0", sub: "HANGAR A  /  CALDER HIGH ORBIT", k: 1.4 }), x0 + 0.02, 8.6, 2, "e");
    mount(plaque("CARGO", { w: 1.2, h: 0.3, arrow: "l" }), x0 + 0.02, 3.6, 10.3, "e");
    // Len's traffic booth by the corridor door
    B.box(M.dark, 0.9, 1.0, 3.2, x0 + 2.2, 0, -6.2);
    B.box(M.metal, 1.0, 0.05, 3.3, x0 + 2.2, 1.0, -6.2);
    B.solid(x0 + 2.2, -6.2, 1.0, 3.3);
    mount(screen("pads", 1.4, 0.88, { k: 1.4 }), x0 + 2.0, 1.55, -6.2, "w");
    const backPads = screen("pads", 1.4, 0.88, { k: 0.4 });
    mount(backPads, x0 + 2.0 + 0.02, 1.55, -6.2, "e");
    B.box(M.dark, 0.06, 0.9, 1.5, x0 + 2.0, 1.1, -6.2);
    // tool cart, fuel line, stacked crates
    B.box(M.red, 0.9, 0.9, 0.5, 40.6, 0, -2.4, { solid: true });
    B.box(M.dark, 0.85, 0.05, 0.45, 40.6, 0.92, -2.4);
    for (const [cx, cz] of [[31.5, 13], [33, 13], [31.5, 11.6]]) B.box(M.orange, 1.3, 1.1, 1.3, cx, 0, cz, { solid: true });
    B.box(M.orange, 1.3, 1.1, 1.3, 32.2, 1.1, 12.4);
    B.cyl(M.yellow, 0.08, 9, 57, 0.08, 1.5, { axis: "x" });
    for (let k = 0; k < 2; k++) B.cyl(M.steel, 0.7, 2.6, 59.6, 0, -10 + k * 1.7, { solid: true });
    // apron and hull lips beyond the force field
    B.box(M.floorHangar, MOUTH.b - MOUTH.a + 4, 0.4, 9, (MOUTH.a + MOUTH.b) / 2, -0.4, z1 + 4.6);
    for (let x = MOUTH.a; x <= MOUTH.b; x += 2) B.box(M.emis(x % 4 ? "#59e0e8" : "#ffb347", 2.6), 0.18, 0.06, 0.18, x, 0, z1 + 8.8);
    for (const lx of [MOUTH.a - 2, MOUTH.b + 2]) B.box(M.wallDark, 4, h + 2, 8, lx, -1, z1 + 4);
    B.box(M.wallDark, MOUTH.b - MOUTH.a + 8, 3, 8, (MOUTH.a + MOUTH.b) / 2, h - 1, z1 + 4);
    B.box(M.wallDark, MOUTH.b - MOUTH.a + 8, 6, 9, (MOUTH.a + MOUTH.b) / 2, -6.4, z1 + 4.6);
    ff = forceField(MOUTH.b - MOUTH.a, MOUTH.h);
    add(ff, (MOUTH.a + MOUTH.b) / 2, MOUTH.h / 2, MOUTH.at);

    // the Kestrel on Pad 2, nose toward the mouth
    kestrel = buildKestrel();
    add(kestrel, KESTREL_AT.x, 0, KESTREL_AT.z, Math.PI);
    kestrel.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(kestrel);
    B.block(bb.min.x + 0.3, bb.max.x - 0.3, bb.min.z + 0.3, bb.max.z - 0.3);
    // boarding stair against the port flank, aft of the wing
    ladderSpot.set(bb.min.x - 0.2, 0, bb.min.z + 2.2);
    {
      const sx = ladderSpot.x - 0.5, sz = ladderSpot.z + 0.6, slope = Math.atan2(1.25, 1.5);
      for (let s = 0; s < 5; s++) B.box(M.steel, 0.8, 0.05, 0.3, sx, 0.3 + s * 0.25, sz + 0.6 - s * 0.3);
      B.box(M.steel, 0.8, 0.05, 0.6, sx, 1.3, sz - 0.9);
      B.box(M.dark, 1.0, 0.18, 2.2, sx, 0.1, sz - 0.2);
      for (const k of [-0.42, 0.42]) {
        B.box(M.yellow, 0.05, 0.14, 1.95, sx + k, 0.7, sz, { rx: slope });
        B.box(M.yellow, 0.035, 0.035, 1.95, sx + k, 1.55, sz, { rx: slope });
        for (const [py, pz] of [[0.3, 0.75], [1.3, -0.95]]) B.box(M.yellow, 0.035, 0.85, 0.035, sx + k, py, sz + pz);
        for (const wz of [-1.1, 0.8]) B.cyl(M.rubber, 0.08, 0.06, sx + k, 0.08, sz + wz, { axis: "x" });
      }
      B.solid(sx, sz - 0.2, 1.0, 2.2);
    }
    item("ship", "use:ship", "Board the Kestrel", new THREE.Vector3(ladderSpot.x - 0.2, 1.3, ladderSpot.z - 0.3), { range: 3.4, when: () => story.id === "board" });

    // Calder's glow through the mouth. Its shadow map spans the whole deck,
    // or the light would leak through every roof outside the frustum.
    const sun = new THREE.DirectionalLight("#7fd6ff", 1.4);
    sun.position.set(32, 60, 52);
    sun.target.position.set(25, 0, 0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    Object.assign(sun.shadow.camera, { left: -48, right: 48, top: 36, bottom: -36, near: 20, far: 180 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.04;
    scene.add(sun, sun.target);
    point("#ffcf96", 160, 30, 36, h - 1.5, 0);
    point("#ffcf96", 160, 30, KESTREL_AT.x, h - 1.5, 0);
    point("#ffb347", 20, 14, x0 + 3, 4, -6);
  }
  scene.add(new THREE.HemisphereLight("#38566a", "#120c08", 0.18));
  B.flush();

  // ---------------------------------------------------------------- crew
  const crew = {};
  for (const [id, c] of Object.entries(CREW)) {
    const f = crewFigure({ suit: c.suit, accent: c.accent, visor: c.visor, seed: c.seed });
    add(f, c.at[0], 0, c.at[1], Math.atan2(c.rest[0] - c.at[0], c.rest[1] - c.at[1]));
    f.rest = new THREE.Vector3(c.rest[0], 0, c.rest[1]);
    crew[id] = f;
    // Mags walks with you during the debrief, so she is no obstacle
    if (id === "mags") continue;
    B.block(c.at[0] - 0.25, c.at[0] + 0.25, c.at[1] - 0.25, c.at[1] + 0.25);
    if (id === "cook") continue;
    item(id, `talk:${id}`, `Talk to ${id[0].toUpperCase()}${id.slice(1)}`, new THREE.Vector3(c.at[0], 1.5, c.at[1]), { range: 2.8 });
  }
  // the cook's hat
  const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.13, 0.2, 16), M.white);
  hat.position.y = 1.82;
  crew.cook.children[2].add(hat);
  const mags = crew.mags;

  const walker = createWalker(ctx, camera, { walls: B.walls });
  walker.setItems(items);
  const marker = objectiveMarker();
  scene.add(marker);
  const motes = createMotes(scene, { count: 700, extent: 18, color: 0xffe2b8, size: 0.03, opacity: 0.35, drift: 0.03 });

  const targets = {
    rhea: () => crew.rhea.position.clone().setY(2.25),
    crate: () => (story.flags.crate ? null : crate.position.clone().setY(1.45)),
    ship: () => ladderSpot.clone().setY(2.4),
  };

  // Mags follows the player's own footsteps, so she never cuts a wall.
  // Once through the Dispatch door she walks up beside Rhea's desk.
  const trail = [];
  const magsTo = new THREE.Vector3();
  const besideRhea = new THREE.Vector3(13.5, 0, -4.1);
  const inDispatch = (p) => p.x > ROOMS.dispatch.x0 && p.x < ROOMS.dispatch.x1 && p.z < ROOMS.dispatch.z1 && p.z > ROOMS.dispatch.z0;
  function followTrail(dt) {
    const p = walker.pos;
    const last = trail[trail.length - 1];
    if (!last || last.distanceToSquared(p) > 0.09) trail.push(p.clone());
    if (trail.length > 80) trail.shift();
    if (inDispatch(mags.position)) magsTo.copy(besideRhea);
    else {
      let need = 1.6, at = trail.length - 1;
      while (at > 0 && need > 0) { need -= trail[at].distanceTo(trail[at - 1]); at--; }
      if (need > 0) return;
      magsTo.copy(trail[at]);
    }
    const d = magsTo.distanceTo(mags.position);
    if (d > 0.05) {
      const step = Math.min(d, dt * (d > 1.5 ? 4.5 : 3));
      mags.position.lerp(magsTo, step / d);
    }
  }

  let t = 0;
  return {
    scene,
    camera,
    walker,
    items,
    crew,
    look: { bloom: [0.7, 0.5, 0.9], exposure: 1.0 },
    enter(spawn) {
      const s = SPAWNS[spawn] || SPAWNS.bunk;
      walker.place(s, s.yaw);
      ui.reticle?.(true);
      trail.length = 0;
      mags.position.set(CREW.mags.at[0], 0, CREW.mags.at[1]);
    },
    exit() {
      ui.prompt(null);
      ui.reticle?.(false);
    },
    onBeat(beat, id) {
      mags.visible = id === "debrief";
      if (id === "debrief") trail.length = 0;
    },
    update(dt) {
      t += dt;
      walker.update(dt);
      sky.update(dt, camera.position);
      motes.update(dt, camera.position);
      ff.tick(t);
      holo.rotation.y = t * 0.35;
      holo.children[13].rotation.y = -t * 1.4;
      crate.visible = !story.flags.crate;
      if (mags.visible) followTrail(dt);
      for (const f of Object.values(crew)) {
        f.tick(t);
        const near = f.position.distanceToSquared(walker.pos) < 16;
        f.face(near || f === mags ? walker.pos : f.rest);
      }
      const where = targets[story.beat?.target]?.();
      marker.visible = !!where;
      if (where) marker.position.copy(where);
      marker.tick(t);
    },
  };
}
