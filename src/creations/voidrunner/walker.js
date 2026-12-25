import * as THREE from "three";

// First-person on-foot controller shared by every walkable level.
//
// Collision is 2D: the level hands over `walls`, axis-aligned boxes in
// the XZ plane ({minX, maxX, minZ, maxZ}); the player is a circle that
// slides along them. Floors are flat per level, which is all a ship deck
// or station corridor needs.
//
// Interactables are { id, pos: Vector3, ev, label, range?, when?() }.
// The one closest to the view ray within range gets the prompt; E calls its
// `use()` if it has one, else emits `ev` to the story (which falls back to
// ambient lines).
//
// `noise` is how far the last step carried, in metres; `frozen` holds the
// player still while something else has the keyboard.
export function createWalker(ctx, camera, { walls = [], eye = 1.62, speed = 3.2, radius = 0.32 } = {}) {
  const { input, ui, story, audio } = ctx;
  const pos = new THREE.Vector3();
  let yaw = 0, pitch = 0, bob = 0, stepAcc = 0;
  const vel = new THREE.Vector2();
  let items = [];
  let focus = null, crouch = 0, noise = 0, frozen = false;
  const fwd = new THREE.Vector3();
  const to = new THREE.Vector3();

  function collide() {
    for (const w of walls) {
      const cx = Math.max(w.minX, Math.min(pos.x, w.maxX));
      const cz = Math.max(w.minZ, Math.min(pos.z, w.maxZ));
      const dx = pos.x - cx, dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= radius * radius) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        pos.x = cx + (dx / d) * radius;
        pos.z = cz + (dz / d) * radius;
      } else {
        // centre inside the box: push out the shortest way
        const opts = [pos.x - w.minX, w.maxX - pos.x, pos.z - w.minZ, w.maxZ - pos.z];
        const m = opts.indexOf(Math.min(...opts));
        if (m === 0) pos.x = w.minX - radius;
        else if (m === 1) pos.x = w.maxX + radius;
        else if (m === 2) pos.z = w.minZ - radius;
        else pos.z = w.maxZ + radius;
      }
    }
  }

  return {
    pos,
    walls,
    get yaw() { return yaw; },
    get crouched() { return crouch > 0.5; },
    get noise() { return noise; },
    get height() { return eye - crouch * 0.62; },
    set frozen(v) { frozen = v; if (v) focus = null; },
    shove(x, z) { vel.x += x; vel.y += z; },
    place(p, faceYaw = 0) {
      pos.set(p.x, 0, p.z);
      yaw = faceYaw;
      pitch = 0;
      vel.set(0, 0);
    },
    get items() { return items; },
    setItems(list) { items = list; },
    update(dt) {
      const talking = ui.talking || frozen;
      const m = input.mouse;
      if (!frozen) {
        yaw -= m.dx * 0.0022;
        pitch = Math.max(-1.35, Math.min(1.35, pitch - m.dy * 0.0022));
      }
      const low = input.held("KeyC") || input.held("ControlLeft");
      crouch += ((low ? 1 : 0) - crouch) * (1 - Math.exp(-dt * 11));

      const f = talking ? 0 : input.axis("KeyS", "KeyW");
      const s = talking ? 0 : input.axis("KeyA", "KeyD");
      const run = low ? 0.5 : input.held("ShiftLeft") ? 1.7 : 1;
      const tx = (-Math.sin(yaw) * f + Math.cos(yaw) * s) * speed * run;
      const tz = (-Math.cos(yaw) * f - Math.sin(yaw) * s) * speed * run;
      const k = 1 - Math.exp(-dt * 10);
      vel.x += (tx - vel.x) * k;
      vel.y += (tz - vel.y) * k;
      pos.x += vel.x * dt;
      pos.z += vel.y * dt;
      collide();

      const sp = vel.length();
      bob += dt * sp * 2.4;
      stepAcc += sp * dt;
      noise = low || sp < 0.6 ? 0 : sp > 4 ? 11 : 4.5;
      if (stepAcc > (sp > 4 ? 1.25 : 0.95)) { stepAcc = 0; if (!low) audio.sfx("step"); }
      camera.position.set(pos.x, eye - crouch * 0.62 + Math.sin(bob) * 0.035 * Math.min(1, sp / 3), pos.z);
      camera.rotation.set(pitch, yaw, Math.sin(bob * 0.5) * 0.004 * sp, "YXZ");

      // pick the interactable nearest the centre of view
      camera.getWorldDirection(fwd);
      let best = null, bestScore = 0;
      for (const it of items) {
        if (it.when && !it.when()) continue;
        to.subVectors(it.pos, camera.position);
        const d = to.length();
        if (d > (it.range || 2.4)) continue;
        const dot = to.normalize().dot(fwd);
        const score = dot - d * 0.05;
        if (dot > 0.75 && score > bestScore) { best = it; bestScore = score; }
      }
      if (best !== focus) {
        focus = best;
        ui.prompt(focus && !talking ? focus.label : null);
      }
      if (talking && focus) { ui.prompt(null); focus = null; }
      if (focus && input.hit("KeyE")) {
        audio.sfx("blip");
        focus.use ? focus.use() : story.emit(focus.ev);
      }
    },
  };
}
