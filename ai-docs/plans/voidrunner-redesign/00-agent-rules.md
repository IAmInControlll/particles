# 00 — SWE-2 High Agent Contract

## Objective

Implement a phased adventure redesign without destabilizing the rest of the Particles repo. You may replace Voidrunner's own runtime after building a safe copy; **do not modify `src/engine/` or its public API as shared by other creations**.

## Prior to each task

- [ ] Run `git status --short`, `git log -5 --oneline`; identify commit SHA and branch. Check for new user commits and rebase/merge carefully; no force push.
- [ ] Read `AGENTS.md`, `ai-docs/engine.md`, `ai-docs/creation-structure.md`, `src/pages/space.js`, relevant `src/creations/space/*` and current tasks. Treat repo docs as baseline; this pack explicitly supersedes the restriction **for game-owned duplicated engine code only**.
- [ ] Map gameplay ownership and existing tests, do not blindly introduce a second duplicate game loop.
- [ ] Write a short plan with file changes, assumptions, acceptance tests and rollback.
- [ ] Keep each PR conceptually cohesive. No broad cleanups unless essential.
- [ ] Preserve existing gameplay options via explicit migration strategy, including `?ship=...`, cockpit/chase view, debug/test probes where applicable.

## Engineering conventions

- Plain ES modules and static server unless architecture change specifically justified. No packages just for convenience.
- Prefer deterministic fixed-timestep gameplay and seeded random event generation. Rendering may interpolate.
- Do not rely on `setTimeout` for game simulation or story deadlines. Pausing and transitions must be explicit.
- Authoritative world state, not independent state hidden in each UI. Events/idempotent commands for state changes.
- Avoid hot-path allocations and `getImageData()` every frame. Pool particles/enemies/projectiles; cap dynamic contents.
- Separate world coordinates, camera transforms, UI pixels, collision proxies and gameplay state. State units explicitly.
- Protect against invalid/missing save data. Version schemas and migrations. Do not reset player progress on a cosmetic change.
- Story outcomes and mission objectives must be serializable and deterministic enough for automated testing.
- Accessible controls: remappable later; first ship keyboard works, top-down WASD + interact, clear prompt when switching modes; manage held-key state on transitions/blur.
- Provide skip/replay for long intro sequences; avoid unskippable dialogue and long animations.
- No external network dependency at runtime. Works offline after local assets have loaded, within browser storage constraints.
- Security: escape untrusted strings in UI; local save names are user input; don't write raw HTML from mutable names.

## Must NOT do

- [ ] Do not alter other particle creations to make this game work.
- [ ] Do not remove existing flight mechanics before replacement is playable and measured.
- [ ] Do not implement full 3D physics, an open galaxy, online multiplayer, NPC procedural language models or multiplayer economy in Phase 1.
- [ ] Do not build decorative UI where buttons have no effects.
- [ ] Do not claim a test passed unless executed; record exact command/output summary.
- [ ] Do not add randomized events that can strand a player without enough fuel, power or a route home.
- [ ] Do not claim production-ready by relying on static screenshots.

## Pull request report template

1. HEAD SHA and scope.
2. Gameplay/player-visible changes.
3. Architectural changes and changed-file list.
4. Tests run (exact commands, pass/fail, screenshot locations).
5. Manual scenarios walked through and outcomes.
6. Performance before/after in same viewport/device settings.
7. Known trade-offs/risks/regressions.
8. New plan checkboxes completed; explicitly defer unrelated work.
9. Merge recommendation based on evidence, not confidence language.

## Quality gates

**G1 Stability:** old `space.html` boots plus other creation pages.  
**G2 Determinism:** same input seed/story state => stable mission state and reward rolls.  
**G3 Integration:** entire contract accept → launch → travel → dock → handoff → return → debrief → save/reload.  
**G4 UX:** status, objective, interaction, route home and pause always visible or discoverable.  
**G5 Performance:** benchmark 15k desktop / 5k mobile particle baselines, 60fps goal on suitable desktop, graceful fallback and no runaway heap. Report measured actuals rather than fabricate guarantees.  
**G6 Isolation:** no tracked diffs under `src/engine/`; old creations pass smoke check.  
**G7 Failure:** losing a ship, failed docking, empty resources, invalid save, interrupted minigame and aborting mission all have defined recoveries.

## Early instrumentation

Expose a guarded dev-only `window.__voidrunner` or adapt `__space` for inspectable state, injectable fixed RNG seed, fast travel, scene teleport and scripted encounters. Ensure debug actions aren't accidentally accessible in production builds unless clearly gated by query parameter. Build smoke tests with repo tooling (`node tools/serve.js`, Playwright if available). Remove user-specific absolute Playwright executable paths from new verification scripts; resolve via environment or robust discovery.
