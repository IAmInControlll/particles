// board.js - dispatcher job-board overlay. DOM glass panel over the
// interior canvas; 1-3 accepts an offer, Esc/E closes. Read-only board
// refresh on open so a stale DOM never shows.
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

const CSS = `
#board{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:9;display:none;
min-width:430px;max-width:560px;font:12px/1.6 ui-monospace,Consolas,monospace;color:#cfe0e3;
background:linear-gradient(180deg,rgba(11,17,26,.94),rgba(5,9,15,.96));
border:1px solid rgba(232,160,76,.35);border-radius:8px;overflow:hidden;
box-shadow:0 0 0 1px rgba(0,0,0,.5),0 18px 50px rgba(0,0,0,.6),0 0 26px rgba(232,160,76,.1);
backdrop-filter:blur(7px);animation:bd-in .18s ease-out}
#board::before{content:"";position:absolute;inset:0;pointer-events:none;z-index:1;
background:repeating-linear-gradient(0deg,rgba(255,255,255,.025) 0 1px,transparent 1px 3px)}
#board::after{content:"";position:absolute;left:0;right:0;top:-40%;height:30%;pointer-events:none;
background:linear-gradient(180deg,transparent,rgba(232,160,76,.06),transparent);animation:bd-scan 7s linear infinite}
@keyframes bd-in{from{opacity:0;transform:translate(-50%,-48%) scale(.985)}to{opacity:1;transform:translate(-50%,-50%) scale(1)}}
@keyframes bd-scan{to{top:120%}}
#board .hd{display:flex;justify-content:space-between;align-items:baseline;padding:11px 16px 10px;
border-bottom:1px solid rgba(232,160,76,.25);background:linear-gradient(90deg,rgba(232,160,76,.12),transparent 65%)}
#board .ttl{font-size:13px;letter-spacing:.24em;text-transform:uppercase;color:#e8a04c;text-shadow:0 0 12px rgba(232,160,76,.5)}
#board .tag{font-size:10px;letter-spacing:.16em;text-transform:uppercase;color:#5f7a80}
#board .stats{display:flex;gap:8px;padding:8px 16px;border-bottom:1px solid rgba(120,160,170,.14)}
#board .chip{font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:#7a9aa0;
border:1px solid rgba(120,160,170,.2);border-radius:3px;padding:2px 8px;background:rgba(0,0,0,.3)}
#board .chip b{color:#e8a04c;font-weight:600}
#board .chip b.t{color:#66f2b2}
#board .sec{padding:9px 16px 3px;font-size:10px;letter-spacing:.22em;text-transform:uppercase;color:#5f7a80}
#board .row{padding:6px 16px 7px;border-bottom:1px solid rgba(120,160,170,.08)}
#board .l1{display:flex;align-items:baseline;gap:10px}
#board .key{flex:none;min-width:13px;padding:0 5px;text-align:center;font-size:11px;font-weight:700;
color:#e8a04c;border:1px solid rgba(232,160,76,.45);border-radius:3px;background:rgba(232,160,76,.08)}
#board .dest{flex:1;color:#e8f4ee}
#board .meta{color:#7a9aa0}
#board .pay{color:#e8a04c;font-weight:600}
#board .desc{padding-left:33px;color:#7a9aa0;font-size:11px}
#board .act .dest{color:#e8a04c}
#board .act .key{color:#7a9aa0;border-color:rgba(120,160,170,.3);background:transparent}
#board .empty{padding:5px 16px;color:#567}
#board .ft{padding:9px 16px;border-top:1px solid rgba(232,160,76,.22);font-size:10px;
letter-spacing:.14em;text-transform:uppercase;color:#5f7a80}
#board .ft .key{margin:0 2px}`;

export function createBoard(contracts, state) {
  const st = document.createElement("style");
  st.textContent = CSS;
  document.head.appendChild(st);
  const el = document.createElement("div");
  el.id = "board";
  document.body.appendChild(el);
  let open = false;

  const render = () => {
    const offers = contracts.board()
      .map((o, i) =>
        `<div class="row"><div class="l1"><span class="key">${i + 1}</span>` +
        `<span class="dest">${esc(o.dest)}</span><span class="meta">${o.mass}u</span>` +
        `<span class="pay">${o.pay}cr</span></div>` +
        `<div class="desc">${esc(o.desc)}</div></div>`)
      .join("");
    const active = state.doc.contracts.active
      .map((c) =>
        `<div class="row act"><div class="l1"><span class="key">&gt;</span>` +
        `<span class="dest">${esc(c.dest)}</span><span class="meta">${c.mass}u</span>` +
        `<span class="pay">${c.pay}cr</span></div>` +
        `<div class="desc">en route - pays on delivery</div></div>`)
      .join("");
    el.innerHTML =
      `<div class="hd"><span class="ttl">Rhea - Contract Board</span>` +
      `<span class="tag">Anchor Station</span></div>` +
      `<div class="stats"><span class="chip"><b>${state.doc.credits}</b> cr</span>` +
      `<span class="chip">hold <b class="t">${contracts.usedMass()}/${contracts.CARGO_CAP}u</b></span>` +
      `<span class="chip">active <b class="t">${state.doc.contracts.active.length}</b></span></div>` +
      `<div class="sec">Open offers</div>` +
      (offers || `<div class="empty">board empty - deliver what's loaded</div>`) +
      `<div class="sec">Active contracts</div>` +
      (active || `<div class="empty">no active jobs</div>`) +
      `<div class="ft"><span class="key">1-3</span> accept &nbsp;&nbsp;` +
      `<span class="key">E</span>/<span class="key">Esc</span> close</div>`;
  };

  return {
    open(v = true) { open = v; el.style.display = v ? "block" : "none"; if (v) render(); },
    isOpen: () => open,
    render,
  };
}
