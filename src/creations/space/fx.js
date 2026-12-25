// fx.js - near-field dust motes (speed feel), burst/shed pool, game-over text.
// Dust is world-anchored in a sliding window around the camera. Bursts borrow
// dust particles: release to drift with an impulse, then re-home.
export function createFx(field, cam, PF, layer) {
  const rnd = PF.streams.fx;
  const N = layer.hi - layer.lo;
  const home = field.home, hcol = field.hcol, snap = field.snap,
    homed = field.homed, size = field.size, noFlock = field.noFlock, vel = field.vel;

  const BURST = Math.min(420, (N * 0.3) | 0); // first BURST indices double as burst pool
  const STR = Math.min(64, (N * 0.07) | 0); // tail slice = warp streaks
  const ESC = 10;                            // further tail slice = escort pods
  const DUST_N = N - STR - ESC;
  const DUST_R = 950, DUST_R2 = DUST_R * DUST_R;
  const wx = new Float32Array(DUST_N), wy = new Float32Array(DUST_N), wz = new Float32Array(DUST_N);
  const base = new Float32Array(N); // base dim color luminance
  const busy = new Float32Array(N); // >0 = borrowed by a burst, counts down
  const COLS = new Uint8Array(N);   // palette pick per particle
  // streaks are screen-space rays from frame center - angle + radial
  // distance, not world positions, so they read as pure speed
  const sA = new Float32Array(STR), sR = new Float32Array(STR), sV = new Float32Array(STR);
  for (let i = 0; i < STR; i++) {
    sA[i] = rnd() * 6.283;
    sR[i] = rnd() * 60;
    sV[i] = 0.7 + rnd() * 0.9;
  }
  // escort pods: after a dock, rescued lifepods ride your tail for a few
  // seconds - warm lights in a loose column astern, staggered in per pod
  const ePh = new Float32Array(ESC), eD = new Float32Array(ESC);
  for (let i = 0; i < ESC; i++) { ePh[i] = rnd() * 6.283; eD[i] = i * 0.16; }
  let escT = 0, escDur = 6, fxT = 0, eFrom = null;
  // odd STR leaves a spare particle the streak pairs never write
  if (STR & 1) {
    const p = layer.lo + DUST_N + STR - 1;
    home[p * 3] = -5e3; home[p * 3 + 1] = -5e3; size[p] = 0; homed[p] = 1; snap[p] = 1;
  }

  // motes surround the camera in a sphere so drift/strafe reads in every direction
  const respawn = (i) => {
    const a = rnd() * 6.283, u = rnd() * 2 - 1;
    const w = Math.sqrt(1 - u * u);
    const r = 45 + rnd() * 900;
    let dx = Math.cos(a) * w, dy = u, dz = Math.sin(a) * w;
    if ((dx * cam.fwd[0] + dy * cam.fwd[1] + dz * cam.fwd[2]) < 0 && rnd() < 0.45 + cam.speedK * 0.3) {
      dx = -dx; dy = -dy; dz = -dz;
    }
    wx[i] = cam.x + dx * r;
    wy[i] = cam.y + dy * r;
    wz[i] = cam.z + dz * r;
  };

  for (let i = 0; i < N; i++) {
    if (i < DUST_N) respawn(i);
    const p = layer.lo + i, j = p * 3;
    size[p] = 0.5 + rnd() * 0.9;
    base[i] = 0.4 + rnd() * 0.9;
    COLS[i] = rnd() < 0.8 ? 0 : rnd() < 0.5 ? 1 : 2;
    const c = [PF.PAL.dim, PF.PAL.mist, PF.PAL.sky][COLS[i]];
    hcol[j] = c[0] * base[i] * 0.8;
    hcol[j + 1] = c[1] * base[i] * 0.8;
    hcol[j + 2] = c[2] * base[i] * 0.8;
  }

  let burstCur = 0;
  const fx = {};

  // release n particles at world (x,y,z) with an outward impulse + hot tint
  fx.burst = (x, y, z, col, n, mag = 90) => {
    if (!cam.project(x, y, z)) return;
    const sx = cam.out[0], sy = cam.out[1];
    for (let k = 0; k < n; k++) {
      const i = burstCur = (burstCur + 1) % BURST;
      const p = layer.lo + i, j = p * 3;
      homed[p] = 0;
      busy[i] = 1.1 + rnd() * 0.5;
      const a = rnd() * 6.283, m = mag * (0.4 + rnd());
      vel[j] += Math.cos(a) * m;
      vel[j + 1] += Math.sin(a) * m;
      field.pos[j] = sx + (rnd() - 0.5) * 8;
      field.pos[j + 1] = sy + (rnd() - 0.5) * 8;
      hcol[j] = col[0] * 1.4; hcol[j + 1] = col[1] * 1.4; hcol[j + 2] = col[2] * 1.4;
    }
  };

  // from: optional world point the pods launch out of (the carrier's hull)
  fx.escort = (from, secs = 6) => {
    escT = escDur = secs;
    eFrom = from ? [from.x, from.y, from.z] : null;
  };
  fx.escT = () => escT;

  fx.frame = (dt, snapMode) => {
    const o = cam.out;
    fxT += dt;
    escT = Math.max(0, escT - dt);
    field.drift.x = cam.cx;
    field.drift.y = cam.cy;
    for (let i = 0; i < DUST_N; i++) {
      const p = layer.lo + i, j = p * 3;
      if (busy[i] > 0) {
        busy[i] -= dt;
        if (busy[i] <= 0) {
          respawn(i);
          homed[p] = 1;
          snap[p] = 1;
          const c = [PF.PAL.dim, PF.PAL.mist, PF.PAL.sky][COLS[i]];
          hcol[j] = c[0] * base[i] * 0.8;
          hcol[j + 1] = c[1] * base[i] * 0.8;
          hcol[j + 2] = c[2] * base[i] * 0.8;
        }
        continue;
      }
      const ddx = wx[i] - cam.x, ddy = wy[i] - cam.y, ddz = wz[i] - cam.z;
      const dax = ddx * cam.fwd[0] + ddy * cam.fwd[1] + ddz * cam.fwd[2];
      if (ddx * ddx + ddy * ddy + ddz * ddz > DUST_R2 || dax < -700) respawn(i);
      if (!cam.project(wx[i], wy[i], wz[i])) {
        home[j] = -5e3; home[j + 1] = -5e3; home[j + 2] = 0;
        snap[p] = 1;
        continue;
      }
      // dust lives at real depth up to ~950wu - o[2] there would crush
      // the sprite scale; pin a modest near depth so motes actually read
      home[j] = o[0]; home[j + 1] = o[1]; home[j + 2] = 1.1;
      if (snapMode) snap[p] = 1;
      // dust is the near-field speed cue: it brightens and swells with
      // speed, and lifts a little more on drift - it's the only motion
      // cue a pure glide has left
      const g = 0.9 + cam.speedK * 1.6 + (cam.drifting ? 0.35 : 0);
      const c = [PF.PAL.dim, PF.PAL.mist, PF.PAL.sky][COLS[i]];
      hcol[j] = c[0] * base[i] * g; hcol[j + 1] = c[1] * base[i] * g; hcol[j + 2] = c[2] * base[i] * g;
      size[p] = (0.5 + (COLS[i] ? 0.4 : 0.2)) * (1 + cam.speedK * 1.8);
    }

    // warp streaks: head+tail pairs radiating from the velocity vanishing
    // point - screen center while the nose and motion agree, swung off-
    // axis on drifts and strafes so the rays read where you're actually
    // going. Radius runs outward and wraps; tails lag the head by a speed-
    // scaled length so each pair draws a ray, not a dot. Below ~third
    // speed they park offscreen unless boost or a gate surge flares them.
    const sk0 = Math.max(0, Math.min(1, (cam.speedK - 0.34) * 2.2));
    const sk = cam.boosting || cam.surgeT > 0 ? Math.max(sk0, 0.85) : sk0;
    let ox = cam.cx + cam.ox, oy = cam.cy + cam.oy;
    const vsp = Math.hypot(cam.vx, cam.vy, cam.vz);
    if (sk > 0 && vsp > 60 && cam.project(cam.x + cam.vx * 6, cam.y + cam.vy * 6, cam.z + cam.vz * 6)) {
      let ddx = (o[0] - ox) * 0.5, ddy = (o[1] - oy) * 0.5;
      const dm = Math.hypot(ddx, ddy), dcap = Math.min(cam.cx, cam.cy) * 0.45;
      if (dm > dcap) { ddx *= dcap / dm; ddy *= dcap / dm; }
      ox += ddx; oy += ddy;
    }
    const RMAX = Math.hypot(cam.cx, cam.cy) + 90;
    const SN = STR >> 1;
    for (let i = 0; i < SN; i++) {
      const ph = layer.lo + DUST_N + i * 2, jh = ph * 3;
      const pt = ph + 1, jt = pt * 3;
      if (sk <= 0) {
        sR[i] = rnd() * 60;
        for (const [p2, j2] of [[ph, jh], [pt, jt]]) {
          if (home[j2] > -4e3 || size[p2] > 0) {
            home[j2] = -5e3; home[j2 + 1] = -5e3; home[j2 + 2] = 0;
            size[p2] = 0; snap[p2] = 1;
          }
        }
        continue;
      }
      sR[i] += sV[i] * (150 + sk * 1500) * dt;
      if (sR[i] > RMAX) {
        sR[i] = 24 + rnd() * 90;
        sA[i] = rnd() * 6.283;
      }
      const ca = Math.cos(sA[i]), sa = Math.sin(sA[i]);
      const lum = (0.12 + sk * 0.6) * sV[i];
      const bk = sk * sk * 0.45; // boost heat: mist warms toward hot
      const sz = (0.55 + sk * 1.3) * (0.5 + sV[i] * 0.5);
      const cr = (PF.PAL.mist[0] + (PF.PAL.hot[0] - PF.PAL.mist[0]) * bk) * lum;
      const cg = (PF.PAL.mist[1] + (PF.PAL.hot[1] - PF.PAL.mist[1]) * bk) * lum;
      const cb = (PF.PAL.mist[2] + (PF.PAL.hot[2] - PF.PAL.mist[2]) * bk) * lum;
      homed[ph] = 1;
      home[jh] = ox + ca * sR[i]; home[jh + 1] = oy + sa * sR[i]; home[jh + 2] = 1.0;
      size[ph] = sz;
      hcol[jh] = cr; hcol[jh + 1] = cg; hcol[jh + 2] = cb;
      if (snapMode) snap[ph] = 1;
      const rt = sR[i] - (12 + sk * 66 * sV[i]);
      if (rt > 10) {
        homed[pt] = 1;
        home[jt] = ox + ca * rt; home[jt + 1] = oy + sa * rt; home[jt + 2] = 1.0;
        size[pt] = sz * 0.7;
        hcol[jt] = cr * 0.45; hcol[jt + 1] = cg * 0.45; hcol[jt + 2] = cb * 0.45;
        if (snapMode) snap[pt] = 1;
      } else if (home[jt] > -4e3 || size[pt] > 0) {
        home[jt] = -5e3; home[jt + 1] = -5e3; home[jt + 2] = 0;
        size[pt] = 0; snap[pt] = 1;
      }
    }

    // escort pods trail astern: warm amber lights, each pod's own clock
    // staggered by eD, the whole column fading as escT runs down
    for (let i = 0; i < ESC; i++) {
      const p = layer.lo + DUST_N + STR + i, j = p * 3;
      const t = escT - eD[i];
      if (t <= 0) {
        if (home[j] > -4e3 || size[p] > 0) {
          home[j] = -5e3; home[j + 1] = -5e3; home[j + 2] = 0;
          size[p] = 0; snap[p] = 1;
        }
        continue;
      }
      const back = 45 + i * 15 + Math.sin(ePh[i] + fxT * 2) * 6;
      const lx = Math.sin(ePh[i] * 2 + fxT * 1.7) * 9;
      const ly = Math.cos(ePh[i] + fxT * 1.3) * 6;
      let wx = cam.x - cam.fwd[0] * back + cam.right[0] * lx + cam.up[0] * ly;
      let wy = cam.y - cam.fwd[1] * back + cam.right[1] * lx + cam.up[1] * ly;
      let wz = cam.z - cam.fwd[2] * back + cam.right[2] * lx + cam.up[2] * ly;
      if (eFrom) { // staggered launch: each pod eases from the hull into its slot
        let m = Math.max(0, Math.min(1, (escDur - escT - i * 0.2) / 2.4));
        m = m * m * (3 - 2 * m);
        wx = eFrom[0] + (wx - eFrom[0]) * m; wy = eFrom[1] + (wy - eFrom[1]) * m; wz = eFrom[2] + (wz - eFrom[2]) * m;
      }
      if (!cam.project(wx, wy, wz)) {
        home[j] = -5e3; home[j + 1] = -5e3; home[j + 2] = 0;
        snap[p] = 1;
        continue;
      }
      homed[p] = 1;
      home[j] = o[0]; home[j + 1] = o[1]; home[j + 2] = Math.max(o[2], 0.8);
      if (snapMode) snap[p] = 1;
      const fade = Math.min(1, t * 2.5) * Math.min(1, escT / 1.8);
      const tw = 0.8 + 0.4 * Math.sin(ePh[i] * 3 + fxT * 8);
      size[p] = 1.9 * fade;
      hcol[j] = tw * fade; hcol[j + 1] = 0.72 * tw * fade; hcol[j + 2] = 0.38 * tw * fade;
    }
  };

  return fx;
}
