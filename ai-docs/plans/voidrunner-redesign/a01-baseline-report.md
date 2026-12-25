# A01 — Baseline Characterization Report

Date: 2026-10-25. Branch: `voidrunner/a01-baseline`. Base HEAD: `9c59552` (main).
Harness: `node src/creations/space/check.mjs <scenarios>` against `node tools/serve.js`
(port 8321). Browser: chromium-headless-shell-1234 at 1600x900, N = 15000 (desktop).
Raw probe dump: `shots/a01-baseline.json`. Zero page/console errors across the suite.

## Performance baseline (new `perf` scenario in check.mjs)

15k particles, autopilot flight. `js*` = full `game.frame` JS cost per engine step
(the honest signal - headless rAF is vsync-capped at 16.7ms). `heapMB` =
`performance.memory.usedJSHeapSize`.

| View | frames | jsP50 | jsP95 | jsP99 | jsMax | rafP50 | rafP95 | heapMB |
|---|---|---|---|---|---|---|---|---|
| cockpit | 261 | 1.5 | 2.2 | 2.8 | 3.4 | 16.7 | 33.4 | 9.5 |
| chase   | 361 | 1.2 | 2.0 | 3.0 | 6.0 | 16.7 | 16.7 | 9.5 |

CPU note: this machine, headless shell; treat as relative baseline, not a
device guarantee. Cockpit rafP95 of 33.4 is one dropped-frame stretch during
autopilot spin-up; steady-state is clean 60fps. The 5k mobile baseline could
not be measured - see F1.

## Probe results vs contract items

- **6DOF input.** Thrust ramps speed 0 -> 432 (W held twice), strafe reaches
  ~134 px/frame lateral, arrow yaw velocity ramps 0 -> 1.54 and coasts to 0.75
  on release, Q roll persists after release (3.01 -> 4.03 rad over 5.4s, no
  auto-level). Probes: `wSpeed`, `aStrafe`, `yvFull`, `rolled`, `stillRolled`.
- **Gate crossing.** `world-spin`: frozen crossbar clip costs exactly 1 life
  (gateState 2), open gap passes clean (gateState 1, no life lost).
  `world-boost`: boost-gate pass event recorded with speed 645 -> peak 1093
  surge, boost refilled 0.22 -> 1.0. `clip`: ring-edge graze at speed costs a
  life, invuln applies.
- **Damage/shields.** `fight`: shield absorbs first (`shieldBurn` 2->1, hull
  3), then hull (`hullHit` hull 3->2, lives intact). Crash path loses a life;
  `over` at lives 0 shows the board, `space.board` persisted
  `[{"name":"TEST","score":182}]`, R restarts to phase race.
- **Docking/story.** `story-dock`: DOCK_R proximity enters phase `dock`,
  external `cam.eye` + cutscene shots fire, Enter skips and hands controls
  back (speed 110 -> 314 after skip). `story`: all 3 legs complete, ambush
  roster `[heavy, drone, drone]` spawns on leg 3, `storyDone` -> endless.
- **Sun/sky.** `world-sky`: giant visible at 81px, moods shift per leg,
  `glareSun` sun at (406,470) when faced. Caveat: `cam.project` on raw star
  coords returns 0 both headings - stars live in a course-internal frame;
  use `course.sky` probes, not per-star projection.
- **Pause/visibility.** No pause API exists (`__pf.pause` undefined).
  `dtMax = 0.05` clamps the post-hide resume jump; rAF stopping is the only
  "pause". Finding F2 - E2 must add explicit pause semantics.
- **Scene/phase transitions.** pick -> race -> fight -> dock -> over ->
  restart all exercised; `space.view`, `space.ship`, `space.track`,
  `space.best`, `space.board` persist via localStorage.
- **URL params.** `?ship=kestrel|dart|mule` (skips picker), `?view=cockpit|chase`,
  `?cockpit=<variant>` (dynamic import), `?compass=ball|stalk`, `?t=<s>`
  (engine time-warp for tests).
- **Wave rules.** `waveclear`: escapees pay 0 bonus, rams count as kills
  (+310 with 2 rammed). `fire`: bolts stream in race with zero hostiles.

## Findings

- **F1 - page dead at mobile widths (pre-existing).** At innerWidth < 1024 the
  page uses N = 5000; `layers.cockpit.hi = 500` but `cockpit.used` is ~616
  fixed points, so `createExterior` receives a negative range and throws
  `RangeError: Invalid typed array length: -348` inside `createSpace`.
  `__space` never sets; the page is dead including the picker. Blocks the
  plan's "5k mobile" baseline and `holo-portrait`. Fix belongs to A02/A03
  (layer budgeting is runtime-owned after the fork); candidate: scale layer
  fractions up on small N, or clamp `used`.
- **F2 - no explicit pause.** Sim only pauses because rAF stops on tab hide;
  `dtMax` limits the resume step to 50ms sim. E2 runtime needs a real
  pause/suspend contract (input contexts already assume one).
- **F3 - harness paths are user-specific.** `check.mjs` and `verify.mjs`
  hardcode `C:/Users/Mohammad/...` for playwright-core and the browser. Works
  here; new verification scripts must resolve via env/discovery per contract.
- **F4 - portrait coverage gap.** `holo-portrait` cannot run while F1 stands;
  portrait evidence this round is `space-hud-chase-390.png` (HUD strip and
  cells verified at 390x844 via `hud-chase`).

## PF surface audit - required vs incidental

Used by `src/pages/space.js` + `src/creations/space/*`:

- **Required engine:** `createField` (one field, `N`, `zIndex`,
  `transparent`), `field.frame` hook, typed arrays `home/hcol/homed/snap/
  noFlock/size/pos/vel`, `field.drift`, `field.mouse.down` (pickup
  magnetize), `field.mouseZone` (set to `() => false`), `field.onResize`,
  `field.N`, `field.ok`, `field.start`.
- **Required core:** `CFG` (14 boot overrides in space.js + `perspZ` reads in
  camera/course/cockpit), `PAL` (ink/mist/sky/accent/dim/hot across every
  visual module), `rnd`/`reseed` (game-wide seeded RNG; `sky.js` builds its
  own stream to protect the gate/rock sequence), `params` (ship/view/cockpit/
  compass/t), `isMobile` (N sizing - currently the F1 trigger).
- **Incidental / unused by space:** `createDirector`, `makeScenes`,
  `textPoints`, `pick`, `ease`, `setReduce`/`reduce`, `extraWells`,
  `exclude`, `capt`/orbit machinery, `h1/h2/h3`, `stag`, `sz`, `leader`,
  `reserve`, `solid`, `canPull`, `recompile`, `field.unit`, `field.T`,
  `field.stop`.

The fork (A02) only needs: createField + CFG + PAL + rnd/reseed + params +
isMobile + the field internals listed above. Pointer wells, capture, flocking
and exclusions can be dropped or stubbed in the game fork since
`mouseZone = () => false` already gates them off - measured cost is inside
the p50 1.5ms figure, so dropping them is an option for E2, not a need.

## Isolation evidence

- `git diff -- src/engine` is empty (only `check.mjs` +39/-7 and new docs).
- Boot smoke on this HEAD: index (N=6000), pond, shatter (N=15000) all `ok`;
  playground, fighter, mirror boot clean (they do not expose `__pf`, no
  console errors); telepresence logs its expected ws://8322 relay failure
  (needs `tools/relay.js`, not a regression).

## Acceptance-test checklist state

| Contract item | Result |
|---|---|
| Screenshots cockpit Kestrel/Dart/Mule | `space-canopy-*.png`, `space-frame-*.png` |
| Chase views | `space-third-*.png`, `space-chase-*.png` |
| Boost / ring / combat / win-lose | `space-fly-boost`, `space-race-*`, `space-fight-*`, `space-over-board` |
| Portrait | `space-hud-chase-390.png` only (F1 blocks holo-portrait) |
| FPS p50/p95/p99 + memory + count | table above |
| Gate/input/damage/dock/sky/pause/params | probe section above |
| PF required vs incidental | audit section above |

## A02 - runtime fork evidence (branch `voidrunner-redesign`)

- `src/creations/space/runtime/{core,field,index}.js` created; `index.js`
  drops `createDirector` (unused by the game). `space.js` imports the fork.
- `git diff -- src/engine` empty.
- Contract probes (`runtime` scenario, new in `check.mjs`): boot N=15000
  `ok`, resize to 1200x700 live (canvas w=1200, unit=87.5), real GL context
  loss via `WEBGL_lose_context` -> `lost: true`, restore -> `lost: false`,
  sim T continues, `space-runtime-restored.png` drawn post-restore.
- Parity vs baseline: `canopy-fill` glass 69/77/61.8 identical, live counts
  within noise; `story-dock` all probes pass; `world-spin`/`world-boost`
  identical outcomes; perf jsP95 1.5-1.6 (baseline 1.7-2.2) - fork is not
  slower.
- **Determinism probe `det` -> `same: false` (real bug, now root-caused).**
  `fx.frame`'s sparkle pool recycles with `PF.rnd()` a variable number of
  times per frame, including on the pick screen. Picker dwell time shifts
  the shared stream, so `restart()` -> `course.reset()` rolls a different
  gate layout per launch. `sky.js` already isolated its own seeded stream
  for this exact reason; `fx`/`course`/`entities`/`index.js` share `PF.rnd`.
  Fix lands in A03 via per-domain seeded streams (`runtime/rng.js`), which
  the plan's E2 module list already anticipates.

## A03 short plan (next slice)

- `runtime/loop.js`: fixed-step clock (accumulator, step clamp, explicit
  pause, visibility/blur suspend - fills the F2 gap).
- `runtime/rng.js`: seeded streams per domain (world/fx/ent/mission);
  reroute module `rnd` usage so layout rolls are replay-stable -> `det`
  goes true.
- `runtime/input.js`: context-keyed input (flight/menu/dock), held-key
  clearing on context switch and blur.
- `runtime/modes.js`: scene registry over `run.phase` (pick/race/fight/
  dock/over now; hub/interior/minigame slots reserved for A05+).
- Fix F1: widen the cockpit/exterior range on small N (exterior may borrow
  into the ent headroom without touching ent's lo). Re-enable
  `holo-portrait` as the mobile proof.
- `check.mjs`: `pause` scenario; rerun `det`, `runtime`, `perf`,
  `story-dock`, `holo-portrait`.

## A03 - scenes / input / clocks evidence (branch `voidrunner-redesign`)

- `runtime/loop.js`: fixed-step clock at 60Hz (120Hz doubled module writes
  and cost jsP95 6.5ms / sustained 30fps - rejected), step clamp 8,
  explicit `pause()`/`toggle()`, auto-pause on `visibilitychange`, resume
  only via KeyP. `pause` scenario: cam.z frozen while paused, resumes
  clean, held keys cleared on context switch.
- `runtime/rng.js`: per-domain Park-Miller streams seeded from the master
  (world/ent/fx/mission). Rerouted `fx`, `course`, `entities`, `exterior`,
  `cockpit` (streams), `index.js` (mission rolls). `det` scenario now
  reports `same: true` - gate layout replays identically across reloads.
  Root cause of the earlier `false`: `det` compared animated `g.x` on
  drift-kind gates; snapshot switched to static `bx`. `camera.js` shake
  uses `Math.random` (cosmetic only, documented).
- `runtime/input.js` + `modes.js`: context-keyed input (flight/menu/dock),
  scene table over `run.phase`, ctx re-synced each fixed step, held keys
  cleared on transition and blur. KeyP pauses, M/T/V/digits/Enter/R
  preserved.
- **F1 fixed:** mobile width boots. Root cause was deeper than the
  cockpit clamp - every subsystem bakes fixed-count structures that only
  fit N>=~10.5k (ent alone needs 5 ships x 340 + bolts + picks > 2000
  slots; `PPN` went negative at 5k inside `createCourse`). Mobile N raised
  5000 -> 11000; page boots at 390x844 with zero errors, `holo-portrait`
  passes (exterior range 787 slots). The exterior-range clamp stays as a
  non-negative guard.
- Perf after: cockpit jsP50 1.4 / p95 3.2, chase jsP50 1.2 / p95 1.9 -
  parity with baseline.
- `git diff -- src/engine` empty.

## A04 - state / saves evidence (branch `voidrunner-redesign`)

- `game/saves.js`: `voidrunner.save` doc (v1: ship/view/track/best),
  atomic write keeps `.bak`, corrupt primary falls back to backup, legacy
  `space.ship/view/track/best` migrate in once, `space.board` leaderboard
  stays its own key. `MIGRATIONS` table ready for v2.
- `game/state.js` + `events.js`: one authoritative `state.doc`, writes go
  through `state.set()` (persist + emit). All `localStorage` touches in
  `index.js` rewired; `state` exposed on `__space` for probes.
- `saves` scenario green: persisted round-trip, corrupt->backup fallback,
  board preserved. Scope note: doc-08's full schema (contracts/inventory/
  world) lands with the systems that own it - v1 covers what exists.

## A05-A10 - interiors, hub, contracts, travel evidence (branch `voidrunner-redesign`)

- `interior/{engine,rooms}.js`: Canvas2D top-down mode over the GL layer;
  circle-vs-tile collision, camera clamp, `foot` input context, `?interior=<room>`
  boot. Verified: ship cam stays parked, walls clamp, prompts/use/exit work.
- `anchor` station map: bunk/med/comms/workshop/concourse (Rhea + cargo)/
  hangar (crew + board pad). NPC/terminal stub lines.
- `game/{contracts,board}.js`: deterministic offer list from completed
  count, hold mass cap 6u, idempotent accept/complete, DOM job board.
- `game/sectors.js`: SECTORS distance table + nav leg target, nav DOM
  readout, arrival events. Delta Relay Depot interior with a `deliver`
  handoff terminal owns payout; airlock exit sets the homebound leg.
- Verified end-to-end: accept -> board -> nav to Delta -> dock into depot
  interior -> handoff terminal pays 140cr -> airlock -> fly home -> Anchor
  re-entry. Zero page errors.

## A15-A26 - systems, combat, economy, endings evidence (branch `voidrunner-redesign`)

- A15 `game/vignette.js`: DOM edge glow - hit flash, hull-1 pulse, boost wash.
- A16 power routing: flight-context digits 1/2/3 cycle e/s/w 0-2, budget 4;
  verified e2->thrust 1.4, w0->guns off, s1->cap 2.
- A17 `game/decode.js`: needle-band minigame at comms, 3 locks -> doc.intel.
- A18 hazards: `airless` rooms drain suit O2 (50/25/10% warns, 0 -> forced
  exit), F fire / X spark tiles tick damage. Verified on derelict.
- A20 combat: patrol drone - vision cone -> mem -> pursue -> contact damage,
  E stuns 4s. A21 rescue: survivor free->follow->evacuates through airlock,
  doc.rescued persists.
- A22 mission.stage transitions verified. A23 story dock intact + gated.
- A24 pod encounter template. A25 shop upgrades (engine/armor in doc.upg).
- A26 ending line branches on rescued count.
- A27 gate pass: full suite (16 scenarios) zero errors; index/pond/mirror/
  fighter/playground boot clean; `git diff -- src/engine` empty; cockpit
  jsP50 1.0/p95 1.6, chase 1.2/1.9 - better than the A01 baseline.

## A02 short plan (next slice)

- Create `src/creations/space/runtime/` and copy `core.js`, `field.js`,
  `index.js` (as `SpaceRuntime`), unchanged behavior; no `director.js`,
  no `window.PF` write from the game copy.
- Point `src/pages/space.js` at the runtime; keep `window.__pf`/`__space`.
- Runtime contract test (extend `check.mjs`): boot, resize, context
  loss/restore probe, re-run `perf` + `canopy-fill` + `third` + `story-dock`
  and diff screenshots/probes against this report.
- `git diff -- src/engine` must stay empty.
- Rollback: `space.js` import path revert; runtime/ folder is self-contained.
- Risk to watch: F1 mobile crash - decide in A02 whether the fork clamps
  `cockpit.used` or the A03 layer rebudget owns it.
