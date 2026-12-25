// Plays the chapter in a headless browser and reports what happened.
//
//   node src/creations/voidrunner/check.mjs            every leg, in parallel
//   node src/creations/voidrunner/check.mjs wreck      one leg
//   HARD=hard node .../check.mjs flightBack            on another difficulty
//
// A bot inside the page looks at the game's state but acts only through real
// keyboard and mouse events, so input, menus, death and retry are all on the
// path. Simulated time runs faster than the clock. Needs tools/serve.js.
import { createRequire } from "module";
import { mkdirSync } from "fs";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_CORE || "C:/Users/Mohammad/.cache/vr-pw/node_modules/playwright-core");
const EXE = process.env.PW_SHELL || "C:/Users/Mohammad/AppData/Local/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe";
const BASE = process.env.BASE || "http://localhost:8321";
const OUT = "shots/voidrunner";

// leg: [first beat, stop on reaching this beat, longest simulated seconds]
const LEGS = {
  station: ["wake", "relay", 300],
  flightOut: ["relay", "power", 900],
  wreck: ["power", "ambush", 900],
  flightBack: ["ambush", "debrief", 900],
  debrief: ["debrief", "end", 200],
};

function installBot() {
  const vr = window.__vr, { THREE, input, ui } = vr.ctx;
  const down = new Set();
  const key = (code, on) => { if (on === down.has(code)) return; on ? down.add(code) : down.delete(code); dispatchEvent(new KeyboardEvent(on ? "keydown" : "keyup", { code, bubbles: true })); };
  const tap = (code) => { dispatchEvent(new KeyboardEvent("keydown", { code, bubbles: true })); dispatchEvent(new KeyboardEvent("keyup", { code, bubbles: true })); };
  const btn = (b, on) => { const c = `M${b}`; if (on === down.has(c)) return; on ? down.add(c) : down.delete(c); dispatchEvent(new MouseEvent(on ? "mousedown" : "mouseup", { button: b, bubbles: true })); };
  const look = (dx, dy) => dispatchEvent(new MouseEvent("mousemove", { movementX: Math.round(dx), movementY: Math.round(dy), bubbles: true }));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const log = { deaths: [], beats: [], maxStuck: 0, hitsTaken: 0, seen: 0 };
  let t = 0, nav, graph = null, graphFor = null, path = [], repath = 0, lastBeat = null, stuck = 0, was = new THREE.Vector3();
  const q = new THREE.Quaternion(), v = new THREE.Vector3(), aim = new THREE.Vector3(), push = new THREE.Vector3(), fwd = new THREE.Vector3();

  function build(w) {
    const box = w.walls.reduce((b, k) => [Math.min(b[0], k.minX), Math.max(b[1], k.maxX), Math.min(b[2], k.minZ), Math.max(b[3], k.maxZ)], [1e9, -1e9, 1e9, -1e9]), pts = [];
    for (let x = box[0]; x < box[1]; x += 0.7) for (let z = box[2]; z < box[3]; z += 0.7) if (!w.walls.some((k) => x > k.minX - 0.36 && x < k.maxX + 0.36 && z > k.minZ - 0.36 && z < k.maxZ + 0.36)) pts.push([x, z]);
    return nav.buildGraph(pts, w.walls, 0.33, 1.05);
  }
  function walk(dt, id) {
    const w = vr.mode.walker, it = w.items.find((i) => i.id === id && (!i.when || i.when()));
    if (!it) return;
    if (graphFor !== w.walls.length) { graph = build(w); graphFor = w.walls.length; path = []; repath = 0; }
    if ((repath -= dt) <= 0 || !path.length) {
      repath = 1.5;
      // stand on the closest reachable floor to the thing itself
      const from = nav.nearest(graph, w.pos, w.walls, 0.3), { d, prev } = nav.distances(graph, from);
      let best = -1, bd = 1e9;
      graph.forEach((n, i) => { const k = Math.hypot(n.x - it.pos.x, n.z - it.pos.z); if (Number.isFinite(d[i]) && k < bd) { bd = k; best = i; } });
      path = [];
      for (let i = best; i >= 0; i = prev[i]) path.unshift(graph[i]);
      if (path.length > 1) path.shift();
    }
    while (path.length > 1 && Math.hypot(path[0].x - w.pos.x, path[0].z - w.pos.z) < 0.4) path.shift();
    const reach = Math.hypot(it.pos.x - w.pos.x, it.pos.z - w.pos.z), there = reach < (it.range || 2.4) - 0.6 || (path.length <= 1 && path[0] && Math.hypot(path[0].x - w.pos.x, path[0].z - w.pos.z) < 0.35);
    const to = there ? it.pos : path[0];
    const want = Math.atan2(-(to.x - w.pos.x), -(to.z - w.pos.z)), cam = vr.mode.camera;
    let dy = want - w.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    const pitchWant = there ? Math.atan2(it.pos.y - cam.position.y, reach) : 0;
    look(clamp(-dy / 0.0022, -120, 120), clamp((cam.rotation.x - pitchWant) / 0.0022, -80, 80));
    key("KeyW", !there && Math.abs(dy) < 0.7);
    if (there && Math.abs(dy) < 0.12) tap("KeyE");
  }
  // breaker boxes are solved from the numbers, through the number keys
  function panel(p, power) {
    const id = ["breakerA", "breakerB"].find((k) => document.querySelector("#hud .box h3")?.textContent === power.PANELS[k].title);
    const want = power.solutions(power.PANELS[id])[0], rows = [...document.querySelectorAll("#hud .box .sw")];
    const i = rows.findIndex((r, n) => r.classList.contains("on") !== want[n]);
    tap(i >= 0 ? `Digit${i + 1}` : "KeyE");
  }
  let power;
  function onFoot(dt) {
    const d = vr.mode.debug, beat = vr.story.id, f = vr.story.flags;
    if (d?.panel.open) { key("KeyW", false); if (Math.random() < 0.1) panel(d.panel, power); return; }
    const goal = { wake: "rhea", crate: "crate", board: "ship", debrief: "rhea", power: f.breakerB ? "breakerA" : "breakerB", mags: "mags", recorder: "recorder", clamps: "clamp", escape: "airlock" }[beat];
    if (d) {
      const low = d.state.air < 55 && !d.state.breathing, rack = low && vr.mode.walker.items.filter((i) => i.id.startsWith("rack") && i.when()).sort((a, b) => a.pos.distanceTo(vr.mode.walker.pos) - b.pos.distanceTo(vr.mode.walker.pos))[0];
      const threat = d.cutters.find((c) => c.active && c.state === "chase" && c.pos.distanceTo(vr.mode.walker.pos) < 5);
      if (threat && d.state.charges) { btn(0, true); btn(0, false); }
      key("ShiftLeft", beat === "escape" || !!threat);
      if (rack) { walk(dt, rack.id); return; }
    }
    walk(dt, goal);
  }
  function fly(dt) {
    const d = vr.mode.debug, p = d.player, target = vr.story.beat?.target;
    const foes = d.combat.targets().sort((a, b) => a.pos.distanceTo(p.pos) - b.pos.distanceTo(p.pos)), foe = foes[0];
    const place = d.places[target];
    q.copy(p.q).invert();
    let shoot = false, dist = 0;
    if (foe) {
      dist = foe.pos.distanceTo(p.pos);
      const tv = foe.vel || d.combat.boss?.vel || v.set(0, 0, 0);
      aim.copy(foe.pos).addScaledVector(tv, dist / 720).addScaledVector(p.vel, -dist / 720);
      shoot = dist < 750;
    } else if (place) { aim.copy(place.dock.pos); dist = aim.distanceTo(p.pos); }
    aim.sub(p.pos);
    // slide the course off anything in the way
    const dir = fwd.copy(aim).normalize();
    push.set(0, 0, 0);
    for (const o of [...d.solids, ...d.rocks]) {
      v.subVectors(o.c, p.pos);
      const along = v.dot(dir), far = Math.max(140, p.vel.length() * 2.2);
      if (along < 0 || along > far + o.r || (!foe && along > dist)) continue;
      v.addScaledVector(dir, -along);
      const miss = v.length(), need = o.r + 16;
      if (miss < need) push.addScaledVector(v, -((need - miss) / need) * (1.6 / Math.max(miss, 0.5)) * (1 - along / (far + o.r)));
    }
    if (push.lengthSq() > 0.02) { aim.normalize().add(push.clampLength(0, 1.4)); shoot = shoot && push.length() < 0.4; }
    aim.applyQuaternion(q);
    const x = Math.atan2(aim.x, -aim.z), y = Math.atan2(aim.y, Math.hypot(aim.x, aim.z));
    // people overshoot and react late; the bot gets a wobble to match
    const wob = Math.sin(t * 2.1) * 0.02;
    look((clamp((x + wob) * 2.4, -1, 1) - p.stick.x) / 0.0024 * 0.35, (clamp((-y + wob) * 2.4, -1, 1) - p.stick.y) / 0.0024 * 0.35);
    const off = Math.hypot(x, y);
    btn(0, !!foe && shoot && off < 0.09 && !p.hot && p.heat < 0.92);
    if (foe && d.lock.k >= 1 && p.missiles > 0 && dist > 120) { btn(2, true); btn(2, false); }
    const slow = foe ? (dist < 160 ? 0.35 : 0.8) : dist < 260 ? 0.22 : dist < 700 ? 0.6 : 1;
    key("KeyW", p.throttle < slow - 0.05);
    key("KeyS", p.throttle > slow + 0.05);
    key("ShiftLeft", !foe && dist > 900 && off < 0.3 && push.lengthSq() < 0.02);
    const rocket = d.combat.rockets.some((r) => !r.mine && r.pos.distanceTo(p.pos) < 60);
    if ((rocket || (foe && tAgo(p) < 0.4)) && p.dodgeCd <= 0) tap("Space");
    key("KeyD", !!foe && Math.sin(t * 0.7) > 0.3);
    key("KeyA", !!foe && Math.sin(t * 0.7) < -0.3);
    if (d.inZone) tap("KeyF");
  }
  let shieldWas = 0, hitAt = -9;
  const tAgo = (p) => { if (p.shield + p.hull < shieldWas - 1) hitAt = t; shieldWas = p.shield + p.hull; return t - hitAt; };

  window.bot = {
    log,
    async init() { nav = await import("/src/creations/voidrunner/nav.js"); power = await import("/src/creations/voidrunner/power.js"); vr.manual = true; },
    // run up to n steps; returns early whenever the page needs real time
    run(n, stop) {
      for (let i = 0; i < n; i++) {
        if (vr.phase === "menu") {
          for (const c of [...down]) c[0] === "M" ? btn(+c[1], false) : key(c, false);
          const title = document.querySelector("#menu h2")?.textContent, b = [...document.querySelectorAll("#menu button:not(:disabled)")];
          if (document.querySelector("#menu.dead")) { { const b = vr.mode.debug.combat?.boss; log.deaths.push(`${vr.story.id}: ${title}${b ? ` (phase ${b.phase}, core ${b.core}, turrets ${b.turrets.map((k) => k.hp)})` : ""}`); }; b[0].click(); }
          else (b.find((k) => k.classList.contains("buy")) || b.find((k) => k.textContent === "Done") || b[0])?.click();
          path = [];
          return { wait: true };
        }
        if (vr.switching || !vr.mode) return { wait: true };
        const id = vr.story.id;
        if (id !== lastBeat) { log.beats.push(`${id} ${Math.round(t)}s`); lastBeat = id; graphFor = null; stuck = 0; }
        if (id === stop) return { done: true };
        if (ui.choosing) tap("Digit2");
        else if (ui.talking) { if (i % 6 === 0) tap("Enter"); }
        else vr.phase === "play" && (vr.mode.walker ? onFoot(1 / 60) : fly(1 / 60));
        vr.step(1 / 60);
        t += 1 / 60;
        const at = vr.mode?.walker?.pos || vr.mode?.debug?.player.pos;
        if (at) { stuck = at.distanceTo(was) < 0.004 && !ui.talking && !vr.mode?.debug?.panel?.open ? stuck + 1 / 60 : 0; was.copy(at); log.maxStuck = Math.max(log.maxStuck, stuck); }
        if (stuck > 25) return { failed: `stuck at ${at.toArray().map((k) => k.toFixed(1))}` };
      }
      return { t };
    },
    state: () => ({ t, id: vr.story.id, phase: vr.phase, pos: (vr.mode?.walker?.pos || vr.mode?.debug?.player.pos)?.toArray().map(Math.round), stats: vr.game.run.stats, salvage: vr.game.run.salvage, upgrades: vr.game.run.upgrades, foes: vr.mode?.debug?.combat?.left }),
  };
  return window.bot.init();
}

async function play(browser, name) {
  const [from, stop, limit] = LEGS[name];
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.stack));
  // headless pages are refused a real pointer lock; stand in for the browser's half
  await page.addInitScript((hard) => {
    let held = null;
    Object.defineProperty(Document.prototype, "pointerLockElement", { get: () => held });
    const set = (e) => { held = e; document.dispatchEvent(new Event("pointerlockchange")); };
    Element.prototype.requestPointerLock = function () { set(this); return Promise.resolve(); };
    Document.prototype.exitPointerLock = () => set(null);
    if (hard) localStorage.setItem("voidrunner3d.settings", JSON.stringify({ difficulty: hard }));
  }, process.env.HARD || "");
  await page.goto(`${BASE}/voidrunner.html?beat=${from}`);
  await page.waitForFunction(() => window.__vr?.mode && !window.__vr.switching, null, { timeout: 40000 });
  // ?beat= skips the title, where the lock is normally taken
  await page.evaluate(() => window.__vr.ctx.input.lock());
  await page.evaluate(installBot);
  let r = {}, shot = 0, seen = "";
  const t0 = Date.now();
  while (!r.done && !r.failed && Date.now() - t0 < 100000) {
    r = await page.evaluate(([n, stop]) => window.bot.run(n, stop), [240, stop]);
    if (r.t > limit) r.failed = `not finished after ${limit} simulated seconds`;
    const id = await page.evaluate(() => window.__vr.story.id);
    if (id !== seen && !r.wait) { seen = id; await page.screenshot({ path: `${OUT}/${name}-${shot++}-${id}.png` }).catch(() => {}); }
    if (r.wait) await page.waitForTimeout(60);
    if (errors.length) r.failed = errors[0];
  }
  const s = await page.evaluate(() => ({ ...window.bot.state(), ...window.bot.log }));
  if (!r.done && !r.failed) r.failed = "ran out of real time";
  await page.screenshot({ path: `${OUT}/${name}-last.png` });
  await page.close();
  console.log(`${r.failed ? "FAIL" : "ok  "} ${name.padEnd(10)} ${Math.round(s.t)}s simulated, ${s.deaths.length} deaths, salvage ${s.salvage}, ${((Date.now() - t0) / 1000).toFixed(0)}s real\n       ${s.beats.join(" > ")}${s.deaths.length ? `\n       died: ${s.deaths.join("; ")}` : ""}\n       ${JSON.stringify(s.stats)}${r.failed ? `\n       ${r.failed}\n       ${JSON.stringify({ id: s.id, phase: s.phase, pos: s.pos, foes: s.foes })}` : ""}`);
  return !r.failed;
}

// Menus, saves and interruptions: the parts a story bot never trips over.
async function shell(browser) {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } }), page = await ctx.newPage(), errors = [], bad = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.stack));
  const t0 = Date.now(), ok = (what, yes) => { if (!yes) bad.push(what); };
  const menu = (text) => page.locator("#menu button", { hasText: text }).first();
  const ready = () => page.waitForFunction(() => window.__vr?.mode && !window.__vr.switching, null, { timeout: 40000 });
  const vr = (f) => page.evaluate(f);
  await page.addInitScript(() => { if (!sessionStorage.seeded) { sessionStorage.seeded = 1; localStorage.setItem("voidrunner3d.save", '{"v":2,"beat":"nope"'); localStorage.setItem("voidrunner3d.settings", "[]"); } });
  await page.goto(`${BASE}/voidrunner.html`);
  await menu("New run").waitFor({ timeout: 40000 });
  ok("a corrupt save should not offer Continue", (await menu("Continue").count()) === 0);
  await menu("Options").click();
  await menu("Hard").click();
  await menu("Back").click();
  await menu("New run").click();
  for (let i = 0; i < 80 && (await vr(() => window.__vr.phase)) !== "play"; i++) { await page.keyboard.press("Enter"); await page.waitForTimeout(150); }
  await ready();
  ok("a new run starts at the first beat", (await vr(() => window.__vr.story.id)) === "wake");
  ok("difficulty is applied", (await vr(() => window.__vr.game.rules.damage)) === 1.3);
  await page.keyboard.press("p");
  await menu("Resume").waitFor();
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => window.__vr.phase === "play");
  // die in the middle of a spoken line, twice in a row
  await page.goto(`${BASE}/voidrunner.html?beat=ambush`);
  await ready();
  for (let i = 0; i < 2; i++) {
    await page.waitForTimeout(300);
    await vr(() => window.__vr.game.fail("Test", "Test"));
    await menu("Try again").click({ timeout: 8000 });
    await page.waitForFunction(() => window.__vr.phase === "play" && !window.__vr.switching, null, { timeout: 8000 });
  }
  ok("retry keeps the beat", (await vr(() => window.__vr.story.id)) === "ambush");
  ok("deaths are counted", (await vr(() => window.__vr.game.run.stats.deaths)) === 2);
  // tab hidden mid-fight
  await vr(() => { Object.defineProperty(document, "hidden", { configurable: true, get: () => true }); document.dispatchEvent(new Event("visibilitychange")); });
  await menu("Resume").waitFor({ timeout: 3000 });
  await vr(() => { Object.defineProperty(document, "hidden", { configurable: true, get: () => false }); });
  await menu("Restart from checkpoint").click();
  await page.waitForFunction(() => window.__vr.phase === "play" && !window.__vr.switching, null, { timeout: 8000 });
  // leave and come back
  await page.goto(`${BASE}/voidrunner.html`);
  await menu("Continue").click({ timeout: 40000 });
  await page.waitForFunction(() => window.__vr.phase === "play" && !window.__vr.switching, null, { timeout: 15000 });
  ok("Continue resumes the saved beat", (await vr(() => window.__vr.story.id)) === "ambush");
  bad.push(...errors.slice(0, 2));
  await ctx.close();
  console.log(`${bad.length ? "FAIL" : "ok  "} shell      ${((Date.now() - t0) / 1000).toFixed(0)}s real${bad.map((b) => `\n       ${b}`).join("")}`);
  return !bad.length;
}

mkdirSync(OUT, { recursive: true });
const all = [...Object.keys(LEGS), "shell"], picked = process.argv.slice(2).filter((n) => all.includes(n));
const browser = await chromium.launch({ executablePath: EXE, args: ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-gpu"] });
const results = await Promise.all((picked.length ? picked : all).map((n) => (n === "shell" ? shell(browser) : play(browser, n)).catch((e) => { console.log(`FAIL ${n}\n       ${e.message}`); return false; })));
await browser.close();
process.exit(results.every(Boolean) ? 0 : 1);
