import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// Modelled assets: motion-captured people, scanned props, real spacecraft to
// build ships out of, and photographed surfaces. Sources and licences are
// listed in assets/voidrunner/README.md.
// loadModels() must finish before anything else here is called.

const ROOT = new URL("../../../assets/voidrunner/", import.meta.url);
const CREW = ["rhea", "len", "tavi", "cook", "mags", "hand", "orren"];
const PROPS = [
  "metal_office_desk", "tool_cart", "korean_fire_extinguisher_01", "steel_frame_shelves_02", "worn_metal_rack",
  "modular_industrial_pipes_01", "modular_airduct_circular_01", "utility_box_01", "utility_box_02", "power_box_01",
  "security_camera_01", "plastic_crate_01", "plastic_crate_03", "cardboard_box_01", "old_military_crate",
  "industrial_storage_cart", "hand_truck", "metal_stool_01", "medical_box", "classic_laptop",
  "vintage_radio_transceiver", "portable_generator", "portable_welding_cart", "metal_trash_can", "modified_thermos",
  "electric_stove", "vintage_microwave", "propane_tank", "barrel_03", "drawer_cabinet", "desk_lamp_arm_01",
  "plastic_monobloc_chair_01", "industrial_pastic_container", "caged_hanging_light", "mounted_fluorescent_lights",
  "metal_toolbox", "clipboard", "metal_tool_chest", "overhead_crane",
];
const CRAFT = ["gateway", "tdrsb", "srb", "tank", "docking", "agena", "robonaut", "z2", "eva", "arm"];
const SURFACES = ["metal_plate_02", "blue_metal_plate", "metal_plate", "rubber_tiles", "factory_wall", "green_metal_rust", "hangar_concrete_floor", "rusty_painted_metal", "rusty_metal_02", "container_side"];
const WOMEN = new Set(["rhea", "cook", "mags", "hand"]);

const crew = new Map(), props = new Map(), clips = new Map(), crafts = new Map(), surfaces = new Map();

export async function loadModels(onProgress = () => {}) {
  const loader = new GLTFLoader();
  const images = new THREE.TextureLoader();
  const total = CREW.length + PROPS.length + CRAFT.length + SURFACES.length + 1;
  let done = 0;
  const get = async (path) => {
    const g = await loader.loadAsync(new URL(path, ROOT).href);
    onProgress(++done / total);
    return g;
  };
  await Promise.all([
    get("crew/clips.glb").then((g) => { for (const c of g.animations) clips.set(c.name, c); }),
    ...CREW.map((n) => get(`crew/${n}.glb`).then((g) => crew.set(n, g.scene))),
    ...PROPS.map((n) => get(`props/${n}.glb`).then((g) => { g.scene.updateMatrixWorld(true); props.set(n, g.scene); })),
    ...CRAFT.map((n) => get(`craft/${n}.glb`).then((g) => { g.scene.updateMatrixWorld(true); crafts.set(n, g.scene); })),
    ...SURFACES.map(async (n) => {
      const [map, normalMap, arm] = await Promise.all(["diff", "nor", "arm"].map((k) => images.loadAsync(new URL(`tex/${n}_${k}.webp`, ROOT).href)));
      for (const t of [map, normalMap, arm]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
      map.colorSpace = THREE.SRGBColorSpace;
      surfaces.set(n, { map, normalMap, arm });
      onProgress(++done / total);
    }),
  ]);
}

// A photographed surface. Most are stored as light greys, so `color` is the
// paint. `tile` is how many metres one repeat covers, for boxUV().
export function surface(name, { color = "#ffffff", tile = 2, rough = 1, metal = 1, bump = 1, side = THREE.FrontSide } = {}) {
  const t = surfaces.get(name);
  if (!t) throw new Error(`Unknown surface: ${name}`);
  const m = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, roughnessMap: t.arm, metalnessMap: t.arm, color, roughness: rough, metalness: metal, side });
  m.normalScale.setScalar(bump);
  m.userData.tile = tile;
  return m;
}

// Lay a texture on any geometry at a fixed scale, one flat projection per
// triangle. Returns a new non-indexed geometry with position, normal and uv.
export function boxUV(geo, tile = 2) {
  const src = geo.index ? geo.toNonIndexed() : geo;
  const p = src.attributes.position, n = src.attributes.normal, uv = new Float32Array(p.count * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a);
    b.cross(c);
    const x = Math.abs(b.x), y = Math.abs(b.y), z = Math.abs(b.z);
    for (let k = i; k < i + 3; k++) {
      const [u, v] = x >= y && x >= z ? [p.getZ(k), p.getY(k)] : y >= z ? [p.getX(k), p.getZ(k)] : [p.getX(k), p.getY(k)];
      uv[k * 2] = u / tile;
      uv[k * 2 + 1] = v / tile;
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", p);
  out.setAttribute("normal", n);
  out.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return out;
}

const wide = (a, size) => {
  const out = new Float32Array(a.count * size);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) out[i * size + k] = a.getComponent(i, k);
  return new THREE.BufferAttribute(out, size);
};
// Flatten a model to one geometry per material, centred, with its long axis on Z.
const flat = new Map();
function flatten(name, only) {
  const key = name + (only || "");
  if (flat.has(key)) return flat.get(key);
  const by = new Map(), box = new THREE.Box3();
  crafts.get(name).traverse((o) => {
    if (!o.isMesh || (only && !only.test(o.name) && !only.test(o.parent.name))) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", wide(o.geometry.attributes.position, 3));
    if (o.geometry.attributes.normal) g.setAttribute("normal", wide(o.geometry.attributes.normal, 3));
    g.setAttribute("uv", o.geometry.attributes.uv ? wide(o.geometry.attributes.uv, 2) : new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.setIndex(o.geometry.index);
    if (!g.attributes.normal) g.computeVertexNormals();
    g.applyMatrix4(o.matrixWorld);
    g.computeBoundingBox();
    box.union(g.boundingBox);
    if (!by.has(o.material)) by.set(o.material, []);
    by.get(o.material).push(g);
  });
  const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
  const turn = new THREE.Matrix4();
  if (s.x > s.y && s.x > s.z) turn.makeRotationY(Math.PI / 2);
  else if (s.y > s.z) turn.makeRotationX(Math.PI / 2);
  const out = { size: Math.max(s.x, s.y, s.z), parts: [...by].map(([mat, list]) => [mat, mergeGeometries(list).translate(-c.x, -c.y, -c.z).applyMatrix4(turn)]) };
  flat.set(key, out);
  return out;
}

// A spacecraft or part of one, `len` metres long down Z, as [material, geometry]
// pairs. `mat` repaints the lot; `only` keeps the nodes whose names match.
export function craftParts(name, len, { mat, only } = {}) {
  const f = flatten(name, only), k = len / f.size;
  const geos = f.parts.map(([m, g]) => [m, g.clone().scale(k, k, k)]);
  return mat ? [[mat, boxUV(mergeGeometries(geos.map((x) => x[1])), mat.userData.tile)]] : geos;
}
export function craft(name, len, opts) {
  const g = new THREE.Group();
  for (const [m, geo] of craftParts(name, len, opts)) {
    const o = new THREE.Mesh(geo, m);
    o.castShadow = o.receiveShadow = true;
    g.add(o);
  }
  return g;
}
// The untouched model with its named nodes, for things that are posed.
export const rawCraft = (name) => crafts.get(name).clone(true);

// One prop, standing on y = 0 and centred on x/z. `parts` keeps only the
// named nodes of a kit; `size` scales the longest side to that many metres.
export function prop(name, { parts, size, tint, shadow = true } = {}) {
  const src = props.get(name);
  if (!src) throw new Error(`Unknown prop: ${name}`);
  const inner = src.clone(true);
  if (parts) for (const c of [...inner.children]) if (!parts.some((p) => c.name.endsWith(p))) inner.remove(c);
  if (parts?.length === 1) inner.children[0].position.set(0, 0, 0);
  const box = new THREE.Box3().setFromObject(inner), c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
  inner.position.set(-c.x, -box.min.y, -c.z);
  const g = new THREE.Group();
  g.add(inner);
  const k = size ? size / Math.max(s.x, s.y, s.z) : 1;
  g.scale.setScalar(k);
  g.size = s.multiplyScalar(k);
  g.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = shadow;
    if (tint) { o.material = o.material.clone(); o.material.color.set(tint); }
  });
  return g;
}

const ACTS = {
  stand: { f: "f_idle_neutral_01", m: "m_idle_neutral_01" },
  breathe: { f: "f_idle_breathe_01", m: "m_idle_breathe_01" },
  look: { f: "f_idle_neutral_01", m: "m_idle_look_around_01" },
  talk: { f: "f_gestic_talk_neutral_01", m: "m_gestic_talk_neutral_01" },
  chat: { f: "f_gestic_talk_relaxed_01", m: "m_gestic_talk_relaxed_01" },
  bench: { f: "f_work_table", m: "m_work_table" },
  work: { f: "f_work_mid", m: "m_work_mid" },
  sit: { f: "f_sit_table_idle_neutral_01", m: "f_sit_table_idle_neutral_01" },
  walk: { f: "f_walk_neutral", m: "m_walk_neutral" },
};
const WALK_SPEED = 1.35;

// The walk was captured travelling, so take the forward drift out of the hips.
const treadmill = new Map();
function clipFor(act, sex) {
  const name = ACTS[act][sex];
  const src = clips.get(name);
  if (act !== "walk") return src;
  if (!treadmill.has(name)) {
    const c = src.clone();
    for (const t of c.tracks) {
      if (!t.name.endsWith(".position")) continue;
      const n = t.times.length, v = t.values, span = t.times[n - 1] - t.times[0];
      for (const k of [0, 2]) {
        const from = v[k], drift = v[(n - 1) * 3 + k] - from;
        for (let i = 0; i < n; i++) v[i * 3 + k] -= from + drift * ((t.times[i] - t.times[0]) / span);
      }
    }
    treadmill.set(name, c);
  }
  return treadmill.get(name);
}

// A crew member: feet on y = 0, facing +Z.
//   .act   what they do when left alone (a key of ACTS)
//   .talking  true while their line is on screen
//   .tick(t) / .face(point)
export function person(id, { act = "stand", seed = 1, height = 1 } = {}) {
  const sex = WOMEN.has(id) ? "f" : "m";
  const g = new THREE.Group();
  const body = cloneSkinned(crew.get(id));
  body.scale.setScalar(height);
  g.add(body);
  const bone = (n) => body.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(n));
  const jaw = bone("Bip01 MJaw"), head = bone("Bip01 Head"), neck = bone("Bip01 Neck");
  const jawRest = jaw?.quaternion.clone();
  body.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; } });

  const mixer = new THREE.AnimationMixer(body);
  const actions = {};
  let now = null;
  const play = (name, fade = 0.45) => {
    if (now === name) return;
    const a = (actions[name] ??= mixer.clipAction(clipFor(name, sex)));
    a.reset().setEffectiveWeight(1).play();
    if (now) { a.crossFadeFrom(actions[now], fade, false); } else a.time = (seed * 3.7) % a.getClip().duration;
    now = name;
  };

  g.act = act;
  g.talking = false;
  const last = new THREE.Vector3(), q = new THREE.Quaternion(), X = new THREE.Vector3(0, 0, 1);
  let lastT = null, speed = 0, mouth = 0;
  g.tick = (t) => {
    const dt = lastT === null ? 0 : Math.min(Math.max(t - lastT, 0), 0.1);
    const moved = lastT === null ? 0 : Math.hypot(g.position.x - last.x, g.position.z - last.z);
    lastT = t;
    last.copy(g.position);
    if (dt > 0) speed += (Math.min(moved / dt, 6) - speed) * Math.min(1, dt * 9);
    const walking = speed > 0.35;
    play(walking ? "walk" : g.talking && g.act !== "sit" ? "talk" : g.act);
    if (actions.walk) actions.walk.timeScale = Math.max(0.6, speed / WALK_SPEED);
    mixer.update(dt);
    // syllables, not lip sync: two beats that never line up
    const open = g.talking ? Math.max(0, Math.sin(t * 17 + seed) * 0.6 + Math.sin(t * 9.3) * 0.55) : 0;
    mouth += (open - mouth) * Math.min(1, dt * 22);
    if (jaw) jaw.quaternion.copy(jawRest).multiply(q.setFromAxisAngle(X, mouth * -0.16));
  };
  g.face = (target, rate = 0.08) => {
    const a = Math.atan2(target.x - g.position.x, target.z - g.position.z);
    g.rotation.y += (((a - g.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * rate;
  };
  g.bones = { head, neck, bone };
  play(act);
  mixer.update(0);
  return g;
}

// Give every mesh under `o` a tiled surface, whatever UVs it came with.
export function repaint(o, pick) {
  const scale = new THREE.Vector3();
  o.updateMatrixWorld(true);
  o.traverse((m) => {
    if (!m.isMesh) return;
    const mat = typeof pick === "function" ? pick(m) : pick;
    let g = new THREE.BufferGeometry();
    g.setAttribute("position", wide(m.geometry.attributes.position, 3));
    if (m.geometry.attributes.normal) g.setAttribute("normal", wide(m.geometry.attributes.normal, 3));
    g.setIndex(m.geometry.index);
    if (!g.attributes.normal) g.computeVertexNormals();
    g = boxUV(g, mat.userData.tile / m.getWorldScale(scale).x);
    m.geometry = g;
    m.material = mat;
    m.castShadow = m.receiveShadow = true;
  });
  return o;
}
