// Pathfinding and sight for the wreck, on the walker's own collision boxes
// ({minX, maxX, minZ, maxZ}). Points are {x, z}.

// Does the segment a->b cross any box grown by `pad`?
export function blocked(a, b, walls, pad = 0) {
  const dx = b.x - a.x, dz = b.z - a.z;
  for (const w of walls) {
    let t0 = 0, t1 = 1, miss = false;
    for (const [p, d, lo, hi] of [[a.x, dx, w.minX - pad, w.maxX + pad], [a.z, dz, w.minZ - pad, w.maxZ + pad]]) {
      if (Math.abs(d) < 1e-9) { if (p <= lo || p >= hi) { miss = true; break; } continue; }
      let u = (lo - p) / d, v = (hi - p) / d;
      if (u > v) [u, v] = [v, u];
      t0 = Math.max(t0, u);
      t1 = Math.min(t1, v);
      if (t0 >= t1) { miss = true; break; }
    }
    if (!miss) return true;
  }
  return false;
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function buildGraph(points, walls, pad = 0.4, reach = 16) {
  const nodes = points.map(([x, z]) => ({ x, z, links: [] }));
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const d = dist(nodes[i], nodes[j]);
      if (d > reach || blocked(nodes[i], nodes[j], walls, pad)) continue;
      nodes[i].links.push([j, d]);
      nodes[j].links.push([i, d]);
    }
  }
  return nodes;
}

// Nearest node that can be walked to directly, else simply the nearest.
export function nearest(nodes, p, walls, pad = 0.3) {
  const order = nodes.map((n, i) => [i, dist(n, p)]).sort((a, b) => a[1] - b[1]);
  return (order.find(([i]) => !blocked(p, nodes[i], walls, pad)) || order[0])[0];
}

export function distances(nodes, from) {
  const d = nodes.map(() => Infinity), prev = nodes.map(() => -1), open = new Set([from]);
  d[from] = 0;
  while (open.size) {
    let u = -1;
    for (const i of open) if (u < 0 || d[i] < d[u]) u = i;
    open.delete(u);
    for (const [v, len] of nodes[u].links) if (d[u] + len < d[v]) { d[v] = d[u] + len; prev[v] = u; open.add(v); }
  }
  return { d, prev };
}

// Waypoints from a to b, ending at b itself.
export function route(nodes, a, b, walls) {
  if (!blocked(a, b, walls, 0.35)) return [b];
  const s = nearest(nodes, a, walls), e = nearest(nodes, b, walls);
  const { d, prev } = distances(nodes, s);
  if (!Number.isFinite(d[e])) return [];
  const path = [];
  for (let i = e; i >= 0; i = prev[i]) path.unshift({ x: nodes[i].x, z: nodes[i].z });
  if (path.length > 1 && !blocked(a, path[1], walls, 0.35)) path.shift();
  return [...path, { x: b.x, z: b.z }];
}
