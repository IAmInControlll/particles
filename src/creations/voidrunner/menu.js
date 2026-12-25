import { DIFFICULTY, UPGRADES, nextCost, buy, invoice } from "./run.js";

// Full-screen menus: title, pause, options, controls, death, refit and the
// closing invoice. Each opener resolves with what the player picked.

const el = (tag, cls, ...kids) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  n.append(...kids.filter((k) => k !== null && k !== undefined));
  return n;
};

const KEYS = {
  "On foot": [["W A S D", "Walk"], ["Shift", "Run. It is loud"], ["C", "Crouch. It is quiet"], ["E", "Use, talk"], ["F", "Suit lamp"], ["Left mouse", "Shock charge, if you have one"]],
  "Flying": [["Mouse", "Steer"], ["W S", "Throttle"], ["A D", "Slide left and right"], ["Q E", "Roll"], ["Shift", "Boost"], ["Space", "Dodge"], ["Left mouse", "Guns"], ["Right mouse", "Missile, once locked"], ["F", "Dock or scan"]],
  "Any time": [["Esc or P", "Pause"], ["Enter", "Skip a radio line"], ["M", "Mute"]],
};

export function createMenu({ settings, onSettings }) {
  const root = document.getElementById("menu");
  let close = null;

  function show(cls, ...kids) {
    root.className = `on ${cls}`;
    root.replaceChildren(...kids);
    root.querySelector("button:not(:disabled)")?.focus({ preventScroll: true });
  }
  function hide() { root.className = ""; root.replaceChildren(); close = null; }
  const button = (label, fn, cls = "") => {
    const b = el("button", cls, label);
    b.onclick = fn;
    return b;
  };
  addEventListener("keydown", (e) => {
    if (!root.classList.contains("on")) return;
    if (e.code === "Escape" && close && !e.repeat) { close(); return; }
    if ((e.code !== "ArrowDown" && e.code !== "ArrowUp") || e.target.type === "range") return;
    const all = [...root.querySelectorAll("button:not(:disabled), input")];
    const i = all.indexOf(document.activeElement);
    all[(i + (e.code === "ArrowDown" ? 1 : -1) + all.length) % all.length]?.focus();
    e.preventDefault();
  });

  function controls() {
    return el("div", "keys", ...Object.entries(KEYS).map(([name, rows]) =>
      el("section", "", el("h3", "", name), ...rows.map(([k, what]) => el("p", "", el("b", "", k), what)))));
  }

  function options() {
    const slider = (label, key, min, max, step, fmt) => {
      const out = el("output", "", fmt(settings[key]));
      const i = el("input");
      Object.assign(i, { type: "range", min, max, step, value: settings[key] });
      i.oninput = () => { settings[key] = +i.value; out.textContent = fmt(settings[key]); onSettings(); };
      return el("label", "", el("span", "", label), i, out);
    };
    const pct = (v) => `${Math.round(v * 100)}%`;
    const inv = el("input");
    Object.assign(inv, { type: "checkbox", checked: settings.invertY });
    inv.onchange = () => { settings.invertY = inv.checked; onSettings(); };
    const diff = el("div", "pick");
    const drawDiff = () => diff.replaceChildren(...Object.entries(DIFFICULTY).map(([id, d]) => {
      const b = button(d.label, () => { settings.difficulty = id; onSettings(); drawDiff(); diff.querySelector(".sel").focus(); }, id === settings.difficulty ? "sel" : "");
      b.setAttribute("aria-pressed", id === settings.difficulty);
      return b;
    }), el("small", "", DIFFICULTY[settings.difficulty].note));
    drawDiff();
    return el("div", "options",
      el("label", "", el("span", "", "Difficulty"), diff),
      slider("Mouse speed", "sensitivity", 0.2, 3, 0.05, (v) => `${v.toFixed(2)}x`),
      el("label", "", el("span", "", "Invert vertical"), inv),
      slider("Volume", "volume", 0, 1, 0.05, pct),
      slider("Camera shake", "shake", 0, 1, 0.1, pct));
  }

  const sub = (title, body, back) => {
    show("side", el("h2", "", title), body, el("nav", "", button("Back", back)));
    close = back;
  };

  return {
    get open() { return root.classList.contains("on"); },
    title({ canContinue, again }) {
      return new Promise((done) => {
        const pick = (v) => () => { hide(); done(v); };
        const main = () => {
          close = null;
          show("side", el("h1", "", "Voidrunner"), el("p", "lede", "Chapter one: the Blackbird signal"),
            el("nav", "",
              canContinue ? button("Continue", pick("continue")) : null,
              button(again ? "Fly it again, same ship" : "New run", pick("new")),
              button("Options", () => sub("Options", options(), main)),
              button("Controls", () => sub("Controls", controls(), main))));
        };
        main();
      });
    },
    pause(objective) {
      return new Promise((done) => {
        const pick = (v) => () => { hide(); done(v); };
        const main = () => {
          show("side", el("h2", "", "Paused"), el("p", "lede", objective || ""),
            el("nav", "",
              button("Resume", pick("resume")),
              button("Restart from checkpoint", pick("retry")),
              button("Options", () => sub("Options", options(), main)),
              button("Controls", () => sub("Controls", controls(), main)),
              button("Quit to title", pick("quit"))));
          close = pick("resume");
        };
        main();
      });
    },
    death({ title, tip }) {
      return new Promise((done) => {
        const pick = (v) => () => { hide(); done(v); };
        show("side dead", el("h2", "", title), el("p", "lede", tip),
          el("nav", "", button("Try again", pick("retry")), button("Quit to title", pick("quit"))));
      });
    },
    refit(run) {
      return new Promise((done) => {
        const leave = () => { hide(); done(); };
        const draw = (focus) => {
          const rows = Object.entries(UPGRADES).map(([id, u]) => {
            const cost = nextCost(run, id), have = run.upgrades[id] || 0;
            const b = button(cost === null ? "Fitted" : `${cost}`, () => { if (buy(run, id)) draw(id); }, "buy");
            b.disabled = cost === null || cost > run.salvage;
            b.dataset.id = id;
            b.setAttribute("aria-label", cost === null ? `${u.name}, fitted` : `Fit ${u.name} for ${cost} salvage`);
            return el("tr", "", el("td", "", u.name), el("td", "", u.effect), el("td", "", `${have} of ${u.costs.length}`), el("td", "", b));
          });
          show("sheet", el("h2", "", "Refit"), el("p", "lede", `Salvage aboard: ${run.salvage}`),
            el("table", "", el("tbody", "", ...rows)), el("nav", "", button("Done", leave)));
          close = leave;
          if (focus) (root.querySelector(`[data-id="${focus}"]:not(:disabled)`) || root.querySelector("nav button")).focus();
          else root.querySelector("nav button").focus();
        };
        draw();
      });
    },
    invoice(run, flags) {
      return new Promise((done) => {
        const inv = invoice(run, flags);
        const cr = (n) => (n < 0 ? `(${-n})` : `${n}`);
        show("sheet invoice",
          el("header", "", el("strong", "", "Anchor Station Dispatch"), el("span", "", "Run sheet: Kestrel, pad 2")),
          el("table", "", el("tbody", "",
            ...inv.lines.map(([what, n]) => el("tr", "", el("td", "", what), el("td", "", cr(n)))),
            el("tr", "total", el("td", "", "Payable to courier"), el("td", "", `${cr(inv.total)} cr`)))),
          el("p", "small", `Time out ${inv.notes.time}. Guns ${inv.notes.accuracy}. Ships lost ${inv.notes.deaths}. Salvage kept ${run.salvage}.`),
          el("p", "note", flags.spared
            ? "Rhea has written on the back: he sent the file on. All of it, to everybody. Hale's name is on every board from here to Calder. Boats first. Then him."
            : "Rhea has written on the back: you did what you had to. Four of his crew are still out there, though, and now nobody can tell us where. Boats first."),
          el("div", "stamp", inv.stamp),
          el("nav", "", button("Back to title", () => { hide(); done(); })));
      });
    },
  };
}
