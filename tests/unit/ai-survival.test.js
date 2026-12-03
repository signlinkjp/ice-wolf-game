/**
 * Build 44: the "look at the wolf" pass.
 *
 * The 12-04 park video (3:00 -> 2:35) ended with 0 alive and 7 frozen: every CPU
 * human had walked to a switch or to a teammate's ice with the master wolf
 * beside it. This file pins the fix the way the brief asks for it:
 *
 *   * on all six stages, many seeds, no CPU-only match loses every human inside
 *     the first 25 seconds,
 *   * no CPU human spends its time standing still without a hold to explain it,
 *   * a human that sees a wolf in its wolf body runs from it,
 *   * ice a wolf is standing over is not treated as a rescue,
 *   * one rescuer per ice,
 *   * a switch the body can only reach to 1.6 m is still pressed (the rules'
 *     reach is 1.75 m; the old brain waited for 1.4 m and stood there).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { STAGES } from '../../src/data/stages.js';
import { ACTOR, RESCUE, SWITCH } from '../../src/config.js';
import { createMatch, stepMatch, freezeHuman } from '../../src/core/rules.js';
import { brain } from '../../src/core/ai.js';
import { isWalkable, randomPointOn } from '../../src/core/geometry.js';

const DT = 1 / 30;
const SEEDS = [100, 137, 174, 211, 248, 285, 322, 359];

/** Park every other body out of the way, so one scene is what is measured. */
function isolate(match, keep) {
  for (const a of match.actors) {
    a.isCPU = true;
    if (a === keep) continue;
    a.role = 'human';
    a.form = 'human';
    a.state = 'escaped';
    a.out = true;
  }
}

/* ------------------------------------------------------------------ */
/* 1. No match is wiped inside 25 s, on any stage                     */
/* ------------------------------------------------------------------ */

for (const stage of STAGES) {
  test(`${stage.id}: 8 seeds x 45 s — the humans are not wiped inside 25 s`, () => {
    const wipes = [];
    for (const seed of SEEDS) {
      const match = createMatch(
        stage,
        { players: 7, wolves: 1, switches: 5, correct: 3, duration: 180, trap: 'off' },
        { seed },
      );
      for (const a of match.actors) a.isCPU = true;
      let t = 0;
      let allFrozenAt = null;
      while (t < 45 && match.phase === 'play') {
        stepMatch(match, DT, {}, brain);
        t += DT;
        if (!allFrozenAt && match.actors.every((a) => a.role !== 'human' || a.state !== 'active')) {
          allFrozenAt = t;
        }
      }
      if (allFrozenAt !== null && allFrozenAt < 25) {
        wipes.push(`seed ${seed}: all ${match.actors.filter((a) => a.role === 'human').length} humans frozen at ${allFrozenAt.toFixed(1)} s`);
      }
    }
    assert.deepEqual(wipes, [], wipes.join('\n'));
  });
}

/* ------------------------------------------------------------------ */
/* 2. A CPU human does not stand around with nothing to hold          */
/* ------------------------------------------------------------------ */

test('no CPU human stands still without a switch or rescue hold', () => {
  const offenders = [];
  let samples = 0;
  let idle = 0;
  for (const stage of STAGES) {
    for (const seed of SEEDS.slice(0, 4)) {
      const match = createMatch(
        stage,
        { players: 7, wolves: 1, switches: 5, correct: 3, duration: 180, trap: 'off' },
        { seed },
      );
      for (const a of match.actors) a.isCPU = true;
      const last = new Map(match.actors.map((a) => [a.seat, { t: 0, x: a.x, z: a.z }]));
      const still = new Map(match.actors.map((a) => [a.seat, 0]));
      let t = 0;
      while (t < 45 && match.phase === 'play') {
        stepMatch(match, DT, {}, brain);
        t += DT;
        for (const a of match.actors) {
          if (a.role !== 'human') continue;
          const l = last.get(a.seat);
          if (t - l.t < 0.5) continue;
          const moved = Math.hypot(a.x - l.x, a.z - l.z);
          const busy = a.switchHold || a.rescueHold || a.ride || a.state !== 'active';
          if (!busy) {
            samples += 1;
            if (moved < 0.3) {
              idle += 1;
              const stillFor = (still.get(a.seat) || 0) + 0.5;
              still.set(a.seat, stillFor);
              // 1.5 s is a re-plan or an arrival; a body that really froze sits
              // far longer (the 12-04 run stood still for the whole match).
              if (stillFor >= 2) {
                offenders.push(`${stage.id} seed ${seed} seat ${a.seat}: still ${stillFor.toFixed(1)} s at ${a.x.toFixed(1)},${a.z.toFixed(1)} goal=${a.ai?.goalKey}`);
              }
            } else {
              still.set(a.seat, 0);
            }
          }
          last.set(a.seat, { t, x: a.x, z: a.z });
        }
      }
    }
  }
  assert.deepEqual(offenders, [], offenders.join('\n'));
  assert.ok(idle / Math.max(1, samples) < 0.04, `CPU humans stood still for ${(100 * idle / samples).toFixed(1)}% of their free time`);
});

/* ------------------------------------------------------------------ */
/* 3. A human runs from the master wolf                               */
/* ------------------------------------------------------------------ */

test('a human facing the master wolf runs instead of finishing its job', () => {
  const stage = STAGES.find((s) => s.id === 'classic');
  const match = createMatch(
    stage,
    { players: 4, wolves: 2, switches: 3, correct: 1, duration: 180, trap: 'off' },
    { seed: 100 },
  );
  const wolf = match.actors[0];
  const human = match.actors[1];
  isolate(match, human);
  // The master wolf is a wolf from kickoff and never sets `wolfTimer` — the
  // exact case the old brain could not see.
  wolf.isCPU = true;
  wolf.role = 'firstWolf';
  wolf.form = 'wolf';
  wolf.state = 'active';
  wolf.out = false;
  const spot = randomPointOn(match.stage, 1, match.rng, ACTOR.radius + 1) || { x: -20, z: 0, floor: 1 };
  human.x = spot.x;
  human.z = spot.z;
  human.floor = 1;
  wolf.floor = 1;
  wolf.x = spot.x + 4;
  wolf.z = spot.z;
  const start = { x: human.x, z: human.z };
  const startD = Math.hypot(human.x - wolf.x, human.z - wolf.z);
  let fled = false;
  for (let i = 0; i < 4 * 30; i += 1) {
    stepMatch(match, DT, {}, brain);
    if (human.ai && human.ai.fleeKey) fled = true;
  }
  assert.equal(human.state, 'active', 'the human was frozen while standing at its job');
  assert.ok(fled, 'the human never chose an escape route');
  assert.ok(Math.hypot(human.x - start.x, human.z - start.z) > 1.5, 'the human did not move away');
  assert.ok(Math.hypot(human.x - wolf.x, human.z - wolf.z) > 1.2, `the wolf closed to ${Math.hypot(human.x - wolf.x, human.z - wolf.z).toFixed(2)} m inside the grace window (was ${startD.toFixed(2)} m)`);
});

/* ------------------------------------------------------------------ */
/* 4. The ice holds nothing                                           */
/* ------------------------------------------------------------------ */

test('a body that is frozen loses its switch and rescue holds', () => {
  const stage = STAGES.find((s) => s.id === 'classic');
  const match = createMatch(
    stage,
    { players: 4, wolves: 1, switches: 3, correct: 1, duration: 180, trap: 'off' },
    { seed: 100 },
  );
  const wolf = match.actors[0];
  const victim = match.actors[1];
  victim.switchHold = { id: 0, t: 1.1 };
  victim.rescueHold = { seat: 2, t: 0.4 };
  victim.moving = true;
  assert.equal(freezeHuman(match, wolf, victim), true);
  assert.equal(victim.switchHold, null, 'the switch hold survived the freeze');
  assert.equal(victim.rescueHold, null, 'the rescue hold survived the freeze');
  assert.equal(victim.moving, false);

  // And a frozen body never picks one up again by itself.
  victim.switchHold = { id: 0, t: 0.5 };
  stepMatch(match, DT, {}, brain);
  assert.equal(victim.switchHold, null);
});

/* ------------------------------------------------------------------ */
/* 5. Bait ice and the pile of rescuers                              */
/* ------------------------------------------------------------------ */

test('ice a wolf is standing over is not a rescue target', () => {
  const stage = STAGES.find((s) => s.id === 'classic');
  const match = createMatch(
    stage,
    { players: 4, wolves: 2, switches: 3, correct: 1, duration: 180, trap: 'off' },
    { seed: 100 },
  );
  const wolf = match.actors[0];
  const human = match.actors[1];
  const ice = match.actors[2];
  isolate(match, human);
  wolf.isCPU = true;
  wolf.role = 'firstWolf';
  wolf.form = 'wolf';
  wolf.state = 'active';
  wolf.out = false;
  ice.role = 'human';
  ice.state = 'frozen';
  ice.out = false;
  ice.isCPU = true;
  const spot = randomPointOn(match.stage, 1, match.rng, ACTOR.radius + 1) || { x: -20, z: 0, floor: 1 };
  ice.x = spot.x;
  ice.z = spot.z;
  ice.floor = 1;
  human.x = spot.x + 3;
  human.z = spot.z;
  human.floor = 1;
  wolf.x = spot.x + 1.4;
  wolf.z = spot.z;
  wolf.floor = 1;
  const move = brain(match, human, DT);
  assert.notEqual(move.rescue, true, 'the human started a rescue under the wolf');
  assert.notEqual(human.ai.thawSeat, ice.seat, 'the human committed to the wolf’s bait');
});

test('two humans do not pile onto the same ice', () => {
  const stage = STAGES.find((s) => s.id === 'classic');
  const match = createMatch(
    stage,
    { players: 4, wolves: 1, switches: 3, correct: 1, duration: 180, trap: 'off' },
    { seed: 100 },
  );
  const a = match.actors[1];
  const b = match.actors[2];
  const ice = match.actors[3];
  a.isCPU = true;
  b.isCPU = true;
  for (const x of [a, b]) {
    x.role = 'human';
    x.state = 'active';
    x.out = false;
  }
  const wolf = match.actors[0];
  wolf.out = true;
  wolf.state = 'escaped';
  ice.role = 'human';
  ice.state = 'frozen';
  ice.out = false;
  const spot = randomPointOn(match.stage, 1, match.rng, ACTOR.radius + 1) || { x: -20, z: 0, floor: 1 };
  ice.x = spot.x;
  ice.z = spot.z;
  ice.floor = 1;
  a.x = spot.x + 1.5;
  a.z = spot.z;
  a.floor = 1;
  b.x = spot.x - 1.5;
  b.z = spot.z;
  b.floor = 1;
  brain(match, a, DT);
  brain(match, b, DT);
  const claimed = [a, b].filter((x) => x.ai && x.ai.thawSeat === ice.seat);
  assert.equal(claimed.length, 1, `${claimed.length} humans committed to the same ice`);
});

/* ------------------------------------------------------------------ */
/* 6. The rules' reach, not a shorter guess                          */
/* ------------------------------------------------------------------ */

test('a switch 1.6 m away is pressed (the rules allow 1.75 m)', () => {
  const stage = STAGES.find((s) => s.id === 'classic');
  const match = createMatch(
    stage,
    { players: 4, wolves: 1, switches: 3, correct: 1, duration: 180, trap: 'off' },
    { seed: 100 },
  );
  const human = match.actors[1];
  isolate(match, human);
  human.role = 'human';
  human.state = 'active';
  human.out = false;
  const sw = match.switches[0];
  const angle = 0;
  human.floor = sw.floor;
  human.x = sw.x + Math.cos(angle) * 1.6;
  human.z = sw.z + Math.sin(angle) * 1.6;
  if (!isWalkable(match.stage, human.floor, human.x, human.z, ACTOR.radius)) {
    // Try the other seven compass points for a 1.6 m spot on the ice.
    let found = false;
    for (let i = 0; i < 8 && !found; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      const x = sw.x + Math.cos(a) * 1.6;
      const z = sw.z + Math.sin(a) * 1.6;
      if (isWalkable(match.stage, human.floor, x, z, ACTOR.radius)) {
        human.x = x;
        human.z = z;
        found = true;
      }
    }
    assert.ok(found, 'no open spot 1.6 m from the switch');
  }
  assert.ok(Math.hypot(sw.x - human.x, sw.z - human.z) <= SWITCH.range);
  assert.ok(Math.hypot(sw.x - human.x, sw.z - human.z) > 1.4);
  const move = brain(match, human, DT);
  assert.equal(move.useSwitch, true, 'the brain would not press a switch it can reach');
});

test('the hold distances use the rules’ own reach', () => {
  // Guards a future edit from tightening the brain below the rules again.
  assert.ok(RESCUE.range > 2.0);
  assert.ok(SWITCH.range >= 1.75);
});
