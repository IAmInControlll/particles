import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

// Shared visual helpers. Everything is procedural: canvas textures, no
// image files.

export function canvasTexture(w, h, draw, { repeat = [1, 1], srgb = true } = {}) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repeat);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Seeded so every load builds the same world.
export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Greebled hull/deck panel: base tone, panel seams, rivets, grime.
// Returns { map, rough } so a material can use the seams for roughness.
export function panelTextures({ base = "#5a6066", seam = "#2a2e33", size = 512, cells = 4, seed = 3, stripes = false } = {}) {
  const r = rng(seed);
  const rects = [];
  const split = (x, y, w, h, depth) => {
    if (depth > 0 && (w > size / cells || r() < 0.5) && w > 40 && h > 40) {
      if (w > h) { const k = w * (0.3 + r() * 0.4); split(x, y, k, h, depth - 1); split(x + k, y, w - k, h, depth - 1); }
      else { const k = h * (0.3 + r() * 0.4); split(x, y, w, k, depth - 1); split(x, y + k, w, h - k, depth - 1); }
    } else rects.push([x, y, w, h]);
  };
  split(0, 0, size, size, 6);
  const map = canvasTexture(size, size, (g) => {
    g.fillStyle = base;
    g.fillRect(0, 0, size, size);
    for (const [x, y, w, h] of rects) {
      const l = (r() - 0.5) * 18;
      g.fillStyle = `rgba(${l > 0 ? 255 : 0},${l > 0 ? 255 : 0},${l > 0 ? 255 : 0},${Math.abs(l) / 255})`;
      g.fillRect(x, y, w, h);
      g.strokeStyle = seam;
      g.lineWidth = 2;
      g.strokeRect(x + 1, y + 1, w - 2, h - 2);
      if (r() < 0.35) {
        g.fillStyle = seam;
        for (const [px, py] of [[x + 6, y + 6], [x + w - 6, y + 6], [x + 6, y + h - 6], [x + w - 6, y + h - 6]]) {
          g.beginPath(); g.arc(px, py, 1.6, 0, 7); g.fill();
        }
      }
      if (stripes && r() < 0.08) {
        g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
        for (let s = -h; s < w; s += 18) {
          g.fillStyle = "rgba(230,170,40,.55)";
          g.beginPath(); g.moveTo(x + s, y + h); g.lineTo(x + s + 9, y + h); g.lineTo(x + s + 9 + h, y); g.lineTo(x + s + h, y); g.fill();
        }
        g.restore();
      }
    }
    for (let i = 0; i < 1400; i++) {
      g.fillStyle = `rgba(0,0,0,${r() * 0.05})`;
      g.fillRect(r() * size, r() * size, 1 + r() * 3, 1 + r() * 3);
    }
  });
  const rough = canvasTexture(size, size, (g) => {
    g.fillStyle = "#b8b8b8";
    g.fillRect(0, 0, size, size);
    for (const [x, y, w, h] of rects) {
      g.fillStyle = `rgb(${140 + r() * 90 | 0},${140 + r() * 90 | 0},${140 + r() * 90 | 0})`;
      g.fillRect(x + 2, y + 2, w - 4, h - 4);
    }
  }, { srgb: false });
  return { map, rough };
}

// Emissive text sign, e.g. "DISPATCH", "PAD 2", "CARGO".
export function signTexture(text, { fg = "#ffb347", bg = "rgba(0,0,0,0)", w = 512, h = 128, font = "600 64px 'Segoe UI', sans-serif" } = {}) {
  return canvasTexture(w, h, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.font = font;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = fg;
    g.fillText(text, w / 2, h / 2 + 2);
  });
}

export function sign(text, width, opts = {}) {
  const tex = signTexture(text, opts);
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(width, width / 4),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, color: new THREE.Color(opts.intensity ?? 2, opts.intensity ?? 2, opts.intensity ?? 2) }),
  );
  return m;
}

// Soft radial glow for sprites/halos.
export const glowTexture = (() => {
  let t;
  return () =>
    t ||
    (t = canvasTexture(128, 128, (g) => {
      const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, "rgba(255,255,255,1)");
      gr.addColorStop(0.25, "rgba(255,255,255,.45)");
      gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr;
      g.fillRect(0, 0, 128, 128);
    }));
})();

export function glow(color, scale, intensity = 1) {
  const s = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(color).multiplyScalar(intensity), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false }),
  );
  s.scale.setScalar(scale);
  return s;
}

// Emissive strip light (unlit, blooms). Pair with a real light sparingly.
export function lightStrip(len, color, intensity = 3, thick = 0.04) {
  return new THREE.Mesh(
    new THREE.BoxGeometry(len, thick, thick),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), toneMapped: false }),
  );
}

// PMREM'd neutral room for PBR reflections; cheap, built once.
let envCache;
export function environment(renderer) {
  if (envCache) return envCache;
  const pm = new THREE.PMREMGenerator(renderer);
  envCache = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  pm.dispose();
  return envCache;
}

// Volumetric-looking light cone: additive, fades toward its base and edges.
export function lightCone(radius, height, color, opacity = 0.12) {
  const geo = new THREE.ConeGeometry(radius, height, 32, 1, true);
  geo.translate(0, -height / 2, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uCol: { value: new THREE.Color(color) }, uOp: { value: opacity }, uH: { value: height } },
    vertexShader: /* glsl */ `
      varying float vY; varying vec3 vN; varying vec3 vV;
      uniform float uH;
      void main() {
        vY = -position.y / uH;
        vN = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uCol; uniform float uOp;
      varying float vY; varying vec3 vN; varying vec3 vV;
      void main() {
        float edge = pow(abs(dot(vN, vV)), 1.5);
        float a = uOp * edge * (1.0 - vY) * smoothstep(0.0, 0.08, vY);
        gl_FragColor = vec4(uCol * a, 1.0);
      }`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  return new THREE.Mesh(geo, mat);
}

// Crew member in a flight jumpsuit: jointed limbs, a face, collar and
// shoulder trim in the accent colour, a small comm badge lit in `visor`.
// ~1.75 m tall, faces +Z, feet on y = 0. `seated` hides the legs and drops
// the upper body 0.45 m onto a bed or bench edge.
// .tick(t) animates idle breathing/glances and a walk cycle driven by how
// far the group moved since the last tick; .face(v) turns toward a point.
export function crewFigure({ suit = "#40515c", accent = "#ffb347", visor = "#6fe3ff", seed = 1, seated = false } = {}) {
  const r = rng(seed);
  const g = new THREE.Group();
  const std = (color, roughness, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const suitM = std(suit, 0.78, 0.05);
  const accM = std(accent, 0.55, 0.1);
  const darkM = std("#16191c", 0.6, 0.3);
  const skinM = std(["#c99a7a", "#8d5a3b", "#e3bfa0", "#5e3a26", "#b07a58"][Math.floor(r() * 5)], 0.55);
  const hairM = std(["#1d1712", "#3b2a1e", "#6b4a2e", "#2a2a2e", "#8a8580"][Math.floor(r() * 5)], 0.85);
  const eyeM = std("#0d0f12", 0.2);
  const badgeM = new THREE.MeshBasicMaterial({ color: new THREE.Color(visor).multiplyScalar(1.05), toneMapped: false });
  const mesh = (geo, mat, x = 0, y = 0, z = 0, parent = g) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  const capsule = (rad, len) => new THREE.CapsuleGeometry(rad, len, 4, 12);

  // legs hang from hip pivots so the walk cycle can swing them
  const legs = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(s * 0.095, 0.92, 0);
    mesh(capsule(0.082, 0.3), suitM, 0, -0.2, 0, hip);
    const knee = new THREE.Group();
    knee.position.y = -0.44;
    mesh(capsule(0.066, 0.32), suitM, 0, -0.2, 0, knee);
    mesh(new THREE.BoxGeometry(0.12, 0.1, 0.26), darkM, 0, -0.43, 0.04, knee);
    hip.add(knee);
    hip.knee = knee;
    g.add(hip);
    legs.push(hip);
  }

  const upper = new THREE.Group();
  g.add(upper);
  mesh(new THREE.SphereGeometry(0.15, 16, 10), suitM, 0, 0.93, 0, upper).scale.set(1.05, 0.7, 0.75);
  const torsoGeo = new THREE.LatheGeometry(
    [[0.001, 0.9], [0.155, 0.9], [0.165, 0.97], [0.152, 1.06], [0.178, 1.2], [0.198, 1.32], [0.19, 1.39], [0.14, 1.45], [0.06, 1.48], [0.001, 1.485]].map(([x, y]) => new THREE.Vector2(x, y)),
    24,
  );
  mesh(torsoGeo, suitM, 0, 0, 0, upper).scale.z = 0.66;
  mesh(new THREE.CylinderGeometry(0.168, 0.168, 0.05, 24), darkM, 0, 0.96, 0, upper).scale.z = 0.68;
  mesh(new THREE.BoxGeometry(0.06, 0.045, 0.03), std("#9aa1a6", 0.3, 0.9), 0, 0.96, 0.115, upper);
  const collar = mesh(new THREE.TorusGeometry(0.066, 0.022, 8, 20), accM, 0, 1.465, 0, upper);
  collar.rotation.x = Math.PI / 2;
  collar.scale.y = 0.85;
  for (const s of [-1, 1]) mesh(new THREE.SphereGeometry(0.07, 14, 10), accM, s * 0.185, 1.395, 0, upper).scale.set(1.15, 0.55, 1);
  // zip seam, chest pocket and the lit comm badge
  mesh(new THREE.BoxGeometry(0.012, 0.42, 0.01), darkM, 0, 1.2, 0.123, upper);
  mesh(new THREE.BoxGeometry(0.09, 0.07, 0.012), accM, -0.085, 1.3, 0.126, upper).rotation.x = -0.18;
  mesh(new THREE.BoxGeometry(0.038, 0.022, 0.012), badgeM, 0.085, 1.31, 0.128, upper).rotation.x = -0.18;

  mesh(new THREE.CylinderGeometry(0.046, 0.052, 0.1, 12), skinM, 0, 1.52, 0, upper);
  const head = new THREE.Group();
  head.position.y = 1.56;
  upper.add(head);
  mesh(new THREE.SphereGeometry(0.1, 24, 18), skinM, 0, 0.1, 0.005, head).scale.set(0.86, 1.08, 0.98);
  mesh(new THREE.SphereGeometry(0.06, 16, 10), skinM, 0, 0.035, 0.035, head).scale.set(1, 0.8, 0.9);
  mesh(new THREE.ConeGeometry(0.017, 0.045, 8), skinM, 0, 0.09, 0.1, head).rotation.x = Math.PI / 2 + 0.35;
  for (const s of [-1, 1]) {
    mesh(new THREE.SphereGeometry(0.011, 8, 6), eyeM, s * 0.034, 0.115, 0.086, head);
    mesh(new THREE.BoxGeometry(0.035, 0.008, 0.01), hairM, s * 0.035, 0.137, 0.088, head).rotation.z = s * -0.12;
    mesh(new THREE.SphereGeometry(0.02, 8, 6), skinM, s * 0.086, 0.1, -0.005, head).scale.set(0.5, 1, 0.8);
  }
  const style = Math.floor(r() * 3);
  const cap = mesh(new THREE.SphereGeometry(0.104, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.52), hairM, 0, 0.115, -0.006, head);
  cap.scale.set(0.9, 1.08, 1.03);
  cap.rotation.x = -0.32;
  if (style === 1) mesh(new THREE.SphereGeometry(0.045, 12, 10), hairM, 0, 0.16, -0.1, head);
  if (style === 2) mesh(new THREE.SphereGeometry(0.1, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.75), hairM, 0, 0.09, -0.03, head).scale.set(0.92, 1.1, 0.95);

  const arms = [];
  for (const s of [-1, 1]) {
    const sh = new THREE.Group();
    sh.position.set(s * 0.215, 1.375, 0);
    sh.rotation.z = s * 0.09;
    mesh(capsule(0.054, 0.22), suitM, 0, -0.14, 0, sh);
    const el = new THREE.Group();
    el.position.y = -0.29;
    el.rotation.x = -0.22;
    mesh(capsule(0.047, 0.2), suitM, 0, -0.12, 0, el);
    mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.035, 12), accM, 0, -0.2, 0, el);
    mesh(new THREE.SphereGeometry(0.045, 12, 10), skinM, 0, -0.27, 0.005, el).scale.set(0.75, 1.15, 0.9);
    sh.add(el);
    sh.el = el;
    upper.add(sh);
    arms.push(sh);
  }

  if (seated) {
    for (const l of legs) l.visible = false;
    upper.position.y = -0.45;
    for (const a of arms) { a.rotation.x = -0.45; a.el.rotation.x = -0.75; }
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });

  const ph = r() * 10;
  const last = new THREE.Vector3();
  let lastT = null, stride = 0, gait = 0;
  g.tick = (t) => {
    const dt = lastT === null ? 0 : Math.min(t - lastT, 0.1);
    const moved = lastT === null ? 0 : Math.hypot(g.position.x - last.x, g.position.z - last.z);
    lastT = t;
    last.copy(g.position);
    const speed = dt > 0 ? moved / dt : 0;
    gait += ((seated ? 0 : Math.min(speed / 1.3, 1)) - gait) * Math.min(1, dt * 8);
    stride += moved * 4.2;
    const sw = Math.sin(stride) * 0.5 * gait;
    const breathe = Math.sin(t * 1.3 + ph);
    upper.position.y = (seated ? -0.45 : 0) + breathe * 0.004 + Math.abs(Math.cos(stride)) * 0.025 * gait;
    upper.rotation.y = Math.sin(t * 0.4 + ph) * 0.08 * (1 - gait);
    head.rotation.y = Math.sin(t * 0.23 + ph * 2) * 0.25 * (1 - gait);
    head.rotation.x = Math.sin(t * 0.3 + ph) * 0.05;
    if (!seated) {
      legs[0].rotation.x = sw;
      legs[1].rotation.x = -sw;
      legs[0].knee.rotation.x = Math.max(0, -Math.sin(stride + 0.6)) * 0.7 * gait;
      legs[1].knee.rotation.x = Math.max(0, Math.sin(stride + 0.6)) * 0.7 * gait;
      arms[0].rotation.x = -sw * 0.7;
      arms[1].rotation.x = sw * 0.7;
      for (const a of arms) a.el.rotation.x = -0.22 - 0.25 * gait;
    }
  };
  g.face = (target) => {
    const a = Math.atan2(target.x - g.position.x, target.z - g.position.z);
    g.rotation.y += (((a - g.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * 0.08;
  };
  return g;
}

// Floating diamond marker for the current objective.
export function objectiveMarker(color = "#ffb347") {
  const g = new THREE.Group();
  const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.09), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(3), toneMapped: false, wireframe: true }));
  m.scale.y = 1.6;
  g.add(m, glow(color, 0.5, 0.6));
  g.tick = (t) => {
    m.rotation.y = t * 1.6;
    g.children[0].position.y = Math.sin(t * 2.2) * 0.06;
  };
  return g;
}
