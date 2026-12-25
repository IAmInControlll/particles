# 12 — Content Bible & Concrete Examples

## Geographic progression

**Anchor Station** (safe home hub, connected to two starter routes) → **Delta Transfer** (small civilian supply platform) → **Silent Skiff** (optional derelict) → **Legacy Beacon Chain** (route puzzle, Gnaw detection) → **Blackbird** (persistent authored carrier) → **Graveyard** (dangerous salvage) → **Gnaw Relay** (jamming/stealth) → **Core Zone** (finale). This is a bounded sector network, not a photoreal infinite galaxy.

## Starting character relationships

**Rhea**: practical dispatcher with mild humour, distrusts vague distress jobs and values getting couriers back alive.  
**Tavi**: station mechanic, cares about ship systems and cargo capacity, can give limited emergency repairs.  
**Len**: hangar worker, optional tutorial interaction; small recurring comments.  
**Mags**: Blackbird communicator, professional under stress, later recognizable in Anchor medbay.  
**Juno**: engineer, teaches power puzzles through diegetic guidance.  
**Hale**: captain, responsible for core secrecy and past abandonment.  
**Orren**: Gnaw leader, former XO, motivated by betrayal and fleet-route core, intelligent antagonist not only a taunting wave announcer.

## Intro dialogue sample — short, reactive, skippable

**At bunk:** STATION COMMS: 'Rhea's got another delivery. Your coffee is getting cold.'  
**Rhea:** 'Delta wants their medical crate. They pay on receipt. Don't lose the paperwork.'  
**Tavi (first hangar visit):** 'That throttle isn't a suggestion. Bring her home with all the wings.'  
**Delta recipient:** 'You're the first ship through since yesterday. Something's interfering with the beacons.'  
**On strange signal:** SHIP AI: 'Unregistered emergency pattern. Source uncertain. Mark for investigation?'  
**Rhea on return:** 'A clean run. I'll take boring any day.' / (damaged) 'What hit you out there?'  
**Comms fragment after delivery:** '...This is the Blackbird... forty aboard... batteries—'  
**Rhea:** 'Blackbird? That's not a transport route. That's a graveyard.'

## Scripted optional first wreck — 'Silent Skiff'

### Visual setup

Contact flickers faint amber, broken comms dish, breached stern, two emergency lights. Scanning says `Crew signatures: unknown`, `Pressure: low`, `Power: intermittent`, `Dock: compatible`, `Risk: moderate`. No mandatory hostile spawn first time. Wreck interior comprises entry airlock, short hallway, locked storage room; optional spent maintenance bot tells story through debris. One oxygen leak and one manual-breaker task; guaranteed small shield cell/hull kit, optional Blackbird transmitter fragment.

### Player actions

1. Identify signal by scanning (or skip).
2. Align dock; use assist if chosen.
3. Enter; suit oxygen initially adequate for straightforward exploration, warning if lingering.
4. Inspect crew log, route around exposed wire, reset breaker to open storage.
5. Loot exactly one cache; cargo capacity enforced.
6. Exit and undock. Return home; later reboarding finds looted cache empty and log read.

### Results

- Skipping it does **not** block the contract; first Blackbird clue may instead be discovered at home comms after normal delivery, with reduced context.
- Optional discovery: log identifies unusual encrypted beacon code, upgrades next mission's opening dialogue.
- Depleted oxygen: airlock restores it; if suit death, checkpoint at skiff dock with documented repair/recovery and no silent lost cargo.

## Sample delivery contract

**ID:** `anchor.medical.001`  
**Title:** Delta Needs Supplies  
**Goal:** deliver sterile medical case from Anchor to Delta and return for debrief.  
**Reward:** credits and one introduction to repair cost.  
**Route:** 2–3 waypoints, optional dormant relay shortcut, enough fuel.  
**Risk:** mostly benign; optional wreck, avoid unnecessary dogfight in tutorial.  
**Fail:** destroy/lose cargo -> return home and obtain replacement at cost or forgiving tutorial retry.  
**Completes:** when player returns and interacts with Rhea; payment applied once.

## Sample Blackbird operation — 'Bay 03'

At docking, Mags says pressure unreliable. Player enters damaged engineering deck, finds a worker with leg injury, locked evacuation door, inactive turret, damaged generator. Generator capacity permits only two systems at a time. Repair puzzle restores 2 of medbay/doors/turret. Signal terminal optionally identifies incoming contact direction and reveals an old Hale log. Enemy raid occurs at authored stage; if turret powered, use turret shooter, else launch ship for combat. Injured worker may be treated with medkit, powered medbay or risky drag route. Player escorts rescued survivors to bay, protects their pods during departure. Variables determine survivors and radio reactions, and rescued worker can appear at Anchor later. Failure has explicit second attempt or partial evacuation; time warnings track actual sim state.

## Dynamic encounter weights — initial tuning proposal, not guarantees

Safe Anchor–Delta route: ordinary merchant 30%, silent derelict 20%, distress 15%, nothing 35%; intro overrides first encounter to tutorial-safe optional derelict. Gnaw border route: hostile 30%, trap 20%, distressed civilian 10%, derelict 20%, nothing 20%; chapter and alarm adjust. Limit 0–2 encounters per leg and cooldown; mission-critical contacts authored. Probabilities are provisional and must be validated against playtest boredom/frustration.

## 2D NPC/survivor clarity rules

Give each relevant named survivor a small unique identifier and visual colour/talking portrait. Group unnamed passengers into accountable pods or room groups, count only after extraction. At Blackbird arrival forty exist; assign survivors to locked sections/groups for recoverable branches. Do not imply rescuing people automatically when player only approached a landmark. Avoid gore/gratuitous death focus; emotional stakes from choices and consequences.

## Future expansions, not first slice

Zero-G EVA, varied station puzzles, complex faction reputations, multi-ship fleet defence, more weapons, advanced procedural interiors, boss ship boarding, extra chapter/side stories, controller/touch polish. Defer until whole courier → boarding → rescue round trip is fun.
