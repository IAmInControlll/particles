import * as THREE from "three";
import { rawCraft, repaint, surface } from "./models.js";
import { glow } from "./kit.js";
import { blocked, nearest, route } from "./nav.js";

// The hull cutter: a maintenance robot that somebody left switched on. It
// has legs but no use for them, so it glides, trailing them. It hears
// footsteps, it sees lamps, and it has one tool.
const SIGHT = { lamp: 12, dark: 6, crouched: 3.2 };
const REACH = 1.2;
const SPEED = { patrol: 1.5, investigate: 2.3, chase: 4.2 };
const ARM = /Bicep|Elbow|OuterShoulder|InnerShoulder|Hand_Cover/, LEG = /Knee|EndEffector|Foot/;
const HEIGHT = 2;

let paints;
function buildBody() {
  paints ??= {
    shell: surface("metal_plate_02", { color: "#c9b98f", tile: 1.1, metal: 0.35, rough: 0.9, bump: 1.2 }),
    joint: surface("rusty_metal_02", { color: "#6d6a66", tile: 0.7, metal: 0.8, rough: 0.8 }),
  };
  const raw = rawCraft("robonaut"), g = new THREE.Group(), body = new THREE.Group();
  // a spare part packed under the feet of the source model
  raw.getObjectByName("R2Hips")?.removeFromParent();
  const b = new THREE.Box3().setFromObject(raw), k = HEIGHT / (b.max.y - b.min.y);
  raw.scale.multiplyScalar(k);
  raw.position.set((-(b.min.x + b.max.x) / 2) * k, -b.min.y * k, (-(b.min.z + b.max.z) / 2) * k);
  body.add(raw);
  repaint(raw, (m) => (/Knee|Neck|InnerShoulder|Hand|EndEffector|Elbow/.test(m.name + m.parent.name) ? paints.joint : paints.shell));
  g.add(body);
  g.updateMatrixWorld(true);
  // limbs swing from hinges added here; the source model has none
  const at = (n) => raw.getObjectByName(n).getWorldPosition(new THREE.Vector3());
  const hinge = (from, test, parent = body) => {
    const h = new THREE.Group();
    h.position.copy(parent === body ? from : parent.worldToLocal(from.clone()));
    parent.add(h);
    h.updateMatrixWorld(true);
    for (const o of [...raw.children].flatMap((c) => (c.children.length && !/^R2/.test(c.name) ? c.children : [c]))) if (test(o.name)) h.attach(o);
    return h;
  };
  const limb = {};
  for (const s of ["L", "R"]) {
    const mine = (n) => n.endsWith(s) || n.includes(`${s}_`);
    const shoulder = at(`R2OuterShoulder${s}`), elbow = at(`R2Elbow${s}`), hip = at(`R2Knee01Upper${s}`), knee = at(`R2Knee02Upper${s}`);
    limb[`fore${s}`] = hinge(elbow, (n) => mine(n) && /Elbow|Hand_Cover/.test(n));
    limb[`arm${s}`] = hinge(shoulder, (n) => mine(n) && ARM.test(n));
    limb[`arm${s}`].attach(limb[`fore${s}`]);
    limb[`shin${s}`] = hinge(knee, (n) => mine(n) && /Knee02|Knee03|EndEffector|Foot/.test(n));
    limb[`leg${s}`] = hinge(hip, (n) => mine(n) && LEG.test(n));
    limb[`leg${s}`].attach(limb[`shin${s}`]);
  }
  const head = at("R2Head").setY(HEIGHT * 0.93);
  const eye = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.012, 0.02), new THREE.MeshBasicMaterial({ color: "#ff5a30", toneMapped: false }));
  eye.position.set(0, head.y, -0.17);
  body.add(eye);
  // the tool: a plasma lance in the right hand
  const lance = new THREE.Group();
  lance.add(new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.03, 0.42, 14), paints.joint));
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.24, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color("#8fd4ff").multiplyScalar(4), toneMapped: false }));
  flame.position.y = 0.33;
  const halo = glow("#7cc4ff", 0.5, 0.9);
  halo.position.y = 0.32;
  lance.add(flame, halo);
  const wrist = new THREE.Box3().setFromObject(limb.foreR);
  body.add(lance);
  lance.position.set(Math.abs(wrist.max.x) > Math.abs(wrist.min.x) ? wrist.max.x - 0.12 : wrist.min.x + 0.12, limb.foreR.getWorldPosition(new THREE.Vector3()).y - 0.02, -0.16);
  lance.rotation.x = -Math.PI / 2;
  g.updateMatrixWorld(true);
  limb.foreR.attach(lance);
  const light = new THREE.PointLight("#8cc8ff", 0, 7, 1.6);
  lance.add(light);
  light.position.y = 0.34;
  return { g, body, limb, eye, flame, halo, light };
}

export function createCutter({ scene, walls, nodes, rng, sparks, audio, player, on }) {
  const m = buildBody();
  scene.add(m.g);
  const pos = m.g.position;
  let yaw = 0, state = "patrol", path = [], goal = null, aware = 0, wait = 0, lost = 0, stun = 0, swing = 0, rest = 0, think = 0, t = rng() * 9, home = null;
  const vel = new THREE.Vector2(), last = { x: 0, z: 0 };
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const go = (to) => { goal = to; path = route(nodes, pos, to, walls); };

  function wander() {
    // drift toward wherever the courier roughly is, never straight at them
    const all = nodes.filter((n) => { const d = dist(n, player.pos), h = dist(n, pos); return h > 5 && h < 26 && d > 5 && d < 24; });
    go((all.length ? all : nodes)[Math.floor(rng() * (all.length || nodes.length))]);
  }
  const alert = (to, how) => { if (state === "chase" || stun > 0) return; state = how; wait = 0; go({ x: to.x, z: to.z }); };

  const api = {
    pos,
    get state() { return stun > 0 ? "stunned" : state; },
    get aware() { return state === "chase" ? 1 : aware; },
    get active() { return m.g.visible; },
    show(yes) { m.g.visible = yes; },
    place(x, z) {
      pos.set(x, 0, z);
      state = "patrol"; path = []; aware = stun = swing = rest = wait = 0;
      home = { x, z };
      vel.set(0, 0);
      m.g.visible = true;
    },
    // a sound at a point that carries `loud` metres through open air
    hear(p, loud) {
      if (!m.g.visible || stun > 0 || loud <= 0) return;
      const d = dist(p, pos), through = blocked(pos, p, walls) ? 0.65 : 1;
      if (d < loud * through) alert(p, "investigate");
    },
    chaseFrom(p) { alert(p, "investigate"); },
    shock() { stun = 7; swing = 0; aware = 0; state = "search"; path = []; audio.sfx("shock"); sparks.burst(pos.clone().setY(1.3), 60, 4, "#a8dcff", 0.7, 0.05, 3); },
    update(dt) {
      if (!m.g.visible) return;
      t += dt;
      const p = player.pos, d = dist(p, pos);
      stun = Math.max(0, stun - dt);
      rest = Math.max(0, rest - dt);
      if (stun <= 0) sense(dt, p, d);
      move(dt, p, d);
      pose(dt, d);
    },
  };

  function sense(dt, p, d) {
    const range = player.crouched && !player.lamp ? SIGHT.crouched : player.lamp ? SIGHT.lamp : SIGHT.dark;
    const ang = Math.atan2(-(p.x - pos.x), -(p.z - pos.z)), off = Math.abs(((ang - yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    const inCone = off < 1.05 || d < 1.4;
    const sees = d < range && inCone && !blocked(pos, p, walls);
    if (sees) aware = Math.min(1, aware + dt * (0.55 + 1.9 * (1 - d / range)));
    else aware = Math.max(0, aware - dt * 0.35);
    if (state === "chase") {
      if (sees) { lost = 0; last.x = p.x; last.z = p.z; }
      else if ((lost += dt) > 2.2) { state = "investigate"; aware = 0.6; go({ ...last }); }
    } else if (aware >= 1) {
      state = "chase";
      lost = 0;
      last.x = p.x; last.z = p.z;
      audio.sfx("alarm");
      on.seen();
    } else if (aware > 0.45 && sees && state === "patrol") alert(p, "investigate");
  }

  function move(dt, p, d) {
    let to = null, speed = SPEED[state] || 0;
    if (stun > 0) speed = 0;
    else if (swing > 0) {
      // the blow lands at the end of the wind-up, if you are still there
      speed = 0;
      if ((swing -= dt) <= 0) {
        rest = 1.7;
        sparks.burst(new THREE.Vector3(pos.x - Math.sin(yaw) * 0.8, 1.2, pos.z - Math.cos(yaw) * 0.8), 30, 5, "#bfe4ff", 0.6, 0.04, 3);
        if (d < 1.75) on.hit(45, pos);
      }
    } else if (state === "chase") {
      if (d < 1.35 && rest <= 0) { swing = 0.5; audio.sfx("charge"); }
      else if (rest > 0) speed = 0.7;
      if (!blocked(pos, p, walls, 0.3)) to = p;
      else {
        if ((think -= dt) <= 0) { think = 0.4; go({ x: p.x, z: p.z }); }
        to = path[0];
      }
    } else {
      to = path[0];
      if (!to) {
        // arrived: look about, then pick somewhere new
        wait += dt;
        if (state === "patrol" ? wait > 1.4 : wait > 4.5) { state = "patrol"; wait = 0; wander(); }
        yaw += Math.sin(t * 1.3) * dt * 1.3;
      }
    }
    if (path[0] && dist(path[0], pos) < 0.35) path.shift();
    const face = swing > 0 || (state === "chase" && d < 6) ? p : to;
    if (face) {
      const want = Math.atan2(-(face.x - pos.x), -(face.z - pos.z));
      yaw += ((((want - yaw + Math.PI * 3) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) - Math.PI) * Math.min(1, dt * (state === "chase" ? 7 : 3.2));
    }
    const l = to ? dist(to, pos) || 1 : 1, k = Math.min(1, dt * 3);
    vel.x += ((to ? ((to.x - pos.x) / l) * speed : 0) - vel.x) * k;
    vel.y += ((to ? ((to.z - pos.z) / l) * speed : 0) - vel.y) * k;
    if (stun <= 0) { pos.x += vel.x * dt; pos.z += vel.y * dt; }
    // arm's length: any closer and the camera is inside its chest
    const gap = dist(p, pos);
    if (gap < REACH) {
      const nx = gap > 0.01 ? (pos.x - p.x) / gap : Math.sin(yaw), nz = gap > 0.01 ? (pos.z - p.z) / gap : Math.cos(yaw);
      const back = { x: p.x + nx * REACH, z: p.z + nz * REACH };
      if (!blocked(pos, back, walls, 0.3)) { pos.x = back.x; pos.z = back.z; }
      vel.set(0, 0);
    }
  }

  function pose(dt, d) {
    const sp = vel.length(), chase = state === "chase" && stun <= 0, L = m.limb, k = Math.min(1, dt * 5);
    const to = (o, x, y, z) => { o.rotation.x += (x - o.rotation.x) * k; o.rotation.y += (y - o.rotation.y) * k; o.rotation.z += (z - o.rotation.z) * k; };
    m.g.rotation.y = yaw;
    const limp = stun > 0;
    m.body.position.y += ((limp ? 0.02 : 0.2 + Math.sin(t * 1.7) * 0.04) - m.body.position.y) * k;
    to(m.body, limp ? -0.35 : -sp * 0.09, 0, limp ? Math.sin(t * 40) * 0.02 : Math.sin(t * 0.9) * 0.05);
    const wind = swing > 0 ? 1 : 0;
    // arms rest in at the sides, reach forward in a chase
    to(L.armL, chase ? 0.2 : 0.1, chase ? -1.05 : -0.3, chase ? 0.1 : 1.05);
    to(L.armR, wind ? 0.9 : chase ? 0.1 : 0.2, chase ? 1.05 : 0.6, chase ? -0.1 : -0.75);
    to(L.foreL, 0, chase ? -0.4 : -0.5, 0);
    to(L.foreR, 0, 0.45, 0);
    for (const [s, o] of [["L", 0], ["R", 1.4]]) {
      to(L[`leg${s}`], -0.12 - sp * 0.1 + Math.sin(t * 1.1 + o) * 0.06, 0, 0);
      to(L[`shin${s}`], -0.3 - sp * 0.12 + Math.sin(t * 0.8 + o) * 0.08, 0, 0);
    }
    const lit = limp ? 0 : 0.7 + Math.random() * 0.3 + wind * 0.8;
    m.flame.scale.set(1, Math.max(0.01, lit * (1 + wind)), 1);
    m.halo.material.opacity = Math.min(1, lit);
    m.light.intensity = lit * 5;
    m.eye.material.color.set(limp ? "#301008" : chase ? "#ff2a10" : aware > 0.2 || state === "investigate" ? "#ffa630" : "#ffe0b0");
    if (!limp && Math.random() < dt * 5) sparks.emit(m.light.getWorldPosition(new THREE.Vector3()), new THREE.Vector3().randomDirection().multiplyScalar(1.6), "#ffd9a0", 0.02, 0.5, 2.5);
    api.near = Math.max(0, 1 - d / 15);
  }
  api.near = 0;
  return api;
}
