// contracts.js - job board, acceptance, hold mass, payout. Offers derive
// from the completed count so a reload shows the same board; accepting is
// idempotent (no double-take, no double-pay).
const CARGO_CAP = 6; // hold units
const JOB_POOL = [
  { dest: "Delta relay", mass: 2, pay: 140, desc: "Medical parcel - no questions" },
  { dest: "Anchor out", mass: 1, pay: 90, desc: "Mail run - light and fast" },
  { dest: "Delta relay", mass: 4, pay: 220, desc: "Sealed relay parts" },
  { dest: "Foundry beacon", mass: 3, pay: 260, desc: "Tooling cores, watch the mass" },
  { dest: "Ice shelf", mass: 5, pay: 400, desc: "Cryo samples - fragile" },
  { dest: "Delta relay", mass: 6, pay: 480, desc: "Full hold - heavy bonus" },
];

export function createContracts(state) {
  const doc = state.doc;
  const board = () => {
    const done = doc.contracts.completed.length;
    const taken = new Set(doc.contracts.active.map((c) => c.id));
    const out = [];
    for (let i = 0; out.length < 3 && i < JOB_POOL.length; i++) {
      const id = `job-${done + i}`;
      if (taken.has(id)) continue;
      const j = JOB_POOL[(done + i) % JOB_POOL.length];
      out.push({ ...j, id });
    }
    return out;
  };
  const usedMass = () => doc.contracts.active.reduce((a, c) => a + c.mass, 0);
  const contracts = {
    CARGO_CAP, board, usedMass,
    accept(id) {
      const offer = board().find((o) => o.id === id);
      if (!offer) return { ok: false, why: "gone" };
      if (doc.contracts.active.some((c) => c.id === id)) return { ok: false, why: "dup" };
      if (usedMass() + offer.mass > CARGO_CAP) return { ok: false, why: "hold full" };
      doc.contracts.active.push(offer);
      if (doc.mission.stage === "new") doc.mission.stage = "courier";
      state.set({}, "accept-" + id);
      return { ok: true, job: offer };
    },
    complete(id) {
      const i = doc.contracts.active.findIndex((c) => c.id === id);
      if (i < 0) return { ok: false };
      const c = doc.contracts.active.splice(i, 1)[0];
      doc.contracts.completed.push(c.id);
      state.set({ credits: doc.credits + c.pay }, "payout-" + id);
      return { ok: true, pay: c.pay };
    },
    // pay out every active contract bound for `dest`; returns total paid
    completeAll(dest) {
      let paid = 0;
      for (let i = doc.contracts.active.length - 1; i >= 0; i--) {
        const c = doc.contracts.active[i];
        if (c.dest !== dest) continue;
        doc.contracts.active.splice(i, 1);
        doc.contracts.completed.push(c.id);
        paid += c.pay;
      }
      if (paid) {
        if (doc.mission.stage === "courier") doc.mission.stage = "hooked";
        state.set({ credits: doc.credits + paid }, "deliver-" + dest);
      }
      return paid;
    },
    manifest() {
      const a = doc.contracts.active;
      if (!a.length) return `hold empty - ${CARGO_CAP}u free - ${doc.credits}cr`;
      return a.map((c) => `${c.dest} ${c.mass}u`).join(" + ") +
        ` = ${usedMass()}/${CARGO_CAP}u - ${doc.credits}cr`;
    },
  };
  return contracts;
}
