# 06 — Contextual Minigames, Objectives, Mission Director

## Minigame contract

Minigames are world interactions, not stand-alone arcade popups. Each is entered from an object in an on-foot scene or mission context, consumes an immutable state snapshot/seed and returns a validated outcome event. The mission director decides what that means. Each minigame must have tutorial microcopy, input mapping, accessibility modes, graceful abort, and at least one fallback for story-critical tasks.

```js
startMinigame({instanceId, type, worldLocation, difficulty, seed,
  stakes:{failureConsequence:'...'}, inputContext:'puzzle'});
// result: {instanceId, status:'success'|'partial'|'failed'|'aborted',
//          score, elapsedTicks, effects:[{kind:'setPower',target:'bay03',value:true}]}
```

Only `applyMinigameResult()` mutates shared state, **once per instanceId**; UI rendering never spends currency or duplicates rewards.

## G1 Power-routing system

- Board cells: input generator, rotatable straight/corner/splitter wires, broken fuse, loads with wattage and priority.
- Player rotates nodes via click/arrows + activate; read hover/focus description; deterministic solvable templates.
- Connect powered path, account for overload/limited supply; visual current flow and clear red overload warning.
- Story choices can route supply to medbay / evacuation doors / turret; **persistent trade-offs**.
- Difficulty 1: simple 4×4, one solution. 2: 5×5, damaged branch. 3: competing loads, branch/fuse and safety.
- Timer only for advertised emergencies; alternate manual handle or spare cell to avoid story hardlock.
- Test: graph reachability, overload, repair cost, rotations, success once, saving mid-puzzle, cancel and replay policy.

## G2 Signal-decoding system

- UI waveform and frequency knob/slider; noise filtering and pulse pattern matching, no real-world cryptographic sophistication.
- Inputs tune carrier frequency and select filter; progress meter reports confidence and resolved characters/data chunks.
- Procedural noise seeded; target frequencies/fingerprint generated and stored; accessibility: non-audio visual spectrum indicators and keyboard control.
- Outcome: coordinates/intel/security code, detect false distress trap, optional lore. Progress not dependent on hearing.
- Clear solve condition and hint after meaningful attempts; longer puzzles optional. Decode attempt may increase Gnaw attention, explicitly telegraphed.
- Test correct frequency/filter, off-target, partial decode, device sizes, save/replay, fake-signal branch.

## G3 Turret defence

- Stationary gun view inside ship/station, sensible crosshair, aim keyboard/mouse, fire, heat/cooldown, hull/target health and clear countdown.
- Targets: drone, interceptor, missile; spawn waves scripted per encounter ID and difficulty. No infinite fly-around.
- Turret available iff repaired + powered + ammo/energy conditions true. If down, player may repair or return to ship to defend.
- Protected objects: pods/medical barge/comm tower. Partial results depend on surviving objects, not kill count alone.
- On exit, damage persists; world time only advances if UI clearly states station remains under attack.
- Tests projectile hit/occlusion, overheating, wave completion, protection score, abandon/return and save.

## G4 Precision docking

- Integrates flight not separate gimmick: approach bubble, relative velocity and attitude gauges, ship yaw/roll match, magnetic latch at safe threshold, explicit assist setting.
- Rotating ship dock ports simulated by dock anchor pose at current time; swept collision to avoid tunneling.
- Two-stage approach (slow to safe lane, match/lock); fails with repairable damage and clear retry guidance. During intro offer assist.
- Dock transitions to generated on-foot spawn and preserves ship pose/state.

## G5 Zero-G / hacking (deferred)

- Zero-G top-down uses inertial thruster movement and anchored handholds, suit oxygen, grabbing floating objects, rescue path. Do only after top-down physics is stable.
- Hacking uses variants of existing graph/signal mechanics before inventing a fourth entirely distinct puzzle.

## Mission Director

- State machine mission stage `inactive/offered/accepted/active/extract/complete/failed/abandoned`.
- Objectives are data (`collect`, `talk`, `flyTo`, `scan`, `dock`, `activateRelay`, `repair`, `minigame`, `rescue`, `defend`, `deliver`, `return`, `debrief`).
- Supports parallel optional tasks and prerequisite order; simple, deterministic condition evaluator, never `eval` user scripts.
- Events: `ShipDocked`, `CargoCollected`, `ObjectInteracted`, `SignalDecoded`, `PowerChanged`, `EnemyDisabled`, `SurvivorExtracted`, `MissionDebriefed` (all have stable id, timestamp simulation ticks, actor/target).
- Event idempotence + save/reload: no duplicated rewards, lore, survivors or spawns.
- Mission fail/abort/retry defined per mission; checkpoint restart resets only explicitly scoped transient state.
- Active mission indicator, journal, optional objectives, feedback and waypoint route to each step.
- Dialogue lines conditionally keyed by flags; suppress overlap with intense action, queue short radio messages.

## Cross-mechanic example: Blackbird Bay 03

1. On-foot reach engineering; systems `medbay=false`, `evacDoor=false`, `turret=false`, generator capacity 2 loads.
2. Power-routing player selects two. World doors and environment update immediately.
3. If evac door enabled, pilot can direct survivors to bay; if not, find manual bypass with slower risk.
4. Enemy contact approaches via on-foot radio alarm. If turret powered, player can defend using G3; otherwise launch ship and engage, or accept pod damage.
5. Medbay power permits treatment of a specific injured NPC; lack of power allows a medkit alternative or worsens injury depending on clear timer.
6. Signal decoder optional reveals approach vector, letting player pre-position; no magical cancellation of attack.
7. All resultant variables persist to extraction/debrief/epilogue.

## No cheap puzzle spamming

- In any mission, max one required multi-step puzzle per meaningful story beat, optional second for rewards.
- Common doors/switches open on single interaction when unlocked; repeat puzzles only with substantial variation.
- Esc/back leaves safe, except explicitly charged/in-progress actions; no resetting puzzle to force repetition after a checkpoint.
- Hint, retry, assist mode, colour-blind shapes and audio-independent instructions.

## Test gates

- [ ] Each minigame is completable with pointer or keyboard input.
- [ ] `applyMinigameResult()` idempotent; multiple result callbacks no duplicate state.
- [ ] Power a turret then use it; restart/reload still usable. Remove power and turret disables.
- [ ] Half-complete signal puzzle save/reload consistent or intentionally restarts with no penalty, documented.
- [ ] Fail defence, survive mission with casualties or alternative solution (where authored).
- [ ] Mission journal / active navigation syncs with objective events.
- [ ] No story softlocks if player spent all supplies or skipped optional event.
