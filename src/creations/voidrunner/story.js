// Chapter One: The Blackbird Signal.
//
// The whole plot is this table. Each beat names the mode it is played in,
// where the player spawns if the game jumps straight to it, the objective
// line, the marker id the mode should highlight, lines spoken on entry,
// and the events that advance it. Modes only emit events ("talk:rhea",
// "use:crate", "dock:delta", "kill:raiders"); they never decide plot.

export const CRAWL = [
  "Six years ago the colony carrier BLACKBIRD went dark in the Drift with forty people aboard.",
  "The search lasted eleven days. Then the insurers called it, and everyone moved on.",
  "You run cargo out of Anchor Station. Small jobs, clean runs. Nobody asks a courier to be a hero.",
  "Tonight, one by one, the beacons around Delta Transfer started going quiet.",
];

const breaker = (other) => (s) =>
  s.flags[other]
    ? {
        say: [
          ["KITE", "Both breakers closed. Power's coming back through the spine."],
          ["KITE", "Runner... I have a heartbeat. Medbay, aft section."],
        ],
        next: "mags",
      }
    : { say: [["KITE", "One down. The other panel should be on the far side of the deck."]] };

export const BEATS = {
  wake: {
    mode: "station", spawn: "bunk", target: "rhea",
    objective: "Report to Rhea at Dispatch",
    enter: [["KITE", "Morning, runner. Rhea has pinged you twice. Dispatch is down the corridor, past the mess."]],
    on: {
      "talk:rhea": {
        say: [
          ["RHEA", "There you are. Delta Transfer needs a medical crate, and they need it before their next shift change."],
          ["RHEA", "Their beacon dropped off my board an hour ago. Probably a dead relay. Probably."],
          ["YOU", "And if it isn't a dead relay?"],
          ["RHEA", "Then you turn around and come home. Cargo Bay is next to the hangar. Tag reads MED-07."],
        ],
        next: "crate",
      },
    },
  },
  crate: {
    mode: "station", spawn: "bunk", target: "crate",
    objective: "Collect crate MED-07 from the Cargo Bay",
    on: {
      "use:crate": {
        flag: "crate",
        say: [["KITE", "MED-07 secured and strapped down. Kestrel is fuelled on Pad 2."]],
        next: "board",
      },
    },
  },
  board: {
    mode: "station", spawn: "hangar", target: "ship",
    objective: "Board the Kestrel on Pad 2",
    on: { "use:ship": { next: "toDelta" } },
  },
  toDelta: {
    mode: "flight", spawn: "anchor", target: "delta",
    objective: "Fly to Delta Transfer",
    enter: [
      ["KITE", "Clear of Anchor. Delta Transfer is marked. W to throttle up, Shift to boost."],
      ["KITE", "Mouse steers, W and S set throttle, Shift to boost. Press F inside the docking ring."],
    ],
    on: {
      "dock:delta": {
        say: [
          ["VESS", "Kestrel, this is Delta. Thank the void. Our relays have been eating static all night."],
          ["VESS", "Crate received. The medics say thank you. You're the first ship through since yesterday."],
          ["VESS", "Listen. Our receivers caught something under the static. An old carrier code. Sending it over."],
          ["KITE", "Decoding. Signature matches registry entry BLACKBIRD. Reported lost six years ago."],
          ["SIGNAL", "...this is the Blackbird... forty aboard... batteries failing... is anyone..."],
          ["YOU", "That's a live voice."],
          ["KITE", "Source triangulated inside the Graveyard field. It's off our route, runner. Your call."],
        ],
        next: "signal",
      },
    },
  },
  signal: {
    mode: "flight", spawn: "delta", target: "blackbird",
    objective: "Investigate the signal in the Graveyard field",
    on: {
      "dock:blackbird": {
        say: [["KITE", "Hard seal on the forward airlock. Suit oxygen is good for a few minutes, so don't sightsee."]],
        next: "power",
      },
    },
  },
  power: {
    mode: "derelict", spawn: "airlock", target: "breakers",
    objective: "Restore power: close both breakers",
    enter: [["KITE", "Main power's dead. I read two breaker panels, one in engineering and one along the cargo spine. Your suit light is on."]],
    on: {
      "use:breakerA": (s) => ({ flag: "breakerA", ...breaker("breakerB")(s) }),
      "use:breakerB": (s) => ({ flag: "breakerB", ...breaker("breakerA")(s) }),
    },
  },
  mags: {
    mode: "derelict", spawn: "airlock", target: "mags",
    objective: "Find the survivor in the Medbay",
    on: {
      "talk:mags": {
        flag: "mags",
        say: [
          ["MAGS", "You're... real. I stopped trusting the voices months ago."],
          ["MAGS", "Mags. Comms officer. I'm the one who's been shouting into that relay."],
          ["YOU", "Your signal said forty aboard. Where are the others?"],
          ["MAGS", "Gone in the lifeboats when the reactor scrammed. Captain Hale took them. He left me to keep the beacon lit."],
          ["MAGS", "Take the flight recorder from the bridge. It shows where he went, and what he did to Orren's section."],
        ],
        next: "recorder",
      },
    },
  },
  recorder: {
    mode: "derelict", spawn: "airlock", target: "recorder",
    objective: "Pull the flight recorder on the bridge",
    on: {
      "use:recorder": {
        flag: "recorder",
        say: [
          ["KITE", "Recorder secured. Runner, I have drive signatures closing on the Blackbird."],
          ["MAGS", "Gnaw. They've circled this wreck for weeks. Back to your ship. I'm right behind you."],
        ],
        next: "escape",
      },
    },
  },
  escape: {
    mode: "derelict", spawn: "airlock", target: "airlock",
    objective: "Get back to the airlock",
    on: { "use:airlock": { next: "ambush" } },
  },
  ambush: {
    mode: "flight", spawn: "blackbird", target: "raiders",
    objective: "Survive the Gnaw ambush",
    enter: [
      ["ORREN", "Courier. You're carrying something that belongs to me."],
      ["ORREN", "That recorder is the only proof of what Hale did to my people. Hand it over with the woman, and fly home."],
      ["MAGS", "Don't. Orren will sell the lifeboat route to anyone who pays."],
      ["KITE", "Three raiders inbound. Weapons free. Click to fire."],
    ],
    on: {
      "kill:raiders": {
        say: [
          ["ORREN", "Run home, courier. Hale's lifeboats can't hide from me forever. Neither can you."],
          ["KITE", "Raiders breaking off. Anchor Station is marked."],
        ],
        next: "home",
      },
    },
  },
  home: {
    mode: "flight", spawn: "blackbird", target: "anchor",
    objective: "Return to Anchor Station",
    on: { "dock:anchor": { next: "debrief" } },
  },
  debrief: {
    mode: "station", spawn: "hangar", target: "rhea",
    objective: "Bring Mags to Rhea",
    enter: [["TAVI", "Wings still attached and everything. Who's your passenger?"], ["MAGS", "Someone this station buried six years ago."]],
    on: {
      "talk:rhea": {
        say: [
          ["RHEA", "One medical crate, one six-year-dead carrier, and a Gnaw warlord on my comms. Some 'probably'."],
          ["MAGS", "Hello, Rhea. It's been a long time."],
          ["RHEA", "...Mags? We held your memorial in this room."],
          ["MAGS", "Then you'll want to hear this recorder. Hale didn't lose the Blackbird. He scuttled it, and cut Orren's section loose to die."],
          ["RHEA", "Thirty-nine people in lifeboats, and two men hunting them for different reasons."],
          ["RHEA", "Get some sleep, runner. Tomorrow you're not a courier anymore."],
        ],
        next: "end",
      },
    },
  },
  end: { mode: "end" },
};

// Optional lines for anything that isn't driving the current beat.
const AMBIENT = {
  "talk:rhea": () => [["RHEA", "Clock's running, runner. Paperwork doesn't deliver itself."]],
  "talk:tavi": (f) =>
    f.recorder
      ? [["TAVI", "Scorch marks on the dorsal plating. You'll tell me the story or I'll invent a worse one."]]
      : [["TAVI", "Thrusters tuned, shields patched. Bring her home with all the wings."], ["TAVI", "That throttle isn't a suggestion, by the way."]],
  "talk:len": (f) =>
    f.crate
      ? [["LEN", "Pad 2's clear. Kestrel's warm. Go on."]]
      : [["LEN", "Rhea's in a mood. Beacon board's gone half dark and nobody knows why."]],
  "talk:cook": () => [["YOU", "Synth-coffee, still warm. Somebody left a note: 'For the runner. Don't be late. -R'"]],
  "use:window": () => [["KITE", "Calder's storms are up tonight. The Drift glitters when they are."]],
  "use:locker": () => [["YOU", "Old flight jacket, a dead comm unit, and a photo of Anchor before the expansion."]],
  "use:log": () => [["SIGNAL", "Personal log, deck two: 'Hale sealed Orren's section and called it a fault. I watched him do it.'"]],
};

export function createStory(game, ui) {
  const flags = {};
  let beat = null;
  let id = null;

  function start(nextId) {
    id = nextId;
    beat = BEATS[id];
    try { localStorage.setItem("voidrunner.beat", id); } catch {}
    if (beat.mode === "end") return game.end();
    const go = beat.mode !== game.mode ? game.setMode(beat.mode, beat.spawn) : Promise.resolve();
    go.then(() => {
      ui.objective(beat.objective);
      game.onBeat(beat, id);
      if (beat.enter) ui.say(beat.enter);
    });
  }

  return {
    flags,
    get beat() { return beat; },
    get id() { return id; },
    start,
    // true when the event advanced or was answered by the plot
    emit(ev) {
      const h = beat?.on?.[ev];
      const spec = typeof h === "function" ? h(this) : h;
      if (!spec) {
        const amb = AMBIENT[ev];
        if (amb) ui.say(amb(flags));
        return false;
      }
      if (spec.flag) flags[spec.flag] = true;
      ui.say(spec.say || [], spec.next ? () => start(spec.next) : null);
      return true;
    },
    // which beats have happened, so a jump to a later beat sets earlier flags
    seed(toId) {
      const order = Object.keys(BEATS);
      const set = { crate: "board", breakerA: "mags", breakerB: "mags", mags: "recorder", recorder: "escape" };
      for (const [f, by] of Object.entries(set)) if (order.indexOf(toId) >= order.indexOf(by)) flags[f] = true;
    },
  };
}
