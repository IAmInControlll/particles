import { surface } from "./models.js";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { canvasTexture, rng, glow, lightCone } from "./kit.js";

// Textures, materials and props that only the Blackbird interior uses.
// Everything faces +Z with its origin on the floor (or on the wall
// surface for wall-mounted pieces) unless noted.

const memo = (f) => { let v; return () => v ?? (v = f()); };
const MONO = "Consolas, ui-monospace, monospace";

// rotation.y that turns a +Z-facing prop toward a world axis
export const FACE = { pz: 0, px: Math.PI / 2, nz: Math.PI, nx: -Math.PI / 2 };

export const std = (color, roughness = 0.7, metalness = 0.4, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

// Box whose UVs are in world metres / tile, so one panel texture reads at
// the same scale on a 2 m door post and a 28 m hull wall.
export function tiledBox(w, h, d, tile = 3) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const s = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++)
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, (uv.getX(i) * s[f][0]) / tile, (uv.getY(i) * s[f][1]) / tile);
    }
  return g;
}

function drawArrow(g, cx, cy, r, dir) {
  g.save();
  g.translate(cx, cy);
  g.rotate({ right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 }[dir]);
  g.beginPath();
  g.moveTo(-r, -r * 0.2); g.lineTo(0.05 * r, -r * 0.2); g.lineTo(0.05 * r, -r * 0.75);
  g.lineTo(r, 0);
  g.lineTo(0.05 * r, r * 0.75); g.lineTo(0.05 * r, r * 0.2); g.lineTo(-r, r * 0.2);
  g.closePath();
  g.fill();
  g.restore();
}

// Photoluminescent stencilled wayfinding: readable in the dark without
// being a light source. `arrow` is from the reader's point of view.
export function stencilSign(text, width, { arrow, color = "#b9ffd6", sub, intensity = 0.6, aspect = 4, frame = true } = {}) {
  const W = 1024, H = Math.round(W / aspect);
  const tex = canvasTexture(W, H, (g) => {
    const r = rng(text.length * 7 + 3);
    g.fillStyle = g.strokeStyle = color;
    g.lineWidth = 7;
    if (frame) g.strokeRect(16, 16, W - 32, H - 32);
    let x0 = 44, x1 = W - 44;
    if (arrow === "right") { drawArrow(g, W - H * 0.52, H / 2, H * 0.27, arrow); x1 = W - H * 0.95; }
    else if (arrow) { drawArrow(g, H * 0.52, H / 2, H * 0.27, arrow); x0 = H * 0.95; }
    const ty = sub ? H * 0.41 : H * 0.53;
    g.font = `700 ${Math.round(sub ? H * 0.4 : H * 0.48)}px ${MONO}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, (x0 + x1) / 2, ty, x1 - x0 - 16);
    if (sub) {
      g.font = `500 ${Math.round(H * 0.16)}px ${MONO}`;
      g.globalAlpha = 0.75;
      g.fillText(sub, (x0 + x1) / 2, H * 0.77, x1 - x0 - 16);
      g.globalAlpha = 1;
    }
    g.globalCompositeOperation = "destination-out";
    g.fillRect(x0, ty - 3, x1 - x0, 5);
    for (let i = 0; i < 260; i++) {
      g.globalAlpha = r() * 0.8;
      g.fillRect(r() * W, r() * H, 2 + r() * 14, 1 + r() * 3);
    }
  });
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(width, width / aspect),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false, color: new THREE.Color(intensity, intensity, intensity) }),
  );
  m.renderOrder = 2;
  m.userData.wall = true;
  return m;
}

export function floorArrow(size = 1.2, color = "#b9ffd6", intensity = 0.5) {
  const tex = canvasTexture(256, 256, (g) => {
    g.strokeStyle = color;
    g.lineWidth = 26;
    g.lineJoin = "miter";
    for (const y of [70, 150]) {
      g.beginPath(); g.moveTo(48, y + 70); g.lineTo(128, y - 10); g.lineTo(208, y + 70); g.stroke();
    }
  });
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false, color: new THREE.Color(intensity, intensity, intensity) }),
  );
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = 2;
  return m;
}

// ---------------------------------------------------------------- screens
const SCREEN_W = 512, SCREEN_H = 320;

function screenBase(g, title, color) {
  g.fillStyle = "#020608";
  g.fillRect(0, 0, SCREEN_W, SCREEN_H);
  g.fillStyle = color;
  g.globalAlpha = 0.16;
  g.fillRect(0, 0, SCREEN_W, 34);
  g.globalAlpha = 1;
  g.font = `600 18px ${MONO}`;
  g.textBaseline = "middle";
  g.textAlign = "left";
  g.fillText(title, 14, 18);
  g.textAlign = "right";
  g.fillText("BLACKBIRD // DK2", SCREEN_W - 14, 18);
  g.textAlign = "left";
  g.strokeStyle = color;
  g.lineWidth = 2;
}

function scanlines(g) {
  g.fillStyle = "rgba(0,0,0,.28)";
  for (let y = 0; y < SCREEN_H; y += 4) g.fillRect(0, y, SCREEN_W, 1.5);
}

const DRAW = {
  log(g, r, color, o) {
    screenBase(g, o.title || "SYS LOG", color);
    g.font = `15px ${MONO}`;
    for (let i = 0; i < 12; i++) {
      const y = 58 + i * 21;
      g.globalAlpha = 0.35 + r() * 0.6;
      g.fillRect(14, y - 5, 54, 9);
      let x = 80;
      while (x < SCREEN_W - 70 && r() < 0.86) { const w = 14 + r() * 70; g.fillRect(x, y - 5, w, 9); x += w + 8; }
    }
    g.globalAlpha = 1;
  },
  graph(g, r, color, o) {
    screenBase(g, o.title || "BUS LOAD", color);
    g.globalAlpha = 0.22;
    for (let x = 14; x < SCREEN_W; x += 44) { g.beginPath(); g.moveTo(x, 48); g.lineTo(x, 300); g.stroke(); }
    for (let y = 48; y < 310; y += 42) { g.beginPath(); g.moveTo(14, y); g.lineTo(498, y); g.stroke(); }
    g.globalAlpha = 1;
    for (const [c, base] of [[color, 200], ["#ffb347", 130]]) {
      g.strokeStyle = c;
      g.lineWidth = 3;
      g.beginPath();
      let y = base;
      for (let x = 14; x <= 498; x += 11) { y = Math.max(60, Math.min(290, y + (r() - 0.5) * 34)); x === 14 ? g.moveTo(x, y) : g.lineTo(x, y); }
      g.stroke();
    }
  },
  // deck plan drawn from the real room table: a map the player can read
  schem(g, r, color, o) {
    screenBase(g, "DECK 2 PLAN", color);
    const rooms = o.rooms || [];
    const b = rooms.reduce((a, [, x0, x1, z0, z1]) => [Math.min(a[0], x0), Math.max(a[1], x1), Math.min(a[2], z0), Math.max(a[3], z1)], [1e9, -1e9, 1e9, -1e9]);
    const k = Math.min((SCREEN_W - 40) / (b[1] - b[0]), (SCREEN_H - 70) / (b[3] - b[2]));
    const ox = (SCREEN_W - (b[1] - b[0]) * k) / 2, oy = 48 + (SCREEN_H - 62 - (b[3] - b[2]) * k) / 2;
    g.font = `600 13px ${MONO}`;
    g.textAlign = "center";
    for (const [name, x0, x1, z0, z1] of rooms) {
      const X = ox + (x0 - b[0]) * k, Y = oy + (z0 - b[2]) * k, w = (x1 - x0) * k, h = (z1 - z0) * k;
      g.globalAlpha = 0.14; g.fillRect(X, Y, w, h);
      g.globalAlpha = 1; g.strokeRect(X, Y, w, h);
      if (name) g.fillText(name, X + w / 2, Y + h / 2);
    }
    if (o.here) {
      g.fillStyle = "#ffb347";
      g.beginPath(); g.arc(ox + (o.here[0] - b[0]) * k, oy + (o.here[1] - b[2]) * k, 6, 0, 7); g.fill();
    }
  },
  warn(g, r, color, o) {
    screenBase(g, o.title || "ALERT", color);
    g.textAlign = "center";
    g.font = `700 44px ${MONO}`;
    g.fillText(o.big || "NOMINAL", SCREEN_W / 2, 150, SCREEN_W - 40);
    g.font = `500 18px ${MONO}`;
    g.globalAlpha = 0.8;
    g.fillText(o.small || "", SCREEN_W / 2, 210, SCREEN_W - 40);
    g.globalAlpha = 1;
    g.lineWidth = 4;
    g.strokeRect(30, 80, SCREEN_W - 60, 170);
  },
  vitals(g, r, color) {
    screenBase(g, "CRYO 03 // VITALS", color);
    for (let row = 0; row < 3; row++) {
      const y0 = 92 + row * 76;
      g.strokeStyle = ["#7cf0a8", color, "#ffb347"][row];
      g.lineWidth = 3;
      g.beginPath();
      for (let x = 14; x <= 380; x += 4) {
        const ph = (x % 76) / 76;
        const y = y0 - (row === 0 ? (ph > 0.42 && ph < 0.5 ? 34 : ph > 0.5 && ph < 0.56 ? -16 : 0) : Math.sin(x * (0.05 + row * 0.03)) * 14) + (r() - 0.5) * 3;
        x === 14 ? g.moveTo(x, y) : g.lineTo(x, y);
      }
      g.stroke();
      g.fillStyle = g.strokeStyle;
      g.font = `700 34px ${MONO}`;
      g.fillText(["52", "94%", "35.1"][row], 404, y0);
    }
  },
  course(g, r, color) {
    screenBase(g, "FLIGHT RECORDER // LAST VECTOR", color);
    for (let i = 0; i < 160; i++) { g.globalAlpha = r() * 0.7; g.fillRect(r() * SCREEN_W, 40 + r() * 270, 2, 2); }
    g.globalAlpha = 1;
    g.setLineDash([8, 8]);
    g.strokeStyle = "#ffb347";
    g.lineWidth = 3;
    g.beginPath(); g.moveTo(70, 270); g.bezierCurveTo(180, 240, 240, 110, 430, 84); g.stroke();
    g.setLineDash([]);
    g.strokeStyle = color;
    g.strokeRect(58, 258, 24, 24);
    g.fillStyle = "#ffb347";
    g.beginPath(); g.arc(430, 84, 8, 0, 7); g.fill();
    g.font = `600 15px ${MONO}`;
    g.fillText("LIFEBOATS x4", 330, 116);
    g.fillStyle = color;
    g.fillText("BLACKBIRD", 92, 286);
  },
  text(g, r, color, o) {
    screenBase(g, o.title || "TERMINAL", color);
    g.font = `600 ${o.size || 24}px ${MONO}`;
    (o.lines || []).forEach((l, i) => g.fillText(l, 22, 80 + i * (o.size || 24) * 1.5, SCREEN_W - 44));
  },
  keys(g, r, color) {
    g.fillStyle = "#04080a";
    g.fillRect(0, 0, SCREEN_W, SCREEN_H);
    for (let y = 16; y < SCREEN_H - 20; y += 30)
      for (let x = 14; x < SCREEN_W - 30; x += 34) {
        if (r() < 0.25) continue;
        g.fillStyle = r() < 0.12 ? "#ffb347" : r() < 0.08 ? "#ff5a4e" : color;
        g.globalAlpha = 0.25 + r() * 0.75;
        g.fillRect(x, y, r() < 0.2 ? 58 : 24, 18);
      }
    g.globalAlpha = 1;
  },
};

export function screenTexture(kind, { seed = 1, color = "#6fe3ff", ...o } = {}) {
  return canvasTexture(SCREEN_W, SCREEN_H, (g) => {
    DRAW[kind](g, rng(seed), color, o);
    if (kind !== "keys") scanlines(g);
  });
}

// Unlit display; the mode scales material.color to boot or kill it.
export function screen(tex, w, h = (w * SCREEN_H) / SCREEN_W) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, color: 0x000000 }));
  m.userData.wall = true;
  return m;
}

// ------------------------------------------------------------- surfaces
export const frostTexture = memo(() =>
  canvasTexture(512, 512, (g) => {
    const r = rng(11);
    for (let i = 0; i < 1100; i++) {
      const a = r() * 6.283, d = Math.pow(r(), 0.7) * 215 * (0.6 + 0.4 * Math.sin(a * 3 + 1) ** 2);
      const x = 256 + Math.cos(a) * d, y = 256 + Math.sin(a) * d, rad = 6 + r() * 34;
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, `rgba(235,246,255,${0.05 + r() * 0.12})`);
      gr.addColorStop(1, "rgba(235,246,255,0)");
      g.fillStyle = gr;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    g.strokeStyle = "rgba(255,255,255,.22)";
    g.lineWidth = 1;
    for (let i = 0; i < 520; i++) {
      const a = r() * 6.283, d = r() * 190, x = 256 + Math.cos(a) * d, y = 256 + Math.sin(a) * d, b = r() * 6.283, l = 4 + r() * 16;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(b) * l, y + Math.sin(b) * l); g.stroke();
    }
  }),
);

const frostMaterial = memo(
  () => new THREE.MeshStandardMaterial({ map: frostTexture(), color: 0xdcefff, transparent: true, depthWrite: false, roughness: 0.28, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
);

export function frost(w, h) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), frostMaterial());
  m.renderOrder = 1;
  return m;
}

export const hazardTexture = memo(() =>
  canvasTexture(128, 128, (g) => {
    g.fillStyle = "#16130c";
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = "#d9a21f";
    for (let s = -128; s < 256; s += 64) {
      g.beginPath(); g.moveTo(s, 128); g.lineTo(s + 32, 128); g.lineTo(s + 160, 0); g.lineTo(s + 128, 0); g.fill();
    }
    const r = rng(5);
    for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.35})`; g.fillRect(r() * 128, r() * 128, 1 + r() * 6, 1 + r() * 3); }
  }),
);

export function hazardMaterial(rx = 1, ry = 1) {
  const t = hazardTexture().clone();
  t.repeat.set(rx, ry);
  t.needsUpdate = true;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, metalness: 0.3 });
}

const corrugation = memo(() =>
  canvasTexture(256, 8, (g) => {
    for (let x = 0; x < 256; x += 16) {
      const gr = g.createLinearGradient(x, 0, x + 16, 0);
      gr.addColorStop(0, "#333"); gr.addColorStop(0.3, "#ddd"); gr.addColorStop(0.7, "#ddd"); gr.addColorStop(1, "#333");
      g.fillStyle = gr;
      g.fillRect(x, 0, 16, 8);
    }
  }, { srgb: false }),
);

function containerTexture(color, label, seed) {
  return canvasTexture(1024, 512, (g) => {
    const r = rng(seed);
    g.fillStyle = color;
    g.fillRect(0, 0, 1024, 512);
    for (let x = 0; x < 1024; x += 32) {
      const gr = g.createLinearGradient(x, 0, x + 32, 0);
      gr.addColorStop(0, "rgba(0,0,0,.42)"); gr.addColorStop(0.35, "rgba(255,255,255,.07)"); gr.addColorStop(0.65, "rgba(255,255,255,.07)"); gr.addColorStop(1, "rgba(0,0,0,.42)");
      g.fillStyle = gr;
      g.fillRect(x, 0, 32, 512);
    }
    if (label) {
      g.fillStyle = "rgba(236,240,238,.86)";
      g.font = `700 120px ${MONO}`;
      g.textBaseline = "middle";
      g.fillText(label, 60, 190);
      g.font = `600 44px ${MONO}`;
      g.fillText(`BBD ${1000 + Math.floor(r() * 8999)} ${Math.floor(r() * 9)}`, 64, 300);
      g.fillRect(700, 120, 250, 14); g.fillRect(700, 150, 180, 14);
    }
    for (let i = 0; i < 70; i++) {
      const x = r() * 1024, w = 3 + r() * 16, h = 60 + r() * 380;
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, `rgba(20,12,8,${0.25 + r() * 0.3})`); gr.addColorStop(1, "rgba(20,12,8,0)");
      g.fillStyle = gr;
      g.fillRect(x, 0, w, h);
    }
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `rgba(225,240,255,${r() * 0.13})`;
      const y = 512 - Math.pow(r(), 2.2) * 512;
      g.fillRect(r() * 1024, y, 2 + r() * 10, 2 + r() * 5);
    }
  });
}

// Shipping container, long axis X. Sides carry the label; ends are plain.
export function container(color, label, seed, size = [6, 2.6, 2.4]) {
  const side = new THREE.MeshStandardMaterial({ map: containerTexture(color, label, seed), roughness: 0.72, metalness: 0.35, bumpMap: corrugation(), bumpScale: 2 });
  side.bumpMap.repeat?.set(1, 1);
  const end = new THREE.MeshStandardMaterial({ map: containerTexture(color, null, seed + 1), roughness: 0.75, metalness: 0.35 });
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.BoxGeometry(...size), [end, end, end, end, side, side]));
  const trim = std(0x20252a, 0.6, 0.7);
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      for (const sz of [-1, 1]) {
        const c = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), trim);
        c.position.set((sx * size[0]) / 2, (sy * size[1]) / 2, (sz * size[2]) / 2);
        g.add(c);
      }
  for (const sx of [-1, 1]) {
    const bars = new THREE.Mesh(new THREE.BoxGeometry(0.06, size[1] * 0.9, 0.06), trim);
    for (const z of [-0.5, 0.5]) { const b = bars.clone(); b.position.set(sx * (size[0] / 2 + 0.04), 0, z); g.add(b); }
  }
  return g;
}

// ---------------------------------------------------------------- props
// Rotating emergency beacon; the red SpotLight is pooled by the mode.
export function beacon() {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.07, 16), std(0x1c1f22, 0.5, 0.8));
  const lens = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.25, 0.12), toneMapped: false });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), lens);
  dome.position.y = -0.035;
  const rot = new THREE.Group();
  rot.position.y = -0.08;
  for (const s of [1, -1]) {
    const c = lightCone(0.75, 3.4, 0xff2a14, 0.3);
    c.rotation.z = (s * Math.PI) / 2;
    rot.add(c);
  }
  const halo = glow(0xff2a14, 0.9, 0.9);
  halo.position.y = -0.08;
  g.add(base, dome, rot, halo);
  g.rot = rot;
  g.setLevel = (k) => {
    lens.color.setRGB(4 * k + 0.05, 0.25 * k + 0.01, 0.12 * k + 0.01);
    rot.visible = halo.visible = k > 0.02;
    halo.material.opacity = k;
  };
  return g;
}

// Wall breaker cabinet with a throw lever. set(k): 0 open, 1 closed.
export function breakerPanel(label) {
  const g = new THREE.Group();
  const dark = surface("green_metal_rust", { color: "#5d6a5c", tile: 1.2, metal: 0.4 });
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.36, 1.86, 0.06), hazardMaterial(3, 4));
  frame.position.set(0, 1.4, 0.03);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(1.14, 1.64, 0.24), dark);
  cab.position.set(0, 1.4, 0.12);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.9, 0.03), surface("rusty_metal_02", { color: "#c8c4bb", metal: 0.6 }));
  plate.position.set(-0.18, 1.3, 0.25);
  const slot = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.62, 0.035), std(0x050607, 0.9, 0.1));
  slot.position.set(-0.18, 1.3, 0.255);
  const pivot = new THREE.Group();
  pivot.position.set(-0.18, 1.3, 0.25);
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.42, 10), std(0xb8c0c4, 0.3, 0.95));
  arm.position.y = 0.21;
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.3, 12), std(0xb3261a, 0.5, 0.2));
  grip.rotation.z = Math.PI / 2;
  grip.position.y = 0.43;
  pivot.add(arm, grip);
  const lampMat = new THREE.MeshBasicMaterial({ toneMapped: false });
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.05, 14, 10), lampMat);
  lamp.position.set(0.3, 1.86, 0.25);
  const halo = glow(0xff2a14, 0.7, 0.8);
  halo.position.copy(lamp.position);
  halo.position.z += 0.05;
  const gaugeTex = screenTexture("warn", { title: "BUS", big: "OPEN", small: "NO LOAD", color: "#ff5a4e" });
  const gauge = screen(gaugeTex, 0.4);
  gauge.position.set(0.3, 1.38, 0.245);
  const okTex = screenTexture("warn", { title: "BUS", big: "CLOSED", small: "LOAD OK", color: "#7cf0a8" });
  const tag = stencilSign(label, 1.2, { color: "#ffd27a", intensity: 0.75, aspect: 5 });
  tag.position.set(0, 2.52, 0.02);
  g.add(frame, cab, plate, slot, pivot, lamp, halo, gauge, tag);
  g.lamp = lamp;
  const red = new THREE.Color(4, 0.2, 0.1), green = new THREE.Color(0.25, 3.2, 0.8);
  g.set = (k) => {
    pivot.rotation.x = Math.PI / 2 - 0.85 + 1.7 * k;
    lampMat.color.lerpColors(red, green, k);
    halo.material.color.set(k > 0.5 ? 0x38ff8c : 0xff2a14).multiplyScalar(0.8);
    gauge.material.map = k > 0.5 ? okTex : gaugeTex;
    gauge.material.color.setScalar(0.9 + 0.1 * Math.sin(k * 40));
  };
  g.set(0);
  return g;
}

// Sloped console desk; returns the screens so the caller can register them.
export function consoleDesk(w, screens = [], { color = "#6fe3ff", seed = 1, back = true } = {}) {
  const g = new THREE.Group();
  const body = surface("green_metal_rust", { color: "#6a7470", metal: 0.4, rough: 0.8 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(w, 0.78, 0.5), body);
  base.position.set(0, 0.39, -0.1);
  const top = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, 0.06, 0.62), body);
  top.position.set(0, 0.84, 0.02);
  top.rotation.x = 0.3;
  const keys = screen(screenTexture("keys", { seed, color }), w - 0.16, 0.46);
  keys.position.set(0, 0.875, 0.04);
  keys.rotation.x = -Math.PI / 2 + 0.3;
  g.add(base, top, keys);
  g.screens = [keys];
  if (back) {
    const sw = (w - 0.1) / Math.max(1, screens.length);
    screens.forEach((tex, i) => {
      const bez = new THREE.Mesh(new THREE.BoxGeometry(sw - 0.04, sw * 0.6, 0.06), body);
      bez.position.set(-w / 2 + 0.05 + sw * (i + 0.5), 1.02 + sw * 0.3, -0.26);
      bez.rotation.x = -0.14;
      const s = screen(tex, sw - 0.12);
      s.position.copy(bez.position);
      s.position.z += 0.036;
      s.rotation.x = -0.14;
      g.add(bez, s);
      g.screens.push(s);
    });
  }
  return g;
}

export function commandChair() {
  const g = new THREE.Group();
  const soft = (w, h, d) => new RoundedBoxGeometry(w, h, d, 4, Math.min(w, h, d) * 0.42);
  const shell = surface("green_metal_rust", { color: "#5b6466", tile: 1, metal: 0.5 });
  const pad = std(0x6b3a22, 0.7, 0);
  const add = (geo, mat, x, y, z, rx = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.x = rx; g.add(m); return m; };
  add(new THREE.CylinderGeometry(0.34, 0.5, 0.12, 20), shell, 0, 0.06, 0);
  add(new THREE.CylinderGeometry(0.09, 0.11, 0.42, 12), shell, 0, 0.3, 0);
  add(soft(0.74, 0.12, 0.72), shell, 0, 0.52, 0);
  add(soft(0.6, 0.1, 0.58), pad, 0, 0.6, 0.02);
  add(soft(0.74, 1.15, 0.12), shell, 0, 1.1, -0.36, -0.14);
  add(soft(0.58, 0.95, 0.08), pad, 0, 1.08, -0.28, -0.14);
  add(soft(0.36, 0.22, 0.1), pad, 0, 1.72, -0.4, -0.14);
  for (const s of [-1, 1]) {
    add(soft(0.14, 0.1, 0.66), shell, s * 0.46, 0.84, 0.02);
    add(soft(0.1, 0.3, 0.1), shell, s * 0.46, 0.67, -0.2);
  }
  return g;
}

// Cryo pod tilted back on a plinth, lid swung open; the unit Mags slept in.
// A pressed-steel tub with a padded liner, gas bottles down one side, and a
// glazed lid in a gasketed frame.
export function cryoPod() {
  const g = new THREE.Group(), tilt = new THREE.Group();
  const shell = std(0xb9c4c1, 0.42, 0.25);
  const dark = std(0x39424a, 0.5, 0.5);
  const pad = std(0xb7c4c2, 0.9, 0);
  const add = (geo, mat, x, y, z, to = tilt) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); to.add(m); return m; };
  const round = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 4, r);
  add(round(1.25, 0.34, 1.5, 0.05), shell, 0, 0.17, 0, g);
  add(new THREE.BoxGeometry(1.0, 0.3, 0.7), dark, 0, 0.45, -0.25, g);
  for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.05, 0.05, 0.9, 12), dark, s * 0.42, 0.75, -0.55, g).rotation.x = -0.3;
  tilt.position.set(0, 0.55, -0.1);
  tilt.rotation.x = -0.42;
  // the tub: back, two walls, head and foot, so it is hollow
  add(round(1.08, 2.15, 0.1, 0.04), shell, 0, 1.1, 0);
  for (const s of [-1, 1]) add(round(0.1, 2.15, 0.42, 0.04), shell, s * 0.5, 1.1, 0.2);
  for (const y of [0.05, 2.15]) add(round(1.08, 0.12, 0.42, 0.04), shell, 0, y, 0.2);
  // liner: three quilted pads and a headrest
  for (const [y, h] of [[0.42, 0.62], [1.06, 0.6], [1.62, 0.44]]) add(round(0.8, h - 0.03, 0.12, 0.05), pad, 0, y, 0.09);
  add(round(0.44, 0.22, 0.14, 0.06), pad, 0, 1.96, 0.12);
  for (const y of [0.75, 1.36]) add(new THREE.BoxGeometry(0.84, 0.05, 0.02), std(0x3a3f42, 0.8, 0.1), 0, y, 0.165);
  // light tubes inside the rim
  const bedMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.05, 0.7, 0.6), toneMapped: false });
  for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.012, 0.012, 1.8, 8), bedMat, s * 0.43, 1.1, 0.33);
  // bottles, regulator and a hose loop on the outside
  for (const y of [0.55, 1.35]) add(new THREE.CapsuleGeometry(0.085, 0.46, 6, 18), surface("green_metal_rust", { color: "#d9e2de", tile: 0.8, metal: 0.4 }), 0.66, y, 0.12);
  for (const y of [0.4, 0.7, 1.2, 1.5]) add(new THREE.TorusGeometry(0.09, 0.012, 6, 20), dark, 0.66, y, 0.12).rotation.x = Math.PI / 2;
  add(new THREE.TorusGeometry(0.2, 0.018, 8, 24, Math.PI), std(0x15181a, 0.8, 0), 0.6, 1.72, 0.12);
  add(round(0.2, 0.3, 0.08, 0.02), dark, -0.6, 1.2, 0.2);
  const face = screen(screenTexture("vitals", { color: "#6fe3ff" }), 0.15);
  face.position.set(-0.66, 1.2, 0.2);
  face.rotation.y = -Math.PI / 2;
  tilt.add(face);
  // lid: a steel frame round one pane, hinged down the left side
  const hinge = new THREE.Group();
  hinge.position.set(-0.54, 1.1, 0.44);
  for (const s of [-1, 1]) add(round(0.09, 2.15, 0.09, 0.03), shell, 0.54 + s * 0.495, 0, 0, hinge);
  for (const y of [-1.03, 1.03]) add(round(1.08, 0.09, 0.09, 0.03), shell, 0.54, y, 0, hinge);
  add(new THREE.BoxGeometry(0.92, 1.98, 0.02), new THREE.MeshStandardMaterial({ color: 0xbfe9ff, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.16, depthWrite: false }), 0.54, 0, 0, hinge);
  add(new THREE.CapsuleGeometry(0.02, 0.3, 4, 10), dark, 0.98, 0, 0.09, hinge);
  for (const y of [-0.8, 0.8]) add(new THREE.CylinderGeometry(0.035, 0.035, 0.2, 12), dark, 0, y, -0.02, hinge);
  const fr = frost(0.85, 1.7);
  fr.position.set(0.54, 0, 0.02);
  hinge.add(fr);
  tilt.add(hinge);
  const haloG = glow(0x2cf0d8, 1.6, 0.12);
  haloG.position.set(0, 1.4, 0.5);
  g.add(tilt, haloG);
  g.glowMat = bedMat;
  g.halo = haloG;
  // open(k): 0 sealed (lid down, frosted over), 1 swung wide
  g.open = (k) => { hinge.rotation.y = -1.75 * k; };
  return g;
}

export function medBed() {
  const g = new THREE.Group();
  const frame = std(0x4a545c, 0.45, 0.8);
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
  add(new THREE.CylinderGeometry(0.16, 0.3, 0.44, 14), frame, 0, 0.22, 0);
  add(new THREE.BoxGeometry(0.95, 0.08, 2.05), frame, 0, 0.48, 0);
  add(new RoundedBoxGeometry(0.86, 0.14, 1.95, 4, 0.06), std(0xb9c3c7, 0.9, 0), 0, 0.58, 0);
  add(new RoundedBoxGeometry(0.6, 0.12, 0.36, 4, 0.055), std(0xdfe6e8, 0.95, 0), 0, 0.68, -0.72);
  return g;
}


// Cable hanging from a broken conduit; tip is where the sparks come from.
export function hangingCable(len = 1.3, seed = 1) {
  const r = rng(seed);
  const pts = [new THREE.Vector3(0, 0, 0)];
  let x = 0, z = 0;
  for (let i = 1; i <= 5; i++) {
    x += (r() - 0.5) * 0.3; z += (r() - 0.5) * 0.3;
    pts.push(new THREE.Vector3(x, (-len * i) / 5, z));
  }
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.022, 6), std(0x0c0d0f, 0.8, 0.1)));
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.02, 0.07, 6), std(0xc98a4a, 0.3, 1));
  tip.position.copy(pts[5]);
  g.add(tip);
  g.tip = pts[5];
  return g;
}

// Loose things that never got stowed. Each is small enough to pass through.
export function debrisPiece(kind, r) {
  const grey = std(0x5d666c, 0.6, 0.6);
  switch (kind) {
    case "paper": {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.21, 0.3), std(0xd9dbd2, 0.9, 0, { side: THREE.DoubleSide }));
      return m;
    }
    case "panel":
      return new THREE.Mesh(new THREE.BoxGeometry(0.4 + r() * 0.5, 0.025, 0.3 + r() * 0.4), grey);
    case "tool": {
      const g = new THREE.Group();
      const h = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.26, 8), std(0xa8b0b4, 0.3, 0.95));
      const j = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.025), std(0xa8b0b4, 0.3, 0.95));
      j.position.y = 0.15;
      g.add(h, j);
      return g;
    }
    case "mug": {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.1, 14), std(0xe7e1d2, 0.5, 0)));
      const hd = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.008, 6, 12), std(0xe7e1d2, 0.5, 0));
      hd.position.x = 0.05;
      g.add(hd);
      return g;
    }
    case "pad": {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.012, 0.28), std(0x15181b, 0.4, 0.6)));
      const s = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.24), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.1, 0.45, 0.55), toneMapped: false }));
      s.rotation.x = -Math.PI / 2;
      s.position.y = 0.008;
      g.add(s);
      return g;
    }
    case "helmet": {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.SphereGeometry(0.17, 18, 14), std(0xc9cfd2, 0.4, 0.3)));
      const v = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 10, -0.9, 1.8, 1, 1.1), std(0x0a0d10, 0.1, 0.9));
      v.position.z = 0.035;
      v.rotation.y = Math.PI / 2 - 1.57;
      g.add(v);
      return g;
    }
    case "crate":
      return new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.36, 0.36), std([0x6b5a3a, 0x3d5560, 0x5a5f63][Math.floor(r() * 3)], 0.7, 0.3));
    default:
      return new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.014, 6, 16), std(0x101114, 0.8, 0.1));
  }
}

// ------------------------------------------------------------ atmosphere
// Dust that only shows inside the suit-light cone (and faintly in room
// light once power is back): the beam itself becomes visible.
export function createBeamDust(scene, { count = 1400, extent = 12 } = {}) {
  const geo = new THREE.BufferGeometry();
  const p = new Float32Array(count * 3);
  const r = rng(77);
  for (let i = 0; i < p.length; i++) p[i] = (r() - 0.5) * extent;
  geo.setAttribute("position", new THREE.BufferAttribute(p, 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uExt: { value: extent },
      uSize: { value: 0.02 * innerHeight }, uBeam: { value: 1 }, uAmb: { value: 0 },
      uCol: { value: new THREE.Color(0xcfe4ff) }, uAxis: { value: new THREE.Vector3(0, 0, -1) },
    },
    vertexShader: /* glsl */ `
      uniform vec3 uCam, uAxis; uniform float uTime, uExt, uSize, uBeam, uAmb;
      varying float vA;
      void main() {
        vec3 q = position + vec3(sin(uTime * 0.21 + position.y * 1.7), cos(uTime * 0.17 + position.x * 1.3), sin(uTime * 0.13 + position.z * 1.9)) * 0.35;
        q = mod(q - uCam + uExt * 0.5, uExt) - uExt * 0.5 + uCam;
        vec4 mv = modelViewMatrix * vec4(q, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = length(mv.xyz);
        float cone = smoothstep(0.86, 0.975, dot(normalize(mv.xyz), uAxis));
        float fall = smoothstep(0.25, 1.2, d) / (1.0 + d * d * 0.045);
        float wrap = 1.0 - smoothstep(0.7, 1.0, d / (uExt * 0.5));
        float tw = 0.6 + 0.4 * sin(uTime * 1.7 + position.x * 31.0);
        vA = (cone * uBeam * fall * 1.6 + uAmb * 0.25) * wrap * tw;
        gl_PointSize = clamp(uSize / max(d, 0.3), 1.0, 9.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uCol; varying float vA;
      void main() {
        vec2 d = gl_PointCoord - 0.5;
        gl_FragColor = vec4(uCol * exp(-dot(d, d) * 14.0) * vA, 1.0);
      }`,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  scene.add(pts);
  return { points: pts, uniforms: mat.uniforms };
}

// Sunlit rock/wreck shader: one hard key from a fixed sun, no scene lights,
// so the exterior never leaks light onto interior surfaces.
function sunlitMaterial(sunDir, color, gain = 2.4) {
  return new THREE.ShaderMaterial({
    uniforms: { uSun: { value: sunDir.clone().normalize() }, uCol: { value: new THREE.Color(color) }, uGain: { value: gain } },
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vP; varying vec3 vW;
      void main() {
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
          m = modelMatrix * instanceMatrix;
        #endif
        vN = mat3(m) * normal;
        vec4 wp = m * vec4(position, 1.0);
        vP = position;
        vW = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    // key from the sun, a cold rim where it grazes a silhouette (so rocks
    // seen against the sun still read), and a faint nebula fill
    fragmentShader: /* glsl */ `
      uniform vec3 uSun, uCol; uniform float uGain;
      varying vec3 vN; varying vec3 vP; varying vec3 vW;
      void main() {
        vec3 n = normalize(vN);
        vec3 v = normalize(cameraPosition - vW);
        float l = max(dot(n, uSun), 0.0);
        float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0) * (0.2 + 0.8 * max(dot(-v, uSun), 0.0));
        float grain = 0.8 + 0.2 * sin(vP.x * 9.0) * sin(vP.y * 7.0 + vP.z * 5.0);
        vec3 c = uCol * grain * (0.025 + pow(l, 0.8) * uGain) + vec3(0.55, 0.7, 1.0) * rim * 0.45;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
}

function rockGeometry(seed) {
  const g = new THREE.IcosahedronGeometry(1, 3);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  const o = seed * 3.7;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n =
      Math.sin(v.x * 2.1 + o) * Math.sin(v.y * 2.7 + o * 1.3) * Math.sin(v.z * 2.3 + o * 0.7) * 0.34 +
      Math.sin(v.x * 5.3 + o) * Math.sin(v.y * 4.7 - o) * Math.sin(v.z * 6.1) * 0.12 +
      Math.sin(v.x * 11 + v.y * 13 + v.z * 9 + o) * 0.035;
    v.multiplyScalar(1 + n);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

// Stars, a cold sun, the asteroid graveyard and tumbling wreck plates.
export function buildSky(sunDir) {
  const g = new THREE.Group();
  const r = rng(404);
  const dir = new THREE.Vector3();
  for (const [count, size, bright] of [[3600, 1.4, 0.9], [420, 2.6, 2.4]]) {
    const pos = new Float32Array(count * 3), col = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      dir.set(r() - 0.5, (r() - 0.5) * (r() < 0.55 ? 0.35 : 1), r() - 0.5).normalize().multiplyScalar(900);
      pos.set([dir.x, dir.y, dir.z], i * 3);
      const t = r(), b = bright * (0.25 + r() * r());
      col.set([b * (0.75 + 0.35 * t), b * 0.86, b * (1.1 - 0.35 * t)], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size, sizeAttenuation: false, vertexColors: true, fog: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending }));
    pts.frustumCulled = false;
    g.add(pts);
  }
  for (const [x, y, z, c, s, k] of [[-300, 60, -700, 0x3340a0, 700, 0.1], [420, -80, -620, 0x0f6a70, 620, 0.09], [700, 120, 150, 0x6a2f80, 640, 0.08], [80, 240, -760, 0x224a9a, 520, 0.07]]) {
    const n = glow(c, s, k);
    n.material.fog = false;
    n.position.set(x, y, z);
    g.add(n);
  }
  const sunPos = sunDir.clone().normalize().multiplyScalar(820);
  for (const [s, k, c] of [[70, 9, 0xdfeaff], [300, 0.55, 0x8fb4ff], [900, 0.1, 0x6a8cff]]) {
    const sp = glow(c, s, k);
    sp.material.fog = false;
    sp.position.copy(sunPos);
    g.add(sp);
  }

  const rocks = [];
  const mats = [sunlitMaterial(sunDir, 0x6f6a64), sunlitMaterial(sunDir, 0x5a5f68), sunlitMaterial(sunDir, 0x7a6858)];
  const spots = [];
  const place = (centre, spread, reject) => {
    for (let tries = 0; tries < 40; tries++) {
      const p = new THREE.Vector3(centre[0] + (r() - 0.5) * spread[0], centre[1] + (r() - 0.5) * spread[1], centre[2] + (r() - 0.5) * spread[2]);
      if (!reject(p)) return p;
    }
    return new THREE.Vector3(centre[0], centre[1] + 200, centre[2]);
  };
  for (let k = 0; k < 3; k++) {
    const n = 34;
    const im = new THREE.InstancedMesh(rockGeometry(k + 1), mats[k], n);
    im.frustumCulled = false;
    for (let i = 0; i < n; i++) {
      const ahead = r() < 0.62;
      const big = r() < 0.12;
      const s = big ? 16 + r() * 22 : 1.2 + r() * r() * 11;
      // keep every rock clear of the hull by its own radius
      const p = ahead ? place([10, 4, -160], [260, 90, 170], (q) => q.z > -72 - s * 1.4) : place([120, 0, -20], [150, 120, 190], (q) => q.x < 48 + s * 1.4);
      rocks.push({ im, i, p, s: new THREE.Vector3(s * (0.7 + r() * 0.6), s * (0.7 + r() * 0.6), s * (0.7 + r() * 0.6)), axis: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), w: (r() - 0.5) * 0.12, a: r() * 6 });
    }
    g.add(im);
    spots.push(im);
  }
  const plateN = 26;
  const plates = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), sunlitMaterial(sunDir, 0x68737c, 1.3), plateN);
  plates.frustumCulled = false;
  for (let i = 0; i < plateN; i++) {
    const near = r() < 0.5;
    const p = near ? place([0, 2, -72], [60, 22, 26], (q) => q.z > -57) : place([34, 2, -4], [26, 20, 18], (q) => q.x < 22);
    const s = 0.6 + r() * 4.5;
    rocks.push({ im: plates, i, p, s: new THREE.Vector3(s, 0.05 + r() * 0.25, s * (0.3 + r() * 0.8)), axis: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), w: (r() - 0.5) * 0.25, a: r() * 6 });
  }
  g.add(plates);

  const q = new THREE.Quaternion(), m = new THREE.Matrix4();
  g.sunlit = (color, gain) => sunlitMaterial(sunDir, color, gain);
  g.tick = (t) => {
    for (const k of rocks) {
      q.setFromAxisAngle(k.axis, k.a + t * k.w);
      m.compose(k.p, q, k.s);
      k.im.setMatrixAt(k.i, m);
    }
    for (const im of spots) im.instanceMatrix.needsUpdate = true;
    plates.instanceMatrix.needsUpdate = true;
  };
  g.tick(0);
  return g;
}

// Flashlight cookie: hot centre, soft falloff, a faint reflector ring.
export const cookieTexture = memo(() => {
  const t = canvasTexture(256, 256, (g) => {
    g.fillStyle = "#000";
    g.fillRect(0, 0, 256, 256);
    const gr = g.createRadialGradient(128, 128, 0, 128, 128, 126);
    gr.addColorStop(0, "#fff"); gr.addColorStop(0.28, "#e6e6e6"); gr.addColorStop(0.55, "#8c8c8c"); gr.addColorStop(0.6, "#a2a2a2");
    gr.addColorStop(0.68, "#6a6a6a"); gr.addColorStop(0.9, "#1c1c1c"); gr.addColorStop(1, "#000");
    g.fillStyle = gr;
    g.fillRect(0, 0, 256, 256);
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
});

// Soft slab of light for sun shafts and lamp pools: fades along its length.
export const shaftTexture = memo(() =>
  canvasTexture(64, 256, (g) => {
    const v = g.createLinearGradient(0, 0, 0, 256);
    v.addColorStop(0, "rgba(255,255,255,.9)"); v.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = v;
    g.fillRect(0, 0, 64, 256);
    g.globalCompositeOperation = "destination-in";
    const h = g.createLinearGradient(0, 0, 64, 0);
    h.addColorStop(0, "rgba(0,0,0,0)"); h.addColorStop(0.5, "rgba(0,0,0,1)"); h.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = h;
    g.fillRect(0, 0, 64, 256);
  }),
);
