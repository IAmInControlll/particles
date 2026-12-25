// saves.js - versioned durable save document. One root key holds the whole
// doc; every write keeps the previous good doc under a backup key, so a
// torn write or corrupt JSON falls back without deleting the player's
// file. Legacy space.* keys migrate in on first load (leaderboard
// "space.board" stays its own key - arcade data, not campaign state).
export const SAVE_VERSION = 1;
const KEY = "voidrunner.save";
const BACKUP = "voidrunner.save.bak";

export const defaults = () => ({
  version: SAVE_VERSION,
  updatedAt: 0,
  ship: "kestrel",
  view: "cockpit",
  track: "snap",
  best: 0,
  credits: 0,
  contracts: { active: [], completed: [] },
  hull: 3,      // persistent ship condition; Tavi's bench repairs it
  hullMax: 3,   // of the active ship - upgrade tier lands with A25
  cells: 0,     // stocked shield-cell consumables
  power: { e: 1, s: 1, w: 1 }, // routing: budget 4 across e+s+w, each 0-2
  intel: 0,     // decoded signal fragments (comms minigame)
  rescued: 0,   // survivors evacuated through an airlock
  mission: { stage: "new" }, // new -> courier -> hooked -> blackbird
  upg: { engine: 0, armor: 0 }, // workshop upgrades, each 0-1 for now
});

// v(n) -> v(n+1) steps, applied in order. Filled in as the schema grows.
const MIGRATIONS = {};

export function migrate(doc) {
  const out = { ...defaults(), ...doc };
  let v = out.version;
  while (v < SAVE_VERSION) { out = MIGRATIONS[v](out); v++; }
  out.version = SAVE_VERSION;
  return out;
}

const readLegacy = (doc) => {
  // one-time import of the arcade-era keys; the doc then owns these fields
  const ship = localStorage.getItem("space.ship");
  const view = localStorage.getItem("space.view");
  const track = localStorage.getItem("space.track");
  const best = +localStorage.getItem("space.best");
  if (ship) doc.ship = ship;
  if (view === "chase" || view === "cockpit") doc.view = view;
  if (track === "snap" || track === "spring") doc.track = track;
  if (best > 0) doc.best = Math.max(doc.best, best | 0);
  return doc;
};

export function loadSave() {
  const raw = localStorage.getItem(KEY);
  if (raw) {
    try {
      const doc = JSON.parse(raw);
      if (doc && typeof doc.version === "number") return migrate(doc);
    } catch {
      // torn write: fall through to the backup before declaring defaults
      const bak = localStorage.getItem(BACKUP);
      if (bak) {
        try {
          const doc = JSON.parse(bak);
          if (doc && typeof doc.version === "number") return migrate(doc);
        } catch { /* both copies unreadable */ }
      }
    }
  }
  return readLegacy(defaults());
}

export function storeSave(doc) {
  const prev = localStorage.getItem(KEY);
  try {
    if (prev) localStorage.setItem(BACKUP, prev);
    doc.updatedAt = Date.now();
    localStorage.setItem(KEY, JSON.stringify(doc));
  } catch { /* quota/denied storage: play on without persistence */ }
}
