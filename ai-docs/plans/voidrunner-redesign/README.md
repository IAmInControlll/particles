# VOIDRUNNER — Devin SWE-2 High Implementation Pack

**Status:** Design and implementation specification; not code already implemented.  
**Repository:** `IAmInControlll/particles`, target `main` (reconfirm HEAD before work).  
**Scope:** A substantial evolution of existing Voidrunner, **not** a fresh unrelated game.  
**Engine policy:** **Duplicate the particle engine for Voidrunner** and allow a game-specific redesign. Never mutate the engine used by other creations.  
**Agent:** Devin SWE-2 High.  
**Workflow:** one phase/subphase per small, independently testable PR, not one enormous agent run.

## North star

A courier starts a routine job from a small lived-in orbital base: accept a contract, load cargo, launch, travel through the Drift, deliver or retrieve goods, scavenge optional ships, return home, walk around a top-down base, get paid, equip upgrades, talk to people, and accept another job. A seemingly minor retrieval uncovers the Blackbird distress signal and draws the courier into a rescue conspiracy. Flight is the connective tissue; docking, boarding, dangerous on-foot exploration, repairs, signal work, rescue, turret defence and combat turn flights into adventures. Not every mission needs every mode.

**The critical early design:** begin with the *normal courier loop* and let the player become attached to the home hub and its people **before** the Blackbird plot begins.

## Read order and executable phases

| Order | Document | Main outcome | Dependency |
|---|---|---|---|
| 00 | [00-agent-rules.md](00-agent-rules.md) | Execution contract, evidence, quality and integration gates | none |
| 01 | [01-current-state-and-engine.md](01-current-state-and-engine.md) | Audit + isolated engine fork + benchmarks | 00 |
| 02 | [02-vision-and-core-loop.md](02-vision-and-core-loop.md) | Courier economy and interaction systems | 01 |
| 03 | [03-story-intro-and-campaign.md](03-story-intro-and-campaign.md) | Playable intro and coherent campaign | 02 |
| 04 | [04-gameplay-flight-and-encounters.md](04-gameplay-flight-and-encounters.md) | Better flight, travel, random ships, boarding and cargo | 01,02 |
| 05 | [05-topdown-hub-and-boarding.md](05-topdown-hub-and-boarding.md) | Persistent 2D home base and dangerous interiors | 01,02 |
| 06 | [06-minigames-and-missions.md](06-minigames-and-missions.md) | Systems that affect one another; mission director | 03,05 |
| 07 | [07-visual-audio-and-ux.md](07-visual-audio-and-ux.md) | Cinematic presentation, cockpit, HUD, top-down polish | 01–06 |
| 08 | [08-data-persistence-and-content.md](08-data-persistence-and-content.md) | Saves, authored content, economy and balance | 02–06 |
| 09 | [09-test-performance-and-release.md](09-test-performance-and-release.md) | Automated and playable verification, release criteria | all |
| 10 | [10-pr-roadmap.md](10-pr-roadmap.md) | Small PR sequencing and milestones | all |
| 11 | [11-agent-prompts.md](11-agent-prompts.md) | Copy-paste prompts for isolated SWE-2 tasks | all |
| 12 | [12-content-bible.md](12-content-bible.md) | Spaces, NPCs, contracts, events, example playable mission | 02,03 |

## Non-negotiable player journey for the first vertical slice

1. Launch game; opening cinematic, controls tutorial in-context, optional skip/replay.
2. Spawn **on foot** inside a small top-down courier outpost, *not* flying immediately.
3. Interact with dispatcher, see available contracts, take a routine delivery job.
4. Walk to cargo bay; load a package (capacity and mass visibly matter); go to hangar and board the ship.
5. Launch into persistent-seeming space sector; use nav guidance and a few optional relay rings (not an endless corridor obligation).
6. Complete delivery at a remote facility by docking, **exiting ship**, and meeting NPC / activating handoff terminal.
7. Optional signal/contact reveals a boardable derelict with medical supplies or shield-cell salvage. Board, explore a small interior; manage oxygen/hazard; loot a cache and return to ship. Scavenge only within cargo/salvage limits.
8. Fly home; ship docks; return to top-down base; walk to dispatcher, report job, receive credits and a human reaction; visit repair/shop terminal and save.
9. A strange recovered transmitter fragment leads to the first Blackbird story lead, serving as act-one cliffhanger. Later missions expand rescue, hostile boarding, turrets, and choice.

**This round trip is the proof of fun.** Do not build five campaign missions before this is enjoyable.

## Architecture direction

- Keep `space.html` as the public game URL unless there is a strong compatibility reason to change; don't change unrelated pages.
- Fork core engine files to a self-contained `src/creations/space/runtime/` (or similarly named game-owned folder). The game-specific fork can change freely, while shared `src/engine/` remains untouched.
- After characterization tests, consider replacing the fork's rendering, collision and physics with a hybrid (WebGL sprites/meshes + Canvas2D/DOM UI). **A duplicate is a safe starting point, not a requirement to preserve old engine internals forever.**
- Support game scenes (`hub`, `flight`, `docked`, `interior`, `minigame`, `cutscene`, `menu`) and shared authoritative state. Lazy allocate expensive scene resources.
- Space game modules may only import the game-owned runtime, never shared engine internals. Everything else in the repo keeps current imports.
- No third-party assets/licenses/dependencies without explicit audit and reasoned decision; prefer procedural art or original work.

## Completion criteria

- One end-to-end courier run works with zero console errors and explicit save/reload.
- Returning to hub is interactive gameplay, not a menu disguised as a location.
- Optional ships are discoverable by sensors, have distinct encounter states, and permit safe/hostile/dangerous boarding where appropriate.
- Consumables genuinely change ship/astronaut state, are capped, and persist.
- Blackbird mission begins organically through courier work, with stakes expressed by play, not just radio monologues.
- Top-down includes exploration, dialogue, rescue, hazards, stealth **and** combat across the campaign; first slice uses a subset.
- The fixed engine for other pages is unchanged; all existing pages remain functional.
- Tests, benchmarks, screenshots, manual walkthrough and migration notes accompany each PR.

## Usage with Devin

Give Devin [00-agent-rules.md](00-agent-rules.md), [01-current-state-and-engine.md](01-current-state-and-engine.md), and **one target task document/PR slice**, not the whole project as a single command. It must refresh repository state, read `AGENTS.md` and relevant repo docs, plan affected files, implement, run tests and report changed files / tests / remaining risks. This pack is a specification, not permission to circumvent existing user approval workflows.
