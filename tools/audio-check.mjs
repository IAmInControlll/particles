// Headless check for src/creations/voidrunner/audio.js. Needs `node tools/serve.js` on :8321.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("C:/Users/Mohammad/.cache/vr-pw/node_modules/playwright-core");

const browser = await chromium.launch({
  executablePath: "C:/Users/Mohammad/AppData/Local/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe",
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const page = await browser.newPage();
const errors = [];
page.on("console", (m) => m.type() === "error" && !m.text().startsWith("Failed to load resource") && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto("http://localhost:8321/tools/");

const result = await page.evaluate(async () => {
  // tap the final output so we can measure that sound is really produced
  let analyser = null;
  const origConnect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...r) {
    if (dest instanceof AudioDestinationNode && !analyser) {
      analyser = dest.context.createAnalyser();
      analyser.fftSize = 2048;
      origConnect.call(this, analyser);
    }
    return origConnect.call(this, dest, ...r);
  };
  const { createAudio } = await import("/src/creations/voidrunner/audio.js");
  const a = createAudio();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const level = () => {
    const d = new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(d);
    return Math.sqrt(d.reduce((s, v) => s + v * v, 0) / d.length);
  };
  const log = {};
  a.sfx("blip"); a.mode("station"); a.update(0.016); // silent no-ops before start
  a.start();
  const pump = async (ms) => { for (let t = 0; t < ms; t += 50) { a.update(0.05); await wait(50); } };
  for (const m of ["station", "derelict", "flight", "end"]) {
    a.mode(m);
    if (m === "flight") { a.set("throttle", 1); a.set("boost", 1); }
    await pump(3000);
    log["mode_" + m] = level();
  }
  a.mode("nope"); a.set("nope", 3);
  for (const s of ["step", "blip", "door", "breaker", "spark", "alarm", "laser", "hit", "explode", "dock", "boost", "bogus"]) {
    a.sfx(s);
    await pump(250);
    log["sfx_" + s] = level();
  }
  dispatchEvent(new KeyboardEvent("keydown", { code: "KeyM" }));
  await pump(500);
  log.muted = level();
  dispatchEvent(new KeyboardEvent("keydown", { code: "KeyM" }));
  await pump(500);
  log.unmuted = level();
  const state = analyser.context.state;
  return { state, log };
});

console.log(JSON.stringify(result, null, 1));
let ok = true;
const check = (c, msg) => { if (!c) { ok = false; console.error("FAIL:", msg); } };
check(errors.length === 0, "console errors: " + errors.join(" | "));
check(result.state === "running", "AudioContext state " + result.state);
for (const m of ["station", "derelict", "flight", "end"]) check(result.log["mode_" + m] > 0.001, `mode ${m} audible`);
check(result.log.muted < 0.001, "mute silences output");
check(result.log.unmuted > 0.001, "unmute restores output");
await browser.close();
console.log(ok ? "AUDIO CHECK PASSED" : "AUDIO CHECK FAILED");
process.exit(ok ? 0 : 1);
