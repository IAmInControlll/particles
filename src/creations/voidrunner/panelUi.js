import { PANELS, check, total } from "./power.js";

// The breaker box, opened. Number keys flip loads, E throws the main.
const TELL = {
  over: "Over rating. It tripped before you let go of the handle.",
  under: "Under rating. The main won't latch without a full load.",
  keep: "Somebody taped one of those on. Leave it on.",
};

export function createPanelUi(ui, input, audio) {
  let open = null, el = null;
  const draw = (note = "") => {
    const p = open.panel, t = total(p, open.on);
    el.replaceChildren();
    const add = (tag, text, parent = el, cls = "") => { const n = document.createElement(tag); n.textContent = text; if (cls) n.className = cls; parent.append(n); return n; };
    add("h3", p.title);
    add("p", note || `Switch on loads that add up to exactly ${p.rating} amps.`);
    p.loads.forEach((l, i) => {
      const row = add("div", "", el, `sw${open.on[i] ? " on" : ""}`);
      add("b", i + 1, row);
      const name = add("span", l.name, row);
      if (l.note) add("em", l.note, name);
      add("u", `${l.amps} A`, row);
      add("i", "", row);
    });
    const sum = add("div", "", el, "sum");
    add("span", `${t} of ${p.rating} A`, sum);
    add("span", "E throws the main, Q steps back", sum);
  };
  return {
    get open() { return !!open; },
    show(id, { done, trip }) {
      const panel = PANELS[id];
      open = { panel, on: panel.loads.map((l) => !!l.keep), done, trip };
      el = document.createElement("div");
      el.className = "box";
      ui.hud.append(el);
      ui.prompt(null);
      ui.reticle(false);
      audio.sfx("switch");
      draw();
    },
    close() {
      if (!open) return;
      open = null;
      el.remove();
      ui.reticle(true);
    },
    update() {
      if (!open) return;
      for (let i = 0; i < open.panel.loads.length; i++) if (input.hit(`Digit${i + 1}`) || input.hit(`Numpad${i + 1}`)) { open.on[i] = !open.on[i]; audio.sfx("switch"); draw(); }
      if (input.hit("KeyQ")) { this.close(); return; }
      if (!input.hit("KeyE")) return;
      const r = check(open.panel, open.on);
      if (r === "ok") { const { done } = open; this.close(); done(); return; }
      audio.sfx("spark");
      open.trip(r);
      draw(TELL[r]);
    },
  };
}
