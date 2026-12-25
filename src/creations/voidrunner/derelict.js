import * as THREE from "three";
import { lightStrip, glow, glowTexture, environment, objectiveMarker, rng } from "./kit.js";
import { person, prop, surface, rawCraft } from "./models.js";
import { createParticles } from "./fx.js";
import { lineWall, lineCeiling, linerMats, collar, housed } from "./bulkhead.js";
import { createBuilder } from "./stationKit.js";
import { createWalker } from "./walker.js";
import * as K from "./derelict-kit.js";
import { createCutter } from "./cutter.js";
import { createPanelUi } from "./panelUi.js";
import { buildGraph } from "./nav.js";

// The Blackbird, deck 2: a dead carrier the player boards from the Kestrel.
//
// One table drives the whole deck: ROOMS (extent, ceiling height, wall
// finish, light positions) and OPENINGS (doors and windows cut into the
// shared wall lines). Walls, floors, ceilings, collision, the deck-plan
// screens and the HUD room readout are all derived from it.
//
// State is derived from story.flags every frame, so jumping straight to a
// beat (?beat=recorder) and playing into it land on the same deck.
//
// What can kill you here: the air in the suit, until the breakers are in;
// the steam in engineering; the cutter (cutter.js); and the clock at the end.

const SUN = new THREE.Vector3(0.55, 0.22, -0.8).normalize();

const ROOMS = [
  { id: "bridge", name: "BRIDGE", x: [-7, 7], z: [-54, -43], h: 4.2, finish: "dark", lights: [[0, 3.7, -47.5]], tint: 0xbfe2ff },
  { id: "spine", name: "SPINE", x: [-1.6, 1.6], z: [-43, 12], h: 3.2, lights: [[0, 2.9, -30], [0, 2.9, -2]], tint: 0xffc48a },
  { id: "airlock", name: "AIRLOCK", x: [1.6, 8.5], z: [-40, -34], h: 3, lights: [[5, 2.7, -37]], tint: 0xffb070, battery: 0.45 },
  { id: "crew", name: "CREW", x: [-11, -1.6], z: [-34, -22], h: 3, lights: [[-6.3, 2.7, -28]], tint: 0xffc890 },
  { id: "cargo", name: "CARGO", x: [1.6, 16], z: [-28, -6], h: 6.5, lights: [[8, 6, -16]], tint: 0xffb36a },
  { id: "medbay", name: "MEDBAY", x: [-12, -1.6], z: [-8, 4], h: 3.2, finish: "med", lights: [[-7, 2.9, -2]], tint: 0xdff4ff },
  { id: "eng", name: "ENGINE", x: [-9, 9], z: [12, 26], h: 5.5, lights: [[0, 5, 14.5]], tint: 0xff9a5a, battery: 0.3 },
];

const door = (axis, at, c, w = 1.6, h = 2.3) => ({ axis, at, c, w, y0: 0, y1: h, door: true });
const win = (axis, at, c, w, y0, y1) => ({ axis, at, c, w, y0, y1, door: false });
const OPENINGS = [
  door("z", -43, 0, 2.4, 2.6),
  door("x", 1.6, -37),
  door("x", -1.6, -25),
  door("x", 1.6, -23, 2.2, 2.6),
  door("x", 1.6, -10, 2.2, 2.6),
  door("x", -1.6, -2),
  door("z", 12, 0, 2.4, 2.6),
  win("z", -54, 0, 11, 1.0, 3.95),
  win("x", 8.5, -37, 0.62, 1.34, 1.96),
  win("x", 16, -23, 3.2, 2.2, 4.6),
  win("x", 16, -17, 3.2, 2.2, 4.6),
  win("x", 16, -11, 3.2, 2.2, 4.6),
];

const SPOTS = {
  breakerA: { x: 5, z: 26, rot: Math.PI },
  breakerB: { x: 7, z: -6, rot: Math.PI },
  magsSeat: { x: -9.05, z: 1.6 },
  recorder: { x: 1.4, z: -50.3 },
  hatch: { x: 8.5, z: -37 },
  log: { x: -6.3, z: -33.95 },
  clamp: { x: 12.4, z: -6.5 },
};
const SPAWNS = {
  airlock: { x: 6.4, z: -37, yaw: Math.PI / 2 },
  medbay: { x: -6.6, z: 0.6, yaw: -Math.PI / 2 },
  bridge: { x: 1.2, z: -48.8, yaw: Math.PI },
  cargo: { x: 11.4, z: -7.3, yaw: Math.PI / 2 },
};
// Air racks: single use, half a suit each. Then things worth picking up.
const RACKS = [[1.36, 7.4, -Math.PI / 2], [3.4, -27.6, 0], [-8.6, 16.6, Math.PI / 2]];
const LOOT = [
  { x: -9.2, z: -31.2, salvage: 14, say: "Six pay packets, unopened" },
  { x: -3, z: -33.4, salvage: 12, say: "A good watch, still running" },
  { x: -10.4, z: -26, charge: 1, say: "Shock charge" },
  { x: -7.8, z: -7.1, charge: 1, say: "Shock charge" },
  { x: 14.6, z: -26.6, salvage: 16, say: "Reactor-grade fittings" },
  { x: 6.6, z: 24.8, salvage: 12, say: "Copper, about four kilos" },
  { x: -5.9, z: -45.2, salvage: 18, say: "The captain's sextant" },
];
const JETS = [[3.1, 15.6, 0], [5.2, 20.4, 1.3], [-4.6, 17.4, 2.2]];
const DEATHS = {
  air: ["Out of air", "Air racks have green lamps and refill half a suit. The crew deck is open to space and drains you four times as fast."],
  steam: ["Scalded", "The jets in engineering come in bursts. Listen for the gap, then go."],
  cutter: ["Cut open", "It hears running from eleven metres and sees a lit lamp from twelve. Crouch with C, kill the lamp with F, or spend a shock charge."],
  time: ["Boarded", "Once the clamp is off you have about a minute. The way out is up the spine, second door on the right."],
};

const roomAt = (x, z) => ROOMS.find((r) => x >= r.x[0] && x <= r.x[1] && z >= r.z[0] && z <= r.z[1]);

// on/off stutter of a fluorescent tube warming up; t is seconds since its cue
function stutter(t, seed) {
  if (t <= 0) return 0;
  if (t > 1.1) return 1;
  return Math.sin(t * 57 + seed * 13) + Math.sin(t * 21 + seed * 7) > 0.9 - t * 1.6 ? 0.95 : 0.03;
}

export function createDerelict(ctx) {
  const { renderer, input, ui, story, audio, game } = ctx;
  const flags = story.flags;
  const R = rng(2077);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  scene.environment = environment(renderer);
  scene.environmentIntensity = 0.02;
  scene.fog = new THREE.FogExp2(0x040608, 0.045);
  const camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.05, 2600);
  scene.add(camera);

  const sky = K.buildSky(SUN);
  scene.add(sky);

  // ------------------------------------------------------------ materials
  const MAT = {
    hull: surface("metal_plate_02", { color: "#93a096", metal: 0.2, rough: 1.5, bump: 1.4 }),
    dark: surface("metal_plate_02", { color: "#6e7a82", metal: 0.25, rough: 1.4 }),
    med: surface("metal_plate_02", { color: "#dfe6e3", metal: 0.05, rough: 1.5 }),
    deck: surface("metal_plate", { color: "#83898b", metal: 0.5, rough: 0.9 }),
    ceil: surface("metal_plate_02", { color: "#4d5356", metal: 0.2, rough: 1.8 }),
  };
  // the shell quads repeat every 3 m; the tread plate wants half that
  for (const k of ["map", "normalMap", "roughnessMap"]) { MAT.deck[k] = MAT.deck[k].clone(); MAT.deck[k].repeat.set(2, 2); }
  MAT.deck.metalnessMap = MAT.deck.roughnessMap;
  const metal = surface("green_metal_rust", { color: "#7c868a", metal: 0.6, rough: 0.8 });
  const darkMetal = surface("metal_plate_02", { color: "#3c4246", metal: 0.4, rough: 1.2 });

  // ---------------------------------------------------------------- shell
  const B = createBuilder(scene), lamps = new Map();
  const emis = (c, k) => { const key = c + k; if (!lamps.has(key)) lamps.set(key, new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k * 0.5) })); return lamps.get(key); };
  const L = linerMats({ emis }, { pad: "#a89f86", panel: "#878a7c", frame: "#4c524e", dirt: 1 });
  const LM = linerMats({ emis }, { pad: "#d5d9d2", panel: "#c4cac5", frame: "#6d7674", dirt: 1 });
  const walls = [];
  const solid = (x0, x1, z0, z1) => walls.push({ minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1) });
  const quads = new Map();
  const TILE = 3;
  const v = (x, y, z) => new THREE.Vector3(x, y, z);
  function quad(mat, a, b, c, d, n) {
    let q = quads.get(mat);
    if (!q) quads.set(mat, (q = { pos: [], nor: [], uv: [] }));
    const e1 = b.clone().sub(a), e2 = c.clone().sub(a);
    const tris = e1.cross(e2).dot(n) > 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
    for (const p of tris) {
      q.pos.push(p.x, p.y, p.z);
      q.nor.push(n.x, n.y, n.z);
      if (n.x) q.uv.push(p.z / TILE, p.y / TILE);
      else if (n.y) q.uv.push(p.x / TILE, p.z / TILE);
      else q.uv.push(p.x / TILE, p.y / TILE);
    }
  }

  for (const room of ROOMS) {
    const [x0, x1] = room.x, [z0, z1] = room.z, h = room.h;
    const wm = MAT[room.finish || "hull"];
    quad(MAT.deck, v(x0, 0, z0), v(x1, 0, z0), v(x1, 0, z1), v(x0, 0, z1), v(0, 1, 0));
    quad(MAT.ceil, v(x0, h, z0), v(x1, h, z0), v(x1, h, z1), v(x0, h, z1), v(0, -1, 0));
    const sides = [
      { axis: "x", at: x0, n: v(1, 0, 0), span: room.z },
      { axis: "x", at: x1, n: v(-1, 0, 0), span: room.z },
      { axis: "z", at: z0, n: v(0, 0, 1), span: room.x },
      { axis: "z", at: z1, n: v(0, 0, -1), span: room.x },
    ];
    for (const s of sides) {
      const P = (u, y) => (s.axis === "x" ? v(s.at, y, u) : v(u, y, s.at));
      const rect = (u0, u1, y0, y1) => u1 - u0 > 1e-3 && y1 - y0 > 1e-3 && quad(wm, P(u0, y0), P(u1, y0), P(u1, y1), P(u0, y1), s.n);
      const block = (u0, u1) => u1 - u0 > 1e-3 && (s.axis === "x" ? solid(s.at - 0.15, s.at + 0.15, u0, u1) : solid(u0, u1, s.at - 0.15, s.at + 0.15));
      const holes = OPENINGS.filter((o) => o.axis === s.axis && Math.abs(o.at - s.at) < 1e-3 && o.c > s.span[0] && o.c < s.span[1]).sort((a, b) => a.c - b.c);
      let u = s.span[0], cu = s.span[0];
      const dress = (a, b) => lineWall(B, room.finish === "med" ? LM : L, { axis: s.axis === "x" ? "z" : "x", line: s.at, into: s.n.x + s.n.z, a, b, h, mix: room.id === "crew" || room.id === "medbay" ? "quarters" : room.h > 4 ? "hold" : room.id === "bridge" ? "work" : "corridor", seed: room.id.length });
      for (const o of holes) {
        const u0 = o.c - o.w / 2, u1 = o.c + o.w / 2;
        rect(u, u0, 0, h);
        dress(u, u0);
        rect(u0, u1, 0, o.y0);
        rect(u0, u1, o.y1, h);
        u = u1;
        if (o.door) { block(cu, u0); cu = u1; }
      }
      rect(u, s.span[1], 0, h);
      dress(u, s.span[1]);
      block(cu, s.span[1]);
    }
  }
  for (const r of ROOMS) lineCeiling(B, r.finish === "med" ? LM : L, { x0: r.x[0], x1: r.x[1], z0: r.z[0], z1: r.z[1], h: r.h, seed: r.id.length });
  for (const o of OPENINGS) if (o.door) collar(B, L, { axis: o.axis === "x" ? "z" : "x", at: o.at, a: o.c - o.w / 2, b: o.c + o.w / 2, h: o.y1 }, { lamp: "#ff5a30" });
  B.flush();
  for (const [mat, q] of quads) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(q.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(q.nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(q.uv, 2));
    const m = new THREE.Mesh(g, mat);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
  }

  // Place an object by its floor/wall origin; rot turns its +Z face.
  const put = (o, x, y, z, rot = 0, parent = scene) => {
    o.position.set(x, y, z);
    o.rotation.y = rot;
    parent.add(o);
    return o.userData.wall ? housed(o, L.frame) : o;
  };
  const box = (w, h, d, mat, x, y, z, rot = 0) => put(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat), x, y, z, rot);
  // a modelled prop on the deck; solid unless it sits on something
  const stand = (name, x, z, rot = 0, { y = 0, solid: hard = y === 0, ...o } = {}) => {
    const p = put(prop(name, o), x, y, z, rot);
    if (hard) {
      const c = Math.abs(Math.cos(rot)), n = Math.abs(Math.sin(rot)), hx = (p.size.x * c + p.size.z * n) / 2, hz = (p.size.x * n + p.size.z * c) / 2;
      solid(x - hx, x + hx, z - hz, z + hz);
    }
    return p;
  };
  const cyl = (r, len, mat, x, y, z, axis = "y", seg = 16) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat);
    if (axis === "x") m.rotation.z = Math.PI / 2;
    if (axis === "z") m.rotation.x = Math.PI / 2;
    m.position.set(x, y, z);
    scene.add(m);
    return m;
  };

  // door and window frames, built once per opening
  const jambMat = K.hazardMaterial(1, 5);
  for (const o of OPENINGS) {
    const along = (u, y, n, w, h, d, mat) => (o.axis === "x" ? box(d, h, w, mat, o.at, y, u) : box(w, h, d, mat, u, y, o.at));
    if (!o.door) {
      along(o.c, o.y0 - 0.06, 0, o.w + 0.2, 0.12, 0.42, darkMetal);
      along(o.c, o.y1 + 0.06, 0, o.w + 0.2, 0.12, 0.42, darkMetal);
      for (const s of [-1, 1]) along(o.c + s * (o.w / 2 + 0.05), (o.y0 + o.y1) / 2, 0, 0.1, o.y1 - o.y0 + 0.2, 0.42, darkMetal);
      const glass = new THREE.Mesh(
        new THREE.PlaneGeometry(o.w, o.y1 - o.y0),
        new THREE.MeshStandardMaterial({ color: 0x9fc4d8, roughness: 0.04, metalness: 0.2, transparent: true, opacity: 0.07, depthWrite: false, envMapIntensity: 6 }),
      );
      glass.castShadow = false;
      if (o.axis === "x") put(glass, o.at, (o.y0 + o.y1) / 2, o.c, -Math.PI / 2);
      else put(glass, o.c, (o.y0 + o.y1) / 2, o.at, 0);
    }
  }

  // ----------------------------------------------------- lights and power
  // Every fixture (point light, ceiling strip, screen) has its own cue so
  // the deck stutters back to life room by room rather than all at once.
  const fixtures = [];
  const screens = [];
  const addScreen = (mesh, { battery = 0, room } = {}) => screens.push({ mesh, battery, cue: 0.6 + R() * 2.4 + (room === "eng" ? 0.5 : 0), seed: R() * 9 });
  for (const room of ROOMS) {
    const [x0, x1] = room.x, [z0, z1] = room.z;
    for (const [x, y, z] of room.lights) {
      const l = new THREE.PointLight(room.tint, 0, room.id === "cargo" ? 22 : 13, 1.6);
      l.position.set(x, Math.min(y, room.h - 0.75), z);
      scene.add(l);
      fixtures.push({ light: l, base: room.id === "cargo" ? 60 : room.id === "bridge" ? 16 : 14, battery: room.battery, cue: R() * 1.6, seed: R() * 9 });
    }
    const long = x1 - x0 > z1 - z0;
    const L = long ? x1 - x0 : z1 - z0, W = long ? z1 - z0 : x1 - x0;
    const rows = W < 5 ? [0] : [-W / 4, W / 4];
    const n = Math.max(1, Math.floor(L / 3.5));
    for (let i = 0; i < n; i++) {
      for (const r of rows) {
        const a = (long ? x0 : z0) + (L - (n - 1) * 3.5) / 2 + i * 3.5;
        const b = (long ? (z0 + z1) / 2 : (x0 + x1) / 2) + r;
        const [x, z] = long ? [a, b] : [b, a];
        const strip = lightStrip(1.3, room.tint, 1, 0.06);
        const housing = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 0.24), darkMetal);
        put(housing, x, room.h - 0.04, z, long ? 0 : Math.PI / 2);
        put(strip, x, room.h - 0.09, z, long ? 0 : Math.PI / 2);
        strip.material.color.setScalar(0);
        fixtures.push({ strip, color: new THREE.Color(room.tint).multiplyScalar(2.6), cue: 0.2 + R() * 2.2 + Math.abs(a) * 0.01, seed: R() * 9 });
      }
    }
  }

  // photoluminescent edge strips: the only thing lit in the dark corridors
  const doorZ = OPENINGS.filter((o) => o.axis === "x" && o.door).map((o) => o.c);
  for (let z = -42.5; z < 11.5; z += 1.1) {
    if (doorZ.some((d) => Math.abs(d - z) < 1.3)) continue;
    for (const x of [-1.42, 1.42]) put(lightStrip(0.5, 0x6dffb0, 0.13, 0.025), x, 0.02, z, Math.PI / 2);
  }


  // pooled red emergency beacons
  const beacons = [];
  for (const [x, y, z] of [[0, 3.18, -38], [0, 3.18, -18], [0, 3.18, 6], [-4, 4.18, -45], [3, 6.48, -20], [-6, 2.98, 1], [6, 5.48, 18], [-6, 2.98, -24]]) {
    const b = K.beacon();
    put(b, x, y, z);
    b.rot.rotation.y = R() * 6;
    beacons.push(b);
  }
  const beaconLights = [0, 1].map(() => {
    const s = new THREE.SpotLight(0xff2412, 0, 14, 0.5, 0.6, 1.4);
    scene.add(s, s.target);
    return s;
  });

  // suit light: a shoulder lamp that lags the view a touch
  const flash = new THREE.SpotLight(0xfff0dc, 0, 34, 0.54, 0.7, 1.4);
  flash.map = K.cookieTexture();
  flash.castShadow = true;
  flash.shadow.mapSize.set(1024, 1024);
  flash.shadow.camera.near = 0.15;
  flash.shadow.bias = -0.0004;
  flash.shadow.normalBias = 0.02;
  scene.add(flash, flash.target);
  const dust = K.createBeamDust(scene, { count: 1600, extent: 12 });
  let lampOn = true, lamp = 1;
  const aim = new THREE.Vector3(0, 0, -1);

  // cold sunlight through the bridge canopy and the cargo windows
  const sunlight = [
    [new THREE.Vector3(0, 2.3, -54), 0.24],
    [new THREE.Vector3(16, 3.4, -17), 0.36],
  ].map(([at, angle]) => {
    const s = new THREE.SpotLight(0xc4d8ff, 5, 52, angle, 0.35, 0);
    s.position.copy(at).addScaledVector(SUN, 34);
    s.target.position.copy(at).addScaledVector(SUN, -6);
    s.castShadow = true;
    s.shadow.mapSize.set(1024, 1024);
    s.shadow.bias = -0.0006;
    s.shadow.camera.near = 20;
    s.shadow.camera.far = 80;
    s.shadow.autoUpdate = false;
    scene.add(s, s.target);
    return s;
  });
  const shaftMat = new THREE.MeshBasicMaterial({ map: K.shaftTexture(), color: new THREE.Color(0x9cc0ff).multiplyScalar(0.12), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false });
  const shaft = (x, y, z, w, len) => {
    const g = new THREE.Group();
    for (const a of [0, Math.PI / 2]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w, len), shaftMat);
      p.geometry.translate(0, -len / 2, 0);
      p.rotation.y = a;
      g.add(p);
    }
    g.position.set(x, y, z);
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), SUN);
    scene.add(g);
  };
  for (const x of [-3.6, 0, 3.6]) for (const y of [1.6, 3.0]) shaft(x, y, -53.9, 1.6, 9);
  for (const z of [-23, -17, -11]) for (const y of [2.8, 4.0]) shaft(15.9, y, z + 0.4, 1.4, 11);

  // ---------------------------------------------------------- the bridge
  for (const x of [-1.84, 1.84]) box(0.14, 2.95, 0.3, darkMetal, x, 2.47, -54);
  box(14, 1.0, 0.7, metal, 0, 0.5, -53.65);
  solid(-7, 7, -54, -53.2);
  for (const [x, y] of [[-5.1, 3.6], [5.1, 1.3], [-5.1, 1.3]]) {
    const f = K.frost(0.8 + R() * 0.6, 0.6 + R() * 0.5);
    put(f, x, y, -53.95);
  }
  const deckPlan = (x, y, z, rot, here) => {
    const s = K.screen(K.screenTexture("schem", { rooms: ROOMS.map((r) => [r.name === "SPINE" ? "" : r.name, r.x[0], r.x[1], r.z[0], r.z[1]]), here, color: "#6fe3ff" }), 1.5);
    put(s, x, y, z, rot);
    addScreen(s);
  };
  for (const [x, rot, kinds] of [[-3.3, 0, ["graph", "log"]], [3.3, 0, ["log", "graph"]]]) {
    const d = K.consoleDesk(3.0, kinds.map((k, i) => K.screenTexture(k, { seed: i + x * 3, color: "#6fe3ff" })), { seed: x * 7 });
    put(d, x, 0, -52.3, rot);
    d.screens.forEach((s) => addScreen(s));
    solid(x - 1.55, x + 1.55, -52.9, -51.8);
  }
  for (const s of [-1, 1]) {
    const d = K.consoleDesk(2.6, [K.screenTexture("text", { title: s < 0 ? "NAV" : "COMMS", lines: s < 0 ? ["RELAY CHAIN: LOST", "LAST FIX: GRAVEYARD", "DRIFT 0.4 m/s"] : ["BEACON: MANUAL", "TX: LOOP 0412", "OPERATOR: MAGS"], color: "#6fe3ff" })], { seed: s + 9 });
    put(d, s * 6.45, 0, -48.4, s < 0 ? K.FACE.px : K.FACE.nx);
    d.screens.forEach((m) => addScreen(m));
    solid(s * 7, s * 6.2, -49.8, -47);
  }
  stand("vintage_radio_transceiver", -6.4, -47.2, K.FACE.px, { y: 0.92, size: 0.55 });
  stand("drawer_cabinet", 5.9, -43.4, Math.PI);
  stand("plastic_monobloc_chair_01", -3.1, -50.9, 0.5, { tint: "#5a4a3c" });
  stand("korean_fire_extinguisher_01", 1.6, -43.35, Math.PI, { solid: false });
  const chair = K.commandChair();
  put(chair, 0.3, 0, -46.9, Math.PI - 1.1);
  solid(-0.12, 0.72, -47.3, -46.5);
  const recDesk = K.consoleDesk(1.8, [K.screenTexture("course", { color: "#6fe3ff" })], { seed: 31 });
  put(recDesk, -0.4, 0, -50.4);
  recDesk.screens.forEach((m) => addScreen(m));
  solid(-1.35, 0.55, -50.9, -50);
  box(0.46, 0.96, 0.46, metal, SPOTS.recorder.x, 0.48, SPOTS.recorder.z);
  solid(1.15, 1.65, -50.55, -50.05);
  const recorder = new THREE.Group();
  const rbody = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.26), K.std(0xff5a12, 0.45, 0.25, { emissive: 0xff3a00, emissiveIntensity: 0.12 }));
  const rled = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.6, 0.1), toneMapped: false }));
  rled.position.set(0.12, 0.11, 0.1);
  const rtag = K.stencilSign("FDR", 0.3, { color: "#1a0d06", intensity: 1, aspect: 3, frame: false });
  rtag.position.set(0, 0, 0.131);
  recorder.add(rbody, rled, rtag);
  put(recorder, SPOTS.recorder.x, 1.07, SPOTS.recorder.z, 0.2);
  rbody.castShadow = true;
  deckPlan(-4.4, 2.1, -43.03, Math.PI, [-4.4, -44]);
  put(K.stencilSign("BRIDGE", 1.2, { sub: "DECK 2 FWD" }), 0, 3.03, -42.97);

  // sunlit nose and a mast beyond the canopy
  const hullMat = sky.sunlit(0x7b848c, 1.5);
  const greeble = sky.sunlit(0x5c646b, 1.5);
  const hull = (w, h, d, x, y, z, m = hullMat) => put(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m), x, y, z);
  hull(15, 1.2, 6, 0, -0.3, -57);
  hull(11, 1.0, 6, 0, -0.5, -63);
  hull(6, 0.8, 5, 0, -0.7, -68);
  for (const [w, d, x, z] of [[2.2, 1.2, -4.2, -56.5], [1.2, 2.6, 3.8, -58.5], [3, 0.8, 0.5, -61.5], [1, 1, -2.4, -64]]) hull(w, 0.5, d, x, 0.5, z, greeble);
  for (const [x, z, h] of [[4.5, -60, 6], [-5.5, -63, 3.5]]) {
    put(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, h, 6), hullMat), x, h / 2, z);
    put(glow(0xff3020, 0.5, 2), x, h, z);
  }

  // -------------------------------------------------------- the airlock
  const hatchShape = new THREE.Shape();
  const hw = 0.75, hh = 1.15, cr = 0.28;
  hatchShape.moveTo(-hw + cr, -hh);
  hatchShape.lineTo(hw - cr, -hh); hatchShape.quadraticCurveTo(hw, -hh, hw, -hh + cr);
  hatchShape.lineTo(hw, hh - cr); hatchShape.quadraticCurveTo(hw, hh, hw - cr, hh);
  hatchShape.lineTo(-hw + cr, hh); hatchShape.quadraticCurveTo(-hw, hh, -hw, hh - cr);
  hatchShape.lineTo(-hw, -hh + cr); hatchShape.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
  const port = new THREE.Path();
  port.absarc(0, 0.5, 0.27, 0, Math.PI * 2, true);
  hatchShape.holes.push(port);
  const hatch = new THREE.Mesh(new THREE.ExtrudeGeometry(hatchShape, { depth: 0.12, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 }), K.std(0x59636a, 0.45, 0.8));
  put(hatch, SPOTS.hatch.x - 0.12, 1.15, SPOTS.hatch.z, -Math.PI / 2);
  hatch.castShadow = true;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.035, 8, 32), K.std(0x1c2024, 0.4, 0.9));
  put(ring, SPOTS.hatch.x - 0.17, 1.65, SPOTS.hatch.z, Math.PI / 2);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.025, 8, 24), K.std(0xb3261a, 0.5, 0.3));
  put(wheel, SPOTS.hatch.x - 0.22, 1.0, SPOTS.hatch.z, Math.PI / 2);
  const hazFloor = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 3), K.hazardMaterial(2, 5));
  hazFloor.rotation.x = -Math.PI / 2;
  hazFloor.position.set(7.8, 0.01, -37);
  hazFloor.receiveShadow = true;
  scene.add(hazFloor);
  const lockStatus = K.screen(K.screenTexture("warn", { title: "OUTER HATCH", big: "SEALED", small: "KESTREL // HARD DOCK", color: "#ffb347" }), 0.6);
  put(lockStatus, 8.47, 1.7, -35.6, -Math.PI / 2);
  addScreen(lockStatus, { battery: 0.55 });
  for (const x of [3.3, 4.5, 5.7]) stand("worn_metal_rack", x, -39.6, 0, { solid: false });
  stand("industrial_pastic_container", 3.3, -39.6, 0, { y: 0.42, size: 0.5 });
  stand("metal_toolbox", 4.5, -39.6, 0.2, { y: 0.42 });
  stand("plastic_crate_01", 5.7, -39.6, 0.1, { y: 0.42 });
  stand("utility_box_02", 3.4, -34.35, Math.PI, { solid: false });
  stand("utility_box_01", 4.6, -34.35, Math.PI, { solid: false });
  stand("barrel_03", 6, -34.5, 1, { solid: false });
  solid(2.7, 6.7, -40, -39.2);
  solid(2.9, 6.4, -34.8, -34);
  const airSign = K.stencilSign("AIRLOCK 2", 1.2, { sub: "KESTREL DOCKED" });
  put(airSign, 1.57, 2.86, -37, K.FACE.nx);
  const wayA = K.stencilSign("BRIDGE", 1.25, { arrow: "right" });
  put(wayA, -1.57, 1.95, -37, K.FACE.px);
  const wayB = K.stencilSign("ENGINE", 1.25, { arrow: "left", sub: "CARGO / MEDBAY" });
  put(wayB, -1.57, 1.45, -37, K.FACE.px);

  // ------------------------------------------------------------ the spine
  for (const [z, rot] of [[-34.5, Math.PI], [-39.5, 0], [-20, Math.PI], [-5, Math.PI]]) put(K.floorArrow(1.1), 0, 0.02, z, rot);
  for (const [name, x, y, z, rot, sub] of [["CREW", -1.57, 1.85, -26.6, K.FACE.px], ["CARGO", 1.57, 1.85, -21.4, K.FACE.nx, "BREAKER B"], ["CARGO", 1.57, 1.85, -8.4, K.FACE.nx, "BREAKER B"], ["MEDBAY", -1.57, 1.85, -0.6, K.FACE.px], ["ENGINEERING", 0, 3.0, 11.97, Math.PI, "BREAKER A"]]) {
    put(K.stencilSign(name, 1.2, { sub }), x, y, z, rot);
  }
  deckPlan(-1.57, 1.7, -33, K.FACE.px, [0, -33]);
  deckPlan(1.57, 1.7, 2.5, K.FACE.nx, [0, 2.5]);

  // ------------------------------------------------------------- crew deck
  for (const z of [-32.6, -29.8]) {
    for (const y of [0.45, 1.55]) {
      box(2.1, 0.12, 0.9, darkMetal, -9.9, y, z);
      box(1.95, 0.14, 0.8, K.std(0x5b6670, 0.9, 0), -9.9, y + 0.12, z);
    }
    box(0.06, 2, 0.06, metal, -8.85, 1, z - 0.42);
    box(0.06, 2, 0.06, metal, -8.85, 1, z + 0.42);
    solid(-11, -8.8, z - 0.48, z + 0.48);
  }
  stand("metal_office_desk", -6.2, -27.6, 0.1);
  stand("modified_thermos", -6.6, -27.5, 0, { y: 0.79 });
  stand("classic_laptop", -5.7, -27.6, 0.3, { y: 0.79, size: 0.45 });
  stand("plastic_monobloc_chair_01", -6.4, -26.5, 2.9, { tint: "#8a4a24" });
  // tipped over when the hull went, and never picked up
  const fallen = stand("plastic_monobloc_chair_01", -4.2, -29.4, 0.7, { tint: "#8a4a24" });
  fallen.rotation.x = Math.PI / 2;
  fallen.position.y = 0.3;
  for (const x of [-10.2, -8.9]) stand("drawer_cabinet", x, -22.35, Math.PI);
  stand("electric_stove", -7.4, -22.45, Math.PI);
  stand("vintage_microwave", -7.4, -22.4, Math.PI, { y: 0.86, size: 0.5 });
  stand("metal_trash_can", -3.2, -22.6, 0, { parts: ["metal_trash_can_rust", "can_rust_handle_left", "can_rust_handle_right"] });
  const logScreen = K.screen(K.screenTexture("text", { title: "PERSONAL LOG // DK2", lines: ["ENTRY 0412", "Hale sealed Orren's section.", "He logged it as a fault.", "I watched him do it."], size: 22, color: "#ffb347" }), 0.8);
  put(logScreen, SPOTS.log.x, 1.55, SPOTS.log.z);
  addScreen(logScreen, { battery: 0.35 });

  // ------------------------------------------------------------ cargo hold
  const conts = [
    ["#6b2b1f", "BBD-07", 10, 1.3, -25.5, 0],
    ["#24475a", "BBD-12", 10.4, 3.9, -25.3, 0.06],
    ["#7a5a1c", "MED", 9.2, 1.3, -16.4, -0.1],
    ["#3d4a34", "BBD-31", 12, 1.3, -10.2, 0.45],
    ["#4a4f55", null, 4.6, 1.3, -18.5, Math.PI / 2],
  ];
  conts.forEach(([c, label, x, y, z, rot], i) => {
    const k = K.container(c, label, 40 + i);
    put(k, x, y, z, rot);
    k.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
    if (y < 2) {
      const cs = Math.abs(Math.cos(rot)), sn = Math.abs(Math.sin(rot));
      const hx = 3 * cs + 1.2 * sn, hz = 3 * sn + 1.2 * cs;
      solid(x - hx, x + hx, z - hz, z + hz);
    }
  });
  stand("overhead_crane", 8.8, -17, 0, { y: 1.8, solid: false, parts: ["overhead_crane", "overhead_crane_winch"] });
  for (const [n, x, z, r] of [["barrel_03", 2.4, -14.2, 0], ["barrel_03", 2.5, -13.4, 1], ["portable_generator", 5.6, -13.2, 0.5], ["hand_truck", 6.6, -21.6, 0.9], ["industrial_storage_cart", 7.4, -13.2, 1.2], ["cardboard_box_01", 14.9, -20.2, 0.4], ["cardboard_box_01", 14.6, -19.4, 1.3], ["old_military_crate", 13.6, -21.6, 0.3], ["propane_tank", 15.3, -8.4, 0], ["plastic_crate_03", 9.6, -21.4, 0.2]]) stand(n, x, z, r);

  // --------------------------------------------------------------- medbay
  const pods = [[-0.5, true], [-3.6, false], [-6.5, false]].map(([z, mags]) => {
    const p = K.cryoPod();
    put(p, -11.05, 0, z, K.FACE.px);
    p.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    solid(-12, -10.2, z - 0.75, z + 0.75);
    if (!mags) { p.glowMat.color.setRGB(0.01, 0.03, 0.03); p.halo.visible = false; p.open(1); }
    return p;
  });
  const magsPod = pods[0];
  const podLight = new THREE.PointLight(0x2cf0d8, 2.5, 5, 1.8);
  podLight.position.set(-10, 1.4, -0.5);
  scene.add(podLight);
  const bed = K.medBed();
  put(bed, -9.4, 0, 1.8);
  solid(-9.9, -8.92, 0.75, 2.85);
  const vitals = K.screen(K.screenTexture("vitals", { color: "#6fe3ff" }), 0.9);
  put(vitals, -9.4, 1.85, 3.97, Math.PI);
  addScreen(vitals, { battery: 0.4 });
  for (const x of [-11, -9.7]) stand("steel_frame_shelves_02", x, -7.6, Math.PI / 2, { solid: false });
  stand("drawer_cabinet", -8.3, -7.7, 0, { solid: false });
  for (const [x, y] of [[-11, 0.95], [-9.7, 0.95], [-9.5, 0.5]]) stand("medical_box", x, -7.55, 0.3, { y });
  stand("metal_office_desk", -5, 3.4, Math.PI);
  stand("medical_box", -5.4, 3.3, 0.4, { y: 0.79 });
  stand("metal_stool_01", -7.7, 2.4, 0);
  solid(-11.6, -7.6, -8, -7.4);
  const cross = K.stencilSign("+ MEDBAY", 1.2, { color: "#ff6a5c", intensity: 0.7 });
  put(cross, -4.5, 2.5, -7.97);
  box(0.03, 1.8, 0.03, metal, -8.2, 0.9, 0.2);
  box(0.25, 0.32, 0.06, K.std(0x9fd8e8, 0.2, 0, { transparent: true, opacity: 0.6 }), -8.2, 1.7, 0.2);

  // ---------------------------------------------------------- engineering
  const reactorMat = surface("blue_metal_plate", { color: "#b9c4c8", metal: 0.35, rough: 0.9 });
  reactorMat.map.repeat.set(4, 2);
  const pipeMat = surface("rusty_metal_02", { color: "#c9a07c", metal: 0.4, rough: 0.9 }), tankMat = surface("green_metal_rust", { color: "#c7793a", metal: 0.3, rough: 0.8 });
  cyl(1.7, 5.5, reactorMat, 0, 2.75, 19, "y", 28).castShadow = true;
  for (const y of [0.3, 1.6, 3.2, 4.9]) cyl(1.82, 0.18, darkMetal, 0, y, 19, "y", 28);
  const coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.02, 0.04, 0.06), toneMapped: false });
  for (let a = 0; a < 6; a++) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 1.1), coreMat);
    const ang = (a / 6) * Math.PI * 2;
    w.position.set(Math.sin(ang) * 1.72, 2.4, 19 + Math.cos(ang) * 1.72);
    w.rotation.y = ang;
    scene.add(w);
  }
  solid(-1.9, 1.9, 17.1, 20.9);
  const ringFloor = new THREE.Mesh(new THREE.RingGeometry(1.9, 2.5, 40), K.hazardMaterial(10, 1));
  ringFloor.rotation.x = -Math.PI / 2;
  ringFloor.position.set(0, 0.01, 19);
  scene.add(ringFloor);
  for (const s of [-1, 1]) {
    cyl(0.35, 7, pipeMat, s * 4.6, 4.6, 19, "x", 14);
    for (const z of [14.5, 23.5]) {
      cyl(0.9, 3.4, tankMat, s * 7.8, 1.7, z, "y", 20).castShadow = true;
      solid(s * 7.8 - 0.95, s * 7.8 + 0.95, z - 0.95, z + 0.95);
    }
  }
  for (const [n, x, z, r] of [["tool_cart", -7.6, 21, 1.4], ["portable_welding_cart", 7.9, 17.8, -1.2], ["barrel_03", -8.3, 12.8, 0], ["metal_tool_chest", 3.4, 25.4, Math.PI], ["utility_box_02", -2.4, 25.7, Math.PI], ["utility_box_01", -1.2, 25.7, Math.PI], ["worn_metal_rack", -6.9, 25.6, Math.PI]]) stand(n, x, z, r);
  const scram = K.screen(K.screenTexture("warn", { title: "REACTOR", big: "SCRAM", small: "CORE COLD // MANUAL RESET", color: "#ff5a4e" }), 1.2);
  const engDesk = K.consoleDesk(2.4, [K.screenTexture("graph", { title: "BUS A", color: "#ffb347", seed: 4 })], { color: "#ffb347", seed: 5 });
  put(engDesk, -4.6, 0, 22.6, Math.PI);
  engDesk.screens.forEach((m) => addScreen(m, { room: "eng" }));
  solid(-5.9, -3.3, 22.2, 23.2);
  put(scram, -8.97, 2.6, 19, K.FACE.px);
  addScreen(scram, { room: "eng", battery: 0.6 });

  // ------------------------------------------------------------- breakers
  const breakers = {};
  for (const id of ["breakerA", "breakerB"]) {
    const s = SPOTS[id];
    const p = K.breakerPanel(id === "breakerA" ? "BREAKER A // ENGINE" : "BREAKER B // CARGO");
    put(p, s.x, 0, s.z, s.rot);
    p.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    const fwd = new THREE.Vector3(Math.sin(s.rot), 0, Math.cos(s.rot));
    breakers[id] = { panel: p, k: 0, at: new THREE.Vector3(s.x, 1.4, s.z).addScaledVector(fwd, 0.35), mark: new THREE.Vector3(s.x, 3.0, s.z).addScaledVector(fwd, 0.3) };
  }

  // ------------------------------------------------- clamp, air, pickings
  const clampBox = stand("utility_box_02", SPOTS.clamp.x, SPOTS.clamp.z + 0.1, Math.PI);
  const clampWheel = new THREE.Group();
  {
    const red = surface("green_metal_rust", { color: "#d8321e", metal: 0.3, rough: 0.7 });
    clampWheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.024, 10, 40), red));
    for (let i = 0; i < 3; i++) { const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.48, 8), red); spoke.rotation.z = (i * Math.PI) / 3; clampWheel.add(spoke); }
    clampWheel.add(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.22, 14).rotateX(Math.PI / 2).translate(0, 0, 0.08), metal));
    put(clampWheel, SPOTS.clamp.x, 0.85, SPOTS.clamp.z - clampBox.size.z / 2 - 0.04);
  }
  put(K.stencilSign("DOCK CLAMP", 1.0, { sub: "MANUAL RELEASE", color: "#ffd27a" }), SPOTS.clamp.x, 1.75, -6.03, Math.PI);
  const items = [];
  const racks = RACKS.map(([x, z, rot], i) => {
    const g = put(new THREE.Group(), x, 0, z, rot);
    for (const k of [-0.2, 0.2]) { const b = prop("propane_tank", { size: 0.72, tint: "#e8efe8" }); b.position.set(k, 0.55, 0.05); g.add(b); }
    for (const y of [0.52, 0.98]) { const bar = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.05, 0.42), metal); bar.position.set(0, y, 0.03); if (y > 0.6) bar.scale.z = 0.12, bar.position.z = 0.24; g.add(bar); }
    for (const k of [-0.42, 0.42]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.45, 0.05), metal); post.position.set(k, 0.72, -0.12); g.add(post); }
    const sign = K.stencilSign("AIR", 0.6, { color: "#8dffb8", intensity: 1 });
    sign.position.set(0, 1.5, 0);
    const lampMat = new THREE.MeshBasicMaterial({ toneMapped: false });
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.03, 0.03), lampMat);
    led.position.set(0, 1.28, 0.02);
    g.add(sign, led);
    const at = new THREE.Vector3(0, 1.0, 0.25).applyMatrix4(g.matrixWorld.compose(g.position, g.quaternion, g.scale));
    const id = `rack${i}`;
    items.push({ id, pos: at, label: "Refill the suit", when: () => !taken.has(id) && !state.air2, use() { taken.add(id); state.air = Math.min(game.loadout.air, state.air + game.loadout.air / 2); audio.sfx("air"); } });
    return { id, lampMat };
  });
  const loot = LOOT.map((l, i) => {
    const id = `loot${i}`;
    const o = l.charge ? prop("vintage_radio_transceiver", { parts: ["transceiver_speaker"], size: 0.2 }) : prop(["metal_toolbox", "cardboard_box_01", "metal_tool_chest"][i % 3], { size: 0.4 });
    if (l.charge) { o.clear(); o.add(new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.16, 6, 16).rotateZ(Math.PI / 2), surface("green_metal_rust", { color: "#4d6fb0", metal: 0.4 }))); o.children[0].position.y = 0.06; }
    put(o, l.x, 0, l.z, i);
    const tell = glow(l.charge ? 0x7cc4ff : 0xffb060, 0.5, 0.35);
    put(tell, l.x, 0.35, l.z);
    items.push({ id, pos: new THREE.Vector3(l.x, 0.3, l.z), label: l.charge ? "Take the shock charge" : "Take what's worth taking", range: 2.6, when: () => !taken.has(id), use() {
      taken.add(id);
      audio.sfx("pickup");
      if (l.charge) state.charges += l.charge;
      else game.run.salvage += l.salvage;
      ui.toast(l.charge ? `${l.say}. You have ${state.charges}` : `${l.say}. Salvage, ${l.salvage}`, 2.4);
    } });
    return { id, o, tell };
  });
  // the ones who didn't reach the boats
  for (const [x, z, rot, lean] of [[-7.4, -30.6, 0.8, 0], [13.4, -14, 2.2, 0], [-7.9, 24.2, -0.9, 0]]) {
    const suit = rawCraft("z2"), b = new THREE.Box3().setFromObject(suit), k = 1.85 / (b.max.y - b.min.y), hold = new THREE.Group();
    suit.scale.multiplyScalar(k);
    suit.position.set((-(b.min.x + b.max.x) / 2) * k, -((b.min.y + b.max.y) / 2) * k, -b.min.z * k);
    hold.add(suit);
    hold.rotation.x = -Math.PI / 2 + lean;
    put(new THREE.Group(), x, 0, z, rot).add(hold);
  }
  // doors with no power behind them: medbay and the bridge
  const shutters = [["x", -1.6, -2, 1.6, 2.3], ["z", -43, 0, 2.4, 2.6]].map(([axis, at, c, w, h]) => {
    const g = put(new THREE.Group(), axis === "x" ? at : c, 0, axis === "x" ? c : at, axis === "x" ? Math.PI / 2 : 0);
    const leaves = [-1, 1].map((k) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w / 2, h, 0.09), MAT.dark);
      m.position.set((k * w) / 4, h / 2, 0);
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.1, h, 0.1), jambMat);
      edge.position.x = -k * (w / 4 - 0.05);
      m.add(edge);
      g.add(m);
      return { m, k };
    });
    const wall = axis === "x" ? { minX: at - 0.1, maxX: at + 0.1, minZ: c - w / 2, maxZ: c + w / 2 } : { minX: c - w / 2, maxX: c + w / 2, minZ: at - 0.1, maxZ: at + 0.1 };
    return { leaves, w, wall, k: 0 };
  });
  const jets = JETS.map(([x, z, phase]) => {
    const stub = put(prop("modular_industrial_pipes_01", { parts: ["pipe05"] }), x, 0, z, phase);
    stub.position.y = 0.02;
    const puffs = Array.from({ length: 16 }, (_, i) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0x9aa4a6, transparent: true, depthWrite: false, opacity: 0 }));
      scene.add(s);
      return { s, at: i / 16, spin: R() * 6 };
    });
    return { x, z, phase, on: false, flow: 0, puffs };
  });

  // --------------------------------------------------------- loose debris
  const kinds = ["paper", "paper", "panel", "tool", "mug", "pad", "paper", "ring", "paper"];
  for (const room of ROOMS) {
    const area = (room.x[1] - room.x[0]) * (room.z[1] - room.z[0]);
    for (let i = 0; i < Math.min(26, area / 5); i++) {
      const kind = kinds[Math.floor(R() * kinds.length)];
      const piece = K.debrisPiece(kind, R);
      const x = room.x[0] + 0.5 + R() * (room.x[1] - room.x[0] - 1), z = room.z[0] + 0.5 + R() * (room.z[1] - room.z[0] - 1);
      const lay = kind === "paper" ? 0.006 : kind === "panel" ? 0.013 : kind === "helmet" ? 0.15 : kind === "crate" ? 0.18 : kind === "mug" ? 0.05 : 0.02;
      put(piece, x, lay, z, R() * 6);
      if (kind === "paper") piece.rotation.set(-Math.PI / 2, 0, R() * 6);
      if (kind === "mug" && R() < 0.5) { piece.rotation.z = Math.PI / 2; piece.position.y = 0.045; }
      if (kind === "tool") { piece.rotation.z = Math.PI / 2; piece.position.y = 0.02; }
      piece.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
    }
  }

  // ----------------------------------------------------- cables + sparks
  const sparks = createParticles(scene, { max: 1500, drag: 1.2, gravity: [0, -7, 0] });
  const sparkLight = new THREE.PointLight(0xffa040, 0, 7, 1.6);
  scene.add(sparkLight);
  const cables = [[0.8, 3.2, -26, 1.1], [-0.6, 3.2, -8, 1.3], [4.4, 4.2, -46.4, 1.5], [11.5, 6.5, -20, 2.4], [3.2, 5.5, 16, 1.9], [-5, 3, -30.5, 0.9]].map(([x, y, z, len], i) => {
    const c = K.hangingCable(len, i + 3);
    put(c, x, y, z);
    return { tip: new THREE.Vector3(x, y, z).add(c.tip), next: 0.5 + R() * 3 };
  });
  const sv = new THREE.Vector3();

  // every opaque lit surface takes part in the suit-light and sun shadows
  scene.traverse((o) => {
    if (o.isMesh && o.material.isMeshStandardMaterial && !o.material.transparent) o.castShadow = o.receiveShadow = true;
  });

  // ----------------------------------------------------------------- Mags
  const magsSeated = person("mags", { act: "sit", seed: 7 });
  put(magsSeated, SPOTS.magsSeat.x, 0.2, SPOTS.magsSeat.z, K.FACE.px);
  const magsStand = person("mags", { act: "stand", seed: 7 });
  scene.add(magsStand);
  const magsHead = new THREE.Vector3(SPOTS.magsSeat.x + 0.1, 1.35, SPOTS.magsSeat.z);
  const trail = [];

  // -------------------------------------------------------------- markers
  const markers = [0, 1].map(() => {
    const m = objectiveMarker();
    m.traverse((o) => { if (o.material) { o.material.depthTest = false; o.renderOrder = 10; } });
    scene.add(m);
    return m;
  });
  let target = null;

  // ---------------------------------------------------------------- walker
  const walker = createWalker(ctx, camera, { walls, speed: 3.2 });
  const recorderAt = new THREE.Vector3(SPOTS.recorder.x, 1.1, SPOTS.recorder.z);
  const hatchAt = new THREE.Vector3(SPOTS.hatch.x - 0.3, 1.3, SPOTS.hatch.z);
  const panel = createPanelUi(ui, input, audio);
  const openPanel = (id) => () => panel.show(id, {
    done() { breakers[id].bang = 1; story.emit(`use:${id}`); },
    trip() { sparks.burst(breakers[id].at, 40, 3.5, "#ffd9a0", 0.6, 0.04, 3); sparkLight.position.copy(breakers[id].at); sparkLight.intensity = 12; for (const c of cutters) c.hear(breakers[id].at, 14); },
  });
  walker.setItems([...items,
    { id: "breakerA", pos: breakers.breakerA.at, use: openPanel("breakerA"), label: "Open breaker box A", when: () => !flags.breakerA },
    { id: "breakerB", pos: breakers.breakerB.at, use: openPanel("breakerB"), label: "Open breaker box B", when: () => !flags.breakerB },
    { id: "mags", pos: magsHead, ev: "talk:mags", label: "Talk to the survivor", range: 2.8, when: () => state.power && !flags.mags },
    { id: "recorder", pos: recorderAt, ev: "use:recorder", label: "Pull the flight recorder", when: () => flags.mags && !flags.recorder },
    { id: "clamp", pos: new THREE.Vector3(SPOTS.clamp.x, 0.95, SPOTS.clamp.z - 0.3), ev: "use:clamp", label: "Release the docking clamp", when: () => flags.recorder && !flags.clamp },
    { id: "airlock", pos: hatchAt, ev: "use:airlock", label: "Cycle the airlock", range: 2.8, when: () => !!flags.clamp },
    { id: "log", pos: new THREE.Vector3(SPOTS.log.x, 1.55, SPOTS.log.z), ev: "use:log", label: "Read the personal log" },
  ]);

  // ----------------------------------------------------------------- state
  // powerT: seconds since both breakers closed (99 when jumped in, so the
  // stutter-on has already played out)
  const state = { power: false, powerT: 0, alert: false, magsMode: "pod", podT: 0, t: 0, air: 150, charges: 1, suit: 100, hurtT: 9, left: 0, dead: false, low: 0 };
  // what has been picked up, and what had been at the last checkpoint
  const taken = new Set();
  let kept = { taken: [], charges: 1 };

  // Free floor on a 1.4 m grid, plus both sides of every door.
  const free = (x, z) => roomAt(x, z) && !walls.some((w) => x > w.minX - 0.45 && x < w.maxX + 0.45 && z > w.minZ - 0.45 && z < w.maxZ + 0.45);
  const spots = [];
  for (const r of ROOMS) for (let x = r.x[0] + 0.7; x < r.x[1]; x += r.id === "spine" ? 0.9 : 1.4) for (let z = r.z[0] + 0.7; z < r.z[1]; z += 1.4) if (free(x, z)) spots.push([x, z]);
  for (const o of OPENINGS) if (o.door) for (const k of [-0.9, 0, 0.9]) spots.push(o.axis === "x" ? [o.at + k, o.c] : [o.c, o.at + k]);
  const nodes = buildGraph(spots, walls, 0.36, 2.2);
  const cutters = [0, 1].map(() => createCutter({
    scene, walls, nodes, rng: R, sparks, audio,
    player: { get pos() { return walker.pos; }, get lamp() { return lampOn; }, get crouched() { return walker.crouched; } },
    on: {
      seen() { game.run.stats.seen++; },
      hit(amount, from) { hurt(amount, "cutter"); walker.shove((walker.pos.x - from.x) * 5, (walker.pos.z - from.z) * 5); },
    },
  }));
  for (const c of cutters) c.show(false);

  function hurt(amount, cause) {
    if (state.dead || !game.playing) return;
    const n = amount * game.rules.damage;
    state.suit -= n;
    state.hurtT = 0;
    if (cause === "cutter") audio.sfx("hit");
    if (state.suit <= 0) die(cause);
  }
  function die(cause) {
    if (state.dead || !game.playing) return;
    state.dead = true;
    walker.frozen = true;
    panel.close();
    game.fail(...DEATHS[cause]);
  }

  function sync(instant) {
    for (const [id, b] of Object.entries(breakers)) {
      if (flags[id] && !b.closed && !instant) audio.sfx("breaker");
      b.closed = !!flags[id];
      if (instant) b.k = b.closed ? 1 : 0;
    }
    const power = !!(flags.breakerA && flags.breakerB);
    if (power && !state.power) { state.power = true; state.powerT = instant ? 99 : 0; }
    if (flags.recorder && !state.alert) {
      state.alert = true;
      if (!instant) audio.sfx("alarm");
    }
    if (flags.recorder) recorder.visible = false;
    const mode = !state.power ? "pod" : flags.mags ? "follow" : "seated";
    if (mode !== state.magsMode) {
      if (mode === "follow") {
        trail.length = 0;
        if (instant || state.magsMode === "pod") {
          // jumped in (or she was never seen seated): at the player's left shoulder
          const y = walker.yaw;
          magsStand.position.set(walker.pos.x - Math.sin(y) * 2.2 - Math.cos(y) * 1.1, 0, walker.pos.z - Math.cos(y) * 2.2 + Math.sin(y) * 1.1);
          if (!roomAt(magsStand.position.x, magsStand.position.z)) magsStand.position.set(walker.pos.x, 0, walker.pos.z);
        } else magsStand.position.set(SPOTS.magsSeat.x + 0.8, 0, SPOTS.magsSeat.z);
        magsStand.rotation.y = walker.yaw + Math.PI;
      }
      state.magsMode = mode;
    }
    if (instant) state.podT = state.power ? 99 : 0;
    magsSeated.visible = mode === "seated";
    magsStand.visible = mode === "follow";
  }

  const el = {};
  let frame = 0;
  function hud() {
    ui.hud.innerHTML = `<div class="hurt"></div><div class="dimair"></div><div class="seen"><s></s></div><div class="timer" hidden></div>
      <div class="foot"><div>Air<span data-air></span><i><s data-airbar></s></i></div><div>Suit<span data-suit></span><i><s data-suitbar></s></i></div><div data-chargerow>Shock charges<span data-charge></span></div></div>`;
    for (const [k, q] of Object.entries({ hurt: ".hurt", dim: ".dimair", seen: ".seen", seenBar: ".seen s", timer: ".timer", air: "[data-air]", airBar: "[data-airbar]", suit: "[data-suit]", suitBar: "[data-suitbar]", charge: "[data-charge]", chargeRow: "[data-chargerow]" })) el[k] = ui.hud.querySelector(q);
  }
  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  const set = (n, k, v) => { if (n[k] !== v) n[k] = v; };
  function updateHud() {
    const max = game.loadout.air, a = Math.max(0, state.air);
    set(el.air, "textContent", state.breathing ? "Holding" : clock(a));
    el.airBar.style.width = `${(100 * a) / max}%`;
    el.airBar.style.setProperty("--c", a < 30 ? "var(--red)" : "var(--paper)");
    set(el.suit, "textContent", `${Math.max(0, Math.round(state.suit))}%`);
    el.suitBar.style.width = `${Math.max(0, state.suit)}%`;
    el.suitBar.style.setProperty("--c", state.suit < 50 ? "var(--red)" : "var(--paper)");
    set(el.charge, "textContent", `${state.charges}`);
    set(el.chargeRow, "hidden", !flags.breakerA || !flags.breakerB);
    el.hurt.style.opacity = Math.max(0, 0.9 - state.hurtT * 1.2) + (state.suit < 50 ? 0.25 : 0);
    el.dim.style.opacity = a < 25 ? (1 - a / 25) * 0.95 : 0;
    const seen = Math.max(0, ...cutters.map((c) => (c.active && c.state !== "stunned" ? c.aware : 0)));
    el.seen.style.opacity = seen > 0.03 ? 1 : 0;
    el.seenBar.style.width = `${seen * 100}%`;
    set(el.timer, "hidden", !state.left);
    if (state.left) set(el.timer, "textContent", clock(Math.ceil(state.left)));
  }

  // Air, steam, the clock and the drones: everything that wants you dead.
  function survive(dt) {
    if (state.dead || !game.playing) return;
    const room = roomAt(walker.pos.x, walker.pos.z), calm = ui.talking;
    state.hurtT += dt;
    if (state.hurtT > 5) state.suit = Math.min(100, state.suit + dt * 6);
    const holed = room?.id === "crew";
    state.breathing = state.power && !holed && !flags.clamp;
    if (state.breathing) state.air = Math.min(game.loadout.air, state.air + dt * 1.5);
    else if (!calm) state.air -= dt * game.rules.air * (holed ? 4 : flags.clamp ? 1.6 : 1);
    if (holed && !state.warned) { state.warned = true; ui.toast("Hull breach. Air is going four times as fast", 3); }
    if (state.air < 30 && !state.breathing && (state.low -= dt) <= 0) { state.low = Math.max(1, state.air / 8); audio.sfx("lock"); }
    if (state.air <= 0) { die("air"); return; }
    if (state.left && !calm && (state.left -= dt) <= 0) { state.left = 0; die("time"); return; }

    for (const j of jets) {
      const k = (state.t + j.phase * 1.7) % 4.2, on = k < 1.9;
      if (on && !j.on && Math.hypot(j.x - walker.pos.x, j.z - walker.pos.z) < 12) audio.sfx("steam");
      j.on = on;
      if (!on) continue;
      if (Math.hypot(j.x - walker.pos.x, j.z - walker.pos.z) < 1.05) hurt(dt * 55, "steam");
    }

    let near = 0;
    for (const c of cutters) {
      if (!c.active) continue;
      if (!calm && !panel.open) { c.hear(walker.pos, walker.noise); }
      if (!calm) c.update(dt);
      near = Math.max(near, c.state === "stunned" ? 0 : c.near);
    }
    audio.set("cutter", near);
    audio.set("threat", cutters.some((c) => c.active && c.state === "chase") ? 1 : 0);
    if (input.hit("Mouse0") && state.power && !panel.open && !calm) shock();
  }
  function shock() {
    if (!state.charges) { ui.toast("No charges left"); return; }
    const hit = cutters.filter((c) => c.active && c.state !== "stunned").map((c) => [c, c.pos.distanceTo(walker.pos)]).sort((a, b) => a[1] - b[1])[0];
    if (!hit || hit[1] > 6) { ui.toast("Nothing close enough"); return; }
    state.charges--;
    hit[0].shock();
  }

  // ------------------------------------------------------------------ loop
  const tmp = new THREE.Vector3(), camFwd = new THREE.Vector3(), right = new THREE.Vector3();
  const updateBeacons = (level, dt) => {
    for (const b of beacons) { b.setLevel(level); b.rot.rotation.y += dt * 3; }
    const near = beacons.map((b) => [b, b.position.distanceTo(walker.pos)]).sort((a, b) => a[1] - b[1]);
    beaconLights.forEach((l, i) => {
      const [b, d] = near[i];
      const ang = b.rot.rotation.y;
      l.position.copy(b.position).y -= 0.1;
      l.target.position.set(b.position.x + Math.cos(ang) * 3, b.position.y - 1.2, b.position.z - Math.sin(ang) * 3);
      l.intensity = 18 * level * Math.max(0, 1 - d / 16);
    });
  };

  function update(dt) {
    const t = (state.t += dt);
    sync(false);
    walker.frozen = panel.open || state.dead;
    panel.update();
    walker.update(dt);
    survive(dt);
    for (const j of jets) {
      j.flow += ((j.on ? 1 : 0) - j.flow) * Math.min(1, dt * 6);
      for (const p of j.puffs) {
        if ((p.at += dt * 1.5) > 1) p.at -= 1;
        const a = p.at, sway = Math.sin(p.spin + a * 4) * a * 0.5;
        p.s.position.set(j.x + sway, 0.3 + a * 3.4, j.z + Math.cos(p.spin + a * 3) * a * 0.5);
        p.s.scale.setScalar(0.35 + a * 2.3);
        p.s.material.opacity = j.flow * (1 - a) * Math.min(1, a * 8) * 0.34;
        p.s.visible = j.flow > 0.02;
      }
    }
    for (const r of racks) r.lampMat.color.set(taken.has(r.id) ? "#2a0a06" : "#8dffb8");
    for (const l of loot) l.o.visible = l.tell.visible = !taken.has(l.id);
    for (const d of shutters) {
      const want = state.power && state.powerT > 1.5 ? 1 : 0;
      if (want && d.k === 0) audio.sfx("door");
      d.k += (want - d.k) * Math.min(1, dt * 3);
      if (Math.abs(want - d.k) < 0.002) d.k = want;
      for (const { m, k } of d.leaves) m.position.x = k * (d.w / 4 + d.k * (d.w / 2 - 0.12));
      const at = walls.indexOf(d.wall);
      if (want && at >= 0) walls.splice(at, 1);
      if (!want && at < 0) walls.push(d.wall);
    }
    clampWheel.rotation.z += (flags.clamp ? 1 : 0) * dt * Math.max(0, 6 - (state.clampT = (state.clampT || 0) + (flags.clamp ? dt : 0)) * 4);

    if (state.power) state.powerT += dt;
    const powerLvl = state.power ? Math.min(1, state.powerT / 3) : 0;
    const alertPulse = state.alert ? 0.55 + 0.45 * Math.max(0, Math.sin(t * 4.2)) : 1;

    // breakers throw over a quarter second
    for (const [id, b] of Object.entries(breakers)) {
      const want = flags[id] ? 1 : 0;
      b.k += Math.sign(want - b.k) * Math.min(Math.abs(want - b.k), dt * 4);
      b.panel.set(b.k);
    }

    for (const f of fixtures) {
      const k = state.power ? stutter(state.powerT - f.cue, f.seed) * alertPulse : (f.battery || 0) * (0.85 + 0.15 * Math.sin(t * 9 + f.seed * 5));
      if (f.light) f.light.intensity = f.base * k;
      else f.strip.material.color.copy(f.color).multiplyScalar(k);
    }
    for (const s of screens) {
      const k = state.power ? stutter(state.powerT - 1 - s.cue, s.seed) : 0;
      s.mesh.material.color.setScalar(Math.max(k, s.battery * (0.85 + 0.15 * Math.sin(t * 3 + s.seed))));
    }
    for (const m of lamps.values()) m.color.copy(m.userData.lit ??= m.color.clone()).multiplyScalar(0.08 + 0.92 * powerLvl);
    scene.environmentIntensity = 0.02 + powerLvl * 0.09;
    scene.fog.density = 0.045 - powerLvl * 0.02;
    coreMat.color.setRGB(0.02 + powerLvl * 0.1, 0.04 + powerLvl * 0.5, 0.06 + powerLvl * 1.4);

    updateBeacons(state.power && !state.alert ? Math.max(0, 1 - state.powerT / 2) : 1, dt);

    // cryo pod: battery glow until power, then it cycles open
    const pod = Math.min(1, Math.max(0, (state.podT - 2.5) / 2.5));
    if (state.power) state.podT += dt;
    magsPod.open(pod);
    const beat = 0.75 + 0.25 * Math.pow(Math.max(0, Math.sin(t * 5.4)), 8);
    magsPod.glowMat.color.setRGB(0.05 * beat, 0.75 * beat, 0.65 * beat);
    podLight.intensity = 2.5 * beat;

    // suit light
    if (!panel.open && input.hit("KeyF")) { lampOn = !lampOn; audio.sfx("blip"); }
    const lampWant = lampOn ? (state.power ? 0.3 : 1) : 0;
    lamp += (lampWant - lamp) * (1 - Math.exp(-dt * 8));
    camera.getWorldDirection(camFwd);
    aim.lerp(camFwd, 1 - Math.exp(-dt * 14)).normalize();
    right.crossVectors(camFwd, camera.up).normalize();
    flash.position.copy(camera.position).addScaledVector(right, 0.22).y -= 0.22;
    flash.target.position.copy(flash.position).addScaledVector(aim, 6);
    const reach = rayReach(camera.position, aim);
    flash.intensity = 75 * lamp * Math.min(1, Math.max(0.08, (reach / 2.4) ** 2));
    dust.uniforms.uTime.value = t;
    dust.uniforms.uCam.value.copy(camera.position);
    dust.uniforms.uBeam.value = lamp;
    dust.uniforms.uAmb.value = powerLvl * 0.5;
    tmp.copy(aim).transformDirection(camera.matrixWorldInverse);
    dust.uniforms.uAxis.value.copy(tmp);

    // sparks
    sparkLight.intensity *= Math.exp(-dt * 18);
    for (const c of cables) {
      if ((c.next -= dt) > 0) continue;
      c.next = 1.2 + R() * 4.5;
      const n = 14 + Math.floor(R() * 26);
      for (let i = 0; i < n; i++) {
        sv.set((R() - 0.5) * 2.4, -R() * 1.2 + 0.4, (R() - 0.5) * 2.4);
        sparks.emit(c.tip, sv, R() < 0.3 ? 0xffe6a0 : 0xff9a3a, 0.035 + R() * 0.03, 0.5 + R() * 0.7, 3);
      }
      sparkLight.position.copy(c.tip);
      sparkLight.intensity = 9;
      if (c.tip.distanceTo(walker.pos) < 9) audio.sfx("spark");
    }
    sparks.update(dt);

    // Mags
    magsSeated.talking = magsStand.talking = ui.speaker === "mags";
    magsSeated.tick(t);
    if (state.magsMode === "follow") followMags(dt, t);

    // markers
    const marks = [];
    if (target === "breakers") for (const [id, b] of Object.entries(breakers)) { if (!flags[id]) marks.push(b.mark); }
    if (target === "mags" && state.power && !flags.mags) marks.push(magsHead.clone().setY(2.1));
    if (target === "recorder" && !flags.recorder) marks.push(recorderAt.clone().setY(1.55));
    if (target === "clamp") marks.push(tmp.set(SPOTS.clamp.x, 1.45, SPOTS.clamp.z - 0.35).clone());
    if (target === "airlock") marks.push(hatchAt.clone().setY(2.55));
    markers.forEach((m, i) => {
      m.visible = !!marks[i];
      if (marks[i]) { m.position.copy(marks[i]); m.tick(t + i); }
    });

    sky.tick(t);
    if (frame++ % 6 === 0) for (const s of sunlight) s.shadow.needsUpdate = true;
    rled.material.color.setRGB(Math.sin(t * 6) > 0 ? 3 : 0.2, 0.5, 0.1);
    updateHud();
  }

  // Distance along the beam to the first wall, floor or ceiling, so the suit
  // lamp dims instead of blowing out when it is pressed against a surface.
  function rayReach(o, d) {
    const room = roomAt(o.x, o.z);
    let best = 30;
    if (d.y < -1e-3) best = Math.min(best, -o.y / d.y);
    if (d.y > 1e-3 && room) best = Math.min(best, (room.h - o.y) / d.y);
    for (const w of walls) {
      let t0 = 0, t1 = best;
      for (const [p, dd, lo, hi] of [[o.x, d.x, w.minX, w.maxX], [o.z, d.z, w.minZ, w.maxZ]]) {
        if (Math.abs(dd) < 1e-6) { if (p < lo || p > hi) { t0 = 1; t1 = 0; } continue; }
        let a = (lo - p) / dd, b = (hi - p) / dd;
        if (a > b) [a, b] = [b, a];
        t0 = Math.max(t0, a);
        t1 = Math.min(t1, b);
      }
      if (t0 <= t1 && t0 > 0) best = t0;
    }
    const mags = magsStand.visible ? magsStand : magsSeated.visible ? magsSeated : null;
    if (mags) {
      const dx = mags.position.x - o.x, dz = mags.position.z - o.z;
      const h = Math.hypot(d.x, d.z) || 1;
      const along = (dx * d.x + dz * d.z) / h;
      const miss = Math.abs(dx * d.z - dz * d.x) / h;
      const t = (along - 0.3) / h;
      if (miss < 0.35 && t > 0 && t < best && o.y + d.y * t < 1.8) best = t;
    }
    return best;
  }

  function followMags(dt, t) {
    const p = walker.pos;
    const last = trail[trail.length - 1];
    if (!last || last.distanceToSquared(p) > 0.12) trail.push(p.clone());
    if (trail.length > 3000) trail.shift();
    const m = magsStand.position;
    const gap = Math.hypot(p.x - m.x, p.z - m.z);
    while (trail.length > 1 && Math.hypot(trail[0].x - m.x, trail[0].z - m.z) < 0.35) trail.shift();
    if (gap > 1.7 && trail.length) {
      const to = trail[0];
      const dx = to.x - m.x, dz = to.z - m.z, d = Math.hypot(dx, dz) || 1;
      const sp = Math.min(gap > 6 ? 5 : 3.1, d / dt);
      m.x += (dx / d) * sp * dt;
      m.z += (dz / d) * sp * dt;
      magsStand.face(tmp.set(m.x + dx, 0, m.z + dz));
    } else magsStand.face(p);
    magsStand.tick(t);
  }

  return {
    scene,
    camera,
    walker,
    look: { bloom: [0.45, 0.5, 0.9], exposure: 1.1 },
    debug: { state, cutters, breakers, taken, spots: SPOTS, nodes, panel },
    enter(spawn) {
      const s = SPAWNS[spawn] || SPAWNS.airlock;
      walker.place(s, s.yaw);
      walker.frozen = false;
      panel.close();
      // a fresh visit to the wreck forgets what an earlier one carried off
      if (!flags.breakerA && !flags.breakerB) kept = { taken: [], charges: 1 };
      taken.clear();
      for (const id of kept.taken) taken.add(id);
      Object.assign(state, { charges: kept.charges, air: game.loadout.air, suit: 100, hurtT: 9, left: 0, dead: false, low: 0, warned: false, clampT: flags.clamp ? 9 : 0 });
      sparks.clear?.();
      for (const c of cutters) c.show(false);
      camera.position.set(s.x, 1.62, s.z);
      camera.rotation.set(0, s.yaw, 0, "YXZ");
      camera.updateMatrixWorld();
      camera.getWorldDirection(aim);
      state.power = false;
      state.alert = false;
      state.magsMode = "pod";
      sync(true);
      lampOn = true;
      lamp = state.power ? 0.3 : 1;
      hud();
      ui.reticle(true);
    },
    exit() {
      panel.close();
      ui.reticle(false);
      ui.prompt(null);
      audio.set("cutter", 0);
      audio.set("threat", 0);
    },
    update,
    onBeat(beat, id) {
      target = beat.target || null;
      sync(false);
      kept = { taken: [...taken], charges: state.charges };
      const [one, two] = cutters, far = (a, b) => (walker.pos.distanceTo(tmp.set(a[0], 0, a[1])) > walker.pos.distanceTo(tmp.set(b[0], 0, b[1])) ? a : b);
      if (id === "power") for (const c of cutters) c.show(false);
      else if (!one.active) one.place(...far([0, -40.5], [0, 14]));
      if (id === "escape") {
        state.left = 60 * game.rules.cadence;
        two.place(0, -41);
        two.chaseFrom({ x: 0, z: -24 });
      } else two.show(false);
    },
  };
}
