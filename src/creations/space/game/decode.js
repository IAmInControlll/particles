// decode.js - comms terminal minigame: a sweeping needle, hit Space in
// the marked band 3 times to pull a fragment. Esc aborts cleanly - no
// resource consumed either way. Decoded fragments persist as doc.intel.
// The band re-randomizes and narrows after each lock; the needle
// ping-pongs and quickens so later locks ask more of the player.
const NEED = 3;

const CSS = `
#decode{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:9;display:none;
width:460px;font:12px/1.6 ui-monospace,Consolas,monospace;color:#cfe0e3;
background:linear-gradient(180deg,rgba(9,16,24,.94),rgba(5,10,15,.96));
border:1px solid rgba(102,255,221,.3);border-radius:8px;overflow:hidden;
box-shadow:0 0 0 1px rgba(0,0,0,.5),0 18px 50px rgba(0,0,0,.6),0 0 26px rgba(102,255,221,.09);
backdrop-filter:blur(7px);animation:dc-in .18s ease-out}
#decode::before{content:"";position:absolute;inset:0;pointer-events:none;z-index:1;
background:repeating-linear-gradient(0deg,rgba(255,255,255,.025) 0 1px,transparent 1px 3px)}
@keyframes dc-in{from{opacity:0;transform:translate(-50%,-48%) scale(.985)}to{opacity:1;transform:translate(-50%,-50%) scale(1)}}
#decode .hd{display:flex;justify-content:space-between;align-items:baseline;padding:11px 16px 10px;
border-bottom:1px solid rgba(102,255,221,.22);background:linear-gradient(90deg,rgba(102,255,221,.09),transparent 65%)}
#decode .ttl{font-size:13px;letter-spacing:.24em;text-transform:uppercase;color:#6fd;text-shadow:0 0 12px rgba(102,255,221,.5)}
#decode .tag{font-size:10px;letter-spacing:.16em;text-transform:uppercase;color:#5f7a80}
#decode .msg{padding:9px 16px 8px;color:#8fb3a8;font-size:11px;letter-spacing:.1em}
#decode .trk{position:relative;height:34px;margin:2px 16px 0;
background:linear-gradient(180deg,#0b1420,#081018);border:1px solid rgba(102,255,221,.25);border-radius:4px;overflow:hidden}
#decode .trk::before{content:"";position:absolute;inset:0;
background:repeating-linear-gradient(90deg,rgba(120,160,170,.13) 0 1px,transparent 1px 10%)}
#decode .band{position:absolute;top:0;bottom:0;
border-left:1px solid rgba(102,255,221,.85);border-right:1px solid rgba(102,255,221,.85);
background:linear-gradient(90deg,rgba(102,255,221,.05),rgba(102,255,221,.22) 50%,rgba(102,255,221,.05));
box-shadow:inset 0 0 14px rgba(102,255,221,.15)}
#decode .pin{position:absolute;top:-2px;bottom:-2px;width:2px;margin-left:-1px;
background:#eafff8;box-shadow:0 0 8px #6fd,0 0 3px #fff}
#decode .fb{position:absolute;inset:0;opacity:0;pointer-events:none}
#decode .fb.ok{background:rgba(102,242,178,.3);animation:dc-fb .3s ease-out}
#decode .fb.no{background:rgba(255,90,60,.32);animation:dc-fb .3s ease-out}
@keyframes dc-fb{from{opacity:1}to{opacity:0}}
#decode .pips{display:flex;gap:6px;align-items:center;padding:9px 16px 3px}
#decode .pl{font-size:10px;letter-spacing:.18em;text-transform:uppercase;color:#5f7a80;margin-right:4px}
#decode .pip{width:16px;height:7px;border:1px solid rgba(102,255,221,.4);border-radius:2px}
#decode .pip.on{background:#6fd;box-shadow:0 0 8px rgba(102,255,221,.8)}
#decode .key{display:inline-block;min-width:13px;padding:0 5px;text-align:center;font-size:10px;font-weight:700;
color:#6fd;border:1px solid rgba(102,255,221,.4);border-radius:3px;background:rgba(102,255,221,.07)}
#decode .ft{padding:9px 16px 10px;border-top:1px solid rgba(102,255,221,.2);font-size:10px;
letter-spacing:.14em;text-transform:uppercase;color:#5f7a80}
#decode .ft .key{margin:0 2px}`;

export function createDecode(state, hud) {
  const st = document.createElement("style");
  st.textContent = CSS;
  document.head.appendChild(st);
  const el = document.createElement("div");
  el.id = "decode";
  el.innerHTML =
    `<div class="hd"><span class="ttl">Comms - Signal Decode</span><span class="tag">intercept</span></div>` +
    `<div class="msg" id="dc-msg">hold the needle inside the band</div>` +
    `<div class="trk"><div class="band" id="dc-band"></div>` +
    `<div class="pin" id="dc-pin"></div><div class="fb" id="dc-fb"></div></div>` +
    `<div class="pips" id="dc-hits"></div>` +
    `<div class="ft"><span class="key">Space</span> sample &nbsp; <span class="key">Esc</span> abort</div>`;
  document.body.appendChild(el);
  const pin = el.querySelector("#dc-pin"), band = el.querySelector("#dc-band");
  const fb = el.querySelector("#dc-fb"), hitsEl = el.querySelector("#dc-hits");
  const msgEl = el.querySelector("#dc-msg");

  let open = false, t0 = 0, hits = 0, lo = 0, hi = 0, raf = 0;
  // one-way sweep seconds; quickens as locks land
  const period = () => Math.max(1.1, 2.4 - hits * 0.4);
  const nx = () => {
    const ph = ((performance.now() - t0) / 1000 / period()) % 2;
    return ph < 1 ? ph : 2 - ph;
  };
  const rollBand = () => {
    const w = Math.max(0.09, 0.16 - hits * 0.025);
    lo = 0.08 + Math.random() * (0.84 - w);
    hi = lo + w;
    band.style.left = `${lo * 100}%`;
    band.style.width = `${w * 100}%`;
  };
  const pips = () => {
    hitsEl.innerHTML = `<span class="pl">locks</span>` +
      [0, 1, 2].map((i) => `<span class="pip${i < hits ? " on" : ""}"></span>`).join("");
  };
  const flash = (cls) => {
    fb.className = "fb";
    void fb.offsetWidth; // restart the flash animation
    fb.className = `fb ${cls}`;
  };

  const keyfn = (e) => {
    if (!open) return;
    if (e.code === "Escape") return finish(false);
    if (e.code !== "Space" || e.repeat) return;
    const x = nx();
    if (x >= lo && x <= hi) {
      hits++;
      flash("ok");
      pips();
      if (hits >= NEED) return finish(true);
      msgEl.textContent = `lock ${hits}/${NEED} - band shifted, keep sampling`;
      rollBand();
    } else {
      hits = Math.max(0, hits - 1);
      flash("no");
      pips();
      msgEl.textContent = "miss - signal drift, a lock was lost";
    }
  };

  const tick = () => {
    if (!open) return;
    pin.style.left = `${nx() * 100}%`;
    raf = requestAnimationFrame(tick);
  };

  const finish = (ok) => {
    open = false;
    cancelAnimationFrame(raf);
    removeEventListener("keydown", keyfn);
    el.style.display = "none";
    if (ok) {
      state.doc.intel++;
      state.set({}, "decode");
      hud.flash(`fragment decoded (${state.doc.intel} archived)`, 2.2);
    } else {
      hud.flash("decode aborted", 1);
    }
  };

  return {
    isOpen: () => open,
    open() {
      open = true; hits = 0; t0 = performance.now();
      rollBand();
      pips();
      msgEl.textContent = "hold the needle inside the band";
      el.style.display = "block";
      addEventListener("keydown", keyfn);
      raf = requestAnimationFrame(tick);
    },
    abort() { if (open) finish(false); },
  };
}
