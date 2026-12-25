// input.js - context-keyed input. The active scene names a keymap;
// switching contexts and window blur clear held keys so nothing sticks
// across a transition. One-shot presses go to the `on` edge hook.
export function createInput(keymaps) {
  const keys = Object.create(null);
  let ctx = "flight";
  const input = {
    keys,
    ctx: () => ctx,
    set(c) {
      if (!keymaps[c]) c = "flight";
      // keep a key held when the new ctx uses it too - W in flight and on
      // foot shouldn't need a re-press after a scene change
      if (c !== ctx) {
        for (const k in keys) keys[k] = keys[k] && keymaps[c].has(k);
        ctx = c;
      }
    },
    clear() { for (const k in keys) keys[k] = false; },
    on: null, // (code, event) -> void, fires on keydown edges and repeats
  };
  addEventListener("keydown", (e) => {
    if (/INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
    const map = keymaps[ctx];
    if (map && map.has(e.code)) e.preventDefault();
    keys[e.code] = true;
    input.on && input.on(e.code, e);
  });
  addEventListener("keyup", (e) => (keys[e.code] = false));
  addEventListener("blur", () => input.clear());
  return input;
}
