// index.js - Voidrunner-owned runtime fork of src/engine/. The shared engine
// stays frozen; the game may reshape this copy (fixed-step clock, scenes,
// input contexts) without affecting other creations. Same public surface
// minus createDirector, which the game never used.
import * as core from "./core.js";
import { createField } from "./field.js";
import { createStreams } from "./rng.js";

export const PF = {
  ...core,
  get reduce() { return core.reduce; },
  createField,
  createStreams,
};

// console debugging convenience; probes in check.mjs read window.PF
window.PF = PF;
