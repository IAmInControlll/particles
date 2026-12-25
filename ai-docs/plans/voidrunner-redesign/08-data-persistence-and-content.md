# 08 — State, Saves, World Content, Balance, Authoring

## Authoritative game state

No HUD, puzzle or individual interior should keep its own authoritative currency, items or mission completion. Use a game-owned state service with events/commands and snapshots. Serializable versioned schema. Separate irreversible campaign facts from transient scene simulation, and rendering transient state from durable state.

```js
save = {
 version:1, slotId:'slot-1', updatedAt:0,
 rng:{worldSeed:123, encounterCounters:{}},
 campaign:{chapter:'prologue', storyFlags:{}, choices:{}, survivors:{}},
 player:{location:{scene:'anchor',spawn:'bunk'}, health:100, oxygen:100,
         inventory:{}, stats:{}},
 ships:{activeShipId:'kestrel', owned:{kestrel:{hull:3,shields:0,cargo:[],upgrades:[]}}},
 economy:{credits:0,reputation:0,claimedRewards:[]},
 contracts:{active:[],completed:[],failed:[],offers:[]},
 world:{locations:{},encounters:{},systems:{},lootedContainers:[]},
 mission:{id:'intro.delivery',stage:'accept',objectives:{},appliedEvents:[]}
};
```

Tune initial values after balancing. Use `localStorage` for small saves with size/error handling; IndexedDB for richer saves/content if needed. Store 2 or 3 manual slots and autosave checkpoints with explicit atomic transaction/backup semantics; no risky in-place updates if corruption occurs.

## Commands and invariants

- `transferCargo`: source owns item, target has capacity, source/destination scene valid. Atomic update.
- `buy`: vendor stock positive, credits enough, capacity, then deduct/add once.
- `useItem`: item positive, correct target/status, cap restoration, consume once.
- `missionEvent`: event id not previously applied and preconditions valid, then alter objective/reward.
- `board`: docking requirement and matching target instance, save world transform, set on-foot map and entry.
- `extract`: follower arrived at extraction, ship capacity and safe pod status satisfied, mark survivor only once.
- `save/load`: validate version and ranges, preserve durable NPC consequences and wreck loot states.

When a mission aborts, return to nearest safe dock/Anchor while applying authored fail conditions; explicit recovery cost/loaner if credits empty. No softlocking through exhausted oxygen/fuel or missing quest items.

## Encounter/content authoring

Separate reusable **templates** from persistent **instances**. Template id describes physical map/loot classes; encounter id identifies exactly one world ship. Example `salvage.smallFreighter` with seed, damage level, crew count, interior template, loot budget, hostility, persistent container flags. Content schema validated at start in debug mode: unique object ids, valid room connections, spawn points within walkable area, reachable required objective, available return airlock.

**Author critical missions, proceduralize nonessential encounters.** Randomized ship interiors within layout templates and conditions can create replayability. Do not procedurally randomize essential story NPC location into unreachable compartment.

## Balance targets — starting hypotheses, measure in playtests

- Intro: 5–9 minutes first time; experienced skip under 2 minutes to first launch.
- Routine round trip: 8–15 minutes; one optional encounter adds 2–8 minutes.
- Home hub meaningful actions: 1–3 minutes, never mandatory lengthy item sorting.
- Main mission: 15–25 minutes for vertical slice; varied later.
- Player should encounter an optional boardable contact within 2–3 routine jobs through guaranteed scripted first salvage.
- Credits after first delivery suffice for 1 meaningful choice (repair/consumable), not a giant upgrade.
- Resist grind: alternate rewards from contracts, salvage, survival; no one item infinitely respawnable.
- Difficulty changes enemy damage/vision, oxygen and puzzle help, not core story facts.

## NPC/story reaction data

Dialogues conditional on: job delivered, loot found, survivor rescued/lost, hub powered, core discovered, factions angered. Deduplicate repeated lines. Human story interaction rewards curiosity: messages, recorded logs, visual changes, new mission flags.

## Content checklist

- [ ] Map locations, sector distances, major station identities and route edges in one schema.
- [ ] 3 ships with clear stats and loadout constraints.
- [ ] Items with name, type, stack limit, mass, cost, value, effect and target.
- [ ] 8 job templates minimum but ship with 3 polished jobs in first slice.
- [ ] 8–10 encounter definitions but first slice only 2–3 well-tested variants.
- [ ] 1 six-room hub, 1 small destination office, 1 three-room derelict, 1 Blackbird engineering level in vertical slice.
- [ ] Dialogue scripts, mission transitions, outcomes and save migrations under source control.

## Verification

- [ ] Fuzz currency/inventory transfers incl zero/full/negative/out-of-range values.
- [ ] Save/load across all scenes (flight, hub, interior, puzzle, pause, debrief), with clear safe checkpoint behavior in nonserializable cinematic states.
- [ ] Old `space.best` arcade leaderboard preserved or migrated, not overwritten by campaign saves.
- [ ] Reload after looting derelict never duplicates loot; reload after debrief never pays twice.
- [ ] Save schema v0/garbled JSON gracefully errors and offers backup/recovery; never silent deletion.
- [ ] Deterministic mission/encounter spawn given save seed/state.
