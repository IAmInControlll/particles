# 04 — Spaceflight, Encounters, Salvage, Boarding, Supplies

## Flight goals

Travel should be satisfying between destinations and not a boring compulsory ring corridor. Preserve the 6DOF cockpit/chase option; build stable fast travel only after player has flown real routes. Offer route chart, dynamic POIs, safe/risky legs, space hazards and NPC vessels. Give scan distance/identification status, arrival speeds and destination marker. Relays are a useful navigational asset with tradeoffs, **not** the only thing to do during every flight.

## Flight implementation

**F1** Precise gate passage: swept plane crossing and interpolated XY; moving/spinning gate state at crossing time; reproducible fixture tests; gate collision radius and damaged crossbars consistent with visuals.

**F2** Readable guidance: real velocity vector predictor, projected gate crossing marker, destination arrow when off-screen, speed and range, threat and cargo HUD modes; don't overload windscreen.

**F3** Flight feel: engine hum, low-speed dust parallax, increasing peripheral streaks from cruise to boost, shake linked to acceleration/hits, subtle ship roll and FOV kick, adjustable effects and reduced motion.

**F4** Combat purpose: intercept, escape, escort, disable jammer, drive enemies off, protect pods. No automatic wave merely because six rings passed except in **Endless Flight** mode. Enemies linked to mission alert, routes and encounter tables.

**F5** Docking: player approaches waypoint; prompt at reasonable range; align orientation/distance/relative velocity; an assist option on easy/tutorial; collision nonfatal until repeated abuse; short transition to interior. Undock returns to matching world instance/sector and preserves position/state.

**F6** Scanning: sensor contacts start as unknown. Within range gather signature and classifications (`merchant`, `derelict`, `distress`, `hostile`, `patrol`, `salvage`, `outpost`). Player chooses engage, approach, ignore, or mark map. Scanner never silently identifies all ships from infinite distance.

## Random encounter system

Use **deterministic seeded encounter schedules** rather than spawn-whatever-every-second. Every flight leg chooses from safe, uncommon, dangerous and narrative-locked events. Cooldowns prevent repetitive interference. Player should not be ambushed during unskippable tutorial cinematic or precision docking instruction. Encounter probability is affected by region, route risk, cargo profile, relay pulses, player reputation, story progress and recent encounter count.

### Encounter catalogue

| Ship/contact | Scan clue | Interaction | Risk/reward |
|---|---|---|---|
| Civilian courier | friendly ID, moving | hail, exchange supplies, optional escort | repair item or route tip; no combat |
| Merchant | commerce beacon | dock or hail trade UI | buy shield cells, hull kits, fuel at variable but bounded prices |
| Silent derelict | no movement/life readings | inspect, dock, on-foot search | shield cells, health kits, oxygen, salvage; hazards |
| Distress vessel | damaged transponder | respond, rescue crew | medkits/credits, reputation, possible story clue |
| Hostile scavenger | inconsistent ID | evade, fight, possibly board disabled ship | risk, loot, intel |
| Trap ship | distress broadcast mismatches | decode/scan to identify, or spring ambush | tactical choice, extra resources |
| Abandoned military wreck | strong secured signal | high-risk boarding with patrol drone | weapons/upgrade modules, lore |
| Salvage skiff | neutral | legal salvage claim/trade | low-risk supplies; no theft without consequences |
| Debris capsule | tiny heat signature | tractor salvage in flight | small replenishment; no interior required |

### Encounter state machine

`unseen → detected → identified → approached → [hailed / ignored / hostile / dockable] → boarded → resolved → exhausted`.

Each entity has stable unique instance ID, procedural seed and loot table. Never generate new rewards by undocking and reboarding. Save `resolved`/`looted` flags and surviving occupants. Contacts despawn responsibly after leaving sector; active/visited encounters saved.

## Boarding steps

1. Scanner detects unknown ship; ship silhouette grows with approach.
2. At interaction range, show risk classification, atmosphere/power/hostile readings (partial, not omniscient), potential dock ports.
3. Choose hail or board; if hostile and operational, usually cannot casually dock: must disable ship or use stealth/tactical boarding in a scripted context.
4. Dock via alignment and relative speed, then short airlock transition.
5. Enter an authored **interior template** (small merchant, courier, freighter, derelict, enemy frigate) populated by encounter seed and status.
6. Explore, solve issues, loot, trade or rescue; leave with carry-capacity constraints.
7. Board own ship and undock into the same sector, with loot and damage persisted.

### Interaction rules

- Active merchant: trade via seller or terminal; cargo space, credits and stock enforced.
- Civilian distress: rescue first, trade/loot only consistent with situation; stealing might affect reputation but avoid complex crime simulator in first slice.
- Empty derelict: no guaranteed enemies. Hazards and limited supplies; first encounter should be welcoming.
- Hostile craft: boarding requires stopped/disabled target plus deliberate objective; enemies may still be inside; no instant free loot after combat.
- Locked cache: repair, code recovery, hacking or alternate access; explain clues.
- Scanner hints: danger classification respects gameplay; allow player to decline.

## Supplies and powerups

Implement real item inventory:

| Item | Use | Rule |
|---|---|---|
| Shield cell | restore ship shields | capped at max; consume one |
| Hull repair kit | restore ship HP | cannot exceed max; if in flight, may need safe mode / cooldown |
| Boost capacitor | refill boost energy | capped; visible recharge |
| Fuel cell | replenish travel resource, if fuel mechanic adopted | route-home fallback required |
| Oxygen canister | restore suit oxygen | cannot use if full; supports on-foot |
| Medkit | restore suit health | finite, consumes; separate from ship hull |
| Scrap | sell or repair/upgrade | limited by cargo mass |
| Ship module | durable equipment | needs slot and compatibility checks |

**Terminology:** 'health' for astronaut, 'hull' for ship. Don't combine the two. Shields regenerate/repair according to clearly defined tuning; consumables don't bypass story-critical failures for free.

## Encounters balancing and safety

- After first optional salvage, guarantee 1–2 simple, non-hostile opportunities near opening routes so discovery is learned safely.
- Aim ~0–2 optional encounters per normal flight leg, depending on travel duration; exact rate playtested, not hardcoded promise.
- No endless spawns; cooldown across route transitions; ability to fly past.
- When low resources, rescue/tow/loaner and salvage fallback routes must exist.
- Loot should be useful but not overpower upgrades; rarities capped by chapter.
- All encounter rolls record seed and state to prevent save-scumming exploits if desired; no punishing legitimate reloads.
- An optional ship interior should take roughly 2–8 minutes unless a story mission expands it; feel worth detour.

## Tests

- [ ] Board derelict and leave twice, no duplicated loot.
- [ ] Scan merchant, trade twice, credits/stock accurate.
- [ ] Board disabled hostile craft only after prerequisites.
- [ ] Cargo full: clear refusal/swap option; nothing lost.
- [ ] Shield/hull/oxygen items affect correct stat and max caps.
- [ ] Revisit encountered ship across save/reload with correct survivors/loot.
- [ ] Pause or change scenes mid-encounter doesn't reset timers/HP.
- [ ] Fly straight past optional contact; mission remains completable.
- [ ] At boost speeds, gates and collisions use swept checks; no tunnelling.
- [ ] End-of-leg safe fallback: no resource softlock.
