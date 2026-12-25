# 02 — Core Loop, Courier Work, Home Base, Economy

## Experience pillars and priority

1. **Be a courier first.** A believable mundane day makes the subsequent Blackbird emergency feel exceptional.
2. **Every flight has stakes or a goal.** Cargo, time-sensitive medical runs, retrievals, passenger transfers, scouting, salvage and optional encounters replace endless compulsory ring chaining.
3. **Return home physically.** Land at the outpost, disembark, walk, talk, receive payment, repair and upgrade, sleep/save and choose next contract.
4. **Real friction, not busywork.** Inspired by the satisfying preparation/delivery/return structure of courier games, **not** copying any particular game's plot, mechanics, art or branding. Weight, terrain risk, route planning and optional detours are meaningful; repetitive manual loading and long empty flights are not.
5. **Mission clock is not constant.** Ordinary contracts have no harsh timers. Urgent missions advertise realistic deadlines and tradeoffs.

## Home outpost — Anchor Station (working name)

Small 2D top-down playable base: **bunk/safe room**, **dispatcher counter**, **cargo terminal**, **hangar/ship**, **repair & upgrade station**, **comms office**, **medical corner**, and **exit corridor**. One compact map, readable topology and NPCs with routines; initially 6–8 rooms, not a whole city. Player can freely visit areas between contracts. Changes persist, e.g. repaired comms station, survivors in medbay, new shuttle, dialogue after missions.

NPCs: dispatcher **Rhea** (routine work, contracts, practical doubts), engineer **Tavi** (parts, repairs), comms operator **Mags** initially heard remotely during story (not physically at base until rescued), optional dock worker **Len** (cargo tutorial), station medic **Dr. Sol**. Avoid overly large cast; consolidate roles if budget constrained.

## Core state model

```js
{
  campaign: { chapter, flags: {}, choices: {}, discoveredSignals: [] },
  player: { locationId, credits, suit: {hp, oxygen, maxOxygen}, inventory: [] },
  ship: {id, hull, hullMax, shields, shieldMax, boost, fuel, cargo: [],
         cargoMass, cargoCapacity, equipment: [], locationId},
  contracts: {activeIds: [], completedIds: [], offers: [], outcomes: {}},
  world: {seed, timeTicks, locations: {}, encounters: {}, ships: {}},
  resources: {repairKits: 0, shieldCells: 0, oxygenCanisters: 0},
  mission: {id, stage, objectiveStates: {}, incidentStates: {}},
  stats: {deliveries, rescues, combatVictories, lostCargo}
}
```

Units: integer credits, integer items; normalized hull/shield max or absolute values with schema. Mass in explicit cargo units, position coordinates with scene id; never duplicate balances between screens. Prefer transaction functions `acceptContract`, `loadCargo`, `transferCargo`, `completeHandoff`, `receiveReward`, `consumeSupply` with invariant checks.

## Courier contract types

| Type | Player activity | Choice/complication | Outcome |
|---|---|---|---|
| Standard delivery | collect package, fly, dock, speak to recipient / use locker | detour vs direct route | credits, reputation |
| Retrieval | inspect station, find specific item, return to base | item may be in hazardous compartment | credits, evidence |
| Medical delivery | route safely, maintain fragile cargo | advertised urgency, avoid rough collisions | medkits, NPC gratitude |
| Data courier | physical data drive must be delivered offline | suspicious signal, rival intercept | story clues |
| Salvage claim | scan wreck, dock, carry limited supplies | derelict pressure/power dangers | upgrades, resources |
| Rescue dispatch | pick up stranded people/escape pods | cargo/survivor capacity, enemy threat | survivor states |
| Escort | accompany civilian through flight legs | sacrifice speed to protect client | rewards depending on survival |
| Survey | visit and scan multiple sites | navigation/jamming/alternate routes | unlock routes/discounts |

### Contract shape

```js
{
  id:'anchor.medical.001', type:'delivery', status:'offered',
  giverId:'rhea', origin:'anchor.cargo', destination:'outpost.delta',
  cargo:[{itemId:'medical-case',quantity:1,mass:2,fragile:true}],
  requirements:{shipCargoMass:2},
  objectives:[{id:'pickup',kind:'collect'},{id:'deliver',kind:'handoff'},
              {id:'return',kind:'dock-home'},{id:'debrief',kind:'talk-npc'}],
  reward:{credits:120,reputation:2}, failure:{baseCredits:0,reputation:-1},
  incidentDeckId:'normal-route', narrativeTag:'routine-medical'
}
```

Keep return-home/debrief an explicit phase for introductory contracts; later urgent missions may conclude elsewhere. Reward should be applied once using mission event key; don't grant credits at destination *and* again at dispatcher.

## Cargo and economy

- Ship cargo has finite volume/mass; rescues compete with cargo capacity only when fiction and game design justify it.
- At base, cargo terminal: take package -> transfer to ship hold (one meaningful interaction, not multiple button clicks per box).
- Pickups on flight / derelicts go to cargo or supplies; overflowing storage prompts **leave, swap, or stash on boarded ship**. Never silently delete cargo.
- Resource categories: hull repair kit, shield cell, boost cell, oxygen canister, fuel cell, spare parts, story key items, sellable salvage. Credits buy services and optional upgrades, not arbitrary story gates.
- Consumable use rules: cap at max; can't use zero inventory; clear feedback on amounts restored; emergency repair disabled when story-specific physics prohibits it and reason shown.
- Repair service at base repairs ship hull/shields for predictable costs. No deadlock: starter reserve or low-cost credit-free repair after a failed early run, or loaner ship.
- Economy tables externalized; economy doesn't reward infinite farming of a fixed spawn. Derelict caches are persisted/limited and replenishment rules explicit.

## Route planning

Player chooses destination on in-world nav chart; estimate travel distance, fuel/boost budget, threat band and optional relays. Points of interest can be hidden until scan. Routes can offer safe-but-long vs risky-but-fast; no obligation to enter every relay. Player can turn away, revisit stations, land, choose a different job. Initially implement bounded *sectors* connected by authored transitions; don't simulate infinite physical galaxy. Background environmental art sells scale; player agency is maintained.

## Deliver-and-return acceptance walkthrough

- [ ] Player starts physically walking in Anchor Station and can speak to Rhea.
- [ ] Accept standard delivery; objectives show pickup, delivery, return, debrief.
- [ ] Pick up cargo and equip in ship; mass and slot state shown.
- [ ] Board and launch; enter correct departure state and destination appears.
- [ ] Can navigate to remote dock; approach and manually complete docking, or retry nonfatal failure.
- [ ] Disembark top-down and perform explicit handoff; cargo transfers to recipient exactly once.
- [ ] Fly back to Anchor Station; landing triggers top-down hangar, *not* end screen.
- [ ] Return to Rhea for debrief; receive credits only once; relationship dialogue reacts to route events.
- [ ] Shop or repair is fully functional, save/reload preserves rewards and used cargo.
- [ ] If player aborts/fails/strands ship, provide recovery rules and updated contract outcomes; no softlock.

## Build tasks

**C1 Contract data / reducer:** deterministic offers, accept/abandon/complete, state invariants, event log.  
**C2 Home hub content:** rooms, NPC, dispatcher/repair/hangar interactions.  
**C3 Cargo:** item definitions, pickup, transfer, limits, UI.  
**C4 World graph and map:** waypoint/route selection, nav arrows, destinations, region transitions.  
**C5 Remote delivery:** docking/foot handoff then returning.  
**C6 Outcome screen:** debrief, payment, optional evidence/story trigger.

Each task has unit tests and one manual screenshot/video walkthrough. Don't implement a shop UI before storage/invariants work.
