// vignette.js - DOM edge-glow feedback for flight. Flashes red on hull
// hits, holds a breathing pulse at hull 1, shows a cold wash while
// boosting, and keeps a faint ambient darkening at the frame edges so
// the cockpit glass reads as a lens. Purely cosmetic; driven per fixed
// step from game.frame.
export function createVignette() {
  const el = document.createElement("div");
  el.id = "vignette";
  el.style.cssText = "position:fixed;inset:0;z-index:8;pointer-events:none";
  document.body.appendChild(el);
  let flashT = 0;
  return {
    hit() { flashT = 1; },
    frame(dt, hull, hullMax, boost) {
      flashT = Math.max(0, flashT - dt * 2.4);
      const low = hull <= 1 ? 0.22 + 0.18 * Math.sin(performance.now() / 300) : 0;
      const dmg = Math.min(0.85, flashT * 0.85 + low);
      const spd = Math.min(0.3, boost * 0.3);
      const g = [];
      if (dmg > 0.01)
        g.push(`radial-gradient(ellipse at 50% 50%,rgba(190,30,30,0) ${Math.max(30, 54 - flashT * 20) | 0}%,` +
          `rgba(200,35,25,${dmg.toFixed(3)}) 100%)`);
      if (spd > 0.01)
        g.push(`radial-gradient(ellipse at 50% 62%,rgba(90,170,255,0) 45%,rgba(90,170,255,${spd.toFixed(3)}) 105%)`);
      g.push("radial-gradient(ellipse at 50% 55%,rgba(2,5,10,0) 60%,rgba(2,5,10,.55) 100%)");
      el.style.backgroundImage = g.join(",");
    },
  };
}
