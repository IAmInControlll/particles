// modes.js - the scene table. Each scene names its input context; the
// game stores the active scene in run.phase and each fixed step re-syncs
// the input context from it. A05+ scenes (hub, interior, minigame,
// cutscene, menu) register here when they land.
export const SCENES = {
  pick: { input: "menu" },
  race: { input: "flight" },
  fight: { input: "flight" },
  dock: { input: "dock" },
  over: { input: "menu" },
  interior: { input: "foot" },
};

export const CONTEXTS = {
  flight: new Set([
    "KeyW", "KeyA", "KeyS", "KeyD", "KeyR", "KeyF", "KeyQ", "KeyE",
    "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space",
    "ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight",
  ]),
  menu: new Set(["Space", "Enter"]),
  dock: new Set(["Space", "Enter"]),
  foot: new Set(["KeyW", "KeyA", "KeyS", "KeyD", "KeyE", "ShiftLeft", "ShiftRight", "Space"]),
};

export const inputCtx = (phase) => (SCENES[phase] || {}).input || "flight";
