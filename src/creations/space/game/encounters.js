// encounters.js - boardable contacts on a flight leg. When a nav leg is
// set, the mission stream rolls zero or one derelict pinged partway out;
// reaching it docks into the derelict interior. Deterministic per leg
// start position (roll happens once, on leg set).
const CHANCE = 0.5; // a contact on roughly half of legs

export function createEncounters(state, missionRnd) {
  const enc = { list: [], current: null }; // [{kind, z, label}]
  return {
    // roll contacts for a leg starting at cam.z heading to targetZ
    planLeg(cam, targetZ, missionRndLeg, trackX, trackY) {
      enc.list.length = 0;
      if (!targetZ) return;
      const legLen = cam.z - targetZ; // positive distance of the leg
      if (legLen < 6000) return;
      if (missionRndLeg() > CHANCE) return;
      const z = cam.z - legLen * (0.35 + missionRndLeg() * 0.4);
      const r = missionRndLeg();
      const kind = r < 0.2 ? "ambush" : r < 0.7 ? "derelict" : "pod";
      const label = kind === "ambush" ? "unidentified contact" : kind === "derelict" ? "derelict freighter" : "escape pod";
      // parked slightly off the corridor - you steer into it to board
      const ex = trackX(z) + (missionRndLeg() - 0.5) * 220;
      const ey = trackY(z) + (missionRndLeg() - 0.5) * 220;
      enc.list.push({ kind, z, x: ex, y: ey, label, done: false });
    },
    // nearest live contact or null (for the scanner readout)
    nearest(cam) {
      let best = null, bd = 1e9;
      for (const e of enc.list) {
        if (e.done || e.z > cam.z) continue;
        if (cam.z - e.z < bd) { bd = cam.z - e.z; best = e; }
      }
      return best;
    },
    // returns the contact when the ship flies within its boarding radius;
    // one you fly past stays behind and expires
    arrive(cam) {
      for (const e of enc.list) {
        if (e.done) continue;
        if (cam.z < e.z - 600) { e.done = true; continue; }
        if (cam.z <= e.z + 220 &&
            Math.hypot(cam.x - e.x, cam.y - e.y) < 220) {
          e.done = true;
          return e;
        }
      }
      return null;
    },
    pending: () => enc.list.filter((e) => !e.done),
  };
}
