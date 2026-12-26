// v1.3.2 — 2D クラシックの「壁の向こう側」: カメラと自キャラの間を遮っている壁だけを透けさせる。
//
// でいのスタジオさんの動画（ICE WOLF 1:07–1:14）で、2D の壁の向こう側に入ると
// 自キャラが壁に隠れて「私、どこ？」となっていた（3D のマンタが横切る間の見えづらさは
// 意図した仕掛けなので、こちらは触らない）。
//
// ここでは game.json のラベル用コードイベントのうち、壁の透け処理ブロックだけを
// 取り出し、THREE と runtimeScene の立ち会いで動かして次のことを固定する:
//   * カメラと自キャラの間の壁だけが透ける（他の壁・元のマテリアルは触らない）
//   * 自キャラが壁の前へ出たら元のマテリアルに戻る
//   * 自キャラより奥にある壁では透けない
//   * 試合中でない・凍結中は透けない（前に透けた壁も戻る）
//   * 透けている間にステージの塗り替えでマテリアルが差し替わっても、次のフレームで正しく扱う
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import { groupCode } from './helpers.mjs';

const LABEL_GROUP = 'v0.6.2 Color-independent Actor ID Labels';
const OPEN = '/* ==== v1.3.2 2D wall fade';
const CLOSE = '/* ==== end v1.3.2 2D wall fade ==== */';
const FADE = 0.24;

const wallFadeBlock = () => {
  const code = groupCode(LABEL_GROUP);
  const from = code.indexOf(OPEN);
  const to = code.indexOf(CLOSE);
  assert.ok(from >= 0 && to > from, 'the wall fade block is on the label group sheet');
  return code.slice(from, to);
};
const BLOCK = wallFadeBlock();

const makeMaterial = (name) => ({
  name,
  transparent: false,
  opacity: 1,
  depthWrite: true,
  needsUpdate: 0,
  disposed: false,
  clone() {
    const copy = makeMaterial(this.name + ':clone');
    copy.transparent = this.transparent;
    copy.opacity = this.opacity;
    copy.depthWrite = this.depthWrite;
    return copy;
  },
  dispose() { this.disposed = true; },
});

const makeWall = (x, y, w, h) => {
  const materials = [0, 1, 2, 3, 4, 5].map(() => makeMaterial('wall'));
  const mesh = { material: materials, original: materials };
  return {
    x, y, w, h, mesh,
    obj: {
      getX: () => x, getY: () => y, getWidth: () => w, getHeight: () => h,
      get3DRendererObject: () => mesh,
    },
  };
};

const makeHarness = ({ walls, reach = 600, hits = [], phase = 'Active', playerState = 'Active', testMode = false }) => {
  class Vec3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    clone() { return new Vec3(this.x, this.y, this.z); }
    project() { this.x = 0; this.y = 0; this.z = 0.99; return this; }
  }
  class Vec2 { constructor(x = 0, y = 0) { this.x = x; this.y = y; } }
  class Raycaster {
    constructor() {
      this.ray = { origin: { distanceTo: () => reach } };
      this.hits = hits;
      this.calls = 0;
      this.meshes = 0;
    }
    setFromCamera(ndc, camera) { this.calls += 1; this.ndc = ndc; this.camera = camera; }
    intersectObjects(meshes) { this.meshes = meshes.length; return this.hits; }
  }
  const THREE = { Vector3: Vec3, Vector2: Vec2, Raycaster };
  const camera = { updateMatrixWorld() { this.updated = true; } };
  const playerMesh = {
    updateMatrixWorld() { this.updated = true; },
    getWorldPosition(v) { v.x = 10; v.y = 0; v.z = 16; return v; },
  };
  const vars = {
    get: (name) => ({ getAsString: () => (name === 'RoundPhase' ? phase : '') }),
    setNumber() {}, setString() {}, setBoolean() {},
  };
  const player = playerState === null ? null : {
    getVariables: () => ({ get: () => ({ getAsString: () => playerState }) }),
    getInstanceContainer: () => ({ getLayer: () => ({ getRenderer: () => ({ getThreeCamera: () => camera }) }) }),
    getLayer: () => '',
    get3DRendererObject: () => playerMesh,
  };
  const runtimeScene = {
    __iceWolfV065TestMode: testMode,
    getObjects: (name) => (name === 'Wall' ? walls.map((wall) => wall.obj) : []),
    getVariables: () => vars,
  };
  const context = vm.createContext({ vars, player, runtimeScene, THREE, document: {}, Map, Set, Math, Array, Object, Number, Boolean });
  // GDevelop runs a code event as the body of one function each frame, so wrap it
  // the same way: the block's consts are per call, never per context.
  const run = () => vm.runInContext(`(function () {\n${BLOCK}\n})();`, context, { filename: 'game.json#v1.3.2 2D wall fade' });
  return { run, runtimeScene };
};

test('the block is a guard: without THREE it leaves every wall alone and never throws', () => {
  const context = vm.createContext({
    vars: { get: () => ({ getAsString: () => 'Active' }) },
    player: null,
    runtimeScene: { getObjects: () => [] },
    Map, Set, Math, Array, Object, Number, Boolean,
  });
  assert.doesNotThrow(() => vm.runInContext(`(function () {\n${BLOCK}\n})();`, context));
});

test('a wall between the camera and the player turns see-through, every other wall stays opaque', () => {
  const back = makeWall(-260, 268, 160, 32);
  const side = makeWall(-300, 60, 32, 160);
  const walls = [back, side];
  const harness = makeHarness({ walls, hits: [{ object: back.mesh, distance: 531 }] });
  harness.run();
  assert.notEqual(back.mesh.material, back.mesh.original, 'the blocking wall now wears its own copies');
  const faded = back.mesh.material;
  assert.equal(faded.length, 6, 'six faces');
  for (const mat of faded) {
    assert.equal(mat.transparent, true, 'see-through');
    assert.equal(Math.round(mat.opacity * 100) / 100, FADE, 'faded to the wall-fade opacity');
    assert.equal(mat.depthWrite, false, 'no depth write while see-through');
    assert.equal(mat.needsUpdate, true);
  }
  for (const mat of back.mesh.original) {
    assert.equal(mat.transparent, false, 'the source material is never edited in place');
    assert.equal(mat.opacity, 1);
    assert.equal(mat.depthWrite, true);
  }
  assert.equal(side.mesh.material, side.mesh.original, 'a wall that is not in the way keeps its own material');
  // The next frame with the same hit reuses the same copies (no per-frame clone churn).
  harness.run();
  assert.equal(back.mesh.material, faded, 'the same faded array is kept across frames');
});

test('stepping out from behind the wall restores the original materials and disposes the copies', () => {
  const back = makeWall(-260, 268, 160, 32);
  const walls = [back];
  const harness = makeHarness({ walls, hits: [{ object: back.mesh, distance: 531 }] });
  harness.run();
  const faded = back.mesh.material;
  const out = makeHarness({ walls, hits: [] });
  out.runtimeScene.__iceWolfV130WallFade = harness.runtimeScene.__iceWolfV130WallFade;
  out.run();
  assert.equal(back.mesh.material, back.mesh.original, 'the wall is back to its own material');
  assert.ok(faded.every((mat) => mat.disposed), 'the per-wall copies were disposed');
});

test('a wall behind the player (further than the body) does not fade', () => {
  const behind = makeWall(0, -400, 160, 32);
  const walls = [behind];
  const atBody = makeHarness({ walls, reach: 600, hits: [{ object: behind.mesh, distance: 600 }] });
  atBody.run();
  assert.equal(behind.mesh.material, behind.mesh.original, 'the wall at the player distance is not in front');
  const justInside = makeHarness({ walls, reach: 600, hits: [{ object: behind.mesh, distance: 598 }] });
  justInside.run();
  assert.equal(behind.mesh.material, behind.mesh.original, 'a hit inside the 2-unit guard is the body itself');
  const inFront = makeHarness({ walls, reach: 600, hits: [{ object: behind.mesh, distance: 531 }] });
  inFront.run();
  assert.notEqual(behind.mesh.material, behind.mesh.original, 'a wall truly in front fades');
});

test('no fade outside play: menu, result or frozen sees every wall solid, and a faded wall comes back', () => {
  const back = makeWall(-260, 268, 160, 32);
  const walls = [back];
  const play = makeHarness({ walls, hits: [{ object: back.mesh, distance: 531 }] });
  play.run();
  assert.notEqual(back.mesh.material, back.mesh.original, 'faded while playing');
  const cache = play.runtimeScene.__iceWolfV130WallFade;

  for (const [label, options] of [
    ['menu', { phase: 'Menu' }],
    ['result', { phase: 'Result' }],
    ['frozen', { playerState: 'Frozen' }],
  ]) {
    const fade = makeHarness({ walls, hits: [{ object: back.mesh, distance: 531 }] });
    fade.runtimeScene.__iceWolfV130WallFade = cache;
    fade.run();
    assert.notEqual(back.mesh.material, back.mesh.original, `${label}: faded again first`);
    const state = makeHarness({ walls, hits: [{ object: back.mesh, distance: 531 }], ...options });
    state.runtimeScene.__iceWolfV130WallFade = cache;
    state.run();
    assert.equal(back.mesh.material, back.mesh.original, `${label}: every wall is solid again`);
  }
});

test('a material swapped mid-fade (stage repaint) is handled on the next frame and on the way out', () => {
  const back = makeWall(-260, 268, 160, 32);
  const walls = [back];
  const harness = makeHarness({ walls, hits: [{ object: back.mesh, distance: 531 }] });
  harness.run();
  const firstFade = back.mesh.material;
  // the stage tint block clones fresh materials onto the same mesh while we are faded
  const repaint = [0, 1, 2].map(() => makeMaterial('repaint'));
  back.mesh.material = repaint;
  harness.run();
  assert.notEqual(back.mesh.material, repaint, 'the fresh material is faded again');
  assert.notEqual(back.mesh.material, firstFade, 'built from the new material, not the stale copies');
  assert.ok(back.mesh.material.every((mat) => mat.transparent && Math.round(mat.opacity * 100) / 100 === FADE));
  // and stepping out hands back exactly the repainted material
  const out = makeHarness({ walls, hits: [] });
  out.runtimeScene.__iceWolfV130WallFade = harness.runtimeScene.__iceWolfV130WallFade;
  out.run();
  assert.equal(back.mesh.material, repaint, 'the stage repaint is restored, not the pre-repaint material');
});

test('the fade only ever targets the player body, never another actor', () => {
  assert.ok(BLOCK.includes("runtimeScene.getObjects('Wall')"), 'walls are the only objects it looks up');
  assert.ok(!BLOCK.includes("getObjects('Actor')"), 'no actor is touched');
  assert.ok(BLOCK.includes("player.getVariables().get('State').getAsString() === 'Active'"), 'only a living player body fades its view');
  // The block lives in the label group, which runs every frame but never inside a
  // phase gate of its own; its own phase gate is what keeps menus and results solid.
  assert.ok(BLOCK.includes("vars.get('RoundPhase').getAsString() === 'Active'"), 'the play-phase gate is inside the block');
});
