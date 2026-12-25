// DOM overlay: dialogue queue, objective line, interact prompt, toast,
// fade, crawl, end card and a free-form HUD layer modes draw into.
const $ = (id) => document.getElementById(id);

export const SPEAKERS = {
  RHEA: { name: "Rhea - Dispatch", color: "#ffb347" },
  TAVI: { name: "Tavi - Mechanic", color: "#7cf0a8" },
  LEN: { name: "Len - Hangar", color: "#b9c4ff" },
  VESS: { name: "Vess - Delta Transfer", color: "#ff9ad5" },
  KITE: { name: "KITE - Ship AI", color: "#6fe3ff" },
  MAGS: { name: "Mags - Blackbird Comms", color: "#ff7a5c" },
  ORREN: { name: "Orren - Gnaw", color: "#ff3b3b" },
  YOU: { name: "You", color: "#e8eef0" },
  SIGNAL: { name: "Unknown Signal", color: "#9aa7ab" },
};

export function createUI(input) {
  const dlg = $("dialog");
  const who = dlg.querySelector(".who");
  const line = dlg.querySelector(".line");
  const queue = [];
  let cur = null;
  let shown = 0;
  let toastT = 0;

  function say(lines, then) {
    for (const [s, text] of lines) queue.push({ s, text });
    if (then) {
      if (!queue.length) { then(); return; }
      queue[queue.length - 1].then = then;
    }
    if (!cur) next();
  }

  function next() {
    const done = cur;
    cur = queue.shift() || null;
    shown = 0;
    if (cur) {
      const sp = SPEAKERS[cur.s] || SPEAKERS.YOU;
      dlg.style.setProperty("--sc", sp.color);
      who.textContent = sp.name;
      line.textContent = "";
      dlg.classList.add("on");
    } else dlg.classList.remove("on");
    done?.then?.();
  }

  function update(dt) {
    if (cur) {
      const full = cur.text.length;
      if (shown < full) {
        shown = Math.min(full, shown + dt * 55);
        line.textContent = cur.text.slice(0, Math.floor(shown));
      }
      if (input.hit("Space") || input.hit("Enter")) {
        if (shown < full) { shown = full; line.textContent = cur.text; }
        else next();
      }
    }
    if (toastT > 0 && (toastT -= dt) <= 0) $("toast").classList.remove("on");
  }

  return {
    say,
    update,
    get talking() { return !!cur; },
    objective(text, kicker = "Objective") {
      const o = $("objective");
      o.querySelector(".k").textContent = text ? kicker : "";
      o.querySelector(".t").textContent = text || "";
      o.classList.remove("flash");
      void o.offsetWidth;
      if (text) o.classList.add("flash");
    },
    prompt(text, key = "E") {
      const p = $("prompt");
      if (!text) { p.classList.remove("on"); return; }
      p.innerHTML = `<b>${key}</b>${text}`;
      p.classList.add("on");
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
    async crawl(paragraphs) {
      const c = $("crawl");
      const p = c.querySelector("p");
      c.style.display = "flex";
      for (const text of paragraphs) {
        p.textContent = text;
        p.style.opacity = 1;
        // listen directly: the game loop clears input.hit every frame,
        // so polling it from here loses the race
        await new Promise((r) => {
          const done = () => {
            clearTimeout(timer);
            removeEventListener("keydown", onKey);
            removeEventListener("mousedown", done);
            r();
          };
          const onKey = (e) => { if (!e.repeat && (e.code === "Space" || e.code === "Enter")) done(); };
          const timer = setTimeout(done, 2500 + text.length * 45);
          addEventListener("keydown", onKey);
          addEventListener("mousedown", done);
        });
        p.style.opacity = 0;
        await new Promise((r) => setTimeout(r, 900));
      }
      c.style.display = "none";
    },
    endcard(html) {
      const e = $("endcard");
      e.innerHTML = html;
      e.style.display = "flex";
    },
    hud: $("hud"),
    clearHud() { $("hud").innerHTML = ""; },
  };
}
