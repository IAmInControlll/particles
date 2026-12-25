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

// Floating diamond marker for the current objective.
export function objectiveMarker(color = "#f26a1b") {
  const map = canvasTexture(64, 64, (g) => {
    g.fillStyle = color;
    g.strokeStyle = "rgba(0,0,0,.65)";
    g.lineWidth = 4;
    g.lineJoin = "round";
    g.beginPath(); g.moveTo(10, 14); g.lineTo(54, 14); g.lineTo(32, 52); g.closePath(); g.stroke(); g.fill();
  });
  const g = new THREE.Group(), m = new THREE.Sprite(new THREE.SpriteMaterial({ map, toneMapped: false, fog: false, depthWrite: false }));
  m.scale.setScalar(0.17);
  g.add(m);
  g.tick = (t) => (m.position.y = Math.sin(t * 2.2) * 0.03);
  return g;
}
