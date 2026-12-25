// shop.js - Tavi's workshop counter. Hull repair and shield cells for
// credits; cells are consumables stocked in the hold and spent at flight
// start. Purchases validate funds and stock, and pay out exactly once.
const CSS = `
#shop{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:9;display:none;
min-width:400px;max-width:520px;font:12px/1.6 ui-monospace,Consolas,monospace;color:#cfe0e3;
background:linear-gradient(180deg,rgba(10,18,24,.94),rgba(5,10,15,.96));
border:1px solid rgba(102,242,178,.32);border-radius:8px;overflow:hidden;
box-shadow:0 0 0 1px rgba(0,0,0,.5),0 18px 50px rgba(0,0,0,.6),0 0 26px rgba(102,242,178,.09);
backdrop-filter:blur(7px);animation:sh-in .18s ease-out}
#shop::before{content:"";position:absolute;inset:0;pointer-events:none;z-index:1;
background:repeating-linear-gradient(0deg,rgba(255,255,255,.025) 0 1px,transparent 1px 3px)}
#shop::after{content:"";position:absolute;left:0;right:0;top:-40%;height:30%;pointer-events:none;
background:linear-gradient(180deg,transparent,rgba(102,242,178,.05),transparent);animation:sh-scan 8s linear infinite}
@keyframes sh-in{from{opacity:0;transform:translate(-50%,-48%) scale(.985)}to{opacity:1;transform:translate(-50%,-50%) scale(1)}}
@keyframes sh-scan{to{top:120%}}
#shop .hd{display:flex;justify-content:space-between;align-items:baseline;padding:11px 16px 10px;
border-bottom:1px solid rgba(102,242,178,.25);background:linear-gradient(90deg,rgba(102,242,178,.1),transparent 65%)}
#shop .ttl{font-size:13px;letter-spacing:.24em;text-transform:uppercase;color:#66f2b2;text-shadow:0 0 12px rgba(102,242,178,.5)}
#shop .tag{font-size:10px;letter-spacing:.16em;text-transform:uppercase;color:#5f7a80}
#shop .stats{display:flex;gap:8px;padding:8px 16px;border-bottom:1px solid rgba(120,160,170,.14)}
#shop .chip{font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:#7a9aa0;
border:1px solid rgba(120,160,170,.2);border-radius:3px;padding:2px 8px;background:rgba(0,0,0,.3)}
#shop .chip b{color:#66f2b2;font-weight:600}
#shop .chip b.cr{color:#e8a04c}
#shop .row{padding:6px 16px 7px;border-bottom:1px solid rgba(120,160,170,.08)}
#shop .row.off{opacity:.45}
#shop .l1{display:flex;align-items:baseline;gap:10px}
#shop .key{flex:none;min-width:13px;padding:0 5px;text-align:center;font-size:11px;font-weight:700;
color:#66f2b2;border:1px solid rgba(102,242,178,.4);border-radius:3px;background:rgba(102,242,178,.07)}
#shop .nm{flex:1;color:#e8f4ee}
#shop .cost{color:#e8a04c;font-weight:600}
#shop .desc{padding-left:33px;color:#7a9aa0;font-size:11px}
#shop .st{color:#c9704a}
#shop .ft{padding:9px 16px;border-top:1px solid rgba(102,242,178,.22);font-size:10px;
letter-spacing:.14em;text-transform:uppercase;color:#5f7a80}
#shop .ft .key{margin:0 2px}`;

export function createShop(state) {
  const ITEMS = [
    {
      id: "patch", name: "Hull patch", cost: 40,
      desc: "restore one hull point", full: "hull full",
      can: (s) => s.doc.hull < s.doc.hullMax,
      buy: (s) => { s.doc.hull = s.doc.hull + 1; },
    },
    {
      id: "cell", name: "Shield cell", cost: 25,
      desc: "one charge, spent at launch", full: "rack full",
      can: (s) => s.doc.cells < 4,
      buy: (s) => { s.doc.cells = s.doc.cells + 1; },
    },
    {
      id: "engine", name: "Engine tune", cost: 200,
      desc: "+15% thrust, permanent", full: "fitted",
      can: (s) => !s.doc.upg.engine,
      buy: (s) => { s.doc.upg.engine = 1; },
    },
    {
      id: "armor", name: "Reinforced hull", cost: 180,
      desc: "+1 hull max, permanent", full: "fitted",
      can: (s) => !s.doc.upg.armor,
      buy: (s) => { s.doc.upg.armor = 1; s.doc.hullMax += 1; s.doc.hull += 1; },
    },
  ];
  const st = document.createElement("style");
  st.textContent = CSS;
  document.head.appendChild(st);
  const el = document.createElement("div");
  el.id = "shop";
  document.body.appendChild(el);
  let open = false;
  const render = () => {
    const rows = ITEMS.map((it, i) => {
      const usable = it.can(state), rich = state.doc.credits >= it.cost;
      const note = !usable ? it.full : !rich ? "short cr" : "";
      return `<div class="row${usable && rich ? "" : " off"}"><div class="l1">` +
        `<span class="key">${i + 1}</span><span class="nm">${it.name}</span>` +
        `<span class="cost">${it.cost}cr</span></div>` +
        `<div class="desc">${it.desc}${note ? ` <span class="st">- ${note}</span>` : ""}</div></div>`;
    }).join("");
    el.innerHTML =
      `<div class="hd"><span class="ttl">Tavi - Workshop</span>` +
      `<span class="tag">Anchor Station</span></div>` +
      `<div class="stats"><span class="chip"><b class="cr">${state.doc.credits}</b> cr</span>` +
      `<span class="chip">hull <b>${state.doc.hull}/${state.doc.hullMax}</b></span>` +
      `<span class="chip">cells <b>${state.doc.cells}</b></span></div>` +
      rows +
      `<div class="ft"><span class="key">1-4</span> buy &nbsp;&nbsp;` +
      `<span class="key">E</span>/<span class="key">Esc</span> close</div>`;
  };
  return {
    ITEMS,
    open(v = true) { open = v; el.style.display = v ? "block" : "none"; if (v) render(); },
    isOpen: () => open,
    render,
    buy(i) {
      const it = ITEMS[i];
      if (!it) return { ok: false };
      if (state.doc.credits < it.cost) return { ok: false, why: "short credits" };
      if (!it.can(state)) return { ok: false, why: "not needed" };
      it.buy(state);
      state.set({ credits: state.doc.credits - it.cost }, "buy-" + it.id);
      return { ok: true, item: it };
    },
  };
}
