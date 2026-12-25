# 09 — Verification, Benchmarking, Release Quality

## Commands and test discovery

Current repo runs `node tools/serve.js` → `http://localhost:8321`; `node tools/verify.mjs` checks pages. `src/creations/space/check.mjs` has specialized scenarios but may hardcode a particular Devin installation path; new tests must resolve browser executable via the environment or normal Playwright installation. No fake green build due to missing executable; document and install tooling only if authorized.

## Test pyramid

**Unit:** core pure functions (mission reducer, cargo, inventory, costs, procedural seeds, swept collisions, generator puzzle graph, signal score, line-of-sight, save migrations). Node built-in test runner possible with `.mjs` files and no npm build.

**Simulation:** deterministic fake clock + input script: ship thrust/turn/boost, gate cross, scripted dock, foot collision, timed oxygen, firefight, turret result, event/reward once. Ensure asynchronous dialogue/cutscene doesn't mutate paused world incorrectly.

**Browser E2E:** Playwright (if available) real pages (menu → hub → contract → load → launch → deliver → return → debrief → shop → reload), optional derelict, failed docking, low resources, escape/restart, skip tutorial. Assertions target state/DOM and screenshots; don't rely on fragile pixel equality alone.

**Visual:** fixed camera shots at flight cruise/boost, active gate, docking, combat, space encounter, hub, derelict oxygen room, power console, signal UI, turret, Blackbird rescue, summary, menu. Layout 1920×1080, 1280×720, 360×800, possibly ultrawide. Record before/after compare.

**Manual:** 2–3 inexperienced players (or agent with no debug help) should complete intro without guessing controls. Check instructions, navigation, fun and recovery. Video review on actual controls if possible.

## Scenario matrix

| ID | Scene | Test | Required result |
|---|---|---|---|
| S01 | menu | new campaign / skip / continue | correct scene and save behavior |
| S02 | hub | accept/dismiss contract | correct offer state, no duplicate |
| S03 | cargo | load manifest, overflow | prevents overflow clearly |
| S04 | flight | ship controls and pause | correct acceleration and controls |
| S05 | flight | boosted swept ring crossing | pass vs clip/miss deterministic |
| S06 | dock | misalignment and assist | clear retry, no fatal softlock |
| S07 | interior | deliver by handoff | one success event, no double payment |
| S08 | encounter | scan/ignore/board derelict | correct state and opt-out |
| S09 | interior | loot and reboard | inventory persisted, no dupe |
| S10 | ship | shield cell / hull kit | correct distinct stat and cap |
| S11 | hub | return and walk to dispatcher | payout once and NPC reaction |
| S12 | save | reload in each mode | consistent safe state |
| S13 | puzzle | power 2 of 3 loads | powered system real-world behavior |
| S14 | signal | false distress decoded | reveals trap, updates world |
| S15 | turret | defend escaping pods | actual pod health affects result |
| S16 | foot | enemy AI and LOS | no shooting through walls |
| S17 | foot | oxygen + safe room | expected decay/recovery, pause correct |
| S18 | story | rescue 40 vs lose one | ending qualification correct |
| S19 | runtime | resize/context loss | no crash/duplicate animation |
| S20 | repo | smoke other creations | remain intact after fork |

## Performance plan

Before changing engine: record p50/p95/p99 frame times and memory heap (where supported) for current game at fixed resolutions/seed with 15k desktop/5k mobile particles; record machine/browser and scene. After every rendering overhaul compare the same benchmark, plus top-down/turret scenes. Target 60 fps desktop if supported, responsive input with no perceptible extra frame, steady 30fps degradation for weaker devices only with explicit quality mode. Long-run 20-minute soak, 25 scene transitions and hundreds of pooled FX events; no monotonic heap growth/leaked event listeners.

## Recovery tests

- Interrupted mid-docking or mid-puzzle.
- Browser tab hidden during critical timer / dialogue; no involuntary death.
- Ship destroyed after collecting story cargo; contract recoverable.
- Entire cargo hold occupied before receiving required mission item.
- Low fuel/shields/credits: tow, emergency fuel, safe restart or loaner.
- Save malformed or older version.
- Lost WebGL context, unsupported graphics, audio denied.
- Returning home after optional contact ignored.
- Different ship sizes and door constraints.

## PR gate checklist

- [ ] Scope focused, no accidental `src/engine/*` changes or repo-wide formatting churn.
- [ ] Unit + relevant simulation + browser scenario executed with evidence.
- [ ] Screenshots/screens tested; no clipping/overlaps.
- [ ] Resource accounting and save/reload tested.
- [ ] FPS/memory recorded for graphics/engine changes.
- [ ] Accessibility/skip/pause checks for new control modes.
- [ ] Plan status updated and unresolved issues documented.
- [ ] Old space Endless Flight kept functional unless migration PR explicitly replaces it with alternative.

## First shippable milestone criteria

A stranger can begin inside top-down Anchor Station; accept/load a package; fly to Delta; dock; disembark and deliver; return home and physically debrief; purchase one real supply; optionally discover and board a derelict, use salvage to heal ship/suit; save/reload; hear a distress signal and choose new Blackbird story mission. A successful screenshot isn't sufficient: this chain must work in the browser.
