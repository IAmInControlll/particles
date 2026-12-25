// state.js - the authoritative durable-state service. One object owns
// every fact that survives a reload; transient scene state (cam pose,
// particle homes, input, combo) never enters it. Modules read state
// fields directly; writes go through set() so persistence stays atomic.
import { loadSave, storeSave } from "./saves.js";
import { createEvents } from "./events.js";

export function createState() {
  const doc = loadSave();
  const events = createEvents();
  const state = {
    doc, // the live durable record (ship, view, track, best, + campaign later)
    events,
    // write-through: mutate the doc, persist the whole doc, tell listeners
    set(patch, why = "set") {
      Object.assign(doc, patch);
      storeSave(doc);
      events.emit("change", { patch, why });
    },
    // arcade leaderboard is its own legacy key on purpose
    board: {
      load() {
        try { return JSON.parse(localStorage.getItem("space.board")) || []; }
        catch { return []; }
      },
      save(top) { localStorage.setItem("space.board", JSON.stringify(top)); },
    },
  };
  return state;
}
