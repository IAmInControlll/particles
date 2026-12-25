// sectors.js - named destinations and the nav leg. The corridor is
// one-way (-z); a contract dest becomes a distance gate on the trip.
// Reaching it completes every active contract bound for it and flips
// nav to the ride home; reaching home re-enters the hub.
export const SECTORS = {
  "Delta relay": { dist: 18000 },
  "Anchor out": { dist: 9000 },
  "Foundry beacon": { dist: 28000 },
  "Ice shelf": { dist: 38000 },
};
const HOME = "Anchor Station";
const HOME_DIST = 15000;

export function createNav(state, contracts) {
  const nav = { target: null }; // {label, z} world-space goal line
  const activeDests = () => {
    const seen = [];
    for (const c of state.doc.contracts.active)
      if (!seen.includes(c.dest)) seen.push(c.dest);
    return seen;
  };
  return {
    // set the nav goal from the oldest active contract; returns the leg.
    // An existing target survives (reboarding mid-leg resumes, not reset).
    setOutbound(cam) {
      if (nav.target) return nav.target;
      const dests = activeDests();
      if (!dests.length) return null;
      const dest = dests[0];
      nav.target = { label: dest, z: cam.z - SECTORS[dest].dist, home: false };
      return nav.target;
    },
    setHomebound(cam) {
      nav.target = { label: HOME, z: cam.z - HOME_DIST, home: true };
      return nav.target;
    },
    target: () => nav.target,
    // returns the arrival event {type:"delivered"|"home", label} once per
    // crossing, or null. Payment is not done here - the handoff terminal
    // in the destination interior owns it.
    arrive(cam) {
      const t = nav.target;
      if (!t || cam.z > t.z) return null;
      nav.target = null;
      return t.home ? { type: "home", label: HOME } : { type: "delivered", label: t.label };
    },
  };
}
