/**
 * Build 41: every match lays the stage out fresh.
 *
 * These tests build hundreds of layouts in Node and hold them to the promises
 * the brief makes: objectives are on open ice, they keep their distance from
 * each other, the stairs land somewhere a body can stand, every objective is
 * reachable on foot, and the park always grows a maze with a way through.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { STAGES } from '../helpers.mjs';
import { PLACE } from '../../src/config.js';
import { isWalkable, buildNav, findPath, pointInRect, floorAt } from '../../src/core/geometry.js';
import { randomLayout, layoutAudit, stairLanding, insideMaze, carveMaze } from '../../src/core/layout.js';
import { mulberry32 } from '../../src/core/rules.js';

const SEEDS = [1, 7, 99, 4242, 77777];

function layoutOf(stage, seed) {
  return randomLayout(stage, mulberry32(seed));
}

for (const stage of STAGES) {
  test(`${stage.nameKey}: a fresh layout keeps every distance (20 seeds)`, () => {
    for (const seed of SEEDS.concat([11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25])) {
      const layout = layoutOf(stage, seed);
      const problems = layoutAudit(layout);
      assert.deepEqual(problems, [], `seed ${seed}: ${problems.join('; ')}`);
      assert.equal(layout.gates.length, 3, `seed ${seed}: gates`);
      assert.equal(layout.warps.length, 4, `seed ${seed}: warps`);
      assert.equal(layout.stairs.length, 4, `seed ${seed}: stairs`);
      assert.ok(layout.switchSpots.filter((s) => s.floor === 1).length >= 4, `seed ${seed}: 1F switches`);
      assert.ok(layout.switchSpots.filter((s) => s.floor === 2).length >= 4, `seed ${seed}: 2F switches`);
    }
  });

  test(`${stage.nameKey}: every objective of a fresh layout is reachable on foot`, () => {
    for (const seed of [7, 4242]) {
      const layout = layoutOf(stage, seed);
      const nav = buildNav(layout);
      const from = layout.playerSpawn;
      const targets = [
        ...layout.switchSpots,
        ...layout.gates,
        ...layout.warps.map((w) => ({ x: w.x, z: w.z, floor: w.floor })),
        ...layout.stairs.map((s) => ({ x: s.x, z: s.z, floor: s.floor })),
      ];
      for (const t of targets) {
        assert.ok(
          isWalkable(layout, t.floor, t.x, t.z, 0.55),
          `seed ${seed}: objective ${t.x.toFixed(1)},${t.z.toFixed(1)} f${t.floor} is in geometry`,
        );
        const path = findPath(nav, from, t);
        assert.ok(path && path.length > 0, `seed ${seed}: ${t.x.toFixed(1)},${t.z.toFixed(1)} unreachable`);
      }
    }
  });

  test(`${stage.nameKey}: a stair mouth never drops the body inside a wall`, () => {
    for (const seed of SEEDS) {
      const layout = layoutOf(stage, seed);
      for (const s of layout.stairs) {
        const landing = stairLanding(s, s.floor);
        assert.ok(isWalkable(layout, landing.floor, landing.x, landing.z, 0.5), `seed ${seed}: landing ${s.id}`);
      }
    }
  });

  test(`${stage.nameKey}: the same seed gives the same world`, () => {
    const a = layoutOf(stage, 4242);
    const b = layoutOf(stage, 4242);
    assert.deepEqual(
      a.gates.map((g) => [g.x.toFixed(3), g.z.toFixed(3)]),
      b.gates.map((g) => [g.x.toFixed(3), g.z.toFixed(3)]),
    );
    assert.deepEqual(a.warps.map((w) => [w.x.toFixed(3), w.z.toFixed(3)]), b.warps.map((w) => [w.x.toFixed(3), w.z.toFixed(3)]));
    assert.deepEqual(a.switchSpots.map((s) => [s.x.toFixed(3), s.z.toFixed(3)]), b.switchSpots.map((s) => [s.x.toFixed(3), s.z.toFixed(3)]));
  });

  test(`${stage.nameKey}: another seed moves the objectives`, () => {
    const a = layoutOf(stage, 4242);
    const b = layoutOf(stage, 99);
    const key = (l) => l.warps.map((w) => `${w.x.toFixed(1)},${w.z.toFixed(1)}`).join('|')
      + l.switchSpots.map((s) => `${s.x.toFixed(1)},${s.z.toFixed(1)}`).join('|');
    assert.notEqual(key(a), key(b), 'two seeds laid out the same stage identically');
  });
}

/* ------------------------------------------------------------------ */
/* The park's maze                                                     */
/* ------------------------------------------------------------------ */

test('the amusement park grows a maze with dead ends and a way through', () => {
  for (const seed of SEEDS) {
    const stage = STAGES.find((s) => s.id === 'park');
    const layout = layoutOf(stage, seed);
    assert.ok(layout.maze, `seed ${seed}: no maze`);
    const maze = layout.maze;
    assert.ok(maze.walls.length >= 45, `seed ${seed}: only ${maze.walls.length} maze walls`);
    assert.ok(maze.deadEnds >= 3, `seed ${seed}: only ${maze.deadEnds} dead ends`);
    // The maze's walls are real geometry for that floor.
    const floorWalls = layout.walls[maze.rect.floor === 1 ? 'f1' : 'f2'];
    assert.ok(floorWalls.some((w) => w.kind === 'maze'), `seed ${seed}: maze walls are not in the world`);
    // A route from the start cell to the goal cell exists through the maze.
    const cols = maze.cols;
    const seen = new Set([maze.startCell]);
    const queue = [maze.startCell];
    while (queue.length) {
      const cur = queue.shift();
      for (const nb of maze.links[cur]) {
        if (seen.has(nb)) continue;
        seen.add(nb);
        queue.push(nb);
      }
    }
    assert.ok(seen.has(maze.goalCell), `seed ${seed}: the goal cell is walled off`);
    assert.equal(seen.size, cols * maze.rows, `seed ${seed}: some cells are unreachable`);
    // Nothing is placed inside the maze footprint.
    for (const s of layout.switchSpots) {
      if (s.floor !== maze.rect.floor) continue;
      assert.equal(insideMaze(layout, s.x, s.z), false, `seed ${seed}: switch inside the maze`);
    }
    for (const s of layout.gates) {
      if (s.floor !== maze.rect.floor) continue;
      assert.equal(insideMaze(layout, s.x, s.z), false, `seed ${seed}: gate inside the maze`);
    }
  }
});

test('a maze is a real maze: walls between cells, an opening at each end', () => {
  const maze = carveMaze({ id: 'park', floors: { 1: [{ x: -28, z: 0, w: 52, d: 52 }], 2: [{ x: 28, z: 0, w: 52, d: 52 }] } }, mulberry32(5), {
    x: -28,
    z: 0,
    floor: 1,
    cols: 6,
    rows: 6,
    cell: 3.2,
  });
  assert.ok(maze.walls.length >= 48);
  for (const w of maze.walls) assert.ok(w.w > 0 && w.d > 0);
  // The entrance is a gap: the walls around the start cell's west side are shorter.
  assert.ok(maze.start.x < maze.rect.x - maze.rect.w / 2 + 0.6);
  assert.ok(maze.goal.x > maze.rect.x + maze.rect.w / 2 - 0.6);
});

/* ------------------------------------------------------------------ */
/* The school's rooms                                                  */
/* ------------------------------------------------------------------ */

test('the school has four rooms, each closed by three walls and one shutter', () => {
  const school = STAGES.find((s) => s.id === 'school');
  const g = school.gimmick;
  assert.equal(g.rooms.length, 4);
  for (const room of g.rooms) {
    const door = g.doors.find((d) => d.room === room.id);
    assert.ok(door, `${room.id}: no shutter`);
    // The shutter stands on one edge of the room, and its width is the gap.
    const edges = [
      { side: 'north', z: room.z - room.d / 2 },
      { side: 'south', z: room.z + room.d / 2 },
      { side: 'west', x: room.x - room.w / 2 },
      { side: 'east', x: room.x + room.w / 2 },
    ];
    const onEdge = edges.find((e) => (e.z !== undefined ? Math.abs(door.z - e.z) < 0.6 : Math.abs(door.x - e.x) < 0.6));
    assert.ok(onEdge, `${room.id}: the shutter is not on the room's edge`);
    assert.ok(door.w + 0.01 >= 4 && door.w <= room.w, `${room.id}: the doorway is ${door.w} m wide`);
    // The three walls around the room exist in the stage's own wall list.
    const walls = school.walls[room.floor === 1 ? 'f1' : 'f2'];
    const near = walls.filter((w) => {
      const b = { x0: w.x - w.w / 2, x1: w.x + w.w / 2, z0: w.z - w.d / 2, z1: w.z + w.d / 2 };
      return b.x1 > room.x - room.w / 2 - 1 && b.x0 < room.x + room.w / 2 + 1
        && b.z1 > room.z - room.d / 2 - 1 && b.z0 < room.z + room.d / 2 + 1;
    });
    assert.ok(near.length >= 4, `${room.id}: only ${near.length} walls around the room`);
    assert.equal(floorAt(school, door.x, door.z), room.floor, `${room.id}: the shutter is in the wrong hall`);
    assert.equal(pointInRect(door.x, door.z, { ...room, w: room.w + 0.2, d: room.d + 0.2 }), true);
  }
});
