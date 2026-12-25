// rooms.js - interior map definitions. A room is an ASCII grid ('#' wall,
// '.' floor, 'D' walkable door, letters resolve through `legend`), a spawn
// point in tile units, and interactables. Sizes are world units (1 tile =
// 1 wu); the renderer picks px-per-wu from the viewport.
// solid furniture chars: c console, k crate, b bunk, l locker, t table,
// '=' pipe run, m machine, r rack. walkable decor: ',' grate, '_' trench,
// '*' debris. `deck` picks the palette, `sign` the wall tile the room-name
// plate hangs on.
export const ROOMS = {
  // test map: a 3-chamber service bay - entry airlock west, a cargo
  // alcove north, an office east. 'A' airlock exit, 'C' cargo crate,
  // 'T' terminal.
  bay: {
    id: "bay",
    name: "Service Bay",
    deck: "service",
    sign: [12, 0],
    spawn: [4.5, 6.5], // just inside the airlock, south corridor
    grid: [
      "###################",
      "#ll..T.cc#.cc...r##",
      "#........#......l##",
      "#..C.....D....T.c##",
      "#........#=......##",
      "####A#####......k##",
      "#bb......#.....kk##",
      "#........#k.C...k##",
      "#k.....t.D=.....r##",
      "###################",
    ],
    legend: {
      A: { type: "exit", label: "Airlock - return to ship" },
      C: { type: "loot", label: "Cargo crate" },
      T: { type: "terminal", label: "Terminal" },
      // 'D' is a walkable hatch tile, not an interactable - prompting in
      // every doorway would be noise
    },
  },
  // Anchor Station hub: bunk/medbay/comms/workshop along the north wall,
  // concourse with dispatcher + cargo counters, hangar south.
  anchor: {
    id: "anchor",
    name: "Anchor Station",
    deck: "station",
    sign: [9, 4],
    spawn: [2.5, 2.5], // bunk
    grid: [
      "#####################",
      "#B.bb#M.mm#Occc#Wtt.#",
      "#....#....#...c#...r#",
      "#l..k#t..l#....#k...#",
      "##D####D####D####D###",
      "#..==...==...==...==#",
      "#l..cc...+......kk..#",
      "#....R...+.....C..k.#",
      "#...__..+.t........m#",
      "#k.t.t...+....kk....#",
      "#.......,+,.........#",
      "#########D###########",
      "#.kk......,,,,,..mm.#",
      "#H.,...........,,...#",
      "#.........P.....==.k#",
      "#........,,.....=...#",
      "#####################",
    ],
    legend: {
      B: { type: "npc", label: "Bunk", say: "Bunk - rest logged, kit stowed" },
      M: { type: "npc", label: "Medbay", act: "medbay", say: "Medbay" },
      O: { type: "terminal", label: "Comms", act: "decode", say: "Comms - signal decode" },
      W: { type: "npc", label: "Workshop", act: "shop", say: "Tavi's bench" },
      R: { type: "npc", label: "Dispatcher Rhea", act: "board", say: "Rhea: 'Routine run to Delta relay - interested?'" },
      C: { type: "terminal", label: "Cargo counter", act: "manifest", say: "Cargo manifest" },
      H: { type: "npc", label: "Hangar crew", say: "Crew chief: 'She's fueled and clamped'" },
      P: { type: "exit", label: "Board ship - launch" },
    },
  },
  // remote delivery stop: airlock + depot office with a handoff terminal
  delta: {
    id: "delta",
    name: "Delta Relay Depot",
    deck: "depot",
    sign: [5, 0],
    spawn: [5.5, 6.5],
    grid: [
      "###########",
      "#..l.T.cc.#",
      "#......l..#",
      "#..C..k...#",
      "#......*..#",
      "####A######",
      "#.,.......#",
      "#.k..P..k.#",
      "#..,...._.#",
      "###########",
    ],
    legend: {
      A: { type: "exit", label: "Airlock - back to ship" },
      T: { type: "terminal", label: "Handoff terminal", act: "deliver" },
      C: { type: "loot", label: "Spare parts" },
      P: { type: "npc", label: "Depot master", say: "Depot master: 'Sign the manifest and get clear'" },
    },
  },
  // boardable encounter: three rooms, breached spine, two loot lockers
  derelict: {
    id: "derelict",
    name: "Derelict Freighter",
    deck: "rust",
    sign: [7, 0],
    airless: true, // suit oxygen drains while aboard
    drones: [[4.5, 9.5, 12.5, 9.5]], // patrol pairs [x1,y1,x2,y2]
    survivors: [[12.5, 1.5]], // trapped crew waiting in the top room
    spawn: [2.5, 8.5],
    grid: [
      "###############",
      "#....T.....c..#",
      "#.*..........k#",
      "###.###########",
      "#*..#",
      "#.C.#",
      "#.*.#",
      "##A##",
      "#..*#",
      "#k.....F..C...#",
      "#.*..X.*...mm.#",
      "###############",
    ],
    legend: {
      A: { type: "exit", label: "Airlock - back to ship" },
      C: { type: "loot", label: "Salvage locker", act: "loot" },
      T: { type: "terminal", label: "Black box", act: "intel", say: "Black box - last entry: 'drag current took the tail'" },
      // F fire tile and X spark tile are hazards, handled by the engine
    },
  },
  // tiny encounter: an escape pod, one cabin, one stash
  pod: {
    id: "pod",
    name: "Escape Pod",
    deck: "pod",
    sign: [4, 0],
    airless: true,
    spawn: [3.5, 4.5],
    grid: [
      "#########",
      "#l..C..c#",
      "#.......#",
      "###.#####",
      "#*..A..m#",
      "#.......#",
      "#########",
    ],
    legend: {
      A: { type: "exit", label: "Airlock - back to ship" },
      C: { type: "loot", label: "Emergency stash", act: "loot" },
    },
  },
};
