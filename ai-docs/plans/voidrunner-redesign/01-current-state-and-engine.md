# 01 — Audit and Game-Owned Engine Fork

## Current repository facts (reviewed 2026-10-25; recheck HEAD)

- `space.html` loads `src/pages/space.js`, which uses `PF` from `src/engine/index.js`, creates 15,000 desktop / 5,000 mobile particles and exposes `__space`.
- `src/creations/space/index.js`: phase orchestration `pick/race/fight/dock/over`, 6-gate enemy-wave rhythm, fixed survivor story, scoring/lives, debug auto.
- `camera.js`: 6DOF yaw/pitch/roll, drift, drag, boost and speed limits; Z-based world path.
- `course.js`: rail corridor, point-gates (128 points each), moving/drifting/spin/boost gates, obstacles, rock field, stars/planets, carrier landmark, gate checks.
- `deck.js`/`frames.js`/`cockpit.js`: canvas cockpit hull/panes, 3 layouts, particle targeting compass, instruments, near/far sway.
- `entities.js`, `aim.js`, `exterior.js`: hostile ships/projectiles/pickups; projectile lead pips; chase-view hull.
- `fx.js`, `sky.js`, `audio.js`, `music.js`, `comms.js`, `story.js`, `cutscene.js`, `hud.js`: visuals, music, story and cinematics.
- Existing verifiers: `src/creations/space/check.mjs`, `tools/verify.mjs` and `tools/serve.js`. `check.mjs` may refer to a developer-machine absolute Playwright path; replace dependency resolution in **game-only test harness**, not shared runtime.
- `AGENTS.md` and `ai-docs/engine.md` currently forbid edits to shared `src/engine/*`. Comply: **fork privately** instead.

## Decision: fork then refactor, not blind rewrite

### Milestone E0 — baseline characterization
- [ ] Record current screenshots (cockpit Kestrel/Dart/Mule, chase, boost, ring, combat, win/lose, portrait) at fixed seeds and viewports; store under `shots/`.
- [ ] Record baseline FPS frame-time p50/p95/p99 (with CPU/GPU note), memory usage and particle count.
- [ ] Unit/probe gate crossing, 6DOF input, damage/shields, docking, sun/sky, pause/visibility, scene transitions and existing URL params.
- [ ] Identify `PF` features required vs incidental: createField lifecycle, target-array ownership, GL render, shader config, `rnd`/`reseed`, palette, resize, render event, context restore.

### Milestone E1 — isolated runtime copy
- [ ] Copy the relevant engine implementation into `src/creations/space/runtime/` with unchanged behavior initially (e.g. `core.js`, `field.js`, `render.js`, `index.js` or original equivalents).
- [ ] Move `space.js` to import game-owned `SpaceRuntime` instead of `src/engine/index.js`.
- [ ] Preserve game field shape/typed array ownership so old game modules don't need a simultaneous rewrite.
- [ ] Give game runtime its own configuration and seeded RNG; no global `PF` mutation that leaks across creations.
- [ ] Add runtime contract test: boot under WebGL, resize, context loss/restoration, deterministic particle transforms, blend/occlusion, fixed viewport screenshots.
- [ ] Compare screenshots and baseline performance: reasonable parity before refactoring internals.
- [ ] **Assert `git diff -- src/engine` is empty.**

### Milestone E2 — game-focused engine design RFC

Assess options; choose based on proof and measurements:

**Option A — existing point-sprite fork enhanced:** fastest path; preserve particle identity but add 2D overlay, collision world, entity registry and scene scheduler.

**Option B — hybrid:** game-specific WebGL renderer for stars/rings/ship/particles plus Canvas2D or own WebGL layer for interiors and a DOM UI for menus. Recommended default where warranted by profiling. Allows believable gates, 2D exploration and large ships without exploding particle count.

**Option C — full rewritten engine:** only if prototype shows fork fundamentally blocks objectives. Require measurable improvement/maintainability rationale and a proof-of-parity branch; no speculative mass rewrite.

### Suggested modules (adjust after audit)

```text
src/creations/space/
  runtime/
    index.js             # creation-owned public API / startup
    loop.js              # fixed-step clock, pause, visibility, scenes
    render-gl.js         # particle and world passes, resize, context restore
    render-2d.js         # 2D top-down tile/sprite/light pass
    input.js             # contexts: flight / foot / turret / puzzle / menu
    camera3d.js          # viewport transforms (can wrap camera.js first)
    camera2d.js          # top-down camera
    collision.js         # sweep tests, 2D spatial hash; no per-pixel collision
    rng.js               # seeded streams: missions, cosmetics, encounters
    assets.js            # asset preloading, memory cleanup, fallbacks
    modes.js             # scene state machine
  game/
    state.js             # serializable authoritative game state
    events.js            # business actions + idempotence
    mission-director.js
    contract-board.js
    economy.js
    saves.js
  flight/                # migrate carefully from current camera/course/etc
  interior/
  minigames/
  content/
```

Migration needn't rename every old module immediately. Map old-to-new ownership in an ADR and migrate incrementally.

## Engine requirements

- World-clock and pause semantics: fixed timestep with frame clamp, interpolation, no physics advancement while paused/cutscene unless explicitly scripted.
- Discrete world travel vs authored encounter instances: never require fully modeled seamless galaxies.
- World and UI separate: parallax stars, actual 3D world coordinates for gates, stable scene-local collisions, DOM overlays for readable interface.
- Loaded worlds should be disposed/reused when switching hub/interior/flight; no duplicate animation loops.
- Sound unlock and suspend/resume supported; devicePixelRatio caps, resize, WebGL restore.
- Independent player movement models (flight 6DOF; on-foot top-down; zero-G later); transitions preserve ship fuel, hull, cargo, quest flags.
- Precise gate collision: crossing-plane interpolation between prev and current positions; evaluate moving gate at crossing time; spin bar at interpolated angle.
- Accurate speed after cap from final vx/vy/vz.
- Effects budget system: reduce particle density before gameplay visibility suffers; accessibility reduced motion.
- Debug viewport/fixed seed; safe fallback if WebGL context fails (clear error and ability to return to menu).

## Technical acceptance tests

1. Every other creation unchanged: home, mirror, pond, fighter pages still boot under smoke runs.
2. Kestrel/Dart/Mule view parity and core flight metrics within specified tolerances after E1.
3. No `src/engine/` diffs.
4. Pause, tab hide, browser resize, reload, context restoration, scene switch do not corrupt state or create duplicate event listeners.
5. At least 10,000 randomized swept gate crossing cases tested against geometric expected result (seeded) with moving/spin special cases; no tunnelling at boosted speed.
6. Engine decision ADR records trade-offs and actual benchmark numbers.

## Anti-patterns

Do not copy all legacy code and immediately perform a full speculative refactor. Do not force top-down gameplay into particle slots only because the current engine uses points. Do not build a 3D terrain engine if mission interiors can be drawn with Canvas2D. Do not fork shared engine for other creations.
