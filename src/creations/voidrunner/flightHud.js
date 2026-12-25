import * as THREE from "three";

// The flight HUD, drawn on one 2D canvas. Gauges sit in arcs round the
// crosshair, so nothing needs a glance at a corner in a fight: shield and
// hull on the left, gun heat and boost on the right, missiles underneath.
const PAPER = "#e9e4d6", INK = "#15171a", ORANGE = "#f26a1b", RED = "#ff4a30", BLUE = "#8fd0e8";
const FACE = "Bahnschrift, 'DIN Alternate', 'Roboto Condensed', sans-serif";
const dist = (d) => (d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`);

export function createFlightHud(ui, camera) {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
  // the shadow keeps thin lines readable over a bright planet
  canvas.style.filter = "drop-shadow(0 0 2px rgba(0,0,0,.85))";
  const g = canvas.getContext("2d");
  const p = new THREE.Vector3();
  let w = 0, h = 0, cx = 0, cy = 0, hurt = 0, ghost = 1;

  // World point to screen. Anything out of view is pinned to an ellipse.
  function project(world) {
    p.copy(world).project(camera);
    const behind = p.z > 1;
    let x = behind ? -p.x : p.x, y = behind ? -p.y : p.y;
    const off = behind || Math.abs(x) > 0.94 || Math.abs(y) > 0.9;
    if (off) { const a = Math.atan2(y, x); x = Math.cos(a) * 0.86; y = Math.sin(a) * 0.8; }
    return { x: (x * 0.5 + 0.5) * w, y: (0.5 - y * 0.5) * h, off, a: Math.atan2(-y * h, x * w) };
  }
  // `from`..`to` in turns, filled to k from `from`
  function arc(r, from, to, k, color, width) {
    const T = Math.PI * 2;
    g.lineWidth = width;
    g.strokeStyle = "rgba(8,9,11,.5)";
    g.beginPath(); g.arc(cx, cy, r, from * T, to * T, to < from); g.stroke();
    if (k <= 0.004) return;
    g.strokeStyle = color;
    g.beginPath(); g.arc(cx, cy, r, from * T, (from + (to - from) * Math.min(1, k)) * T, to < from); g.stroke();
  }
  function plate(text, x, y, bg, fg, align = "left", size = 14) {
    g.font = `600 ${size}px ${FACE}`;
    const tw = g.measureText(text).width + 14;
    const x0 = align === "center" ? x - tw / 2 : align === "right" ? x - tw : x;
    g.fillStyle = bg;
    g.fillRect(x0, y - size * 0.75, tw, size * 1.5);
    g.fillStyle = fg;
    g.textBaseline = "middle";
    g.textAlign = "left";
    g.fillText(text, x0 + 7, y + 1);
    return tw;
  }
  function pointer(s, color, size = 9) {
    g.save();
    g.translate(s.x, s.y);
    g.rotate(s.a);
    g.fillStyle = color;
    g.beginPath(); g.moveTo(size, 0); g.lineTo(-size * 0.7, size * 0.8); g.lineTo(-size * 0.25, 0); g.lineTo(-size * 0.7, -size * 0.8); g.fill();
    g.restore();
  }

  return {
    mount() { ui.hud.append(canvas); hurt = 0; },
    hurt(k) { hurt = Math.min(1, hurt + k); },
    // s: { player, max, target: {pos, label, near}|null, foes, boss, lead, lock: {target, k}, missiles, docked, time }
    draw(s, dt) {
      const px = Math.min(devicePixelRatio, 2);
      if (canvas.width !== Math.round(innerWidth * px) || canvas.height !== Math.round(innerHeight * px)) { canvas.width = Math.round(innerWidth * px); canvas.height = Math.round(innerHeight * px); }
      w = innerWidth; h = innerHeight; cx = w / 2; cy = h / 2;
      g.setTransform(px, 0, 0, px, 0, 0);
      g.clearRect(0, 0, w, h);
      hurt *= Math.exp(-dt * 3);
      const low = s.player.hull < 35 ? 0.22 + 0.12 * Math.sin(s.time * 5) : 0;
      if (hurt + low > 0.02) {
        const v = g.createRadialGradient(cx, cy, h * 0.35, cx, cy, h * 0.95);
        v.addColorStop(0, "rgba(200,25,5,0)"); v.addColorStop(1, `rgba(200,25,5,${Math.min(0.75, hurt + low)})`);
        g.fillStyle = v; g.fillRect(0, 0, w, h);
      }
      const P = s.player, R = Math.min(w, h) * 0.115;
      // the cluster fades back when nothing is going on
      const busy = s.foes.length || s.boss || P.shield < s.max.shield - 1 || P.heat > 0.05 || P.energy < 0.98 || P.hull < 99;
      ghost += ((s.docked ? 0 : busy ? 1 : 0.35) - ghost) * Math.min(1, dt * 4);
      g.globalAlpha = ghost;
      g.lineCap = "butt";
      arc(R + 7, 0.41, 0.59, P.shield / s.max.shield, BLUE, 5);
      arc(R, 0.41, 0.59, P.hull / 100, P.hull < 35 ? RED : PAPER, 5);
      arc(R + 7, 0.09, -0.09, P.heat, P.hot ? (s.time % 0.3 < 0.15 ? RED : ORANGE) : P.heat > 0.75 ? RED : ORANGE, 5);
      arc(R, 0.09, -0.09, P.energy, "#d9d3a8", 5);
      for (let i = 0; i < s.max.missiles; i++) {
        const x = cx + (i - (s.max.missiles - 1) / 2) * 11;
        g.fillStyle = i < P.missiles ? PAPER : "rgba(8,9,11,.5)";
        g.fillRect(x - 2.5, cy + R - 4, 5, 13);
      }
      g.font = `600 15px ${FACE}`;
      g.textBaseline = "middle";
      g.fillStyle = PAPER;
      g.textAlign = "right";
      g.fillText(`${Math.round(P.vel.length())} m/s`, cx - R - 20, cy);
      if (P.hot) { g.textAlign = "left"; g.fillStyle = RED; g.fillText("Guns too hot", cx + R + 20, cy); }
      g.globalAlpha = s.docked ? 0 : 1;

      // crosshair: where the guns point, and a ring where the stick is pushed
      g.strokeStyle = "rgba(255,255,255,.85)";
      g.lineWidth = 1.5;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.beginPath(); g.moveTo(cx + dx * 5, cy + dy * 5); g.lineTo(cx + dx * 12, cy + dy * 12); g.stroke(); }
      const k = Math.min(w, h) * 0.2;
      g.beginPath(); g.arc(cx + P.stick.x * k, cy + P.stick.y * k, 5, 0, 7); g.stroke();

      for (const f of s.foes) {
        const q = project(f.pos);
        if (q.off) { pointer(q, RED, 11); continue; }
        const r = Math.max(13, Math.min(70, ((f.r * 1.35) / f.pos.distanceTo(camera.position)) * h * 0.8));
        g.strokeStyle = RED;
        g.lineWidth = 2;
        const c = r * 0.4;
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { g.beginPath(); g.moveTo(q.x + sx * r, q.y + sy * (r - c)); g.lineTo(q.x + sx * r, q.y + sy * r); g.lineTo(q.x + sx * (r - c), q.y + sy * r); g.stroke(); }
        if (f.max && f.hp < f.max) { g.fillStyle = "rgba(8,9,11,.6)"; g.fillRect(q.x - r, q.y + r + 5, r * 2, 3); g.fillStyle = RED; g.fillRect(q.x - r, q.y + r + 5, (r * 2 * Math.max(0, f.hp)) / f.max, 3); }
      }
      if (s.lead) { const q = project(s.lead); if (!q.off) { g.strokeStyle = "#ffd08a"; g.lineWidth = 2; g.beginPath(); g.arc(q.x, q.y, 6, 0, 7); g.stroke(); } }
      if (s.lock.target && P.missiles > 0) {
        const q = project(s.lock.target.pos);
        if (!q.off) {
          const done = s.lock.k >= 1, r = done ? 24 : 58 - 34 * s.lock.k;
          g.strokeStyle = done ? ORANGE : "rgba(242,106,27,.7)";
          g.lineWidth = done ? 3 : 1.5;
          g.save(); g.translate(q.x, q.y); g.rotate(Math.PI / 4); g.strokeRect(-r / 1.4, -r / 1.4, r * 1.43, r * 1.43); g.restore();
          if (done) plate("Right mouse", q.x + 26, q.y - 26, ORANGE, INK, "left", 13);
        }
      }
      g.globalAlpha = 1;
      if (s.target) {
        const q = project(s.target.pos), text = s.docked ? s.target.label : `${s.target.label}  ${dist(s.target.d)}`;
        if (!s.docked) {
          if (q.off) pointer(q, PAPER, 12);
          else { g.fillStyle = PAPER; g.strokeStyle = INK; g.lineWidth = 1; g.beginPath(); g.moveTo(q.x, q.y + 2); g.lineTo(q.x - 7, q.y - 9); g.lineTo(q.x + 7, q.y - 9); g.closePath(); g.fill(); g.stroke(); }
          plate(text, Math.min(w - 230, Math.max(12, q.x + 14)), q.y - (q.off ? 22 : 16), PAPER, INK);
        }
      }
      if (s.boss) {
        const bw = Math.min(520, w * 0.5), y = 40;
        plate("The Tithe", cx - bw / 2, y - 16, RED, "#fff");
        g.fillStyle = "rgba(8,9,11,.65)"; g.fillRect(cx - bw / 2, y, bw, 9);
        g.fillStyle = RED;
        if (s.boss.phase === 1) s.boss.turrets.forEach((t, i) => g.fillRect(cx - bw / 2 + (i * bw) / 4 + 1, y + 1, (bw / 4 - 2) * Math.max(0, t.hp / t.max), 7));
        else g.fillRect(cx - bw / 2 + 1, y + 1, (bw - 2) * Math.max(0, s.boss.core / s.boss.coreMax), 7);
        plate(s.boss.phase === 1 ? "Turrets" : "Vents open, both sides", cx + bw / 2, y - 16, "rgba(8,9,11,.7)", PAPER, "right", 13);
      }
    },
  };
}
