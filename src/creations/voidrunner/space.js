import * as THREE from "three";
import { createParticles, createMotes } from "./fx.js";
import { glow, canvasTexture, rng } from "./kit.js";
import { createSky, CALDER_DIR, SUN_DIR } from "./stationKit.js";
import { buildKestrel, buildRaider, buildAnchor, buildDelta, buildBlackbird, buildRocks, buildHulkPiece } from "./ships.js";

// Flight mode: the Kestrel between Anchor Station, Delta Transfer and the
// Blackbird hulk in the Graveyard field. Chase camera, mouse steering
// through a virtual stick, lasers, Gnaw raiders, docking rings.

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const FWD = V(0, 0, -1), UP = V(0, 1, 0), ZERO = V();

// World layout in metres. Anchor sits at the origin. Delta lies toward
// Calder so the gas giant hangs behind it on the first leg; the Graveyard
// lies across the sunlight, so the wreck is side-lit on approach.
const TO_DELTA = CALDER_DIR.clone().add(V(-0.16, -0.06, 0)).normalize();
const AT = { anchor: V(), delta: TO_DELTA.clone().multiplyScalar(1500) };
AT.blackbird = AT.delta.clone().addScaledVector(V(-0.2, -0.3, 0.93).normalize(), 1400);
const WRECK_SCALE = 1.7;

const SHIP = { cruise: 110, boost: 2.3, yaw: 1.2, pitch: 1.4, roll: 2.2, radius: 6 };
const BOLT = { speed: 720, life: 1.3 };
const RAIDER = { hp: 6, radius: 7.5, turn: 1.25, speed: 105, chase: 165, bolt: 420 };
const ZONE_R = 26;

const qLook = (q, dir, up = UP) => q.setFromRotationMatrix(new THREE.Matrix4().lookAt(ZERO, dir, up));
const hdr = (c, k) => new THREE.Color(c).multiplyScalar(k);
const fmtDist = (d) => (d < 1000 ? `${Math.round(d)} m` : `${(d / 1000).toFixed(2)} km`);

// Segment p0->p1 against a sphere; returns the closest point on the
// segment when it is inside, else null.
const _seg = V(), _w = V();
function segHit(p0, p1, c, r, out) {
  _seg.subVectors(p1, p0);
  const len2 = _seg.lengthSq() || 1e-9;
  const k = THREE.MathUtils.clamp(_w.subVectors(c, p0).dot(_seg) / len2, 0, 1);
  out.copy(p0).addScaledVector(_seg, k);
  return out.distanceToSquared(c) < r * r ? out : null;
}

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

function dockZone(color) {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(ZONE_R, 0.45, 8, 96), new THREE.MeshBasicMaterial({ color: hdr(color, 3), toneMapped: false }));
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(ZONE_R, 64),
    new THREE.ShaderMaterial({
      uniforms: { uCol: { value: new THREE.Color(color) }, uT: { value: 0 }, uA: { value: 1 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uCol; uniform float uT, uA; varying vec2 vUv;
        void main(){
          float r = length(vUv * 2.0 - 1.0);
          float rings = smoothstep(0.82, 1.0, fract(r * 3.0 + uT * 0.7));
          float a = (rings * 0.5 + 0.12 * (1.0 - r)) * smoothstep(1.0, 0.95, r) * uA;
          gl_FragColor = vec4(uCol * a, 1.0);
        }`,
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }),
  );
  g.add(ring, disc);
  const lamps = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const l = glow(color, 3.5, 2);
    l.position.set(Math.cos(a) * ZONE_R, Math.sin(a) * ZONE_R, 0);
    g.add(l);
    lamps.push(l);
  }
  // k fades the zone out as the ship arrives, so the glow never fills the screen
  g.tick = (t, active, k = 1) => {
    g.visible = active;
    disc.material.uniforms.uT.value = t;
    disc.material.uniforms.uA.value = k;
    ring.material.color.set(color).multiplyScalar(0.6 + 2.4 * k);
    lamps.forEach((l, i) => (l.material.opacity = k * (((t * 1.5 - i / 12) % 1 + 1) % 1 < 0.2 ? 1 : 0.25)));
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

const HUD_CSS = `
  .vf-vig { position:absolute; inset:0; pointer-events:none; opacity:0;
    background: radial-gradient(ellipse at center, rgba(0,0,0,0) 45%, rgba(255,40,20,.55) 100%); }
  .vf-mark { position:absolute; left:0; top:0; pointer-events:none; color:var(--mc); font-size:11px; letter-spacing:.22em; white-space:nowrap; }
  .vf-mark i { position:absolute; left:-9px; top:-9px; width:14px; height:14px; border:2px solid var(--mc); transform:rotate(45deg); box-shadow:0 0 10px var(--mc); }
  .vf-mark b { position:absolute; left:16px; top:-7px; font-weight:500; text-shadow:0 0 6px #000; }
  .vf-mark u { position:absolute; left:-8px; top:-8px; width:0; height:0; border:8px solid transparent; border-left:14px solid var(--mc); display:none; }
  .vf-mark.off i, .vf-mark.off b { display:none; } .vf-mark.off u { display:block; }
  .vf-mark.zone i { animation: vfpulse .6s ease-in-out infinite alternate; }
  @keyframes vfpulse { to { transform: rotate(45deg) scale(1.5); } }
  .vf-brk { position:absolute; left:0; top:0; width:26px; height:26px; margin:-13px 0 0 -13px; pointer-events:none;
    border:2px solid #ff3b3b; clip-path: polygon(0 0,35% 0,35% 12%,12% 12%,12% 35%,0 35%,0 65%,12% 65%,12% 88%,35% 88%,35% 100%,0 100%,0 0,100% 0,100% 35%,88% 35%,88% 12%,65% 12%,65% 0,100% 0,100% 100%,65% 100%,65% 88%,88% 88%,88% 65%,100% 65%,100% 100%);
    filter: drop-shadow(0 0 4px #ff3b3b); }
  .vf-brk s { position:absolute; left:2px; right:2px; bottom:-8px; height:2px; background:#ff3b3b; text-decoration:none; transform-origin:left; }
  .vf-aim { position:absolute; left:50%; top:50%; width:14px; height:14px; margin:-7px; border:1.5px solid rgba(255,255,255,.7); border-radius:50%; pointer-events:none; }
  .vf-cross { position:absolute; left:50%; top:50%; width:44px; height:44px; margin:-22px; pointer-events:none;
    background: linear-gradient(#fff,#fff) 50% 0/1.5px 9px no-repeat, linear-gradient(#fff,#fff) 50% 100%/1.5px 9px no-repeat,
      linear-gradient(#fff,#fff) 0 50%/9px 1.5px no-repeat, linear-gradient(#fff,#fff) 100% 50%/9px 1.5px no-repeat; opacity:.55; }
  .vf-lead { position:absolute; left:0; top:0; width:8px; height:8px; margin:-4px; border-radius:50%; border:1.5px solid #ffb347; display:none; }
`;

export function createFlight({ renderer, input, ui, story, audio }) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#000000");
  // faint haze: not physical, but it is what lets distance read in the rock field
  scene.fog = new THREE.FogExp2("#060a10", 0.00042);
  scene.environment = spaceEnvironment(renderer);
  scene.environmentIntensity = 0.6;
  const camera = new THREE.PerspectiveCamera(64, innerWidth / innerHeight, 0.5, 20000);

  // ---------- sky, drawn first and then forgotten by the depth buffer ----------
  const sky = createSky(scene);
  const sunCore = glow("#fffaf0", 16, 14), sunHalo = glow("#ffe9c8", 70, 2.2), sunWide = glow("#ffd8a0", 220, 0.35);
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
    anchor: { label: "ANCHOR STATION", color: "#ffb347", obj: buildAnchor() },
    delta: { label: "DELTA TRANSFER", color: "#ff9ad5", obj: buildDelta() },
    blackbird: { label: "BLACKBIRD", color: "#ffb347", obj: buildBlackbird() },
  };
  places.anchor.obj.lookAt(TO_DELTA.clone().negate());
  places.delta.obj.position.copy(AT.delta);
  places.delta.obj.lookAt(AT.anchor);
  places.blackbird.obj.position.copy(AT.blackbird);
  places.blackbird.obj.lookAt(AT.delta);
  places.blackbird.obj.rotateY(-Math.PI / 2);
  places.blackbird.obj.rotateX(0.35);
  places.blackbird.obj.scale.setScalar(WRECK_SCALE);
  const solids = [];
  for (const [id, p] of Object.entries(places)) {
    const o = p.obj;
    scene.add(o);
    o.updateMatrixWorld(true);
    o.traverse((m) => { if (m.isMesh) m.receiveShadow = false; });
    const d = o.userData;
    const k = o.scale.x;
    p.dock = { pos: o.localToWorld(d.dock.pos.clone()), normal: d.dock.normal.clone().transformDirection(o.matrixWorld) };
    p.zone = dockZone(p.color);
    p.zone.position.copy(p.dock.pos);
    p.zone.quaternion.setFromUnitVectors(V(0, 0, 1), p.dock.normal);
    scene.add(p.zone);
    p.id = id;
    for (const c of d.colliders) solids.push({ c: o.localToWorld(c.c.clone()), r: c.r * k });
    if (d.torus) p.torus = { c: o.localToWorld(d.torus.c.clone()), axis: d.torus.axis.clone().transformDirection(o.matrixWorld), R: d.torus.R * k, r: d.torus.r * k };
  }
  const floods = [
    [places.anchor.obj.localToWorld(V(0, 44, 102)), "#ffb347"],
    [places.delta.obj.localToWorld(V(30, 30, 60)), "#ff9ad5"],
    [places.blackbird.obj.localToWorld(V(30, 10, -100)), "#ffb347"],
  ];
  for (const [pos, c] of floods) {
    const l = new THREE.PointLight(c, 1400, 220, 2);
    l.position.copy(pos);
    scene.add(l);
  }

  const field = buildRocks({ count: 380, seed: 3, inner: 430, outer: 950, thick: 170 });
  field.group.position.copy(AT.blackbird);
  scene.add(field.group);
  const rocks = field.rocks.map((k) => ({ c: k.pos.clone().add(AT.blackbird), r: k.r }));
  const pr = rng(31);
  for (let i = 0; i < 7; i++) {
    const piece = buildHulkPiece(i + 1);
    const a = pr() * Math.PI * 2, d = 430 + pr() * 500;
    piece.position.copy(AT.blackbird).add(V(Math.cos(a) * d, (pr() - 0.5) * 160, Math.sin(a) * d));
    piece.rotation.set(pr() * 6, pr() * 6, pr() * 6);
    piece.userData.spin = V(pr() - 0.5, pr() - 0.5, pr() - 0.5).multiplyScalar(0.05);
    scene.add(piece);
    solids.push({ c: piece.position, r: piece.userData.r * 0.5, piece });
  }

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
    pos: ship.position, q: ship.quaternion, vel: V(), throttle: 0.45, energy: 1, hull: 100,
    rate: V(), stick: new THREE.Vector2(), boosting: false, gun: 0, side: 0, lastHit: -9,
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

  // ---------- bolts ----------
  const boltGeo = new THREE.BoxGeometry(0.22, 0.22, 9);
  const boltMats = { player: new THREE.MeshBasicMaterial({ color: hdr("#ffb347", 5), toneMapped: false }), raider: new THREE.MeshBasicMaterial({ color: hdr("#ff3020", 5), toneMapped: false }) };
  const bolts = [];
  for (let i = 0; i < 140; i++) {
    const m = new THREE.Mesh(boltGeo, boltMats.player);
    m.visible = false;
    scene.add(m);
    bolts.push({ m, pos: m.position, vel: V(), prev: V(), life: 0, from: "player" });
  }
  let boltHead = 0;
  function fireBolt(from, pos, dir, inherit) {
    const b = bolts[boltHead];
    boltHead = (boltHead + 1) % bolts.length;
    b.from = from;
    b.m.material = boltMats[from];
    b.pos.copy(pos);
    b.prev.copy(pos);
    b.vel.copy(dir).multiplyScalar(from === "player" ? BOLT.speed : RAIDER.bolt).add(inherit);
    b.life = BOLT.life;
    b.m.visible = true;
    b.m.quaternion.setFromUnitVectors(FWD, dir);
    sparks.emit(pos, inherit, from === "player" ? "#ffcf8a" : "#ff5030", 2, 0.08, 2.5);
  }

  // ---------- raiders ----------
  const raiders = [];
  const debris = [];
  let raidersSpawned = false, killTimer = -1;
  function spawnRaiders() {
    raidersSpawned = true;
    const f = V(0, 0, -1).applyQuaternion(player.q);
    const s = V(1, 0, 0).applyQuaternion(player.q);
    for (let i = 0; i < 3; i++) {
      const obj = buildRaider();
      obj.traverse((m) => { if (m.isMesh && m.material.isMeshStandardMaterial) { m.castShadow = true; } });
      const pos = player.pos.clone().addScaledVector(f, 420 + i * 50).addScaledVector(s, (i - 1) * 70).add(V(0, (i - 1) * 25, 0));
      obj.position.copy(pos);
      qLook(obj.quaternion, V().subVectors(player.pos, pos).normalize());
      scene.add(obj);
      raiders.push({ obj, pos: obj.position, q: obj.quaternion, vel: V(0, 0, -RAIDER.speed).applyQuaternion(obj.quaternion), hp: RAIDER.hp, state: "attack", t: 0, cd: 2 + i * 0.6, burst: 0, roll: 0, flash: 0, evade: V() });
    }
  }
  function clearRaiders() {
    for (const r of raiders) scene.remove(r.obj);
    raiders.length = 0;
  }

  // ---------- fx helpers ----------
  let shake = 0, hurt = 0, tAll = 0;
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
  function killRaider(r) {
    explode(r.pos, r.vel, 1);
    r.obj.updateMatrixWorld(true);
    for (const c of [...r.obj.children]) {
      scene.attach(c);
      debris.push({ o: c, vel: r.vel.clone().multiplyScalar(0.5).add(V().randomDirection().multiplyScalar(10 + Math.random() * 30)), spin: V().randomDirection().multiplyScalar(Math.random() * 4), life: 4 + Math.random() * 3, smoke: Math.random() < 0.4 });
    }
    scene.remove(r.obj);
    raiders.splice(raiders.indexOf(r), 1);
    if (!raiders.length) killTimer = 1.4;
  }
  function damagePlayer(amount, at) {
    player.hull -= amount;
    player.lastHit = tAll;
    hurt = Math.min(1, hurt + amount / 12);
    shake = Math.max(shake, 0.5);
    sparks.burst(at, 30, 30, "#ffd8a0", 0.6, 0.5, 3);
    audio.sfx("hit");
    if (player.hull <= 0) {
      player.hull = 35;
      ui.toast("Hull critical. Emergency field up");
    }
  }

  // ---------- HUD ----------
  let hud = null;
  function buildHud() {
    ui.hud.innerHTML = `<style>${HUD_CSS}</style>
      <div class="vf-vig"></div>
      <div class="vf-cross"></div><div class="vf-aim"></div><div class="vf-lead"></div>
      <div class="vf-mark"><i></i><b></b><u></u></div>
      ${[0, 1, 2].map(() => `<div class="vf-brk" style="display:none"><s></s></div>`).join("")}
      <div class="bars">
        <div class="bar">THROTTLE<i><s></s></i></div>
        <div class="bar" style="--c:#ffb347">BOOST<i><s></s></i></div>
        <div class="bar" style="--c:#7cf0a8">HULL<i><s></s></i></div>
      </div>
      <div class="readout"></div>`;
    const q = (s) => ui.hud.querySelector(s);
    const bars = ui.hud.querySelectorAll(".bar s");
    hud = {
      vig: q(".vf-vig"), aim: q(".vf-aim"), lead: q(".vf-lead"), mark: q(".vf-mark"), label: q(".vf-mark b"), arrow: q(".vf-mark u"),
      brk: [...ui.hud.querySelectorAll(".vf-brk")], thr: bars[0], boost: bars[1], hull: bars[2], readout: q(".readout"), prompt: null,
    };
  }
  const _p = V();
  // world -> screen; off-screen points are pinned to an ellipse at the edge
  function toScreen(world) {
    _p.copy(world).project(camera);
    const behind = _p.z > 1;
    let x = _p.x, y = _p.y;
    if (behind) { x = -x; y = -y; }
    const off = behind || Math.abs(x) > 0.92 || Math.abs(y) > 0.88;
    if (off) {
      const a = Math.atan2(y, x);
      x = Math.cos(a) * 0.9;
      y = Math.sin(a) * 0.84;
    }
    return { x: (x * 0.5 + 0.5) * innerWidth, y: (-y * 0.5 + 0.5) * innerHeight, off, a: Math.atan2(-y, x) };
  }

  // ---------- state ----------
  let target = null, docked = null, inZone = null, prompted = null;
  const camRel = V(), camUp = V(0, 1, 0), camLook = V();

  function place(spawn) {
    const pl = places[spawn];
    let pos, dir;
    if (spawn === "anchor") {
      pos = pl.obj.localToWorld(V(14, 50, 280));
      dir = TO_DELTA.clone();
    } else if (spawn === "delta") {
      pos = pl.dock.pos.clone().addScaledVector(pl.dock.normal, 60).add(V(0, 30, 0));
      dir = V().subVectors(AT.blackbird, pos).normalize();
    } else {
      pos = pl.dock.pos.clone().addScaledVector(pl.dock.normal, 70).add(V(0, 12, 0));
      const home = V().subVectors(AT.anchor, pos).normalize();
      const wreck = V().subVectors(pl.obj.position, pos).normalize();
      dir = home.multiplyScalar(0.3).add(wreck.multiplyScalar(0.7)).normalize();
    }
    player.pos.copy(pos);
    qLook(player.q, dir);
    player.throttle = 0;
    player.vel.set(0, 0, 0);
    player.rate.set(0, 0, 0);
    player.stick.set(0, 0);
    player.energy = 1;
    player.hull = 100;
    camRel.set(0, 5.4, 23).applyQuaternion(player.q);
    camUp.set(0, 1, 0).applyQuaternion(player.q);
  }

  // ---------- update pieces ----------
  const _f = V(), _u = V(), _r = V(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _hit = V(), _n = V();

  function steer(dt) {
    const p = player;
    _f.set(0, 0, -1).applyQuaternion(p.q);
    if (docked) {
      const z = places[docked].dock;
      p.pos.lerp(z.pos, 1 - Math.exp(-dt * 1.5));
      p.vel.multiplyScalar(Math.exp(-dt * 3));
      qLook(_q, z.normal.clone().negate(), Math.abs(z.normal.y) > 0.9 ? V(0, 0, 1) : UP);
      p.q.slerp(_q, 1 - Math.exp(-dt * 1.2));
      p.boosting = false;
      return;
    }
    const m = input.mouse;
    p.stick.x += m.dx * 0.0024;
    p.stick.y += m.dy * 0.0024;
    if (p.stick.length() > 1) p.stick.normalize();
    p.stick.multiplyScalar(Math.exp(-dt * 0.7));
    const dz = (v) => (Math.abs(v) < 0.04 ? 0 : v);
    const want = V(-dz(p.stick.y) * SHIP.pitch, -dz(p.stick.x) * SHIP.yaw, input.axis("KeyD", "KeyA") * SHIP.roll);
    want.y += input.axis("ArrowRight", "ArrowLeft") * SHIP.yaw;
    want.x += input.axis("ArrowDown", "ArrowUp") * SHIP.pitch;
    p.rate.lerp(want, 1 - Math.exp(-dt * 6));
    p.q.multiply(_q.setFromEuler(_e.set(p.rate.x * dt, p.rate.y * dt, p.rate.z * dt))).normalize();

    p.throttle = THREE.MathUtils.clamp(p.throttle + input.axis("KeyS", "KeyW") * dt * 0.6, 0, 1);
    const wasBoost = p.boosting;
    p.boosting = (input.held("ShiftLeft") || input.held("ShiftRight")) && p.energy > 0.02;
    if (p.boosting) p.energy = Math.max(0, p.energy - dt * 0.28);
    else if (!p.boosting) p.energy = Math.min(1, p.energy + dt * 0.12);
    if (p.boosting && !wasBoost) { audio.sfx("boost"); shake = Math.max(shake, 0.25); }
    const speed = SHIP.cruise * Math.max(p.throttle, p.boosting ? 0.6 : 0) * (p.boosting ? SHIP.boost : 1);
    p.vel.lerp(_f.multiplyScalar(speed), 1 - Math.exp(-dt * (p.boosting ? 1.6 : 2.4)));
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
        if (-vn > 12) damagePlayer(Math.min(30, -vn * 0.18), _hit.copy(p.pos).addScaledVector(_n, -SHIP.radius));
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
    if (docked || !input.mouse.left || p.gun > 0) return;
    p.gun = 0.11;
    kestrel.updateMatrixWorld(true);
    const muzzle = kestrel.localToWorld(kestrel.userData.muzzles[p.side].clone());
    p.side ^= 1;
    _f.set(0, 0, -1).applyQuaternion(p.q);
    // converge on a point ahead, or on a raider near the crosshair
    const aim = V().copy(p.pos).addScaledVector(_f, 260);
    let best = 0.12;
    for (const r of raiders) {
      const d = r.pos.distanceTo(p.pos);
      if (d > 700) continue;
      const lead = r.pos.clone().addScaledVector(r.vel, d / BOLT.speed);
      const a = _f.angleTo(_r.subVectors(lead, p.pos));
      if (a < best) { best = a; aim.copy(lead); }
    }
    fireBolt("player", muzzle, aim.sub(muzzle).normalize(), p.vel);
    audio.sfx("laser");
  }

  function updateBolts(dt) {
    for (const b of bolts) {
      if (b.life <= 0) continue;
      b.life -= dt;
      b.prev.copy(b.pos);
      b.pos.addScaledVector(b.vel, dt);
      if (b.life <= 0) { b.m.visible = false; continue; }
      let hit = null;
      if (b.from === "player") {
        for (const r of raiders) {
          if (segHit(b.prev, b.pos, r.pos, RAIDER.radius, _hit)) {
            hit = _hit;
            r.hp -= 1;
            r.flash = 1;
            sparks.burst(_hit, 24, 40, "#ffcf8a", 1.8, 0.5, 4);
            if (r.hp <= 0) killRaider(r);
            else { audio.sfx("hit"); if (r.state === "attack" && Math.random() < 0.5) { r.state = "evade"; r.t = 1.5; r.evade.randomDirection(); } }
            break;
          }
        }
      } else if (segHit(b.prev, b.pos, player.pos, SHIP.radius, _hit)) {
        hit = _hit;
        damagePlayer(5, _hit);
      }
      if (!hit) {
        for (const list of [rocks, solids]) {
          for (const k of list) {
            if (Math.abs(k.c.x - b.pos.x) > k.r + 20) continue;
            if (segHit(b.prev, b.pos, k.c, k.r * 0.92, _hit)) { hit = _hit; sparks.burst(_hit, 14, 25, "#ffcf8a", 1.4, 0.45, 3); break; }
          }
          if (hit) break;
        }
      }
      if (hit) { b.life = 0; b.m.visible = false; }
    }
  }

  function updateRaiders(dt) {
    const talking = ui.talking;
    for (const r of [...raiders]) {
      _f.set(0, 0, -1).applyQuaternion(r.q);
      const to = V().subVectors(player.pos, r.pos);
      const dist = to.length();
      let want;
      if (r.state === "attack") {
        want = to.clone().addScaledVector(player.vel, dist / RAIDER.bolt).normalize();
        if (dist < 80) { r.state = "evade"; r.t = 2 + Math.random() * 1.5; r.evade.copy(_f).add(V().randomDirection().multiplyScalar(0.9)).normalize(); }
      } else {
        want = r.evade.clone();
        if ((r.t -= dt) <= 0) r.state = "attack";
      }
      for (const o of raiders) {
        if (o === r) continue;
        const d = r.pos.distanceTo(o.pos);
        if (d < 60) want.addScaledVector(V().subVectors(r.pos, o.pos).normalize(), (60 - d) / 60);
      }
      for (const k of rocks) {
        const d = k.c.distanceTo(r.pos) - k.r;
        if (d < 50 && _r.subVectors(k.c, r.pos).dot(_f) > 0) want.addScaledVector(_r.normalize(), -(50 - d) / 25);
      }
      want.normalize();
      const ang = _f.angleTo(want);
      if (ang > 1e-4) {
        const axis = V().crossVectors(_f, want).normalize();
        const step = Math.min(ang, RAIDER.turn * dt);
        r.q.premultiply(_q.setFromAxisAngle(axis, step));
        r.roll += (THREE.MathUtils.clamp(axis.dot(V(0, 1, 0).applyQuaternion(r.q)) * 1.2, -1, 1) - r.roll) * (1 - Math.exp(-dt * 3));
      }
      r.obj.rotateZ(r.roll * dt * 0.6);
      const speed = r.state === "attack" && dist > 300 ? RAIDER.chase : RAIDER.speed;
      _f.set(0, 0, -1).applyQuaternion(r.q);
      r.vel.lerp(_f.clone().multiplyScalar(speed), 1 - Math.exp(-dt * 2));
      r.pos.addScaledVector(r.vel, dt);
      r.obj.userData.setThrust(dist > 300 ? 1 : 0.6);
      for (const e of r.obj.userData.engines) {
        const w = r.obj.localToWorld(e.clone());
        exhaust.emit(w, r.vel.clone().multiplyScalar(0.7).addScaledVector(_f, -25), "#ff5a2a", 1.4, 0.45, 2.2);
      }
      r.cd -= dt;
      if (!talking && r.state === "attack" && dist < 480 && _f.angleTo(to) < 0.16 && r.cd <= 0) {
        const dir = _f.clone().add(V().randomDirection().multiplyScalar(0.03)).normalize();
        fireBolt("raider", r.obj.localToWorld(r.obj.userData.muzzle.clone()), dir, r.vel);
        audio.sfx("laser");
        r.burst = (r.burst + 1) % 3;
        r.cd = r.burst ? 0.22 : 1.3 + Math.random();
      }
      if (r.flash > 0) r.flash -= dt * 4;
    }
    if (killTimer > 0 && (killTimer -= dt) <= 0) {
      killTimer = -1;
      story.emit("kill:raiders");
    }
  }

  function updateFx(dt) {
    for (let i = debris.length - 1; i >= 0; i--) {
      const d = debris[i];
      d.life -= dt;
      d.o.position.addScaledVector(d.vel, dt);
      d.o.rotation.x += d.spin.x * dt;
      d.o.rotation.y += d.spin.y * dt;
      d.o.rotation.z += d.spin.z * dt;
      if (d.smoke && d.life > 3) sparks.emit(d.o.getWorldPosition(_r), d.vel.clone().multiplyScalar(0.2), "#ff7a30", 4, 0.9, 1.6);
      if (d.life < 1) d.o.scale.setScalar(Math.max(0.001, d.life));
      if (d.life <= 0) { scene.remove(d.o); debris.splice(i, 1); }
    }
    for (let i = shocks.length - 1; i >= 0; i--) {
      const s = shocks[i];
      s.t += dt;
      s.s.scale.setScalar(10 + s.t * 160 * s.k);
      s.s.material.opacity = Math.max(0, 1 - s.t / 0.7);
      if (s.t > 0.7) { scene.remove(s.s); shocks.splice(i, 1); }
    }
    flash.intensity *= Math.exp(-dt * 7);
    // engine exhaust
    const p = player;
    const thr = p.boosting ? 1 : p.throttle;
    kestrel.userData.setThrust(docked ? 0.05 : p.boosting ? 1 : 0.12 + p.throttle * 0.55);
    kestrel.userData.lights.strobe.visible = tAll % 1.2 < 0.06;
    _f.set(0, 0, -1).applyQuaternion(p.q);
    kestrel.updateMatrixWorld(true);
    if (!docked) {
      for (const e of kestrel.userData.engines) {
        const w = kestrel.localToWorld(e.clone());
        for (let k = 0; k < (p.boosting ? 3 : 1); k++) {
          exhaust.emit(w.clone().add(V().randomDirection().multiplyScalar(0.25)), p.vel.clone().multiplyScalar(0.8).addScaledVector(_f, -(12 + thr * 40)).add(V().randomDirection().multiplyScalar(2.5)), p.boosting ? "#ffd29a" : "#7fd8ff", 0.4 + thr * 0.5, 0.22 + thr * 0.25, 0.9);
        }
      }
    }
    sparks.update(dt);
    exhaust.update(dt);
    dust.update(dt, camera.position);
    const g = THREE.MathUtils.clamp(1 - (p.pos.distanceTo(AT.blackbird) - 900) / 400, 0, 1);
    grit.points.material.uniforms.uOp.value = 0.6 * g;
    grit.points.visible = g > 0;
    grit.update(dt, camera.position);
  }

  function updateCamera(dt) {
    const p = player;
    const boostK = p.boosting ? 1 : 0;
    _r.set(0, 5.4, 23 + boostK * 6).applyQuaternion(p.q);
    camRel.lerp(_r, 1 - Math.exp(-dt * 5));
    _u.set(0, 1, 0).applyQuaternion(p.q);
    camUp.lerp(_u, 1 - Math.exp(-dt * 4)).normalize();
    camera.position.copy(p.pos).add(camRel);
    shake *= Math.exp(-dt * 3.5);
    if (shake > 0.01) camera.position.add(V().randomDirection().multiplyScalar(shake * 0.8));
    _f.set(0, 0, -1).applyQuaternion(p.q);
    camLook.copy(p.pos).addScaledVector(_f, 40).addScaledVector(_u, 2.5);
    camera.up.copy(camUp);
    camera.lookAt(camLook);
    const fov = 64 + Math.min(1, p.vel.length() / (SHIP.cruise * SHIP.boost)) * 14;
    if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * (1 - Math.exp(-dt * 3)); camera.updateProjectionMatrix(); }
    // visual bank into turns, kept off the flight frame so the horizon stays put
    bank.rotation.z += (p.rate.y * 0.45 - bank.rotation.z) * (1 - Math.exp(-dt * 4));
    bank.rotation.x += (p.rate.x * 0.08 - bank.rotation.x) * (1 - Math.exp(-dt * 4));
    sun.target.position.copy(p.pos);
    sun.position.copy(p.pos).addScaledVector(SUN_DIR, 200);
    sky.update(dt, camera.position);
    streaks(camera.position, p.vel);
  }

  function updateNav() {
    inZone = null;
    for (const [id, pl] of Object.entries(places)) {
      const active = target === id && !docked;
      const d = player.pos.distanceTo(pl.dock.pos);
      pl.zone.tick(tAll, active, THREE.MathUtils.clamp((d - 10) / 90, 0.12, 1));
      if (active && d < ZONE_R) inZone = id;
    }
    const want = inZone ? `Dock at ${places[inZone].label.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())}` : null;
    if (want !== prompted) { ui.prompt(want, "F"); prompted = want; }
    if (inZone && input.hit("KeyF")) {
      docked = inZone;
      audio.sfx("dock");
      ui.prompt(null);
      prompted = null;
      if (!story.emit(`dock:${inZone}`)) docked = null;
    }
  }

  function updateHud() {
    if (!hud) return;
    const p = player;
    hud.vig.style.opacity = hurt.toFixed(2);
    hurt *= 0.94;
    const sx = innerWidth / 2 + p.stick.x * Math.min(innerWidth, innerHeight) * 0.22;
    const sy = innerHeight / 2 + p.stick.y * Math.min(innerWidth, innerHeight) * 0.22;
    hud.aim.style.transform = `translate(${sx - innerWidth / 2}px, ${sy - innerHeight / 2}px)`;
    hud.thr.style.width = `${(docked ? 0 : p.throttle) * 100}%`;
    hud.boost.style.width = `${p.energy * 100}%`;
    hud.hull.style.width = `${Math.max(0, p.hull)}%`;
    hud.hull.parentElement.parentElement.style.setProperty("--c", p.hull < 35 ? "#ff4a3a" : "#7cf0a8");

    const pl = places[target];
    if (pl) {
      const d = player.pos.distanceTo(pl.dock.pos);
      const s = toScreen(pl.dock.pos);
      hud.mark.style.display = "block";
      hud.mark.style.setProperty("--mc", pl.color);
      hud.mark.style.transform = `translate(${s.x}px, ${s.y}px)`;
      hud.mark.classList.toggle("off", s.off);
      hud.mark.classList.toggle("zone", !!inZone);
      hud.arrow.style.transform = `rotate(${s.a}rad)`;
      hud.label.textContent = docked ? `${pl.label}  ·  DOCKED` : inZone ? `${pl.label}  ·  PRESS F TO DOCK` : `${pl.label}  ·  ${fmtDist(d)}`;
    } else hud.mark.style.display = "none";

    hud.brk.forEach((b, i) => {
      const r = raiders[i];
      if (!r) { b.style.display = "none"; return; }
      const s = toScreen(r.pos);
      b.style.display = s.off ? "none" : "block";
      b.style.transform = `translate(${s.x}px, ${s.y}px)`;
      b.firstElementChild.style.transform = `scaleX(${r.hp / RAIDER.hp})`;
    });
    let near = null, nd = 800;
    for (const r of raiders) { const d = r.pos.distanceTo(p.pos); if (d < nd) { nd = d; near = r; } }
    if (near) {
      const s = toScreen(_r.copy(near.pos).addScaledVector(near.vel, nd / BOLT.speed).addScaledVector(p.vel, -nd / BOLT.speed));
      hud.lead.style.display = s.off ? "none" : "block";
      hud.lead.style.transform = `translate(${s.x}px, ${s.y}px)`;
    } else hud.lead.style.display = "none";

    const tgt = pl ? `${pl.label}  ${fmtDist(player.pos.distanceTo(pl.dock.pos))}` : raiders.length ? `HOSTILES  ${raiders.length}` : "";
    hud.readout.textContent = `VEL ${Math.round(p.vel.length()).toString().padStart(3)} m/s   THR ${Math.round(p.throttle * 100)}%${p.boosting ? "   BOOST" : ""}\n${tgt}`;
  }

  return {
    scene,
    camera,
    look: { bloom: [0.85, 0.5, 0.8], exposure: 1.05 },
    // harness handle: scratch checks drive the ship and read state through this
    debug: { player, places, raiders, camera, AT },
    enter(spawn) {
      clearRaiders();
      for (const d of debris) scene.remove(d.o);
      for (const s of shocks) scene.remove(s.s);
      debris.length = shocks.length = 0;
      for (const b of bolts) { b.life = 0; b.m.visible = false; }
      raidersSpawned = false;
      killTimer = -1;
      docked = null;
      prompted = null;
      place(places[spawn] ? spawn : "anchor");
      target = story.beat?.target ?? null;
      buildHud();
      ui.reticle(false);
      updateCamera(1);
    },
    exit() {
      audio.set("throttle", 0);
      audio.set("boost", 0);
      ui.prompt(null);
      hud = null;
    },
    onBeat(beat, id) {
      target = beat.target;
      if (docked && docked !== target) {
        docked = null;
        player.throttle = 0;
        player.vel.set(0, 0, 0);
      }
      if (id === "ambush" && !raidersSpawned) spawnRaiders();
      if (id !== "ambush") { clearRaiders(); killTimer = -1; }
    },
    update(dt) {
      tAll += dt;
      steer(dt);
      player.pos.addScaledVector(player.vel, dt);
      collide(dt);
      if (tAll - player.lastHit > 3) player.hull = Math.min(100, player.hull + dt * 2);
      guns(dt);
      updateRaiders(dt);
      updateBolts(dt);
      for (const pl of Object.values(places)) pl.obj.userData.tick(tAll);
      field.tick(tAll);
      for (const s of solids) if (s.piece) { s.piece.rotation.x += s.piece.userData.spin.x * dt; s.piece.rotation.y += s.piece.userData.spin.y * dt; }
      updateNav();
      updateCamera(dt);
      updateFx(dt);
      updateHud();
      audio.set("throttle", docked ? 0 : Math.min(1, player.vel.length() / SHIP.cruise));
      audio.set("boost", player.boosting ? 1 : 0);
    },
  };
}
