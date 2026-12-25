# 03 — Story, Cinematic Opening, Interactive Tutorial, Campaign

## Narrative redesign

Working title **VOIDRUNNER: DEAD SIGNAL**. Protagonist is a freelance pilot and courier operating from Anchor Station in the electromagnetic Drift. A 40-person carrier **Blackbird** was carrying protected navigation coordinates for a civilian evacuation fleet. Captain Hale killed the long-range transmitter and disabled a sensitive navigation core to keep pursuing Gnaw scavengers from obtaining the fleet coordinates. With the old relay chain partially dead, the carrier is stranded. Orren, Hale's former XO abandoned during an earlier evacuation, leads the Gnaw hunt. Relays require a close-range transponder handshake: flying through a beacon aperture reactivates it and provides route/data, but sends out a detectable energy pulse that can attract hostile attention. The physical ring mechanic now has fiction and tradeoffs.

## Intro concept: 'Ordinary Morning' (5–9 min interactive, skip/replay)

**Don't open with a three-minute lore dump.** Begin inside the lived-in top-down base. A short atmospheric cold-open can show starfield/Anchor then fade to character bunk, with the pilot's alarm and a 'new contract waiting' message. The first objective is *mundane*, because contrast makes the distress event dramatic. First-time flight input is taught in-context, and the very first returned delivery reinforces hub relevance.

### Beat-by-beat playable script

**00 — Brief cold-open:** Drift starfield, a battered courier approaching a station. Radio chatter about fuel prices and route disruptions. A 5–10s glimpse of static fragment, unintelligible to player. Logo *Voidrunner*; fade into 2D bunk.

**01 — Wake at Anchor:** WASD move, `E` interact, optional terminal explaining movement/inventory, talk to Rhea. Rhea: 'Another uneventful morning. Take the medical case to Delta, get our deposit back, try not to scratch the paint.' Establish Rhea, Tavi, and habit of using station console. A small optional NPC chat humanizes home.

**02 — Cargo tutorial:** Player walks to cargo locker, picks a sealed medical package; shows mass/capacity, package condition and handoff ID. No tedious item sorting on tutorial.

**03 — Hangar / board:** Step into ship via `E`; cinematic quick shot: clamps disengage, cockpit lights animate, reactor winds up. Offer Kestrel first; other ships unlock or become available at hangar with dialogue (existing three ships remain available as arcade options).

**04 — First flight:** Teach W/S thrust, A/D strafe, R/F vertical, arrows turn, Q/E roll, Shift boost, Ctrl drift, Space fire when relevant. Display only contextual prompts. Teach flight path to Delta. First optional relay: 'This old relay cuts navigation noise; fly through to strengthen the fix.' Not required to clear a full chain.

**05 — Remote drop-off:** Approach Delta, learn relative-speed docking; exit into 2D cargo office. Talk to recipient or place parcel in authenticated locker; small environmental story clue. Cargo physically disappears, objective changes to return to Anchor.

**06 — Optional wreck:** On return, pick up a strange clipped emergency pulse. Scanner reveals unknown derelict. Player can ignore and return or visit. If visited, scan, dock, top-down 3-room interior with oxygen/shorted door and a small medkit/shield cell stash. Find **Blackbird-coded transmitter fragment** and incidentally acquire first genuine mystery clue.

**07 — Return home:** Land at Anchor, on-foot handoff with Rhea, collect reward. Repair/refuel/equip loot at Tavi. A comms terminal announces that the fragment matches fragments broadcast by a missing civilian carrier. Rhea warns the job is 'not worth the credits'. The player can choose to follow up; for story mode the next mission becomes available.

**08 — Prologue cliffhanger:** Repaired comms reconstruct a partial: '...Blackbird... forty aboard... if someone hears...' Return control to player in the hub with a new quest marker. Full Blackbird emergency and Orren threat unfold later; avoid revealing twist too early.

### Skip and returning player

- `Skip cinematic` skips cinematic only; `Skip tutorial` allowed for returning players or in settings, but initialize cargo/contracts/save flags to coherent state.
- All cutscenes subtitled; skippable; language not dependant on TTS.
- Replay intro from mission archive without overwriting existing campaign save.
- On replay failure/abandon, show short recovery path rather than restart lengthy intro.

## Campaign arc (mission-based, not open-galaxy scope)

**Act I — Work in the Drift**
- P0: Ordinary Morning (delivery, home, return, mystery hook).
- M1: The Last Signal — reactivate three key legacy relays, scan a data beacon, decode weak distress; hostile scout identifies courier signal.
- M2: Forty Souls — reach damaged Blackbird, precision dock, on-foot explore, restore limited emergency power, evacuate a first batch of survivors, escort pods to safety.

**Act II — The Gnaw**
- M3: The Hunter — retrieve Gnaw beacon logs from border station; choice of stealth or open fight; learn Orren/Hale connection with evidence, not just exposition.
- M4: Breaking Point — Blackbird reactor, power/air management, salvage components, reinforcements and choices about whom to protect; hub updates with medbay survivors and declining resources.

**Act III — Dead Signal**
- M5: Final Extraction — blockade, hostile boarding, last survivors, confrontation, possible choice to destroy/secure navigation core, high-speed escape.
- Epilogue: Anchor aftermath with rescued NPCs and persistent condition; optional contract mode and endless arcade separate.

## Major characters

- **Pilot / Runner:** player; mostly silent/default text reactions, never scripted to act against user intent.
- **Rhea:** home dispatch, grounding, sees the cost of risk; reacts to losses and discoveries.
- **Tavi:** workshop engineer, explains repairs, provides practical equipment rather than magical upgrades.
- **Mags:** Blackbird communications, resolute and increasingly exhausted; may appear as survivor in hub.
- **Juno:** Blackbird engineer, useful interactive mission ally; repair instructions short and contextual.
- **Captain Hale:** purposeful but flawed, hid core to save the fleet; secrecy needs observable consequences.
- **Orren:** previous XO abandoned after high-stakes decision, now leads Gnaw. His motivation established through recovered logs and encounters before reveal.

## Story mechanics must be genuine

- **40 souls are individual survivor ids/groups with statuses**, not fixed +14/+18/+7 script grants. Starting 40, some inaccessible until missions; rescue count tracks actual state.
- Radio 'batteries dying' corresponds to real warning / deteriorating `blackbirdPower`, but timing pauses during menus/loads and clearly telegraphs risk.
- Reactor event is scripted after prerequisites, not triggered by arbitrary `distance`; branching final consequences depend on objectives.
- Relay activation increases both `signalIntegrity` and potential `enemyAttention`; make risk readable. Misses reduce route support; always retain a recoverable path.
- Hale's optional extraction available only after meaningful earlier preparations and a high-skill final objective; no hidden gotchas.
- Events that depend on previous choices, rescued engineers or disabled turrets must reflect world state.
- Player can recover from deaths or mission failures via checkpoint; rescue losses on normal difficulty shouldn't be imposed by a single opaque mistake.

## Mission data example

```js
{
 id:'story.last-signal', chapter:1, startLocation:'anchor',
 prerequisites:['intro.delivered'],
 objectives:[
   {id:'relayA',type:'activateRelay',target:'legacy.a',required:true},
   {id:'relayB',type:'activateRelay',target:'legacy.b',required:true},
   {id:'scan',type:'scanTarget',target:'beacon.blackbird',required:true},
   {id:'decode',type:'minigame',game:'signal',difficulty:1,required:true}
 ],
 onOutcome:[{condition:'allRequiredComplete',effect:'setFlag',key:'blackbird.fix.1'}]
}
```

## Outcomes

- A: survivor-heavy ending, Hale sacrifices himself and navigation core destroyed.
- B: difficult 40/40 and Hale saved via earned preparation.
- C: many survive but specific losses remembered in hub and dialogue.
- D: core protected or stolen, fleet compromised or rescued through extra challenge. No arbitrary final dialogue-only button determining everything.

## Deliverables/acceptance

- [ ] Written narrative bible covering all missions, cast, chronology, relay and core logic, geographic map and requirements for each ending.
- [ ] Fully playable 'Ordinary Morning' intro; cinematic <90 seconds cumulative unskippable content = **zero**; replayable.
- [ ] Each main mission has authored objective chain, optional content, a tension curve, fail/recovery rules and debrief.
- [ ] Story text shorter during combat; player controls never disabled for routine dialogue.
- [ ] Each major stakes statement tied to trackable gameplay (battery, oxygen, hull, relay strength, hostile alert etc.).
- [ ] Automated tests for all four ending conditions including 'missing prerequisite cannot claim perfect ending'.
