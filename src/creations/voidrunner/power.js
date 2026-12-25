// The Blackbird's breaker boxes: switch loads on until the bus carries
// exactly its rating. Loads marked `keep` must stay on.
export const PANELS = {
  breakerA: {
    title: "Bus A, engineering", rating: 40,
    loads: [
      { name: "Life support", amps: 12, keep: true },
      { name: "Galley", amps: 7 },
      { name: "Distress beacon", amps: 9, keep: true, note: "DO NOT TOUCH. -M" },
      { name: "Reactor heaters", amps: 14 },
      { name: "Deck lights", amps: 8 },
      { name: "Door motors", amps: 5 },
    ],
  },
  breakerB: {
    title: "Bus B, cargo spine", rating: 50,
    loads: [
      { name: "Cargo crane", amps: 17 },
      { name: "Corridor lights", amps: 6 },
      { name: "Medbay", amps: 13, keep: true, note: "she's still in there" },
      { name: "Coolant pumps", amps: 11 },
      { name: "Laundry", amps: 8 },
      { name: "Hull heaters", amps: 9 },
    ],
  },
};

export const total = (panel, on) => panel.loads.reduce((a, l, i) => a + (on[i] ? l.amps : 0), 0);

// "ok" | "over" | "under" | "keep"
export function check(panel, on) {
  if (panel.loads.some((l, i) => l.keep && !on[i])) return "keep";
  const t = total(panel, on);
  return t === panel.rating ? "ok" : t > panel.rating ? "over" : "under";
}

export function solutions(panel) {
  const out = [];
  for (let m = 0; m < 1 << panel.loads.length; m++) {
    const on = panel.loads.map((_, i) => !!(m & (1 << i)));
    if (check(panel, on) === "ok") out.push(on);
  }
  return out;
}
