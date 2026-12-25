# 11 — Devin SWE-2 High Prompts

## Master orchestration prompt (give with this pack)

> You are implementing **Voidrunner**, a browser-based sci-fi adventure within `IAmInControlll/particles`. Study all documents under `ai-docs/plans/voidrunner-redesign/` (or this supplied pack). This project permits a **game-only fork of `src/engine/`** and later rework of that fork, but the shared `src/engine/` and other creations must remain unchanged. Execute ONLY the next approved PR slice from `10-pr-roadmap.md` in the current worktree. Read current repo HEAD, `AGENTS.md`, engine/creation docs and code first. Produce a detailed implementation plan, clarify ownership and interfaces, implement, add automated tests, execute browsers and capture real screenshots, report metrics and risks. Do not race ahead into later phases or create large unrelated rewrites. The non-negotiable first milestone is contract → flight → delivery → fly home → top-down debrief with save/reload; optional derelict boarding follows. Use original code/art; no unapproved new dependencies. Show exact changed files and tested commands.

## Prompt A — engine fork

> Implement PR-A01 and PR-A02 only. First inspect `src/pages/space.js`, `src/engine/*`, `src/creations/space/*`, the existing tests. Characterize behavior and capture current gameplay screenshots/perf. Duplicate required engine internals under a game-owned `src/creations/space/runtime/`, rewire only `space.html`'s game entry, preserve old space behavior including URL options and modes. Do not alter shared engine. Add reproducible smoke tests and demonstrate viewport and WebGL context handling. Report evidence and an ADR about whether a hybrid renderer would simplify future top-down/cockpit/ship scenes. STOP after this PR.

## Prompt B — courier & 2D foundation

> Implement only the next slice in PR-A03–A10, chosen from dependency graph and current HEAD. Focus on an interactive 2D Anchor Station and first medical delivery with physical pickup, loading, launch, optional relay nav, Delta docking, on-foot handoff, return home and dispatcher debrief. Maintain serializable authoritative inventory/credits/contract state; idempotent rewards and save. Build functional interactions, not decorative menus. Include clear pause/return-fallback; screenshot and E2E full route. STOP when scoped PR done.

## Prompt C — boardable ships and consumables

> Implement next task PR-A11–A13. Seeded radar contacts (`merchant/derelict/distress/hostile`) with stable instance ids, scanning and optional decision to approach. Start with a safe 3-room derelict. Player docks, disembarks into top-down interior, handles one atmospheric hazard, finds limited shield cell, hull repair kit or oxygen and returns to their ship. Inventory/cargo mass caps and health-vs-hull distinct, persistent looted flags, no repeat farming. Implement interaction and tests, no future game systems prematurely.

## Prompt D — playable intro & story hook

> Implement PR-A14: Voidrunner opens at home, not in space. Short skippable cold open, first contract and flight tutorial, first delivery/return, optional derelict distress fragment, reconstructed Blackbird signal at comms, next mission unlock. Introduce player/NPCs emotionally with reactive short dialogue. Avoid huge intro text, unexplained ring lore, unavoidable delays and mandatory optional salvage. Add returning-player skip and replay without save overwrites.

## Prompt E — mission modes and minigames

> Implement the next approved PR-A16–A22. Build reusable context minigame lifecycle, power routing affecting actual doors/turrets/life support, signal puzzle decoding meaningful intel, turret defence changing protected pod HP; top-down hazards/stealth and extraction state. Enforce idempotent event application, access/energy requirements, pause semantics, keyboard access, fallback routes and no puzzle busywork. Ship/world/mission state must remain coherent across mode transitions. Verify through automated full-world assertions.

## Prompt F — vertical slice

> Implement PR-A23 only after prior dependencies pass. Deliver complete Blackbird 'Forty Souls' slice: flight approach, docking, on-foot exploration, repair, dialogue, hazards, enemy/stealth, survivor escort, optional signal/power choice, turret/ship defence, extraction, hub aftermath. Mission can yield at least two meaningful tracked outcomes; avoid hidden irreversible mistakes. Full 15–25 minute target through playtesting, with real screenshot/video evidence and performance metrics. Don't build other campaign chapters.

## Prompt G — graphics pass

> Implement PR-A15 and later visual polish tasks on game-owned runtime only. Diagnose ring readability, flight speed cues, cockpit legibility, trajectory predictor, target/POI visuals, environment silhouettes, FX and audio. Keep 3 cockpit layouts, procedural particle identity, combat clarity. Match viewport baseline and measure p95 frametimes. Avoid making flashy visuals that hide mission objectives.

## Agent checklist to paste with EVERY prompt

> Report HEAD and current diff before edits. Keep code in your task's files when parallel agents operate. Don't claim tests unless executed. Save screenshot assets to local `shots/` and cite their paths in PR. Test full player action paths with real keyboard inputs, not only direct state injection. Avoid modifying `src/engine/`. If something contradicts this spec or engine implementation, write down why and choose the smallest testable correction. STOP after scoped PR, ready for code review.
