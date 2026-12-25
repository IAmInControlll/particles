// index.js - Voidrunner orchestrator. Owns the layer split, the run state
// machine, input, and the per-frame write order into home[]/hcol[].
import { createCamera } from "./camera.js";
import { createCourse } from "./course.js";
import { createFx } from "./fx.js";
import { createHud } from "./hud.js";
import { createCockpit } from "./cockpit.js";
import { createDeck } from "./deck.js";
import { createEntities } from "./entities.js";
import { createExterior } from "./exterior.js";
import { createAudio } from "./audio.js";
import { SHIPS } from "./ships.js";
import { createComms } from "./comms.js";
import { createState } from "./game/state.js";
import { createContracts } from "./game/contracts.js";
import { createBoard } from "./game/board.js";
import { createNav } from "./game/sectors.js";
import { createEncounters } from "./game/encounters.js";
import { createShop } from "./game/shop.js";
import { createVignette } from "./game/vignette.js";
import { createToast } from "./game/toast.js";
import { createDecode } from "./game/decode.js";
import { createCutscene } from "./cutscene.js";
import { createClock } from "./runtime/loop.js";
import { createInput } from "./runtime/input.js";
import { CONTEXTS, inputCtx } from "./runtime/modes.js";
import { createInterior } from "./interior/engine.js";
import { CAST, LEGS, SOULS, ORREN_DOWN, ENDLESS, OVERSHOOT, WAVES } from "./story.js";

export function createSpace(field, PF, mods = {}) {
  const N = field.N;
  const state = createState();
  PF.storyOn = () => state.doc.contracts.completed.length > 0; // courier first, Blackbird after
  field.mouseZone = () => false; // keyboard-only game; cursor is not an input

  // index-range layers on one field (plan's table, scaled to N)
  const cut = (f) => (N * f) | 0;
  const layers = {
    cockpit: { lo: 0, hi: cut(0.10) },
    ent: { lo: cut(0.10), hi: cut(0.29) }, // 5 ships + 8 picks still leave ~80 bolts
    course: { lo: cut(0.29), hi: cut(0.48) },
    planets: { lo: cut(0.48), hi: cut(0.65) }, // sun + carrier + planets + giant
    stars: { lo: cut(0.65), hi: cut(0.89) }, // far sphere is ~10% on screen: needs count
    fx: { lo: cut(0.89), hi: N },
  };
  // world layers sit under the hull backing - cull keeps them in the panes
  const WORLD = [layers.ent, layers.course, layers.planets, layers.stars, layers.fx];

  const cam = createCamera(PF);
  const au = createAudio();
  const deck = createDeck(cam, field);
  const course = createCourse(field, cam, PF, layers);
  const fx = createFx(field, cam, PF, layers.fx);
  const mkCockpit = mods.createCockpit || createCockpit;
  const hud = createHud();
  const comms = createComms(CAST, () => au.sfx("comms"));
  const cine = createCutscene(cam, field, fx, course, PF);
  let ent; // created after run exists

  // ship pick: hull sets flight stats, hull size, and canopy shape.
  // ?ship=name launches straight into it; otherwise the run opens on the
  // pick screen and 1/2/3 picks + launches.
  let shipIdx = 0, ship = SHIPS[0];
  {
    const want = PF.params.get("ship") || state.doc.ship;
    const i = SHIPS.findIndex((s) => s.name === want);
    if (i >= 0) shipIdx = i;
  }
  // camera view: cockpit (inside the hull) or chase (third-person behind
  // it). Chosen at pick time only; persisted, ?view= selects directly.
  let view = "cockpit";
  {
    const want = PF.params.get("view") || state.doc.view;
    if (want === "chase") view = "chase";
  }
  const setView = (m) => {
    view = m === "chase" ? "chase" : "cockpit";
    state.set({ view }, "view");
    cam.chase = view === "chase";
    deck.setView(view);
  };
  let cockpit, exterior;
  const pickShip = (i) => {
    shipIdx = Math.max(0, Math.min(SHIPS.length - 1, i));
    ship = SHIPS[shipIdx];
    state.set({ ship: ship.name }, "pick");
    cam.thrustK = ship.thrust; cam.capK = ship.cap; cam.turnK = ship.turn;
    run.hullMax = state.doc.hullMax = ship.hullMax + (state.doc.upg.armor || 0);
    state.doc.hull = Math.min(state.doc.hull || run.hullMax, run.hullMax);
    run.hull = state.doc.hull;
    cockpit = mkCockpit(field, cam, PF, layers.cockpit, deck.pad);
    if (exterior) exterior.setShip(ship.name);
    deck.paint(ship);
  };

  const run = {
    phase: PF.params.get("ship") ? "race" : "pick", // pick | race | fight | dock | over
    score: 0,
    best: state.doc.best,
    lives: 5,
    hull: 3,
    shield: 0,
    combo: 0,
    dist: 0,
    hostiles: 0,
    invuln: 0,
    jitter: 0,
    gatesPassed: 0,
    wave: 0,
    kills: 0,
    waveSize: 0,  // hostiles fielded this wave
    waveKills: 0, // of those, destroyed (rams count) - escapees forfeit the bonus
    legs: 0,       // rescue legs completed
    souls: 0,      // crew pulled off the Blackbird
    wreckDist: 0, // live distance to the derelict (0 = no live objective)
    storyDone: false, // campaign finished - the run goes endless
    next: null, // pending gate the cockpit compass points at
    hullMax: 3,
  };
  const launch = () => {
    au.unlock(); // first gesture: AudioContext may start now
    hud.hidePick();
    restart();
    hud.flash(ship.name, 1.4);
  };
  // pick = preview: the cockpit behind the overlay rebuilds on the spot
  const repick = (i) => {
    pickShip(i);
    showPick();
  };
  const pickView = (m) => {
    setView(m);
    showPick();
  };
  const showPick = () => hud.showPick(SHIPS, shipIdx, view, repick, pickView, launch);
  pickShip(shipIdx);
  // exterior body owns the cockpit layer tail, after motes+reticle+arrow.
  // On small N the proportional cockpit slice can't hold the cockpit plus
  // the hull - clamp to a non-negative (possibly truncated) range rather
  // than throw inside createSpace. Desktop proportions are unchanged.
  const extLo = layers.cockpit.lo + cockpit.used;
  exterior = createExterior(field, cam, PF,
    { lo: extLo, hi: Math.max(layers.cockpit.hi, extLo) });
  exterior.setShip(ship.name);
  setView(view);
  if (run.phase === "pick") showPick();

  // fight damage: shield motes burn first, then hull, then a life.
  // racing crashes (clip/rock) bypass this and take a life directly.
  function hit(n = 1) {
    if (run.invuln > 0 || run.phase === "over") return;
    au.sfx("hit");
    if (run.shield > 0) {
      run.shield -= n;
      if (run.shield < 0) { run.hull += run.shield; run.shield = 0; }
      cam.shake = Math.max(cam.shake, 0.5);
      run.jitter = Math.max(run.jitter, 0.5);
      cockpit.shed(24);
      deck.hit();
      hud.flash("shield hit", 0.8);
      return;
    }
    run.hull -= n;
    cam.shake = Math.max(cam.shake, 0.75);
    run.jitter = Math.max(run.jitter, 0.8);
    cockpit.shed(40);
    deck.hit();
    fx.burst(cam.x + cam.fwd[0] * 24, cam.y + cam.fwd[1] * 24, cam.z + cam.fwd[2] * 24, PF.PAL.accent, 40, 90);
    if (run.hull <= 0) { run.hull = run.hullMax; crash(); }
    else hud.flash("hull hit", 0.8);
  }

  function startFight() {
    run.phase = "fight";
    run.wave++;
    au.sfx("wave");
    // wave size steps up with distance flown: 1 under 8 gates, then
    // another hostile per ~8 gates, capped by the ship pool
    const n = Math.min(ent.ships.length, 1 + ((run.gatesPassed / 8) | 0));
    // roster: early waves are all fighters; later waves mix in cheap
    // drones; every 4th wave (or a 1-in-4 roll) fields exactly one heavy
    const roster = [];
    for (let i = 0; i < n; i++)
      roster.push(run.wave < 3 ? "fighter" : PF.streams.mission() < 0.5 ? "drone" : "fighter");
    if (run.wave >= 3 && (run.wave % 4 === 0 || PF.streams.mission() < 0.25))
      roster[(PF.streams.mission() * roster.length) | 0] = "heavy";
    for (const kind of roster) ent.spawnShip(kind);
    run.waveSize = ent.countAlive(); run.waveKills = 0;
    hud.flash(n > 1 ? `${n} hostiles inbound` : "hostile inbound", 1.6);
    // flavour on the radio, only into a quiet channel
    if (!comms.busy() && PF.streams.mission() < 0.6) {
      const pool = WAVES[run.storyDone ? 3 : run.legs];
      comms.say([pool[(PF.streams.mission() * pool.length) | 0]]);
    }
  }

  ent = createEntities(field, cam, PF, layers.ent, {
    fx, au,
    hit,
    onKill: (s) => {
      run.score += s.score;
      run.kills++;
      run.waveKills++;
      au.sfx("kill");
      hud.pop(`${s.kind} +${s.score}`, "#e85444");
      if (s === orren) { orren = null; comms.say(ORREN_DOWN, true); }
    },
    onIntercept: () => {
      run.score += 15;
      au.sfx("hit");
      hud.pop("intercepted +15", "#e8a044");
    },
    onPickup: (kind) => {
      run.score += 10;
      au.sfx("pick");
      if (kind === "boost") { cam.boost = 1; hud.pop("BST +10 - boost refilled", "#ffd159"); }
      else if (kind === "health") { run.hull = Math.min(run.hullMax, run.hull + 1); hud.pop("HUL +10 - hull patched", "#66f2b2"); }
      else { run.shield = Math.min(run.shieldMax || 6, run.shield + 2); hud.pop("SHD +10 - shield motes +2", "#598cf2"); }
    },
  });
  const world = { ent, course, feed: hud.feed }; // feed: score popups under the reticle
  course.onIntro = (text) => hud.flash(text, 2.6); // first sighting of each gate kind

  // snap tracking: teleports rigid layers every frame (crisp, no spring lag).
  // spring mode lets homing smooth camera motion. T toggles, persisted.
  let snapTrack = state.doc.track !== "spring"; // snap is the default; T flips to spring

  const saveScore = (name) => {
    const b = state.board.load();
    b.push({ name, score: run.score });
    b.sort((a, c) => c.score - a.score);
    const top = b.slice(0, 10);
    state.board.save(top);
    return top;
  };

  function crash() {
    if (run.invuln > 0) return;
    au.sfx("hit");
    run.combo = 0;
    run.lives--;
    run.invuln = 2.4;
    run.jitter = 1;
    cam.shake = 1;
    cam.vx *= 0.3; cam.vy *= 0.3; cam.vz *= 0.3;
    cockpit.shed(90);
    deck.hit();
    fx.burst(cam.x + cam.fwd[0] * 30, cam.y + cam.fwd[1] * 30, cam.z + cam.fwd[2] * 30, PF.PAL.hot, 110, 140);
    if (run.lives <= 0) return gameOver();
    hud.flash(`hull breach - ${run.lives} ${run.lives === 1 ? "life" : "lives"} left`, 1.8);
  }

  function gameOver() {
    run.phase = "over";
    au.sfx("over");
    run.best = Math.max(run.best, run.score);
    state.set({ best: run.best }, "best");
    hud.gameOver(run, state.board.load(), saveScore, restart);
  }

  const clock = createClock();
  const input = createInput(CONTEXTS);
  const keys = input.keys;
  input.on = (code, e) => {
    au.unlock(); // any key is a gesture - safe to resume the context
    if (code === "KeyP" && !e.repeat) {
      clock.toggle();
      hud.flash(clock.paused() ? "paused" : "resumed", 0.9);
    }
    if (code === "KeyM") {
      const m = au.toggle();
      hud.flash(m ? "muted" : "sound on", 0.8);
    }
    if (code === "KeyT") {
      snapTrack = !snapTrack;
      state.set({ track: snapTrack ? "snap" : "spring" }, "track");
      hud.flash(snapTrack ? "snap tracking" : "spring tracking", 0.9);
    }
    if (code === "KeyV" && run.phase === "pick")
      pickView(view === "chase" ? "cockpit" : "chase");
    const dig = code === "Digit1" ? 0 : code === "Digit2" ? 1 : code === "Digit3" ? 2 : -1;
    if (dig >= 0 && run.phase === "pick") repick(dig); // preview the hull live
    else if (dig >= 0 && run.phase === "over") { pickShip(dig); hud.flash(`${ship.name} - R to launch`, 1.4); }
    if ((code === "Enter" || code === "Space") && run.phase === "pick") launch();
    if ((code === "Enter" || code === "Space") && run.phase === "dock" && !e.repeat) cine.skip();
    if (code === "KeyE" && run.phase === "interior" && !e.repeat) {
      if (board.isOpen()) board.open(false);
      else if (shop.isOpen()) shop.open(false);
      else interior.use();
    }
    if (code === "Escape") { board.open(false); shop.open(false); }
    if (shop.isOpen() && run.phase === "interior") {
      const n = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3 }[code] ?? -1;
      if (n >= 0) {
        const r = shop.buy(n);
        say(r.ok ? `bought - ${r.item.name}` : `denied - ${r.why}`, 1.6);
        shop.render();
      }
    }
    // power routing in flight: 1/2/3 cycles engine/shield/weapons 0-2,
    // budget 4 total - raising one channel starves another
    if ((run.phase === "race" || run.phase === "fight") &&
        (code === "Digit1" || code === "Digit2" || code === "Digit3")) {
      const ch = "esw"[+code.slice(-1) - 1];
      const p = state.doc.power;
      p[ch] = (p[ch] + 1) % 3;
      while (p.e + p.s + p.w > 4) for (const c of "esw") if (c !== ch && p[c] > 0) { p[c]--; break; }
      state.set({ power: p }, "power");
      hud.flash(`power e${p.e} s${p.s} w${p.w}`, 1.2);
    }
    if (board.isOpen() && run.phase === "interior") {
      const n = code === "Digit1" ? 0 : code === "Digit2" ? 1 : code === "Digit3" ? 2 : -1;
      if (n >= 0) {
        const o = contracts.board()[n];
        if (o) {
          const r = contracts.accept(o.id);
          say(r.ok ? `loaded - ${o.dest} ${o.mass}u` : `denied - ${r.why}`, 1.6);
          board.render();
        }
      }
    }
    if (code === "KeyR" && run.phase === "over") {
      // a campaign failure sends you home to repair, not back into the corridor
      if (state.doc.mission.stage !== "new" || state.doc.contracts.active.length) {
        run.lives = 5; run.hull = state.doc.hull;
        run.phase = "interior";
        interior.enter("anchor");
        say("towed home - Anchor Station", 2);
      } else restart();
    }
  };
  addEventListener("pointerdown", () => au.unlock()); // clicks are gestures too
  field.onResize = () => { cam.resize(); deck.resize(); };

  // interior scene (T1): on-foot top-down rooms. Exiting hands control
  // back to flight; ship state stays parked while inside.
  const interior = createInterior({
    keys,
    onEnter: () => { hud.cine(true); au.engine(0, false); comms.clear(); },
    onExit: () => {
      hud.cine(false);
      run.phase = ent.countAlive() ? "fight" : "race"; // a bailed fight resumes
      if (interior.room && interior.room.id === "anchor" && state.doc.cells > 0) {
        const cap = state.doc.power.s === 0 ? 0 : state.doc.power.s + 1;
        const used = Math.min(state.doc.cells, Math.max(0, cap - run.shield));
        if (used) { run.shield += used; state.set({ cells: state.doc.cells - used }, "cells"); }
      }
      const hadLeg = !!nav.target();
      if (pendingDest) { // delivery done or skipped: the leg home is next
        nav.setHomebound(cam);
        hud.flash("course set - home", 1.4);
        pendingDest = null;
      } else {
        const t = nav.setOutbound(cam) || nav.setHomebound(cam); // never stranded without a route home
        hud.flash(nav.target() === t && t ? `course set - ${t.label}` : "back aboard", 1.2);
      }
      // only a genuinely new leg rolls contacts - reboarding mid-leg resumes
      if (!hadLeg && nav.target()) enc.planLeg(cam, nav.target().z, PF.streams.mission, course.trackX, course.trackY);
    },
    onUse: (i) => {
      if (i.act === "board") return board.open(true);
      if (i.act === "shop") return shop.open(true);
      if (i.act === "decode") return decode.open();
      if (i.act === "medbay") return say(
        state.doc.rescued ? `Doc: '${state.doc.rescued} pulled through - your doing'` : "Doc: 'Patch first, fly second'", 2);
      if (i.act === "manifest") return say(contracts.manifest(), 2.4);
      if (i.act === "loot") {
        state.set({ credits: state.doc.credits + 35 }, "salvage");
        say("salvage +35cr", 1.4, "#da5");
        return;
      }
      if (i.act === "deliver") {
        const paid = contracts.completeAll(pendingDest);
        say(paid ? `handoff signed +${paid}cr` : "nothing to hand off", 2);
        return;
      }
      if (i.type === "rescued") {
        if (i.count) {
          state.doc.rescued += i.count;
          state.set({}, "rescue");
          say(`survivor${i.count > 1 ? "s" : ""} aboard - ${state.doc.rescued} saved`, 2.2);
        }
        return;
      }
      if (i.type === "stunned") return say("drone down", 1.2, "#5ac");
      if (i.type === "survivor") return say(i.s.say, 2);
      if (i.type === "loot") say("crate looted", 1.4, "#da5");
      else say(i.say || i.label, 1.6);
    },
  });
  let pendingDest = null; // dest interior awaiting the handoff terminal
  const contracts = createContracts(state);
  const board = createBoard(contracts, state);
  const nav = createNav(state, contracts);
  const enc = createEncounters(state, PF.streams.mission);
  const shop = createShop(state);
  const vig = createVignette();
  const toast = createToast();
  // on-foot feedback has no deck to paint on - route flashes/pops to the toast
  const say = (txt, t, col) => {
    if (run.phase === "interior") toast.show(txt, t);
    else col ? hud.pop(txt, col) : hud.flash(txt, t);
  };
  const decode = createDecode(state, hud);
  const navEl = document.createElement("div");
  navEl.style.cssText =
    "position:fixed;right:12px;top:12px;z-index:8;font:13px monospace;" +
    "color:#7fb0d8;text-align:right;pointer-events:none";
  document.body.appendChild(navEl);
  const wantInterior = PF.params.get("interior");
  const legacy = PF.params.get("pick") || PF.params.get("ship") || PF.params.get("view");
  if (wantInterior) {
    run.phase = "interior";
    hud.hidePick();
    interior.enter(wantInterior === "1" ? "anchor" : wantInterior);
  } else if (!legacy) {
    // default entry: wake up on Anchor Station, on foot
    run.phase = "interior";
    hud.hidePick();
    interior.enter("anchor");
  }

  function restart() {
    run.phase = "race";
    run.score = 0; run.combo = 0; run.lives = 5; run.hull = state.doc.hull; run.shield = 0;
    if (state.doc.cells) { // stocked cells auto-charge the shields at launch
      const cap = state.doc.power.s === 0 ? 0 : state.doc.power.s + 1;
      const used = Math.min(state.doc.cells, cap);
      if (used) { run.shield += used; state.set({ cells: state.doc.cells - used }, "cells"); }
    }
    run.dist = 0; run.hostiles = 0; run.gatesPassed = 0; run.wave = 0;
    run.kills = 0; run.invuln = 0; run.jitter = 0;
    run.waveSize = 0; run.waveKills = 0;
    run.legs = 0; run.souls = 0; run.wreckDist = 0; run.storyDone = false;
    legOpen = -1; legSeq = -1; beats = 0; ambushed = false; orren = null;
    comms.clear(); cine.resetBoom();
    cam.x = cam.y = cam.z = 0;
    cam.vx = cam.vy = cam.vz = 0;
    cam.yaw = cam.pitch = cam.roll = 0;
    cam.yv = cam.pv = cam.rv = 0;
    cam.boost = 1;
    course.reset();
    ent.reset();
    hud.hideOver();
    hud.flash("run it back", 1.4);
  }

  // campaign driver over story.js. Beats fire once per leg as the wreck
  // range closes (fractions of the leg's spawn distance); the radio queue
  // keeps them from talking over each other. Inside DOCK_R the run hands
  // off to a cutscene (phase "dock"); docked() hands it back.
  const DOCK_R = 700;
  // the rings are a dormant relay chain; damaged kinds read in the pop
  const RELAY = { drift: "drifting relay", spin: "faulty relay", boost: "overcharged relay" };
  let legOpen = -1, legSeq = -1, beats = 0, ambushed = false, orren = null, patched = false;

  function story() {
    const lm = course.landmark;
    const dl = Math.hypot(lm.x - cam.x, lm.y - cam.y, lm.z - cam.z);
    run.wreckDist = run.storyDone || dl > 9e8 ? 0 : dl; // parked landmark is not a target
    if (run.storyDone) return;
    const leg = LEGS[run.legs];
    if (legOpen !== run.legs) {
      legOpen = run.legs; beats = 0; ambushed = false;
      comms.say(leg.open);
    } else if (lm.seq !== legSeq) comms.say(OVERSHOOT);
    legSeq = lm.seq;
    const ll = lm.legLen || dl;
    leg.beats.forEach((b, i) => {
      if (!(beats & (1 << i)) && dl < b.at * ll) { beats |= 1 << i; comms.say(b.say); }
    });
    if (leg.ambush && !ambushed && dl < leg.ambush.dist) {
      ambushed = true;
      for (const k of leg.ambush.roster) ent.spawnShip(k);
      orren = ent.ships.find((s) => s.alive && s.kind === "heavy" && s.age === 0) || null;
      run.waveSize = ent.countAlive(); run.waveKills = 0;
      run.phase = "fight";
      au.sfx("wave");
      hud.flash("hostiles on the wreck", 2);
      comms.say(leg.ambush.say, true);
    }
    if (dl < DOCK_R) dock(leg);
  }

  function dock(leg) {
    run.phase = "dock";
    run.wreckDist = 0;
    run.legs++;
    run.souls += leg.souls;
    run.score += 800; // paid on the clamp so the finale's end card counts it
    patched = run.hull < run.hullMax;
    if (patched) run.hull++;
    course.landmark.done = true; // hold the carrier still while the camera films it
    au.sfx("gate");
    hud.flash("docking clamps engaged", 2);
    deck.setView("chase"); // the external eye needs the no-hull render path
    hud.cine(true);
    cine.play({ ...leg.dock, caption: `LEG ${run.legs} // ${leg.title} // ${leg.souls} SOULS ABOARD` }, cue, docked);
  }

  const ACT = {
    pods: () => fx.escort(course.landmark.bay, 14),
    // the reactor takes Orren's pack with the ship
    boom: () => {
      cine.boom();
      for (const s of ent.ships) if (s.alive) {
        fx.burst(s.x, s.y, s.z, PF.PAL.hot, 50, 120);
        run.score += s.score; run.kills++;
      }
      ent.reset();
      orren = null;
    },
    card: () => hud.campaignDone(run, SOULS),
  };
  // skipping fires every remaining cue at once, so lines queue, never cut
  const cue = (c, skipping) => {
    if (c.say) comms.say(c.say, c.now && !skipping);
    if (c.act) ACT[c.act]();
  };

  function docked() {
    deck.setView(view);
    hud.cine(false);
    run.invuln = Math.max(run.invuln, 1.5);
    hud.pop(`souls aboard +800${patched ? " - hull patched" : ""}`, "#66f2b2");
    if (run.legs >= LEGS.length) {
      run.storyDone = true;
      if (state.doc.mission.stage === "hooked") state.set({ mission: { stage: "blackbird" } }, "blackbird");
      comms.say(ENDLESS);
      hud.flash(state.doc.rescued
        ? `Blackbird adrift - you brought ${state.doc.rescued} home`
        : "Blackbird adrift - quiet ship", 2.5);
    } else {
      course.landmark.done = false;
      course.respawnLm(run.legs);
    }
    run.phase = ent.countAlive() ? "fight" : "race";
  }

  const ckLo = layers.cockpit.lo;
  function dockFrame(dt) {
    cine.frame(dt);
    run.invuln = Math.max(run.invuln, 1.5);
    run.jitter = Math.max(0, run.jitter - dt * 2.2);
    course.frame(dt, snapTrack);
    cine.wreck(dt);
    ent.frame(dt, snapTrack, false);
    fx.frame(dt, snapTrack);
    // cockpit reticle/arrow/motes are screen furniture: park them off-shot
    const home = field.home, snap = field.snap;
    for (let p = ckLo; p < ckLo + cockpit.used; p++) {
      home[p * 3] = -5e3; home[p * 3 + 1] = -5e3; snap[p] = 1;
    }
    exterior.frame(dt, run.phase === "dock" || view === "chase", snapTrack);
    deck.frame(dt, run, world);
    hud.frame(dt);
    comms.frame(dt, cine.draw);
  }

  let fireT = 0, prevAuto = false;

  const game = { field, layers, cam, run, keys, course, ent, hit, deck, ext: exterior, auto: false, au, world, fx, hud, comms, cine, clock, input, state, interior, contracts, board, nav, enc, shop, decode };
  Object.defineProperty(game, "ship", { get: () => ship.name });
  Object.defineProperty(game, "cockpit", { get: () => cockpit });
  Object.defineProperty(game, "view", { get: () => view });
  let lastPhase = "";
  game.frame = (T, dt) => {
    if (run.phase !== lastPhase) { // scene change: swap the input keymap, drop held keys
      input.set(inputCtx(run.phase));
      lastPhase = run.phase;
    }
    if (run.phase === "interior") {
      navEl.textContent = "";
      // modal overlays pause the room sim - walking while shopping was sloppy
      if (!(board.isOpen() || shop.isOpen() || decode.isOpen())) interior.frame(dt);
      toast.frame(dt);
      return;
    }
    const chase = view === "chase";
    au.engine(cam.speedK, cam.boosting);
    au.music(run.phase === "race" && run.legs === 2 && !run.storyDone ? "finale" : run.phase, cam.speedK);
    if (run.phase === "over" || run.phase === "pick") {
      course.frame(dt, snapTrack);
      fx.frame(dt, snapTrack);
      deck.frame(dt, run, world); // first: cockpit reads this frame's deck.pad
      cockpit.frame(dt, run, world, chase);
      exterior.frame(dt, chase, snapTrack);
      deck.cull(WORLD);
      hud.frame(dt, run, cam);
      comms.frame(dt, cine.draw);
      return;
    }
    if (run.phase === "dock") return dockFrame(dt);
    const prevZ = cam.z;
    if (game.auto) {
      keys.KeyW = true;
      // aim at the nearest pending gate ahead; fall back to the corridor
      let tx = course.trackX(cam.z - 700), ty = course.trackY(cam.z - 700), tz = cam.z - 700;
      for (const g of course.gates)
        if (g.state === 0 && g.z < cam.z - 30 && g.z > tz) { tz = g.z; tx = g.ax; ty = g.ay; }
      const pull = Math.min(1, dt * (cam.z - tz < 400 ? 5 : 1.6));
      cam.x += (tx - cam.x) * pull;
      cam.y += (ty - cam.y) * pull;
    } else if (prevAuto) delete keys.KeyW; // clear autopilot residue once
    prevAuto = game.auto;
    cam.update(dt, keys);
    if (run.hull !== state.doc.hull) {
      if (run.hull < state.doc.hull) vig.hit();
      state.set({ hull: run.hull }, "hull"); // ship condition persists
    }
    vig.frame(dt, run.hull, run.hullMax, cam.boosting ? 1 : 0);
    toast.frame(dt);
    // power routing effects: engines scale thrust, shields cap points,
    // weapons offline at w0
    cam.thrustK = ship.thrust * (0.6 + 0.4 * state.doc.power.e) * (1 + 0.15 * state.doc.upg.engine);
    run.shieldMax = state.doc.power.s === 0 ? 0 : state.doc.power.s + 1;
    if (run.shield > run.shieldMax) run.shield = run.shieldMax;
    run.gunsOff = state.doc.power.w === 0;
    run.dist = Math.max(run.dist, -cam.z);
    run.invuln = Math.max(0, run.invuln - dt);
    run.jitter = Math.max(0, run.jitter - dt * 2.2);
    cam.diff = 1 + Math.min(0.7, run.dist / 16000);

    // nav leg: cross the goal line -> dock at dest interior, then home
    const t = nav.target();
    const near = enc.nearest(cam);
    navEl.textContent =
      (t ? `${t.label}   ${Math.max(0, (cam.z - t.z) / 1000).toFixed(1)}km` : "") +
      (near ? `\nCONTACT ${near.label}  ${((cam.z - near.z) / 1000).toFixed(1)}km` : "");
    const e = enc.arrive(cam);
    if (e) {
      if (e.kind === "ambush") { // no interior - hostiles pounce mid-leg
        startFight();
        hud.flash("ambush - hostiles inbound", 2);
        return;
      }
      run.phase = "interior";
      interior.enter(e.kind);
      say(`boarding - ${e.label}`, 2);
      return;
    }
    const arr = nav.arrive(cam);
    if (arr) {
      if (arr.type === "delivered") {
        pendingDest = arr.label;
        run.phase = "interior";
        interior.enter("delta");
        say(`docked - ${arr.label}`, 2);
        return;
      } else if (arr.type === "home") {
        run.phase = "interior";
        interior.enter("anchor");
        say("home - Anchor Station", 2);
        return;
      }
    }

    story();
    if (run.phase === "dock") return dockFrame(0);

    const ev = run.invuln <= 0 ? course.check(prevZ) : null;
    if (ev) {
      if (ev.type === "pass") {
        const pts = Math.round(25 * (1 + run.combo * 0.5) * (0.65 + cam.speedK * 0.85) * ship.scoreMul);
        run.score += pts;
        run.combo++;
        au.sfx("gate");
        if (ev.kind === "boost") { cam.boost = 1; cam.kick(1.3, 1.7); }
        hud.pop(`${RELAY[ev.kind] || "relay"} lit +${pts}`);
        if (run.phase === "race" && ++run.gatesPassed % 6 === 0) startFight();
      } else if (ev.type === "miss") {
        run.combo = 0;
        hud.flash("relay dark - signal degrading", 1.4);
      } else {
        run.combo = 0;
        crash();
      }
    }

    // fight wave bookkeeping
    if (run.phase === "fight") {
      run.hostiles = ent.countAlive();
      if (run.hostiles === 0) {
        run.phase = "race";
        if (run.waveKills >= run.waveSize) {
          run.score += 200;
          hud.flash("wave clear +200", 1.4);
        } else hud.flash(`${run.waveSize - run.waveKills} broke off - no clear bonus`, 1.4);
      }
    }
    // guns always hot - space fires in race too, there's just nothing
    // to hit between waves
    fireT -= dt;
    if (keys.Space && fireT <= 0 && !run.gunsOff) {
      fireT = 0.13;
      ent.playerFire();
      au.sfx("bolt");
    }

    course.frame(dt, snapTrack);
    cine.wreck(dt);
    run.next = course.next;
    ent.frame(dt, snapTrack, run.phase === "fight");
    fx.frame(dt, snapTrack);
    deck.frame(dt, run, world); // first: cockpit reads this frame's deck.pad
    cockpit.frame(dt, run, world, chase);
    exterior.frame(dt, chase, snapTrack);
    deck.cull(WORLD);
    hud.frame(dt, run, cam);
    comms.frame(dt, cine.draw);
  };
  return game;
}
