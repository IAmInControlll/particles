# Voidrunner 3D: The Blackbird Signal

A new, separate build of Voidrunner in real 3D (three.js r170, vendored at
`vendor/three/`, loaded through an import map). The particle original
(`space.html`, `src/creations/space/`) stays untouched.

Entry: `voidrunner.html` -> `src/pages/voidrunner.js` -> `src/creations/voidrunner/`.

## Why the original looks flat, and what replaces it

The original draws everything, including hulls, rooms and people, as
additive point sprites in one 2D-ish field. There are no surfaces, so no
lighting, shading, occlusion, shadows or reflections, and every object
has the same texture: dots. The reference pieces (Abyssal Garden,
Afterglow City, Synthwave City) get their look from:

- real geometry with lit, physically based materials and an environment
  map for reflections;
- HDR rendering with ACES tone mapping and bloom, so emissive strips,
  screens, engines and suns glow while surfaces stay solid;
- atmosphere: fog or haze, volumetric-looking light shafts, dust motes;
- a few strong light sources with colour contrast (warm vs cool), not
  even ambient light;
- procedural detail (panel seams, lit windows, signage) instead of flat colour.

Particles stay for what they are good at: sparks, exhaust, explosions,
dust and motes (`fx.js`).

## Story (Chapter One)

All plot lives in `story.js` as a beat table. Modes emit events; the
story decides. Beats in order:

| beat | mode | objective | advances on |
|---|---|---|---|
| wake | station (bunk) | Report to Rhea at Dispatch | `talk:rhea` |
| crate | station | Collect crate MED-07 from the Cargo Bay | `use:crate` |
| board | station (hangar) | Board the Kestrel on Pad 2 | `use:ship` |
| toDelta | flight (anchor) | Fly to Delta Transfer | `dock:delta` |
| signal | flight (delta) | Investigate the signal in the Graveyard | `dock:blackbird` |
| power | derelict (airlock) | Restore power: both breakers | `use:breakerA` + `use:breakerB` |
| mags | derelict | Find the survivor in the Medbay | `talk:mags` |
| recorder | derelict | Pull the flight recorder on the bridge | `use:recorder` |
| escape | derelict | Get back to the airlock | `use:airlock` |
| ambush | flight (blackbird) | Survive the Gnaw ambush | `kill:raiders` |
| home | flight | Return to Anchor Station | `dock:anchor` |
| debrief | station (hangar) | Bring Mags to Rhea | `talk:rhea` |
| end | end card | | |

Optional ambient events (answered from `AMBIENT` in `story.js`):
`talk:tavi`, `talk:len`, `talk:cook`, `use:window`, `use:locker`, `use:log`.

## Mode contract

`index.js` lazily imports a mode and calls its factory with `ctx`:

```js
ctx = { THREE, renderer, input, ui, story, audio, game }
export function createX(ctx) -> {
  scene, camera,                 // what the composer renders
  look: { bloom: [strength, radius, threshold], exposure },
  enter(spawn),                  // place the player; spawn names per mode below
  exit(),                        // release anything per-visit (HUD, sounds)
  update(dt),
  onBeat(beat, id),              // beat changed while in this mode (also after enter)
}
```

- `story.beat.target` names what the mode should mark (an id the mode owns).
- `story.flags` holds plot facts (`crate`, `breakerA`, `breakerB`, `mags`, `recorder`).
- `story.emit(ev)` returns true when the plot consumed it.
- `ui.say(lines, then?)`, `ui.talking`, `ui.prompt(text, key)`, `ui.toast(text)`,
  `ui.objective(text)`, `ui.reticle(on)`, `ui.hud` (a fixed full-screen div modes may fill; cleared on mode switch).
- `input.held(code)`, `input.hit(code)`, `input.axis(neg, pos)`, `input.mouse.{dx,dy,left,clicked}`, `input.lock()`.
- `audio.sfx(name)`, `audio.set(param, value)`, `audio.mode(name)`.

Spawns: station `bunk`, `hangar`; flight `anchor`, `delta`, `blackbird`; derelict `airlock`.

Shared helpers (core, do not edit from a level; ask instead):
`kit.js` (canvas textures, panel textures, signs, glow sprites, light
strips, light cones, environment map, crew figures, objective marker),
`fx.js` (GPU particle pool, motes), `walker.js` (first-person controller
with XZ box collision and interactables).

## Verify

```
node tools/serve.js
node src/creations/voidrunner/check.mjs            # every beat + full event chain
node src/creations/voidrunner/check.mjs power mags # just these beats
```

Screenshots land in `shots/voidrunner/`. Zero console errors is required.
