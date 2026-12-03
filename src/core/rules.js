/**
 * Match rules: roles, the wolf, rescue, switches, gates and the six stage
 * gimmicks. No DOM, no Three.js — the unit tests play whole matches with it.
 *
 * The v1.2.0 rule set, as agreed for Build 35, tightened in Build 36 and again
 * in Build 38:
 *   * the first wolf is the master wolf: a wolf for the whole match. It keeps
 *     the wolf body and the freezing touch from kickoff to the final whistle,
 *     needs no button and has no human form (Build 38),
 *   * a werewolf (the second wolf, or the third born from a trap) switches
 *     between human and wolf form; touching a human freezes them the moment the
 *     wolf form is out — no second tap, no cooldown to satisfy (Build 38),
 *   * only the master wolf may name a frozen human as trap ice, once per match,
 *   * so the third wolf is born from a trap only (trap ice rescue or the trap
 *     switch), never by naming,
 *   * a werewolf in human form is not a rescue target,
 *   * the trap ice looks exactly like normal ice; rescuing it turns the
 *     rescuer into a werewolf,
 *   * at most three wolves, and a match that opens with two has no trap.
 */
import {
  ACTOR,
  ICE,
  MATCH,
  PAD,
  RESCUE,
  SWITCH,
  WOLF,
  GIMMICK,
} from '../config.js';
import {
  floorY,
  floorBounds,
  isWalkable,
  pointInRect,
  randomPointOn,
  openSpotFor,
  resolveMove,
} from './geometry.js';
import { randomLayout, rideAt, coasterEnd, insideMaze } from './layout.js';

/* ------------------------------------------------------------------ */
/* Seeded randomness                                                   */
/* ------------------------------------------------------------------ */

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeSeed() {
  return (Math.floor(Math.random() * 0xffffff) ^ Date.now()) >>> 0;
}

function shuffle(list, rng) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function pick(list, n, rng) {
  return shuffle(list, rng).slice(0, n);
}

/* ------------------------------------------------------------------ */
/* Roles                                                               */
/* ------------------------------------------------------------------ */

export function wolfCountFor(settings) {
  const base = Math.max(1, Math.min(2, settings.wolves || 1));
  return settings.players >= 8 ? base : 1;
}

/**
 * Assign roles to seats. Seat 0 is the player.
 * Returns [{role:'firstWolf'|'werewolf'|'human'}] in seat order.
 */
export function assignRoles({ players, wolves, preference = 'random', rng }) {
  const n = Math.max(4, Math.min(MATCH.maxPlayers, players));
  const wolfSeats = [];
  const wanted = Math.max(1, Math.min(2, wolves));
  if (preference === 'wolf') {
    wolfSeats.push(0);
  }
  const others = shuffle(
    Array.from({ length: n }, (_, i) => i).filter((i) => !wolfSeats.includes(i)),
    rng,
  );
  while (wolfSeats.length < wanted) wolfSeats.push(others.shift());
  const first = wolfSeats[0];
  return Array.from({ length: n }, (_, seat) => {
    if (!wolfSeats.includes(seat)) return { role: 'human', seat };
    return { role: seat === first ? 'firstWolf' : 'werewolf', seat };
  });
}

export function isWolfRole(role) {
  return role === 'firstWolf' || role === 'werewolf';
}

/**
 * Is this wolf in its wolf body right now — and therefore freezing to the
 * touch? The master wolf always is; a werewolf only while transformed.
 */
export function isWolfForm(actor) {
  if (!actor || !isWolfRole(actor.role) || actor.state !== 'active') return false;
  if (actor.role === 'firstWolf') return true;
  return actor.form === 'wolf' && actor.wolfTimer > 0;
}

export function wolvesAlive(match) {
  return match.actors.filter((a) => a.role !== 'human' && a.state === 'active');
}

export function livingHumans(match) {
  return match.actors.filter((a) => a.role === 'human' && a.state === 'active');
}

export function frozenHumans(match) {
  return match.actors.filter((a) => a.role === 'human' && a.state === 'frozen');
}

export function targetableFrozen(match) {
  // A werewolf in human form is a wolf, so its ice (if any) is not a rescue
  // target. In practice only human ice is ever created.
  return match.actors.filter((a) => a.state === 'frozen' && a.role === 'human');
}

/* ------------------------------------------------------------------ */
/* Match construction                                                  */
/* ------------------------------------------------------------------ */

function actorName(i) {
  return i === 0 ? 'YOU' : String.fromCharCode(65 + i - 1);
}

/** Seeded, balanced spawn allocation. Prefer open ice well clear of other
 * players and immediate interaction/teleport triggers. */
function spreadSpawns(stage, count, rng) {
  const pools = { 1: [], 2: [] };
  for (const floor of [1, 2]) {
    const b = floorBounds(stage, floor);
    for (let x = b.x0 + 4; x <= b.x1 - 4; x += 4) {
      for (let z = b.z0 + 4; z <= b.z1 - 4; z += 4) {
        if (!isWalkable(stage, floor, x, z, ACTOR.radius + 0.4)) continue;
        // Build 41: never start inside the park's maze — a spawn there would be
        // a head start with no way to see where the walls are.
        if (insideMaze(stage, x, z)) continue;
        const triggers = [...stage.stairs, ...stage.warps, ...stage.pads, ...stage.gates, ...stage.switchSpots];
        if (triggers.some(p => p.floor === floor && Math.hypot(p.x - x, p.z - z) < 3.2)) continue;
        pools[floor].push({ x, z, floor });
      }
    }
  }
  const selected = [];
  for (let i = 0; i < count; i += 1) {
    const floor = i % 2 + 1;
    const peers = selected.filter(p => p.floor === floor);
    let best = null;
    let score = -Infinity;
    for (const p of pools[floor]) {
      const d = peers.length ? Math.min(...peers.map(q => Math.hypot(p.x - q.x, p.z - q.z))) : 20;
      if (d < 8) continue;
      const value = d + rng() * 2;
      if (value > score) { best = p; score = value; }
    }
    if (!best) throw new Error('No separated spawn on ' + stage.id + ' floor ' + floor);
    selected.push(best);
  }
  return selected;
}

export function createMatch(stage, settings, opts = {}) {
  const seed = opts.seed ?? makeSeed();
  const rng = mulberry32(seed);
  // Build 41: every match lays the stage out fresh (stairs, warps, gates, the
  // switch candidates, the park's rides and maze). The seed decides it, so an
  // online guest derives exactly the host's world from the start payload.
  const layout = randomLayout(stage, mulberry32((seed ^ 0x517cc1b7) >>> 0));
  const players = Math.max(4, Math.min(MATCH.maxPlayers, settings.players || 7));
  const wolves = wolfCountFor(settings);
  const prefs = assignRoles({ players, wolves, preference: settings.role || 'random', rng });

  const spawns = spreadSpawns(layout, players, mulberry32(seed ^ 0x6a09e667));
  const actors = [];
  for (let i = 0; i < players; i += 1) {
    const raw = spawns[i];
    const role = prefs[i].role;
    actors.push({
      id: i,
      seat: i,
      name: actorName(i),
      displayName: i === 0 ? 'YOU' : actorName(i),
      isCPU: i !== 0,
      role,
      state: 'active',
      // The master wolf keeps the wolf body all match; a werewolf starts hidden.
      form: role === 'firstWolf' ? 'wolf' : 'human',
      x: raw.x,
      z: raw.z,
      floor: raw.floor,
      y: floorY(raw.floor),
      yaw: 0,
      moving: false,
      speedBoost: 0,
      warpCooldown: 0,
      rideCooldown: 0,
      wolfTimer: 0,
      wolfCooldown: 0,
      frozenType: null,
      switchHold: null,
      rescueHold: null,
      climb: 0,
      stairLock: 0,
      out: false,
      path: null,
      pathAt: 0,
      goal: null,
      scaredAt: -99,
      lastFreezeAt: -99,
    });
  }

  const switches = placeSwitches(layout, settings, rng, actors);
  const gates = layout.gates.map((g) => ({ ...g, open: false }));

  return {
    id: `m${seed.toString(36)}`,
    seed,
    rng,
    stage: layout,
    // Build 42: the doorways the school shutters are holding shut right now.
    // Empty until the first chime; see syncShutDoors().
    baseStageId: stage.id,
    settings: {
      players,
      wolves,
      switches: switches.length,
      correct: switches.filter((s) => s.correct).length,
      escape: settings.escape !== false,
      trap: settings.trap || 'auto',
      duration: clampDuration(settings.duration),
      camera: settings.camera || 'normal',
    },
    phase: 'play',
    elapsed: 0,
    timeLeft: clampDuration(settings.duration),
    duration: clampDuration(settings.duration),
    actors,
    switches,
    gates,
    gateOpened: null,
    infectionUsed: false,
    trapArmed: switches.some((s) => s.trap),
    events: [],
    win: null,
    winBy: null,
    resultAt: 0,
    stats: { frozen: 0, rescued: 0, switches: 0, infected: 0 },
    lastGimmick: null,
  };
}

export function clampDuration(seconds) {
  const v = Number(seconds) || MATCH.defaultSeconds;
  if (v <= 60) return 60;
  if (v <= 120) return 120;
  if (v <= 180) return 180;
  if (v <= 210) return 210; // the 3:30 opening default; not offered in settings
  return 300;
}

function placeSwitches(stage, settings, rng, actors) {
  const total = Math.max(3, Math.min(10, settings.switches || 5));
  const correctWanted = Math.max(1, Math.min(total, settings.correct || 3));
  const candidates = shuffle(stage.switchSpots, rng);
  const f1 = candidates.filter((c) => c.floor === 1);
  const f2 = candidates.filter((c) => c.floor === 2);
  // Keep both halls busy: at least one switch on each floor.
  const chosen = [];
  if (total >= 2) {
    chosen.push(f1.shift());
    chosen.push(f2.shift());
  }
  while (chosen.length < total) {
    const pool = chosen.filter((c) => c.floor === 1).length <= chosen.filter((c) => c.floor === 2).length ? f1 : f2;
    const next = (pool.length ? pool : f1.concat(f2)).shift();
    if (!next) break;
    chosen.push(next);
  }
  const ordered = shuffle(chosen, rng);
  const correctIndexes = pick(ordered.map((_, i) => i), correctWanted, rng);
  const trapOn = trapEnabled(settings);
  let trapIndex = -1;
  if (trapOn) {
    const decoys = ordered.map((_, i) => i).filter((i) => !correctIndexes.includes(i));
    if (decoys.length) trapIndex = decoys[Math.floor(rng() * decoys.length)];
  }
  return ordered.map((spot, i) => ({
    id: i,
    x: spot.x,
    z: spot.z,
    floor: spot.floor,
    correct: correctIndexes.includes(i),
    trap: i === trapIndex,
    active: false,
    triggered: false,
    glow: 0,
  }));
}

export function trapEnabled(settings) {
  if ((settings.wolves || 1) >= 2) return false;
  if (settings.trap === 'off') return false;
  if (settings.trap === 'always') return true;
  return (settings.players || 7) >= 8;
}

/* ------------------------------------------------------------------ */
/* Gimmicks                                                            */
/* ------------------------------------------------------------------ */

/** A deterministic 0..1 from the match seed and a beat index. */
function beatUnit(match, index) {
  return mulberry32((match.seed ^ (index * 0x9e3779b1)) >>> 0)();
}

/**
 * A window that starts at a random moment of every period: `on` for `length`
 * seconds, then quiet until the period rolls over. The start is seeded, so the
 * host and every guest see the same beat.
 */
function randomWindow(match, t, period, length) {
  const index = Math.floor(t / period);
  const slot = t - index * period;
  const offset = beatUnit(match, index + 1) * Math.max(0.01, period - length);
  const phase = (slot - offset + period) % period;
  return { on: phase < length, phase, index, offset };
}

export function gimmickPhase(match) {
  const g = match.stage.gimmick;
  if (!g) return null;
  const t = match.elapsed;
  const state = { kind: g.kind, active: false, warn: false };
  if (g.kind === 'classic') {
    // A blizzard gust: the ice drifts underfoot and the aurora flares.
    state.active = t % g.cycle.period < g.cycle.length;
    state.gust = state.active;
    state.countdown = state.active ? Math.ceil(g.cycle.length - (t % g.cycle.period)) : 0;
    return state;
  }
  if (g.kind === 'aquarium') {
    const cycle = g.cycle;
    // The giant manta keeps its steady beat; the school of big fish crosses the
    // view at a random moment of its own (Build 41).
    state.active = t % cycle.mantaPeriod < cycle.mantaLength;
    state.manta = state.active;
    const school = randomWindow(match, t, cycle.schoolPeriod, cycle.schoolLength);
    state.school = school.on;
    state.schoolIndex = school.index;
    // Three species take turns: a whale, a run of sharks, a wall of sardines.
    state.schoolKind = ['whale', 'sharks', 'sardines'][school.index % 3];
    state.schoolLeft = school.on ? Math.ceil(cycle.schoolLength - school.phase) : 0;
    state.active = state.active || state.school;
    return state;
  }
  if (g.kind === 'park') {
    state.active = t % g.cycle.period < g.cycle.length;
    state.parade = state.active;
    return state;
  }
  if (g.kind === 'lodge') {
    const cycle = g.cycle;
    state.active = t % cycle.period < cycle.length;
    state.blizzard = state.active;
    // Build 41: the whiteout — a warning, then seconds in which nobody and
    // nothing of the rink can be seen (only names, warps, stairs and the
    // switches still waiting).
    const white = randomWindow(match, t, cycle.whiteoutPeriod, cycle.whiteoutWarn + cycle.whiteoutLength);
    const inWhite = white.on;
    state.whiteoutWarn = inWhite && white.phase < cycle.whiteoutWarn;
    state.whiteout = inWhite && white.phase >= cycle.whiteoutWarn;
    state.whiteoutLeft = state.whiteout
      ? Math.ceil(cycle.whiteoutWarn + cycle.whiteoutLength - white.phase)
      : 0;
    state.active = state.active || inWhite;
    return state;
  }
  if (g.kind === 'school') {
    const phase = t % g.cycle.period;
    state.chime = phase < g.cycle.chime;
    state.shut = phase >= g.cycle.chime && phase < g.cycle.chime + g.cycle.shut;
    state.active = state.chime || state.shut;
    state.countdown = state.chime
      ? Math.ceil(g.cycle.chime - phase)
      : state.shut
        ? Math.ceil(g.cycle.chime + g.cycle.shut - phase)
        : 0;
    state.rooms = state.shut ? g.rooms || [] : [];
    return state;
  }
  if (g.kind === 'space') {
    // Build 41: the ship's journey is the beat. Flight is fast, space is slow,
    // Earth is the ice as usual; the phase is what the HUD and the lights show.
    const cycle = g.cycle;
    const phase = t % cycle.period;
    const inSpace = phase >= cycle.flight && phase < cycle.flight + cycle.space;
    state.phaseName = phase < cycle.flight ? 'flight' : inSpace ? 'space' : 'earth';
    state.flight = state.phaseName === 'flight';
    state.space = state.phaseName === 'space';
    state.earth = state.phaseName === 'earth';
    state.gravity = inSpace;
    state.active = inSpace;
    state.warn = inSpace && phase - cycle.flight < 2;
    state.cells = inSpace ? gravityCells(match) : [];
    state.countdown = state.space
      ? Math.ceil(cycle.flight + cycle.space - phase)
      : state.flight
        ? Math.ceil(cycle.flight - phase)
        : 0;
    return state;
  }
  return state;
}

/** Six seeded high-gravity cells, the same on every phone in the room. */
export function gravityCells(match) {
  if (match.__gravity && match.__gravity.seed === match.seed) return match.__gravity.cells;
  const g = match.stage.gimmick;
  if (!g || g.kind !== 'space') return [];
  const rng = mulberry32((match.seed ^ 0x9e3779b9) >>> 0);
  const out = [];
  let guard = 0;
  while (out.length < g.cycle.cells && guard < 400) {
    guard += 1;
    // Ask the geometry where a cell fits: the two halls are separate rooms, so
    // never assume a rectangle that spans them.
    const floor = rng() < 0.5 ? 1 : 2;
    const spot = randomPointOn(match.stage, floor, rng, 2.4);
    if (!spot) continue;
    if (out.some((c) => c.floor === spot.floor && Math.hypot(c.x - spot.x, c.z - spot.z) < 4.4)) continue;
    out.push({ floor: spot.floor, x: spot.x, z: spot.z, r: g.cycle.cellRadius });
  }
  match.__gravity = { seed: match.seed, cells: out };
  return out;
}

export function inZone(zone, actor) {
  if (!zone) return false;
  if (zone.floor !== actor.floor) return false;
  return Math.abs(actor.x - zone.x) <= zone.w / 2 && Math.abs(actor.z - zone.z) <= zone.d / 2;
}

/** The speed multiplier from stage zones and the running gimmick beat. */
export function speedFactorAt(match, actor, gim) {
  const g = match.stage.gimmick;
  let factor = 1;
  if (!g) return factor;
  if (g.kind === 'park' && gim && gim.parade) factor *= g.cycle.speed;
  if (g.kind === 'space') {
    if ((g.lowGravity || []).some((z) => inZone(z, actor))) factor *= 1.18;
    if (gim && gim.flight) factor *= g.cycle.fast;
    else if (gim && gim.space) {
      // Out in space the whole body drifts: slow everywhere, slower still in a
      // high-gravity cell.
      const cell = (gim.cells || []).find(
        (c) => c.floor === actor.floor && Math.hypot(c.x - actor.x, c.z - actor.z) <= c.r,
      );
      factor *= cell ? g.cycle.slow : 0.78;
    }
  }
  if (actor.speedBoost > 0) factor *= PAD.speedMultiplier;
  return factor;
}

/* ------------------------------------------------------------------ */
/* Actions                                                             */
/* ------------------------------------------------------------------ */

export function emit(match, type, data = {}) {
  match.events.push({ type, ...data });
}

/**
 * Build 41: the one answer to "may this actor press 変身 right now?"
 *
 * The rules, the HUD button and the app's tap handler all read this, so the
 * button can never look ready while the rules refuse it (and the reverse).
 * A werewolf converted by the trap is a werewolf at once: the conversion clears
 * its timers, so the button works on the very next frame.
 */
export function canTransform(actor) {
  if (!actor || !isWolfRole(actor.role) || actor.state !== 'active' || actor.out) return false;
  if (actor.role === 'firstWolf') return false;
  if (actor.ride) return false;
  if (actor.wolfTimer > 0) return false;
  if (actor.wolfCooldown > 0) return false;
  if (actor.form === 'wolf') return false;
  return true;
}

/**
 * The werewolf transform. The master wolf has no button: it is already a wolf.
 */
export function activateWolf(match, actor) {
  if (!canTransform(actor)) return false;
  actor.wolfTimer = WOLF.modeSeconds;
  actor.wolfCooldown = WOLF.modeSeconds + WOLF.cooldownSeconds;
  actor.form = 'wolf';
  actor.wolfAt = match.elapsed;
  emit(match, 'wolf-on', { seat: actor.seat });
  return true;
}

/**
 * Build 41: a newly made werewolf (trap ice rescue or the trap switch) starts
 * with a clean transform — no leftover timer, no leftover cooldown, human body.
 */
function makeWerewolf(actor) {
  actor.role = 'werewolf';
  actor.form = 'human';
  actor.wolfTimer = 0;
  actor.wolfCooldown = 0;
}

export function freezeHuman(match, wolf, victim) {
  if (!victim || victim.state !== 'active' || victim.role !== 'human') return false;
  victim.state = 'frozen';
  // Build 44: a frozen body holds nothing. Until now the switch or rescue hold
  // it had at the moment the ice took it survived on the actor, so the HUD kept
  // drawing "スイッチ 70%" over the ice for the rest of the match (12-04 video).
  victim.switchHold = null;
  victim.rescueHold = null;
  victim.moving = false;
  victim.frozenType = 'human';
  victim.frozenAt = match.elapsed;
  victim.frozenX = victim.x;
  victim.frozenZ = victim.z;
  victim.frozenFloor = victim.floor;
  victim.wolfTimer = 0;
  victim.form = 'human';
  victim.path = null;
  match.stats.frozen += 1;
  emit(match, 'freeze', { seat: victim.seat, by: wolf ? wolf.seat : -1 });
  return true;
}

export function infectFrozen(match, wolf, actor) {
  if (match.infectionUsed) return false;
  // Only the first wolf — the master wolf, who never turns human — can name a
  // frozen human. The second wolf (and anyone the trap already turned) cannot:
  // the trap is the only way the third wolf ever appears.
  if (wolf.role !== 'firstWolf') return false;
  if (!isWolfRole(wolf.role)) return false;
  if (!actor || actor.state !== 'frozen' || actor.role !== 'human') return false;
  if (actor.frozenType === 'wolfCandidate') return false;
  if (Math.hypot(actor.x - wolf.x, actor.z - wolf.z) > WOLF.infectRange) return false;
  actor.frozenType = 'wolfCandidate';
  match.infectionUsed = true;
  match.stats.infected += 1;
  emit(match, 'infect', { seat: actor.seat, by: wolf.seat });
  return true;
}

export function beginRescue(match, rescuer, target) {
  if (rescuer.role !== 'human' || rescuer.state !== 'active') return false;
  if (!target || target.state !== 'frozen') return false;
  if (target.role !== 'human') return false;
  if (Math.hypot(target.x - rescuer.x, target.z - rescuer.z) > RESCUE.range) return false;
  rescuer.rescueHold = { seat: target.seat, t: 0 };
  return true;
}

export function cancelRescue(rescuer) {
  rescuer.rescueHold = null;
}

export function completeRescue(match, rescuer, target) {
  if (target.frozenType === 'wolfCandidate') {
    // The trap: the rescuer becomes the third wolf, the ice stays.
    if (match.actors.filter((a) => isWolfRole(a.role)).length < WOLF.maxWolves) {
      makeWerewolf(rescuer);
      rescuer.rescueHold = null;
      emit(match, 'trap', { seat: rescuer.seat, ice: target.seat });
    } else {
      target.state = 'active';
      target.frozenType = null;
      rescuer.rescueHold = null;
      match.stats.rescued += 1;
      emit(match, 'rescue', { seat: target.seat, by: rescuer.seat });
    }
    return;
  }
  target.state = 'active';
  target.frozenType = null;
  target.frozenAt = 0;
  rescuer.rescueHold = null;
  match.stats.rescued += 1;
  emit(match, 'rescue', { seat: target.seat, by: rescuer.seat });
}

export function beginSwitch(match, actor, sw) {
  if (actor.state !== 'active' || sw.active) return false;
  if (Math.hypot(sw.x - actor.x, sw.z - actor.z) > SWITCH.range) return false;
  if (sw.floor !== actor.floor) return false;
  actor.switchHold = { id: sw.id, t: 0 };
  return true;
}

export function completeSwitch(match, actor, sw) {
  actor.switchHold = null;
  if (sw.active) return;
  if (sw.trap && actor.role === 'human') {
    sw.triggered = true;
    if (match.actors.filter((a) => isWolfRole(a.role)).length < WOLF.maxWolves) {
      makeWerewolf(actor);
      emit(match, 'trapSwitch', { seat: actor.seat });
    } else {
      emit(match, 'switchMiss', { seat: actor.seat });
    }
    return;
  }
  if (!sw.correct) {
    sw.triggered = true;
    emit(match, 'switchMiss', { seat: actor.seat });
    return;
  }
  sw.active = true;
  match.stats.switches += 1;
  emit(match, 'switchOn', { seat: actor.seat, id: sw.id, on: match.switches.filter((s) => s.active).length, total: match.switches.filter((s) => s.correct).length });
  const correct = match.switches.filter((s) => s.correct);
  if (correct.every((s) => s.active)) openGate(match);
}

export function openGate(match) {
  if (match.gateOpened !== null) return;
  const closed = match.gates.filter((g) => !g.open);
  if (!closed.length) return;
  const gate = closed[Math.floor(match.rng() * closed.length)];
  gate.open = true;
  match.gateOpened = gate.id;
  emit(match, 'gateOpen', { gate: gate.id, floor: gate.floor });
}

export function tryEscape(match, actor) {
  if (match.gateOpened === null) return false;
  const gate = match.gates.find((g) => g.open);
  if (!gate) return false;
  if (actor.role !== 'human' || actor.state !== 'active') return false;
  if (actor.floor !== gate.floor) return false;
  if (Math.hypot(actor.x - gate.x, actor.z - gate.z) > 1.8) return false;
  actor.state = 'escaped';
  finish(match, 'human', 'gate');
  return true;
}

export function finish(match, win, by) {
  if (match.phase === 'result') return;
  match.phase = 'result';
  match.win = win;
  match.winBy = by;
  match.resultAt = match.elapsed;
  emit(match, 'result', { win, by });
}

export function checkEnd(match) {
  if (match.phase !== 'play') return;
  if (!livingHumans(match).length) {
    finish(match, 'wolf', 'frozen');
    return;
  }
  if (match.timeLeft <= 0) finish(match, 'human', 'time');
}

/* ------------------------------------------------------------------ */
/* Stepping                                                            */
/* ------------------------------------------------------------------ */

function normalize(mx, mz) {
  const len = Math.hypot(mx, mz);
  if (len < 0.08) return null;
  if (len > 1) return { x: mx / len, z: mz / len };
  return { x: mx, z: mz };
}

export function playerActor(match) {
  return match.actors[0];
}

export function actorById(match, seat) {
  return match.actors.find((a) => a.seat === seat);
}

/**
 * Step one frame. `inputs` maps seat -> {mx, mz, wolf, rescue, useSwitch, infect}.
 * CPU seats are steered by the supplied brain (ai.js) unless `input.remote`.
 */
export function stepMatch(match, dt, inputs = {}, brain = null) {
  if (match.phase === 'result') {
    match.elapsed += dt;
    return match;
  }
  match.elapsed += dt;
  match.timeLeft = Math.max(0, match.duration - match.elapsed);
  const gim = gimmickPhase(match);
  match.lastGimmick = gim;
  const g = match.stage.gimmick;
  syncShutDoors(match, gim);

  for (const actor of match.actors) {
    if (actor.out || actor.state === 'escaped') continue;
    if (actor.state === 'frozen') {
      actor.moving = false;
      // Nothing is being held by a body in the ice (Build 44).
      actor.switchHold = null;
      actor.rescueHold = null;
      continue;
    }
    actor.wolfCooldown = Math.max(0, actor.wolfCooldown - dt);
    if (actor.wolfTimer > 0) {
      actor.wolfTimer = Math.max(0, actor.wolfTimer - dt);
      if (actor.wolfTimer === 0) {
        if (actor.role === 'werewolf') actor.form = 'human';
        emit(match, 'wolf-off', { seat: actor.seat });
      }
    }
    if (actor.speedBoost > 0) actor.speedBoost = Math.max(0, actor.speedBoost - dt);
    if (actor.warpCooldown > 0) actor.warpCooldown = Math.max(0, actor.warpCooldown - dt);
    if (actor.rideCooldown > 0) actor.rideCooldown = Math.max(0, actor.rideCooldown - dt);
    if (actor.stairLock > 0) actor.stairLock = Math.max(0, actor.stairLock - dt);
    if (actor.climb > 0) actor.climb = Math.max(0, actor.climb - dt);

    // Build 41: a ride owns the body for its seconds — the ferris wheel lifts
    // the rider out of reach, the coaster carries them to the other station.
    if (actor.ride) {
      stepRide(match, actor, dt);
      continue;
    }

    let input = inputs[actor.seat];
    if (!input) {
      if (actor.isCPU && brain) input = brain(match, actor, dt, gim);
      else input = { mx: 0, mz: 0 };
    }
    if (input.remote) {
      // Online guest: the host owns this seat's position already.
      actor.moving = false;
      continue;
    }

    // Wolf button (werewolf transform only).
    if (input.wolf) activateWolf(match, actor);

    // Rescue hold.
    if (input.rescue) {
      if (actor.rescueHold) {
        const target = actorById(match, actor.rescueHold.seat);
        if (
          !target ||
          target.state !== 'frozen' ||
          Math.hypot(target.x - actor.x, target.z - actor.z) > RESCUE.range
        ) {
          actor.rescueHold = null;
        } else {
          actor.rescueHold.t += dt;
          if (actor.rescueHold.t >= RESCUE.seconds) completeRescue(match, actor, target);
        }
      } else if (actor.role === 'human') {
        const target = targetableFrozen(match)
          .filter((t) => t.floor === actor.floor)
          .filter((t) => Math.hypot(t.x - actor.x, t.z - actor.z) <= RESCUE.range)
          .sort((a, b) => Math.hypot(a.x - actor.x, a.z - actor.z) - Math.hypot(b.x - actor.x, b.z - actor.z))[0];
        if (target) actor.rescueHold = { seat: target.seat, t: 0 };
      }
    } else if (actor.rescueHold) {
      actor.rescueHold = null;
    }

    // Switch hold.
    if (input.useSwitch) {
      if (actor.switchHold) {
        const sw = match.switches[actor.switchHold.id];
        if (!sw || Math.hypot(sw.x - actor.x, sw.z - actor.z) > SWITCH.range) {
          actor.switchHold = null;
        } else {
          actor.switchHold.t += dt;
          if (actor.switchHold.t >= SWITCH.holdSeconds) completeSwitch(match, actor, sw);
        }
      } else {
        const sw = match.switches
          .filter((s) => !s.active && !s.triggered && s.floor === actor.floor)
          .find((s) => Math.hypot(s.x - actor.x, s.z - actor.z) <= SWITCH.range);
        if (sw) actor.switchHold = { id: sw.id, t: 0 };
      }
    } else if (actor.switchHold) {
      actor.switchHold = null;
    }

    // Infect (once per match, from the master wolf).
    if (input.infect !== undefined && input.infect !== null && !match.infectionUsed) {
      const target = match.actors.find((a) => a.seat === Number(input.infect));
      infectFrozen(match, actor, target);
    }

    // Movement.
    const dir = normalize(input.mx || 0, input.mz || 0);
    const factor = speedFactorAt(match, actor, gim);
    let vx = 0;
    let vz = 0;
    if (dir) {
      const speed = ACTOR.speed * factor;
      vx = dir.x * speed;
      vz = dir.z * speed;
    }
    // Build 41: the classic rink is ice. The skates bite a moment after the
    // stick is pushed and the body keeps a little of its drift when it stops —
    // never enough to lose control, just enough to feel the surface.
    if (match.stage.slippery) {
      const k = Math.min(1, dt * (dir ? ICE.accel : ICE.glide));
      actor.slipX = (actor.slipX || 0) + (vx - (actor.slipX || 0)) * k;
      actor.slipZ = (actor.slipZ || 0) + (vz - (actor.slipZ || 0)) * k;
      const cap = ACTOR.speed * factor * ICE.cap;
      const len = Math.hypot(actor.slipX, actor.slipZ);
      if (len > cap && len > 0) {
        actor.slipX *= cap / len;
        actor.slipZ *= cap / len;
      }
      if (Math.hypot(actor.slipX, actor.slipZ) < 0.05) {
        actor.slipX = 0;
        actor.slipZ = 0;
      }
      vx = actor.slipX;
      vz = actor.slipZ;
    }
    // The aquarium current pushes everyone standing in a lane.
    if (g && g.kind === 'aquarium') {
      for (const lane of g.current) {
        if (inZone(lane, actor)) {
          vx += lane.dx * lane.power;
          vz += lane.dz * lane.power;
        }
      }
    }
    // The classic blizzard gust drifts everyone in the hall it sweeps.
    if (g && g.kind === 'classic' && gim && gim.gust) {
      for (const gust of g.gusts) {
        if (inZone(gust, actor)) {
          vx += gust.dx * gust.power;
          vz += gust.dz * gust.power;
        }
      }
    }
    // The lodge ice keeps a little of last frame's motion.
    if (g && g.kind === 'lodge' && (g.slideZones || []).some((z) => inZone(z, actor))) {
      vx += (actor.vx || 0) * 0.32;
      vz += (actor.vz || 0) * 0.32;
    }
    if (vx || vz) {
      const next = resolveMove(match.stage, actor.floor, actor.x, actor.z, actor.x + vx * dt, actor.z + vz * dt);
      actor.moving = Math.hypot(next.x - actor.x, next.z - actor.z) > dt * 0.4;
      if (actor.moving) actor.yaw = Math.atan2(next.x - actor.x, next.z - actor.z);
      actor.x = next.x;
      actor.z = next.z;
    } else {
      actor.moving = false;
    }
    actor.vx = vx;
    actor.vz = vz;
    actor.y = floorY(actor.floor) + (actor.climb > 0 ? Math.sin((1 - actor.climb / 0.45) * Math.PI) * 1.1 : 0);

    stepStairs(match, actor);
    stepWarps(match, actor);
    stepPads(match, actor);
    stepRides(match, actor);
    stepDoors(match, actor, gim);

    // Only autonomous CPUs auto-escape. Human-controlled local/remote seats
    // must use the contextual button; the host still validates gate distance.
    if ((input.escape || (actor.isCPU && !Object.prototype.hasOwnProperty.call(inputs, actor.seat))) && tryEscape(match, actor)) return match;

    // Freezing touch: a wolf in its wolf body freezes every human it touches,
    // at once, with no button and no window to miss (Build 38).
    if (isWolfForm(actor) && match.elapsed >= MATCH.freezeGraceSeconds) {
      for (const other of match.actors) {
        if (other.role !== 'human' || other.state !== 'active') continue;
        if (other.floor !== actor.floor) continue;
        // A body on the wheel or the coaster is out of the chase entirely.
        if (other.ride) continue;
        if (Math.hypot(other.x - actor.x, other.z - actor.z) <= WOLF.freezeRange) {
          freezeHuman(match, actor, other);
        }
      }
    }
  }

  checkEnd(match);
  return match;
}

/**
 * Build 41: a teleport (stairs, warp, ride) invalidates the CPU's route. The
 * brain keeps its own path on `actor.ai` — clearing `actor.path` cleared
 * nothing, which is why a CPU that took the stairs kept walking a route that
 * started in the hall it had just left and froze at the wall.
 */
export function resetAiPath(actor) {
  actor.path = null;
  if (actor.ai) {
    actor.ai.path = null;
    actor.ai.goalKey = '';
    actor.ai.goal = null;
    actor.ai.wp = 0;
    actor.ai.wander = null;
    actor.ai.wanderKey = '';
    actor.ai.pathAt = 0;
    // An escape drawn for the floor the body just left is not an escape any
    // more (Build 44).
    actor.ai.fleeKey = '';
    actor.ai.fleeUntil = 0;
  }
}

/**
 * Build 42: the school's shutters are real to the body and to the nav grid.
 *
 * Until Build 41 the doorway was only pushed back after the fact: a CPU planned
 * a route straight through a locked room, walked into the shutter, and ground
 * against it for as long as its goal stayed put (the video of 12-03 shows two
 * bodies doing exactly that). Blocking the cells and rebuilding the grid makes
 * the AI plan around the room; it also means a body inside a sealed room simply
 * has no route out until the shutter lifts, so it wanders inside instead of
 * fighting the door.
 */
export function syncShutDoors(match, gim) {
  const g = match.stage.gimmick;
  const want = g && g.kind === 'school' && gim && gim.shut ? g.doors : null;
  const now = want ? want.length : 0;
  const had = match.stage.shutDoors ? match.stage.shutDoors.length : 0;
  if (now === had) return;
  match.stage.shutDoors = want ? want.map((d) => ({ ...d })) : [];
  match.nav = null;
}

/**
 * Does this body's own route carry it through a stair or warp right now?
 *
 * Build 42: a CPU only takes a zone its plan is taking. Before this, any CPU
 * that brushed a mouth on its way somewhere else was carried across the map and
 * had to walk all the way back — one body in the 12-03 tuning pass bounced
 * between two stairwells every second for twenty seconds. The player keeps the
 * simple rule: stand in the ring and it takes you.
 */
function aiTakesZone(actor) {
  const ai = actor.ai;
  if (!ai || !ai.path || ai.path.length < 2) return false;
  const wp = Math.min(ai.wp || 0, ai.path.length - 1);
  const here = ai.path[wp];
  const next = ai.path[wp + 1];
  if (!here || !next) return false;
  return next.floor !== here.floor || Math.hypot(next.x - here.x, next.z - here.z) > 2.2;
}

/**
 * Stair zone: a marked staircase mouth on one floor carries the body to a
 * landing inside the other hall. Entering is enough — no slope, no push.
 */
function stepStairs(match, actor) {
  if (actor.stairLock > 0) return;
  for (const s of match.stage.stairs) {
    if (s.floor !== actor.floor) continue;
    if (Math.hypot(actor.x - s.x, actor.z - s.z) > 1.6) continue;
    if (actor.isCPU && !aiTakesZone(actor)) continue;
    actor.floor = s.toFloor;
    actor.x = s.exitX;
    actor.z = s.exitZ;
    actor.climb = 0.45;
    actor.stairLock = 0.9;
    resetAiPath(actor);
    if (actor.ai) actor.ai.travelAt = match.elapsed;
    actor.y = floorY(actor.floor);
    emit(match, 'stairs', { seat: actor.seat, to: actor.floor });
    return;
  }
}

/** Warp zone: two mouths on the same floor, a link between them. */
function stepWarps(match, actor) {
  if (actor.warpCooldown > 0) return;
  const warp = match.stage.warps.find(
    (w) => w.floor === actor.floor && Math.hypot(actor.x - w.x, actor.z - w.z) <= PAD.radius * 0.7,
  );
  if (!warp) return;
  if (actor.isCPU && !aiTakesZone(actor)) return;
  // Build 42: the body comes out beside the far mouth, not on top of it. A body
  // that landed on the mouth was carried back the moment its cooldown ran out.
  const out = stepOffZone(match.stage, warp.floor, warp.toX, warp.toZ, PAD.radius * 0.7 + 0.4);
  actor.floor = warp.floor;
  actor.x = out.x;
  actor.z = out.z;
  actor.warpCooldown = PAD.warpCooldown;
  actor.climb = 0.3;
  actor.stairLock = 0.5;
  resetAiPath(actor);
  if (actor.ai) actor.ai.travelAt = match.elapsed;
  emit(match, 'warp', { seat: actor.seat, floor: actor.floor });
}

/** The nearest open metre just outside a zone, so an arrival is never inside it. */
function stepOffZone(stage, floor, x, z, radius) {
  for (let r = radius; r <= radius + 1.6; r += 0.3) {
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * Math.PI * 2;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      if (isWalkable(stage, floor, px, pz, ACTOR.radius)) return { x: px, z: pz };
    }
  }
  return { x, z };
}

function stepPads(match, actor) {
  for (const pad of match.stage.pads || []) {
    if (pad.floor !== actor.floor) continue;
    if (Math.hypot(actor.x - pad.x, actor.z - pad.z) <= PAD.radius) {
      if (actor.speedBoost <= 0) emit(match, 'speedPad', { seat: actor.seat });
      actor.speedBoost = PAD.speedSeconds;
    }
  }
}

/* ------------------------------------------------------------------ */
/* The park's rides                                                   */
/* ------------------------------------------------------------------ */

/**
 * Standing on a ride starts it: the wheel lifts a body clear of the chase for
 * five seconds, the coaster carries it to the other station in under three.
 */
function stepRides(match, actor) {
  const stage = match.stage;
  if (!stage.attractions || !stage.attractions.length) return;
  if (actor.ride || actor.rideCooldown > 0) return;
  const ride = rideAt(stage, actor.floor, actor.x, actor.z);
  if (!ride) return;
  if (ride.kind === 'ferris') {
    actor.ride = {
      kind: 'ferris',
      t: 0,
      dur: GIMMICK.park.rideSeconds,
      x: ride.x,
      z: ride.z,
      baseX: actor.x,
      baseZ: actor.z,
      floor: actor.floor,
    };
    actor.x = ride.x;
    actor.z = ride.z;
    actor.moving = false;
    emit(match, 'ride', { seat: actor.seat, kind: 'ferris', seconds: GIMMICK.park.rideSeconds });
    return;
  }
  const end = coasterEnd(stage, ride);
  actor.ride = {
    kind: 'coaster',
    t: 0,
    dur: GIMMICK.park.coasterSeconds,
    fromX: actor.x,
    fromZ: actor.z,
    toX: end.x,
    toZ: end.z,
    floor: actor.floor,
  };
  emit(match, 'ride', { seat: actor.seat, kind: 'coaster', seconds: GIMMICK.park.coasterSeconds });
}

/** Carry a riding body through its seconds, then put it back on the ice. */
function stepRide(match, actor, dt) {
  const r = actor.ride;
  r.t += dt;
  const u = Math.min(1, r.t / r.dur);
  if (r.kind === 'coaster') {
    actor.x = r.fromX + (r.toX - r.fromX) * u;
    actor.z = r.fromZ + (r.toZ - r.fromZ) * u;
    actor.y = Math.sin(Math.PI * u) * 1.25;
    actor.moving = true;
    actor.yaw = Math.atan2(r.toX - r.fromX, r.toZ - r.fromZ);
  } else {
    // The wheel: a smooth rise, a turn at the top, a smooth landing.
    const lift = Math.sin(Math.PI * Math.min(1, u * 1.05));
    actor.x = r.x;
    actor.z = r.z;
    actor.y = lift * (GIMMICK.park.rideLift || 4.6);
    actor.moving = false;
  }
  if (u >= 1) {
    actor.ride = null;
    actor.y = 0;
    if (r.kind === 'coaster') {
      actor.x = r.toX;
      actor.z = r.toZ;
    }
    // Never leave a passenger inside geometry: a station is open ice, but a
    // drift or a late shutter can still land the body on an edge.
    if (!isWalkable(match.stage, actor.floor, actor.x, actor.z, ACTOR.radius)) {
      const spot = openSpotFor(match.stage, { x: actor.x, z: actor.z, floor: actor.floor }, ACTOR.radius, 6);
      actor.x = spot.x;
      actor.z = spot.z;
    }
    actor.stairLock = 0.4;
    // Nobody camps the ride: a body that just got off walks a moment before it
    // can board the next one (and the coaster does not ping-pong between its
    // two stations).
    actor.rideCooldown = r.kind === 'coaster' ? 2.5 : 3;
    resetAiPath(actor);
    emit(match, 'rideEnd', { seat: actor.seat, kind: r.kind });
  }
}

function stepDoors(match, actor, gim) {
  const g = match.stage.gimmick;
  if (!g || g.kind !== 'school' || !gim || !gim.shut) return;
  for (const door of g.doors) {
    if (door.floor !== actor.floor) continue;
    if (!pointInRect(actor.x, actor.z, door)) continue;
    // Push the actor back the way it came (its own side of the shutter).
    const dz = actor.z - door.z;
    const push = Math.sign(dz || (actor.z > 0 ? 1 : -1));
    actor.z = door.z + push * (door.d / 2 + ACTOR.radius + 0.05);
    resetAiPath(actor);
  }
}

/**
 * Build 37: a frozen player is not switched to another character any more. The
 * camera stays on them and the stick pans it (render/view.js), so there is no
 * spectator seat to choose. Kept as a trivially true helper for the HUD.
 */
export function spectatorTarget(match) {
  const player = match.actors[0];
  if (player.state !== 'frozen') return null;
  return player;
}
