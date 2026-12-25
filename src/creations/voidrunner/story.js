// Chapter One: the Blackbird signal.
//
// The whole plot is this table. Each beat names the mode it is played in,
// where the player starts when the game loads or retries it, the objective,
// the marker the mode should highlight, radio lines on entry, and the events
// that advance it. Modes only emit events ("talk:rhea", "dock:delta",
// "kill:raiders"); they never decide plot.
//
// An event's spec: { say, talk?, flag?, next?, refit?, choice? }. `talk` lines
// stop the player and finish before `next`; otherwise they play as radio while
// the next beat starts.
//
// Who was aboard: forty. Hale took 28 in the boats. Eleven were in Orren's
// section when Hale cut it loose; five lived. Mags makes forty.

export const CRAWL = [
  "The colony carrier Blackbird stopped answering six years ago. Forty aboard.",
  "The search ran eleven days. The insurance ran out on the twelfth.",
  "You fly freight out of Anchor Station. It is 05:40 and dispatch has called twice.",
];

const breaker = (other) => (s) =>
  s.flags[other]
    ? { say: [["KITE", "That's the main bus. Doors, lights, air. Give it a minute before you take anything off."], ["KITE", "There's a heartbeat in the medbay. Also something moving that doesn't have one."]], next: "mags" }
    : { say: [["KITE", "One bus up. The other box is at the opposite end of the ship, because of course it is."]] };

export const BEATS = {
  wake: {
    mode: "station", spawn: "bunk", target: "rhea",
    objective: "See Rhea in Dispatch",
    enter: [["KITE", "You're up. Rhea wants you in Dispatch: out the door, past the mess, on the left."]],
    on: {
      "talk:rhea": {
        talk: true,
        say: [
          ["RHEA", "Medical crate for Delta Transfer. Insulin, mostly. They run out on Thursday."],
          ["YOU", "It's Wednesday."],
          ["RHEA", "Which is why I called twice. Also, relay four stopped talking at two this morning. It's on your way. Look at it, tell me what broke, don't fix it."],
          ["YOU", "Why don't I fix it?"],
          ["RHEA", "Because last time you fixed something I got a letter. Crate's in the cargo bay, tag MED-07."],
        ],
        next: "crate",
      },
    },
  },
  crate: {
    mode: "station", spawn: "bunk", target: "crate",
    objective: "Collect crate MED-07 from the cargo bay",
    on: { "use:crate": { flag: "crate", say: [["KITE", "Loaded. Forty-one kilos. Tavi has us on pad 2 and is pretending not to wait."]], next: "board" } },
  },
  board: {
    mode: "station", spawn: "hangar", target: "ship",
    objective: "Board the Kestrel on pad 2",
    on: { "use:ship": { next: "relay" } },
  },
  relay: {
    mode: "flight", spawn: "anchor", target: "relay",
    objective: "Take a look at relay four",
    enter: [
      ["KITE", "Clear of the station. W opens the throttle, Shift burns the boost, and the relay's marked."],
      ["KITE", "Somebody's dumped loose freight along here. Fly through it and I'll pull it in."],
    ],
    on: {
      "scan:relay": {
        say: [
          ["KITE", "Not a fault. The mast's been cut. Clean, with a torch, by someone who took the copper too."],
          ["KITE", "And two ships just lit their engines behind that rock. Space to dodge. Left mouse for the obvious."],
        ],
        next: "scav",
      },
    },
  },
  scav: {
    mode: "flight", spawn: "relay", target: "raiders",
    objective: "Fight off the scavengers",
    on: {
      "kill:raiders": {
        say: [["KITE", "That's both. Gnaw paint. They don't normally come in this far."], ["YOU", "Did we lose any insulin?"], ["KITE", "One vial. I'm choosing to call that a success."]],
        next: "toDelta",
      },
    },
  },
  toDelta: {
    mode: "flight", spawn: "relay", target: "delta",
    objective: "Deliver the crate to Delta Transfer",
    on: {
      "dock:delta": {
        talk: true, refit: true,
        say: [
          ["VESS", "Kestrel, you beautiful thing. Medics are already in the corridor. Two of them are running."],
          ["VESS", "Before you go. With relay four down I turned our own receiver up, and there's a voice under the noise. It's an old carrier code. Listen."],
          ["SIGNAL", "...Blackbird, CCV four-one-seven. Forty aboard. Message four hundred and twelve..."],
          ["YOU", "That's a recording. That has to be a recording."],
          ["VESS", "Yesterday it said four hundred and eleven."],
          ["KITE", "I have a bearing. It's inside the Graveyard. It is not on our way home, and you have already made up your mind."],
        ],
        next: "signal",
      },
    },
  },
  signal: {
    mode: "flight", spawn: "delta", target: "blackbird",
    objective: "Follow the signal into the Graveyard",
    enter: [["KITE", "Lots of rock in there and some of it is mined. The mines are the ones that blink."]],
    on: { "dock:blackbird": { say: [["KITE", "Sealed to the forward airlock. There's no air on the other side, so what's in the suit is what you've got."]], next: "power" } },
  },
  power: {
    mode: "derelict", spawn: "airlock", target: "breakers",
    objective: "Close both breaker boxes: engineering and cargo",
    enter: [["KITE", "Two breaker boxes. A is aft in engineering, B is in the cargo hold. Follow the green strips, and use the air racks when you pass them."]],
    on: {
      "use:breakerA": (s) => ({ flag: "breakerA", ...breaker("breakerB")(s) }),
      "use:breakerB": (s) => ({ flag: "breakerB", ...breaker("breakerA")(s) }),
    },
  },
  mags: {
    mode: "derelict", spawn: "airlock", target: "mags",
    objective: "Find whoever is in the medbay",
    enter: [["KITE", "The thing moving is a hull cutter. Salvage drone, somebody left it switched on. It hears running and it sees lamps."], ["KITE", "C to crouch, F to kill your lamp. The suit has a shock charge. One."]],
    on: {
      "talk:mags": {
        flag: "mags", talk: true,
        say: [
          ["MAGS", "You're quite tall for a hallucination."],
          ["YOU", "I'm a courier."],
          ["MAGS", "That's worse, they never come this far. Mags. Comms. I wake up, I read out the message, I go back in the box. Four hundred and twelve days of being awake. The rest I slept through."],
          ["YOU", "You said forty aboard."],
          ["MAGS", "There were. The reactor went, and Hale took twenty-eight of them in the boats. There were eleven more back aft with Orren. Hale cut the section off with them still in it. He wrote it down as a fault."],
          ["MAGS", "The flight recorder says otherwise. It's on the bridge. I've never been able to lift it out by myself."],
        ],
        next: "recorder",
      },
    },
  },
  recorder: {
    mode: "derelict", spawn: "medbay", target: "recorder",
    objective: "Pull the flight recorder on the bridge",
    enter: [["MAGS", "I'll walk behind you. If the drone comes, I've had practice standing still."]],
    on: {
      "use:recorder": {
        flag: "recorder",
        say: [["KITE", "Three ships coming in, and they've clamped us to the wreck. I can't undock."], ["MAGS", "Manual release is in the cargo hold, far end, by the breaker. They'll be cutting through to the deck by now."]],
        next: "clamps",
      },
    },
  },
  clamps: {
    mode: "derelict", spawn: "bridge", target: "clamp",
    objective: "Release the docking clamp in the cargo hold",
    on: { "use:clamp": { flag: "clamp", say: [["KITE", "Clamp's off. Come home. Quickly would be nice."]], next: "escape" } },
  },
  escape: {
    mode: "derelict", spawn: "cargo", target: "airlock",
    objective: "Get back to the airlock",
    on: { "use:airlock": { refit: true, next: "ambush" } },
  },
  ambush: {
    mode: "flight", spawn: "blackbird", target: "raiders",
    objective: "Break through the Gnaw",
    enter: [
      ["ORREN", "Courier. My name's Orren. You have a box of mine."],
      ["MAGS", "Orren? You're dead. I read your name out every morning."],
      ["ORREN", "Hello, Mags. Five of us walked out of that section. Put the recorder outside and nobody has to be clever."],
      ["KITE", "The long one with the lamp takes a moment to aim. Put a rock in between."],
    ],
    on: { "kill:raiders": { say: [["ORREN", "That was most of my friends. All right. I'll come myself."]], next: "orren" } },
  },
  orren: {
    mode: "flight", spawn: "blackbird", target: "raiders",
    objective: "Stop the Tithe",
    enter: [
      ["MAGS", "That's our tail. That's the bit Hale cut off. He's built a ship out of it."],
      ["KITE", "Armoured everywhere that matters. Take the four turrets and it'll have to open its vents to breathe."],
    ],
    on: {
      "down:orren": {
        say: [
          ["KITE", "Its reactor's scrammed. It's drifting. You could finish it from here."],
          ["ORREN", "Six people died back here with the lights off. I only want it said out loud, by somebody they'll believe."],
          ["MAGS", "It's all on the recorder. We could just send him a copy."],
        ],
        choice: [
          { label: "Send Orren the recording", flag: "spared", say: [["ORREN", "...That's his voice. That's him giving the order."], ["ORREN", "Go home, courier. Nobody will follow you."]] },
          { label: "Finish it", flag: "finished", say: [["KITE", "It's done."], ["MAGS", "I'll have to start reading his name out again."]] },
        ],
        next: "home",
      },
    },
  },
  home: {
    mode: "flight", spawn: "blackbird", target: "anchor",
    objective: "Take Mags back to Anchor Station",
    enter: [["MAGS", "Is the mess still doing that awful coffee?"], ["KITE", "It has got worse."], ["MAGS", "Good. Good."]],
    on: { "dock:anchor": { next: "debrief" } },
  },
  debrief: {
    mode: "station", spawn: "hangar", target: "rhea",
    objective: "Take Mags to Rhea",
    enter: [["TAVI", "You've dented my ship. Who's this?"], ["MAGS", "Mags. I used to have your locker."]],
    on: {
      "talk:rhea": {
        talk: true,
        say: [
          ["RHEA", "You're late, relay four's in pieces, and Delta says you were wonderful, so I assume you've..."],
          ["MAGS", "Hello, Rhea. You kept the lamp on."],
          ["RHEA", "...I change the bulb on Sundays."],
          ["MAGS", "Hale's got twenty-eight people out there and he's been lying to them for six years. It's all in the box."],
          ["RHEA", "Then we'd better go and fetch them. Sit down, both of you. I have to work out how to invoice this."],
        ],
        next: "end",
      },
    },
  },
  end: { mode: "end" },
};

// Optional lines for anything that isn't driving the current beat.
const AMBIENT = {
  "talk:rhea": () => ({ say: [["RHEA", "Still here? The crate isn't."]] }),
  "talk:tavi": (f) => ({
    refit: true,
    say: f.recorder
      ? [["TAVI", "That's a scorch mark, that's a scorch mark, and that is a tooth. Leave it with me."]]
      : [["TAVI", "She pulls left under boost. I've stopped it twice, so now I think it's personality."], ["TAVI", "Bring me scrap and I'll bolt on something useful."]],
  }),
  "talk:len": (f) => ({
    say: f.crate
      ? [["LEN", "Pad 2, you're clear. Mind the hose. Everybody says they've seen the hose."]]
      : [["LEN", "Relay four's off my board. Second one this month. Rhea says birds. I said Rhea, it's space."]],
  }),
  "talk:cook": () => ({ say: [["COOK", "Coffee's hot. I'll not describe it further than that."]] }),
  "use:window": () => ({ say: [["YOU", "Calder. There's a storm down there older than the station."]] }),
  "use:locker": () => ({ say: [["YOU", "Spare gloves. Someone's initials scratched inside the door: M.O., six years back."]] }),
  "use:log": (f, mode) => ({
    say: mode === "derelict"
      ? [["LOG", "Hale sealed the aft section at 03:12. The fault was logged at 03:40. I checked the clock twice. I have nobody to tell."]]
      : [["LOG", "Notice: whoever is taking bulbs from the memorial lamp store, it was funny once. R."]],
  }),
};

export function createStory(game, ui) {
  const flags = {};
  let beat = null, id = null, busy = false, epoch = 0;

  async function start(nextId, { reload = false } = {}) {
    const mine = ++epoch;
    id = nextId;
    beat = BEATS[id];
    busy = false;
    game.checkpoint(id, flags);
    if (beat.mode === "end") return game.end();
    if (reload || beat.mode !== game.mode) await game.setMode(beat.mode, beat.spawn);
    if (mine !== epoch) return;
    ui.objective(beat.objective);
    game.onBeat(beat, id);
    if (beat.enter) ui.say(beat.enter, { radio: true });
  }

  async function run(spec) {
    const mine = epoch;
    const live = () => mine === epoch;
    if (spec.next) busy = true;
    if (spec.flag) flags[spec.flag] = true;
    const wait = spec.talk || spec.choice;
    if (wait) await new Promise((r) => ui.say(spec.say || [], { radio: !spec.talk, then: r }));
    else ui.say(spec.say || [], { radio: true });
    if (!live()) return;
    if (spec.choice) {
      const c = spec.choice[await ui.choose(spec.choice.map((o) => o.label))];
      if (!live()) return;
      flags[c.flag] = true;
      ui.say(c.say, { radio: true });
    }
    if (spec.refit) await game.refit();
    if (live() && spec.next) start(spec.next);
  }

  return {
    flags,
    get beat() { return beat; },
    get id() { return id; },
    start,
    // drop whatever was mid-sentence, e.g. before a retry
    abandon() { epoch++; busy = false; },
    setFlags(next) {
      for (const k of Object.keys(flags)) delete flags[k];
      Object.assign(flags, next);
    },
    // true when the plot answered the event
    emit(ev) {
      if (busy) return false;
      const h = beat?.on?.[ev];
      const spec = typeof h === "function" ? h(this) : h;
      if (spec) { run(spec); return true; }
      const amb = AMBIENT[ev]?.(flags, beat?.mode);
      if (amb) run({ ...amb, talk: true });
      return false;
    },
    // flags an honest run would carry on reaching a beat, for ?beat= jumps
    flagsAt(toId) {
      const order = Object.keys(BEATS), at = order.indexOf(toId), out = {};
      const after = { crate: "board", breakerA: "mags", breakerB: "mags", mags: "recorder", recorder: "clamps", clamp: "escape", spared: "home" };
      for (const [f, by] of Object.entries(after)) if (at >= order.indexOf(by)) out[f] = true;
      return out;
    },
  };
}
