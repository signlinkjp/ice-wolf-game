/**
 * Build 41: the per-match layout.
 *
 * Until Build 40 a stage's stairs, warps, gates and switch candidates were
 * authored once, so every match on a stage was laid out exactly the same. This
 * module derives a fresh copy of the stage for every kickoff:
 *
 *   * the halls, their walls, the props and the gimmick stay the stage's own —
 *     a stage still looks like itself,
 *   * stairs, warps and gates are placed on open ice with a minimum distance
 *     from each other (stair <-> warp stays 12 m, warp <-> warp 12 m, gates
 *     12 m apart, every zone clear of walls and of a room / maze),
 *   * the switch candidates follow with their own spacing (5 m apart, 4 m from
 *     stairs and warps, 2.5 m from a gate),
 *   * the amusement park grows a new giant maze somewhere open on one floor,
 *     with a dead-end filled route from its entrance to its goal,
 *   * the park's ferris wheel and coaster stations are placed too.
 *
 * Everything here is DOM-free and Three.js-free: the unit tests build hundreds
 * of layouts in Node and walk them with the same nav grid the game uses.
 */
import { ARENA, ACTOR, PAD, PLACE } from '../config.js';
import {
  isWalkable,
  floorBounds,
  rectBounds,
  pointInRect,
  wallsForFloor,
  circleHitsRect,
  lineClear,
} from './geometry.js';

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function cloneWalls(stage) {
  return {
    f1: stage.walls.f1.map((r) => ({ ...r })),
    f2: stage.walls.f2.map((r) => ({ ...r })),
  };
}

/** A deep-enough copy: every list is rebuilt, the plain data is copied. */
export function cloneStage(stage) {
  return {
    ...stage,
    floors: {
      1: (stage.floors[1] || []).map((r) => ({ ...r })),
      2: (stage.floors[2] || []).map((r) => ({ ...r })),
    },
    walls: cloneWalls(stage),
    stairs: (stage.stairs || []).map((s) => ({ ...s })),
    warps: (stage.warps || []).map((w) => ({ ...w })),
    gates: (stage.gates || []).map((g) => ({ ...g })),
    pads: (stage.pads || []).map((p) => ({ ...p })),
    switchSpots: (stage.switchSpots || []).map((s) => ({ ...s })),
    props: (stage.props || []).map((p) => ({ ...p })),
    spawns: (stage.spawns || []).map((s) => ({ ...s })),
    gimmick: stage.gimmick ? JSON.parse(JSON.stringify(stage.gimmick)) : null,
    attractions: [],
    maze: null,
  };
}

/** Is (x,z) at least `r` from every wall of that floor? */
export function clearOfWalls(stage, floor, x, z, r = PLACE.wallClear) {
  return isWalkable(stage, floor, x, z, r);
}

/**
 * A coarse pool of open metres on one floor, for rejection sampling. The jitter
 * comes from the match's own rng, so the host and every guest derive exactly the
 * same layout from one seed.
 */
export function openPool(stage, floor, rng = Math.random, step = 2, radius = PLACE.wallClear) {
  const b = floorBounds(stage, floor);
  const out = [];
  for (let x = b.x0 + 2.2; x <= b.x1 - 2.2; x += step) {
    for (let z = b.z0 + 2.2; z <= b.z1 - 2.2; z += step) {
      const px = x + (rng() - 0.5) * step * 0.8;
      const pz = z + (rng() - 0.5) * step * 0.8;
      if (isWalkable(stage, floor, px, pz, radius)) out.push({ x: px, z: pz, floor });
    }
  }
  return out;
}

function pick(rng, list) {
  return list[Math.floor(rng() * list.length)];
}

function shuffle(list, rng) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Rejection sample one point that keeps every distance in `rules` and every
 * `avoid` rectangle. Returns null when the pool has no room (the caller then
 * keeps the authored point).
 */
function sample(pool, rng, rules, avoid = []) {
  for (let i = 0; i < pool.length; i += 1) {
    const p = pool[i];
    if (avoid.some((rect) => rect.floor === p.floor && pointInRect(p.x, p.z, rect))) continue;
    let ok = true;
    for (const rule of rules) {
      if (rule.other.floor !== p.floor) continue;
      if (dist(p, rule.other) < rule.min) { ok = false; break; }
    }
    if (ok) return p;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* The giant maze (amusement park)                                     */
/* ------------------------------------------------------------------ */

/**
 * A perfect maze on a cell grid: every cell is reachable from every other and
 * about a third of them dead-end, so the route from the entrance to the goal is
 * different every match. Walls are real geometry (the same 0.9 m inner walls
 * as the rest of the stage) added to the floor's wall list.
 */
export function carveMaze(stage, rng, { x, z, floor, cols = 6, rows = 6, cell = 3.2 }) {
  const x0 = x - (cols * cell) / 2;
  const z0 = z - (rows * cell) / 2;
  const cells = Array.from({ length: cols * rows }, (_, i) => ({
    i,
    c: i % cols,
    r: Math.floor(i / cols),
    links: new Set(),
    seen: false,
  }));
  const at = (c, r) => (c < 0 || r < 0 || c >= cols || r >= rows ? null : cells[r * cols + c]);
  const stack = [cells[0]];
  cells[0].seen = true;
  while (stack.length) {
    const cur = stack[stack.length - 1];
    const options = [];
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = at(cur.c + dc, cur.r + dr);
      if (n && !n.seen) options.push(n);
    }
    if (!options.length) { stack.pop(); continue; }
    const next = pick(rng, options);
    cur.links.add(next.i);
    next.links.add(cur.i);
    next.seen = true;
    stack.push(next);
  }

  const t = 0.5;
  const wallRects = [];
  const pushWall = (cx, cz, w, d) => {
    if (w <= 0 || d <= 0) return;
    wallRects.push({ x: cx, z: cz, w, d, kind: 'maze', floor });
  };
  for (const cellInfo of cells) {
    const { c, r } = cellInfo;
    const cx = x0 + (c + 0.5) * cell;
    const cz = z0 + (r + 0.5) * cell;
    // North wall (between this cell and the one above).
    if (r === 0 || !cellInfo.links.has(at(c, r - 1).i)) {
      pushWall(cx, cz - cell / 2, cell + t, t);
    }
    // West wall.
    if (c === 0 || !cellInfo.links.has(at(c - 1, r).i)) {
      pushWall(cx - cell / 2, cz, t, cell + t);
    }
  }
  // The far boundary: the last column's east side and the last row's south side.
  for (let r = 0; r < rows; r += 1) {
    const cz = z0 + (r + 0.5) * cell;
    pushWall(x0 + (cols - 0.5) * cell, cz, t / 2, cell + t);
  }
  for (let c = 0; c < cols; c += 1) {
    const cx = x0 + (c + 0.5) * cell;
    pushWall(cx, z0 + (rows - 0.5) * cell, cell + t, t / 2);
  }
  // An entrance in the west wall's first cell and a goal in the east wall's
  // last cell: the route between them is the maze itself.
  const startCell = cells[0];
  const goalCell = cells[cells.length - 1];
  const start = { x: x0 + 0.15, z: z0 + 0.5 * cell, floor };
  const goal = { x: x0 + cols * cell - 0.15, z: z0 + (rows - 0.5) * cell, floor };
  // Punch the openings by trimming the two walls that carry them.
  const openingFor = (pt) => wallRects.filter((w) => pointInRect(pt.x, pt.z, w));
  for (const w of openingFor(start)) {
    if (w.w > w.d) w.w -= Math.min(w.w, cell * 0.55);
    else w.d -= Math.min(w.d, cell * 0.55);
  }
  for (const w of openingFor(goal)) {
    if (w.w > w.d) w.w -= Math.min(w.w, cell * 0.55);
    else w.d -= Math.min(w.d, cell * 0.55);
  }
  return {
    rect: { x, z, w: cols * cell, d: rows * cell, floor },
    cols,
    rows,
    cell,
    start,
    goal,
    deadEnds: cells.filter((c) => c.links.size === 1).length,
    walls: wallRects,
    startCell: startCell.i,
    goalCell: goalCell.i,
    links: cells.map((c) => [...c.links]),
  };
}

/** Keep clear of the maze's whole footprint when placing objectives. */
function mazeRect(stage) {
  return stage.maze ? [{ ...stage.maze.rect, floor: stage.maze.rect.floor }] : [];
}

export function insideMaze(stage, x, z) {
  if (!stage.maze) return false;
  const r = stage.maze.rect;
  return pointInRect(x, z, r) || pointInRect(x, z, { ...r, w: r.w + 2, d: r.d + 2 });
}

/** Try to grow a maze on the open floor with the most room for one. */
function placeMaze(stage, rng) {
  if (stage.id !== 'park') return null;
  const size = 6;
  const cell = 3.2;
  const need = size * cell + 3;
  // Build 42: the maze never swallows something that is not re-placed after it.
  // Stairs, warps, gates and switches are laid out after the maze and keep
  // clear of it by themselves; the authored pads, props and the player's own
  // spawn are fixed points, and Build 41 could bury a speed pad inside the
  // walls (the 12-03 tuning pass found one).
  const keepClear = [
    ...(stage.pads || []),
    ...(stage.props || []),
    ...(stage.playerSpawn ? [stage.playerSpawn] : []),
  ].filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.z));
  const margin = 2.2;
  const options = [];
  for (const floor of [1, 2]) {
    const b = floorBounds(stage, floor);
    for (let x = b.x0 + need / 2 + 2; x <= b.x1 - need / 2 - 2; x += 2) {
      for (let z = b.z0 + need / 2 + 2; z <= b.z1 - need / 2 - 2; z += 2) {
        const rect = { x, z, w: need, d: need, floor };
        let blocked = 0;
        for (let i = 0; i <= 8; i += 1) {
          for (let j = 0; j <= 8; j += 1) {
            const px = rect.x - rect.w / 2 + (rect.w * i) / 8;
            const pz = rect.z - rect.d / 2 + (rect.d * j) / 8;
            if (!isWalkable(stage, floor, px, pz, 0.6)) blocked += 1;
          }
        }
        if (blocked) continue;
        if (keepClear.some((p) => pointInRect(p.x, p.z, { ...rect, w: rect.w + margin * 2, d: rect.d + margin * 2 }))) continue;
        options.push({ x, z, floor });
      }
    }
  }
  if (!options.length) return null;
  const spot = pick(rng, options);
  return carveMaze(stage, rng, { ...spot, cols: size, rows: size, cell });
}

/* ------------------------------------------------------------------ */
/* The layout                                                          */
/* ------------------------------------------------------------------ */

/**
 * Build this match's layout. The authored stage is always the fallback: if the
 * sampler cannot fit something (a cramped hall), the author's own point is
 * kept, so a match can never start without its objectives.
 */
export function randomLayout(stage, rng = Math.random) {
  // A layout that breaks one of the distances is thrown away and drawn again;
  // after a few tries the stage's own authored layout is kept, so a match can
  // never start with overlapping objectives.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const layout = buildLayout(stage, rng);
    if (layoutAudit(layout).length === 0) return layout;
  }
  const fallback = cloneStage(stage);
  fallback.attractions = [];
  fallback.layoutSeed = 0;
  return fallback;
}

function buildLayout(stage, rng) {
  const layout = cloneStage(stage);
  const avoid = [];

  // 1. The maze first: everything else keeps out of its footprint.
  const maze = placeMaze(layout, rng);
  if (maze) {
    layout.maze = maze;
    layout.walls[maze.rect.floor === 1 ? 'f1' : 'f2'].push(...maze.walls);
    avoid.push(...mazeRect(layout));
  }

  const pools = { 1: shuffle(openPool(layout, 1, rng), rng), 2: shuffle(openPool(layout, 2, rng), rng) };
  const placed = [];

  /* ---- gates: on the perimeter of a hall, 12 m apart ---- */
  const gates = [];
  const authoredGates = layout.gates.slice();
  for (let i = 0; i < 3; i += 1) {
    const floor = i % 2 === 0 ? 1 : 2;
    const pool = perimeterPool(layout, floor, rng);
    const spot = sample(pool, rng, gates.map((g) => ({ other: g, min: PLACE.gateGate })), avoid);
    if (spot) gates.push({ ...spot, facing: spot.facing });
  }
  if (gates.length < 3) {
    for (const g of authoredGates) {
      if (gates.length >= 3) break;
      // An authored gate is kept only when the maze did not grow over it.
      if (insideMaze(layout, g.x, g.z)) continue;
      gates.push({ ...g });
    }
  }
  layout.gates = gates.map(({ facing, x, z, floor }, i) => ({ x, z, floor, facing: facing || 'south', id: i }));
  placed.push(...layout.gates.map((g) => ({ ...g, kind: 'gate' })));

  /* ---- warps: two pairs, two mouths per floor, 12 m apart ---- */
  const warps = [];
  const warpFloors = [1, 2];
  for (const floor of warpFloors) {
    const a = sample(pools[floor], rng, [...placed.map((p) => ({ other: p, min: p.kind === 'gate' ? PLACE.gateOther : PLACE.stairWarp }))], avoid);
    if (!a) continue;
    warps.push({ ...a, floor });
    const b = sample(pools[floor], rng, [
      ...placed.map((p) => ({ other: p, min: p.kind === 'gate' ? PLACE.gateOther : PLACE.stairWarp })),
      ...warps.filter((w) => w.floor === floor).map((w) => ({ other: w, min: PLACE.warpWarp })),
    ], avoid);
    if (!b) { warps.pop(); continue; }
    warps.push({ ...b, floor });
  }
  const warpPairs = [];
  for (const floor of [1, 2]) {
    const mouths = warps.filter((w) => w.floor === floor);
    if (mouths.length >= 2) warpPairs.push([floor, mouths[0], mouths[1]]);
  }
  if (warpPairs.length < 2) {
    // Keep the authored warp pairs if the halls were too tight (but never a
    // mouth the park's maze has grown over).
    const authored = authoredWarps(stage);
    layout.warps = authored.some((w) => insideMaze(layout, w.x, w.z) || insideMaze(layout, w.toX, w.toZ))
      ? authored.filter((w) => !insideMaze(layout, w.x, w.z) && !insideMaze(layout, w.toX, w.toZ))
      : authored;
    if (layout.warps.length < 2) layout.warps = authored;
  } else {
    layout.warps = warpPairs.flatMap(([floor, a, b]) => [
      { id: `warp-${floor}-a`, pair: floor, floor, x: a.x, z: a.z, toX: b.x, toZ: b.z },
      { id: `warp-${floor}-b`, pair: floor, floor, x: b.x, z: b.z, toX: a.x, toZ: a.z },
    ]);
  }
  placed.push(...layout.warps.map((w) => ({ ...w, kind: 'warp' })));

  /* ---- stairs: two pairs, one mouth per floor, 12 m from any warp ---- */
  const stairs = [];
  const usedStair = new Set();
  for (let pair = 0; pair < 2; pair += 1) {
    const rules = [
      ...placed.map((p) => ({ other: p, min: p.kind === 'gate' ? PLACE.gateOther : PLACE.stairWarp })),
      ...stairs.map((s) => ({ other: s, min: PLACE.stairStair })),
    ];
    let pairDone = false;
    const nearMouth = (pt, floor, min = 2.4) => stairs.some(
      (s) => s.floor === floor && Math.hypot(s.x - pt.x, s.z - pt.z) < min,
    );
    const nearWarp = (pt, floor) => (layout.warps || []).some(
      (w) => w.floor === floor && Math.hypot(w.x - pt.x, w.z - pt.z) < 2.4,
    );
    for (let attempt = 0; attempt < 24 && !pairDone; attempt += 1) {
      const a = sample(pools[1], rng, rules, avoid);
      const b = sample(pools[2], rng, rules, avoid);
      if (!a || !b || usedStair.has(a) || usedStair.has(b)) continue;
      // The landing 2.6 m inside each hall must be open ice too: a mouth
      // against a wall would drop the body inside that wall.
      const la = stairLanding(a, 1);
      const lb = stairLanding(b, 2);
      if (!isWalkable(layout, 1, la.x, la.z, 0.6) || !isWalkable(layout, 2, lb.x, lb.z, 0.6)) continue;
      if (!isWalkable(layout, 1, a.x, a.z, 0.6) || !isWalkable(layout, 2, b.x, b.z, 0.6)) continue;
      // Build 42: a landing that sits on another stair mouth (or on a warp)
      // puts the arriving body straight back into a zone, so the two stairs
      // toss it between the halls for the rest of the match.
      if (nearMouth(la, 1) || nearMouth(lb, 2) || nearWarp(la, 1) || nearWarp(lb, 2)) continue;
      stairs.push({ ...a, floor: 1, pair }, { ...b, floor: 2, pair });
      usedStair.add(a);
      usedStair.add(b);
      pairDone = true;
    }
  }
  if (stairs.filter((s) => s.floor === 1).length < 2) {
    layout.stairs = stage.stairs.map((s) => ({ ...s })).filter((s) => !insideMaze(layout, s.x, s.z) && !insideMaze(layout, s.exitX, s.exitZ));
    if (layout.stairs.filter((s) => s.floor === 1).length < 2) layout.stairs = stage.stairs.map((s) => ({ ...s }));
  } else {
    layout.stairs = stairLinksFrom(stairs);
  }
  placed.push(...layout.stairs.map((s) => ({ ...s, kind: 'stair' })));

  /* ---- switch candidates: 5 m apart, 4 m from every zone ---- */
  const spots = [];
  for (const floor of [1, 2]) {
    for (let guard = 0; guard < 400 && spots.filter((s) => s.floor === floor).length < 7; guard += 1) {
      const rules = [
        ...spots.map((s) => ({ other: s, min: PLACE.switchSwitch })),
        ...placed.map((p) => ({ other: p, min: p.kind === 'gate' ? PLACE.switchGate : PLACE.switchZone })),
      ];
      const spot = sample(pools[floor], rng, rules, avoid);
      if (spot && isWalkable(layout, floor, spot.x, spot.z, 1.2)) spots.push(spot);
    }
  }
  if (spots.filter((s) => s.floor === 1).length >= 4 && spots.filter((s) => s.floor === 2).length >= 4) {
    layout.switchSpots = spots;
  } else {
    const authoredSpots = stage.switchSpots.map((s) => ({ ...s })).filter((s) => !insideMaze(layout, s.x, s.z));
    layout.switchSpots = authoredSpots.length >= 4 ? authoredSpots : stage.switchSpots.map((s) => ({ ...s }));
  }

  /* ---- the park's two rides: a ferris wheel and a coaster pair ---- */
  if (stage.id === 'park') layout.attractions = placeAttractions(layout, rng, pools);

  layout.layoutSeed = Math.floor(rng() * 0xffffff);
  return layout;
}

/** The authored warp mouths, re-paired, for the fallback path. */
function authoredWarps(stage) {
  return (stage.warps || []).map((w) => ({ ...w }));
}

/**
 * Half a metre outside each hall edge would be inside the outer wall, so a gate
 * stands just inside the wall, facing away from it: that is what makes an EXIT
 * read as a door in the wall instead of a frame in open ice.
 */
function perimeterPool(stage, floor, rng) {
  const b = floorBounds(stage, floor);
  const inset = PLACE.gateInset;
  const out = [];
  const sides = [
    { nx: -1, nz: 0, facing: 'west', fixed: b.x0 + inset, along: 'z', from: b.z0 + 3, to: b.z1 - 3 },
    { nx: 1, nz: 0, facing: 'east', fixed: b.x1 - inset, along: 'z', from: b.z0 + 3, to: b.z1 - 3 },
    { nx: 0, nz: -1, facing: 'north', fixed: b.z0 + inset, along: 'x', from: b.x0 + 3, to: b.x1 - 3 },
    { nx: 0, nz: 1, facing: 'south', fixed: b.z1 - inset, along: 'x', from: b.x0 + 3, to: b.x1 - 3 },
  ];
  const order = shuffle(sides, rng);
  for (const side of order) {
    for (let u = side.from; u <= side.to; u += 1.5) {
      const x = side.along === 'x' ? u : side.fixed;
      const z = side.along === 'x' ? side.fixed : u;
      if (!isWalkable(stage, floor, x, z, 0.7)) continue;
      out.push({ x, z, floor, facing: side.facing });
    }
  }
  return shuffle(out, rng);
}

/** The landing a stair mouth drops the body on, 2.6 m towards its hall centre. */
export function stairLanding(spot, floor) {
  const c = floorCenterOf(spot, floor);
  const dx = c.x - spot.x;
  const dz = c.z - spot.z;
  const len = Math.hypot(dx, dz) || 1;
  return { x: spot.x + (dx / len) * 2.6, z: spot.z + (dz / len) * 2.6, floor };
}

/** Stair mouths from generated points, with the landing 2.6 m inside the hall. */
function stairLinksFrom(mouths) {
  const out = [];
  let index = 0;
  for (let pair = 0; pair < mouths.length / 2; pair += 1) {
    const a = mouths.find((m) => m.pair === pair && m.floor === 1);
    const b = mouths.find((m) => m.pair === pair && m.floor === 2);
    if (!a || !b) continue;
    const la = stairLanding(a, 1);
    const lb = stairLanding(b, 2);
    out.push(
      { id: `stair-${index}-down`, pair: index, floor: 1, x: a.x, z: a.z, toFloor: 2, exitX: lb.x, exitZ: lb.z },
      { id: `stair-${index}-up`, pair: index, floor: 2, x: b.x, z: b.z, toFloor: 1, exitX: la.x, exitZ: la.z },
    );
    index += 1;
  }
  return out;
}

function floorCenterOf(spot, floor) {
  // The two halls are centred on x = -28 / +28 in this world frame; the spot's
  // own floor decides which. Keeping the helper local avoids a cycle with
  // stages.js.
  return { x: floor === 1 ? -28 : 28, z: 0 };
}

/* ------------------------------------------------------------------ */
/* Park rides                                                          */
/* ------------------------------------------------------------------ */

function placeAttractions(stage, rng, pools) {
  const out = [];
  // Rides keep clear of the warp mouths and stair gates: a body that teleports
  // out of the wheel's seat can never ride it.
  const zones = [
    ...(stage.stairs || []),
    ...(stage.warps || []),
    ...(stage.gates || []),
    ...(stage.switchSpots || []),
  ];
  const rulesFrom = (extra = []) => [
    ...zones.map((z) => ({ other: z, min: 4 })),
    ...extra.map((o) => ({ other: o, min: 12 })),
  ];
  const wheel = sample(pools[2], rng, rulesFrom(), mazeRect(stage));
  if (wheel) out.push({ kind: 'ferris', x: wheel.x, z: wheel.z, floor: 2, r: 2.4 });
  // Build 42: the coaster runs in a straight line between its two stations, so
  // the line has to be clear ice. Build 41 picked the stations independently and
  // the car carried its passenger straight through a wall (the park's 20 s CPU
  // test caught a body standing inside a wall after the ride).
  let pair = null;
  const candidates = shuffle(pools[1] || [], rng);
  for (let i = 0; i < candidates.length && !pair; i += 1) {
    const a = candidates[i];
    if (!a) continue;
    if (mazeRect(stage).some((r) => pointInRect(a.x, a.z, r))) continue;
    if (zones.some((z) => z.floor === a.floor && dist(a, z) < 4)) continue;
    for (let j = i + 1; j < candidates.length; j += 1) {
      const b = candidates[j];
      if (dist(a, b) < 12) continue;
      if (mazeRect(stage).some((r) => pointInRect(b.x, b.z, r))) continue;
      if (zones.some((z) => z.floor === b.floor && dist(b, z) < 4)) continue;
      if (!lineClear(stage, a.floor, a.x, a.z, b.x, b.z, 1.1)) continue;
      pair = [a, b];
      break;
    }
  }
  if (pair) {
    out.push({ kind: 'coaster', station: 'a', x: pair[0].x, z: pair[0].z, floor: 1, r: 1.7 });
    out.push({ kind: 'coaster', station: 'b', x: pair[1].x, z: pair[1].z, floor: 1, r: 1.7 });
  }
  return out;
}

/** The ride the player is standing on, if any. */
export function rideAt(stage, floor, x, z) {
  const list = stage.attractions || [];
  for (const a of list) {
    if (a.floor !== floor) continue;
    if (Math.hypot(a.x - x, a.z - z) <= a.r) return a;
  }
  return null;
}

/** Where a coaster ride drops its passenger (the other station). */
export function coasterEnd(stage, ride) {
  const others = (stage.attractions || []).filter((a) => a.kind === 'coaster' && a !== ride);
  if (!others.length) return { x: ride.x, z: ride.z, floor: ride.floor };
  let best = others[0];
  for (const a of others) if (a.station !== ride.station) best = a;
  return { x: best.x, z: best.z, floor: best.floor };
}

/** A quick structural check used by the audit tool and the tests. */
export function layoutAudit(layout) {
  const problems = [];
  const zones = [
    ...layout.stairs.map((s) => ({ ...s, kind: 'stair', min: PLACE.stairWarp })),
    ...layout.warps.map((w) => ({ ...w, kind: 'warp', min: PLACE.stairWarp })),
    ...layout.gates.map((g) => ({ ...g, kind: 'gate', min: PLACE.gateGate })),
  ];
  const minBetween = (a, b) => {
    if (a.kind === 'gate' && b.kind === 'gate') return PLACE.gateGate;
    if (a.kind === 'gate' || b.kind === 'gate') return PLACE.gateOther;
    if (a.kind === 'stair' && b.kind === 'stair') return PLACE.stairStair;
    if (a.kind === 'warp' && b.kind === 'warp') return PLACE.warpWarp;
    return PLACE.stairWarp;
  };
  for (let i = 0; i < zones.length; i += 1) {
    for (let j = i + 1; j < zones.length; j += 1) {
      const a = zones[i];
      const b = zones[j];
      if (a.floor !== b.floor) continue;
      const min = minBetween(a, b);
      if (dist(a, b) < min) problems.push(`${a.kind}/${b.kind} ${dist(a, b).toFixed(1)}m < ${min}`);
    }
  }
  for (const s of layout.switchSpots) {
    if (!isWalkable(layout, s.floor, s.x, s.z, 1.2)) problems.push(`switch in geometry at ${s.x.toFixed(1)},${s.z.toFixed(1)}`);
    for (const z of zones) {
      if (z.floor !== s.floor) continue;
      const min = z.kind === 'gate' ? PLACE.switchGate : PLACE.switchZone;
      if (dist(s, z) < min) problems.push(`switch ${dist(s, z).toFixed(1)}m from ${z.kind} (min ${min})`);
    }
  }
  // A stair must not land on another stair's mouth: the body would arrive on a
  // zone and be carried straight back (Build 42).
  for (const s of layout.stairs) {
    for (const other of layout.stairs) {
      if (other === s || other.floor !== s.toFloor) continue;
      const d = Math.hypot(s.exitX - other.x, s.exitZ - other.z);
      if (d < 2.4) problems.push(`stair ${s.id} lands ${d.toFixed(1)}m from ${other.id}`);
    }
  }
  return problems;
}

export { pointInRect, circleHitsRect, wallsForFloor, rectBounds, ARENA, ACTOR, PAD };
