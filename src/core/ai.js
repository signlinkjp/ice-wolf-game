/**
 * CPU brains.
 *
 * A brain returns the same input object a finger produces, so online play and
 * offline play run through one movement path. Humans rescue, work the switches
 * and run for an opened gate; the first wolf hunts openly during Wolf Mode and
 * loiters the rest of the time; a werewolf hides as a human and transforms when
 * nobody is watching (or when it can reach a lone human).
 *
 * Build 42 is the "nobody stands still" pass. The 12-03 videos showed three
 * ways a body could stop for good, all of them fixed here:
 *   * a detour was re-drawn every single frame while a goal was avoided, so the
 *     body walked one step east, one step west, and never got anywhere,
 *   * a route that had been walked to its end was never retired: the body stood
 *     at the last cell with a goal it could not reach (a wolf whose prey had
 *     moved on, a werewolf waiting out its cooldown) and never asked again,
 *   * the unstick watcher only looked at bodies that were pushing into a wall,
 *     so a body that was simply not moving was invisible to it.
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
      wanderKey: '',
      detourKey: '',
      detourUntil: 0,
      stuckAt: 0,
      lastX: actor.x,
      lastZ: actor.z,
      stuckHits: 0,
      avoidKey: '',
      avoidUntil: 0,
      chaseSeat: null,
      chaseUntil: 0,
      thawSeat: null,
      thawUntil: 0,
      shadowing: false,
      switchJob: null,
      switchJobUntil: 0,
      linkWait: 0,
      travelAt: -99,
      arrivals: 0,
    };
  }
  return actor.ai;
}

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/**
 * Set (or keep) a goal. A goal the body could not walk to lately is refused for
 * a few seconds, so the brain takes another route instead of pushing into the
 * same wall forever. A goal with no route at all is refused at once (Build 42):
 * asking for it every frame only burned a breadth-first search per frame.
 */
function setGoal(match, actor, goal, key, force = false) {
  const ai = aiOf(actor);
  if (!force && ai.avoidKey === key && match.elapsed < ai.avoidUntil) return false;
  if (!force && ai.goalKey === key && ai.path) {
    ai.goal = goal;
    return true;
  }
  const path = findPath(navOf(match), actor, goal);
  if (!path) {
    ai.path = null;
    ai.avoidKey = key;
    ai.avoidUntil = match.elapsed + 1.5;
    return false;
  }
  ai.goal = goal;
  ai.goalKey = key;
  ai.path = path;
  ai.pathAt = match.elapsed;
  ai.wp = 0;
  ai.arrivals = 0;
  ai.linkWait = 0;
  ai.detourKey = '';
  ai.detourUntil = 0;
  return true;
}

/**
 * A short step somewhere else, for a body that is wedged on its way.
 *
 * Build 42: one detour is kept for a moment. Build 41 re-drew it on every frame
 * the avoided goal was asked for again, which is what made CPUs shiver in place
 * at a wall instead of walking away from it.
 */
function takeDetour(match, actor) {
  const ai = aiOf(actor);
  if (ai.detourKey && ai.path && match.elapsed < ai.detourUntil) return steer(match, actor);
  const spot = randomPointOn(match.stage, actor.floor, match.rng, ACTOR.radius * 1.6);
  if (!spot) {
    ai.path = null;
    return { mx: 0, mz: 0 };
  }
  const key = `detour-${Math.round(spot.x)}-${Math.round(spot.z)}`;
  ai.goal = { x: spot.x, z: spot.z, floor: actor.floor };
  ai.goalKey = key;
  ai.path = findPath(navOf(match), actor, ai.goal);
  ai.pathAt = match.elapsed;
  ai.wp = 0;
  ai.arrivals = 0;
  ai.detourKey = key;
  ai.detourUntil = match.elapsed + 1.4;
  return steer(match, actor);
}

/** Head for a goal, or take a detour when that goal is being avoided. */
function go(match, actor, goal, key) {
  if (setGoal(match, actor, goal, key)) return steer(match, actor);
  return takeDetour(match, actor);
}

function steer(match, actor) {
  const ai = aiOf(actor);
  const path = ai.path;
  if (!path || !path.length) return { mx: 0, mz: 0 };
  while (ai.wp < path.length - 1) {
    const here = path[ai.wp];
    const next = path[ai.wp + 1];
    // A stair or warp link jumps between two cells. Never step past the cell
    // before the jump: the body has to stand on the mouth for the rules to
    // carry it, and aiming at the far cell walked it away from the stairs and
    // back again (a Build 41 CPU shivered in front of the stairwell this way).
    const link = next.floor !== here.floor || Math.hypot(next.x - here.x, next.z - here.z) > 2.2;
    if (link) break;
    if (Math.hypot(here.x - actor.x, here.z - actor.z) < 1.1) ai.wp += 1;
    else break;
  }
  let node = path[Math.min(ai.wp, path.length - 1)];
  if (node.floor !== actor.floor) {
    const back = path[Math.max(0, ai.wp - 1)];
    if (back && back.floor === actor.floor) node = back;
  }
  const dx = node.x - actor.x;
  const dz = node.z - actor.z;
  const len = Math.hypot(dx, dz);
  if (len < 0.2) {
    const next = path[Math.min(ai.wp + 1, path.length - 1)];
    const link = next && (next.floor !== node.floor || Math.hypot(next.x - node.x, next.z - node.z) > 2.2);
    // Standing on the mouth of a link: the rules take it from here. If they do
    // not within half a second (a warp still cooling down), give the route up
    // rather than wait on the spot forever.
    if (link) {
      if (!ai.linkWait) ai.linkWait = match.elapsed;
      if (match.elapsed - ai.linkWait > 0.5) {
        ai.linkWait = 0;
        ai.path = null;
        ai.arrivals += 1;
        if (ai.goalKey) {
          ai.avoidKey = ai.goalKey;
          ai.avoidUntil = match.elapsed + 2;
          ai.goalKey = '';
          ai.goal = null;
        }
        ai.arrivals = 0;
      }
      return { mx: 0, mz: 0 };
    }
    // The route is walked to its end. Retire it so the brain plans again next
    // frame; a goal that keeps ending here without a step is given up, because
    // standing on the last cell is not the same as arriving (Build 41 left a
    // wolf frozen on the cell its prey had already left).
    ai.path = null;
    ai.arrivals += 1;
    if (ai.arrivals >= 3 && ai.goalKey) {
      ai.avoidKey = ai.goalKey;
      ai.avoidUntil = match.elapsed + 3;
      ai.goalKey = '';
      ai.goal = null;
      ai.wander = null;
      ai.arrivals = 0;
    }
    return { mx: 0, mz: 0 };
  }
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

function wanderPoint(match, actor, awayFrom = null) {
  const ai = aiOf(actor);
  // Only follow the wander route that belongs to the goal the body is on: a
  // leftover route from an earlier job is what froze bodies on the spot.
  if (
    ai.wander
    && ai.wanderKey
    && ai.wanderKey === ai.goalKey
    && ai.path
    && Math.hypot(ai.wander.x - actor.x, ai.wander.z - actor.z) > 2
  ) {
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
    // A body that is deliberately loitering near someone picks its spot a few
    // metres off, so it does not drift out to the distance where the brain
    // decides to follow again (which walked a werewolf back and forth).
    if (awayFrom && spot.floor === awayFrom.floor && Math.hypot(x - awayFrom.x, z - awayFrom.z) < 4.5) continue;
    if (spot.floor !== actor.floor) {
      // A body that has just come through a stair or warp stays on this floor
      // for a moment: choosing the other hall straight away walked it back into
      // the same mouth and bounced it between the halls every second.
      if (match.elapsed - (ai.travelAt || -99) < 5) continue;
      // Walk to the nearest stairwell and out the other side: aim at the
      // landing, so the approach is a push into the stairs.
      const stair = nearestStair(match, actor);
      if (!stair) continue;
      ai.wander = null;
      ai.wanderKey = `stair-${stair.id}`;
      return go(match, actor, { x: stair.exitX, z: stair.exitZ, floor: stair.toFloor }, ai.wanderKey);
    }
    ai.wander = { x, z, floor: spot.floor };
    ai.wanderKey = `wander-${Math.round(x)}-${Math.round(z)}`;
    return go(match, actor, { x, z, floor }, ai.wanderKey);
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

/**
 * Pick the prey, and stay with it for a moment. Two humans at almost the same
 * distance used to make the wolf swap its goal every frame and step nowhere
 * (12-03 videos); a body that commits to a target for a couple of seconds
 * actually closes the gap.
 */
function choosePrey(match, actor, humans) {
  const ai = aiOf(actor);
  if (!humans.length) {
    ai.chaseSeat = null;
    return null;
  }
  const nearest = nearestBy(actor, humans);
  const current = ai.chaseSeat === null || ai.chaseSeat === undefined
    ? null
    : humans.find((h) => h.seat === ai.chaseSeat) || null;
  if (!current) {
    ai.chaseSeat = nearest.seat;
    ai.chaseUntil = match.elapsed + 2.5;
    return nearest;
  }
  const dc = distance(actor, current);
  const dn = distance(actor, nearest);
  const keep = match.elapsed < ai.chaseUntil ? dc <= dn * 1.4 + 1.0 : dc <= dn;
  if (keep) return current;
  ai.chaseSeat = nearest.seat;
  ai.chaseUntil = match.elapsed + 2.5;
  return nearest;
}

/**
 * The frozen teammate this human is going to thaw. Committing to one for a few
 * seconds keeps the rescue run from flipping between two teammates of the same
 * distance, which walked a CPU back and forth without ever reaching either.
 */
function committedThaw(match, actor, frozen) {
  const ai = aiOf(actor);
  const nearest = nearestHere(actor, frozen, 16);
  const current = ai.thawSeat === null || ai.thawSeat === undefined
    ? null
    : frozen.find((f) => f.seat === ai.thawSeat) || null;
  if (current && (match.elapsed < ai.thawUntil || !nearest)) return current;
  const pickTarget = nearest || current;
  if (pickTarget) {
    ai.thawSeat = pickTarget.seat;
    ai.thawUntil = match.elapsed + 4;
  }
  return pickTarget;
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
  // Unstick (Build 41, widened in Build 42). The watcher now also sees a body
  // that has a job and is not moving at all — the old version only looked at
  // bodies pushing into a wall, so a CPU standing on a finished route stayed
  // there for the rest of the match.
  if (match.elapsed - ai.stuckAt > 0.7) {
    const moved = Math.hypot(actor.x - ai.lastX, actor.z - ai.lastZ);
    const busy = Boolean(actor.switchHold || actor.rescueHold || actor.ride);
    const wantsJob = Boolean(ai.goalKey) && !busy;
    const noRoute = !ai.path || ai.arrivals > 0;
    if (wantsJob && moved < 0.3 && (ai.pushed || noRoute)) {
      ai.stuckHits += 1;
      ai.avoidKey = ai.goalKey;
      ai.avoidUntil = match.elapsed + 3 + ai.stuckHits * 1.5;
      ai.path = null;
      ai.goal = null;
      ai.goalKey = '';
      ai.wander = null;
      ai.wanderKey = '';
      ai.detourKey = '';
      ai.detourUntil = 0;
      ai.tookDetour = match.elapsed;
    } else if (moved > 0.9) {
      ai.stuckHits = 0;
      ai.arrivals = 0;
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
    const thaw = committedThaw(match, actor, frozen);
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
  const prey = choosePrey(match, actor, humans);
  if (!prey) return wanderPoint(match, actor);

  if (actor.role === 'werewolf') {
    // A werewolf can only hunt while transformed.
    if (actor.wolfTimer > 0) return go(match, actor, prey, `hunt-${prey.seat}`);
    const d = distance(actor, prey);
    const ready = actor.wolfCooldown <= 0.2;
    const unwatched = humans.filter((h) => h.floor === actor.floor && distance(h, actor) < 7).length <= 1;
    if (ready && prey.floor === actor.floor && d < 4.2 && unwatched) return { mx: 0, mz: 0, wolf: true };
    const openSwitches = match.switches.filter((s) => !s.active && !s.triggered);
    // A job the werewolf has taken on runs to its end (Build 42). Build 41
    // dropped the switch the moment the prey came within 5 m and picked a new
    // wander point, so the body circled a switch without ever pressing it.
    const job = ai.switchJob === null || ai.switchJob === undefined
      ? null
      : openSwitches.find((s) => s.id === ai.switchJob) || null;
    if (job && match.elapsed < ai.switchJobUntil) {
      if (distance(actor, job) <= 1.4) {
        ai.switchJob = null;
        return { mx: 0, mz: 0, useSwitch: true };
      }
      return go(match, actor, job, `switch-${job.id}`);
    }
    ai.switchJob = null;
    // Far from the prey: follow it, to transform when the chance comes.
    if (d > 6.5) return go(match, actor, prey, `stalk-${prey.seat}`);
    // Close: look like a human — work a switch, or wander.
    const sw = nearestBy(actor, openSwitches);
    if (sw) {
      ai.switchJob = sw.id;
      ai.switchJobUntil = match.elapsed + 8;
      if (distance(actor, sw) <= 1.4) {
        ai.switchJob = null;
        return { mx: 0, mz: 0, useSwitch: true };
      }
      return go(match, actor, sw, `switch-${sw.id}`);
    }
    return wanderPoint(match, actor, prey);
  }

  // First wolf: a wolf for the whole match, in wolf body and freezing touch
  // from the first frame. It hunts a human in either hall — the nav grid knows
  // the stairs, so the route crosses by itself.
  return go(match, actor, prey, `hunt-${prey.seat}`);
}

export function makeBrain() {
  return brain;
}
