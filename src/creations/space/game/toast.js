// toast.js - a message line for interior scenes. hud.flash/pop paint on
// the cockpit deck canvas, which is invisible while on foot - this DOM
// element is the on-foot equivalent (bottom-center, fades out).
export function createToast() {
  const el = document.createElement("div");
  el.id = "toast";
  el.style.cssText =
    "position:fixed;left:50%;bottom:64px;transform:translateX(-50%);z-index:8;" +
    "font:13px monospace;color:#cfe;background:#0a1018d9;border:1px solid #2c3e55;" +
    "padding:6px 14px;opacity:0;transition:opacity .18s;pointer-events:none;white-space:nowrap";
  document.body.appendChild(el);
  let t = 0;
  return {
    show(txt, secs = 1.6) { el.textContent = txt; el.style.opacity = 1; t = secs; },
    frame(dt) { if (t > 0 && (t -= dt) <= 0) el.style.opacity = 0; },
  };
}
