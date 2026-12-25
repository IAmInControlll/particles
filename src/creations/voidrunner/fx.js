import * as THREE from "three";

// GPU point-sprite particle pool, the one piece of the original particle
// engine that earns its place here: sparks, exhaust, explosions, dust.
// Ring-buffer allocation; each particle integrates on the GPU from its
// birth time, so emit() writes one slot and nothing ticks on the CPU.
const VERT = /* glsl */ `
  attribute vec3 vel;
  attribute vec4 col;
  attribute vec3 born; // birth time, life, size
  uniform float uTime, uDrag, uScale;
  uniform vec3 uGrav;
  varying vec4 vCol;
  varying float vAge;
  void main() {
    float age = (uTime - born.x) / born.y;
    vAge = age;
    float t = uTime - born.x;
    float k = uDrag > 0.0 ? (1.0 - exp(-uDrag * t)) / uDrag : t;
    vec3 p = position + vel * k + 0.5 * uGrav * t * t;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float alive = step(0.0, age) * step(age, 1.0);
    gl_PointSize = alive * born.z * uScale * (1.0 - 0.6 * age) / -mv.z;
    vCol = col;
  }`;
const FRAG = /* glsl */ `
  varying vec4 vCol;
  varying float vAge;
  void main() {
    vec2 d = gl_PointCoord - 0.5;
    float r = dot(d, d) * 4.0;
    if (r > 1.0) discard;
    float core = exp(-r * 4.0);
    float fade = 1.0 - smoothstep(0.55, 1.0, vAge);
    vec3 hot = mix(vCol.rgb, vec3(1.0), core * 0.6 * (1.0 - vAge));
    gl_FragColor = vec4(hot * core * fade * vCol.a, 1.0);
  }`;

export function createParticles(scene, { max = 4000, drag = 0, gravity = [0, 0, 0] } = {}) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(max * 3);
  const vel = new Float32Array(max * 3);
  const col = new Float32Array(max * 4);
  const born = new Float32Array(max * 3).fill(-1e6);
  const attrs = {
    position: new THREE.BufferAttribute(pos, 3),
    vel: new THREE.BufferAttribute(vel, 3),
    col: new THREE.BufferAttribute(col, 4),
    born: new THREE.BufferAttribute(born, 3),
  };
  for (const [k, a] of Object.entries(attrs)) {
    a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute(k, a);
  }
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uTime: { value: 0 },
      uDrag: { value: drag },
      uGrav: { value: new THREE.Vector3(...gravity) },
      uScale: { value: innerHeight * 0.5 },
    },
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);

  let head = 0;
  let time = 0;
  let lo = max, hi = -1;
  const c = new THREE.Color();

  return {
    points,
    // color is a THREE.Color or hex; intensity > 1 pushes it into bloom
    emit(p, v, color, size = 1, life = 1, intensity = 1) {
      const i = head;
      head = (head + 1) % max;
      pos.set([p.x, p.y, p.z], i * 3);
      vel.set([v.x, v.y, v.z], i * 3);
      c.set(color);
      col.set([c.r * intensity, c.g * intensity, c.b * intensity, 1], i * 4);
      born.set([time, life, size], i * 3);
      lo = Math.min(lo, i);
      hi = Math.max(hi, i);
    },
    burst(p, n, speed, color, size, life, intensity = 2) {
      const v = new THREE.Vector3();
      for (let k = 0; k < n; k++) {
        v.randomDirection().multiplyScalar(speed * (0.3 + Math.random() * 0.7));
        this.emit(p, v, color, size * (0.5 + Math.random()), life * (0.6 + Math.random() * 0.6), intensity);
      }
    },
    update(dt) {
      time += dt;
      mat.uniforms.uTime.value = time;
      mat.uniforms.uScale.value = innerHeight * 0.5;
      if (hi >= lo) {
        for (const a of Object.values(attrs)) {
          a.clearUpdateRanges();
          a.addUpdateRange(lo * a.itemSize, (hi - lo + 1) * a.itemSize);
          a.needsUpdate = true;
        }
        lo = max; hi = -1;
      }
    },
  };
}

// Slow drifting motes that wrap around the camera: dust in a lit room,
// ice and grit in space. Purely visual depth cue.
export function createMotes(scene, { count = 600, extent = 20, color = 0xffffff, size = 0.04, opacity = 0.5, drift = 0.05 } = {}) {
  const geo = new THREE.BufferGeometry();
  const p = new Float32Array(count * 3);
  for (let i = 0; i < p.length; i++) p[i] = (Math.random() - 0.5) * extent;
  geo.setAttribute("position", new THREE.BufferAttribute(p, 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uCam: { value: new THREE.Vector3() },
      uTime: { value: 0 },
      uExt: { value: extent },
      uSize: { value: size * innerHeight },
      uCol: { value: new THREE.Color(color) },
      uOp: { value: opacity },
      uDrift: { value: drift },
    },
    vertexShader: /* glsl */ `
      uniform vec3 uCam; uniform float uTime, uExt, uSize, uDrift;
      varying float vA;
      void main() {
        vec3 q = position + vec3(sin(uTime * 0.3 + position.y), cos(uTime * 0.23 + position.x), sin(uTime * 0.17 + position.z)) * uDrift * 10.0;
        q = mod(q - uCam + uExt * 0.5, uExt) - uExt * 0.5 + uCam;
        vec4 mv = modelViewMatrix * vec4(q, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = length(q - uCam) / (uExt * 0.5);
        vA = 1.0 - smoothstep(0.6, 1.0, d);
        gl_PointSize = uSize / -mv.z;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uCol; uniform float uOp;
      varying float vA;
      void main() {
        vec2 d = gl_PointCoord - 0.5;
        float a = exp(-dot(d, d) * 16.0) * vA * uOp;
        gl_FragColor = vec4(uCol * a, 1.0);
      }`,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  scene.add(pts);
  return {
    points: pts,
    update(dt, camPos) {
      mat.uniforms.uTime.value += dt;
      mat.uniforms.uCam.value.copy(camPos);
    },
  };
}
