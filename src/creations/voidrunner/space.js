import * as THREE from "three";
import { createParticles, createMotes } from "./fx.js";
import { glow, canvasTexture, rng } from "./kit.js";
import { createSky, CALDER_DIR, SUN_DIR } from "./stationKit.js";
import { buildKestrel, buildAnchor, buildDelta, buildRelay, buildBlackbird, buildRocks, buildHulkPiece } from "./ships.js";
import { createCombat, BOLT_SPEED } from "./combat.js";
import { createFlightHud } from "./flightHud.js";

// Flight mode: the Kestrel between Anchor Station, relay four, Delta Transfer
// and the Blackbird in the Graveyard. This file owns the world layout, the
// player's ship and the camera; combat.js owns everything that shoots back.

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0), ZERO = V();
const clamp = THREE.MathUtils.clamp;
const ease = (dt, rate) => 1 - Math.exp(-dt * rate);

// World layout in metres. Anchor sits at the origin. Delta lies toward
// Calder so the gas giant hangs behind it on the first leg; the Graveyard
// lies across the sunlight, so the wreck is side-lit on approach.
const TO_DELTA = CALDER_DIR.clone().add(V(-0.16, -0.06, 0)).normalize();
const ACROSS = V().crossVectors(TO_DELTA, UP).normalize();
const AT = { anchor: V(), delta: TO_DELTA.clone().multiplyScalar(3000), relay: TO_DELTA.clone().multiplyScalar(1500).addScaledVector(ACROSS, 260) };
AT.blackbird = AT.delta.clone().addScaledVector(V(-0.2, -0.3, 0.93).normalize(), 2300);
const WRECK_SCALE = 1.7;

const SHIP = { cruise: 115, boost: 2.3, burn: 4.2, yaw: 1.25, pitch: 1.4, roll: 2.4, slide: 46, radius: 6 };
const ZONE_R = 26;
const DEATHS = {
  bolt: ["Shot down", "Space dodges through fire. Leave the fight for four seconds and the shield comes back."],
  beam: ["Cut in half", "When the lancer's line turns white it has stopped following you. Move then, or put a rock in between."],
  rocket: ["Caught by a rocket", "Guns can shoot rockets down. So can a dodge at the last moment."],
  mine: ["Found a mine", "Mines arm at fifty metres. Shoot them from further out."],
  rock: ["Flew into something", "Ease off the throttle in the rocks. A and D slide you sideways without turning."],
};

const qLook = (q, dir, up = UP) => q.setFromRotationMatrix(new THREE.Matrix4().lookAt(ZERO, dir, up));
const hdr = (c, k) => new THREE.Color(c).multiplyScalar(k);

// An environment that matches the sky: black space, a hot sun, a teal
// planet. Metal hulls then reflect the same warm/cool split they are lit by.
function spaceEnvironment(renderer) {
  const s = new THREE.Scene();
  s.background = new THREE.Color("#020409");
  const ball = (dir, r, col, k, d = 60) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 16), new THREE.MeshBasicMaterial({ color: hdr(col, k) }));
    m.position.copy(dir).multiplyScalar(d);
    s.add(m);
  };
  ball(SUN_DIR, 6, "#ffe6c4", 14);
  ball(CALDER_DIR, 26, "#2c8aa0", 1.1);
  ball(V(0.2, -1, 0.1).normalize(), 40, "#0a1420", 1);
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(s, 0.03, 0.1, 200).texture;
  pm.dispose();
  return tex;
}

// Docking gate: a painted ring with running lights that chase inward.
function dockZone() {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(ZONE_R, 0.35, 8, 96), new THREE.MeshBasicMaterial({ color: "#f26a1b", toneMapped: false }));
  g.add(ring);
  const lamps = [];
  for (let j = 0; j < 3; j++) for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2, r = ZONE_R * (1 - j * 0.12);
    const l = glow("#ffd9a8", 2.6 - j * 0.5, 1.6);
    l.position.set(Math.cos(a) * r, Math.sin(a) * r, -j * 9);
    g.add(l);
    lamps.push([l, j]);
  }
  g.tick = (t, active) => {
    g.visible = active;
    for (const [l, j] of lamps) l.material.opacity = ((t * 1.1 - j / 3) % 1 + 1) % 1 < 0.34 ? 1 : 0.12;
  };
  return g;
}

// Speed lines: short segments fixed in world space around the camera,
// stretched along the velocity, so motion reads even in empty space.
function createStreaks(scene, n = 260, ext = 220) {
  const r = rng(12);
  const base = Array.from({ length: n }, () => V(r() * ext, r() * ext, r() * ext));
  const pos = new Float32Array(n * 6), col = new Float32Array(n * 6);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
  const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false }));
  lines.frustumCulled = false;
  scene.add(lines);
  const p = V(), dir = V();
  const wrap = (x, c) => c + ((((x - c + ext / 2) % ext) + ext) % ext) - ext / 2;
  return (cam, vel) => {
    const speed = vel.length();
    const k = THREE.MathUtils.smoothstep(speed, 35, 220);
    lines.visible = k > 0.01;
    if (!lines.visible) return;
    dir.copy(vel).divideScalar(speed);
    const len = 3 + speed * 0.07;
    for (let i = 0; i < n; i++) {
      p.set(wrap(base[i].x, cam.x), wrap(base[i].y, cam.y), wrap(base[i].z, cam.z));
      const fade = k * Math.max(0, 1 - p.distanceTo(cam) / (ext * 0.5)) * 0.9;
      pos.set([p.x, p.y, p.z, p.x - dir.x * len, p.y - dir.y * len, p.z - dir.z * len], i * 6);
      col.set([0.6 * fade, 0.8 * fade, fade, 0, 0, 0], i * 6);
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
  };
}

export function createFlight(ctx) {
  const { renderer, input, ui, story, audio, game } = ctx;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#000000");
  // faint haze: not physical, but it is what lets distance read in the rock field
  scene.fog = new THREE.FogExp2("#060a10", 0.00024);
  scene.environment = spaceEnvironment(renderer);
  scene.environmentIntensity = 0.7;
  const camera = new THREE.PerspectiveCamera(64, innerWidth / innerHeight, 0.5, 20000);

  // ---------- sky, drawn first and then forgotten by the depth buffer ----------
  const sky = createSky(scene, { day: 0.6 });
  const sunCore = glow("#fffaf0", 13, 9), sunHalo = glow("#ffe9c8", 52, 0.9), sunWide = glow("#ffd8a0", 190, 0.14);
  for (const s of [sunCore, sunHalo, sunWide]) { s.position.copy(SUN_DIR).multiplyScalar(480); s.material.fog = false; sky.group.add(s); }
  let order = -100;
  sky.group.traverse((o) => {
    if (!o.material) return;
    o.material.transparent = false;
    o.renderOrder = order++;
  });
  const depthReset = new THREE.Mesh(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(9), 3)), new THREE.MeshBasicMaterial());
  depthReset.frustumCulled = false;
  depthReset.renderOrder = -50;
  depthReset.onBeforeRender = (r) => r.clearDepth();
  scene.add(depthReset);

  // ---------- light ----------
  const sun = new THREE.DirectionalLight("#ffe2bd", 3.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 400 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.04;
  const fill = new THREE.DirectionalLight("#4fc6e6", 0.45);
  fill.position.copy(CALDER_DIR).multiplyScalar(100);
  scene.add(sun, sun.target, fill, new THREE.HemisphereLight("#1d2c3c", "#050608", 0.35));

  // ---------- places ----------
  const places = {
    anchor: { label: "Anchor Station", obj: buildAnchor() },
    relay: { label: "Relay four", obj: buildRelay(), scan: true },
    delta: { label: "Delta Transfer", obj: buildDelta() },
    blackbird: { label: "Blackbird", obj: buildBlackbird() },
  };
  places.anchor.obj.lookAt(TO_DELTA.clone().negate());
  places.relay.obj.position.copy(AT.relay);
  places.relay.obj.lookAt(AT.anchor);
  places.delta.obj.position.copy(AT.delta);
  places.delta.obj.lookAt(AT.anchor);
  places.blackbird.obj.position.copy(AT.blackbird);
  places.blackbird.obj.lookAt(AT.delta);
  places.blackbird.obj.rotateY(-Math.PI / 2);
  places.blackbird.obj.rotateX(0.35);
  places.blackbird.obj.scale.setScalar(WRECK_SCALE);
  const solids = [];
  for (const p of Object.values(places)) {
    const o = p.obj, d = o.userData, k = o.scale.x;
    scene.add(o);
    o.updateMatrixWorld(true);
    o.traverse((m) => { if (m.isMesh) m.receiveShadow = m.castShadow = false; });
    p.dock = { pos: o.localToWorld(d.dock.pos.clone()), normal: d.dock.normal.clone().transformDirection(o.matrixWorld) };
    p.reach = p.scan ? 75 : ZONE_R;
    p.zone = dockZone();
    p.zone.position.copy(p.dock.pos);
    p.zone.quaternion.setFromUnitVectors(V(0, 0, 1), p.dock.normal);
    p.zone.visible = false;
    scene.add(p.zone);
    for (const c of d.colliders) solids.push({ c: o.localToWorld(c.c.clone()), r: c.r * k });
    if (d.torus) p.torus = { c: o.localToWorld(d.torus.c.clone()), axis: d.torus.axis.clone().transformDirection(o.matrixWorld), R: d.torus.R * k, r: d.torus.r * k };
  }
  for (const [pos, c] of [
    [places.anchor.obj.localToWorld(V(0, 44, 102)), "#ffc98a"],
    [places.delta.obj.localToWorld(V(30, 30, 60)), "#ffdcb8"],
    [places.blackbird.obj.localToWorld(V(30, 10, -100)), "#ffb868"],
  ]) {
    const l = new THREE.PointLight(c, 1800, 240, 2);
    l.position.copy(pos);
    scene.add(l);
  }

  const fields = [[AT.blackbird, { count: 400, seed: 3, inner: 430, outer: 1050, thick: 180 }], [AT.relay, { count: 80, big: 4, seed: 9, inner: 110, outer: 420, thick: 130 }]].map(([at, o]) => {
    const f = buildRocks(o);
    f.group.position.copy(at);
    scene.add(f.group);
    return { ...f, at };
  });
  const rocks = fields.flatMap((f) => f.rocks.map((k) => ({ c: k.pos.clone().add(f.at), r: k.r })));
  const pr = rng(31);
  const wreckage = [];
  const strew = (i, pos) => {
    const piece = buildHulkPiece(i + 1);
    piece.position.copy(pos);
    piece.rotation.set(pr() * 6, pr() * 6, pr() * 6);
    piece.userData.spin = V(pr() - 0.5, pr() - 0.5, pr() - 0.5).multiplyScalar(0.05);
    piece.traverse((m) => { if (m.isMesh) m.receiveShadow = m.castShadow = false; });
    scene.add(piece);
    wreckage.push(piece);
    solids.push({ c: piece.position, r: piece.userData.r * 0.5 });
  };
  for (let i = 0; i < 7; i++) {
    const a = pr() * Math.PI * 2, d = 430 + pr() * 550;
    strew(i, AT.blackbird.clone().add(V(Math.cos(a) * d, (pr() - 0.5) * 160, Math.sin(a) * d)));
  }
  // a few old hulls beside the freight lane, so the first leg has scenery
  for (const [i, k, side] of [[7, 0.32, -120], [8, 0.58, 140], [9, 0.8, -90]]) strew(i, V().lerpVectors(AT.anchor, AT.relay, k).addScaledVector(ACROSS, side).add(V(0, side * 0.2, 0)));

  // ---------- the Kestrel ----------
  const kestrel = buildKestrel();
  kestrel.userData.gear.visible = false;
  kestrel.position.copy(kestrel.userData.centre).negate();
  const bank = new THREE.Group();
  bank.add(kestrel);
  const ship = new THREE.Group();
  ship.add(bank);
  scene.add(ship);
  const player = {
    pos: ship.position, q: ship.quaternion, vel: V(), rate: V(), stick: new THREE.Vector2(),
    throttle: 0.45, energy: 1, hull: 100, shield: 60, heat: 0, hot: false, missiles: 4,
    boosting: false, dodge: 0, dodgeCd: 0, dodgeDir: 1, dodgeVel: V(), gun: 0, side: 0, lastHit: -9, dead: false,
  };

  // ---------- particles ----------
  const sparks = createParticles(scene, { max: 6000, drag: 1.1 });
  const exhaust = createParticles(scene, { max: 3000, drag: 0.6 });
  const dust = createMotes(scene, { count: 900, extent: 160, color: "#a9bccc", size: 0.05, opacity: 0.55, drift: 0.01 });
  const grit = createMotes(scene, { count: 1400, extent: 110, color: "#d6b48e", size: 0.08, opacity: 0.0, drift: 0.02 });
  const streaks = createStreaks(scene);
  const flash = new THREE.PointLight("#ffa060", 0, 900, 2);
  scene.add(flash);
  const ringTex = canvasTexture(128, 128, (g) => {
    const gr2 = g.createRadialGradient(64, 64, 40, 64, 64, 63);
    gr2.addColorStop(0, "rgba(255,255,255,0)"); gr2.addColorStop(0.8, "rgba(255,255,255,.9)"); gr2.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr2;
    g.fillRect(0, 0, 128, 128);
  });
  const shocks = [];

  let shake = 0, tAll = 0;
  function explode(pos, vel, k = 1) {
    sparks.burst(pos, 220 * k, 34 * k, "#ff7a2a", 9 * k, 1.5, 1.8);
    sparks.burst(pos, 120 * k, 140 * k, "#ffd9a0", 2.2, 0.9, 3.5);
    sparks.burst(pos, 70 * k, 12 * k, "#ff4a26", 16 * k, 2.4, 1.4);
    for (let i = 0; i < 40; i++) sparks.emit(pos, V().randomDirection().multiplyScalar(8).add(vel.clone().multiplyScalar(0.5)), "#5a6470", 14 * k, 3.5, 0.35);
    flash.position.copy(pos);
    flash.intensity = 1.2e5 * k;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTex, color: hdr("#ffc890", 3), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
    s.position.copy(pos);
    scene.add(s);
    shocks.push({ s, t: 0, k });
    const d = pos.distanceTo(player.pos);
    shake = Math.max(shake, THREE.MathUtils.clamp(1.6 - d / 250, 0, 1.4));
    audio.sfx("explode");
  }

  const hud = createFlightHud(ui, camera);
  const combat = createCombat({
    scene, player, sparks, exhaust, explode, rocks, solids, audio, game,
    on: {
      hurt,
      cleared() { story.emit("kill:raiders"); },
      bossDown() { story.emit("down:orren"); },
      phase() { ui.toast("Turrets down. Its vents are open"); },
      pickup(kind, value) {
        if (kind === "repair") { player.hull = Math.min(100, player.hull + value); ui.toast("Hull patched", 1.6); return; }
        game.run.salvage += value;
        ui.toast(`Salvage, ${value}`, 1.6);
      },
    },
  });

  function hurt(amount, at, cause) {
    const p = player;
    if (p.dead || docked || !game.playing) return;
    amount *= game.rules.damage;
    p.lastHit = tAll;
    const soaked = Math.min(p.shield, amount);
    p.shield -= soaked;
    const through = amount - soaked;
    p.hull -= through;
    game.run.stats.hullLost += Math.min(through, 100);
    hud.hurt(through > 0 ? 0.25 + through / 50 : 0.12);
    shake = Math.max(shake, 0.25 + amount / 45);
    sparks.burst(at, 24, 30, through > 0 ? "#ffb070" : "#a8dcff", 0.7, 0.5, 3);
    audio.sfx(through > 0 ? "hit" : "shield");
    if (p.hull > 0) return;
    p.dead = true;
    explode(p.pos, p.vel, 1.5);
    ship.visible = false;
    game.fail(...DEATHS[cause]);
  }

  // ---------- state ----------
  let target = null, docked = null, inZone = null, prompted = null, picket = false, shotOff = [];
  const lock = { target: null, k: 0 };
  const camRel = V(), camUp = V(0, 1, 0), camLook = V();
  const _f = V(), _u = V(), _r = V(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _hit = V(), _n = V();
  const nose = (out = _f) => out.set(0, 0, -1).applyQuaternion(player.q);

  function place(spawn) {
    const pl = places[spawn] || places.anchor, p = player;
    let pos, dir;
    if (spawn === "relay") {
      pos = pl.dock.pos.clone().addScaledVector(pl.dock.normal, 20);
      dir = V().subVectors(AT.delta, pos).normalize();
    } else if (spawn === "delta") {
      pos = pl.dock.pos.clone().addScaledVector(pl.dock.normal, 60).add(V(0, 30, 0));
      dir = V().subVectors(AT.blackbird, pos).normalize();
    } else if (spawn === "blackbird") {
      pos = pl.dock.pos.clone().addScaledVector(pl.dock.normal, 70).add(V(0, 12, 0));
      dir = V().subVectors(AT.anchor, pos).normalize().multiplyScalar(0.3).add(V().subVectors(pl.obj.position, pos).normalize().multiplyScalar(0.7)).normalize();
    } else {
      pos = pl.obj.localToWorld(V(14, 50, 280));
      dir = V().subVectors(AT.relay, pos).normalize();
    }
    p.pos.copy(pos);
    qLook(p.q, dir);
    const l = game.loadout;
    Object.assign(p, { throttle: 0.3, energy: 1, hull: 100, shield: l.shield, heat: 0, hot: false, missiles: l.missiles, dodge: 0, dodgeCd: 0, dead: false, boosting: false });
    p.vel.set(0, 0, 0);
    p.dodgeVel.set(0, 0, 0);
    p.rate.set(0, 0, 0);
    p.stick.set(0, 0);
    ship.visible = true;
    camRel.set(0, 5.4, 23).applyQuaternion(p.q);
    camUp.set(0, 1, 0).applyQuaternion(p.q);
  }

  // Loose freight and mines strung between two points.
  function seedLane(from, to, { cans = 0, mines = 0, spread = 60, start = 0.12, end = 0.9, seed = 1 }) {
    const r = rng(seed), n = cans + mines;
    for (let i = 0; i < n; i++) {
      const at = V().lerpVectors(from, to, start + ((end - start) * (i + r() * 0.6)) / n).add(V((r() - 0.5) * 2, (r() - 0.5) * 1.2, (r() - 0.5) * 2).multiplyScalar(spread));
      if ((i * mines) % n < mines) combat.addMine(at);
      else combat.addPickup("salvage", at, 6);
    }
  }

  // ---------- flying ----------
  const far = () => (target && places[target] ? player.pos.distanceTo(places[target].dock.pos) : 0);
  function steer(dt) {
    const p = player;
    if (docked) {
      const z = places[docked].dock;
      p.pos.lerp(z.pos, ease(dt, 1.5));
      p.vel.multiplyScalar(Math.exp(-dt * 3));
      qLook(_q, z.normal.clone().negate(), Math.abs(z.normal.y) > 0.9 ? V(0, 0, 1) : UP);
      p.q.slerp(_q, ease(dt, 1.2));
      p.boosting = false;
      return;
    }
    const m = input.mouse;
    p.stick.x += m.dx * 0.0024;
    p.stick.y += m.dy * 0.0024;
    if (p.stick.length() > 1) p.stick.normalize();
    p.stick.multiplyScalar(Math.exp(-dt * 0.7));
    const dz = (v) => (Math.abs(v) < 0.04 ? 0 : v);
    const want = V(-dz(p.stick.y) * SHIP.pitch, -dz(p.stick.x) * SHIP.yaw, input.axis("KeyE", "KeyQ") * SHIP.roll);
    want.y += input.axis("ArrowRight", "ArrowLeft") * SHIP.yaw;
    want.x += input.axis("ArrowDown", "ArrowUp") * SHIP.pitch;
    p.rate.lerp(want, ease(dt, 6));
    p.q.multiply(_q.setFromEuler(_e.set(p.rate.x * dt, p.rate.y * dt, p.rate.z * dt))).normalize();

    p.throttle = clamp(p.throttle + input.axis("KeyS", "KeyW") * dt * 0.8, 0, 1);
    const was = p.boosting, calm = !combat.threatened && far() > 700;
    p.boosting = (input.held("ShiftLeft") || input.held("ShiftRight")) && p.energy > 0.02;
    // with nobody shooting and a long way to go, the boost is a free long burn
    if (p.boosting && !calm) p.energy = Math.max(0, p.energy - (dt * 0.28) / game.loadout.boost);
    else p.energy = Math.min(1, p.energy + dt * 0.14);
    if (p.boosting && !was) { audio.sfx("boost"); shake = Math.max(shake, 0.25); }
    const speed = SHIP.cruise * Math.max(p.throttle, p.boosting ? 0.8 : 0) * (p.boosting ? (calm ? SHIP.burn : SHIP.boost) : 1);
    const slide = input.axis("KeyA", "KeyD");
    _r.set(1, 0, 0).applyQuaternion(p.q);
    p.vel.lerp(nose().multiplyScalar(speed).addScaledVector(_r, slide * SHIP.slide), ease(dt, p.boosting ? 1.6 : 2.4));

    p.dodgeCd -= dt;
    p.dodge = Math.max(0, p.dodge - dt);
    p.dodgeVel.multiplyScalar(Math.exp(-dt * 5));
    if (input.hit("Space") && p.dodgeCd <= 0) {
      p.dodge = 0.45;
      p.dodgeCd = 1.5;
      p.dodgeDir = slide || (p.stick.x < 0 ? -1 : 1);
      p.dodgeVel.copy(_r).multiplyScalar(p.dodgeDir * 170);
      audio.sfx("dodge");
    }
  }

  // The world is as big as the errand. Wander off and the ship eases to a stop.
  let strayT = 0;
  function tether(dt) {
    const at = places[target]?.dock.pos || AT.blackbird, limit = combat.fighting ? 1500 : 5200;
    const d = player.pos.distanceTo(at);
    if (d < limit) { strayT = 0; return; }
    const out = _n.subVectors(player.pos, at).normalize(), v = player.vel.dot(out);
    if (v > 0) player.vel.addScaledVector(out, -v * Math.min(1, (d - limit) / 200));
    if ((strayT -= dt) <= 0) { ui.toast("Nothing out here. Turn back toward the marker"); strayT = 8; }
  }

  function collide(dt) {
    const p = player;
    const push = (c, r) => {
      _n.subVectors(p.pos, c);
      const d = _n.length(), min = r + SHIP.radius;
      if (d >= min || d < 1e-6) return;
      _n.divideScalar(d);
      p.pos.addScaledVector(_n, min - d);
      const vn = p.vel.dot(_n);
      if (vn < 0) {
        p.vel.addScaledVector(_n, -vn * 1.5);
        if (-vn > 12) hurt(Math.min(60, -vn * 0.3), _hit.copy(p.pos).addScaledVector(_n, -SHIP.radius), "rock");
      }
    };
    for (const s of solids) if (Math.abs(s.c.x - p.pos.x) < s.r + 10 && Math.abs(s.c.z - p.pos.z) < s.r + 10) push(s.c, s.r);
    for (const k of rocks) if (Math.abs(k.c.x - p.pos.x) < k.r + 10 && Math.abs(k.c.z - p.pos.z) < k.r + 10) push(k.c, k.r);
    for (const pl of Object.values(places)) {
      const t = pl.torus;
      if (!t) continue;
      _r.subVectors(p.pos, t.c);
      const h = _r.dot(t.axis);
      _r.addScaledVector(t.axis, -h);
      const rl = _r.length();
      if (rl < 1e-3) continue;
      _hit.copy(t.c).addScaledVector(_r, t.R / rl);
      push(_hit.clone(), t.r);
    }
  }

  function guns(dt) {
    const p = player;
    p.gun -= dt;
    p.heat = Math.max(0, p.heat - dt * (p.hot ? 0.72 : 0.45));
    if (p.hot && p.heat <= 0.02) p.hot = false;
    if (docked) return;
    nose();
    if (input.held("Mouse0") && !p.hot && p.gun <= 0) {
      p.gun = 0.11;
      p.heat += 0.1 * game.loadout.heat;
      if (p.heat >= 1) { p.heat = 1; p.hot = true; audio.sfx("overheat"); }
      kestrel.updateMatrixWorld(true);
      const muzzle = kestrel.localToWorld(kestrel.userData.muzzles[p.side].clone());
      p.side ^= 1;
      // converge ahead, or on whatever is almost under the crosshair
      const aim = p.pos.clone().addScaledVector(_f, 320);
      let best = 0.075;
      for (const t of [...combat.targets(), ...combat.mines, ...combat.rockets.filter((r) => !r.mine)]) {
        const d = t.pos.distanceTo(p.pos);
        if (d > 800) continue;
        const lead = leadOf(t, d), a = _f.angleTo(_r.subVectors(lead, p.pos));
        if (a < best) { best = a; aim.copy(lead); }
      }
      combat.bolt(true, muzzle, aim.sub(muzzle).normalize(), p.vel);
      game.run.stats.shots++;
      audio.sfx("laser");
    }
    // hold a target near the nose to lock it
    const near = p.missiles > 0 ? combat.nearNose(0.25, 900) : null;
    if (near !== lock.target) { lock.target = near; lock.k = 0; }
    else if (near && lock.k < 1 && (lock.k += dt / 0.6) >= 1) audio.sfx("lock");
    if (input.hit("Mouse2") && near && lock.k >= 1) {
      p.missiles--;
      lock.k = 0;
      combat.rocket(true, p.pos.clone().addScaledVector(_u.set(0, 1, 0).applyQuaternion(p.q), -2), nose(V()), near);
    }
  }
  // where to shoot so the bolt, which inherits our own speed, meets the target
  const leadOf = (t, d) => t.pos.clone().addScaledVector(t.vel || combat.boss?.vel || ZERO, d / BOLT_SPEED).addScaledVector(player.vel, -d / BOLT_SPEED);

  function regen(dt) {
    const p = player, max = game.loadout.shield;
    if (tAll - p.lastHit < 4 || p.shield >= max) return;
    if (p.shield < max * 0.05) audio.sfx("shieldsUp");
    p.shield = Math.min(max, p.shield + dt * 14);
  }

  function updateFx(dt) {
    for (let i = shocks.length - 1; i >= 0; i--) {
      const s = shocks[i];
      s.t += dt;
      s.s.scale.setScalar(10 + s.t * 160 * s.k);
      s.s.material.opacity = Math.max(0, 1 - s.t / 0.7);
      if (s.t > 0.7) { scene.remove(s.s); shocks.splice(i, 1); }
    }
    flash.intensity *= Math.exp(-dt * 7);
    const p = player, thr = p.boosting ? 1 : p.throttle;
    kestrel.userData.setThrust(docked ? 0.05 : p.boosting ? 1 : 0.12 + p.throttle * 0.55);
    kestrel.userData.lights.strobe.visible = tAll % 1.2 < 0.06;
    nose();
    kestrel.updateMatrixWorld(true);
    if (!docked && !p.dead) for (const e of kestrel.userData.engines) {
      const w = kestrel.localToWorld(e.clone());
      for (let k = 0; k < (p.boosting ? 3 : 1); k++) {
        exhaust.emit(w.clone().add(V().randomDirection().multiplyScalar(0.25)), p.vel.clone().multiplyScalar(0.8).addScaledVector(_f, -(12 + thr * 40)).add(V().randomDirection().multiplyScalar(2.5)), p.boosting ? "#ffd29a" : "#7fd8ff", 0.4 + thr * 0.5, 0.22 + thr * 0.25, 0.9);
      }
    }
    if (p.hull < 35 && !p.dead && Math.random() < dt * 12) sparks.emit(p.pos, p.vel.clone().multiplyScalar(0.7).add(V().randomDirection().multiplyScalar(6)), "#ff8a40", 1.6, 0.8, 1.6);
    sparks.update(dt);
    exhaust.update(dt);
    dust.update(dt, camera.position);
    const g = clamp(1 - (p.pos.distanceTo(AT.blackbird) - 1000) / 500, 0, 1);
    grit.points.material.uniforms.uOp.value = 0.6 * g;
    grit.points.visible = g > 0;
    grit.update(dt, camera.position);
    for (const pl of Object.values(places)) pl.obj.userData.tick(tAll);
    for (const f of fields) f.tick(tAll);
    for (const w of wreckage) { w.rotation.x += w.userData.spin.x * dt; w.rotation.y += w.userData.spin.y * dt; }
    sun.target.position.copy(p.pos);
    sun.position.copy(p.pos).addScaledVector(SUN_DIR, 200);
    sky.update(dt, camera.position);
  }

  function updateCamera(dt) {
    const p = player;
    _r.set(0, 5.4, 23 + (p.boosting ? 6 : 0)).applyQuaternion(p.q);
    camRel.lerp(_r, ease(dt, 5));
    _u.set(0, 1, 0).applyQuaternion(p.q);
    camUp.lerp(_u, ease(dt, 4)).normalize();
    camera.position.copy(p.pos).add(camRel);
    shake *= Math.exp(-dt * 3.5);
    const k = shake * game.settings.shake;
    if (k > 0.01) camera.position.add(V().randomDirection().multiplyScalar(k * 0.8));
    camLook.copy(p.pos).addScaledVector(nose(), 40).addScaledVector(_u, 2.5);
    camera.up.copy(camUp);
    camera.lookAt(camLook);
    const fov = 64 + Math.min(1, p.vel.length() / (SHIP.cruise * SHIP.boost)) * 14;
    if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * ease(dt, 3); camera.updateProjectionMatrix(); }
    // visual bank into turns, kept off the flight frame so the horizon stays put
    const roll = p.dodge > 0 ? -p.dodgeDir * (1 - p.dodge / 0.45) * Math.PI * 2 : p.rate.y * 0.45 - input.axis("KeyA", "KeyD") * 0.3;
    if (p.dodge > 0) bank.rotation.z = roll;
    else { if (Math.abs(bank.rotation.z) > Math.PI) bank.rotation.z = 0; bank.rotation.z += (roll - bank.rotation.z) * ease(dt, 4); }
    bank.rotation.x += (p.rate.x * 0.08 - bank.rotation.x) * ease(dt, 4);
    streaks(camera.position, p.vel);
  }

  function updateNav() {
    inZone = null;
    for (const [id, pl] of Object.entries(places)) {
      const active = target === id && !docked;
      pl.zone.tick(tAll, active && !pl.scan);
      if (active && player.pos.distanceTo(pl.dock.pos) < pl.reach) inZone = id;
    }
    const hostile = inZone && combat.enemies.some((e) => e.pos.distanceTo(player.pos) < 600);
    const want = !inZone ? null : hostile ? "Not while they're shooting" : places[inZone].scan ? "Scan the relay" : `Dock at ${places[inZone].label}`;
    if (want !== prompted) { ui.prompt(want, "F"); prompted = want; }
    if (!inZone || hostile || !input.hit("KeyF")) return;
    if (places[inZone].scan) { audio.sfx("ping"); story.emit(`scan:${inZone}`); return; }
    docked = inZone;
    audio.sfx("dock");
    ui.prompt(null);
    prompted = null;
    if (!story.emit(`dock:${inZone}`)) docked = null;
  }

  function drawHud(dt) {
    const pl = places[target], foes = combat.targets();
    let lead = null, nd = 800;
    for (const f of foes) { const d = f.pos.distanceTo(player.pos); if (d < nd) { nd = d; lead = leadOf(f, d); } }
    hud.draw({ player, max: game.loadout, foes, lead, lock, docked, time: tAll, boss: combat.boss?.phase < 3 ? combat.boss : null, target: pl ? { pos: pl.dock.pos, label: pl.label, d: far() } : null }, dt);
  }

  return {
    scene,
    camera,
    look: { bloom: [0.45, 0.45, 0.95], exposure: 1.0 },
    // play checks read state through this
    debug: { player, places, combat, rocks, solids, get inZone() { return inZone; }, get lock() { return lock; } },
    enter(spawn) {
      combat.clear();
      for (const s of shocks) scene.remove(s.s);
      shocks.length = 0;
      docked = prompted = null;
      picket = false;
      shake = 0;
      lock.target = null;
      place(spawn);
      target = story.beat?.target ?? null;
      if (spawn === "title") return;
      hud.mount();
      updateCamera(1);
    },
    exit() {
      audio.set("throttle", 0);
      audio.set("boost", 0);
      audio.set("threat", 0);
      ui.prompt(null);
    },
    onBeat(beat, id) {
      target = beat.target;
      if (docked && docked !== target) {
        docked = null;
        player.throttle = 0.2;
        player.vel.set(0, 0, 0);
      }
      const from = player.pos;
      if (id === "relay") seedLane(from, AT.relay, { cans: 7, mines: 0, seed: 4 });
      if (id === "scav") combat.fight([["jackal", "jackal"]]);
      if (id === "toDelta") seedLane(AT.relay, places.delta.dock.pos, { cans: 5, mines: 2, seed: 7, start: 0.25 });
      if (id === "signal") seedLane(from, places.blackbird.dock.pos, { cans: 7, mines: 12, spread: 110, seed: 11, start: 0.45, end: 0.94 });
      if (id === "ambush") shotOff = [];
      if (id === "ambush") combat.fight([["jackal", "jackal", "jackal"], ["lancer", "jackal", "jackal"], ["mule", "jackal", "lancer"]]);
      if (id === "orren") { player.missiles = Math.max(player.missiles, Math.ceil(game.loadout.missiles / 2)); combat.spawnBoss(shotOff); }
      if (id === "home" && story.flags.finished) combat.finishBoss();
    },
    // title screen: a slow walk round the ship, which sits right of the menu
    attract(dt) {
      tAll += dt;
      const a = 2.5 + Math.sin(tAll * 0.05) * 0.5;
      player.throttle = 0.35;
      _r.set(Math.sin(a) * 19, 4.5, Math.cos(a) * 19).applyQuaternion(player.q);
      camera.position.copy(player.pos).add(_r);
      camera.up.set(0, 1, 0);
      camera.lookAt(player.pos);
      camera.rotateY(0.34);
      updateFx(dt);
    },
    update(dt) {
      tAll += dt;
      const p = player;
      if (p.dead) p.vel.multiplyScalar(Math.exp(-dt));
      else {
        steer(dt);
        if (!docked) tether(dt);
      }
      p.pos.addScaledVector(p.vel, dt).addScaledVector(p.dodgeVel, dt);
      if (!docked && !p.dead) collide(dt);
      if (!p.dead) { guns(dt); regen(dt); }
      if (target === "blackbird" && !picket && far() < 1000) { picket = true; combat.fight([["jackal", "lancer"]]); }
      combat.update(dt);
      if (combat.boss) shotOff = combat.boss.turrets.flatMap((t, i) => (t.hp <= 0 ? [i] : []));
      if (!p.dead) updateNav();
      updateCamera(dt);
      updateFx(dt);
      drawHud(dt);
      audio.set("throttle", docked || p.dead ? 0 : Math.min(1, p.vel.length() / SHIP.cruise));
      audio.set("boost", p.boosting ? 1 : 0);
      audio.set("threat", combat.threatened && !p.dead ? 1 : 0);
    },
  };
}
