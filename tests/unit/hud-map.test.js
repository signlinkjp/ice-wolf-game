import test from 'node:test';
import assert from 'node:assert/strict';
import { STAGES } from '../../src/data/stages.js';
import { createMatch } from '../../src/core/rules.js';
import { DEFAULT_SETTINGS } from '../../src/config.js';
import { floorMapData, warningCandidates, wallBlocksSight, warningScreenPoint } from '../../src/core/hud-map.js';

for (const stage of STAGES) {
  test(stage.id + ': full floor plan is public-only and changes floor', () => {
    const m = createMatch(stage, {...DEFAULT_SETTINGS, role:'human', players:8, wolves:2}, {seed:42});
    for (const floor of [1,2]) {
      m.actors[0].floor=floor;
      const d=floorMapData(m);
      assert.equal(d.floor,floor);
      assert.equal(d.bounds.x1-d.bounds.x0,52);
      assert.equal(d.bounds.z1-d.bounds.z0,52);
      assert.ok(d.walls.length>=4);
      assert.equal(d.markers.filter(x=>x.kind==='stair').length,2);
      assert.equal(d.markers.filter(x=>x.kind==='warp').length,2);
      assert.ok(d.markers.every(x=>['stair','warp','switch','gateOpen','gateClosed','frozen'].includes(x.kind)));
    }
  });
}
test('only active visible-form same-floor enemies are warning candidates', () => {
  // Role assignment is seeded; choose a fixture where seat zero is human.
  let m;
  for (let seed=0; seed<30; seed++) {
    m=createMatch(STAGES[0],{...DEFAULT_SETTINGS,role:'human',players:8,wolves:2},{seed});
    if (m.actors[0].role==='human') break;
  }
  assert.equal(m.actors[0].role,'human');
  const p=m.actors[0], first=m.actors.find(a=>a.role==='firstWolf'), second=m.actors.find(a=>a.role==='werewolf');
  first.floor=p.floor; second.floor=p.floor;
  assert.deepEqual(warningCandidates(m).map(a=>a.seat),[first.seat]);
  second.form='wolf';
  assert.equal(warningCandidates(m).length,2);
  second.floor=3-p.floor;
  assert.equal(warningCandidates(m).length,1);
  first.state='frozen'; assert.equal(warningCandidates(m).length,0);
  first.state='active'; p.state='frozen';assert.equal(warningCandidates(m).length,0);
});
test('camera ray through a wall is blocked; above it is not',()=>{
  const stage=STAGES[0], wall=stage.walls.f1[0];
  const a={x:wall.x-wall.w/2-1,y:0.3,z:wall.z};
  const b={x:wall.x+wall.w/2+1,y:0.3,z:wall.z};
  assert.equal(wallBlocksSight(stage,1,a,b),true);
  assert.equal(wallBlocksSight(stage,1,{...a,y:10},{...b,y:10}),false);
});

test('warning projection rejects behind-camera and off-screen enemies',()=>{
  assert.deepEqual(warningScreenPoint({x:0,y:0,z:0.5},-5),{x:0.5,y:0.5});
  assert.equal(warningScreenPoint({x:0,y:0,z:0.5},5),null);
  assert.equal(warningScreenPoint({x:1.1,y:0,z:0.5},-5),null);
  assert.equal(warningScreenPoint({x:0,y:-1.1,z:0.5},-5),null);
  assert.equal(warningScreenPoint({x:0,y:0,z:1.1},-5),null);
});
