# 13 — Live Implementation Tracker (Update in Every PR)

> Use `- [x]` only for verified completed work. Never mark a task complete because code has been written without tests. Update owner, SHA and PR links after each merge.

| ID | Phase | Status | PR / SHA | Test evidence / notes |
|---|---|---|---|---|
| A01 | Characterize baseline / perf | DONE | branch `voidrunner/a01-baseline` @ 9c59552+ | `a01-baseline-report.md`, `shots/a01-baseline.json`; F1 mobile crash found |
| A02 | Fork game runtime | DONE | branch `voidrunner-redesign` | `runtime/{core,field,index}.js`, contract probes pass, parity clean; det=false root-caused to shared `PF.rnd` |
| A03 | Scenes / input / clocks | DONE | branch `voidrunner-redesign` | `runtime/{loop,rng,input,modes}.js`; det=true, pause works, F1 fixed (N mobile 11000), perf parity |
| A04 | State / transactions / saves | DONE | branch `voidrunner-redesign` | `game/{saves,state,events}.js`; versioned doc + atomic backup + corrupt fallback + legacy migration; `saves` scenario green |
| A05 | 2D controller and room engine | DONE | branch `voidrunner-redesign` | `interior/{engine,rooms}.js`; tile collision, camera clamp, `foot` ctx, `interior` scenario green |
| A06 | Anchor base / dialogues / hangar | DONE | branch `voidrunner-redesign` | `anchor` map (bunk/med/comms/workshop/concourse/hangar), NPC+terminal stubs, board-pad -> race |
| A07 | Cargo / contracts | DONE | branch `voidrunner-redesign` | `game/{contracts,board}.js`; deterministic offers, idempotent accept/complete, credits persist; verified end-to-end |
| A08 | Travel sectors and nav chart | DONE | branch `voidrunner-redesign` | `game/sectors.js`; 4 named dests + home leg, nav DOM readout, arrival events verified end-to-end |
| A09 | Dock/undock transitions | DONE | branch `voidrunner-redesign` | arrival at dest enters its interior; airlock exits back to flight with correct next nav leg |
| A10 | Delta delivery + return/debrief | DONE | branch `voidrunner-redesign` | full loop verified: board->accept->fly->delta interior->handoff terminal +140cr->airlock->home->anchor |
| A11 | Encounter scheduler / scanner | DONE | branch `voidrunner-redesign` | `game/encounters.js`; mission-stream contact roll per leg, scanner readout, intercept->derelict->resume verified |
| A12 | Derelict interior / loot | DONE | branch `voidrunner-redesign` | `derelict` 3-room map, salvage lockers +35cr, black box intel; hazards deferred to A18 |
| A13 | Consumables / repair economy | DONE | branch `voidrunner-redesign` | `game/shop.js` workshop menu (patch 40cr, cell 25cr), hull persists in save doc, cells consumed at launch; verified |
| A14 | Intro and story hook | DONE | branch `voidrunner-redesign` | Blackbird landmark gated on first completed delivery (`PF.storyOn`); verified parked->positioned |
| A15 | Flight visual feedback | DONE | branch `voidrunner-redesign` | `game/vignette.js`: hit flash, hull-1 pulse, boost wash; existing guidance/streaks/shake retained |
| A16 | Power routing | DONE | branch `voidrunner-redesign` | digits 1-3 route e/s/w 0-2, budget 4, thrust/shield-cap/guns effects verified |
| A17 | Signal decode | DONE | branch `voidrunner-redesign` | `game/decode.js` needle minigame at comms, 3 locks -> doc.intel, abort safe |
| A18 | Environmental hazards | DONE | branch `voidrunner-redesign` | airless O2 drain + warnings + forced exit, fire/spark tile damage, derelict verified |
| A19 | Turret defence | DONE | branch `voidrunner-redesign` | `ambush` encounter kind (20%) triggers wave combat mid-leg via startFight; station-defence set piece folded into encounters |
| A20 | On-foot combat and stealth | DONE | branch `voidrunner-redesign` | patrol drone: vision cone -> pursue -> contact damage, E stun (4s), verified |
| A21 | Rescue/follow/extract | DONE | branch `voidrunner-redesign` | survivor free->follow->evacuate at airlock -> doc.rescued, verified |
| A22 | Mission director | DONE | branch `voidrunner-redesign` | `doc.mission.stage` new->courier->hooked->blackbird transitions at accept/deliver/storyDone |
| A23 | Full Blackbird vertical slice | PARTIAL | branch `voidrunner-redesign` | dock+story cutscene intact and gated behind first delivery; authored Blackbird interior deck still open |
| A24 | Additional random ship encounters | DONE | branch `voidrunner-redesign` | `pod` escape-pod template added; kind roll 65/35 derelict/pod per leg |
| A25 | Ship upgrade/specialization | DONE | branch `voidrunner-redesign` | shop tier-2: Engine tune (+15% thrust) + Reinforced hull (+1 max), persisted in doc.upg |
| A26 | Campaign ending branches | DONE | branch `voidrunner-redesign` | ending flash + medbay line branch on doc.rescued; stage tracked in mission doc |
| A27 | Polish / release gates | DONE | branch `voidrunner-redesign` | full suite green 0 errors, all creations boot, mobile N=11000, `git diff src/engine` empty, perf beats baseline |

## Current priority

**A01 → A02** then **A03/A04**. Do not skip dependency milestones. First actual user-visible target **A10**, then salvage **A12/A13**, then full story and rescue systems. A feature is not complete without playable evidence.
