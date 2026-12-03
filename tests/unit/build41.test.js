/**
 * Build 41: the four bug fixes and the six stages' own shows, one behaviour at
 * a time. Everything here runs on the pure rules and the geometry, the same
 * code the phone runs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { STAGE_BY_ID } from '../../src/data/stages.js';
import { MATCH, WOLF, GIMMICK, ICE, ACTOR } from '../../src/config.js';
import { createMatch, stepMatch, freezeHuman, infectFrozen, completeRescue, beginRescue, activateWolf, canTransform, gimmickPhase, speedFactorAt, mulberry32, isWolfRole } from '../../src/core/rules.js';
import { isWalkable, buildNav, findPath } from '../../src/core/geometry.js';
import { brain } from '../../src/core/ai.js';

const BASE = { players: 8, wolves: 1, switches: 5, correct: 3, escape: true, trap: 'auto', duration: 180, role: 'human' };

function matchOf(stageId = 'classic', overrides = {}, seed = 4242) {
  return createMatch(STAGE_BY_ID[stageId], { ...BASE, ...overrides }, { seed });
}

function seat(match, role) {
  return match.actors.find((a) => a.role === role);
}

/* ------------------------------------------------------------------ */
/* A2 — the transform                                                  */
/* ------------------------------------------------------------------ */

test('a human who rescues trap ice transforms on the very next frame', () => {
  const match = matchOf('classic', { players: 8, wolves: 1, trap: 'always' });
  const first = seat(match, 'firstWolf');
  const victim = match.actors.find((a) => a.role === 'human' && a.seat !== 0);
  freezeHuman(match, first, victim);
  first.x = victim.x + 1;
  first.z = victim.z;
  first.floor = victim.floor;
  assert.equal(infectFrozen(match, first, victim), true);
  // Park the wolf well away so its touch cannot freeze the rescuer mid-hold.
  first.x = victim.x + 20;
  first.z = victim.z + 12;
  const rescuer = match.actors[0];
  rescuer.x = victim.x - 1;
  rescuer.z = victim.z;
  rescuer.floor = victim.floor;
  beginRescue(match, rescuer, victim);
  for (let i = 0; i < 14; i += 1) stepMatch(match, 0.1, { [rescuer.seat]: { rescue: true } });
  assert.equal(rescuer.role, 'werewolf', 'the trap turned the rescuer into a werewolf');
  assert.equal(rescuer.form, 'human');
  assert.equal(canTransform(rescuer), true, 'the button is live the moment the role changes');
  stepMatch(match, 1 / 60, { [rescuer.seat]: { wolf: true } });
  assert.equal(rescuer.form, 'wolf');
  assert.ok(rescuer.wolfTimer > 0);
});

test('the trap switch makes a werewolf that can transform at once', () => {
  const match = matchOf('classic', { players: 8, wolves: 1, trap: 'always' });
  const human = match.actors[0];
  const trap = match.switches.find((s) => s.trap);
  assert.ok(trap, 'the match has a trap switch');
  human.x = trap.x;
  human.z = trap.z;
  human.floor = trap.floor;
  for (let i = 0; i < 18; i += 1) stepMatch(match, 0.1, { [human.seat]: { useSwitch: true } });
  assert.equal(human.role, 'werewolf');
  assert.equal(canTransform(human), true);
  stepMatch(match, 1 / 60, { [human.seat]: { wolf: true } });
  assert.equal(human.form, 'wolf');
});

test('canTransform is the single answer the button and the rules share', () => {
  const match = matchOf('classic', { players: 8, wolves: 2 });
  const first = seat(match, 'firstWolf');
  const were = seat(match, 'werewolf');
  assert.equal(canTransform(first), false, 'the master wolf has no button');
  assert.equal(canTransform(were), true);
  activateWolf(match, were);
  assert.equal(canTransform(were), false, 'not twice in the same window');
  stepMatch(match, WOLF.modeSeconds, {});
  assert.equal(were.form, 'human');
  assert.equal(canTransform(were), false, 'the cooldown still runs');
  stepMatch(match, WOLF.cooldownSeconds, {});
  assert.equal(canTransform(were), true, 'and then the button is live again');
  were.state = 'frozen';
  assert.equal(canTransform(were), false, 'a frozen body cannot transform');
  were.state = 'active';
  were.ride = { kind: 'ferris', t: 0, dur: 5 };
  assert.equal(canTransform(were), false, 'nor can a body on the wheel');
});

/* ------------------------------------------------------------------ */
/* A1 — the AI crosses floors and unsticks                             */
/* ------------------------------------------------------------------ */

for (const id of ['classic', 'school', 'space']) {
  test(`${id}: the master wolf crosses to a human in the other hall`, () => {
    const match = matchOf(id, { players: 8, wolves: 1, trap: 'off' }, 31);
    const wolf = seat(match, 'firstWolf');
    for (const a of match.actors) {
      if (a === wolf) continue;
      a.role = 'human';
      a.state = 'active';
      a.form = 'human';
    }
    const human = match.actors[1];
    human.floor = wolf.floor === 1 ? 2 : 1;
    const b = human.floor === 1 ? -26 : 26;
    human.x = b;
    human.z = 20;
    wolf.x = human.floor === 1 ? 20 : -20;
    wolf.z = -18;
    wolf.floor = human.floor === 1 ? 2 : 1;
    const startFloor = wolf.floor;
    let reached = false;
    for (let t = 0; t < 45 && !reached; t += 1 / 30) {
      stepMatch(match, 1 / 30, {}, brain);
      // This test is about the route between the halls, not the match clock. A
      // CPU team can open the gate and finish the match inside the first ten
      // seconds (Build 44 made the humans survive long enough to do it), which
      // would leave the wolf standing still at the door of the measurement.
      if (match.phase !== 'play') {
        match.phase = 'play';
        match.win = null;
        match.timeLeft = match.duration;
      }
      if (wolf.floor === human.floor) reached = true;
    }
    assert.equal(reached, true, `the wolf stayed on ${startFloor}F`);
    assert.ok(isWalkable(match.stage, wolf.floor, wolf.x, wolf.z, ACTOR.radius), 'the wolf is on the ice');
  });
}

test('a CPU wedged on a wall gives up that goal and tries another route', () => {
  const match = matchOf('school', { players: 8, wolves: 1, trap: 'off' }, 4242);
  const cpu = match.actors[1];
  cpu.role = 'human';
  cpu.form = 'human';
  cpu.state = 'active';
  for (const a of match.actors) if (a !== cpu) { a.isCPU = false; }
  const sw = match.switches.find((s) => s.floor === cpu.floor && !s.trap) || match.switches[0];
  // Wedge it: put the body against a wall with a goal on the far side.
  cpu.x = sw.x;
  cpu.z = sw.z;
  cpu.floor = sw.floor;
  cpu.ai = { goal: { x: sw.x, z: sw.z, floor: sw.floor }, goalKey: 'test', path: null, pathAt: 0, wp: 0, wander: null, stuckAt: 0, lastX: cpu.x, lastZ: cpu.z, stuckHits: 0, avoidKey: '', avoidUntil: 0 };
  cpu.ai.path = findPath(buildNav(match.stage), cpu, cpu.ai.goal);
  let moved = false;
  const start = { x: cpu.x, z: cpu.z };
  for (let t = 0; t < 6; t += 1 / 30) {
    stepMatch(match, 1 / 30, { [cpu.seat]: brain(match, cpu, 1 / 30, null) });
    if (Math.hypot(cpu.x - start.x, cpu.z - start.z) > 1.5) { moved = true; break; }
  }
  assert.ok(moved, 'the CPU never left its spot');
  assert.ok(cpu.ai.avoidKey !== '' || cpu.ai.stuckHits === 0);
});

/* ------------------------------------------------------------------ */
/* A3 — a worked switch leaves the world                               */
/* ------------------------------------------------------------------ */

test('a switch that has been worked is out of play and off the map', () => {
  const match = matchOf('classic', { switches: 5, correct: 3 });
  const human = match.actors[0];
  const correct = match.switches.find((s) => s.correct);
  human.x = correct.x;
  human.z = correct.z;
  human.floor = correct.floor;
  for (let i = 0; i < 20; i += 1) stepMatch(match, 0.1, { [human.seat]: { useSwitch: true } });
  assert.equal(correct.active, true);
  // It cannot be started again, and the rules refuse a hold on it.
  human.switchHold = null;
  stepMatch(match, 0.1, { [human.seat]: { useSwitch: true } });
  assert.equal(human.switchHold, null, 'a spent switch takes no new hold');

  const dummy = match.switches.find((s) => !s.correct && !s.trap);
  human.x = dummy.x;
  human.z = dummy.z;
  human.floor = dummy.floor;
  for (let i = 0; i < 20; i += 1) stepMatch(match, 0.1, { [human.seat]: { useSwitch: true } });
  assert.equal(dummy.triggered, true);
  human.switchHold = null;
  stepMatch(match, 0.1, { [human.seat]: { useSwitch: true } });
  assert.equal(human.switchHold, null, 'a found-out decoy takes no new hold');
});

/* ------------------------------------------------------------------ */
/* A4 — the random layout is what the match plays                      */
/* ------------------------------------------------------------------ */

test('each match carries its own layout, and the AI walks that one', () => {
  const a = matchOf('classic', {}, 4242);
  const b = matchOf('classic', {}, 5151);
  const key = (m) => m.stage.switchSpots.map((s) => `${s.x.toFixed(1)},${s.z.toFixed(1)}`).join('|');
  assert.notEqual(key(a), key(b));
  for (const m of [a, b]) {
    assert.equal(m.stage.gates.length, 3);
    assert.equal(m.stage.warps.length, 4);
    assert.equal(m.stage.stairs.length, 4);
    for (const s of m.switches) {
      assert.ok(isWalkable(m.stage, s.floor, s.x, s.z, 0.55), 'a switch on the ice');
      assert.ok(s.floor === 1 || s.floor === 2);
    }
    assert.ok(m.stage.switchSpots.some((s) => s.floor === 1));
    assert.ok(m.stage.switchSpots.some((s) => s.floor === 2));
  }
});

/* ------------------------------------------------------------------ */
/* B1 — the classic ice                                                */
/* ------------------------------------------------------------------ */

test('the classic ice drifts a little after the stick is let go', () => {
  const match = matchOf('classic', { players: 7, trap: 'off' });
  // The player, alone on a calm rink: no gust and no other body to bump into.
  let gust = null;
  match.stage.gimmick = { ...match.stage.gimmick, cycle: { period: 9999, length: 0.01, kind: 'gust' } };
  const p = match.actors[0];
  for (const a of match.actors) if (a.seat !== 0) { a.isCPU = false; a.state = 'frozen'; a.frozenType = 'human'; }
  p.state = 'active';
  p.x = -40;
  p.z = 0;
  p.floor = 1;
  for (let i = 0; i < 30; i += 1) stepMatch(match, 1 / 30, { [p.seat]: { mx: 1, mz: 0 } });
  const speedAtPush = Math.hypot(p.vx, p.vz);
  assert.ok(speedAtPush > 3, `only ${speedAtPush.toFixed(2)} m/s`);
  const at = { x: p.x, z: p.z };
  for (let i = 0; i < 8; i += 1) stepMatch(match, 1 / 30, { [p.seat]: { mx: 0, mz: 0 } });
  const drift = Math.hypot(p.x - at.x, p.z - at.z);
  assert.ok(drift > 0.12, `the body stopped dead (${drift.toFixed(2)} m of drift)`);
  assert.ok(drift < 3, `the body slid ${drift.toFixed(2)} m — too far`);
  // It comes to rest.
  for (let i = 0; i < 120; i += 1) stepMatch(match, 1 / 30, { [p.seat]: { mx: 0, mz: 0 } });
  assert.ok(Math.hypot(p.vx, p.vz) < 0.2, 'the body never came to rest');
});

test('other stages are not slippery', () => {
  const match = matchOf('classic', { players: 7, trap: 'off' });
  match.stage.slippery = false;
  match.stage.gimmick = { ...match.stage.gimmick, cycle: { period: 9999, length: 0.01, kind: 'gust' } };
  const p = match.actors[0];
  for (const a of match.actors) if (a.seat !== 0) { a.isCPU = false; a.state = 'frozen'; a.frozenType = 'human'; }
  p.state = 'active';
  p.x = -40;
  p.z = 0;
  p.floor = 1;
  for (let i = 0; i < 30; i += 1) stepMatch(match, 1 / 30, { [p.seat]: { mx: 1, mz: 0 } });
  const at = { x: p.x, z: p.z };
  for (let i = 0; i < 6; i += 1) stepMatch(match, 1 / 30, { [p.seat]: { mx: 0, mz: 0 } });
  assert.ok(Math.hypot(p.x - at.x, p.z - at.z) < 0.02);
  assert.ok(ICE.accel > 0);
});

/* ------------------------------------------------------------------ */
/* B2 — the aquarium's school of big fish                              */
/* ------------------------------------------------------------------ */

test('the aquarium sends a school of several species across the view', () => {
  const match = matchOf('aquarium', { players: 7 });
  const kinds = new Set();
  let windows = 0;
  let lastOn = false;
  for (let t = 0; t < 120; t += 0.2) {
    match.elapsed = t;
    const gim = gimmickPhase(match);
    if (gim.school && !lastOn) {
      windows += 1;
      kinds.add(gim.schoolKind);
      assert.ok(gim.schoolLeft >= 3, 'the school stays long enough to matter');
    }
    lastOn = gim.school;
  }
  assert.ok(windows >= 4, `only ${windows} schools in two minutes`);
  assert.ok(kinds.size >= 2, `only one species: ${[...kinds].join(',')}`);
});

/* ------------------------------------------------------------------ */
/* B3 — the school's locked rooms                                      */
/* ------------------------------------------------------------------ */

test('the school chime shuts four rooms and no one crosses a doorway', () => {
  const match = matchOf('school', { players: 7, trap: 'off' });
  const g = match.stage.gimmick;
  const cycle = g.cycle;
  match.elapsed = cycle.chime + 0.5; // shut
  const gim = gimmickPhase(match);
  assert.equal(gim.shut, true);
  assert.equal(gim.rooms.length, 4, 'four rooms are closed');
  const room = g.rooms[0];
  const door = g.doors.find((d) => d.room === room.id);
  const human = match.actors[0];
  for (const a of match.actors) if (a.seat !== 0) { a.isCPU = false; a.state = 'frozen'; a.frozenType = 'human'; }
  human.state = 'active';
  human.floor = room.floor;
  human.x = door.x;
  human.z = door.z + (door.z > room.z ? -1 : 1) * 1.6;
  human.x = door.x;
  // Try to walk out through the shut doorway.
  for (let i = 0; i < 40; i += 1) {
    const dir = room.z < door.z ? 1 : -1;
    stepMatch(match, 1 / 30, { [human.seat]: { mx: 0, mz: dir } });
  }
  const inside = Math.abs(human.z - room.z) < room.d / 2 + 1.2;
  assert.ok(inside, `the body walked out of a locked room (z=${human.z.toFixed(1)}, room ${room.z})`);
  // When the shutters lift, the same doorway is open.
  match.elapsed = cycle.chime + cycle.shut + 0.2;
  assert.equal(gimmickPhase(match).shut, false);
  for (let i = 0; i < 60; i += 1) {
    const dir = room.z < door.z ? 1 : -1;
    stepMatch(match, 1 / 30, { [human.seat]: { mx: 0, mz: dir } });
  }
  assert.ok(Math.abs(human.z - room.z) > room.d / 2, 'the doorway stayed shut after the chime');
});

/* ------------------------------------------------------------------ */
/* B4 — the space journey                                              */
/* ------------------------------------------------------------------ */

test('the space voyage speeds up in flight, slows in space, and returns', () => {
  const match = matchOf('space', { players: 7 });
  const cycle = match.stage.gimmick.cycle;
  const human = match.actors[0];
  for (const a of match.actors) if (a.seat !== 0) { a.isCPU = false; a.state = 'frozen'; a.frozenType = 'human'; }
  const at = (t) => {
    match.elapsed = t;
    return gimmickPhase(match);
  };
  assert.equal(at(cycle.flight / 2).flight, true);
  assert.equal(at(cycle.flight + cycle.space / 2).space, true);
  assert.equal(at(cycle.period - 1).earth, true);
  const flight = at(cycle.flight / 2);
  const space = at(cycle.flight + cycle.space / 2);
  assert.ok(Math.abs(speedFactorAt(match, human, flight) - cycle.fast) < 1e-9);
  assert.ok(speedFactorAt(match, human, space) < 1, 'space is slower than Earth');
  assert.ok(Math.abs(speedFactorAt(match, human, at(cycle.period - 1)) - 1) < 1e-9);
});

/* ------------------------------------------------------------------ */
/* B5 — the lodge whiteout                                             */
/* ------------------------------------------------------------------ */

test('the lodge warns before every whiteout', () => {
  const match = matchOf('lodge', { players: 7 });
  let warns = 0;
  let whites = 0;
  let warnedAt = -1;
  for (let t = 0; t < 120; t += 0.2) {
    match.elapsed = t;
    const gim = gimmickPhase(match);
    if (gim.whiteoutWarn) {
      warns += 1;
      warnedAt = t;
    }
    if (gim.whiteout) {
      if (whites === 0) assert.ok(warnedAt >= 0 && t - warnedAt < 1.2, 'a whiteout came without a warning');
      whites += 1;
      assert.ok(gim.whiteoutLeft >= 1, 'the whiteout counts down');
    }
  }
  assert.ok(whites > 20, 'no whiteout happened');
  assert.ok(warns > 5, 'no warning happened');
});

/* ------------------------------------------------------------------ */
/* B6 — the park's rides                                               */
/* ------------------------------------------------------------------ */

test('the ferris wheel lifts a rider out of the chase for five seconds', () => {
  const match = matchOf('park', { players: 7, trap: 'off' });
  const attractions = match.stage.attractions;
  assert.ok(attractions.length >= 2, 'the park has its rides');
  const wheel = attractions.find((a) => a.kind === 'ferris');
  const human = match.actors[0];
  const wolf = seat(match, 'firstWolf');
  for (const a of match.actors) if (a.seat !== 0 && a !== wolf) { a.isCPU = false; a.state = 'frozen'; a.frozenType = 'human'; }
  human.role = 'human';
  human.state = 'active';
  human.floor = wheel.floor;
  human.x = wheel.x;
  human.z = wheel.z;
  wolf.x = wheel.x + 0.3;
  wolf.z = wheel.z;
  wolf.floor = wheel.floor;
  match.elapsed = MATCH.freezeGraceSeconds + 1;
  stepMatch(match, 1 / 30, {});
  assert.ok(human.ride, 'the wheel took the rider');
  assert.equal(human.state, 'active', 'a wolf touching the rider changes nothing');
  for (let i = 0; i < 8; i += 1) stepMatch(match, 1 / 30, {});
  assert.ok(human.y > 0.2, `the body was not lifted (y=${human.y.toFixed(2)})`);
  for (let t = 0; t < GIMMICK.park.rideSeconds - 0.9; t += 1 / 30) {
    stepMatch(match, 1 / 30, {});
    assert.equal(human.state, 'active');
  }
  // Once the ride is over, the wolf's touch works again.
  for (let i = 0; i < 20; i += 1) stepMatch(match, 1 / 30, {});
  assert.equal(human.ride, null);
  assert.equal(human.state, 'frozen', 'the wolf caught the rider on the way down');
});

test('the coaster carries a body to the other station in under three seconds', () => {
  const match = matchOf('park', { players: 7, trap: 'off' });
  const coasters = match.stage.attractions.filter((a) => a.kind === 'coaster');
  assert.equal(coasters.length, 2, 'two stations');
  const human = match.actors[0];
  for (const a of match.actors) if (a.seat !== 0) { a.isCPU = false; a.state = 'frozen'; a.frozenType = 'human'; }
  human.role = 'human';
  human.state = 'active';
  human.floor = coasters[0].floor;
  human.x = coasters[0].x;
  human.z = coasters[0].z;
  stepMatch(match, 1 / 30, {});
  assert.equal(human.ride.kind, 'coaster');
  for (let t = 0; t < GIMMICK.park.coasterSeconds + 0.2; t += 1 / 30) stepMatch(match, 1 / 30, {});
  assert.equal(human.ride, null);
  assert.ok(Math.hypot(human.x - coasters[1].x, human.z - coasters[1].z) < 0.2, 'the ride did not end at the other station');
});
