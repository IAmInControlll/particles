# 07 — Visual, Audio, UX, Intro Presentation

## Art identity

Stylized low-light sci-fi with particle-light stars, strong silhouettes and restrained neon UI. **Do not rewrite art direction into generic bright arcadey 3D**. Distinctive regions: Outer Drift cobalt/violet and sparse haze; wreck graveyard cool metal/amber emergency lights; Gnaw lanes rusty red/orange; Blackbird dark graphite/cyan damaged hull; Core energetic violet/white. Cohesion between first-person flight and top-down scenes through colour, symbols, radio portraits and equipment design.

## Flight viewport

- Keep cockpit structural variants `frames.js` silhouettes, improve shading, surface separation, recessed screens, lighting and legibility.
- Active gate must be dominant game target: continuous-looking ring/body plus particles, high-contrast silhouette at distance, clear alignment and pass/miss/clip FX. Gate variants distinguish plain, drift violet, boost amber, spin red-guarded.
- Ship nose trajectory prediction not just aiming orientation: projected crossing/lead target. Marker must clarify 'where you're going'.
- Add speed layers at cruise: parallax dust, subtle streaking, camera spring, engine audio; boost stronger not blinding.
- Cohesive world scale: carrier/derelict silhouettes visible well before docking; local backdrop/nebula direction tied to sector and not randomly jumping.
- Combat readable pips, incoming fire direction, damage location and hit confirmation; avoid dust making active threats invisible.
- Dynamic cockpit layout: navigation emphasis during courier tasks, threat warnings in combat, rescue/cargo state on demand. Text legible at 1280×720 and 1920×1080; test portrait fallback.

## 2D look

Top-down environments: hand-authored tiles and sprites or programmatic painter. Strong occlusion/wall depth, normal vs emergency lighting, lit doors, ambient machinery, limited cone flashlight, sparks/steam/smoke with perf cap. Astronaut direction/animation states idle/walk/run/aim/carry/repair/hit; simple readable enemy silhouettes and danger cues. Player always distinguishable from floor. Map UI labeled rooms. Avoid requiring pixel-perfect copyrighted sprite references.

## Home base emotional design

Anchor should feel safer than the Drift: warmer lighting, music theme, NPC chatter, subtle decoration like delivery manifest board, repair tools, cups and potted plant, visible prior rescued crew. Repeat visits change one or two details, not whole layout. Contract acceptance and return-debrief should have rewarding audio and short NPC line that acknowledges mission outcome.

## Cinematics

Intro starts top-down at home (brief cosmic cold open), then launch in cockpit, first flight, deliver, optional investigate, return home, reconstructed Blackbird distress hook. Motion typography/title maybe 2–3 seconds, immediate skip. Blackbird story cinematics use existing `cutscene.js` as foundation: camera orbit, ship/objects, radio portraits. Avoid repetitive long cutscene after every delivery. Player agency restored quickly.

## Audio

Retain `audio.js`, `music.js` capabilities where helpful; reuse procedural synth with themed cues. Flight hum by thrust/speed, boost roar, nearby hull scrape, clean delivery confirmation, relay chime, turret mechanical report, radio squelch, top-down footsteps/alarms, oxygen heartbeat, smoke/fires, quiet atmosphere. Sound mixing priorities/ducking: VO/subtitles audible/readable and no high-pitched persistent alarms. Separate sliders music/SFX/UI, mute M; pause focus. All vital info visible without audio.

## UI surfaces

- Title: Continue, New Campaign, Endless Flight, Mission Archive, Options, Credits. Missing modes disabled with explanation until implemented; no fake buttons.
- Objective tracker with mission name, active next action, range and optional goals; not a list filling all screen.
- Nav map with location icons, route hazards/distance, fuel estimate if used, side routes and nearby contacts. Contacts appear only after scanning.
- Cargo manifest with mass/capacity, destination, condition and one-click transfer; controller/keyboard navigable.
- 2D HUD: health, O2, inventory, current objective, interact prompt; hide flight HUD while on foot.
- Dialogue: speaker portrait/name/short subtitles, skip and backlog, no forced long reading during fights.
- Minigame panels: clear objective + instructions + result, high contrast, non-colour-only clues, accessible input.
- Settings: text scale, reduce flash/shake, reduced motion, colour contrast, assist docking, difficulty, subtitles, volume.
- Bad outcomes: actionable messages ('Cargo hold full: leave X or return to merchant') instead of generic failure.

## Visual performance plan

- Render passes budgeted separately: sky/world/particles, cockpit canvas, 2D tile/sprite, UI. Avoid a second particle engine constantly running under interiors.
- DPR clamp, quality tiers, cull offscreen objects, pooled FX, texture atlas or reusable canvas sprites, update-only dirty static geometry.
- Screenshots at desktop low/med/high and 360×800 to catch occlusion; metrics p50/p95 frame time, GPU/CPU details if possible.
- Compare screenshots against baseline for rings, cockpit and chase, verify readability from actual players at normal screen sizes.

## Acceptance

- [ ] At normal play speeds sense of movement obvious, current objective identifiable within one second.
- [ ] Active relay, derelict, friendly vs enemy contact visually unambiguous.
- [ ] UI never conflicts with cockpit pad or blocks docking reticle.
- [ ] Top-down important interactables noticeable while the environment remains atmospheric.
- [ ] All critical warnings have text/icon/audio-independent equivalent.
- [ ] Base visually evolves from campaign state and still reads as same location.
