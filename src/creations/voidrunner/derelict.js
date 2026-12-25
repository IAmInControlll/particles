import * as THREE from "three";
import { panelTextures, lightStrip, glow, environment, crewFigure, objectiveMarker, rng } from "./kit.js";
import { createParticles } from "./fx.js";
import { createWalker } from "./walker.js";
import * as K from "./derelict-kit.js";

// The Blackbird, deck 2: a dead carrier the player boards from the Kestrel.
//
// One table drives the whole deck: ROOMS (extent, ceiling height, wall
// finish, light positions) and OPENINGS (doors and windows cut into the
// shared wall lines). Walls, floors, ceilings, collision, the deck-plan
// screens and the HUD room readout are all derived from it.
//
// State is derived from story.flags every frame, so jumping straight to a
// beat (?beat=recorder) and playing into it land on the same deck.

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
  spawn: { x: 6.4, z: -37, yaw: Math.PI / 2 },
  breakerA: { x: 5, z: 26, rot: Math.PI },
  breakerB: { x: 7, z: -6, rot: Math.PI },
  magsSeat: { x: -9.05, z: 1.6 },
  recorder: { x: 1.4, z: -50.3 },
  hatch: { x: 8.5, z: -37 },
  log: { x: -6.3, z: -33.95 },
};

const roomAt = (x, z) => ROOMS.find((r) => x >= r.x[0] && x <= r.x[1] && z >= r.z[0] && z <= r.z[1]);

// on/off stutter of a fluorescent tube warming up; t is seconds since its cue
function stutter(t, seed) {
  if (t <= 0) return 0;
  if (t > 1.1) return 1;
  return Math.sin(t * 57 + seed * 13) + Math.sin(t * 21 + seed * 7) > 0.9 - t * 1.6 ? 0.95 : 0.03;
}

export function createDerelict(ctx) {
  const { renderer, input, ui, story, audio } = ctx;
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
  const finish = {
    hull: panelTextures({ base: "#4b535a", seam: "#1b1f23", cells: 5, seed: 21 }),
    dark: panelTextures({ base: "#2f363d", seam: "#12161a", cells: 6, seed: 22 }),
    med: panelTextures({ base: "#9aa6aa", seam: "#3a4246", cells: 4, seed: 23 }),
    deck: panelTextures({ base: "#3b4045", seam: "#15181b", cells: 3, seed: 24, stripes: true }),
    ceil: panelTextures({ base: "#262b30", seam: "#0e1114", cells: 6, seed: 25 }),
  };
  const surf = (f, metal = 0.55) => new THREE.MeshStandardMaterial({ map: f.map, roughnessMap: f.rough, roughness: 0.92, metalness: metal });
  const MAT = {
    hull: surf(finish.hull, 0.35), dark: surf(finish.dark, 0.45), med: surf(finish.med, 0.15),
    deck: surf(finish.deck, 0.45), ceil: surf(finish.ceil, 0.35),
  };
  const metal = K.std(0x3a4249, 0.5, 0.8);
  const darkMetal = K.std(0x1c2024, 0.6, 0.7);

  // ---------------------------------------------------------------- shell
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
      for (const o of holes) {
        const u0 = o.c - o.w / 2, u1 = o.c + o.w / 2;
        rect(u, u0, 0, h);
        rect(u0, u1, 0, o.y0);
        rect(u0, u1, o.y1, h);
        u = u1;
        if (o.door) { block(cu, u0); cu = u1; }
      }
      rect(u, s.span[1], 0, h);
      block(cu, s.span[1]);
    }
  }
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
  const put = (o, x, y, z, rot = 0, parent = scene) => { o.position.set(x, y, z); o.rotation.y = rot; parent.add(o); return o; };
  const box = (w, h, d, mat, x, y, z, rot = 0) => put(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat), x, y, z, rot);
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
    if (o.door) {
      for (const s of [-1, 1]) along(o.c + s * (o.w / 2 + 0.09), o.y1 / 2, 0, 0.18, o.y1, 0.46, jambMat);
      along(o.c, o.y1 + 0.11, 0, o.w + 0.36, 0.22, 0.46, darkMetal);
    } else {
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
  const flash = new THREE.SpotLight(0xfff0dc, 0, 30, 0.46, 0.55, 1.5);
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
    const bez = box(1.62, 1.04, 0.05, darkMetal, x, y, z);
    bez.rotation.y = rot;
    bez.translateZ(-0.03);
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
  for (const z of [-39.6, -34.4]) for (const x of [3.2, 4.2, 5.2, 6.2]) {
    const locker = box(0.9, 2.1, 0.5, K.std(0x3e474e, 0.6, 0.6), x, 1.05, z + (z < -37 ? 0.15 : -0.15));
    locker.castShadow = locker.receiveShadow = true;
  }
  solid(2.7, 6.7, -40, -39.1);
  solid(2.7, 6.7, -34.9, -34);
  const airSign = K.stencilSign("AIRLOCK 2", 1.2, { sub: "KESTREL DOCKED" });
  put(airSign, 1.57, 2.86, -37, K.FACE.nx);
  const wayA = K.stencilSign("BRIDGE", 1.25, { arrow: "right" });
  put(wayA, -1.57, 1.95, -37, K.FACE.px);
  const wayB = K.stencilSign("ENGINE", 1.25, { arrow: "left", sub: "CARGO / MEDBAY" });
  put(wayB, -1.57, 1.45, -37, K.FACE.px);

  // ------------------------------------------------------------ the spine
  for (let z = -41.5; z < 11; z += 3.5) {
    if (doorZ.some((d) => Math.abs(d - z) < 1.7)) continue;
    for (const s of [-1, 1]) {
      box(0.22, 3.2, 0.34, metal, s * 1.48, 1.6, z).castShadow = true;
      solid(s * 1.6 - 0.15, s * 1.37, z - 0.17, z + 0.17);
    }
    box(3.2, 0.26, 0.34, metal, 0, 3.07, z);
  }
  for (const [x, r] of [[-1.22, 0.09], [1.22, 0.06], [-0.95, 0.05]]) cyl(r, 55, K.std(0x5b4a3a, 0.55, 0.7), x, 2.9 - r, -15.5, "z", 10).castShadow = true;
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
  box(1.6, 0.06, 0.9, metal, -6.2, 0.76, -27.6);
  box(0.12, 0.74, 0.12, darkMetal, -6.2, 0.37, -27.6);
  solid(-7, -5.4, -28.05, -27.15);
  for (const x of [-10.4, -9.6, -8.8, -8]) box(0.75, 2.1, 0.45, K.std(0x47525a, 0.6, 0.55), x, 1.05, -22.25).castShadow = true;
  solid(-10.8, -7.6, -22.5, -22);
  const logScreen = K.screen(K.screenTexture("text", { title: "PERSONAL LOG // DK2", lines: ["ENTRY 0412", "Hale sealed Orren's section.", "He logged it as a fault.", "I watched him do it."], size: 22, color: "#ffb347" }), 0.8);
  put(logScreen, SPOTS.log.x, 1.55, SPOTS.log.z);
  addScreen(logScreen, { battery: 0.35 });
  box(0.9, 0.62, 0.05, darkMetal, SPOTS.log.x, 1.55, -34);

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
  box(14.4, 0.4, 0.5, K.std(0xa8861c, 0.55, 0.6), 8.8, 6.1, -17);
  box(0.6, 0.5, 0.8, darkMetal, 7, 5.7, -17);
  const hook = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 2.2, 6), darkMetal);
  put(hook, 7, 4.35, -17);
  for (const z of [-27.5, -6.5]) box(14.4, 0.18, 0.4, metal, 8.8, 0.09, z);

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
  for (const x of [-11, -9.6, -8.2]) box(1.2, 1.9, 0.5, K.std(0xc9d2d4, 0.5, 0.2), x, 0.95, -7.7);
  solid(-11.6, -7.6, -8, -7.4);
  const cross = K.stencilSign("+ MEDBAY", 1.2, { color: "#ff6a5c", intensity: 0.7 });
  put(cross, -4.5, 2.5, -7.97);
  box(0.03, 1.8, 0.03, metal, -8.2, 0.9, 0.2);
  box(0.25, 0.32, 0.06, K.std(0x9fd8e8, 0.2, 0, { transparent: true, opacity: 0.6 }), -8.2, 1.7, 0.2);

  // ---------------------------------------------------------- engineering
  const reactorMat = K.std(0x434c53, 0.45, 0.85);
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
    cyl(0.35, 7, K.std(0x6b5236, 0.5, 0.7), s * 4.6, 4.6, 19, "x", 14);
    for (const z of [14.5, 23.5]) {
      cyl(0.9, 3.4, K.std(0x3a464c, 0.5, 0.8), s * 7.8, 1.7, z, "y", 20).castShadow = true;
      solid(s * 7.8 - 0.95, s * 7.8 + 0.95, z - 0.95, z + 0.95);
    }
  }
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

  // --------------------------------------------------------- loose debris
  const kinds = ["paper", "paper", "panel", "tool", "mug", "pad", "helmet", "crate", "ring", "paper"];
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
  const magsLook = { suit: "#3f4a57", accent: "#a8503a", visor: "#ff9a7a", seed: 7 };
  const magsSeated = crewFigure({ ...magsLook, seated: true });
  magsSeated.add(K.seatedLegs(magsLook.suit));
  put(magsSeated, SPOTS.magsSeat.x, 0, SPOTS.magsSeat.z, K.FACE.px);
  const magsStand = crewFigure(magsLook);
  scene.add(magsStand);
  // the kit vest glows for a lit station; in a dark wreck it reads as a lamp
  for (const f of [magsSeated, magsStand]) f.traverse((o) => { if (o.material?.emissiveIntensity) o.material.emissiveIntensity = 0.04; });
  const magsHead = new THREE.Vector3(SPOTS.magsSeat.x, 1.25, SPOTS.magsSeat.z);
  const trail = [];
  let stride = 0;

  // -------------------------------------------------------------- markers
  const markers = [0, 1].map(() => {
    const m = objectiveMarker("#ffb347");
    m.traverse((o) => { if (o.material) { o.material.depthTest = false; o.renderOrder = 10; } });
    scene.add(m);
    return m;
  });
  let target = null;

  // ---------------------------------------------------------------- walker
  const walker = createWalker(ctx, camera, { walls, speed: 3.2 });
  const recorderAt = new THREE.Vector3(SPOTS.recorder.x, 1.1, SPOTS.recorder.z);
  const hatchAt = new THREE.Vector3(SPOTS.hatch.x - 0.3, 1.3, SPOTS.hatch.z);
  walker.setItems([
    { id: "breakerA", pos: breakers.breakerA.at, ev: "use:breakerA", label: "Close breaker A", when: () => !flags.breakerA },
    { id: "breakerB", pos: breakers.breakerB.at, ev: "use:breakerB", label: "Close breaker B", when: () => !flags.breakerB },
    { id: "mags", pos: magsHead, ev: "talk:mags", label: "Talk to the survivor", range: 2.8, when: () => state.power && !flags.mags },
    { id: "recorder", pos: recorderAt, ev: "use:recorder", label: "Pull the flight recorder", when: () => flags.mags && !flags.recorder },
    { id: "airlock", pos: hatchAt, ev: "use:airlock", label: "Cycle the airlock to the Kestrel", range: 2.8, when: () => !!flags.recorder },
    { id: "log", pos: new THREE.Vector3(SPOTS.log.x, 1.55, SPOTS.log.z), ev: "use:log", label: "Read the personal log" },
  ]);

  // ----------------------------------------------------------------- state
  // powerT: seconds since both breakers closed (99 when jumped in, so the
  // stutter-on has already played out)
  const state = { power: false, powerT: 0, alert: false, magsMode: "pod", podT: 0, o2: 0.64, t: 0 };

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
      audio.sfx("alarm");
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
        } else magsStand.position.set(SPOTS.magsSeat.x + 0.5, 0, SPOTS.magsSeat.z);
        magsStand.rotation.y = walker.yaw + Math.PI;
      }
      state.magsMode = mode;
    }
    if (instant) state.podT = state.power ? 99 : 0;
    magsSeated.visible = mode === "seated";
    magsStand.visible = mode === "follow";
  }

  function hud() {
    ui.hud.innerHTML = `<div class="bars"><div class="bar">SUIT O2<i><s data-o2></s></i></div><div class="bar">DECK POWER<i><s data-pw style="--c:#ffb347"></s></i></div></div><div class="readout mono" data-ro></div>`;
  }
  let hudT = 0;
  function updateHud(dt) {
    if ((hudT -= dt) > 0) return;
    hudT = 0.25;
    const o2 = ui.hud.querySelector("[data-o2]");
    if (!o2) return;
    o2.style.width = `${(state.o2 * 100).toFixed(0)}%`;
    o2.style.setProperty("--c", state.o2 < 0.3 ? "#ff5a4e" : "#6fe3ff");
    const pw = (flags.breakerA ? 0.5 : 0) + (flags.breakerB ? 0.5 : 0);
    ui.hud.querySelector("[data-pw]").style.width = `${pw * 100}%`;
    const room = roomAt(walker.pos.x, walker.pos.z);
    ui.hud.querySelector("[data-ro]").textContent = `BLACKBIRD // DECK 2\n${room ? room.name : ""}\n${state.alert ? "CONTACTS CLOSING" : state.power ? "LIFE SUPPORT ONLINE" : "MAIN POWER OFFLINE"}`;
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
    walker.update(dt);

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

    // suit O2 drains until life support is back
    state.o2 = state.power ? Math.min(1, state.o2 + dt * 0.05) : Math.max(0.2, state.o2 - dt * 0.0035);

    // suit light
    if (input.hit("KeyF")) { lampOn = !lampOn; audio.sfx("blip"); }
    const lampWant = lampOn ? (state.power ? 0.3 : 1) : 0;
    lamp += (lampWant - lamp) * (1 - Math.exp(-dt * 8));
    camera.getWorldDirection(camFwd);
    aim.lerp(camFwd, 1 - Math.exp(-dt * 14)).normalize();
    right.crossVectors(camFwd, camera.up).normalize();
    flash.position.copy(camera.position).addScaledVector(right, 0.22).y -= 0.22;
    flash.target.position.copy(flash.position).addScaledVector(aim, 6);
    const reach = rayReach(camera.position, aim);
    flash.intensity = 40 * lamp * Math.min(1, Math.max(0.08, (reach / 2.4) ** 2));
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
    magsSeated.tick(t);
    if (state.magsMode === "seated") magsSeated.face(walker.pos);
    if (state.magsMode === "follow") followMags(dt, t);

    // markers
    const marks = [];
    if (target === "breakers") for (const [id, b] of Object.entries(breakers)) { if (!flags[id]) marks.push(b.mark); }
    if (target === "mags" && state.power && !flags.mags) marks.push(magsHead.clone().setY(2.1));
    if (target === "recorder" && !flags.recorder) marks.push(recorderAt.clone().setY(1.55));
    if (target === "airlock") marks.push(hatchAt.clone().setY(2.55));
    markers.forEach((m, i) => {
      m.visible = !!marks[i];
      if (marks[i]) { m.position.copy(marks[i]); m.tick(t + i); }
    });

    sky.tick(t);
    rled.material.color.setRGB(Math.sin(t * 6) > 0 ? 3 : 0.2, 0.5, 0.1);
    updateHud(dt);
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
    let moving = 0;
    while (trail.length > 1 && Math.hypot(trail[0].x - m.x, trail[0].z - m.z) < 0.35) trail.shift();
    if (gap > 1.7 && trail.length) {
      const to = trail[0];
      const dx = to.x - m.x, dz = to.z - m.z, d = Math.hypot(dx, dz) || 1;
      const sp = Math.min(gap > 6 ? 5 : 3.1, d / dt);
      m.x += (dx / d) * sp * dt;
      m.z += (dz / d) * sp * dt;
      moving = 1;
      magsStand.face(tmp.set(m.x + dx, 0, m.z + dz));
    } else magsStand.face(p);
    stride += dt * 7 * moving;
    const sw = Math.sin(stride) * 0.38 * moving;
    magsStand.children[0].rotation.x = sw;
    magsStand.children[1].rotation.x = -sw;
    magsStand.tick(t);
    magsStand.children[2].position.y += Math.abs(Math.sin(stride)) * 0.03 * moving;
  }

  return {
    scene,
    camera,
    walker,
    look: { bloom: [0.85, 0.55, 0.72], exposure: 1.05 },
    enter() {
      const s = SPOTS.spawn;
      walker.place(s, s.yaw);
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
      if (!state.power) ui.toast("F toggles suit light", 4);
    },
    exit() {
      ui.reticle(false);
      ui.prompt(null);
    },
    update,
    onBeat(beat) {
      target = beat.target || null;
      sync(false);
    },
  };
}
