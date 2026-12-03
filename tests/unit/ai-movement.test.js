/**
 * Build 42: the "nobody stands still" pass.
 *
 * The 12-03 videos (six screen recordings, one per stage) showed CPUs that
 * stopped dead at a wall, walked back and forth between the same two spots, or
 * bounced between two stairwells. This file proves the fix the way the brief
 * asks: whole matches on all six stages, many seeds, minutes of play, and not
 * one body that stays inside a narrow circle for long.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { STAGES } from '../../src/data/stages.js';
import { ACTOR, MATCH, PAD } from '../../src/config.js';
import { createMatch, stepMatch } from '../../src/core/rules.js';
import { brain } from '../../src/core/ai.js';
import {
  buildNav,
  findPath,
  isWalkable,
  randomPointOn,
  resolveMove,
} from '../../src/core/geometry.js';

const DT = 1 / 30;
const SAMPLE = 0.5;

/**
 * Play a whole CPU match without letting it end, and measure how long any body
 * stays inside a narrow circle.
 *
 * A frozen body would stop the match (the wolf wins), so ice is thawed after a
 * second and a half — the way a teammate would — and the thawed body turns up
 * somewhere else on the floor. Anything else would build a pile of respawning
 * teammates that the wolf then circles, which is not what we are measuring.
 */
function playCPU(stage, seed, seconds, { players = 10, wolves = 2 } = {}) {
  const match = createMatch(
    stage,
    { players, wolves, switches: 5, correct: 3, duration: 300, trap: 'off', role: 'random' },
    { seed },
  );
  for (const a of match.actors) a.isCPU = true;
  const trail = new Map(match.actors.map((a) => [a.seat, []]));
  const next = new Map(match.actors.map((a) => [a.seat, 0]));
  const worst = new Map(match.actors.map((a) => [a.seat, { dur: 0, at: 0, pos: null, goal: '', crowd: false, locked: false }]));
  const frozenAt = new Map();
  let t = 0;
  while (t < seconds) {
    stepMatch(match, DT, {}, brain);
    t += DT;
    for (const ev of match.events.splice(0)) if (ev.type === 'freeze') frozenAt.set(ev.seat, t);
    if (match.phase !== 'play') {
      match.phase = 'play';
      match.win = null;
      match.timeLeft = 300;
    }
    for (const a of match.actors) {
      if (a.state === 'frozen' && t - (frozenAt.get(a.seat) || 0) > 1.5) {
        a.state = 'active';
        a.frozenType = null;
        a.form = 'human';
        frozenAt.delete(a.seat);
        const spot = randomPointOn(match.stage, a.floor, match.rng, 0.6);
        if (spot) {
          a.x = spot.x;
          a.z = spot.z;
          a.floor = spot.floor;
        }
        if (a.ai) {
          a.ai.path = null;
          a.ai.goalKey = '';
          a.ai.goal = null;
        }
      }
    }
    for (const a of match.actors) {
      if (a.state !== 'active' || a.ride) continue;
      if (t < next.get(a.seat)) continue;
      next.set(a.seat, t + SAMPLE);
      const list = trail.get(a.seat);
      list.push({ t, x: a.x, z: a.z, floor: a.floor });
      const win = list.filter((p) => t - p.t <= 6);
      if (win.length >= 8) {
        let cx = 0;
        let cz = 0;
        for (const p of win) {
          cx += p.x;
          cz += p.z;
        }
        cx /= win.length;
        cz /= win.length;
        let far = 0;
        for (const p of win) far = Math.max(far, Math.hypot(p.x - cx, p.z - cz));
        const sameFloor = win.every((p) => p.floor === win[0].floor);
        if (sameFloor && far < 1.15) {
          const dur = t - win[0].t + SAMPLE;
          const w = worst.get(a.seat);
          if (dur > w.dur) {
            w.dur = dur;
            w.at = t;
            w.pos = { x: +a.x.toFixed(1), z: +a.z.toFixed(1), floor: a.floor };
            w.goal = a.ai ? a.ai.goalKey : '';
            w.crowd = match.actors.some((o) => o !== a
              && o.state === 'active'
              && o.floor === a.floor
              && Math.hypot(o.x - a.x, o.z - a.z) < 1.6);
            const g = match.stage.gimmick;
            // A body sealed in a classroom while the shutter is down is the
            // stage doing its job, not a stuck CPU.
            w.locked = Boolean(g && g.kind === 'school' && match.lastGimmick?.shut
              && (g.rooms || []).some((r) => r.floor === a.floor
                && Math.abs(a.x - r.x) <= r.w / 2 + 0.6
                && Math.abs(a.z - r.z) <= r.d / 2 + 0.6));
          }
        }
      }
      if (list.length > 40) list.splice(0, list.length - 40);
    }
  }
  return { match, worst };
}

/* ------------------------------------------------------------------ */
/* 1. No CPU stops on any stage                                        */
/* ------------------------------------------------------------------ */

const SEEDS = [100, 137, 174, 211, 248, 285, 322, 359, 396, 433, 470, 507];

for (const stage of STAGES) {
  test(`${stage.nameKey}: 12 seeds x 90 s — no CPU lives in a 1.2 m circle`, () => {
    const offenders = [];
    for (const seed of SEEDS) {
      const { worst, match } = playCPU(stage, seed, 90);
      for (const a of match.actors) {
        const w = worst.get(a.seat);
        if (w.dur < 5) continue;
        if (w.crowd) continue;
        if (w.locked) continue;
        // Bodies piling into an opened gate are the end of the match, not a
        // navigation bug.
        if (w.goal.startsWith('gate-')) continue;
        // The park's maze is a maze: a body between two dead ends circles one.
        if (stage.id === 'park' && match.stage.maze) {
          const r = match.stage.maze.rect;
          if (a.floor === r.floor
            && Math.abs(w.pos.x - r.x) <= r.w / 2 + 1
            && Math.abs(w.pos.z - r.z) <= r.d / 2 + 1) continue;
        }
        offenders.push(`seed ${seed} seat ${a.seat} (${a.role}) ${w.dur.toFixed(1)} s at ${w.pos.x},${w.pos.z} f${w.pos.floor} goal=${w.goal}`);
      }
    }
    assert.deepEqual(offenders, [], offenders.join('\n'));
  });
}

/* ------------------------------------------------------------------ */
/* 2. Every nav route is a route the body can actually walk            */
/* ------------------------------------------------------------------ */

test('every objective on every stage can be walked to, not just planned', () => {
  const failures = [];
  for (const stage of STAGES) {
    for (const seed of [100, 248, 470]) {
      const match = createMatch(
        stage,
        { players: 10, wolves: 2, switches: 7, correct: 3, duration: 300, trap: 'off' },
        { seed },
      );
      const nav = buildNav(match.stage);
      const targets = [
        ...match.stage.switchSpots,
        ...match.stage.gates,
        ...match.stage.stairs.map((s) => ({ x: s.x, z: s.z, floor: s.floor })),
        ...match.stage.warps.map((w) => ({ x: w.x, z: w.z, floor: w.floor })),
        ...match.stage.pads.map((p) => ({ x: p.x, z: p.z, floor: p.floor })),
      ];
      for (const from of match.actors.slice(0, 4)) {
        for (const to of targets) {
          const path = findPath(nav, from, to);
          if (!path) {
            failures.push(`${stage.id} seed ${seed}: no path to ${to.x},${to.z} f${to.floor}`);
            continue;
          }
          // Walk it: a link cell is a teleport, anything else must be ice.
          let x = from.x;
          let z = from.z;
          let floor = from.floor;
          let stalls = 0;
          for (let i = 0; i < path.length; i += 1) {
            const node = path[i];
            if (node.floor !== floor) {
              floor = node.floor;
              x = node.x;
              z = node.z;
              continue;
            }
            const dx = node.x - x;
            const dz = node.z - z;
            const len = Math.hypot(dx, dz);
            if (len > 2.2) {
              // A warp link: the far mouth is a teleport, not a walk.
              x = node.x;
              z = node.z;
              continue;
            }
            const steps = Math.max(1, Math.ceil(len / (ACTOR.speed * DT)));
            for (let k = 0; k < steps; k += 1) {
              const t = (k + 1) / steps;
              const res = resolveMove(stage === match.stage ? match.stage : stage, floor, x, z, x + dx * (1 / steps), z + dz * (1 / steps));
              if (Math.hypot(res.x - x, res.z - z) < ACTOR.speed * DT * 0.1) {
                stalls += 1;
                break;
              }
              x = res.x;
              z = res.z;
              void t;
            }
            if (stalls) break;
          }
          if (stalls) failures.push(`${stage.id} seed ${seed}: route stalls at ${x.toFixed(1)},${z.toFixed(1)} f${floor}`);
        }
      }
    }
  }
  assert.deepEqual(failures.slice(0, 8), [], failures.slice(0, 8).join('\n'));
});

/* ------------------------------------------------------------------ */
/* 3. Nobody rides the stairwell between the halls                    */
/* ------------------------------------------------------------------ */

test('no CPU bounces between stairs or warps', () => {
  const bad = [];
  for (const stage of STAGES) {
    for (const seed of SEEDS.slice(0, 6)) {
      const match = createMatch(
        stage,
        { players: 10, wolves: 2, switches: 5, correct: 3, duration: 300, trap: 'off' },
        { seed },
      );
      for (const a of match.actors) a.isCPU = true;
      const times = new Map(match.actors.map((a) => [a.seat, []]));
      const frozenAt = new Map();
      let t = 0;
      while (t < 60) {
        stepMatch(match, DT, {}, brain);
        t += DT;
        for (const ev of match.events.splice(0)) {
          if (ev.type === 'freeze') frozenAt.set(ev.seat, t);
          if (ev.type === 'stairs' || ev.type === 'warp') times.get(ev.seat)?.push(t);
        }
        if (match.phase !== 'play') {
          match.phase = 'play';
          match.win = null;
          match.timeLeft = 300;
        }
        for (const a of match.actors) {
          if (a.state === 'frozen' && t - (frozenAt.get(a.seat) || 0) > 1.5) {
            a.state = 'active';
            a.frozenType = null;
            a.form = 'human';
            frozenAt.delete(a.seat);
          }
        }
      }
      for (const [seat, list] of times) {
        // A real ping-pong takes a zone every second or two; a body that crosses
        // the map twice in a minute is just playing.
        let worst = 0;
        for (let i = 0; i < list.length; i += 1) {
          let j = i;
          while (j < list.length && list[j] - list[i] <= 8) j += 1;
          worst = Math.max(worst, j - i);
        }
        if (worst >= 5) bad.push(`${stage.id} seed ${seed} seat ${seat}: ${worst} hops in 8 s (${list.length} in a minute)`);
      }
    }
  }
  assert.deepEqual(bad, [], bad.join('\n'));
});

/* ------------------------------------------------------------------ */
/* 4. The school shutter: a CPU waits out a locked room                */
/* ------------------------------------------------------------------ */

test('a CPU in a locked classroom waits instead of grinding at the shutter', () => {
  const stage = STAGES.find((s) => s.id === 'school');
  const match = createMatch(
    stage,
    { players: 7, wolves: 1, switches: 5, correct: 3, duration: 300, trap: 'off', role: 'human' },
    { seed: 100 },
  );
  for (const a of match.actors) {
    a.isCPU = true;
    a.role = 'human';
    a.state = 'active';
    a.form = 'human';
  }
  const room = match.stage.gimmick.rooms.find((r) => r.id === '1A');
  const door = match.stage.gimmick.doors.find((d) => d.room === '1A');
  const cpu = match.actors[1];
  // Inside the classroom, with work waiting outside it.
  cpu.x = room.x + 1.2;
  cpu.z = room.z - 1.2;
  cpu.floor = room.floor;
  for (const a of match.actors) {
    if (a === cpu) continue;
    a.floor = 2;
    a.x = 40;
    a.z = 0;
  }
  const outside = match.switches.find((s) => s.floor === room.floor && !s.trap);
  outside.x = room.x + 16;
  outside.z = room.z;
  // The chime has finished: the shutter is down.
  const cycle = match.stage.gimmick.cycle;
  match.elapsed = cycle.period + cycle.chime + 0.4;
  const inside = [];
  for (let t = 0; t < 3.5; t += DT) {
    stepMatch(match, DT, {}, brain);
    match.elapsed = cycle.period + cycle.chime + 0.4 + t;
    inside.push({ x: cpu.x, z: cpu.z });
    assert.ok(isWalkable(match.stage, cpu.floor, cpu.x, cpu.z, ACTOR.radius), `left the ice at ${cpu.x.toFixed(1)},${cpu.z.toFixed(1)}`);
  }
  const escaped = inside.some((p) => Math.abs(p.x - room.x) > room.w / 2 || Math.abs(p.z - room.z) > room.d / 2);
  assert.equal(escaped, false, 'the CPU walked out of a locked classroom');
  assert.ok(Math.hypot(cpu.x - door.x, cpu.z - door.z) < room.w, 'the CPU should stay in its room');

  // When the shutter lifts, the same body leaves.
  const stillX = cpu.x;
  const stillZ = cpu.z;
  let out = false;
  for (let t = 0; t < 26 && !out; t += DT) {
    match.elapsed = cycle.period + cycle.chime + cycle.shut + 0.4 + t;
    stepMatch(match, DT, {}, brain);
    if (Math.abs(cpu.x - room.x) > room.w / 2 + 0.6 || Math.abs(cpu.z - room.z) > room.d / 2 + 0.6) out = true;
  }
  assert.ok(out, `the CPU stayed in the classroom after the shutter lifted (${stillX.toFixed(1)},${stillZ.toFixed(1)})`);
});

/* ------------------------------------------------------------------ */
/* 5. The park maze never swallows an objective                       */
/* ------------------------------------------------------------------ */

test('the park maze never grows over a pad, a switch or the spawn', () => {
  const stage = STAGES.find((s) => s.id === 'park');
  for (const seed of SEEDS) {
    const match = createMatch(
      stage,
      { players: 10, wolves: 2, switches: 7, correct: 3, duration: 300, trap: 'off' },
      { seed },
    );
    const maze = match.stage.maze;
    if (!maze) continue;
    const r = maze.rect;
    const inside = (p) => p.floor === r.floor
      && Math.abs(p.x - r.x) < r.w / 2 + 1
      && Math.abs(p.z - r.z) < r.d / 2 + 1;
    for (const p of match.stage.pads) assert.equal(inside(p), false, `seed ${seed}: pad inside the maze`);
    for (const p of match.stage.switchSpots) assert.equal(inside(p), false, `seed ${seed}: switch inside the maze`);
    assert.equal(inside(match.stage.playerSpawn), false, `seed ${seed}: the player spawns inside the maze`);
    // And the ride never runs through a wall.
    const coasters = match.stage.attractions.filter((a) => a.kind === 'coaster');
    if (coasters.length === 2) {
      const [a, b] = coasters;
      const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.4);
      for (let i = 0; i <= steps; i += 1) {
        const t = i / steps;
        const x = a.x + (b.x - a.x) * t;
        const z = a.z + (b.z - a.z) * t;
        assert.ok(isWalkable(match.stage, a.floor, x, z, 1.0), `seed ${seed}: the coaster crosses a wall at ${x.toFixed(1)},${z.toFixed(1)}`);
      }
    }
  }
});

/* ------------------------------------------------------------------ */
/* 6. Nobody is ever left inside a wall                               */
/* ------------------------------------------------------------------ */

test('every active body stands on the ice all through a match', () => {
  for (const stage of STAGES) {
    const match = createMatch(
      stage,
      { players: 10, wolves: 2, switches: 5, correct: 3, duration: 300, trap: 'off' },
      { seed: 137 },
    );
    for (const a of match.actors) a.isCPU = true;
    for (let i = 0; i < 1200; i += 1) {
      stepMatch(match, DT, {}, brain);
      if (match.phase !== 'play') {
        match.phase = 'play';
        match.win = null;
        match.timeLeft = 300;
      }
      for (const a of match.actors) {
        if (a.state !== 'active' || a.ride) continue;
        assert.ok(
          isWalkable(match.stage, a.floor, a.x, a.z, ACTOR.radius),
          `${stage.id}: seat ${a.seat} is inside geometry at ${a.x.toFixed(2)},${a.z.toFixed(2)} f${a.floor}`,
        );
      }
    }
  }
  void MATCH;
  void PAD;
});
