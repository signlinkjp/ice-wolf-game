/**
 * CPU brains.
 *
 * A brain returns the same input object a finger produces, so online play and
 * offline play run through one movement path. Humans rescue, work the switches
 * and run for an opened gate; the first wolf hunts openly during Wolf Mode and
 * loiters the rest of the time; a werewolf hides as a human and transforms when
 * nobody is watching (or when it can reach a lone human).
 */
import { ACTOR, WOLF } from '../config.js';
import { buildNav, findPath, isWalkable, randomPointOn } from './geometry.js';
import {
  gimmickPhase,
  isWolfRole,
  livingHumans,
  targetableFrozen,
  wolvesAlive,
} from './rules.js';

function navOf(match) {
  if (!match.nav) match.nav = buildNav(match.stage);
  return match.nav;
}

function aiOf(actor) {
  if (!actor.ai) {
    actor.ai = {
      goal: null,
      goalKey: '',
      path: null,
      pathAt: 0,
      wp: 0,
      wander: null,
      stuckAt: 0,
      lastX: actor.x,
      lastZ: actor.z,
      stuckHits: 0,
      avoidKey: '',
      avoidUntil: 0,
    };
  }
  return actor.ai;
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/**
 * Set (or keep) a goal. Build 41: a goal the body could not walk to lately is
 * refused for a few seconds, so the brain takes another route instead of
 * pushing into the same wall forever.
 */
function setGoal(match, actor, goal, key, force = false) {
  const ai = aiOf(actor);
  if (!force && ai.avoidKey === key && match.elapsed < ai.avoidUntil) return false;
  if (!force && ai.goalKey === key && ai.path) return true;
  ai.goal = goal;
  ai.goalKey = key;
  ai.path = findPath(navOf(match), actor, goal);
  ai.pathAt = match.elapsed;
  ai.wp = 0;
  return Boolean(ai.path);
}

/** A short step somewhere else, for a body that is wedged on its way. */
function takeDetour(match, actor) {
  const ai = aiOf(actor);
  const spot = randomPointOn(match.stage, actor.floor, match.rng, ACTOR.radius * 1.6);
  if (!spot) return steer(match, actor);
  const key = `detour-${Math.round(spot.x)}-${Math.round(spot.z)}`;
  ai.goal = { ...spot, floor: actor.floor };
  ai.goalKey = key;
  ai.path = findPath(navOf(match), actor, ai.goal);
  ai.pathAt = match.elapsed;
  ai.wp = 0;
  return steer(match, actor);
}

/** Head for a goal, or take a detour when that goal is being avoided. */
function go(match, actor, goal, key) {
  if (setGoal(match, actor, goal, key)) return steer(match, actor);
  return takeDetour(match, actor);
}

function steer(match, actor) {
  const ai = aiOf(actor);
  if (!ai.path || !ai.path.length) return { mx: 0, mz: 0 };
  while (ai.wp < ai.path.length - 1) {
    const node = ai.path[ai.wp];
    if (Math.hypot(node.x - actor.x, node.z - actor.z) < 1.1) ai.wp += 1;
    else break;
  }
  const node = ai.path[Math.min(ai.wp, ai.path.length - 1)];
  const dx = node.x - actor.x;
  const dz = node.z - actor.z;
  const len = Math.hypot(dx, dz);
  if (len < 0.2) return { mx: 0, mz: 0 };
  return { mx: dx / len, mz: dz / len };
}

function nearestStair(match, actor) {
  let best = null;
  let bestD = Infinity;
  for (const s of match.stage.stairs) {
    if (s.floor !== actor.floor) continue;
    const d = Math.hypot(s.x - actor.x, s.z - actor.z);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

function wanderPoint(match, actor) {
  const ai = aiOf(actor);
  if (ai.wander && Math.hypot(ai.wander.x - actor.x, ai.wander.z - actor.z) > 2) {
    return steer(match, actor);
  }
  const rng = match.rng;
  for (let i = 0; i < 24; i += 1) {
    // Mostly stay on the floor you are on: a CPU that keeps changing storeys
    // never finishes a job. Cross now and then so both floors stay alive.
    const floor = actor.floor === 2 ? (rng() < 0.72 ? 2 : 1) : rng() < 0.62 ? 1 : 2;
    // The deck is a different shape on every stage, so the aim point comes from
    // the stage's own rectangles rather than a fixed "east half" box.
    const spot = randomPointOn(match.stage, floor, rng, ACTOR.radius * 1.6);
    if (!spot) continue;
    const { x, z } = spot;
    if (spot.floor !== actor.floor) {
      // Walk to the nearest stairwell and out the other side: aim at the
      // landing, so the approach is a push into the stairs (Build 37 only
      // climbs when the body is heading up).
      const stair = nearestStair(match, actor);
      if (!stair) continue;
      ai.wander = null;
      return go(match, actor, { x: stair.exitX, z: stair.exitZ, floor: stair.toFloor }, `stair-${stair.id}`);
    }
    ai.wander = { x, z, floor: spot.floor };
    return go(match, actor, { x, z, floor }, `wander-${Math.round(x)}-${Math.round(z)}`);
  }
  return { mx: 0, mz: 0 };
}

function rescueInput(match, actor, target) {
  return { mx: 0, mz: 0, rescue: true };
}

function nearestBy(actor, list, max = Infinity) {
  let best = null;
  let bestD = max;
  for (const item of list) {
    const d = distance(actor, item) + (item.floor === actor.floor ? 0 : 6);
    if (d < bestD) {
      best = item;
      bestD = d;
    }
  }
  return best;
}

/** The nearest of a list on this floor at all. */
function nearestHere(actor, list, max = Infinity) {
  let best = null;
  let bestD = max;
  for (const item of list) {
    if (item.floor !== actor.floor) continue;
    const d = distance(actor, item);
    if (d < bestD) {
      best = item;
      bestD = d;
    }
  }
  return best;
}

export function brain(match, actor, dt, gim = null) {
  const move = decide(match, actor, dt, gim);
  // Remember whether the body was actually asked to walk: a CPU standing on a
  // switch (or holding a rescue) must not be mistaken for a body wedged on a
  // wall, or the unstick logic walks it away from the job it was doing.
  if (actor.ai) actor.ai.pushed = Math.hypot(move.mx || 0, move.mz || 0) > 0.12;
  return move;
}

function decide(match, actor, dt, gim = null) {
  if (match.phase !== 'play') return { mx: 0, mz: 0 };
  if (actor.ride) return { mx: 0, mz: 0 };
  if (!actor.ai) aiOf(actor);
  const ai = actor.ai;
  // Re-path now and then; the world is small and the paths are cheap.
  if (ai.path && match.elapsed - ai.pathAt > 0.9) {
    ai.path = findPath(navOf(match), actor, ai.goal);
    ai.pathAt = match.elapsed;
    // The waypoint index belonged to the old path. Without this reset a CPU
    // chased an index into a route it was no longer taking and ping-ponged in
    // front of the school corridor (found in Build 37).
    ai.wp = 0;
  }
  // Unstick (Build 41). Build 40 dropped the path but left the goal key alone,
  // so the next line of the brain re-created the same route and the CPU ground
  // against the same wall (or the same stairwell landing) for the whole match.
  if (match.elapsed - ai.stuckAt > 0.7) {
    const moved = Math.hypot(actor.x - ai.lastX, actor.z - ai.lastZ);
    const busy = Boolean(actor.switchHold || actor.rescueHold || actor.ride);
    if (ai.goalKey && ai.pushed && !busy && moved < 0.3) {
      ai.stuckHits += 1;
      ai.avoidKey = ai.goalKey;
      ai.avoidUntil = match.elapsed + 3 + ai.stuckHits * 1.5;
      ai.path = null;
      ai.goal = null;
      ai.goalKey = '';
      ai.wander = null;
      ai.tookDetour = match.elapsed;
    } else if (moved > 0.9) {
      ai.stuckHits = 0;
    }
    ai.lastX = actor.x;
    ai.lastZ = actor.z;
    ai.stuckAt = match.elapsed;
  }
  // A body that was wedged takes a fresh direction before it picks a job again.
  if (ai.tookDetour && match.elapsed - ai.tookDetour < 1.1) return takeDetour(match, actor);

  const enemies = wolvesAlive(match);
  const nearestWolf = nearestHere(actor, enemies);
  const wolfNear = nearestWolf ? distance(actor, nearestWolf) : Infinity;
  const inWolfMode = nearestWolf ? nearestWolf.wolfTimer > 0 : false;

  if (actor.role === 'human') {
    // 1. A frozen teammate right here: keep holding the rescue.
    if (actor.rescueHold) {
      const target = match.actors.find((a) => a.seat === actor.rescueHold.seat);
      if (target && target.state === 'frozen') return rescueInput(match, actor, target);
    }
    const frozen = targetableFrozen(match);
    const thaw = nearestHere(actor, frozen, 16);
    if (thaw) {
      if (distance(actor, thaw) <= 1.9) return rescueInput(match, actor, thaw);
      if (!inWolfMode || wolfNear > 4) return go(match, actor, thaw, `thaw-${thaw.seat}`);
    }
    // A teammate frozen in the other hall is still a reason to take the stairs.
    const thawFar = thaw ? null : nearestBy(actor, frozen, 60);
    if (thawFar && !inWolfMode) return go(match, actor, thawFar, `thaw-${thawFar.seat}`);
    // 2. Run from a wolf that is hunting right now.
    if (inWolfMode && wolfNear < 6.5) {
      const dx = actor.x - nearestWolf.x;
      const dz = actor.z - nearestWolf.z;
      const len = Math.hypot(dx, dz) || 1;
      const fleeX = actor.x + (dx / len) * 6;
      const fleeZ = actor.z + (dz / len) * 6;
      if (isWalkable(match.stage, actor.floor, fleeX, fleeZ, ACTOR.radius)) {
        return go(match, actor, { x: fleeX, z: fleeZ, floor: actor.floor }, `flee-${Math.round(fleeX)}-${Math.round(fleeZ)}`);
      }
    }
    // 3. An opened gate is the win: run for it.
    if (match.gateOpened !== null) {
      const gate = match.gates.find((g) => g.open);
      if (gate) return go(match, actor, gate, `gate-${gate.id}`);
    }
    // 4. Otherwise work the switches — including the ones on the other floor,
    // because the stairwells are there to be used.
    const open = match.switches.filter((s) => !s.active && !s.triggered);
    const sw = nearestBy(actor, open);
    if (sw) {
      if (distance(actor, sw) <= 1.4) return { mx: 0, mz: 0, useSwitch: true };
      return go(match, actor, sw, `switch-${sw.id}`);
    }
    return wanderPoint(match, actor);
  }

  // ---- wolves ----
  const humans = livingHumans(match);
  const frozenList = match.actors.filter((a) => a.state === 'frozen' && a.role === 'human');
  // Only the master wolf (firstWolf) may name the bait ice; the second wolf
  // and the trap-born third wolf keep hunting. The master wolf is a wolf the
  // whole match (Build 38), so it can do this at any time.
  if (actor.role === 'firstWolf' && !match.infectionUsed && frozenList.length) {
    const near = nearestHere(actor, frozenList, WOLF.infectRange);
    if (near) return { mx: 0, mz: 0, infect: near.seat };
  }
  // Build 41: the prey can be in the other hall. A wolf that could only see its
  // own floor simply stopped at the ridge whenever the humans crossed over.
  const prey = nearestBy(actor, humans);
  if (!prey) return wanderPoint(match, actor);

  if (actor.role === 'werewolf') {
    // A werewolf can only hunt while transformed.
    if (actor.wolfTimer > 0) return go(match, actor, prey, `hunt-${prey.seat}`);
    const d = distance(actor, prey);
    const ready = actor.wolfCooldown <= 0.2;
    const unwatched = humans.filter((h) => h.floor === actor.floor && distance(h, actor) < 7).length <= 1;
    if (ready && prey.floor === actor.floor && d < 4.2 && unwatched) return { mx: 0, mz: 0, wolf: true };
    // Blend in: walk the switches like everyone else.
    const sw = nearestBy(actor, match.switches.filter((s) => !s.active && !s.triggered));
    if (sw && d > 5) {
      if (distance(actor, sw) <= 1.4) return { mx: 0, mz: 0, useSwitch: true };
      return go(match, actor, sw, `switch-${sw.id}`);
    }
    if (d > 5) return go(match, actor, prey, `stalk-${prey.seat}`);
    return wanderPoint(match, actor);
  }

  // First wolf: a wolf for the whole match, in wolf body and freezing touch
  // from the first frame. It hunts a human in either hall — the nav grid knows
  // the stairs, so the route crosses by itself.
  return go(match, actor, prey, `hunt-${prey.seat}`);
}

export function makeBrain() {
  return brain;
}
