import * as THREE from "three";
import { environment, objectiveMarker, lightCone, glow, canvasTexture } from "./kit.js";
import { person, prop, surface } from "./models.js";
import { lineWall, lineCeiling, linerMats, collar, housed } from "./bulkhead.js";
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

const CART_TOP = 0.62;
const KESTREL_AT = new THREE.Vector3(50, 0, 1.5);

// yaw that makes the walker look from (x, z) toward (tx, tz)
const yawTo = (x, z, tx, tz) => Math.atan2(-(tx - x), -(tz - z));
const SPAWNS = {
  bunk: { x: -8.6, z: 1.2, yaw: yawTo(-8.6, 1.2, -4, -0.2) },
  hangar: { x: 38, z: -10, yaw: yawTo(38, -10, 51, 9) },
};

// Where everyone stands, what they look at when you are elsewhere, and what
// their hands are doing.
const CREW = {
  rhea: { at: [15, -6.4], rest: [15, -2], act: "stand", seed: 4 },
  len: { at: [28.9, -6.2], rest: [33, -6.2], act: "look", seed: 7 },
  tavi: { at: [41.2, -3.4], rest: [40.6, -2.2], act: "bench", seed: 12 },
  cook: { at: [7.2, 5], rest: [3, 5], act: "work", seed: 21 },
  mags: { at: [40.6, -7.4], rest: [38, -10], act: "stand", seed: 7 },
  hand: { at: [35, 6.2], rest: [36.5, 8], act: "work", seed: 3 },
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
  const sky = createSky(scene, { day: 0.6 });
  const ticks = [];
  let frame = 0;
  const add = (o, x, y, z, ry = 0) => { o.position.set(x, y, z); o.rotation.y = ry; scene.add(o); return o; };
  const point = (c, i, d, x, y, z) => add(new THREE.PointLight(c, i, d, 2), x, y, z);
  // Wall-mounted plane: face "n" looks toward -z, "s" +z, "e" +x, "w" -x.
  const FACE = { s: 0, n: Math.PI, e: Math.PI / 2, w: -Math.PI / 2 };
  const L = linerMats(M);
  const mount = (o, x, y, z, f) => housed(add(o, x, y, z, FACE[f]), L.frame);

  const room = (id, mix, wall, floor) => {
    const r = ROOMS[id], seed = id.length;
    shell(B, GAPS, r, wall, floor, M.ceil, (w) => lineWall(B, L, { ...w, mix, seed }));
    lineCeiling(B, L, { ...r, seed });
  };
  room("quarters", "quarters", M.wallWarm, M.floorWarm);
  room("corridor", "corridor", M.wallCorr, M.floorDeck);
  room("mess", "quarters", M.wallMess, M.floorMess);
  room("dispatch", "work", M.wallDark, M.floorDark);
  room("cargo", "hold", M.wallBay, M.floorDeck);
  room("hangar", "hold", M.wallHangar, M.floorHangar);
  for (const g of Object.values(DOOR)) collar(B, L, g);
  for (const g of Object.values(WINDOW)) portal(B, M, g, { strip: null, depth: 0.62, jamb: 0.26, frame: L.frame });
  portal(B, M, MOUTH, { depth: 0.9, jamb: 0.6, strip: null, frame: L.frame });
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
      B.soft(M.cream, 1.95, 0.17, 0.86, bx, y + 0.12, bz);
      B.soft(M.white, 0.38, 0.13, 0.62, bx - 0.72, y + 0.27, bz, { rz: 0.06 });
      B.soft(M.navy, 1.25, 0.08, 0.9, bx + 0.32, y + 0.25, bz, { rz: 0.02 });
    }
    for (const sx of [-1, 1]) B.box(M.metal, 0.06, 2.2, 0.06, bx + sx * 1.03, 0, bz + 0.47);
    B.box(M.metal, 0.06, 0.06, 1.0, bx, 1.0, bz + 0.47);
    B.solid(bx, bz, 2.1, 1.0);
    B.box(M.emis("#ffb070", 1.6), 1.8, 0.03, 0.03, bx, 1.5, bz + 0.48);
    B.box(M.emis("#ffb070", 1.6), 1.8, 0.03, 0.03, bx, 2.62, bz + 0.48);
    // desk and chair by the window
    B.put("metal_office_desk", -5.5, z1 - 0.55, Math.PI);
    B.put("desk_lamp_arm_01", -4.75, z1 - 0.4, 2.4, { y: 0.79 });
    B.put("classic_laptop", -5.65, z1 - 0.6, Math.PI + 0.15, { y: 0.79, size: 0.45 });
    B.put("modified_thermos", -6.2, z1 - 0.45, 0.6, { y: 0.79 });
    B.put("plastic_monobloc_chair_01", -5.7, z1 - 1.45, 0.3, { tint: "#8a4a24" });
    // lockers on the west wall
    for (let i = 0; i < 2; i++) B.put("utility_box_02", x0 + 0.42, -1.4 + i * 0.98, Math.PI / 2);
    B.put("cardboard_box_01", x0 + 0.35, 0.75, 0.3);
    B.put("metal_toolbox", x0 + 0.42, -1.4, Math.PI / 2, { y: 1.12 });
    item("locker", "use:locker", "Look through your things", new THREE.Vector3(x0 + 0.6, 1.2, -0.88), { range: 2.2 });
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
      B.box(M.emis("#ffb347", 1.6), len, 0.012, 0.03, mid, 0.006, s * (z1 - 0.34));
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
    for (const [x, side] of [[-1.2, 1], [11.8, -1], [22.6, 1]]) B.put("korean_fire_extinguisher_01", x, side * (z1 - 0.22), side > 0 ? Math.PI : 0, { solid: false });
    B.put("metal_trash_can", 4.4, z0 + 0.32, 0, { parts: ["metal_trash_can", "metal_trash_can_lid", "trash_can_handle_left", "trash_can_handle_right"], size: 0.75, solid: false });
    B.put("utility_box_02", 21.8, z0 + 0.2, 0);
    B.put("utility_box_01", 1.2, z0 + 0.2, 0);
    for (const x of [-3.2, 24.8]) B.put("security_camera_01", x, z1 - 0.35, Math.PI, { y: 2.45 });
    for (const x of [0.6, 6.6, 12.6, 18.6]) B.put("mounted_fluorescent_lights", x, 0, 0, { y: h - 0.12, parts: ["lights_a"], size: 1.5, shadow: false });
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
    B.box(M.steel, 0.55, 0.9, 2.7, x1 - 0.28, 0, 6.0);
    B.block(6.05, x1, 2.95, 7.45);
    for (let i = 0; i < 3; i++) B.box(M.dark, 0.45, 0.06, 1.2, x1 - 0.3, 1.5 + i * 0.4, 3.9);
    for (const [z, n] of [[3.6, "electric_stove"], [4.2, "electric_stove"]]) B.put(n, x1 - 0.34, z, -Math.PI / 2, { solid: false });
    B.put("vintage_microwave", x1 - 0.32, 6.4, -Math.PI / 2, { y: 0.9, size: 0.6 });
    B.put("plastic_crate_03", 6.5, 6.9, 0.2, { y: 1.0 });
    B.put("modified_thermos", 6.35, 3.4, 0, { y: 1.0 });
    B.put("industrial_pastic_container", 6.55, 4.1, 0.1, { y: 1.0, size: 0.42 });
    mount(screen("menu", 1.6, 1.0, { k: 1.4 }), x1 - 0.01, 2.15, 5.75, "w");
    // pendant lamps over the counter
    for (const z of [3.8, 5.2, 6.6]) {
      B.cyl(M.dark, 0.008, 0.9, 6.5, h - 0.9, z);
      B.cyl(M.dark, 0.2, 0.18, 6.5, h - 1.05, z, { top: 0.06, open: true });
      B.ball(M.emis("#ffc27a", 3), 0.07, 6.5, h - 1.06, z);
    }
    // tables along the window
    const top = surface("green_metal_rust", { color: "#d8cdb2", tile: 1.6, metal: 0.05, rough: 0.7, bump: 0.3 });
    for (const [tx, tz] of [[0, 7.6], [3.4, 7.6], [0, 4.4]]) {
      B.box(top, 1.5, 0.04, 0.85, tx, 0.74, tz);
      B.box(M.steel, 1.54, 0.03, 0.89, tx, 0.715, tz);
      for (const sx of [-0.66, 0.66]) for (const sz of [-0.34, 0.34]) B.cyl(M.metal, 0.022, 0.72, tx + sx, 0, tz + sz);
      B.solid(tx, tz, 1.7, 1.6);
      for (const [cx, side] of [[-0.38, -1], [0.38, -1], [-0.38, 1], [0.38, 1]]) B.put("plastic_monobloc_chair_01", tx + cx, tz + side * 0.72, (side > 0 ? Math.PI : 0) + cx * 0.4, { solid: false, tint: "#c98b52" });
      B.cyl(M.white, 0.04, 0.09, tx - 0.4, 0.78, tz + 0.15);
    }
    B.put("clipboard", 0.35, 4.3, 0.4, { y: 0.78 });
    B.put("metal_trash_can", x0 + 0.45, z1 - 0.5, 0, { parts: ["metal_trash_can", "trash_can_handle_left", "trash_can_handle_right"], size: 0.8 });
    B.put("metal_stool_01", 5.6, 4.4, 0.2, { solid: false });
    B.put("metal_stool_01", 5.6, 5.9, 0.9, { solid: false });
    // off shift, eating with their back to the planet
    const diner = person("hand", { act: "sit", seed: 9 });
    ticks.push((t) => diner.tick(t));
    add(diner, 3.02, 0.12, 6.86, 0);
    B.box(M.dark, 0.9, 1.9, 0.7, x0 + 0.5, 0, 2.6);
    B.solid(x0 + 0.5, 2.6, 0.9, 0.7);
    mount(screen("vend", 0.7, 1.0, { k: 1.3, seed: 3 }), x0 + 0.96, 1.2, 2.6, "e");
    B.box(M.emis("#ffd6a0", 1.7), 3, 0.03, 0.16, 1.6, h - 0.05, 5.5);
    const ws = shaft(7.6, 3, "#5fd0ff", 0.08);
    ws.rotation.x = 0.9;
    add(ws, 3, 0.87, 8.3);
    item("cook", "talk:cook", "Talk to the cook", new THREE.Vector3(7.2, 1.55, 5), { range: 2.6 });
    item("window", "use:window", "Look outside", new THREE.Vector3(3, 1.6, z1 + 0.05), { range: 2.6 });
    point("#ffc078", 14, 12, 4.5, 2.6, 4.5);
    point("#59cfff", 9, 10, 2, 2.3, 8.8);
  }

  // ---------------------------------------------------------------- dispatch
  const holo = new THREE.Group();
  {
    const { x0, x1, z0, h } = ROOMS.dispatch;
    // the beacon network wall
    B.box(M.dark, 5.2, 2.5, 0.12, 15, 0.45, z0 + 0.1);
    mount(screen("network", 4.7, 2.35, { k: 1.25 }), 15, 1.68, z0 + 0.21, "s");
    // Rhea's desk with its screens facing her
    for (const dx of [-1.02, 1.02]) B.put("metal_office_desk", 15 + dx, -5.2, Math.PI, { solid: false });
    B.solid(15, -5.2, 4.1, 1.0);
    B.put("vintage_radio_transceiver", 14.75, -5.15, Math.PI, { y: 0.79, size: 0.7 });
    B.put("clipboard", 15.7, -4.95, 0.3, { y: 0.79 });
    B.put("modified_thermos", 16.75, -4.95, 0, { y: 0.79 });
    B.put("plastic_monobloc_chair_01", 16.4, -6.6, 2.6, { tint: "#8a9aa5" });
    B.put("drawer_cabinet", 12.2, z0 + 0.35, 0);
    B.put("drawer_cabinet", 10.75, -2.15, Math.PI);
    for (const [sx, kind, seed] of [[-1.35, "list", 2], [1.25, "wave", 3]]) {
      B.box(M.dark, 0.95, 0.62, 0.05, 15 + sx, 0.95, -5.4);
      B.cyl(M.metal, 0.03, 0.2, 15 + sx, 0.78, -5.4);
      B.box(M.dark, 0.36, 0.02, 0.24, 15 + sx, 0.79, -5.4);
      const s = screen(kind, 0.88, 0.55, { seed, k: 1.3 });
      s.position.set(15 + sx, 1.26, -5.43);
      s.rotation.y = Math.PI;
      scene.add(s);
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
      B.put("metal_office_desk", sx + (sx < 15 ? 0.05 : -0.05), -6.5, sx < 15 ? Math.PI / 2 : -Math.PI / 2);
      mount(screen(kind, 1.5, 0.94, { seed: 9 }), sx + (sx < 15 ? -0.36 : 0.36), 1.65, -6.5, sx < 15 ? "e" : "w");
    }
    B.put("metal_stool_01", 11.7, -6.5, 0.4);
    B.put("classic_laptop", x1 - 0.5, -6.9, -Math.PI / 2 + 0.2, { y: 0.79, size: 0.5 });
    // the Blackbird memorial by the door
    mount(plaque("BLACKBIRD", { w: 1.1, h: 0.42, sub: "40 ABOARD. WE KEEP THE LIGHT ON.", fg: "#e8d8b8", bg: "#15110c", k: 1.2 }), x0 + 0.02, 1.7, -3.2, "e");
    B.box(M.dark, 0.25, 0.04, 0.5, x0 + 0.13, 1.25, -3.2);
    B.ball(M.emis("#ffb050", 3), 0.03, x0 + 0.13, 1.33, -3.2);
    add(glow("#ffb050", 0.6, 0.5), x0 + 0.13, 1.34, -3.2);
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
    const box = prop("old_military_crate", { parts: ["crate_a", "lid_a", "latch_a", "loop_a"], size: 0.95, tint: "#f4f6f2" });
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.21), new THREE.MeshStandardMaterial({ map: label, roughness: 0.6 }));
    tag.position.set(0, box.size.y + 0.004, 0);
    tag.rotation.x = -Math.PI / 2;
    crate.add(box, tag);
    const cart = B.put("industrial_storage_cart", 19.3, 6.5, 0, { size: 1.5 });
    add(crate, 19.3, CART_TOP, 6.5, 0.2);
    const cl = add(new THREE.SpotLight("#e8f4ff", 25, 9, 0.38, 0.6, 2), 19.3, h - 0.3, 6.5);
    cl.target.position.set(19.3, 0, 6.5);
    scene.add(cl.target);
    const cone = lightCone(1.6, h - 0.4, "#e8f4ff", 0.08);
    add(cone, 19.3, h - 0.3, 6.5);
    // container stacks and racks
    const cont = (col, x, z, ry, y = 0) => {
      const m = (paints[col] ??= surface("container_side", { color: col, tile: 1.3, metal: 0.3, rough: 0.8, bump: 1.6 }));
      B.box(m, 2.6, 1.3, 1.25, x, y, z, { ry, solid: y === 0 });
      const c = Math.cos(ry), n = Math.sin(ry);
      for (const [px, pz] of [[-1.29, -0.62], [1.29, -0.62], [1.29, 0.62], [-1.29, 0.62]]) B.box(M.dark, 0.09, 1.31, 0.09, x + px * c + pz * n, y, z - px * n + pz * c, { ry });
      for (const pz of [-0.62, 0.62]) for (const yy of [0, 1.22]) B.box(M.dark, 2.62, 0.09, 0.09, x + pz * n, y + yy, z + pz * c, { ry });
    };
    const paints = {};
    cont("#3f86a6", 14.3, 11.7, 0); cont("#d2691e", 14.3, 11.7, 0, 1.31); cont("#3f86a6", 17.2, 11.7, 0);
    cont("#8b9a4c", 23.8, 3.3, Math.PI / 2); cont("#c43a28", 23.8, 3.3, Math.PI / 2, 1.31);
    cont("#4d6a8d", 22.2, 3.3, Math.PI / 2);
    // shelving, loaded
    for (let r = 0; r < 2; r++) {
      const rz = 9.6 - r * 2.2;
      for (let k = 0; k < 4; k++) B.put(k % 2 ? "steel_frame_shelves_02" : "worn_metal_rack", 12.75 + k * 0.85, rz, k % 2 ? Math.PI / 2 : 0, { solid: false });
      B.solid(14, rz, 3.6, 0.7);
    }
    // the racks have boards at these heights; stock them
    for (let r = 0; r < 2; r++) for (let k = 0; k < 7; k++) {
      const n = ["cardboard_box_01", "plastic_crate_03", "metal_toolbox", "cardboard_box_01", "plastic_crate_01"][(k * 3 + r) % 5];
      B.put(n, 12.7 + (k % 4) * 0.86, 9.6 - r * 2.2, (k * 1.3) % 0.5, { y: k < 4 ? 0.42 : 1.12, size: 0.42 });
    }
    const loose = [["cardboard_box_01", 13.0, 3.1, 0.4], ["cardboard_box_01", 13.6, 2.7, 1.2], ["plastic_crate_01", 12.6, 2.4, 0.1], ["plastic_crate_03", 21.4, 9.6, 0.4], ["old_military_crate", 21.4, 11.9, 0.1], ["barrel_03", 24.9, 7, 0], ["barrel_03", 24.7, 7.8, 1], ["propane_tank", 25.2, 6.4, 0], ["hand_truck", 16.4, 5.0, 0.7]];
    for (const [n, x, z, ry] of loose) B.put(n, x, z, ry);
    B.put("plastic_crate_01", 12.6, 2.4, 0.4, { y: 0.26 });
    B.put("overhead_crane", (x0 + x1) / 2, 6.5, 0, { y: h - 3.9, solid: false, parts: ["overhead_crane", "overhead_crane_winch"], size: 11.6 });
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
    for (const z of [-7.2, -5.2]) B.put("metal_office_desk", x0 + 2.2, z, -Math.PI / 2, { solid: false });
    B.solid(x0 + 2.2, -6.2, 1.0, 4.1);
    B.put("vintage_radio_transceiver", x0 + 2.2, -4.8, -Math.PI / 2, { y: 0.79, size: 0.6 });
    mount(screen("pads", 1.4, 0.88, { k: 1.4 }), x0 + 2.0, 1.55, -6.2, "w");
    const backPads = screen("pads", 1.4, 0.88, { k: 0.4 });
    mount(backPads, x0 + 2.0 + 0.02, 1.55, -6.2, "e");
    B.box(M.dark, 0.06, 0.9, 1.5, x0 + 2.0, 1.1, -6.2);
    // the working clutter of a pad that turns ships round all day
    const clutter = [["tool_cart", 40.6, -2.1, 0.1], ["portable_welding_cart", 42.6, -3.4, -0.6], ["portable_generator", 44, -6.2, 0.4], ["metal_tool_chest", 39.2, -2.6, 0.5], ["propane_tank", 43.4, -3.2, 0], ["industrial_storage_cart", 34.6, 7.2, 0.3], ["hand_truck", 32.8, 9.6, -0.8],
      ["old_military_crate", 31.6, 12.8, 0.05], ["cardboard_box_01", 33.4, 13.2, 0.4], ["cardboard_box_01", 33.9, 12.5, 1.1], ["plastic_crate_01", 32.6, 11.6, 0.2], ["barrel_03", 59.6, -10, 0], ["barrel_03", 60.3, -9.4, 1], ["barrel_03", 59.5, -9.1, 2], ["barrel_03", 60.2, -8.5, 3], ["utility_box_02", 30, z0 + 0.8, 0], ["utility_box_01", 44, z0 + 0.8, 0], ["metal_trash_can", 28, -9.4, 0.3], ["worn_metal_rack", 34, z0 + 0.8, 0], ["steel_frame_shelves_02", 35, z0 + 0.8, Math.PI / 2], ["drawer_cabinet", 39, z0 + 0.8, 0]];
    for (const [n, x, z, ry] of clutter) B.put(n, x, z, ry);
    B.put("overhead_crane", 45, -9, 0, { y: h - 5.6, solid: false, parts: ["overhead_crane", "overhead_crane_winch"] });
    B.cyl(M.yellow, 0.08, 9, 57, 0.08, 1.5, { axis: "x" });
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
    kestrel.userData.setThrust(0);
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
    // nothing it lights moves quickly, so it need not redraw the deck each frame
    sun.shadow.autoUpdate = false;
    ticks.push(() => { if (frame++ % 6 === 0) sun.shadow.needsUpdate = true; });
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
    const f = person(id, { act: c.act, seed: c.seed });
    add(f, c.at[0], 0, c.at[1], Math.atan2(c.rest[0] - c.at[0], c.rest[1] - c.at[1]));
    f.rest = new THREE.Vector3(c.rest[0], 0, c.rest[1]);
    f.who = id;
    crew[id] = f;
    // Mags walks with you during the debrief, so she is no obstacle
    if (id === "mags") continue;
    B.block(c.at[0] - 0.25, c.at[0] + 0.25, c.at[1] - 0.25, c.at[1] + 0.25);
    if (id === "cook" || id === "hand") continue;
    item(id, `talk:${id}`, `Talk to ${id[0].toUpperCase()}${id.slice(1)}`, new THREE.Vector3(c.at[0], 1.5, c.at[1]), { range: 2.8 });
  }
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
    look: { bloom: [0.35, 0.45, 0.95], exposure: 1.0 },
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
      for (const f of ticks) f(t);
      ff.tick(t);
      holo.rotation.y = t * 0.35;
      holo.children[13].rotation.y = -t * 1.4;
      crate.visible = !story.flags.crate;
      if (mags.visible) followTrail(dt);
      for (const f of Object.values(crew)) {
        f.tick(t);
        f.talking = ui.speaker === f.who;
        // busy people look up when spoken to, not whenever you walk past
        const near = f.position.distanceToSquared(walker.pos) < 9;
        f.face(f === mags || f.talking || (near && ui.talking) || (near && f.act === "stand") ? walker.pos : f.rest);
      }
      const where = targets[story.beat?.target]?.();
      marker.visible = !!where;
      if (where) marker.position.copy(where);
      marker.tick(t);
    },
  };
}
