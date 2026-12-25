import * as THREE from "three";
import { buildRaider, buildLancer, buildMule, buildTithe, buildMine, buildPickup } from "./ships.js";

// Everything that shoots, gets shot, or is worth flying into. space.js owns
// the player's ship and tells this module when a fight starts; this module
// reports back through `on` { hurt(amount, at, cause), cleared(), bossDown() }.

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const FWD = V(0, 0, -1), UP = V(0, 1, 0), ZERO = V();
const hdr = (c, k) => new THREE.Color(c).multiplyScalar(k);
const rand = (a, b) => a + Math.random() * (b - a);
const _seg = V(), _w = V(), _f = V(), _r = V(), _hit = V(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();

export const BOLT_SPEED = 720;
const KINDS = {
  jackal: { build: buildRaider, hp: 6, r: 7.5, turn: 1.3, speed: 105, chase: 170, drop: 8, label: "Jackal" },
  lancer: { build: buildLancer, hp: 9, r: 8, turn: 0.95, speed: 60, chase: 60, drop: 12, label: "Lancer" },
  mule: { build: buildMule, hp: 20, r: 9.5, turn: 0.5, speed: 48, chase: 48, drop: 16, label: "Mule" },
};
const ENEMY_BOLT = 380;

// Segment p0->p1 against a sphere: the closest point if inside, else null.
export function segHit(p0, p1, c, r, out) {
  _seg.subVectors(p1, p0);
  const k = THREE.MathUtils.clamp(_w.subVectors(c, p0).dot(_seg) / (_seg.lengthSq() || 1e-9), 0, 1);
  out.copy(p0).addScaledVector(_seg, k);
  return out.distanceToSquared(c) < r * r ? out : null;
}

export function createCombat({ scene, player, sparks, exhaust, explode, rocks, solids, audio, game, on }) {
  const enemies = [], rockets = [], mines = [], pickups = [], debris = [], waves = [];
  let boss = null, waveT = 0, fighting = false, clearT = -1, time = 0;

  // ---------- bolts ----------
  const boltGeo = new THREE.BoxGeometry(0.24, 0.24, 9);
  const mats = { player: new THREE.MeshBasicMaterial({ color: hdr("#ffd08a", 4), toneMapped: false }), enemy: new THREE.MeshBasicMaterial({ color: hdr("#ff3a20", 5), toneMapped: false }) };
  const bolts = Array.from({ length: 280 }, () => {
    const m = new THREE.Mesh(boltGeo, mats.player);
    m.visible = false;
    scene.add(m);
    return { m, pos: m.position, prev: V(), vel: V(), life: 0, mine: false, dmg: 1 };
  });
  let head = 0;
  function bolt(mine, pos, dir, inherit, { speed = mine ? BOLT_SPEED : ENEMY_BOLT, dmg = mine ? 1 : 9 } = {}) {
    const b = bolts[head];
    head = (head + 1) % bolts.length;
    Object.assign(b, { mine, dmg, life: mine ? 1.2 : 2.6 });
    b.m.material = mine ? mats.player : mats.enemy;
    b.pos.copy(pos);
    b.prev.copy(pos);
    b.vel.copy(dir).multiplyScalar(speed).add(inherit);
    b.m.visible = true;
    b.m.quaternion.setFromUnitVectors(FWD, dir);
    sparks.emit(pos, inherit, mine ? "#ffcf8a" : "#ff5030", 2, 0.08, 2);
  }

  // ---------- spawning ----------
  function spawn(kind, pos) {
    const k = KINDS[kind];
    const obj = k.build();
    obj.position.copy(pos);
    obj.quaternion.setFromRotationMatrix(_m.lookAt(ZERO, _r.subVectors(player.pos, pos), UP));
    scene.add(obj);
    enemies.push({ kind, ...k, obj, pos: obj.position, q: obj.quaternion, max: k.hp, vel: V(0, 0, -k.speed).applyQuaternion(obj.quaternion), state: "attack", t: 0, cd: rand(1.4, 2.6), burst: 0, roll: 0, side: Math.random() < 0.5 ? -1 : 1, evade: V(), line: null, aim: V() });
  }
  // A wave arrives from ahead, spread out, so nothing opens fire from behind.
  function sendWave(kinds) {
    const f = V(0, 0, -1).applyQuaternion(player.q), s = V(1, 0, 0).applyQuaternion(player.q);
    kinds.forEach((k, i) => spawn(k, player.pos.clone().addScaledVector(f, 430 + (k === "lancer" ? 120 : 0) + i * 30).addScaledVector(s, (i - (kinds.length - 1) / 2) * 110).add(V(0, rand(-40, 40), 0))));
  }
  function fight(list) {
    fighting = true;
    waves.push(...list);
    waveT = 0.6;
  }
  // `lost`: turrets already shot off on an earlier try. They stay off.
  function spawnBoss(lost = []) {
    fighting = true;
    const obj = buildTithe();
    const f = V(0, 0, -1).applyQuaternion(player.q);
    obj.position.copy(player.pos).addScaledVector(f, 620).add(V(0, 60, 0));
    obj.quaternion.setFromRotationMatrix(_m.lookAt(ZERO, _r.subVectors(player.pos, obj.position), UP));
    scene.add(obj);
    boss = {
      obj, pos: obj.position, q: obj.quaternion, vel: V(), phase: 1, core: 42, coreMax: 42, cd: 3, rocketCd: 7, side: 1,
      turrets: obj.userData.turrets.map((t, i) => ({ ...t, hp: 11, max: 11, r: 4.6, cd: 2 + i * 0.7, burst: 0, pos: V() })),
      vents: obj.userData.vents.map((v) => ({ group: v, r: 9.5, pos: V() })),
      spheres: obj.userData.spheres.map((s) => ({ ...s, pos: V() })),
    };
    boss.turrets.forEach((t, i) => { if (lost.includes(i)) { t.hp = 0; t.head.visible = t.eye.visible = false; } });
    if (lost.length === boss.turrets.length) openVents();
    placeBossParts();
  }
  function openVents() {
    boss.phase = 2;
    boss.cd = 2.5;
    for (const v of boss.vents) v.group.visible = true;
  }
  function placeBossParts() {
    boss.obj.updateMatrixWorld(true);
    for (const t of [...boss.turrets, ...boss.vents]) t.group.getWorldPosition(t.pos);
    for (const s of boss.spheres) s.pos.copy(s.c).applyMatrix4(boss.obj.matrixWorld);
  }
  function addMine(pos) {
    const obj = buildMine();
    obj.position.copy(pos);
    scene.add(obj);
    mines.push({ obj, pos: obj.position, r: 4, fuse: -1, phase: Math.random() * 2 });
  }
  function addPickup(kind, pos, value, vel = V()) {
    const obj = buildPickup(kind);
    obj.position.copy(pos);
    obj.rotation.set(Math.random() * 6, Math.random() * 6, 0);
    scene.add(obj);
    pickups.push({ kind, obj, pos: obj.position, value, vel: vel.clone() });
  }

  // ---------- damage ----------
  const remove = (list, x) => { const i = list.indexOf(x); if (i >= 0) list.splice(i, 1); scene.remove(x.obj); };
  const dropLine = (e) => { if (e.line) { scene.remove(e.line); e.line.geometry.dispose(); e.line = null; } };
  function kill(e) {
    explode(e.pos, e.vel, e.kind === "jackal" ? 1 : 1.35);
    dropLine(e);
    e.obj.updateMatrixWorld(true);
    for (const c of [...e.obj.children]) {
      scene.attach(c);
      debris.push({ o: c, vel: e.vel.clone().multiplyScalar(0.5).add(V().randomDirection().multiplyScalar(rand(10, 40))), spin: V().randomDirection().multiplyScalar(rand(0, 4)), life: rand(3, 6), smoke: Math.random() < 0.3 });
    }
    remove(enemies, e);
    game.run.stats.kills++;
    addPickup("salvage", e.pos, e.drop, e.vel.clone().multiplyScalar(0.12));
    if (player.hull < 45 || Math.random() < 0.3) addPickup("repair", e.pos.clone().add(V(8, 4, 0)), 30, e.vel.clone().multiplyScalar(0.1));
  }
  function damage(e, n, dir, missile) {
    // the mule's blade turns bolts from the front; missiles go through it
    if (e.kind === "mule" && !missile && dir.dot(_f.set(0, 0, -1).applyQuaternion(e.q)) < -0.45) { audio.sfx("ping"); return; }
    e.hp -= n;
    if (e.hp <= 0) { kill(e); return; }
    audio.sfx("hit");
    if (e.kind === "jackal" && e.state === "attack" && Math.random() < 0.35) { e.state = "evade"; e.t = 1.5; e.evade.randomDirection(); }
  }
  function killTurret(t) {
    explode(t.pos, boss.vel, 1);
    t.head.visible = t.eye.visible = false;
    game.run.stats.kills++;
    addPickup("repair", t.pos.clone().addScaledVector(_r.subVectors(player.pos, t.pos).normalize(), 25), 25);
    if (boss.turrets.some((x) => x.hp > 0)) return;
    openVents();
    sendWave(["jackal", "jackal"]);
    on.phase?.();
  }
  function hurtBoss(n) {
    boss.core -= n;
    if (boss.core > 0) { audio.sfx("hit"); return; }
    boss.phase = 3;
    boss.obj.userData.setThrust(0);
    for (const v of boss.vents) { explode(v.pos, boss.vel, 1.3); v.group.visible = false; }
    for (const e of [...enemies]) kill(e);
    for (const r of [...rockets]) if (!r.mine) remove(rockets, r);
    fighting = false;
    on.bossDown();
  }
  // Orren's end, if the player asks for it.
  function finishBoss() {
    if (!boss) return;
    for (const s of boss.spheres) explode(s.pos, V().randomDirection().multiplyScalar(20), 1.8);
    scene.remove(boss.obj);
    boss = null;
  }

  // Every solid thing a player's shot can hit this frame.
  function struck(p0, p1, dmg, dir, missile) {
    for (const e of enemies) if (segHit(p0, p1, e.pos, e.r, _hit)) { damage(e, dmg, dir, missile); return true; }
    for (const m of mines) if (segHit(p0, p1, m.pos, m.r, _hit)) { blow(m); return true; }
    for (const r of rockets) if (!r.mine && segHit(p0, p1, r.pos, 4.5, _hit)) { sparks.burst(r.pos, 60, 50, "#ffb060", 2.5, 0.6, 3); remove(rockets, r); return true; }
    if (boss) {
      if (boss.phase === 1) for (const t of boss.turrets) if (t.hp > 0 && segHit(p0, p1, t.pos, t.r, _hit)) {
        t.hp -= dmg;
        t.hp > 0 ? audio.sfx("hit") : killTurret(t);
        return true;
      }
      if (boss.phase === 2) for (const v of boss.vents) if (segHit(p0, p1, v.pos, v.r, _hit)) { hurtBoss(dmg); return true; }
      for (const s of boss.spheres) if (segHit(p0, p1, s.pos, s.r, _hit)) { audio.sfx("ping"); return "armour"; }
    }
    return false;
  }
  function blow(m) {
    explode(m.pos, ZERO, 0.8);
    const at = m.pos.clone();
    remove(mines, m);
    if (player.pos.distanceTo(at) < 48) on.hurt(30, at, "mine");
    for (const e of [...enemies]) if (e.pos.distanceTo(at) < 55) damage(e, 8, V(0, 1, 0), true);
    for (const o of mines) if (o.fuse < 0 && o.pos.distanceTo(at) < 60) o.fuse = 0.25;
  }
  function rockAlong(p0, p1) {
    for (const list of [rocks, solids]) for (const k of list) if (segHit(p0, p1, k.c, k.r * 0.95, _hit)) return true;
    return false;
  }

  function updateBolts(dt) {
    for (const b of bolts) {
      if (b.life <= 0) continue;
      b.life -= dt;
      b.prev.copy(b.pos);
      b.pos.addScaledVector(b.vel, dt);
      let hit = b.life <= 0;
      if (!hit && b.mine) {
        const what = struck(b.prev, b.pos, b.dmg, _r.copy(b.vel).normalize(), false);
        if (what) {
          hit = true;
          if (what !== "armour") game.run.stats.hits++;
          sparks.burst(_hit, what === "armour" ? 8 : 20, 36, "#ffcf8a", 1.6, 0.45, 3);
        }
      } else if (!hit && player.dodge <= 0 && segHit(b.prev, b.pos, player.pos, 5.5, _hit)) {
        hit = true;
        on.hurt(b.dmg, _hit, "bolt");
      }
      if (!hit) for (const list of [rocks, solids]) for (const k of list) {
        if (Math.abs(k.c.x - b.pos.x) > k.r + 20 || Math.abs(k.c.z - b.pos.z) > k.r + 20) continue;
        if (segHit(b.prev, b.pos, k.c, k.r * 0.9, _hit)) { hit = true; sparks.burst(_hit, 10, 22, "#ffcf8a", 1.3, 0.4, 2.5); break; }
      }
      if (hit) { b.life = 0; b.m.visible = false; }
    }
  }

  // ---------- rockets, both sides ----------
  const rocketGeo = new THREE.CylinderGeometry(0.35, 0.5, 3.4, 10).rotateX(Math.PI / 2);
  const rocketMat = { true: new THREE.MeshStandardMaterial({ color: "#e9e4d6", roughness: 0.5 }), false: new THREE.MeshStandardMaterial({ color: "#b3301c", emissive: "#ff2a10", emissiveIntensity: 0.6 }) };
  function rocket(mine, pos, dir, target) {
    const obj = new THREE.Mesh(rocketGeo, rocketMat[mine]);
    obj.position.copy(pos);
    scene.add(obj);
    rockets.push({ obj, pos: obj.position, mine, target, dir: dir.clone().normalize(), speed: mine ? 160 : 90, life: mine ? 5 : 8 });
    audio.sfx("missile");
  }
  const alive = (t) => t && (t.hp === undefined ? boss?.phase === 2 && boss.vents.includes(t) : t.hp > 0);
  function updateRockets(dt) {
    for (const r of [...rockets]) {
      r.speed = Math.min(r.mine ? 420 : 150, r.speed + dt * (r.mine ? 380 : 60));
      const goal = r.mine ? (alive(r.target) ? r.target.pos : null) : player.dodge > 0 ? null : player.pos;
      if (goal) {
        _r.subVectors(goal, r.pos).normalize();
        const a = r.dir.angleTo(_r);
        if (a > 1e-3) r.dir.lerp(_r, Math.min(1, ((r.mine ? 3.4 : 0.95) * dt) / a)).normalize();
      }
      const prev = r.pos.clone();
      r.pos.addScaledVector(r.dir, r.speed * dt);
      r.obj.quaternion.setFromUnitVectors(FWD, r.dir);
      exhaust.emit(r.pos.clone().addScaledVector(r.dir, -2), V().randomDirection().multiplyScalar(4), r.mine ? "#ffd9a0" : "#ff5a2a", 2, 0.7, 1.6);
      let done = (r.life -= dt) <= 0;
      if (!done && r.mine) done = !!struck(prev, r.pos, 8, r.dir, true);
      else if (!done && player.dodge <= 0 && segHit(prev, r.pos, player.pos, 8, _hit)) { done = true; on.hurt(26, _hit, "rocket"); }
      if (!done) done = rockAlong(prev, r.pos);
      if (done && rockets.includes(r)) { sparks.burst(r.pos, 80, 60, "#ffb060", 3.4, 0.7, 3); remove(rockets, r); }
    }
  }

  // ---------- pilots ----------
  const lead = (from, speed) => player.pos.clone().addScaledVector(player.vel, from.distanceTo(player.pos) / speed);
  function turn(e, want, rate, dt) {
    _f.set(0, 0, -1).applyQuaternion(e.q);
    const a = _f.angleTo(want);
    if (a > 1e-4) {
      const axis = _r.crossVectors(_f, want);
      if (axis.lengthSq() < 1e-8) axis.set(0, 1, 0).applyQuaternion(e.q);
      e.q.premultiply(_q.setFromAxisAngle(axis.normalize(), Math.min(a, rate * dt)));
    }
    return a;
  }
  function avoid(e, want) {
    for (const o of enemies) {
      const d = o === e ? 99 : e.pos.distanceTo(o.pos);
      if (d < 60) want.addScaledVector(_r.subVectors(e.pos, o.pos).normalize(), (60 - d) / 60);
    }
    _f.set(0, 0, -1).applyQuaternion(e.q);
    for (const list of [rocks, solids]) for (const k of list) {
      const d = k.c.distanceTo(e.pos) - k.r;
      if (d < 50 && _r.subVectors(k.c, e.pos).dot(_f) > 0) want.addScaledVector(_r.normalize(), -(50 - d) / 22);
    }
    return want.normalize();
  }

  function flyJackal(e, dt, to, dist) {
    let want;
    if (e.state === "attack") {
      want = lead(e.pos, ENEMY_BOLT).sub(e.pos).normalize();
      if (dist < 85) { e.state = "evade"; e.t = rand(1.8, 3); e.evade.set(0, 0, -1).applyQuaternion(e.q).add(V().randomDirection().multiplyScalar(0.9)).normalize(); }
    } else {
      want = e.evade.clone();
      if ((e.t -= dt) <= 0) e.state = "attack";
    }
    const off = turn(e, avoid(e, want), e.turn, dt);
    e.vel.lerp(_f.set(0, 0, -1).applyQuaternion(e.q).multiplyScalar(e.state === "attack" && dist > 300 ? e.chase : e.speed), 1 - Math.exp(-dt * 2));
    if (e.state === "attack" && dist < 460 && off < 0.17 && e.cd <= 0) {
      const dir = _f.set(0, 0, -1).applyQuaternion(e.q).add(V().randomDirection().multiplyScalar(0.022)).normalize();
      bolt(false, e.obj.localToWorld(e.obj.userData.muzzle.clone()), dir, ZERO);
      audio.sfx("laser");
      e.burst = (e.burst + 1) % 4;
      e.cd = e.burst ? 0.16 : rand(1.4, 2.3) * game.rules.cadence;
    }
  }

  // Aims for a second and a half with a visible line, then freezes the line
  // just before firing: that pause is the player's cue to move or hide.
  function flyLancer(e, dt, to, dist) {
    turn(e, to.clone().normalize(), e.state === "charge" && e.t < 0.45 ? 0 : e.turn, dt);
    const strafe = _w.crossVectors(to, UP).normalize().multiplyScalar(e.side * 0.8);
    if (dist > 520) strafe.addScaledVector(to, 1 / dist);
    if (dist < 280) strafe.addScaledVector(to, -1.4 / dist);
    e.vel.lerp(avoid(e, strafe.clone()).multiplyScalar(e.state === "charge" ? e.speed * 0.25 : e.speed), 1 - Math.exp(-dt * 1.4));
    const muzzle = e.obj.localToWorld(e.obj.userData.muzzle.clone());
    if (e.state !== "charge") {
      if (e.cd <= 0 && dist < 800) {
        e.state = "charge";
        e.t = 1.7;
        e.line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([muzzle, muzzle]), new THREE.LineBasicMaterial({ color: hdr("#ff5a30", 1.5), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
        e.line.frustumCulled = false;
        scene.add(e.line);
        audio.sfx("charge");
      }
      return;
    }
    e.t -= dt;
    if (e.t > 0.45) e.aim.subVectors(lead(e.pos, 2400), muzzle).normalize();
    const end = muzzle.clone().addScaledVector(e.aim, 1100);
    e.line.geometry.setFromPoints([muzzle, end]);
    e.line.material.color.copy(hdr(e.t > 0.45 ? "#ff5a30" : "#fff2d8", e.t > 0.45 ? 1 + (1.7 - e.t) : 3.5));
    e.obj.userData.eye.scale.setScalar(3 + (1.7 - e.t) * 5);
    if (e.t > 0) return;
    e.state = "attack";
    e.cd = rand(2.6, 4) * game.rules.cadence;
    e.side *= -1;
    e.obj.userData.eye.scale.setScalar(3);
    dropLine(e);
    audio.sfx("beam");
    for (let d = 0; d < 900; d += 7) sparks.emit(muzzle.clone().addScaledVector(e.aim, d), V().randomDirection().multiplyScalar(3), "#ffd0a0", 2.6, rand(0.25, 0.6), 3);
    if (player.dodge <= 0 && segHit(muzzle, end, player.pos, 7, _hit) && !rockAlong(muzzle, player.pos)) on.hurt(38, player.pos.clone(), "beam");
  }

  function flyMule(e, dt, to, dist) {
    const off = turn(e, to.clone().normalize(), e.turn, dt);
    e.vel.lerp(avoid(e, to.clone().normalize()).multiplyScalar(dist < 160 ? 5 : e.speed), 1 - Math.exp(-dt));
    if (e.cd > 0 || off > 0.8 || dist > 750) return;
    e.cd = rand(4.5, 6) * game.rules.cadence;
    for (const s of [-1, 1]) rocket(false, e.obj.localToWorld(V(s * 4.6, 2, -2)), V(s * 0.5, 0.35, -1).applyQuaternion(e.q));
  }
  const PILOT = { jackal: flyJackal, lancer: flyLancer, mule: flyMule };

  function updateEnemies(dt) {
    for (const e of [...enemies]) {
      const to = V().subVectors(player.pos, e.pos), dist = to.length();
      e.cd -= dt;
      PILOT[e.kind](e, dt, to, dist);
      e.pos.addScaledVector(e.vel, dt);
      e.obj.userData.setThrust(e.vel.length() > e.speed * 0.9 ? 0.9 : 0.45);
      const back = _f.set(0, 0, 1).applyQuaternion(e.q).multiplyScalar(25);
      for (const n of e.obj.userData.engines) exhaust.emit(e.obj.localToWorld(n.clone()), e.vel.clone().multiplyScalar(0.7).add(back), "#ff6a30", 1.4, 0.4, 1.8);
    }
  }

  function updateBoss(dt) {
    if (!boss) return;
    const b = boss, to = V().subVectors(player.pos, b.pos), dist = to.length();
    if (b.phase === 3) {
      b.vel.multiplyScalar(Math.exp(-dt * 0.3));
      b.obj.rotateZ(dt * 0.05);
      if (Math.random() < dt * 6) sparks.burst(b.spheres[(Math.random() * 6) | 0].pos, 14, 20, "#ff9a4a", 2.4, 1.1, 2);
    } else {
      // circle the player broadside, which is where its guns and vents are
      const ring = _w.crossVectors(to, UP).normalize().multiplyScalar(b.side).addScaledVector(to, THREE.MathUtils.clamp((dist - 280) / 160, -1, 1.5) / dist).normalize();
      turn(b, ring.clone(), 0.3, dt);
      b.vel.lerp(ring.multiplyScalar(dist > 700 ? 120 : 52), 1 - Math.exp(-dt * 0.8));
      b.obj.userData.setThrust(0.6);
    }
    b.pos.addScaledVector(b.vel, dt);
    placeBossParts();
    if (b.phase === 1) for (const t of b.turrets) {
      if (t.hp <= 0) { if (Math.random() < dt * 9) sparks.emit(t.pos, V().randomDirection().multiplyScalar(8), "#ff7a30", 5, 1.2, 1.4); continue; }
      const aim = lead(t.pos, ENEMY_BOLT);
      t.head.lookAt(aim);
      t.head.rotateY(Math.PI);
      t.cd -= dt;
      if (t.cd > 0 || dist > 720) continue;
      const dir = aim.sub(t.pos).normalize();
      bolt(false, t.pos.clone().addScaledVector(dir, 8), dir.add(V().randomDirection().multiplyScalar(0.035)).normalize(), ZERO, { dmg: 5 });
      audio.sfx("laser");
      t.burst = (t.burst + 1) % 3;
      t.cd = t.burst ? 0.2 : rand(2.8, 4.2) * game.rules.cadence;
    }
    if (b.phase === 2) {
      if ((b.cd -= dt) <= 0) {
        // a ring of fire with a hole in the middle: hold your nerve or dodge
        b.cd = 2.7 * game.rules.cadence;
        const muzzle = b.obj.localToWorld(b.obj.userData.muzzle.clone());
        const dir = lead(muzzle, ENEMY_BOLT).sub(muzzle).normalize();
        const u = V().crossVectors(dir, UP).normalize(), v = V().crossVectors(u, dir);
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          bolt(false, muzzle, dir.clone().addScaledVector(u, Math.cos(a) * 0.055).addScaledVector(v, Math.sin(a) * 0.055).normalize(), ZERO, { dmg: 7 });
        }
        for (const s of [-0.012, 0.012]) bolt(false, muzzle, dir.clone().addScaledVector(u, s).normalize(), ZERO, { dmg: 9, speed: ENEMY_BOLT * 0.8 });
        audio.sfx("laser");
      }
      if ((b.rocketCd -= dt) <= 0) {
        b.rocketCd = 9 * game.rules.cadence;
        for (let i = -1; i <= 1; i++) rocket(false, b.obj.localToWorld(V(i * 5, 12, 10)), V(i * 0.6, 1, 0).applyQuaternion(b.q));
      }
    }
  }

  // ---------- mines, pickups, wreckage ----------
  function updateLoose(dt) {
    for (const m of [...mines]) {
      m.obj.rotation.y += dt * 0.3;
      const armed = m.fuse >= 0;
      m.obj.userData.lamp.material.opacity = (time * (armed ? 9 : 0.9) + m.phase) % 1 < 0.35 ? 1 : 0.12;
      if (!armed && m.pos.distanceTo(player.pos) < 52) { m.fuse = 0.75; audio.sfx("arm"); }
      if (armed && (m.fuse -= dt) <= 0 && mines.includes(m)) { m.fuse = 0; blow(m); }
    }
    for (const p of [...pickups]) {
      const d = p.pos.distanceTo(player.pos);
      p.obj.rotation.x += dt * 0.5;
      p.obj.rotation.y += dt * 0.7;
      p.vel.multiplyScalar(Math.exp(-dt * 0.5));
      if (d < 70) p.vel.lerp(_r.subVectors(player.pos, p.pos).multiplyScalar(5).add(player.vel), 1 - Math.exp(-dt * 5));
      p.pos.addScaledVector(p.vel, dt);
      if (d < 12) {
        remove(pickups, p);
        audio.sfx("pickup");
        on.pickup(p.kind, p.value);
      }
    }
    for (const d of [...debris]) {
      d.life -= dt;
      d.o.position.addScaledVector(d.vel, dt);
      d.o.rotation.x += d.spin.x * dt;
      d.o.rotation.y += d.spin.y * dt;
      if (d.smoke && d.life > 2) sparks.emit(d.o.position, d.vel.clone().multiplyScalar(0.2), "#ff7a30", 4, 0.8, 1.4);
      if (d.life < 1) d.o.scale.setScalar(Math.max(0.001, d.life));
      if (d.life <= 0) { scene.remove(d.o); debris.splice(debris.indexOf(d), 1); }
    }
  }

  // ---------- targeting ----------
  function targets() {
    const out = [...enemies];
    if (boss?.phase === 1) out.push(...boss.turrets.filter((t) => t.hp > 0));
    if (boss?.phase === 2) out.push(...boss.vents.filter((v) => _r.set(0, 0, 1).applyQuaternion(v.group.getWorldQuaternion(_q)).dot(_w.subVectors(player.pos, v.pos)) > 0));
    return out;
  }
  // The target closest to the nose, within `cone` radians.
  function nearNose(cone, range) {
    _f.set(0, 0, -1).applyQuaternion(player.q);
    const nose = _f.clone();
    let best = null, a = cone;
    for (const t of targets()) {
      const to = V().subVectors(t.pos, player.pos);
      if (to.length() > range) continue;
      const k = nose.angleTo(to);
      if (k < a) { a = k; best = t; }
    }
    return best;
  }

  return {
    enemies, mines, pickups, rockets,
    get boss() { return boss; },
    get fighting() { return fighting; },
    get left() { return enemies.length + waves.reduce((n, w) => n + w.length, 0); },
    get threatened() { return enemies.length > 0 || (!!boss && boss.phase < 3); },
    fight, spawn, spawnBoss, finishBoss, addMine, addPickup, bolt, rocket, targets, nearNose,
    clear() {
      for (const list of [enemies, rockets, mines, pickups]) { for (const x of list) { dropLine(x); scene.remove(x.obj); } list.length = 0; }
      for (const d of debris) scene.remove(d.o);
      debris.length = waves.length = 0;
      for (const b of bolts) { b.life = 0; b.m.visible = false; }
      if (boss) scene.remove(boss.obj);
      boss = null;
      fighting = false;
      clearT = -1;
    },
    update(dt) {
      time += dt;
      updateEnemies(dt);
      updateBoss(dt);
      updateBolts(dt);
      updateRockets(dt);
      updateLoose(dt);
      if (fighting && !boss) {
        if (!enemies.length && waves.length && (waveT -= dt) <= 0) { sendWave(waves.shift()); waveT = 2.2; }
        if (!enemies.length && !waves.length && clearT < 0) clearT = 1.2;
      }
      if (clearT > 0 && (clearT -= dt) <= 0) { clearT = -1; fighting = false; on.cleared(); }
    },
  };
}
