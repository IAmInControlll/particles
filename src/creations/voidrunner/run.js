// Everything about a run that outlives a level: settings, checkpoint,
// salvage, upgrades, stats and the invoice they add up to. No DOM, no
// three.js, so `node --test` covers it.

export const DIFFICULTY = {
  story: { label: "Story", note: "Half damage, slow air loss", damage: 0.5, air: 0.6, cadence: 1.5 },
  standard: { label: "Standard", note: "The intended run", damage: 1, air: 1, cadence: 1 },
  hard: { label: "Hard", note: "They shoot first and more often", damage: 1.3, air: 1.3, cadence: 0.8 },
};

export const UPGRADES = {
  shield: { name: "Second-hand shield cells", effect: "+30 shield", costs: [40, 80] },
  coolant: { name: "Gun coolant loop", effect: "Guns heat 25% slower", costs: [35, 70] },
  rack: { name: "Longer missile rack", effect: "+2 missiles", costs: [45, 90] },
  boost: { name: "Boost reservoir", effect: "+35% boost", costs: [30, 60] },
  bottle: { name: "Spare suit bottle", effect: "+40 s of air on foot", costs: [30, 60] },
};

export const DEFAULT_SETTINGS = { sensitivity: 1, invertY: false, volume: 0.8, shake: 1, difficulty: "standard" };

const num = (v, lo, hi, d) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const parse = (raw) => {
  try {
    const o = JSON.parse(raw);
    return o && typeof o === "object" && !Array.isArray(o) ? o : null;
  } catch { return null; }
};

export function readSettings(raw) {
  const o = parse(raw) || {}, d = DEFAULT_SETTINGS;
  return {
    sensitivity: num(o.sensitivity, 0.2, 3, d.sensitivity),
    invertY: o.invertY === true,
    volume: num(o.volume, 0, 1, d.volume),
    shake: num(o.shake, 0, 1, d.shake),
    difficulty: Object.hasOwn(DIFFICULTY, o.difficulty) ? o.difficulty : d.difficulty,
  };
}

const freshStats = () => ({ time: 0, deaths: 0, shots: 0, hits: 0, kills: 0, hullLost: 0, seen: 0 });

export function freshRun(keep) {
  return { salvage: keep?.salvage ?? 0, upgrades: { ...keep?.upgrades }, stats: freshStats() };
}

function readRun(o) {
  const run = freshRun();
  run.salvage = Math.floor(num(o?.salvage, 0, 9999, 0));
  for (const id of Object.keys(UPGRADES)) {
    const n = Math.floor(num(o?.upgrades?.[id], 0, UPGRADES[id].costs.length, 0));
    if (n) run.upgrades[id] = n;
  }
  for (const k of Object.keys(run.stats)) run.stats[k] = num(o?.stats?.[k], 0, 1e7, 0);
  return run;
}

// A checkpoint is { beat, flags, run }. Anything malformed reads as "no save".
export function readSave(raw, beatIds) {
  const o = parse(raw);
  if (!o || o.v !== 2 || !beatIds.includes(o.beat)) return null;
  const flags = {};
  for (const [k, v] of Object.entries(o.flags || {})) if (v === true) flags[k] = true;
  return { v: 2, beat: o.beat, flags, run: readRun(o.run) };
}

export const readCarry = (raw) => {
  const o = parse(raw);
  return o ? readRun(o) : null;
};

export function nextCost(run, id) {
  return UPGRADES[id].costs[run.upgrades[id] || 0] ?? null;
}

export function buy(run, id) {
  const cost = nextCost(run, id);
  if (cost === null || run.salvage < cost) return false;
  run.salvage -= cost;
  run.upgrades[id] = (run.upgrades[id] || 0) + 1;
  return true;
}

export function loadout(run) {
  const n = (id) => run.upgrades[id] || 0;
  return { shield: 60 + 30 * n("shield"), heat: 0.75 ** n("coolant"), missiles: 4 + 2 * n("rack"), boost: 1 + 0.35 * n("boost"), air: 150 + 40 * n("bottle") };
}

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

// The ending: what Anchor Dispatch pays for tonight.
export function invoice(run, flags) {
  const s = run.stats;
  const lines = [["Medical crate MED-07, delivered to Delta", 140]];
  lines.push(["Passenger, one. No rate on file, used livestock", 95]);
  lines.push(["Flight recorder, carried as documents", 12]);
  if (s.kills) lines.push([`Hazard supplement, ${s.kills} ${s.kills === 1 ? "incident" : "incidents"}`, s.kills * 9]);
  if (flags.spared) lines.push(["Transmission to a hostile vessel, unbilled", 0]);
  if (s.hullLost >= 1) lines.push(["Hull repair", -Math.min(180, Math.round(s.hullLost * 0.4))]);
  if (s.deaths) lines.push([`Insurance excess, ${s.deaths} ${s.deaths === 1 ? "claim" : "claims"}`, -15 * s.deaths]);
  const late = s.time > 40 * 60;
  if (late) lines.push(["Late return", -20]);
  const stamp = s.deaths === 0 ? "Without a scratch on the paperwork" : s.deaths <= 3 ? "Paid" : s.deaths <= 8 ? "Paid, eventually" : "Paid under protest";
  return {
    lines, stamp, total: lines.reduce((a, l) => a + l[1], 0),
    notes: { time: clock(s.time), accuracy: s.shots ? `${Math.round((100 * s.hits) / s.shots)}%` : "no shots fired", deaths: s.deaths, seen: s.seen },
  };
}
