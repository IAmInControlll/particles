# Voidrunner 3D: from demo to game

Goal: Chapter One is 20-30 tense, fair minutes. You can lose, retry fast, and
get better. It should look and read as if somebody specific made it.

## Approaches considered

- **Deepen Chapter One (chosen).** Reuse the sets, ships and plot; add stakes,
  verbs and pacing. The courier loop needs fun flying and fighting anyway.
- Courier sandbox first: more hours, but built on combat that isn't fun yet.
- More chapters on today's systems: more of the same walking and pressing E.

## Non-goals

Multiplayer, touch, gamepad, Chapter Two, changes to `src/engine/` or `space.html`.

## Look and voice (the anti-slop rules)

- The idea is **freight paperwork**: flat labels, manifests, stamps. The ending is
  an invoice. Not neon sci-fi.
- One UI face (Bahnschrift, DIN fallbacks). Sentence case. No wide tracking, no glow.
- Bone white, ink, safety orange. Red only means danger.
- Combat gauges sit round the crosshair, where the eyes are.
- Walls are designed modules (kick plate, wainscot, rail, panel, vent), aligned to
  the world. Never random rectangles.
- Dialogue is specific and short. No prophecy, no "nobody asks a courier to be a hero".

## Rules

| System | Rule |
|---|---|
| Death | Hull, suit or air at zero ends the attempt. Retry restarts the beat from its checkpoint |
| Pause | Esc, P or losing focus. Options: sensitivity, invert, volume, shake, difficulty |
| Flight | W/S throttle, A/D strafe, Q/E roll, Shift boost, Space dodge (brief immunity), LMB guns with heat, RMB lock-on missile, F dock/scan |
| Defence | Shield recharges after 4 s without a hit; hull only from repair drops |
| Enemies | Jackal circles; Lancer telegraphs a beam that rocks block; Mule is armoured in front and fires rockets you can shoot |
| Boss | Orren's *Tithe*, built from the section Hale cut loose: four turrets, then the reactor |
| Choice | Orren disabled: give him the recording, or finish him. Changes the debrief and invoice |
| Wreck | Air runs out. Racks refill it once. Crew deck is in vacuum but holds loot. Steam in engineering |
| Breakers | Load puzzle: hit the exact amperage; some loads must stay on. One solution each |
| Cutter | Drone that sees lamps and hears running. Crouch, go dark, or stun it |
| Escape | After the recorder, release the clamp in cargo and get back in 60 s (48 s on hard) |
| Refit | Salvage buys upgrades at Delta, at the airlock and from Tavi. Kept for a second run |

## Look

Interiors follow Alien: Isolation: ribs every bay, sloped coves, padded and
service panels, chamfered door collars, pipes under a low ceiling. People,
props and spacecraft are real third-party models, see
`assets/voidrunner/README.md`.

## Files

`bulkhead.js` ship architecture · `models.js` assets and surfaces ·

`run.js` save, settings, upgrades, invoice (pure) · `power.js` puzzle (pure) ·
`nav.js` wreck pathfinding (pure) · `menu.js` title, pause, options, death, refit,
invoice · `combat.js` weapons, enemies, boss, mines, pickups · `flightHud.js` ·
`cutter.js` drone · `panelUi.js` breaker overlay. Existing files keep their jobs.

## Tasks

- [x] 1 Pure rules with `node --test`
- [x] 2 Shell: input, UI, menus, pause, fail and retry, story
- [x] 3 Flight, combat, boss
- [x] 4 Wreck: air, puzzle, steam, cutter, escape
- [x] 5 Art: textures, figures, glare
- [x] 6 Play checks with real input, balance, screenshots

## Review focus

Corrupt save; Esc then instant resume (browser refuses pointer lock); dying while a
line plays; tab hidden mid-fight; retry twice in a row.
