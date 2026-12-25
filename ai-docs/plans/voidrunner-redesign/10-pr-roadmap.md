# 10 — Suggested PR Roadmap (Small, Reviewable, Ordered)

Use one PR per cohesive slice and don't spawn ten agents touching the same gameplay state. PR numbers below are logical labels, not GitHub PR numbers. Resolve dependencies before parallel implementation. SWE-2 High should implement/test each PR and stop for review; **do not build entire game in one pass**.

| ID | Scope | Depends | Demo / test gate |
|---|---|---|---|
| PR-A01 | Baseline probes, snapshots, game contract, perf harness | none | reproducible boot/camera/gate tests |
| PR-A02 | Isolate engine fork inside space runtime; preserve visuals | A01 | shared engine diff empty, old screens parity |
| PR-A03 | Game modes + input contexts + sim clock + transition harness | A02 | switch flight↔placeholder foot 50x w/o leaks |
| PR-A04 | Durable game state, transactions, IDs, save v1 | A03 | save migration/invariant fuzz |
| PR-A05 | Top-down character + room collision + camera/UI | A03 | playable 2D test area |
| PR-A06 | Anchor 6-room hub, dispatcher/hangar, dialogues | A04,A05 | walk NPC→hangar→NPC |
| PR-A07 | Cargo items, load/transfer, first contracts | A04,A06 | contract and capacity reducer tests |
| PR-A08 | Flight waypoint sectors/nav chart + UI | A02,A04 | routes & home return no mandatory rings |
| PR-A09 | Precision docking/undocking bridge | A03,A05,A08 | dock→foot→ship round-trip |
| PR-A10 | Delta outpost + delivery handoff + home debrief | A06–A09 | **end-to-end courier round trip** |
| PR-A11 | Encounter state machine + seeded ship contacts/scanner | A04,A08 | scan/ignore/discover/resolve tests |
| PR-A12 | 3-room derelict template, boarding, loot and items | A05,A09,A11 | optional wreck, no loot duping |
| PR-A13 | Ship repairs/shields/oxygen/shop & resource recovery | A04,A06,A12 | purchase/use/reload + no softlock |
| PR-A14 | Opening prologue cinematics + first story clue | A10–A13 | new player intro to hook; skip works |
| PR-A15 | Flight visuals: gates, cockpit, motion, target prediction | A02,A08 | before/after shots and perf |
| PR-A16 | Power routing puzzle + door/power state | A04,A05 | power real door and disabled turret |
| PR-A17 | Signal decoding puzzle + story flag | A04,A14 | decode false contact/intel |
| PR-A18 | Environmental hazards oxygen/fire/electricity | A05,A13 | hazard/repair alternative routes |
| PR-A19 | Turret defence scene + guard ship/pod damage | A03,A04,A16 | defence affects pod state |
| PR-A20 | On-foot enemy/LOS/stealth/combat | A05,A18 | playable boarder confrontation |
| PR-A21 | Survivor follow/rescue/extraction and home reactions | A05,A06,A18 | NPC moves to Anchor after rescue |
| PR-A22 | Mission director generic objectives and conditional dialogue | A04,A14 | missions data-driven, event idempotent |
| PR-A23 | Blackbird 'Forty Souls' full vertical slice | A16–A22 | 15–25 min tested mission, branching results |
| PR-A24 | Further encounter variants/merchants/traps | A12,A17,A20 | reroll safe + purchases persist |
| PR-A25 | Ship equipment specialization and upgrades | A13,A23 | 3 ships different choices, no mandatory one |
| PR-A26 | Rest of story missions and multiple endings | A23–A25 | stateful campaign and 4 outcomes |
| PR-A27 | UI/accessibility/perf/save hardening; arcade mode | all | full suite/soak tests/release checklist |

## Parallelization

- After A02, graphics benchmarking/UI mock work can be explored separately, but **don't merge competing engine or state architectures**.
- A05 top-down and A08 flight route map can run in different worktrees **after** A03/A04 contracts stabilize. Require interface agreement and integration PR.
- Story writing / authored dialogue/content can parallelize from A04 onward (content only; no competing director implementation).
- Minigames can be parallel once A16 result contract, shared state API, and UI/input boundaries are finalized. If using many worktrees/p-stack, give each agent exclusive file ownership; collision/scene/state core has a single owner.
- Keep PR-A10 courier round trip as the first actual shippable feature milestone, not merely A03 'engine has modes'.

## Merge checkpoints

**M0:** engine fork stable with no shared regressions (A01–A04).  
**M1:** working routine delivery + home/debrief (A05–A10).  
**M2:** optional random ship boarding and useful loot (A11–A13).  
**M3:** compelling intro, nav visual polish and story hook (A14–A15).  
**M4:** minigames plus hazard/combat/rescue systems (A16–A22).  
**M5:** vertical slice and expanded campaign (A23–A27).

## Definition of done for each PR

Runnable, tested, visuals captured, no unrelated changes, persistence rules defined, controls documented, all prerequisites checked, plan ticked, own files reconciled with latest `main`, benchmark changes noted. If missing evidence, PR isn't done. Multiple agents should not simultaneously rewrite `src/creations/space/index.js`.
