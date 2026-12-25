// engine.js - the 2D interior mode: room model, circle-vs-tile movement,
// camera, Canvas2D top-down pass. Owns an opaque canvas over the GL layer
// while an interior scene is active; flight and the field keep running
// underneath untouched.
import { ROOMS } from "./rooms.js";

const TILE = 56; // px per world unit at zoom 1 (logical resolution)
const SS = 2; // the deck is baked to an offscreen at 2x so hidpi stays crisp
const R = 0.32; // player radius in world units
const SPEED = 3.4, SPRINT = 5.6; // wu/s
const ACCEL = 22; // wu/s^2 toward the wish velocity

// furniture chars: solid to movement, drawn as props instead of wall mass.
// walkable decor chars are ',', '_', '*' (grate, trench, debris)
const PROPS = new Set([..."ckblt=mr"]);

const TONES = {
  station: { rim: "#4a7dff", glow: "#58b6ff", poolRgb: "88,150,255", wall: "#1a2434", f0: "#141d2b", f1: "#16202f", f2: "#0e1420", seam: "#27394f", rivet: "#3a5578" },
  service: { rim: "#5a8fd8", glow: "#6fb8e8", poolRgb: "110,175,235", wall: "#1b2430", f0: "#131a24", f1: "#151e29", f2: "#0e1419", seam: "#243449", rivet: "#39516b" },
  depot:   { rim: "#3fb8a8", glow: "#4fd8c8", poolRgb: "80,210,195", wall: "#18262b", f0: "#122126", f1: "#142429", f2: "#0d1a1d", seam: "#20383f", rivet: "#2f545e" },
  rust:    { rim: "#b8743c", glow: "#e8a04f", poolRgb: "235,160,80", wall: "#241d17", f0: "#1a1611", f1: "#1d1814", f2: "#14100c", seam: "#2e251c", rivet: "#4a3b2c" },
  pod:     { rim: "#47b877", glow: "#58e0a0", poolRgb: "95,225,165", wall: "#18251f", f0: "#121d16", f1: "#142019", f2: "#0e1712", seam: "#213529", rivet: "#34553f" },
};

const hash = (x, y) => {
  let n = (x * 374761393 + y * 668265263) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};

const rrect = (g, x, y, w, h, r) => {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
};

export function createInterior({ keys, onEnter, onExit, onUse }) {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:fixed;inset:0;z-index:7;display:none";
  document.body.appendChild(canvas);
  const ctx = canvas.getContext("2d");

  const it = {
    active: false, room: null, canvas,
    p: { x: 0, y: 0, vx: 0, vy: 0, face: 0, sprint: false },
    cam: { x: 0, y: 0 },
    prompt: null,
    deco: { doors: [], fires: [], sparks: [], blinks: [] },
    motes: [],
  };

  const at = (room, tx, ty) =>
    ty < 0 || ty >= room.grid.length || tx < 0 || tx >= room.grid[ty].length
      ? "#" : room.grid[ty][tx];
  // raw() separates out-of-bounds void from real wall for the bake pass
  const raw = (room, tx, ty) =>
    ty < 0 || ty >= room.grid.length || tx < 0 || tx >= room.grid[ty].length
      ? null : room.grid[ty][tx];
  const solid = (room, tx, ty) => {
    const c = at(room, tx, ty);
    return c === "#" || PROPS.has(c);
  };

  // circle vs tile grid: push the player out of every wall tile it overlaps
  const push = (p) => {
    const room = it.room;
    const x0 = Math.floor(p.x - R), x1 = Math.floor(p.x + R);
    const y0 = Math.floor(p.y - R), y1 = Math.floor(p.y + R);
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      if (!solid(room, tx, ty)) continue;
      const nx = Math.max(tx, Math.min(p.x, tx + 1));
      const ny = Math.max(ty, Math.min(p.y, ty + 1));
      let dx = p.x - nx, dy = p.y - ny, d2 = dx * dx + dy * dy;
      if (d2 > R * R) continue;
      const d = Math.sqrt(d2) || 1e-4;
      p.x = nx + (dx / d) * R;
      p.y = ny + (dy / d) * R;
    }
  };

  it.enter = (id) => {
    const def = ROOMS[id] || ROOMS.anchor;
    const grid = def.grid;
    const items = [];
    const deco = { doors: [], fires: [], sparks: [], blinks: [] };
    grid.forEach((row, ty) => {
      [...row].forEach((ch, tx) => {
        const l = def.legend[ch];
        if (l) items.push({ ch, tx: tx + 0.5, ty: ty + 0.5, ...l, used: false });
        if (ch === "D") deco.doors.push({
          tx, ty,
          vert: row[tx - 1] === "#" && row[tx + 1] === "#",
        });
        else if (ch === "F") deco.fires.push({ tx, ty });
        else if (ch === "X") deco.sparks.push({ tx, ty });
        else if (ch === "c" || ch === "m") deco.blinks.push({ tx, ty, ph: hash(tx, ty) * 6.28 });
      });
    });
    it.room = { ...def, w: grid[0].length, h: grid.length, items, tone: TONES[def.deck] || TONES.station };
    it.enemies = (def.drones || []).map(([x1, y1, x2, y2]) => ({
      x: x1, y: y1, x1, y1, x2, y2, dir: 0, mode: "patrol", stun: 0, mem: 0, t: 0,
    }));
    it.survivors = (def.survivors || []).map(([x, y, say]) => ({
      x, y, say: say || "Survivor: 'Get me to the airlock'", mode: "trapped",
    }));
    it.deco = deco;
    it.motes = Array.from({ length: 26 }, (_, i) => ({
      x: hash(i, 1) * it.room.w, y: hash(i, 2) * it.room.h,
      a: 0.03 + hash(i, 4) * 0.06, ph: hash(i, 6) * 6.28,
      vx: (hash(i, 5) - 0.5) * 0.3, vy: (hash(i, 7) - 0.5) * 0.3,
    }));
    it.p.x = def.spawn[0]; it.p.y = def.spawn[1];
    it.p.vx = it.p.vy = 0;
    it.p.hp = 3; it.p.o2 = 100; it.p.hurtT = 0; it.o2warn = 0; it.p.stunCd = 0;
    it.active = true;
    canvas.style.display = "block";
    onEnter && onEnter();
    resize();
    bake();
  };

  it.exit = () => {
    it.active = false;
    canvas.style.display = "none";
    onExit && onExit();
  };

  const resize = () => {
    canvas.width = innerWidth * (devicePixelRatio || 1);
    canvas.height = innerHeight * (devicePixelRatio || 1);
  };
  addEventListener("resize", () => it.active && resize());

  const move = (p, dt) => {
    let wx = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
    let wy = (keys.KeyS ? 1 : 0) - (keys.KeyW ? 1 : 0);
    const m = Math.hypot(wx, wy);
    if (m) { wx /= m; wy /= m; }
    p.sprint = !!(keys.ShiftLeft || keys.ShiftRight);
    const want = p.sprint ? SPRINT : SPEED;
    p.vx += (wx * want - p.vx) * Math.min(1, dt * ACCEL);
    p.vy += (wy * want - p.vy) * Math.min(1, dt * ACCEL);
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    push(p);
    if (m) p.face = Math.atan2(wy, wx);
    // hazards: fire/spark tiles tick damage; airless rooms drain suit O2
    const ch = at(it.room, Math.floor(p.x), Math.floor(p.y));
    p.hurtT = Math.max(0, (p.hurtT || 0) - dt);
    if ((ch === "F" || ch === "X") && p.hurtT <= 0) {
      p.hp = (p.hp ?? 3) - 1;
      p.hurtT = 0.7;
      if (p.hp <= 0) { it.exit(); return; }
    }
    if (it.room.airless) {
      const prev = p.o2;
      p.o2 = Math.max(0, (p.o2 ?? 100) - dt * 1.4);
      for (const t of [50, 25, 10]) if (prev > t && p.o2 <= t) it.o2warn = t;
      if (p.o2 <= 0) { it.exit(); return; }
    }
    // drones: patrol -> alert on vision cone -> pursue; stun with E
    p.stunCd = Math.max(0, p.stunCd - dt);
    for (const e of it.enemies) {
      if (e.stun > 0) { e.stun -= dt; continue; }
      const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy) || 1;
      const ang = Math.atan2(dy, dx);
      let da = Math.abs(ang - e.dir); da = Math.min(da, 6.283 - da);
      if (d < 4 && da < 0.7) e.mem = 2; else e.mem = Math.max(0, e.mem - dt);
      if (e.mem > 0) {
        e.dir = ang;
        e.x += (dx / d) * 2.4 * dt; e.y += (dy / d) * 2.4 * dt; push(e);
        if (d < 0.55 && p.hurtT <= 0) {
          p.hp--; p.hurtT = 0.9;
          p.x += (dx / d) * 0.4; p.y += (dy / d) * 0.4;
          if (p.hp <= 0) { it.exit(); return; }
        }
      } else {
        e.t += dt * 0.4;
        const ph = 0.5 + 0.5 * Math.sin(e.t);
        const nx = e.x1 + (e.x2 - e.x1) * ph, ny = e.y1 + (e.y2 - e.y1) * ph;
        if (nx !== e.x || ny !== e.y) e.dir = Math.atan2(ny - e.y, nx - e.x);
        e.x = nx; e.y = ny;
      }
    }
    for (const s of it.survivors) {
      if (s.mode !== "follow") continue;
      const dx = p.x - s.x, dy = p.y - s.y, d = Math.hypot(dx, dy) || 1;
      if (d > 0.8) { s.x += (dx / d) * 2.2 * dt; s.y += (dy / d) * 2.2 * dt; push(s); }
    }
  };

  const nearItem = (p) => {
    let best = null, bd = 1.1; // interact range in wu
    for (const i of it.room.items) {
      if (i.used && i.type === "loot") continue;
      const d = Math.hypot(i.tx - p.x, i.ty - p.y);
      if (d < bd) { bd = d; best = i; }
    }
    for (const e of it.enemies) {
      if (e.stun > 0) continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d < bd) { bd = d; best = { type: "enemy", label: "stun the drone", e }; }
    }
    for (const s of it.survivors) {
      if (s.mode !== "trapped") continue;
      const d = Math.hypot(s.x - p.x, s.y - p.y);
      if (d < bd) { bd = d; best = { type: "survivor", label: "free the survivor", s }; }
    }
    return best;
  };

  it.use = () => {
    const i = it.prompt;
    if (!i) return;
    if (i.type === "exit") {
      // survivors following the player evacuate through the airlock
      const saved = it.survivors.filter((s) => s.mode === "follow");
      for (const s of saved) s.mode = "evacuated";
      it.exit();
      onUse && onUse({ type: "rescued", count: saved.length });
      return;
    }
    if (i.type === "enemy" && it.p.stunCd <= 0) {
      i.e.stun = 4; i.e.mode = "patrol"; i.e.mem = 0;
      it.p.stunCd = 2.5;
      onUse && onUse({ type: "stunned", label: "drone disabled" });
      return;
    }
    if (i.type === "survivor") { i.s.mode = "follow"; onUse && onUse(i.s); return; }
    if (i.type === "loot") i.used = true;
    onUse && onUse(i);
  };

  it.frame = (dt) => {
    if (!it.active) return;
    const p = it.p, room = it.room;
    move(p, dt);
    it.prompt = nearItem(p);
    // zoom: always follow the player - big rooms zoom past fit so the
    // camera tracks instead of pinning the whole map statically
    it.zoom = Math.min(1.6, Math.max(1.4,
      Math.min(canvas.width / (TILE * room.w), canvas.height / (TILE * room.h)) * 1.12));
    // camera: follow, clamp to room bounds (center if room is smaller)
    const vw = canvas.width / (TILE * it.zoom), vh = canvas.height / (TILE * it.zoom);
    it.cam.x = room.w <= vw ? room.w / 2 : Math.max(vw / 2, Math.min(p.x, room.w - vw / 2));
    it.cam.y = room.h <= vh ? room.h / 2 : Math.max(vh / 2, Math.min(p.y, room.h - vh / 2));
    draw();
  };

  // ---- bake: static deck art to an offscreen, once per room ----

  const floorTile = (g, ch, tx, ty, room, force) => {
    const t = room.tone, x = tx * TILE, y = ty * TILE;
    const h = hash(tx, ty), h2 = hash(tx + 31, ty + 17);
    const kind = force || (ch === "," ? "grate" : ch === "_" ? "trench" : ch === "*" ? "debris"
      : ch === "+" ? "strip"
      : ch === "F" || ch === "X" ? "hazard" : ch === "D" ? "thresh"
      : h < 0.14 ? "grate" : h < 0.3 ? "deck" : "plate");
    g.fillStyle = kind === "grate" ? t.f2 : h2 < 0.5 ? t.f0 : t.f1;
    g.fillRect(x, y, TILE, TILE);
    if (kind === "plate") {
      g.strokeStyle = t.seam; g.lineWidth = 1;
      g.strokeRect(x + 3.5, y + 3.5, TILE - 7, TILE - 7);
      g.fillStyle = t.rivet;
      for (const [bx, by] of [[7, 7], [TILE - 7, 7], [7, TILE - 7], [TILE - 7, TILE - 7]])
        g.fillRect(x + bx - 1, y + by - 1, 2, 2);
      if (h2 > 0.82) {
        g.beginPath(); g.moveTo(x + TILE / 2, y + 5); g.lineTo(x + TILE / 2, y + TILE - 5); g.stroke();
      }
    } else if (kind === "deck") {
      g.strokeStyle = t.seam; g.lineWidth = 1;
      g.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
      if (h2 > 0.7) {
        g.strokeStyle = "rgba(160,200,240,0.05)";
        g.beginPath(); g.moveTo(x + 10 + h * 20, y + 8); g.lineTo(x + 26 + h * 20, y + 16 + h2 * 20); g.stroke();
      }
    } else if (kind === "grate") {
      g.fillStyle = "#060b11";
      for (let i = 0; i < 5; i++) g.fillRect(x + 8 + i * 9, y + 7, 4, TILE - 14);
      g.strokeStyle = t.seam; g.lineWidth = 1;
      g.strokeRect(x + 4.5, y + 4.5, TILE - 9, TILE - 9);
      g.strokeStyle = "rgba(150,200,245,0.18)";
      g.beginPath(); g.moveTo(x + 5, y + 5.5); g.lineTo(x + TILE - 5, y + 5.5); g.stroke();
    } else if (kind === "strip") {
      // guide light embedded in the deck, links toward neighbouring strips/doors
      const cx = x + TILE / 2, cy = y + TILE / 2;
      const link = (dx, dy) => { const n = raw(room, tx + dx, ty + dy); return n === "+" || n === "D"; };
      g.strokeStyle = "rgba(120,200,255,0.35)"; g.lineWidth = 3;
      g.beginPath();
      let any = false;
      for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]])
        if (link(dx, dy)) { g.moveTo(cx, cy); g.lineTo(cx + dx * TILE / 2, cy + dy * TILE / 2); any = true; }
      g.stroke();
      g.fillStyle = "rgba(150,220,255,0.5)";
      g.beginPath(); g.arc(cx, cy, any ? 2.5 : 3.5, 0, 6.2832); g.fill();
      g.strokeStyle = t.seam; g.lineWidth = 1;
      g.strokeRect(x + 3.5, y + 3.5, TILE - 7, TILE - 7);
    } else if (kind === "trench") {
      g.fillStyle = "#05080d";
      g.fillRect(x + 3, y + TILE * 0.35, TILE - 6, TILE * 0.3);
      g.fillStyle = "#0e1e2c";
      g.fillRect(x + 5, y + TILE * 0.49, TILE - 10, 2.5);
      g.fillStyle = "rgba(130,190,240,0.10)";
      g.fillRect(x + 3, y + TILE * 0.35, TILE - 6, 1.5);
    } else if (kind === "debris") {
      g.fillStyle = "rgba(0,0,0,0.4)";
      g.beginPath(); g.arc(x + TILE * (0.3 + h * 0.4), y + TILE * (0.3 + h2 * 0.4), 7 + h * 9, 0, 6.2832); g.fill();
      g.fillStyle = t.rivet;
      for (let i = 0; i < 6; i++)
        g.fillRect(x + 4 + hash(tx * 9 + i, ty) * (TILE - 8), y + 4 + hash(tx, ty * 7 + i) * (TILE - 8), 2, 2);
    } else if (kind === "hazard") {
      g.save();
      g.beginPath(); g.rect(x + 2, y + 2, TILE - 4, TILE - 4); g.clip();
      for (let i = -2; i < 10; i++) {
        g.fillStyle = i % 2 ? "rgba(200,150,40,0.16)" : "rgba(0,0,0,0.28)";
        g.beginPath();
        g.moveTo(x + i * 8, y); g.lineTo(x + i * 8 + 8, y);
        g.lineTo(x + i * 8 - TILE + 8, y + TILE); g.lineTo(x + i * 8 - TILE, y + TILE);
        g.fill();
      }
      g.restore();
      g.strokeStyle = "rgba(220,170,60,0.4)"; g.lineWidth = 1;
      g.strokeRect(x + 2.5, y + 2.5, TILE - 5, TILE - 5);
    } else if (kind === "thresh") {
      g.fillStyle = "#0d1420"; g.fillRect(x, y, TILE, TILE);
      for (let i = 0; i < 4; i++) {
        g.fillStyle = i % 2 ? "rgba(210,170,60,0.35)" : "rgba(0,0,0,0.4)";
        g.beginPath();
        g.moveTo(x + 6 + i * 11, y + 4); g.lineTo(x + 14 + i * 11, y + 4);
        g.lineTo(x + 11 + i * 11, y + 10); g.lineTo(x + 3 + i * 11, y + 10);
        g.fill();
        g.beginPath();
        g.moveTo(x + 6 + i * 11, y + TILE - 4); g.lineTo(x + 14 + i * 11, y + TILE - 4);
        g.lineTo(x + 11 + i * 11, y + TILE - 10); g.lineTo(x + 3 + i * 11, y + TILE - 10);
        g.fill();
      }
    }
    // socket plate under interactables so they read as installed gear
    if (room.legend[ch]) {
      g.strokeStyle = "rgba(140,190,240,0.16)"; g.lineWidth = 1;
      for (const [cx, cy, dx, dy] of [[6, 6, 1, 1], [TILE - 6, 6, -1, 1], [6, TILE - 6, 1, -1], [TILE - 6, TILE - 6, -1, -1]]) {
        g.beginPath();
        g.moveTo(x + cx + dx * 7, y + cy); g.lineTo(x + cx, y + cy); g.lineTo(x + cx, y + cy + dy * 7);
        g.stroke();
      }
    }
  };

  // soft occlusion where floor meets solid mass
  const aoBand = (g, x, y, side) => {
    const D = 13;
    const gr = side === 0 ? g.createLinearGradient(x, y, x, y + D)
      : side === 1 ? g.createLinearGradient(x + TILE, y, x + TILE - D, y)
      : side === 2 ? g.createLinearGradient(x, y + TILE, x, y + TILE - D)
      : g.createLinearGradient(x, y, x + D, y);
    gr.addColorStop(0, "rgba(0,0,0,0.4)");
    gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr;
    if (side === 0) g.fillRect(x, y, TILE, D);
    else if (side === 1) g.fillRect(x + TILE - D, y, D, TILE);
    else if (side === 2) g.fillRect(x, y + TILE - D, TILE, D);
    else g.fillRect(x, y, D, TILE);
  };

  // which side of a prop tile is open floor (console screens face it)
  const openDir = (room, tx, ty) => {
    for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1]])
      if (!solid(room, tx + dx, ty + dy)) return [dx, dy];
    return [0, 1];
  };

  const prop = (g, ch, tx, ty, room) => {
    const t = room.tone, x = tx * TILE, y = ty * TILE, h = hash(tx + 5, ty + 3);
    const edge = "#2c3e58", metal = "#182233";
    g.fillStyle = "rgba(0,0,0,0.35)"; // grounding shadow under the furniture
    g.beginPath(); g.ellipse(x + TILE / 2, y + TILE - 8, TILE * 0.36, 6, 0, 0, 6.2832); g.fill();
    if (ch === "k") { // cargo crate
      g.fillStyle = "#0d1219"; rrect(g, x + 6, y + 7, TILE - 12, TILE - 12, 3); g.fill();
      g.fillStyle = metal; rrect(g, x + 7, y + 7, TILE - 14, 15, 3); g.fill();
      g.strokeStyle = edge; g.lineWidth = 1; rrect(g, x + 6.5, y + 6.5, TILE - 13, TILE - 13, 3); g.stroke();
      g.strokeStyle = "#0a0e14";
      g.beginPath(); g.moveTo(x + 7, y + 22); g.lineTo(x + TILE - 7, y + 22); g.stroke();
      g.fillStyle = "rgba(220,170,60,0.55)"; g.fillRect(x + 10, y + 10, 11, 3);
      g.fillStyle = "rgba(150,185,215,0.3)"; g.font = "7px monospace"; g.textAlign = "left";
      g.fillText("VL-" + ((h * 89) | 0), x + 11, y + TILE - 11);
    } else if (ch === "c") { // console: pedestal + screen tilted toward open floor
      const [dx, dy] = openDir(room, tx, ty);
      g.fillStyle = "#0c111a"; rrect(g, x + 9, y + 9, TILE - 18, TILE - 18, 4); g.fill();
      g.strokeStyle = edge; g.lineWidth = 1; rrect(g, x + 9.5, y + 9.5, TILE - 19, TILE - 19, 4); g.stroke();
      const sx = x + TILE / 2 + dx * 9, sy = y + TILE / 2 + dy * 9;
      g.shadowColor = t.glow; g.shadowBlur = 7;
      g.fillStyle = "#0e2a38"; rrect(g, sx - 8, sy - 6, 16, 12, 2); g.fill();
      g.shadowBlur = 0;
      g.fillStyle = "rgba(120,220,255,0.5)";
      g.fillRect(sx - 6, sy - 3, 12, 1.5);
      g.fillRect(sx - 6, sy + 1, 7, 1.5);
      g.fillStyle = "rgba(120,220,255,0.25)"; g.fillRect(sx - 6, sy + 4.5, 10, 1);
      g.fillStyle = "#0a0f16"; g.fillRect(x + TILE / 2 - dx * 12 - 5, y + TILE / 2 - dy * 12 - 4, 10, 8);
    } else if (ch === "b") { // bunk
      g.fillStyle = "#0d1320"; rrect(g, x + 6, y + 5, TILE - 12, TILE - 10, 4); g.fill();
      g.strokeStyle = edge; g.lineWidth = 1; rrect(g, x + 6.5, y + 5.5, TILE - 13, TILE - 11, 4); g.stroke();
      g.fillStyle = "#1a2a40"; rrect(g, x + 9, y + 8, TILE - 18, TILE - 16, 3); g.fill();
      g.fillStyle = "#253d5c"; rrect(g, x + TILE / 2 + 2, y + 8, TILE / 2 - 13, TILE - 16, 3); g.fill();
      g.fillStyle = "#c8d6e8"; rrect(g, x + 10, y + 11, 11, 13, 2); g.fill();
    } else if (ch === "l") { // locker
      g.fillStyle = "#131b27"; rrect(g, x + 11, y + 4, TILE - 22, TILE - 8, 3); g.fill();
      g.strokeStyle = edge; g.lineWidth = 1; rrect(g, x + 11.5, y + 4.5, TILE - 23, TILE - 9, 3); g.stroke();
      g.strokeStyle = "#0a0f16";
      for (let i = 0; i < 3; i++) {
        g.beginPath(); g.moveTo(x + 15, y + 10 + i * 4); g.lineTo(x + TILE - 15, y + 10 + i * 4); g.stroke();
      }
      g.fillStyle = "#3a5878"; g.fillRect(x + TILE / 2 + 5, y + TILE / 2 - 5, 3, 10);
      g.fillStyle = t.glow; g.globalAlpha = 0.5;
      g.fillRect(x + 14, y + TILE - 10, TILE - 28, 2);
      g.globalAlpha = 1;
    } else if (ch === "t") { // workbench / mess table
      g.fillStyle = "#0d1219"; rrect(g, x + 7, y + 10, TILE - 14, TILE - 20, 4); g.fill();
      g.fillStyle = metal; rrect(g, x + 8, y + 10, TILE - 16, TILE - 22, 4); g.fill();
      g.strokeStyle = edge; g.lineWidth = 1; rrect(g, x + 8.5, y + 10.5, TILE - 17, TILE - 23, 4); g.stroke();
      g.fillStyle = "#2c3d55";
      g.beginPath(); g.arc(x + 16 + h * 8, y + 18 + h * 10, 3, 0, 6.2832); g.fill();
      g.fillRect(x + TILE - 22, y + TILE - 26, 10, 6);
      g.fillStyle = "rgba(140,190,240,0.4)"; g.fillRect(x + TILE - 20, y + TILE - 24, 6, 1.5);
    } else if (ch === "=") { // pipe run; axis follows neighbouring pipes or walls
      const vert = raw(room, tx, ty - 1) === "=" || raw(room, tx, ty + 1) === "=" ||
        (raw(room, tx, ty - 1) === "#" && raw(room, tx, ty + 1) === "#" &&
         raw(room, tx - 1, ty) !== "=" && raw(room, tx + 1, ty) !== "=");
      g.save();
      g.translate(x + TILE / 2, y + TILE / 2);
      if (vert) g.rotate(1.5708);
      g.fillStyle = "#0d1520"; g.fillRect(-TILE / 2, -11, TILE, 22);
      for (const py of [-6, 4]) {
        g.fillStyle = "#223350"; g.fillRect(-TILE / 2, py, TILE, 8);
        g.fillStyle = "rgba(160,210,255,0.3)"; g.fillRect(-TILE / 2, py, TILE, 1.5);
      }
      g.fillStyle = "#16202e";
      g.fillRect(-TILE / 2 + 6, -12, 3, 24); g.fillRect(TILE / 2 - 9, -12, 3, 24);
      if (h > 0.6) { g.fillStyle = "#27394f"; g.fillRect(-3, -14, 6, 6); }
      g.restore();
    } else if (ch === "m") { // machinery block
      g.fillStyle = "#0d1219"; rrect(g, x + 5, y + 5, TILE - 10, TILE - 10, 4); g.fill();
      g.fillStyle = metal; rrect(g, x + 7, y + 7, TILE - 14, TILE - 24, 3); g.fill();
      g.strokeStyle = edge; g.lineWidth = 1; rrect(g, x + 5.5, y + 5.5, TILE - 11, TILE - 11, 4); g.stroke();
      g.strokeStyle = "#0a0e14";
      for (let i = 0; i < 4; i++) {
        g.beginPath(); g.moveTo(x + 10 + i * 9, y + TILE - 14); g.lineTo(x + 10 + i * 9, y + TILE - 8); g.stroke();
      }
      g.fillStyle = "rgba(255,120,80,0.5)";
      g.beginPath(); g.arc(x + TILE - 13, y + 13, 2.5, 0, 6.2832); g.fill();
    } else if (ch === "r") { // storage rack
      g.fillStyle = "#0b1017"; rrect(g, x + 8, y + 4, TILE - 16, TILE - 8, 2); g.fill();
      g.strokeStyle = edge; g.lineWidth = 1; rrect(g, x + 8.5, y + 4.5, TILE - 17, TILE - 9, 2); g.stroke();
      for (const sy of [TILE * 0.38, TILE * 0.68]) {
        g.strokeStyle = "#26344a";
        g.beginPath(); g.moveTo(x + 9, y + sy); g.lineTo(x + TILE - 9, y + sy); g.stroke();
      }
      g.fillStyle = "#1b2736";
      g.fillRect(x + 12, y + 8, 12 + h * 8, 9); g.fillRect(x + 26, y + TILE * 0.42, 10, 8);
      g.fillStyle = "#223147"; g.fillRect(x + 13, y + TILE * 0.72, 16, 9);
    }
  };

  const doorFrame = (g, tx, ty, room, exit) => {
    const t = room.tone, x = tx * TILE, y = ty * TILE;
    const vert = raw(room, tx - 1, ty) === "#" && raw(room, tx + 1, ty) === "#";
    const col = exit ? "#39e07f" : t.rim;
    g.fillStyle = "#141c28";
    if (vert) { g.fillRect(x - 2, y - 4, 9, TILE + 8); g.fillRect(x + TILE - 7, y - 4, 9, TILE + 8); }
    else { g.fillRect(x - 4, y - 2, TILE + 8, 9); g.fillRect(x - 4, y + TILE - 7, TILE + 8, 9); }
    g.shadowColor = col; g.shadowBlur = 8;
    g.strokeStyle = col; g.lineWidth = 2;
    g.beginPath();
    if (vert) { g.moveTo(x + 7, y + 2); g.lineTo(x + 7, y + TILE - 2); g.moveTo(x + TILE - 7, y + 2); g.lineTo(x + TILE - 7, y + TILE - 2); }
    else { g.moveTo(x + 2, y + 7); g.lineTo(x + TILE - 2, y + 7); g.moveTo(x + 2, y + TILE - 7); g.lineTo(x + TILE - 2, y + TILE - 7); }
    g.stroke();
    g.shadowBlur = 0;
    g.fillStyle = "rgba(210,170,60,0.5)";
    if (vert) { g.fillRect(x - 1, y + 2, 3, 8); g.fillRect(x - 1, y + TILE - 10, 3, 8); g.fillRect(x + TILE - 2, y + 2, 3, 8); g.fillRect(x + TILE - 2, y + TILE - 10, 3, 8); }
    else { g.fillRect(x + 2, y - 1, 8, 3); g.fillRect(x + TILE - 10, y - 1, 8, 3); g.fillRect(x + 2, y + TILE - 2, 8, 3); g.fillRect(x + TILE - 10, y + TILE - 2, 8, 3); }
  };

  const bake = () => {
    const room = it.room, t = room.tone;
    const cv = document.createElement("canvas");
    cv.width = room.w * TILE * SS; cv.height = room.h * TILE * SS;
    const g = cv.getContext("2d");
    g.scale(SS, SS);

    for (let ty = 0; ty < room.h; ty++) for (let tx = 0; tx < room.w; tx++) {
      const ch = raw(room, tx, ty);
      if (ch === null || ch === "#") continue;
      floorTile(g, ch, tx, ty, room);
    }
    for (let ty = 0; ty < room.h; ty++) for (let tx = 0; tx < room.w; tx++) {
      const ch = raw(room, tx, ty);
      if (ch === null || ch === "#") continue;
      const x = tx * TILE, y = ty * TILE;
      if (solid(room, tx, ty - 1)) aoBand(g, x, y, 0);
      if (solid(room, tx + 1, ty)) aoBand(g, x, y, 1);
      if (solid(room, tx, ty + 1)) aoBand(g, x, y, 2);
      if (solid(room, tx - 1, ty)) aoBand(g, x, y, 3);
    }
    // drone patrol rails under everything else dynamic
    g.strokeStyle = "rgba(120,160,220,0.14)"; g.lineWidth = 2;
    g.setLineDash([5, 7]);
    for (const [x1, y1, x2, y2] of room.drones || []) {
      g.beginPath(); g.moveTo(x1 * TILE, y1 * TILE); g.lineTo(x2 * TILE, y2 * TILE); g.stroke();
      g.setLineDash([]);
      g.fillStyle = "#26344a";
      g.beginPath(); g.arc(x1 * TILE, y1 * TILE, 3.5, 0, 6.2832); g.fill();
      g.beginPath(); g.arc(x2 * TILE, y2 * TILE, 3.5, 0, 6.2832); g.fill();
      g.setLineDash([5, 7]);
    }
    g.setLineDash([]);
    // walls: dark mass, panel detail, lit rim on every edge that isn't wall
    for (let ty = 0; ty < room.h; ty++) for (let tx = 0; tx < room.w; tx++) {
      if (raw(room, tx, ty) !== "#") continue;
      const x = tx * TILE, y = ty * TILE, h = hash(tx, ty);
      g.fillStyle = t.wall;
      g.fillRect(x, y, TILE, TILE);
      if (h < 0.35) { g.fillStyle = "rgba(0,0,0,0.25)"; g.fillRect(x, y, TILE, TILE); }
      g.strokeStyle = "rgba(0,0,0,0.4)"; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, y + TILE / 2); g.lineTo(x + TILE, y + TILE / 2); g.stroke();
      if (h < 0.1) {
        g.fillStyle = "rgba(0,0,0,0.5)";
        for (let i = 0; i < 3; i++) g.fillRect(x + 14, y + 18 + i * 6, TILE - 28, 2.5);
      }
      // lit edge + an inner bevel band give the wall face some thickness
      const edge = (n) => raw(room, tx + n[0], ty + n[1]) !== "#";
      g.fillStyle = `rgba(${t.poolRgb},0.07)`;
      if (edge([0, -1])) g.fillRect(x, y, TILE, 7);
      if (edge([0, 1])) g.fillRect(x, y + TILE - 7, TILE, 7);
      if (edge([-1, 0])) g.fillRect(x, y, 7, TILE);
      if (edge([1, 0])) g.fillRect(x + TILE - 7, y, 7, TILE);
      g.shadowColor = t.glow; g.shadowBlur = 8;
      g.strokeStyle = t.rim; g.lineWidth = 2;
      if (edge([0, -1])) { g.beginPath(); g.moveTo(x, y + 1); g.lineTo(x + TILE, y + 1); g.stroke(); }
      if (edge([0, 1])) { g.beginPath(); g.moveTo(x, y + TILE - 1); g.lineTo(x + TILE, y + TILE - 1); g.stroke(); }
      if (edge([-1, 0])) { g.beginPath(); g.moveTo(x + 1, y); g.lineTo(x + 1, y + TILE); g.stroke(); }
      if (edge([1, 0])) { g.beginPath(); g.moveTo(x + TILE - 1, y); g.lineTo(x + TILE - 1, y + TILE); g.stroke(); }
      g.shadowBlur = 0;
    }
    for (const d of it.deco.doors) doorFrame(g, d.tx, d.ty, room, false);
    for (const i of room.items) {
      if (i.type !== "exit") continue;
      const tx = Math.floor(i.tx), ty = Math.floor(i.ty);
      floorTile(g, i.ch, tx, ty, room, "thresh"); // threshold stripes under the gate
      doorFrame(g, tx, ty, room, true);
      const [dx, dy] = openDir(room, tx, ty);
      g.fillStyle = "rgba(80,240,150,0.35)";
      const ax = (tx + 0.5) * TILE + dx * 14, ay = (ty + 0.5) * TILE + dy * 14;
      g.save(); g.translate(ax, ay); g.rotate(Math.atan2(-dy, -dx) + 1.5708);
      for (const o of [-4, 3]) {
        g.beginPath(); g.moveTo(-4, o); g.lineTo(0, o - 5); g.lineTo(4, o); g.lineTo(0, o - 2); g.fill();
      }
      g.restore();
    }
    for (let ty = 0; ty < room.h; ty++) for (let tx = 0; tx < room.w; tx++) {
      const ch = raw(room, tx, ty);
      if (ch && PROPS.has(ch)) prop(g, ch, tx, ty, room);
    }
    // grime speckle over floor tiles only
    for (let i = 0; i < room.w * room.h; i++) {
      const tx = (hash(i, 71) * room.w) | 0, ty = (hash(i, 73) * room.h) | 0;
      const ch = raw(room, tx, ty);
      if (ch === null || ch === "#") continue;
      g.fillStyle = hash(i, 5) > 0.5 ? "rgba(255,255,255,0.025)" : "rgba(0,0,0,0.2)";
      g.fillRect(tx * TILE + hash(i, 11) * TILE, ty * TILE + hash(i, 13) * TILE, 2, 2);
    }
    // uneven overhead lighting: a few broad soft pools on open floor
    for (let i = 0; i < 4; i++) {
      const tx = (hash(i + 900, 1) * room.w) | 0, ty = (hash(i + 900, 2) * room.h) | 0;
      const ch = raw(room, tx, ty);
      if (ch === null || ch === "#") continue;
      const gr = g.createRadialGradient((tx + 0.5) * TILE, (ty + 0.5) * TILE, 0, (tx + 0.5) * TILE, (ty + 0.5) * TILE, TILE * 3.2);
      gr.addColorStop(0, `rgba(${t.poolRgb},0.08)`);
      gr.addColorStop(1, `rgba(${t.poolRgb},0)`);
      g.fillStyle = gr;
      g.fillRect((tx - 3) * TILE, (ty - 3) * TILE, TILE * 7, TILE * 7);
    }
    // wall-mounted holo name plate
    const sign = room.sign || [(room.w / 2) | 0, 0];
    {
      const cx = (sign[0] + 0.5) * TILE, cy = (sign[1] + 0.72) * TILE;
      g.font = "700 11px monospace";
      const w = g.measureText(room.name.toUpperCase()).width + 30;
      g.fillStyle = "#0a0f16"; rrect(g, cx - w / 2, cy - 9, w, 18, 3); g.fill();
      g.strokeStyle = t.rim; g.lineWidth = 1; g.globalAlpha = 0.6;
      rrect(g, cx - w / 2 + 0.5, cy - 8.5, w - 1, 17, 3); g.stroke();
      g.globalAlpha = 1;
      g.shadowColor = t.glow; g.shadowBlur = 7;
      g.fillStyle = t.glow; g.globalAlpha = 0.85;
      g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(room.name.toUpperCase(), cx, cy + 0.5);
      g.globalAlpha = 1; g.shadowBlur = 0; g.textBaseline = "alphabetic";
      g.fillStyle = t.rim;
      g.fillRect(cx - w / 2 - 7, cy - 1, 5, 2); g.fillRect(cx + w / 2 + 2, cy - 1, 5, 2);
    }
    it.baked = cv;
  };

  // ---- per-frame pass over the baked deck ----

  const pool = (g, x, y, r, rgb, a) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${rgb},${a})`);
    gr.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = gr;
    g.beginPath(); g.arc(x, y, r, 0, 6.2832); g.fill();
  };

  const itemCol = (i) =>
    i.type === "exit" ? "#39e07f" : i.type === "loot" ? "#e0a83f"
    : i.type === "enemy" ? "#f44" : i.type === "npc" ? "#ffd166" : "#58b6ff";

  // suited figure shared by npcs and survivors; face points its visor
  const person = (g, x, y, col, face) => {
    g.fillStyle = "rgba(0,0,0,0.45)";
    g.beginPath(); g.ellipse(x, y + 5, 10, 5.5, 0, 0, 6.2832); g.fill();
    g.save(); g.translate(x, y); g.rotate(face);
    g.fillStyle = "#10161f"; rrect(g, -14, -7, 6, 14, 2); g.fill(); // pack
    g.fillStyle = "#141e2c"; // boots trail the torso
    g.beginPath(); g.ellipse(-7, -5, 3.4, 2.6, 0, 0, 6.2832); g.fill();
    g.beginPath(); g.ellipse(-7, 5, 3.4, 2.6, 0, 0, 6.2832); g.fill();
    // torso: shoulders wide across the facing axis, not a bean
    g.shadowColor = col; g.shadowBlur = 10;
    g.fillStyle = col;
    g.beginPath(); g.ellipse(0, 0, 9, 6.6, 0, 0, 6.2832); g.fill();
    g.shadowBlur = 0;
    g.strokeStyle = "rgba(0,0,0,0.5)"; g.lineWidth = 1.4;
    g.beginPath(); g.ellipse(0, 0, 9, 6.6, 0, 0, 6.2832); g.stroke();
    // helmet dome forward with a thin visor slit - reads as a head
    g.fillStyle = "#0e1a28";
    g.beginPath(); g.arc(7.5, 0, 5, 0, 6.2832); g.fill();
    g.strokeStyle = col; g.lineWidth = 1.4;
    g.beginPath(); g.arc(7.5, 0, 5, -1.9, 1.9); g.stroke();
    g.strokeStyle = "rgba(190,230,255,0.85)"; g.lineWidth = 1.8;
    g.beginPath(); g.arc(8, 0, 4.4, -0.55, 0.55); g.stroke();
    g.restore();
  };

  const drawItem = (g, i, hot, now) => {
    const x = i.tx * TILE, y = i.ty * TILE, col = itemCol(i);
    const pulse = 0.5 + 0.5 * Math.sin(now / 520 + i.tx * 2.1);
    if (i.type === "exit") {
      const tx = Math.floor(i.tx), ty = Math.floor(i.ty);
      const vert = raw(it.room, tx - 1, ty) === "#" && raw(it.room, tx + 1, ty) === "#";
      g.shadowColor = col; g.shadowBlur = hot ? 16 : 9;
      g.strokeStyle = col; g.lineWidth = 2;
      g.globalAlpha = 0.5 + 0.4 * pulse;
      g.beginPath();
      if (vert) { g.moveTo(x - 11, y - 16); g.lineTo(x + 11, y - 16); g.moveTo(x - 11, y + 16); g.lineTo(x + 11, y + 16); }
      else { g.moveTo(x - 16, y - 11); g.lineTo(x - 16, y + 11); g.moveTo(x + 16, y - 11); g.lineTo(x + 16, y + 11); }
      g.stroke();
      g.globalAlpha = 1; g.shadowBlur = 0;
    } else if (i.type === "terminal") {
      g.fillStyle = "#0c111a"; rrect(g, x - 10, y - 7, 20, 15, 3); g.fill();
      g.strokeStyle = "#26344a"; g.lineWidth = 1; rrect(g, x - 9.5, y - 6.5, 19, 14, 3); g.stroke();
      g.shadowColor = col; g.shadowBlur = hot ? 14 : 8;
      g.fillStyle = "#0e2a38"; rrect(g, x - 7, y - 5, 14, 8, 2); g.fill();
      g.shadowBlur = 0;
      g.fillStyle = `rgba(140,225,255,${0.35 + 0.35 * pulse})`;
      g.fillRect(x - 5, y - 3, 10, 1.5); g.fillRect(x - 5, y, 6, 1.5);
      g.fillStyle = "#2c4258"; g.fillRect(x - 6, y + 5, 12, 2);
    } else if (i.type === "loot") {
      g.fillStyle = "#0d1219"; rrect(g, x - 10, y - 7, 20, 15, 2); g.fill();
      g.fillStyle = "#1a2431"; rrect(g, x - 10, y - 7, 20, 6, 2); g.fill();
      g.strokeStyle = "#2c3c52"; g.lineWidth = 1; rrect(g, x - 9.5, y - 6.5, 19, 14, 2); g.stroke();
      g.shadowColor = col; g.shadowBlur = hot ? 13 : 7;
      g.fillStyle = col; g.globalAlpha = 0.5 + 0.5 * pulse;
      g.fillRect(x - 2.5, y - 2, 5, 4);
      g.globalAlpha = 1; g.shadowBlur = 0;
    } else if (i.type === "npc") {
      const face = Math.atan2(it.p.y - i.ty, it.p.x - i.tx);
      person(g, x, y, col, face);
    } else {
      g.shadowColor = col; g.shadowBlur = hot ? 18 : 10;
      g.fillStyle = col; g.globalAlpha = hot ? 1 : 0.7;
      g.beginPath(); g.arc(x, y, hot ? 9 : 6.5, 0, 6.2832); g.fill();
      g.globalAlpha = 1; g.shadowBlur = 0;
    }
    // targeting ring under the gear
    g.strokeStyle = col; g.globalAlpha = hot ? 0.6 : 0.16 + 0.08 * pulse;
    g.lineWidth = 1.2;
    g.beginPath(); g.arc(x, y, 17, 0, 6.2832); g.stroke();
    g.globalAlpha = 1;
  };

  const bracket = (g, x, y, col, label) => {
    g.strokeStyle = col; g.lineWidth = 1.6;
    for (const [cx, cy, dx, dy] of [[-1, -1, 1, 1], [1, -1, -1, 1], [-1, 1, 1, -1], [1, 1, -1, -1]]) {
      g.beginPath();
      g.moveTo(x + cx * 24 + dx * 8, y + cy * 24);
      g.lineTo(x + cx * 24, y + cy * 24);
      g.lineTo(x + cx * 24, y + cy * 24 + dy * 8);
      g.stroke();
    }
    g.fillStyle = "#d7ecff";
    g.font = "600 13px monospace"; g.textAlign = "center";
    g.fillText(`E - ${label}`, x, y - 30);
    g.strokeStyle = "rgba(215,236,255,0.3)"; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x, y - 26); g.lineTo(x, y - 18); g.stroke();
  };

  const draw = () => {
    const { room, cam, p } = it, g = ctx;
    const W = canvas.width, H = canvas.height;
    const k = devicePixelRatio || 1;
    const now = performance.now();
    g.fillStyle = "#04070b";
    g.fillRect(0, 0, W, H);
    // space beyond the hull: sparse dim speckle so map edges read as
    // outside, not a hard clip
    g.save();
    g.translate(W / 2 - cam.x * TILE * k, H / 2 - cam.y * TILE * k);
    g.scale(k, k);
    for (let ty = -4; ty <= room.h + 4; ty++) for (let tx = -4; tx <= room.w + 4; tx++) {
      if (tx >= 0 && tx < room.w && ty >= 0 && ty < room.h) continue;
      const h = hash(tx * 13.7, ty * 7.3);
      if (h > 0.42) continue;
      const tw = 0.5 + 0.5 * Math.sin(now / 900 + tx * 3 + ty);
      g.fillStyle = `rgba(140,170,220,${0.05 + tw * 0.12})`;
      g.fillRect(tx * TILE + (h * 997) % TILE, ty * TILE + (h * 613) % TILE, 1.6, 1.6);
    }
    g.restore();
    g.save();
    g.translate(W / 2 - cam.x * TILE * it.zoom * k, H / 2 - cam.y * TILE * it.zoom * k);
    g.scale(k * it.zoom, k * it.zoom);
    g.drawImage(it.baked, 0, 0, room.w * TILE, room.h * TILE);

    // additive light pass: pools, lamps, hazard fire
    g.globalCompositeOperation = "lighter";
    for (const d of it.deco.doors) {
      const x = (d.tx + 0.5) * TILE, y = (d.ty + 0.5) * TILE;
      const pu = 0.6 + 0.4 * Math.sin(now / 480 + d.tx);
      pool(g, x, y, TILE * 1.3, "70,210,150", 0.045 + 0.03 * pu);
      g.fillStyle = `rgba(110,240,170,${0.45 + 0.4 * pu})`;
      g.beginPath();
      g.arc(d.vert ? x : x - TILE * 0.3, d.vert ? y - TILE * 0.36 : y, 2.2, 0, 6.2832);
      g.fill();
    }
    for (const f of it.deco.fires) {
      const x = (f.tx + 0.5) * TILE, y = (f.ty + 0.5) * TILE;
      const fl = 0.5 + 0.5 * Math.sin(now / 90 + f.tx * 7 + f.ty);
      pool(g, x, y, TILE * 2.2, "255,130,40", 0.10 + fl * 0.09);
      g.fillStyle = `rgba(255,${110 + fl * 70 | 0},25,${0.4 + fl * 0.4})`;
      g.beginPath(); g.arc(x, y, 7 + fl * 5, 0, 6.2832); g.fill();
      g.fillStyle = `rgba(255,220,140,${0.5 + fl * 0.4})`;
      g.beginPath(); g.arc(x + (fl - 0.5) * 6, y - fl * 4, 3, 0, 6.2832); g.fill();
      for (let i = 0; i < 2; i++) {
        const ep = (now / 700 + f.tx + i * 0.5) % 1;
        g.fillStyle = `rgba(255,180,80,${(1 - ep) * 0.6})`;
        g.fillRect(x + (hash(f.tx + i, f.ty) - 0.5) * 18, y - ep * 16, 2, 2);
      }
    }
    for (const s of it.deco.sparks) {
      const x = (s.tx + 0.5) * TILE, y = (s.ty + 0.5) * TILE;
      const on = hash((now / 260) | 0, s.tx * 13 + s.ty) > 0.4;
      if (on) {
        pool(g, x, y, TILE * 1.6, "110,220,255", 0.16);
        g.strokeStyle = "rgba(150,230,255,0.9)"; g.lineWidth = 1.6;
        g.beginPath();
        let px = x - 18, py = y + (hash(s.tx, (now / 260) | 0) - 0.5) * 12;
        g.moveTo(px, py);
        for (let i = 1; i <= 4; i++) {
          px = x - 18 + i * 9;
          py = y + (hash(s.tx * 3 + i, (now / 260) | 0) - 0.5) * 20;
          g.lineTo(px, py);
        }
        g.stroke();
      } else {
        pool(g, x, y, TILE, "110,220,255", 0.04);
      }
    }
    for (const b of it.deco.blinks) {
      const x = (b.tx + 0.5) * TILE, y = (b.ty + 0.5) * TILE;
      const on = Math.sin(now / 400 + b.ph) > -0.2;
      g.fillStyle = on ? "rgba(120,230,255,0.8)" : "rgba(120,230,255,0.15)";
      g.fillRect(x - 1.5, y - 15, 3, 3);
    }
    for (const i of room.items) {
      if (i.used) continue;
      const col = itemCol(i);
      const rgb = i.type === "exit" ? "60,220,130" : i.type === "loot" ? "224,168,63"
        : i.type === "npc" ? "255,209,102" : "88,182,255";
      const pu = 0.5 + 0.5 * Math.sin(now / 520 + i.tx * 2.1);
      pool(g, i.tx * TILE, i.ty * TILE, TILE * 1.6, rgb, (i === it.prompt ? 0.2 : 0.1) + 0.04 * pu);
    }
    for (const m of it.motes) {
      const mx = m.x + Math.sin(now / 2400 + m.ph) * 1.2 + m.vx * (now / 1000 % 60);
      const my = m.y + Math.cos(now / 3100 + m.ph) * 1.2 + m.vy * (now / 1000 % 60);
      g.fillStyle = `rgba(160,200,240,${m.a * (0.6 + 0.4 * Math.sin(now / 900 + m.ph))})`;
      g.fillRect(mx * TILE, my * TILE, 1.6, 1.6);
    }
    // drone vision wedges sit in the light pass so they glow over the deck
    for (const e of it.enemies) {
      if (e.stun > 0) continue;
      const x = e.x * TILE, y = e.y * TILE;
      const gr = g.createRadialGradient(x, y, 6, x, y, 4 * TILE);
      gr.addColorStop(0, e.mem > 0 ? "rgba(255,80,60,0.22)" : "rgba(255,90,70,0.13)");
      gr.addColorStop(1, "rgba(255,80,60,0)");
      g.fillStyle = gr;
      g.beginPath(); g.moveTo(x, y); g.arc(x, y, 4 * TILE, e.dir - 0.55, e.dir + 0.55); g.fill();
    }
    // player light: suit halo + a headlamp wedge ahead
    {
      const px = p.x * TILE, py = p.y * TILE;
      pool(g, px, py, TILE * 1.7, "120,180,255", 0.13);
      g.save(); g.translate(px, py); g.rotate(p.face);
      const lg = g.createLinearGradient(8, 0, TILE * 1.5, 0);
      lg.addColorStop(0, "rgba(200,230,255,0.10)");
      lg.addColorStop(1, "rgba(200,230,255,0)");
      g.fillStyle = lg;
      g.beginPath(); g.moveTo(6, 0); g.arc(6, 0, TILE * 1.4, -0.42, 0.42); g.fill();
      g.restore();
    }
    g.globalCompositeOperation = "source-over";

    for (const i of room.items) {
      if (i.used) continue;
      drawItem(g, i, i === it.prompt, now);
    }
    // survivors: suited figure + distress ping while trapped
    for (const s of it.survivors) {
      if (s.mode === "evacuated") continue;
      const x = s.x * TILE, y = s.y * TILE;
      const col = s.mode === "follow" ? "#49d96b" : "#f0aa44";
      const face = Math.atan2(p.y - s.y, p.x - s.x);
      if (s.mode === "trapped") {
        const ph = (now / 1400) % 1;
        g.strokeStyle = `rgba(240,170,68,${(1 - ph) * 0.55})`;
        g.lineWidth = 1.5;
        g.beginPath(); g.arc(x, y, 8 + ph * 26, 0, 6.2832); g.stroke();
      }
      person(g, x, y, col, face);
      if (it.prompt && it.prompt.s === s) bracket(g, x, y, col, it.prompt.label);
    }
    for (const e of it.enemies) {
      const x = e.x * TILE, y = e.y * TILE;
      if (e.stun > 0) {
        g.fillStyle = "#232c3a"; g.beginPath(); g.arc(x, y, 10, 0, 6.2832); g.fill();
        g.strokeStyle = "#3a4658"; g.lineWidth = 1.5;
        g.beginPath(); g.arc(x, y, 10, 0, 6.2832); g.stroke();
        if (hash((now / 180) | 0, 99) > 0.5) {
          g.strokeStyle = "rgba(140,230,255,0.8)";
          g.beginPath(); g.moveTo(x - 5, y - 4); g.lineTo(x + 1, y); g.lineTo(x - 3, y + 5); g.stroke();
        }
        continue;
      }
      g.save(); g.translate(x, y); g.rotate(e.dir);
      // chassis: octagon hull + rim, scanner ring sweeps around it
      g.fillStyle = "#1c1216";
      g.beginPath();
      for (let s2 = 0; s2 < 8; s2++) {
        const a = s2 * 0.785 + 0.393;
        const m2 = s2 ? "lineTo" : "moveTo";
        g[m2](Math.cos(a) * 11, Math.sin(a) * 11);
      }
      g.closePath(); g.fill();
      g.strokeStyle = e.mem > 0 ? "#ff5544" : "#b04038"; g.lineWidth = 1.5; g.stroke();
      g.strokeStyle = "rgba(255,120,90,0.5)"; g.lineWidth = 1.5;
      const sw = now / 420;
      g.beginPath(); g.arc(0, 0, 13.5, sw, sw + 1.4); g.stroke();
      g.shadowColor = "#f33"; g.shadowBlur = 12;
      g.fillStyle = e.mem > 0 ? "#ff5544" : "#d94a3c";
      g.beginPath(); g.arc(0, 0, 5.5, 0, 6.2832); g.fill();
      g.shadowBlur = 0;
      g.fillStyle = "#ffe9e0";
      g.beginPath(); g.arc(8, 0, 2.2, 0, 6.2832); g.fill();
      g.restore();
      g.strokeStyle = "rgba(255,90,70,0.25)"; g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(e.dir - 0.55) * 4 * TILE, y + Math.sin(e.dir - 0.55) * 4 * TILE);
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(e.dir + 0.55) * 4 * TILE, y + Math.sin(e.dir + 0.55) * 4 * TILE);
      g.stroke();
      if (it.prompt && it.prompt.e === e) bracket(g, x, y, "#ff6a5a", it.prompt.label);
    }
    if (it.prompt && !it.prompt.e && !it.prompt.s)
      bracket(g, it.prompt.tx * TILE, it.prompt.ty * TILE, itemCol(it.prompt), it.prompt.label);

    // player: suited figure - shadow, backpack, body, visor, chest lamp
    {
      const px = p.x * TILE, py = p.y * TILE;
      const sp = Math.hypot(p.vx, p.vy);
      const bob = Math.sin(now / 140) * Math.min(1, sp / SPEED);
      g.fillStyle = "rgba(0,0,0,0.5)";
      g.beginPath(); g.ellipse(px, py + 5, 12, 6, 0, 0, 6.2832); g.fill();
      g.save(); g.translate(px, py); g.rotate(p.face);
      if (p.sprint && sp > SPEED) {
        g.strokeStyle = "rgba(140,200,255,0.25)"; g.lineWidth = 3;
        g.beginPath(); g.moveTo(-14, 0); g.lineTo(-30, 0); g.stroke();
      }
      g.fillStyle = "#1c2a3c"; rrect(g, -17, -8, 9, 16, 3); g.fill();
      g.strokeStyle = "#33507a"; g.lineWidth = 1; rrect(g, -16.5, -7.5, 8, 15, 3); g.stroke();
      g.fillStyle = "#0e1a28"; // legs trail the torso
      g.beginPath(); g.ellipse(-9 - bob * 2, -5.5, 4, 3, 0, 0, 6.2832); g.fill();
      g.beginPath(); g.ellipse(-9 + bob * 2, 5.5, 4, 3, 0, 0, 6.2832); g.fill();
      g.shadowColor = "#7fb8ff"; g.shadowBlur = 14;
      g.fillStyle = "#a9cdf7";
      g.beginPath(); g.ellipse(0, 0, 10.5, 7.6, 0, 0, 6.2832); g.fill(); // shoulders across face
      g.shadowBlur = 0;
      g.strokeStyle = "#16273c"; g.lineWidth = 1.6;
      g.beginPath(); g.ellipse(0, 0, 10.5, 7.6, 0, 0, 6.2832); g.stroke();
      g.fillStyle = "#0e1a28"; // helmet dome forward
      g.beginPath(); g.arc(9.5, 0, 5.5, 0, 6.2832); g.fill();
      g.strokeStyle = "#3d6ea8"; g.lineWidth = 1.4;
      g.beginPath(); g.arc(9.5, 0, 5.5, -1.8, 1.8); g.stroke();
      g.strokeStyle = "rgba(190,230,255,0.9)"; g.lineWidth = 2;
      g.beginPath(); g.arc(10.2, 0, 4.8, -0.5, 0.5); g.stroke(); // visor slit
      g.fillStyle = "#ffd166";
      g.beginPath(); g.arc(2, 6, 1.8, 0, 6.2832); g.fill();
      g.restore();
      if (p.hurtT > 0) {
        g.strokeStyle = `rgba(255,80,60,${p.hurtT * 0.5})`;
        g.lineWidth = 2.5;
        g.beginPath(); g.arc(px, py, R * TILE + 6, 0, 6.2832); g.stroke();
      }
    }
    g.restore();

    // CRT dressing: scanlines + speckle over the whole frame
    if (!draw.pat) {
      const c = document.createElement("canvas");
      c.width = c.height = 8;
      const pg = c.getContext("2d");
      pg.fillStyle = "rgba(0,0,0,0.10)"; pg.fillRect(0, 0, 8, 2);
      pg.fillStyle = "rgba(255,255,255,0.02)"; pg.fillRect(2, 5, 1, 1); pg.fillRect(6, 1, 1, 1);
      draw.pat = g.createPattern(c, "repeat");
    }
    g.fillStyle = draw.pat;
    g.fillRect(0, 0, W, H);

    if (room.airless) {
      g.fillStyle = "rgba(90,140,200,0.045)"; g.fillRect(0, 0, W, H);
      const fl = hash((now / 130) | 0, 7);
      if (fl < 0.07) { g.fillStyle = `rgba(0,0,0,${0.10 + fl})`; g.fillRect(0, 0, W, H); }
    }
    if (p.hurtT > 0) {
      const hg = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.7);
      hg.addColorStop(0, "rgba(255,40,20,0)");
      hg.addColorStop(1, `rgba(255,40,20,${p.hurtT * 0.3})`);
      g.fillStyle = hg; g.fillRect(0, 0, W, H);
    }

    const vig = g.createRadialGradient(W / 2, H / 2, H * 0.36, W / 2, H / 2, H * 0.8);
    vig.addColorStop(0, "rgba(0,0,0,0)");
    vig.addColorStop(1, "rgba(2,4,8,0.72)");
    g.fillStyle = vig;
    g.fillRect(0, 0, W, H);

    g.fillStyle = "#7fa4c4";
    g.font = `${12 * k}px monospace`;
    g.textAlign = "left";
    g.fillText(`${room.name}  -  WASD move - Shift sprint - E interact`, 12 * k, 20 * k);
    if (room.airless || p.hp < 3) {
      const blink = it.o2warn && Math.floor(now / 300) % 2;
      g.fillStyle = blink ? "#ff5a3c" : "#6fd";
      g.fillText(`O2 ${Math.ceil(p.o2)}%   SUIT ${"||".repeat(Math.max(0, p.hp))}`, 12 * k, 38 * k);
      it.o2warn = 0;
    }
  };

  return it;
}
