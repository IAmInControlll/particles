// In-play DOM overlay: dialogue, objective, interact prompt, toast, choice,
// fade, the opening cards and a free-form HUD layer the modes draw into.
// Menus live in menu.js.
const $ = (id) => document.getElementById(id);

export const SPEAKERS = {
  RHEA: "Rhea, dispatch", TAVI: "Tavi, mechanic", LEN: "Len, hangar", VESS: "Vess, Delta Transfer",
  KITE: "Kite, ship", MAGS: "Mags", ORREN: "Orren", YOU: "You", SIGNAL: "Weak signal", LOG: "Personal log", COOK: "Bryn, galley",
};

export function createUI(input) {
  const dlg = $("dialog"), who = dlg.querySelector(".who"), line = dlg.querySelector(".line"), more = dlg.querySelector(".more");
  let queue = [];
  let cur = null, shown = 0, hold = 0, toastT = 0, choosing = null;

  // Two kinds of speech. Talk stops the player and waits for a key. Radio
  // plays over the action and moves on by itself.
  function say(lines, { radio = false, then } = {}) {
    if (!radio) {
      queue = queue.filter((l) => !l.radio);
      if (cur?.radio) cur = null;
    }
    lines.forEach(([s, text], i) => queue.push({ s, text, radio, then: i === lines.length - 1 ? then : null }));
    if (!lines.length) then?.();
    else if (!cur) next();
  }

  function next() {
    const done = cur;
    cur = queue.shift() || null;
    shown = hold = 0;
    dlg.classList.toggle("on", !!cur);
    if (cur) {
      dlg.dataset.who = cur.s;
      who.textContent = SPEAKERS[cur.s] || "";
      line.textContent = "";
      more.textContent = cur.radio ? "" : "Space";
    }
    done?.then?.();
  }

  function update(dt) {
    if (choosing) {
      const i = ["Digit1", "Digit2", "Digit3"].findIndex((c) => input.hit(c));
      if (i >= 0 && i < choosing.n) { const d = choosing.done; choosing = null; $("choice").classList.remove("on"); d(i); }
    }
    if (cur) {
      const full = cur.text.length;
      if (shown < full) {
        shown = Math.min(full, shown + dt * 70);
        line.textContent = cur.text.slice(0, Math.floor(shown));
      } else if (cur.radio && (hold += dt) > 1.1 + full * 0.028) { next(); return; }
      const skip = cur.radio ? input.hit("Enter") : input.hit("Space") || input.hit("KeyE") || input.hit("Enter") || input.hit("Mouse0");
      if (skip) {
        if (shown < full) { shown = full; line.textContent = cur.text; }
        else next();
      }
    }
    if (toastT > 0 && (toastT -= dt) <= 0) $("toast").classList.remove("on");
  }

  return {
    say,
    update,
    get talking() { return !!cur && !cur.radio; },
    get speaking() { return !!cur; },
    // whose mouth should be moving: a crew id while their line is being typed
    get speaker() { return cur && shown < cur.text.length ? cur.s.toLowerCase() : null; },
    get choosing() { return !!choosing; },
    hush() { queue = []; cur = null; choosing = null; dlg.classList.remove("on"); $("choice").classList.remove("on"); $("toast").classList.remove("on"); },
    choose(options) {
      const c = $("choice");
      c.replaceChildren(...options.map((o, i) => {
        const d = document.createElement("div"), b = document.createElement("b");
        b.textContent = i + 1;
        d.append(b, o);
        return d;
      }));
      c.classList.add("on");
      return new Promise((done) => (choosing = { n: options.length, done }));
    },
    objective(text) {
      const o = $("objective");
      o.textContent = text || "";
      o.classList.remove("new");
      void o.offsetWidth;
      if (text) o.classList.add("new");
    },
    prompt(text, key = "E") {
      const p = $("prompt");
      p.classList.toggle("on", !!text);
      if (!text) return;
      const b = document.createElement("b");
      b.textContent = key;
      p.replaceChildren(b, text);
    },
    reticle(on) { $("reticle").style.display = on ? "block" : "none"; },
    toast(text, secs = 3) {
      const t = $("toast");
      t.textContent = text;
      t.classList.add("on");
      toastT = secs;
    },
    fade(to, secs = 0.6) {
      const f = $("fade");
      f.style.transition = `opacity ${secs}s ease`;
      f.style.opacity = to;
      return new Promise((r) => setTimeout(r, secs * 1000));
    },
    // Opening cards. Any key or click moves on.
    async crawl(cards) {
      const c = $("crawl"), p = c.querySelector("p");
      c.style.display = "flex";
      for (const text of cards) {
        p.textContent = text;
        p.style.opacity = 1;
        await new Promise((r) => {
          const done = (e) => {
            if (e?.repeat) return;
            clearTimeout(timer);
            removeEventListener("keydown", done);
            removeEventListener("mousedown", done);
            r();
          };
          const timer = setTimeout(done, 2600 + text.length * 48);
          addEventListener("keydown", done);
          addEventListener("mousedown", done);
        });
        p.style.opacity = 0;
        await new Promise((r) => setTimeout(r, 450));
      }
      c.style.display = "none";
    },
    hud: $("hud"),
    clearHud() { $("hud").replaceChildren(); },
  };
}
