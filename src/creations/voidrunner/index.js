import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { createInput } from "./input.js";
import { createUI } from "./ui.js";
import { createMenu } from "./menu.js";
import { createStory, CRAWL, BEATS } from "./story.js";
import { createAudio } from "./audio.js";
import { loadModels } from "./models.js";
import { DIFFICULTY, readSettings, readSave, readCarry, freshRun, loadout } from "./run.js";

// Modes are built on first use: each module exports create(ctx) returning
// { scene, camera, enter(spawn), exit(), update(dt), onBeat?(beat, id),
//   look?: { bloom: [strength, radius, threshold], exposure } }.
const MODES = {
  station: () => import("./station.js").then((m) => m.createStation),
  derelict: () => import("./derelict.js").then((m) => m.createDerelict),
  flight: () => import("./space.js").then((m) => m.createFlight),
};

const KEY = { save: "voidrunner3d.save", settings: "voidrunner3d.settings", carry: "voidrunner3d.carry" };
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window: play without saves */ } },
};

export async function createGame(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  if (!renderer.capabilities.isWebGL2) throw new Error("Voidrunner needs WebGL 2, which this browser has turned off.");
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const target = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  const renderPass = new RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera());
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.6, 0.5, 0.9);
  composer.addPass(renderPass);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  // the last of the lens: a vignette and enough grain to stop dark walls banding
  const film = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uT: { value: 0 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: `uniform sampler2D tDiffuse; uniform float uT; varying vec2 vUv;
      void main(){
        vec3 c = texture2D(tDiffuse, vUv).rgb;
        vec2 d = vUv - 0.5;
        float n = fract(sin(dot(floor(gl_FragCoord.xy) + uT, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        c *= 1.0 - smoothstep(0.25, 0.95, dot(d, d) * 2.0) * 0.55;
        gl_FragColor = vec4(c + n * 0.045 * (1.0 - 0.6 * c.g), 1.0);
      }`,
  });
  composer.addPass(film);

  const settings = readSettings(store.get(KEY.settings));
  const input = createInput(canvas);
  const ui = createUI(input);
  const audio = createAudio();
  const applySettings = () => {
    input.tune(settings);
    audio.volume(settings.volume);
    store.set(KEY.settings, settings);
  };
  const menu = createMenu({ settings, onSettings: applySettings });
  applySettings();
  const beatIds = Object.keys(BEATS).filter((b) => b !== "end");

  const built = {};
  let active = null, switching = false;
  // "title" | "play" | "dying" | "menu"
  let phase = "title";
  let dying = 0, deathCard = null;
  let saved = null;

  function setPhase(p) {
    phase = p;
    input.active = p === "play" || p === "dying";
    input.clear();
  }

  const game = {
    mode: null,
    run: freshRun(),
    settings,
    get rules() { return DIFFICULTY[settings.difficulty]; },
    get loadout() { return loadout(game.run); },
    get playing() { return phase === "play" && !switching; },
    async setMode(name, spawn) {
      switching = true;
      await ui.fade(1, 0.45);
      ui.prompt(null);
      ui.reticle(false);
      active?.exit?.();
      ui.clearHud();
      if (!built[name]) built[name] = (await MODES[name]())(ctx);
      active = built[name];
      game.mode = name;
      const look = active.look || {};
      [bloom.strength, bloom.radius, bloom.threshold] = look.bloom || [0.6, 0.5, 0.9];
      renderer.toneMappingExposure = look.exposure ?? 1;
      renderPass.scene = active.scene;
      renderPass.camera = active.camera;
      active.enter(spawn);
      onResize();
      audio.set("threat", 0);
      audio.mode(name);
      input.clear();
      switching = false;
      ui.fade(0, 0.8);
    },
    onBeat(beat, id) { active?.onBeat?.(beat, id); },
    checkpoint(beat, flags) {
      if (beat === "end") return;
      saved = structuredClone({ v: 2, beat, flags, run: game.run });
      store.set(KEY.save, saved);
    },
    // End the attempt. The scene runs on slowly for a moment before the menu.
    fail(title, tip) {
      if (phase !== "play" || switching) return;
      setPhase("dying");
      dying = 1.6;
      deathCard = { title, tip };
      story.abandon();
      ui.hush();
      ui.prompt(null);
      audio.set("threat", 0);
      audio.sfx("down");
      saved.run.stats.deaths++;
      store.set(KEY.save, saved);
    },
    async refit() {
      setPhase("menu");
      input.unlock();
      await menu.refit(game.run);
      setPhase("play");
      input.lock();
    },
    async end() {
      await ui.fade(1, 1);
      setPhase("menu");
      input.unlock();
      active?.exit?.();
      ui.objective(null);
      ui.clearHud();
      ui.hush();
      audio.mode("end");
      store.set(KEY.save, null);
      store.set(KEY.carry, { salvage: game.run.salvage, upgrades: game.run.upgrades });
      await menu.invoice(game.run, story.flags);
      location.href = location.pathname;
    },
  };

  const story = createStory(game, ui);
  const ctx = { THREE, renderer, input, ui, story, audio, game };
  window.__vr = { ctx, story, game, menu, get mode() { return active; }, get phase() { return phase; }, get switching() { return switching; } };

  // Put the world back to a checkpoint and play from there.
  async function load(cp) {
    story.abandon();
    ui.hush();
    game.run = structuredClone(cp.run);
    story.setFlags(cp.flags);
    setPhase("play");
    input.lock();
    await story.start(cp.beat, { reload: true });
  }

  async function pause() {
    if (phase !== "play" || switching) return;
    setPhase("menu");
    input.unlock();
    audio.pause(true);
    const pick = await menu.pause(story.beat?.objective);
    audio.pause(false);
    if (pick === "quit") location.href = location.pathname;
    else if (pick === "retry") load(saved);
    else { setPhase("play"); input.lock(); }
  }
  input.onUnlock = pause;
  document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });

  async function showDeath() {
    setPhase("menu");
    input.unlock();
    const pick = await menu.death(deathCard);
    if (pick === "quit") location.href = location.pathname;
    else load(saved);
  }

  function onResize() {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
    if (active?.camera) {
      active.camera.aspect = w / h;
      active.camera.updateProjectionMatrix();
    }
  }
  addEventListener("resize", onResize);
  onResize();

  // One simulation step. Split from drawing so the play checks can run the
  // game faster than real time through the same code path.
  function step(dt) {
    if (phase === "play") {
      if (input.hit("Escape") || input.hit("KeyP")) { pause(); return; }
      ui.update(dt);
      if (active && !switching) {
        game.run.stats.time += dt;
        active.update(dt);
      }
    } else if (phase === "dying") {
      active.update(dt * 0.3);
      if ((dying -= dt) <= 0) showDeath();
    } else if (phase === "title" && active && !switching) active.attract?.(dt);
    audio.update(dt);
    input.endFrame();
  }
  window.__vr.step = step;

  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 1 / 20);
    if (!window.__vr.manual) step(dt);
    film.uniforms.uT.value = Math.floor(performance.now() / 42) % 997;
    if (active) composer.render(dt);
  });

  const bar = document.getElementById("load");
  await loadModels((k) => { bar.style.transform = `scaleX(${k})`; });
  bar.remove();

  // ?beat=<id> jumps straight to a beat.
  const jump = new URLSearchParams(location.search).get("beat");
  if (beatIds.includes(jump)) {
    game.run = freshRun(readCarry(store.get(KEY.carry)));
    setPhase("play");
    audio.start();
    story.setFlags(story.flagsAt(jump));
    await story.start(jump);
    return;
  }

  saved = readSave(store.get(KEY.save), beatIds);
  const carry = readCarry(store.get(KEY.carry));
  await game.setMode("flight", "title");
  const pick = await menu.title({ canContinue: !!saved, again: !!carry });
  audio.start();
  if (pick === "continue") { load(saved); return; }
  game.run = freshRun(carry);
  input.lock();
  await ui.fade(1, 0.5);
  await ui.crawl(CRAWL);
  setPhase("play");
  await story.start("wake");
}
