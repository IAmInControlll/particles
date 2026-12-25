import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { createInput } from "./input.js";
import { createUI } from "./ui.js";
import { createStory, CRAWL, BEATS } from "./story.js";
import { createAudio } from "./audio.js";

// Modes are built on first use: each module exports create(ctx) returning
// { scene, camera, enter(spawn), exit(), update(dt), onBeat?(beat, id),
//   look?: { bloom: [strength, radius, threshold], exposure } }.
const MODES = {
  station: () => import("./station.js").then((m) => m.createStation),
  derelict: () => import("./derelict.js").then((m) => m.createDerelict),
  flight: () => import("./space.js").then((m) => m.createFlight),
};

export async function createGame(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  if (!renderer.capabilities.isWebGL2) throw new Error("WebGL2 is required.");
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const composer = new EffectComposer(renderer);
  const blank = new THREE.Scene();
  const blankCam = new THREE.PerspectiveCamera();
  const renderPass = new RenderPass(blank, blankCam);
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.8, 0.5, 0.8);
  composer.addPass(renderPass);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const input = createInput(canvas);
  const ui = createUI(input);
  const audio = createAudio();
  const params = new URLSearchParams(location.search);

  const built = {};
  let active = null;
  let switching = false;

  const game = {
    mode: null,
    async setMode(name, spawn) {
      switching = true;
      await ui.fade(1, 0.5);
      ui.prompt(null);
      ui.clearHud();
      active?.exit?.();
      if (!built[name]) {
        try {
          built[name] = (await MODES[name]())(ctx);
        } catch (e) {
          const el = document.getElementById("err");
          el.style.display = "flex";
          el.textContent = `Couldn't load the ${name} level (${e?.message || e}). Is the dev server still running? Reload to retry.`;
          throw e;
        }
      }
      active = built[name];
      game.mode = name;
      const look = active.look || {};
      [bloom.strength, bloom.radius, bloom.threshold] = look.bloom || [0.8, 0.5, 0.8];
      renderer.toneMappingExposure = look.exposure ?? 1;
      renderPass.scene = active.scene;
      renderPass.camera = active.camera;
      active.enter(spawn);
      onResize();
      audio.mode(name);
      switching = false;
      ui.fade(0, 0.9);
    },
    onBeat(beat, id) { active?.onBeat?.(beat, id); },
    async end() {
      await ui.fade(1, 1.2);
      input.unlock();
      try { localStorage.removeItem("voidrunner.beat"); } catch {}
      ui.objective(null);
      ui.clearHud();
      ui.endcard(`<h1>CHAPTER ONE</h1><p>THE BLACKBIRD SIGNAL</p>
        <p>Mags is home. The recorder holds the lifeboat course and the truth about Captain Hale.
        Somewhere in the Drift, thirty-nine people are still waiting, and Orren is already looking for them.</p>
        <button onclick="location.href=location.pathname">Play again</button>`);
    },
  };

  const story = createStory(game, ui);
  const ctx = { THREE, renderer, input, ui, story, audio, game };
  window.__vr = { ctx, story, game, get mode() { return active; } };

  function onResize() {
    const w = innerWidth, h = innerHeight;
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    if (active?.camera) {
      active.camera.aspect = w / h;
      active.camera.updateProjectionMatrix();
    }
  }
  addEventListener("resize", onResize);

  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 1 / 20);
    ui.update(dt);
    if (active && !switching) active.update(dt);
    audio.update?.(dt);
    composer.render(dt);
    input.endFrame();
  });

  // ?beat=<id> jumps straight to a beat; otherwise the title screen offers
  // a fresh start or the last checkpoint.
  const title = document.getElementById("title");
  const startBtn = document.getElementById("start");
  let saved = null;
  try { saved = localStorage.getItem("voidrunner.beat"); } catch {}
  if (saved && BEATS[saved] && saved !== "wake") {
    const cont = startBtn.cloneNode();
    cont.textContent = "Continue";
    cont.style.marginTop = "12px";
    startBtn.after(cont);
    cont.onclick = () => begin(saved, false);
  }

  async function begin(beatId, intro) {
    title.style.opacity = 0;
    setTimeout(() => (title.style.display = "none"), 800);
    audio.start();
    input.lock();
    if (intro) await ui.crawl(CRAWL);
    story.seed(beatId);
    story.start(beatId);
  }

  const jump = params.get("beat");
  if (jump && BEATS[jump]) {
    title.style.display = "none";
    story.seed(jump);
    story.start(jump);
  } else {
    startBtn.onclick = () => begin("wake", !params.has("nointro"));
    ui.fade(0.35, 1.5);
  }
}
