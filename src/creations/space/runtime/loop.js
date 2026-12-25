// loop.js - fixed-step game clock. Frame dt accumulates into fixed sim
// steps so gameplay is framerate-independent and replay-deterministic.
// Catch-up is clamped, and pause is explicit: a paused clock runs zero
// steps and drops its backlog, so unpausing never jumps. Tab hide pauses
// the sim; resuming is a player action (KeyP), not a blur side-effect.
export function createClock({ hz = 60, maxSteps = 8 } = {}) {
  const FIXED = 1 / hz;
  let acc = 0, paused = false;
  const clock = {
    FIXED,
    paused: () => paused,
    pause(v = true) { paused = v; acc = 0; },
    toggle() { clock.pause(!paused); },
    tick(dt, sim) {
      if (paused) return 0;
      acc += Math.min(0.25, Math.max(0, dt));
      let n = 0;
      while (acc >= FIXED && n < maxSteps) { sim(FIXED); acc -= FIXED; n++; }
      if (n === maxSteps) acc = 0;
      return n;
    },
  };
  addEventListener("visibilitychange", () => {
    if (document.hidden) clock.pause();
  });
  return clock;
}
