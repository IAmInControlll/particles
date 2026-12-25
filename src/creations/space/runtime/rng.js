// rng.js - seeded streams, one Park-Miller generator per domain. A
// timing-dependent consumer (sparkle recycles, ambient fx, hull bakes at
// repick) can never shift another domain's rolls, so a fixed seed replays
// an identical world and mission. sky.js already carried its own stream
// for the same reason; this makes the discipline global.
export function createStreams(seed = 7) {
  const mk = (s) => {
    let st = s | 0 || 7;
    return () => (st = (st * 16807) % 2147483647) / 2147483647;
  };
  return {
    world: mk(seed * 31 + 11), // course: gates, rocks, planets, landmark
    ent: mk(seed * 31 + 101), // ships, bolts, pickups, deaths
    fx: mk(seed * 31 + 211), // sparkles, bursts, hull bakes, cockpit motes
    mission: mk(seed * 31 + 307), // rosters, radio pools, story rolls
  };
}
