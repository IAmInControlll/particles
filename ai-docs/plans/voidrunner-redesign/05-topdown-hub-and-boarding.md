# 05 — 2D Home Hub, Boarding, Exploration, Hazards, Combat

## Core principle

Exploration, conversation, repair and rescue are the dominant 2D activity. **Real danger, stealth and combat** provide stakes; no promise of a combat encounter in every room. Treat 2D as a *full gameplay mode*, not an overlay menu. Same player, inventory, chapter and consequences as flight.

## Technical foundations

- Tile/grid map or authored collision polygons, fixed logical resolution and camera zoom; world positions in world units, not DOM pixels.
- Map definition: unique room IDs, collision geometry, doors, vents, NPC spawn, interactables, destructible hazards, power networks and triggers.
- Character controller: 8-direction movement, normalized diagonal, acceleration and decel modest; WASD move, mouse aim if combat active, `E` contextual interact, Shift sprint, Tab map, Esc pause; document exact bindings and keyboard-only aim fallback.
- Interactable highlight: range check and line-of-sight when appropriate, concise verb text; one interaction per keypress, debounce repeat.
- Door lifecycle locked/unlocked/open/closed/pressure-sealed; enter/exit transitions safely update scene id.
- Inventory quick slots, flashlight, scanner, oxygen gauge, suit HP; non-gameplay UI accessible via keyboard.
- NPCs: idle/patrol and dialogue; no complex social simulation. Author character role and immediate goals.
- Save exact stable location and scene state at checkpoints, recover if version removed a map/door.

## Home base: Anchor Station

**Layout:** bunk → main concourse → dispatcher desk, cargo counter, comms room, medbay, workshop, hangar. 6–8 rooms with 2–4 meaningful NPCs. Readable signage and navigation, no huge maze.

**Walkable functionality:**
- Dispatcher Rhea: job board, active contract, debrief and payout.
- Cargo counter: load/unload, inspect manifest, manage capacity.
- Workshop Tavi: repair hull/shields, equip modules, buy supplies, check prices.
- Comms: analyze distress fragments, replay logs, initiate story missions.
- Medbay: surviving rescues physically represented through NPCs, optional talk.
- Hangar: view Kestrel/Dart/Mule, board ship, preview equipment, fly.
- Bunk: save/rest, codex/journal, return to game.
- Hub evolves from rescued crew and repaired/disabled components; minor reactions shouldn't block navigation.

## Boarding encounter interiors

Ship class templates:

1. **Pod/skiff:** 1–2 rooms, stash + signal + one hazard max.
2. **Courier/merchant:** 3 rooms, crew, trading terminal, storage.
3. **Derelict freighter:** 4–6 rooms, breached section, dead power, optional survivor, salvage.
4. **Military wreck:** 5–8 rooms, secured compartments, drones, encrypted logs.
5. **Blackbird:** persistent authored multi-deck map with per-mission hazards and NPC changes, no procedural layout.

Generate encounter contents deterministically from template + seed + event state; authored critical routes always solvable. Visit-specific doors/power/loot tracked by unique IDs. Reboarding doesn't reset hazards arbitrarily.

## Environmental hazards

**Oxygen:** suit max/current, depletion per second only in atmosphere-less locations, warnings 50/25/10%, oxygen recharge via cells/stations; oxygen replenishes when returning to pressurized safe compartment. Failure has recovery/last checkpoint; no auto-kill during menu/cinematic. Some areas require planning.

**Fire:** defined heat/damage tile areas, smoke visibility penalty, extinguish with tool or seal compartment, can spread along authored adjacent flammables using deterministic tick, max cluster cap. Avoid physically realistic expensive spread simulation.

**Electrical:** powered exposed-wire hazard, telegraphed spark regions; isolate breaker then cross. Repairing other power circuits may energize previously safe conductors. Clear warning and alternate route.

**Pressure/airlock:** pressure difference, closed/vent/open door state; pressure seal puzzle. Open breach can push unsecured lightweight objects and play VFX, but do not demand full fluid simulation.

**Structure:** falling debris, intermittent steam, spinning fan, crumbling passage; predictable telegraph then event; alternate path.

## On-foot combat / stealth

Player tools: starter cutter/stunner, optional limited ranged weapon. Health distinct from ship hull. Cover/line of sight, hit feedback, recoil/readable tracers, cooldown and projectiles; no bullet passing through walls. Enemies: scavenger patrol (basic), heavy (slow/high pressure), security drone (vision cone), malfunction drone (predictable pattern).

**Awareness FSM:** idle → suspicious (sound investigation) → alert (seen) → pursuing → searching (lost) → reset patrol with longer memory. Combat failure causes chapter-compatible checkpoint, not permanent corruption. Detection can raise `enemyAlert` affecting reinforcements/story. Enemy density capped; never spawn onto player's feet.

**Stealth:** crouch/quiet movement only if worthwhile, occluding room walls, audio alerts, shadows/light modifiers simple not fully simulated. Disabling camera/alarm at terminal matters; no instant fail when detected except explicitly labelled stealth objective.

**Rescue:** interact with conscious NPC -> follow / wait / evac; injured NPC needs medkit, dragging/carrying prevents combat and slows pace. Survivor states `trapped / located / treated / following / atExtract / evacuated / lost`. Never count survivor saved upon simply clicking them; extraction must occur. Basic follow pathfinding with stuck recovery, escort to airlock or pod bay. Rescued person may appear later at Anchor medbay and alter story.

## Interaction & puzzle handoffs

Interacting with breaker/console/turret/radio launches contextual minigame through mode manager. World snapshot + pending action passed in; pause local motion if safe or keep ticking when clearly advertised. Minigame returns `success/partial/fail/aborted` and event id. The open door, powered turret or decoded intel persists. Escape never silently consumes resources.

## Build slices

**T1** Character, map, rooms, collision, camera, pause/input contexts; test map navigation incl diagonal walls.  
**T2** 6-room hub and working NPC interactions, hangar transition both ways.  
**T3** Boardable 3-room derelict with oxygen and a loot cabinet, return to same ship.  
**T4** Safe home repair shop, cargo terminal, dialogue and physical mission debrief.  
**T5** Doors + power network + oxygen/fire/electrical hazards.  
**T6** Basic combat/stealth with one enemy, alert FSM and death recovery.  
**T7** Survivor follow/extraction + persist/appear-at-home.  
**T8** Ship templates and Blackbird authored deck.

## Acceptance tests

- [ ] On-foot movement never moves ship/camera; ship controls inactive while interior scene active.
- [ ] Reboarding ship returns to appropriate flight coordinates and cargo state.
- [ ] Walk from bunk to dispatcher to hangar and back with no teleport UI shortcuts.
- [ ] Conversation and purchase only within interaction range; shop balances validated.
- [ ] Doors block physics and vision; no walls skipped at fast sprint.
- [ ] Oxygen timer stops in safe rooms/paused state; reload doesn't refill without documented rule.
- [ ] Fire/electrical hazards display telegraph and damage only when active.
- [ ] Enemies cannot shoot through walls; cover and detection logic plausible; no infinite spawn.
- [ ] Survivor paths to extract, stuck recovery available and saved count correct.
- [ ] Rendering scales from 16:9 to narrower sizes without unreadable hitboxes/UI.
