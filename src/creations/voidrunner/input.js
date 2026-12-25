// Keyboard + mouse state. `held(code)` is a key that is down, `hit(code)`
// is true once per press (consumed on read; mouse buttons are "Mouse0" and
// "Mouse2"). Mouse deltas accumulate between frames, already scaled by the
// player's sensitivity and inversion; `endFrame` clears them.
export function createInput(canvas) {
  const down = new Set();
  const hits = new Set();
  const mouse = { dx: 0, dy: 0 };
  let sens = 1, flip = 1;
  let locked = false;
  let wantLock = false;
  const input = {
    // false while a menu is up, so buttons and sliders keep their own keys
    active: false,
    mouse,
    onUnlock: null,
    held: (code) => down.has(code),
    hit: (code) => hits.delete(code),
    axis: (neg, pos) => (down.has(pos) ? 1 : 0) - (down.has(neg) ? 1 : 0),
    get locked() { return locked; },
    tune({ sensitivity, invertY }) { sens = sensitivity; flip = invertY ? -1 : 1; },
    // Browsers refuse a new lock for about a second after Esc. The next click
    // in the canvas asks again, so a refusal is never fatal.
    lock() {
      wantLock = true;
      if (!locked) Promise.resolve(canvas.requestPointerLock?.()).catch(() => {});
    },
    unlock() {
      wantLock = false;
      if (locked) document.exitPointerLock?.();
    },
    clear() { down.clear(); hits.clear(); mouse.dx = mouse.dy = 0; },
    endFrame() { mouse.dx = mouse.dy = 0; hits.clear(); },
  };

  addEventListener("keydown", (e) => {
    if (!input.active || e.repeat) return;
    down.add(e.code);
    hits.add(e.code);
    if (["Space", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Slash", "Quote"].includes(e.code)) e.preventDefault();
  });
  addEventListener("keyup", (e) => down.delete(e.code));
  addEventListener("blur", () => input.clear());
  addEventListener("mousemove", (e) => {
    if (!locked || !input.active) return;
    mouse.dx += e.movementX * sens;
    mouse.dy += e.movementY * sens * flip;
  });
  addEventListener("mousedown", (e) => {
    if (!input.active) return;
    if (wantLock && !locked) { input.lock(); return; }
    down.add(`Mouse${e.button}`);
    hits.add(`Mouse${e.button}`);
  });
  addEventListener("mouseup", (e) => down.delete(`Mouse${e.button}`));
  addEventListener("contextmenu", (e) => e.preventDefault());
  document.addEventListener("pointerlockchange", () => {
    const was = locked;
    locked = document.pointerLockElement === canvas;
    if (was && !locked && wantLock) input.onUnlock?.();
  });
  return input;
}
