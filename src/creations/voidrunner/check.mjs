// Headless walkthrough: boots voidrunner.html at every story beat via
// ?beat=, screenshots each, then drives the event chain from the first
// beat to the end card through window.__vr. Fails on any console error.
import { createRequire } from "module";
import { mkdirSync } from "fs";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_CORE || "C:/Users/Mohammad/.cache/vr-pw/node_modules/playwright-core");
const BASE = process.env.BASE || "http://localhost:8321";
const OUT = "shots/voidrunner";
const only = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: "C:/Users/Mohammad/AppData/Local/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe",
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
});
const errors = [];
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));

const BEATS = ["wake", "crate", "board", "toDelta", "signal", "power", "mags", "recorder", "escape", "ambush", "home", "debrief"];
const beats = only.length ? only.filter((b) => BEATS.includes(b)) : BEATS;

for (const b of beats) {
  await page.goto(`${BASE}/voidrunner.html?beat=${b}`);
  await page.waitForFunction(() => window.__vr?.mode && document.getElementById("fade").style.opacity === "0", null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  const png = await page.screenshot({ path: `${OUT}/${String(BEATS.indexOf(b)).padStart(2, "0")}-${b}.png` });
  const lit = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const g = document.createElement("canvas");
    g.width = 64; g.height = 36;
    const x = g.getContext("2d");
    x.drawImage(img, 0, 0, 64, 36);
    const d = x.getImageData(0, 0, 64, 36).data;
    let s = 0;
    for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2];
    return s / (64 * 36 * 3);
  }, `data:image/png;base64,${png.toString("base64")}`);
  console.log(`${b.padEnd(9)} mean luma ${lit.toFixed(1)} ${lit > 6 ? "ok" : "DARK"}`);
}

if (!only.length || only.includes("chain")) {
  await page.goto(`${BASE}/voidrunner.html?beat=wake`);
  await page.waitForFunction(() => window.__vr?.mode, null, { timeout: 30000 });
  const chain = [
    ["talk:rhea", "crate"], ["use:crate", "board"], ["use:ship", "toDelta"], ["dock:delta", "signal"],
    ["dock:blackbird", "power"], ["use:breakerA", "power"], ["use:breakerB", "mags"], ["talk:mags", "recorder"],
    ["use:recorder", "escape"], ["use:airlock", "ambush"], ["kill:raiders", "home"], ["dock:anchor", "debrief"], ["talk:rhea", "end"],
  ];
  for (const [ev, want] of chain) {
    await page.waitForTimeout(400);
    await page.evaluate(() => { while (window.__vr.ctx.ui.talking) window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" })), window.__vr.ctx.ui.update(0), window.__vr.ctx.ui.update(9); });
    await page.evaluate((ev) => window.__vr.story.emit(ev), ev);
    for (let i = 0; i < 40; i++) {
      await page.evaluate(() => { for (let k = 0; k < 30 && window.__vr.ctx.ui.talking; k++) { window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" })); window.__vr.ctx.ui.update(9); } });
      if ((await page.evaluate(() => window.__vr.story.id)) === want) break;
      await page.waitForTimeout(150);
    }
    const id = await page.evaluate(() => window.__vr.story.id);
    console.log(`chain ${ev.padEnd(15)} -> ${id} ${id === want ? "ok" : "FAIL want " + want}`);
    if (id !== want) errors.push(`chain stuck at ${ev}`);
    await page.waitForTimeout(1600);
  }
  await page.waitForTimeout(2000);
  await page.screenshot({ path: `${OUT}/99-end.png` });
}

console.log(errors.length ? `ERRORS:\n${errors.join("\n")}` : "no console errors");
await browser.close();
process.exit(errors.length ? 1 : 0);
