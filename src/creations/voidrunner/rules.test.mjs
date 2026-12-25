import test from "node:test";
import assert from "node:assert/strict";
import * as R from "./run.js";
import * as P from "./power.js";
import * as N from "./nav.js";

test("each breaker box has exactly one solution", () => {
  for (const p of Object.values(P.PANELS)) assert.equal(P.solutions(p).length, 1, p.title);
});
test("a box reports why it refused", () => {
  const p = P.PANELS.breakerA, on = P.solutions(p)[0];
  assert.equal(P.check(p, on), "ok");
  assert.equal(P.check(p, on.map(() => true)), "over");
  assert.equal(P.check(p, on.map(() => false)), "keep");
  assert.equal(P.check(p, p.loads.map((l) => !!l.keep)), "under");
});
test("corrupt or foreign saves read as no save", () => {
  for (const raw of [null, "", "{", "[]", "null", "12", '{"v":1,"beat":"power"}', '{"v":2,"beat":"__proto__"}']) assert.equal(R.readSave(raw, ["power"]), null);
});
test("a damaged run inside a good save is repaired", () => {
  const s = R.readSave(JSON.stringify({ v: 2, beat: "power", flags: { crate: true, x: "yes" }, run: { salvage: -5, upgrades: { shield: 99, hax: 1 }, stats: { time: "soon" } } }), ["power"]);
  assert.deepEqual(s.flags, { crate: true });
  assert.equal(s.run.salvage, 0);
  assert.deepEqual(s.run.upgrades, { shield: 2 });
  assert.equal(s.run.stats.time, 0);
});
test("settings clamp and fall back", () => {
  assert.deepEqual(R.readSettings("nope"), R.DEFAULT_SETTINGS);
  const s = R.readSettings('{"sensitivity":99,"volume":-1,"difficulty":"toString"}');
  assert.equal(s.sensitivity, 3);
  assert.equal(s.volume, 0);
  assert.equal(s.difficulty, "standard");
});
test("upgrades cost salvage, stop at the last tier, and change the loadout", () => {
  const run = R.freshRun();
  assert.equal(R.buy(run, "shield"), false);
  run.salvage = 120;
  assert.ok(R.buy(run, "shield") && R.buy(run, "shield"));
  assert.equal(run.salvage, 0);
  run.salvage = 999;
  assert.equal(R.buy(run, "shield"), false);
  assert.equal(R.loadout(run).shield, 120);
});
test("a second run keeps the ship, not the stats", () => {
  const run = R.freshRun();
  run.salvage = 20; run.upgrades.rack = 1; run.stats.deaths = 4;
  const next = R.freshRun(run);
  assert.equal(next.salvage, 20);
  assert.equal(next.upgrades.rack, 1);
  assert.equal(next.stats.deaths, 0);
});
test("the invoice adds up", () => {
  const run = R.freshRun();
  Object.assign(run.stats, { kills: 3, deaths: 2, hullLost: 50, shots: 4, hits: 1 });
  const inv = R.invoice(run, { spared: true });
  assert.equal(inv.total, 140 + 95 + 12 + 27 - 20 - 30);
  assert.equal(inv.notes.accuracy, "25%");
});
test("routes go round walls and sight does not go through them", () => {
  const walls = [{ minX: -1, maxX: 1, minZ: -5, maxZ: 5 }];
  const g = N.buildGraph([[-3, 0], [-3, 7], [3, 7], [3, 0]], walls);
  assert.ok(N.blocked({ x: -3, z: 0 }, { x: 3, z: 0 }, walls));
  const path = N.route(g, { x: -3, z: 0 }, { x: 3, z: 0 }, walls);
  let at = { x: -3, z: 0 };
  for (const p of path) { assert.ok(!N.blocked(at, p, walls)); at = p; }
  assert.deepEqual(at, { x: 3, z: 0 });
});
