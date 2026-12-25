// Fully procedural soundscape. No audio files: every sound is oscillators and
// filtered noise through a master compressor and a generated-impulse reverb.
// Surface: createAudio() -> { start, mode, sfx, set, volume, pause, update }.

const MODES = ["station", "derelict", "flight", "end"];
const FADE = 2; // seconds, ambience crossfade

const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];

// Slow, slightly melancholic progression (midi note stacks), D minor flavoured.
const CHORDS = [
  [50, 57, 62, 65, 69], // Dm9-ish
  [46, 53, 58, 62, 65], // Bbmaj7
  [43, 50, 55, 58, 62], // Gm
  [45, 52, 57, 60, 64], // Am7
  [41, 48, 53, 57, 60], // Fmaj7
  [43, 50, 55, 59, 62], // G
];
const RESOLVE = [38, 45, 50, 54, 57, 62, 66]; // D major, open and warm

export function createAudio() {
  let ctx = null;
  let started = false;
  let muted = false;
  let level = 0.8;
  let current = null;
  let wanted = null;
  // threat 0..1 brings in the drums; cutter 0..1 is how close the drone is
  const params = { throttle: 0, boost: 0, threat: 0, cutter: 0 };
  const smooth = { throttle: 0, boost: 0, threat: 0 };

  let master, muteGain, comp, musicBus, sfxBus, reverb, reverbSend;
  let noiseBuf, brownBuf;
  const layers = {}; // mode -> { gain, tick(now) }
  const timers = {};
  let flight = null;
  let drums = null, cutter = null, beatAt = 0, beatN = 0;

  // ---------- graph helpers ----------

  function makeNoise(kind) {
    const len = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === "brown") {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else d[i] = w;
    }
    return buf;
  }

  function makeImpulse(seconds, decay) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        lp += (Math.random() * 2 - 1 - lp) * (0.55 - 0.45 * t); // darker as it decays
        d[i] = lp * Math.pow(1 - t, decay);
      }
    }
    return buf;
  }

  function gainNode(v, dest) {
    const g = ctx.createGain();
    g.gain.value = v;
    if (dest) g.connect(dest);
    return g;
  }

  function filter(type, f, q, dest) {
    const n = ctx.createBiquadFilter();
    n.type = type;
    n.frequency.value = f;
    n.Q.value = q ?? 0.7;
    if (dest) n.connect(dest);
    return n;
  }

  function loopNoise(buf, dest) {
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.connect(dest);
    s.start(0, Math.random() * 2);
    return s;
  }

  function osc(type, f, dest, detune = 0) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = detune;
    o.connect(dest);
    o.start();
    return o;
  }

  function lfo(rate, depth, target) {
    const o = ctx.createOscillator();
    o.frequency.value = rate;
    const g = gainNode(depth, target);
    o.connect(g);
    o.start();
    return o;
  }

  // One-shot tone with attack/release envelope. opts: type, vol, attack, release,
  // lp (lowpass hz), slideTo (hz), detune.
  function tone(dest, f, t, dur, o = {}) {
    const osc = ctx.createOscillator();
    osc.type = o.type || "sine";
    osc.frequency.setValueAtTime(f, t);
    if (o.slideTo) osc.frequency.exponentialRampToValueAtTime(o.slideTo, t + dur);
    if (o.detune) osc.detune.value = o.detune;
    const g = ctx.createGain();
    const a = o.attack ?? 0.005, r = o.release ?? dur * 0.6, v = o.vol ?? 0.2;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v, t + a);
    g.gain.setTargetAtTime(0.0001, t + Math.max(a, dur - r), r / 3);
    let out = osc;
    if (o.lp) out = osc.connect(filter("lowpass", o.lp, 0.5));
    out.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + dur + 0.3);
  }

  // One-shot filtered noise. opts: type, f0, f1 (sweep), q, vol, attack, release.
  function noise(dest, t, dur, o = {}) {
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf;
    const f = filter(o.type || "bandpass", o.f0 ?? 1000, o.q ?? 0.8);
    if (o.f1) {
      f.frequency.setValueAtTime(o.f0, t);
      f.frequency.exponentialRampToValueAtTime(o.f1, t + dur);
    }
    const g = ctx.createGain();
    const a = o.attack ?? 0.003, r = o.release ?? dur * 0.7, v = o.vol ?? 0.2;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v, t + a);
    g.gain.setTargetAtTime(0.0001, t + Math.max(a, dur - r), r / 3);
    s.connect(f).connect(g).connect(dest);
    s.start(t, Math.random() * 2);
    s.stop(t + dur + 0.3);
  }

  function chord(dest, notes, t, dur, vol, lp = 1400) {
    for (const n of notes) {
      const f = midi(n);
      tone(dest, f, t, dur, { type: "triangle", vol: vol / notes.length * 2.2, attack: dur * 0.4, release: dur * 0.5, lp, detune: rand(-6, 6) });
      tone(dest, f * 2, t, dur, { type: "sine", vol: vol / notes.length * 0.9, attack: dur * 0.5, release: dur * 0.5, detune: rand(-5, 5) });
    }
  }

  function clank(dest, t, vol = 0.1) {
    const f = rand(180, 520);
    for (const [m, v] of [[1, 1], [2.76, 0.5], [5.4, 0.25]])
      tone(dest, f * m, t, rand(0.6, 1.4), { type: "sine", vol: vol * v, release: 1.2 });
    noise(dest, t, 0.05, { type: "bandpass", f0: 2500, q: 1, vol: vol * 0.8 });
  }

  // ---------- layers ----------

  function buildStation() {
    const g = gainNode(0, musicBus);
    const hum = filter("lowpass", 380, 0.6, gainNode(0.5, g));
    loopNoise(brownBuf, hum);
    const sines = gainNode(0.07, g);
    osc("sine", 55, sines);
    osc("sine", 55.45, sines);
    osc("sine", 110.3, gainNode(0.5, sines));
    osc("triangle", 82.4, gainNode(0.25, sines), 4);
    const vent = filter("bandpass", 700, 1.2, gainNode(0.012, g));
    loopNoise(noiseBuf, vent);
    lfo(0.07, 250, vent.frequency);
    const air = gainNode(0.3, g);
    air.connect(reverbSend);
    let chordIx = 0;
    return {
      gain: g,
      tick(now) {
        if (now >= (timers.stPad ?? 0)) {
          const dur = rand(9, 12);
          chord(air, CHORDS[chordIx++ % CHORDS.length], now + 0.1, dur, 0.22, 1100);
          timers.stPad = now + dur * 0.8;
        }
        if (now >= (timers.stClank ?? 0)) {
          clank(air, now, 0.07);
          timers.stClank = now + rand(7, 17);
        }
      },
    };
  }

  function buildDerelict() {
    const g = gainNode(0, musicBus);
    const drone = filter("lowpass", 160, 1.4, gainNode(0.16, g));
    osc("sawtooth", 41.2, drone);
    osc("sawtooth", 41.9, drone);
    osc("sine", 27.5, gainNode(1.5, drone));
    lfo(0.05, 40, drone.frequency);
    const wind = filter("bandpass", 900, 2.5, gainNode(0.02, g));
    loopNoise(noiseBuf, wind);
    lfo(0.11, 500, wind.frequency);
    const hiss = filter("highpass", 5500, 0.5, gainNode(0.004, g));
    loopNoise(noiseBuf, hiss);
    const room = gainNode(0.5, g);
    room.connect(reverbSend);
    return {
      gain: g,
      tick(now) {
        if (now >= (timers.dCreak ?? 0)) {
          const f = rand(90, 340);
          const kind = Math.random();
          if (kind < 0.5) {
            // groan: slow detuned saws sliding down through a vowel-ish bandpass
            const dur = rand(1.6, 3.4);
            const env = ctx.createGain();
            env.connect(room);
            const bp = filter("bandpass", rand(300, 700), 5, env);
            const o1 = ctx.createOscillator(), o2 = ctx.createOscillator();
            o1.type = o2.type = "sawtooth";
            for (const [o, d] of [[o1, 1], [o2, 1.012]]) {
              o.frequency.setValueAtTime(f * d, now);
              o.frequency.exponentialRampToValueAtTime(f * d * rand(0.6, 0.85), now + dur);
              o.connect(bp);
              o.start(now);
              o.stop(now + dur + 0.2);
            }
            env.gain.setValueAtTime(0.0001, now);
            env.gain.linearRampToValueAtTime(0.1, now + dur * 0.35);
            env.gain.linearRampToValueAtTime(0.0001, now + dur);
          } else {
            // creak: rapid stuttering noise bursts on a resonant band
            const n = 5 + ((Math.random() * 8) | 0);
            let t = now;
            const base = rand(500, 1400);
            for (let i = 0; i < n; i++) {
              noise(room, t, 0.07, { f0: base * rand(0.8, 1.3), q: 14, vol: 0.12, attack: 0.01 });
              t += rand(0.03, 0.11);
            }
          }
          timers.dCreak = now + rand(3, 9);
        }
        if (params.threat > 0.3 && now >= (timers.dBeat ?? 0)) {
          tone(room, 62, now, 0.3, { vol: 0.34, slideTo: 38, attack: 0.01, release: 0.25 });
          tone(room, 58, now + 0.26, 0.3, { vol: 0.24, slideTo: 36, attack: 0.01, release: 0.25 });
          timers.dBeat = now + 1.1 - params.threat * 0.45;
        }
        if (now >= (timers.dClank ?? 0)) {
          clank(room, now, 0.05);
          timers.dClank = now + rand(14, 30);
        }
      },
    };
  }

  function buildFlight() {
    const g = gainNode(0, musicBus);
    const eng = gainNode(0.9, g);
    const rumbleLP = filter("lowpass", 300, 0.8, gainNode(0.5, eng));
    loopNoise(brownBuf, rumbleLP);
    const coreLP = filter("lowpass", 220, 1.2, gainNode(0.09, eng));
    const o1 = osc("sawtooth", 45, coreLP);
    const o2 = osc("sawtooth", 45.6, coreLP);
    const rushGain = gainNode(0.01, eng);
    const rush = filter("bandpass", 1200, 0.7, rushGain);
    loopNoise(noiseBuf, rush);
    const pad = gainNode(0.35, g);
    pad.connect(reverbSend);
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.375;
    const fb = gainNode(0.4, delay);
    delay.connect(fb);
    const dly = gainNode(0.6, pad);
    delay.connect(dly);
    flight = { rumbleLP, coreLP, o1, o2, rush, rushGain, eng };
    let chordIx = 0, step = 0;
    const ARP = [0, 2, 3, 4, 3, 2, 1, 2];
    return {
      gain: g,
      tick(now) {
        if (now >= (timers.fPad ?? 0)) {
          const dur = rand(10, 13);
          chord(pad, CHORDS[chordIx % CHORDS.length].map((n) => n + 12), now + 0.1, dur, 0.28, 1800);
          timers.fPad = now + dur * 0.75;
        }
        if (now >= (timers.fArp ?? 0)) {
          const c = CHORDS[chordIx % CHORDS.length];
          if (step % 8 === 7 && Math.random() < 0.3) chordIx++;
          const n = c[ARP[step++ % ARP.length]] + 24;
          tone(delay, midi(n), now, 1.4, { type: "triangle", vol: 0.05, attack: 0.02, release: 1.2, lp: 2400 });
          tone(pad, midi(n), now, 1.4, { type: "sine", vol: 0.035, attack: 0.02, release: 1.2 });
          timers.fArp = now + 0.75;
        }
      },
    };
  }

  function buildEnd() {
    const g = gainNode(0, musicBus);
    const air = gainNode(0.5, g);
    air.connect(reverbSend);
    return {
      gain: g,
      enter(now) {
        chord(air, RESOLVE, now + 0.2, 14, 0.4, 1600);
        timers.enPad = now + 10;
      },
      tick(now) {
        if (now >= (timers.enPad ?? 0)) {
          chord(air, RESOLVE, now + 0.1, 14, 0.4, 1400);
          timers.enPad = now + 10;
        }
      },
    };
  }

  // ---------- sfx ----------

  const SFX = {
    step(t, d) {
      const v = rand(0.8, 1.15);
      tone(d, rand(70, 95), t, 0.12, { vol: 0.28 * v, slideTo: 45, attack: 0.002 });
      noise(d, t, 0.06, { type: "lowpass", f0: rand(500, 900), q: 0.5, vol: 0.18 * v });
      noise(d, t + 0.01, 0.03, { type: "bandpass", f0: rand(1800, 3200), q: 3, vol: 0.03 });
    },
    blip(t, d) {
      tone(d, 880, t, 0.09, { type: "sine", vol: 0.12 });
      tone(d, 1320, t + 0.06, 0.12, { type: "sine", vol: 0.1 });
    },
    door(t, d) {
      noise(d, t, 0.9, { type: "bandpass", f0: 5200, f1: 2200, q: 0.9, vol: 0.14, attack: 0.04 });
      noise(d, t + 0.05, 0.6, { type: "highpass", f0: 3000, q: 0.5, vol: 0.05, attack: 0.05 });
      tone(d, 90, t + 0.85, 0.25, { vol: 0.36, slideTo: 40, attack: 0.003 });
      noise(d, t + 0.85, 0.1, { type: "lowpass", f0: 900, vol: 0.2 });
      tone(d, 310, t + 0.87, 0.6, { type: "sine", vol: 0.05, release: 0.5 });
    },
    breaker(t, d) {
      tone(d, 60, t, 0.35, { vol: 0.5, slideTo: 32, attack: 0.002 });
      noise(d, t, 0.12, { type: "lowpass", f0: 700, vol: 0.3 });
      tone(d, 400, t + 0.02, 0.9, { vol: 0.06, release: 0.8 });
      // electrical hum rising: 50 Hz-ish sawtooth with climbing harmonics
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(48, t + 0.15);
      o.frequency.exponentialRampToValueAtTime(120, t + 2.4);
      const lp = filter("lowpass", 300, 1);
      lp.frequency.setValueAtTime(200, t + 0.15);
      lp.frequency.exponentialRampToValueAtTime(2200, t + 2.4);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + 0.15);
      g.gain.linearRampToValueAtTime(0.12, t + 2);
      g.gain.setTargetAtTime(0.0001, t + 2.2, 0.3);
      o.connect(lp).connect(g).connect(d);
      o.start(t + 0.15);
      o.stop(t + 3.2);
    },
    spark(t, d) {
      const n = 6 + ((Math.random() * 6) | 0);
      let at = t;
      for (let i = 0; i < n; i++) {
        noise(d, at, rand(0.01, 0.04), { type: "highpass", f0: rand(3000, 7000), vol: rand(0.03, 0.07), attack: 0.001 });
        at += rand(0.01, 0.09);
      }
    },
    alarm(t, d) {
      for (let i = 0; i < 4; i++) {
        const at = t + i * 0.5;
        tone(d, 740, at, 0.22, { type: "square", vol: 0.06, lp: 1800, attack: 0.01 });
        tone(d, 554, at + 0.25, 0.22, { type: "square", vol: 0.06, lp: 1800, attack: 0.01 });
      }
    },
    laser(t, d) {
      tone(d, 1800, t, 0.2, { type: "sawtooth", vol: 0.1, slideTo: 260, lp: 4000, attack: 0.002 });
      tone(d, 900, t, 0.14, { type: "square", vol: 0.04, slideTo: 130, lp: 3000, attack: 0.002 });
      noise(d, t, 0.04, { type: "highpass", f0: 4000, vol: 0.06 });
    },
    hit(t, d) {
      tone(d, 110, t, 0.5, { vol: 0.5, slideTo: 38, attack: 0.002, release: 0.45 });
      noise(d, t, 0.25, { type: "lowpass", f0: 1400, f1: 200, q: 0.6, vol: 0.28 });
      tone(d, 640, t, 0.5, { type: "sine", vol: 0.05, slideTo: 420, release: 0.45 });
    },
    explode(t, d) {
      noise(d, t, 0.9, { type: "lowpass", f0: 5000, f1: 160, q: 0.7, vol: 0.5, attack: 0.002 });
      tone(d, 80, t, 2.6, { vol: 0.6, slideTo: 24, attack: 0.005, release: 2.4 });
      noise(d, t + 0.1, 3, { type: "lowpass", f0: 400, f1: 60, q: 0.5, vol: 0.3, attack: 0.1, release: 2.8 });
      tone(d, 1200, t, 0.1, { type: "sine", vol: 0.05, slideTo: 100 });
    },
    dock(t, d) {
      tone(d, 140, t, 0.9, { type: "sawtooth", vol: 0.07, slideTo: 300, lp: 700, attack: 0.3, release: 0.4 });
      tone(d, 70, t + 0.85, 0.3, { vol: 0.5, slideTo: 36, attack: 0.002 });
      noise(d, t + 0.85, 0.08, { type: "lowpass", f0: 1100, vol: 0.25 });
      tone(d, 520, t + 0.9, 0.9, { vol: 0.06, release: 0.8 });
      tone(d, 780, t + 1.05, 0.9, { vol: 0.04, release: 0.8 });
    },
    missile(t, d) {
      noise(d, t, 1.1, { type: "bandpass", f0: 900, f1: 260, q: 0.7, vol: 0.4, attack: 0.01, release: 0.9 });
      tone(d, 140, t, 0.3, { vol: 0.4, slideTo: 60 });
    },
    lock(t, d) { for (const k of [0, 0.09]) tone(d, 1560, t + k, 0.05, { type: "square", vol: 0.05, lp: 3000 }); },
    charge(t, d) {
      tone(d, 220, t, 1.5, { type: "sawtooth", vol: 0.12, slideTo: 1500, lp: 2600, attack: 0.4, release: 0.1 });
    },
    beam(t, d) {
      noise(d, t, 0.5, { type: "bandpass", f0: 3200, f1: 500, q: 1.2, vol: 0.5, attack: 0.001 });
      tone(d, 420, t, 0.45, { type: "sawtooth", vol: 0.25, slideTo: 70, lp: 3000, attack: 0.001 });
    },
    ping(t, d) { tone(d, rand(1900, 2500), t, 0.18, { type: "triangle", vol: 0.09, slideTo: 1400 }); },
    overheat(t, d) { noise(d, t, 0.8, { type: "highpass", f0: 3500, vol: 0.12, attack: 0.02 }); tone(d, 190, t, 0.25, { type: "square", vol: 0.08, lp: 900 }); },
    dodge(t, d) { noise(d, t, 0.45, { type: "bandpass", f0: 1800, f1: 400, q: 0.8, vol: 0.3, attack: 0.02 }); },
    shield(t, d) { tone(d, 330, t, 0.3, { type: "triangle", vol: 0.18, slideTo: 190 }); noise(d, t, 0.12, { type: "bandpass", f0: 2400, q: 2, vol: 0.12 }); },
    shieldsUp(t, d) { tone(d, 260, t, 0.5, { type: "triangle", vol: 0.09, slideTo: 520, attack: 0.1 }); },
    pickup(t, d) { clank(d, t, 0.12); tone(d, 620, t + 0.05, 0.14, { type: "triangle", vol: 0.1 }); },
    arm(t, d) { for (let i = 0; i < 4; i++) tone(d, 1100, t + i * 0.16, 0.06, { type: "square", vol: 0.07, lp: 2600 }); },
    down(t, d) { tone(d, 160, t, 1.6, { type: "sawtooth", vol: 0.2, slideTo: 30, lp: 600, release: 1 }); },
    steam(t, d) { noise(d, t, 1.8, { type: "highpass", f0: 2600, vol: 0.09, attack: 0.1, release: 0.6 }); },
    switch(t, d) { noise(d, t, 0.03, { type: "bandpass", f0: 1700, q: 1.5, vol: 0.3 }); tone(d, 150, t, 0.06, { vol: 0.25 }); },
    air(t, d) { noise(d, t, 1.2, { type: "bandpass", f0: 1200, f1: 3000, q: 0.6, vol: 0.16, attack: 0.2, release: 0.6 }); },
    shock(t, d) { SFX.spark(t, d); tone(d, 90, t, 0.4, { type: "sawtooth", vol: 0.3, slideTo: 40, lp: 1200 }); noise(d, t, 0.2, { type: "highpass", f0: 2500, vol: 0.3 }); },
    spotted(t, d) { for (const [f, k] of [[392, 0], [415, 0.02], [588, 0.05]]) tone(d, f, t + k, 0.7, { type: "sawtooth", vol: 0.1, lp: 1800, attack: 0.01, release: 0.5 }); },
    boost(t, d) {
      noise(d, t, 1.6, { type: "bandpass", f0: 300, f1: 3500, q: 0.9, vol: 0.3, attack: 0.25, release: 1 });
      tone(d, 60, t, 1.2, { type: "sawtooth", vol: 0.1, slideTo: 200, lp: 500, attack: 0.3 });
    },
  };

  // Combat percussion at 126 bpm: low toms on a lopsided bar, a bass pulse,
  // and a dry tick. Scheduled a little ahead so frame hitches don't show.
  function tickDrums(now) {
    const k = smooth.threat;
    drums.gain.setTargetAtTime(current === "flight" ? k : 0, now, 0.3);
    if (current !== "flight" || k < 0.05) { beatAt = 0; return; }
    if (beatAt < now) { beatAt = now + 0.05; }
    while (beatAt < now + 0.2) {
      const s = beatN++ % 16, t = beatAt;
      if ([0, 3, 6, 10, 12].includes(s)) tone(drums, s === 0 ? 98 : 78, t, 0.3, { vol: 0.75, slideTo: 40, attack: 0.002, release: 0.25 });
      if (s === 4 || s === 12) noise(drums, t, 0.16, { type: "bandpass", f0: 1500, q: 0.6, vol: 0.3 });
      if (s % 2 === 0) noise(drums, t, 0.03, { type: "highpass", f0: 7000, vol: 0.07 });
      const bar = Math.floor(beatN / 32) % 4;
      if (s % 4 !== 1) tone(drums, midi([26, 26, 22, 24][bar] + 12), t, 0.12, { type: "sawtooth", vol: 0.2, lp: 420, attack: 0.004 });
      beatAt += 60 / 126 / 4;
    }
  }

  // ---------- public ----------

  function applyMode() {
    if (!started || !wanted) return;
    const now = ctx.currentTime;
    for (const m of MODES) {
      const g = layers[m].gain.gain;
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(m === wanted ? 1 : 0, now + FADE);
    }
    if (wanted !== current) {
      for (const k in timers) delete timers[k];
      layers[wanted].enter?.(now);
    }
    current = wanted;
  }

  function init() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    muteGain = gainNode(muted ? 0 : 1, ctx.destination);
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 14;
    comp.ratio.value = 4;
    comp.attack.value = 0.01;
    comp.release.value = 0.3;
    comp.connect(muteGain);
    master = gainNode(level, comp);
    musicBus = gainNode(0.22, master);
    sfxBus = gainNode(0.7, master);
    reverb = ctx.createConvolver();
    reverb.buffer = makeImpulse(3.2, 2.6);
    reverb.connect(gainNode(0.7, master));
    reverbSend = gainNode(1, reverb);
    // sfx get a light send; music layers connect their own sends
    sfxBus.connect(gainNode(0.22, reverbSend));
    noiseBuf = makeNoise("white");
    brownBuf = makeNoise("brown");
    drums = gainNode(0, master);
    drums.connect(gainNode(0.12, reverbSend));
    const cutBand = filter("bandpass", 420, 4, (cutter = gainNode(0, sfxBus)));
    osc("sawtooth", 104, cutBand);
    osc("sawtooth", 157, cutBand);
    lfo(7.3, 160, cutBand.frequency);
    layers.station = buildStation();
    layers.derelict = buildDerelict();
    layers.flight = buildFlight();
    layers.end = buildEnd();
  }

  addEventListener("keydown", (e) => {
    if (e.code !== "KeyM" || e.repeat) return;
    if (/^(INPUT|TEXTAREA)$/.test(e.target?.tagName || "")) return;
    muted = !muted;
    if (muteGain) muteGain.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.05);
  });

  return {
    start() {
      if (started) {
        ctx.resume?.();
        return;
      }
      try {
        init();
      } catch (err) {
        console.warn("audio unavailable", err);
        return;
      }
      started = true;
      ctx.resume();
      applyMode();
    },
    mode(name) {
      if (!MODES.includes(name)) return;
      wanted = name;
      applyMode();
    },
    sfx(name) {
      if (!started || muted || ctx.state !== "running" || !SFX[name]) return;
      SFX[name](ctx.currentTime + 0.01, sfxBus);
    },
    volume(v) {
      level = v;
      if (started) master.gain.setTargetAtTime(v, ctx.currentTime, 0.03);
    },
    pause(on) {
      if (started) on ? ctx.suspend() : ctx.resume();
    },
    set(param, value) {
      if (param in params) params[param] = +value || 0;
    },
    update(dt) {
      if (!started) return;
      const now = ctx.currentTime;
      const k = 1 - Math.exp(-dt * 4);
      smooth.throttle += (params.throttle - smooth.throttle) * k;
      smooth.boost += (params.boost - smooth.boost) * (1 - Math.exp(-dt * 2.5));
      smooth.threat += (params.threat - smooth.threat) * (1 - Math.exp(-dt * 1.5));
      tickDrums(now);
      cutter.gain.setTargetAtTime(current === "derelict" ? params.cutter * 0.3 : 0, now, 0.1);
      if (flight) {
        const th = smooth.throttle, b = smooth.boost;
        const pitch = 45 * (1 + th * 0.9 + b * 0.5);
        flight.o1.frequency.setTargetAtTime(pitch, now, 0.08);
        flight.o2.frequency.setTargetAtTime(pitch * 1.013, now, 0.08);
        flight.coreLP.frequency.setTargetAtTime(180 + th * 700 + b * 900, now, 0.1);
        flight.rumbleLP.frequency.setTargetAtTime(220 + th * 600 + b * 700, now, 0.1);
        flight.eng.gain.setTargetAtTime(0.5 + th * 0.5 + b * 0.25, now, 0.1);
        flight.rush.frequency.setTargetAtTime(700 + th * 1500 + b * 2000, now, 0.1);
        flight.rushGain.gain.setTargetAtTime(0.01 + th * 0.05 + b * 0.12, now, 0.12);
      }
      for (const m of MODES) if (m === current || layers[m].gain.gain.value > 0.02) layers[m].tick(now);
    },
  };
}
