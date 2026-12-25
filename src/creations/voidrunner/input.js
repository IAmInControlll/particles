// Keyboard + mouse state. `down` is held keys by KeyboardEvent.code,
// `hit(code)` is true once per press (consumed on read), mouse deltas
// accumulate between frames and are cleared by `endFrame`.
export function createInput(canvas) {
  const down = new Set();
  const hits = new Set();
  const mouse = { dx: 0, dy: 0, left: false, right: false, clicked: false };
  let locked = false;
  let wantLock = false;

  addEventListener("keydown", (e) => {
    if (e.repeat) return;
    down.add(e.code);
    hits.add(e.code);
    if (["Space", "Tab", "ArrowUp", "ArrowDown"].includes(e.code)) e.preventDefault();
  });
  addEventListener("keyup", (e) => down.delete(e.code));
  addEventListener("blur", () => down.clear());
  addEventListener("mousemove", (e) => {
    if (!locked) return;
    mouse.dx += e.movementX;
    mouse.dy += e.movementY;
  });
  addEventListener("mousedown", (e) => {
    if (e.button === 0) { mouse.left = true; mouse.clicked = true; }
    if (e.button === 2) mouse.right = true;
    if (wantLock && !locked) canvas.requestPointerLock?.();
  });
  addEventListener("mouseup", (e) => {
    if (e.button === 0) mouse.left = false;
    if (e.button === 2) mouse.right = false;
  });
  addEventListener("contextmenu", (e) => e.preventDefault());
  document.addEventListener("pointerlockchange", () => {
    locked = document.pointerLockElement === canvas;
  });

  return {
    down,
    mouse,
    held: (code) => down.has(code),
    hit(code) {
      if (!hits.has(code)) return false;
      hits.delete(code);
      return true;
    },
    axis: (neg, pos) => (down.has(pos) ? 1 : 0) - (down.has(neg) ? 1 : 0),
    get locked() { return locked; },
    lock() {
      wantLock = true;
      if (!locked) canvas.requestPointerLock?.();
    },
    unlock() {
      wantLock = false;
      if (locked) document.exitPointerLock?.();
    },
    endFrame() {
      mouse.dx = 0;
      mouse.dy = 0;
      mouse.clicked = false;
      hits.clear();
    },
  };
}
