/**
 * でいのスタジオ動画の指摘に対する第3弾 (ICE WOLF) の回帰ガード。
 *
 *   IW-3  試合後にだけ狼の正体が出る（プレイ中・HUD には出さない）
 *   IW-1  内壁も遮蔽フェードの対象として登録される
 *   IW-4  aquarium の tank / coral / fish は遮蔽フェードの対象
 *   IW-4b マンタは意図的な視界遮断ギミックなので、フェード対象に戻さない
 *   IW-2  足音は audio.js の合成で、自分の歩行と近くの気配だけ
 *
 * 描画そのものは Playwright の実画面確認で見る。ここでは DOM なしで確かめ
 * られる範囲 (データ・ソースの構造・登録) を固定する。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { wolfRevealRows } from '../../src/ui.js';
import { createMatch } from '../../src/core/rules.js';
import { STAGE_BY_ID } from '../../src/data/stages.js';
import { TEXTS } from '../../src/i18n.js';
import { audio } from '../../src/audio.js';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const read = (p) => readFile(path.join(ROOT, p), 'utf8');

/* ---------------- IW-3 ---------------- */

test('IW-3: the result screen names every wolf with its seat letter and type', () => {
  const match = {
    actors: [
      { seat: 0, name: 'YOU', displayName: 'YOU', role: 'human' },
      { seat: 1, name: 'A', displayName: 'A', role: 'human' },
      { seat: 2, name: 'B', displayName: 'B', role: 'firstWolf' },
      { seat: 3, name: 'C', displayName: 'C', role: 'human' },
    ],
  };
  const rows = wolfRevealRows(match);
  assert.deepEqual(rows, [{ seat: 2, notice: 'B', name: 'B', role: 'firstWolf', roleKey: 'role.wolf.label' }]);
});

test('IW-3: two wolves (master + werewolf) are listed in seat order with their own labels', () => {
  const match = {
    actors: [
      { seat: 0, name: 'YOU', displayName: 'YOU', role: 'werewolf' },
      { seat: 1, name: 'A', displayName: 'A', role: 'human' },
      { seat: 2, name: 'B', displayName: 'B', role: 'firstWolf' },
    ],
  };
  const rows = wolfRevealRows(match);
  assert.deepEqual(rows.map((r) => [r.notice, r.roleKey]), [
    ['YOU', 'role.werewolf.label'],
    ['B', 'role.wolf.label'],
  ]);
});

test('IW-3: an online player is named the way the name plate above the body says', () => {
  const match = {
    actors: [
      { seat: 0, name: 'YOU', displayName: 'たろう', role: 'human' },
      { seat: 4, name: 'D', displayName: 'はなこ', role: 'werewolf' },
    ],
  };
  const rows = wolfRevealRows(match);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].notice, 'D');
  assert.equal(rows[0].name, 'はなこ');
});

test('IW-3: every real match has a wolf to reveal', () => {
  for (const stage of Object.values(STAGE_BY_ID)) {
    const m = createMatch(stage, { players: 7, wolves: 1, switches: 5, correct: 3, escape: true, trap: 'auto', duration: 180 });
    const rows = wolfRevealRows(m);
    assert.ok(rows.length >= 1, `${stage.id} has no wolf`);
    assert.equal(rows[0].roleKey, 'role.wolf.label');
  }
});

test('IW-3: the reveal only happens in showResult, never in the HUD or during play', async () => {
  const ui = await read('src/ui.js');
  const resultAt = ui.indexOf('showWolfReveal(match)');
  const defAt = ui.indexOf('showWolfReveal(match) {');
  assert.ok(resultAt > 0 && defAt > resultAt, 'showResult calls showWolfReveal');
  // The only caller of the reveal builder in the whole source is the result screen.
  const main = await read('src/main.js');
  assert.ok(!main.includes('wolfRevealRows'), 'main.js never reveals the wolf');
  assert.ok(!main.includes('resultWolves'), 'main.js never touches the reveal element');
  // In updateHud (the play HUD) there is no wolf-reveal access.
  const hudStart = ui.indexOf('updateHud(match, opts = {})');
  const hudEnd = ui.indexOf('hintFor(match)');
  assert.ok(hudStart > 0 && hudEnd > hudStart);
  assert.ok(!ui.slice(hudStart, hudEnd).includes('wolfReveal'), 'the play HUD has no reveal');
});

test('IW-3: the result screen has the reveal element and an i18n heading in all twelve languages', async () => {
  const html = await read('index.html');
  assert.ok(html.includes('id="resultWolves"'), 'result screen slot');
  const row = TEXTS['result.wolfReveal'];
  assert.equal(row.length, 12);
  assert.equal(row[0], '人狼の正体');
});

/* ---------------- IW-1 / IW-4 ---------------- */

test('IW-1: inner walls are registered as camera occluders with their own materials', async () => {
  const src = await read('src/render/stage3d.js');
  // The inner branch pushes an occluder with the wall footprint and ARENA.wallH.
  assert.match(src, /else \{\s*\/\/ でいのスタジオ IW-1[\s\S]*?occluders\.push\(\{\s*solid: \{[^}]*h,\s*mats: fadeMats,/, 'inner wall occluder');
  // Faded surfaces are owned per wall so one wall fading does not fade the rest.
  assert.ok(!src.includes('const innerMat'), 'no shared inner-wall material any more');
  assert.match(src, /: standard\(\{\s*map: brickTexture\(stage\.palette\.wall, \{ repeatX: 4, repeatY: 1, rows: 3, cols: 6 \}\)/, 'inner wall owns its body material');
  assert.ok(src.includes('capMat.clone()'), 'inner wall owns its cap material');
  assert.ok(src.includes('sideMat.clone()'), 'inner wall owns its plinth material');
  assert.ok(src.includes('stripeMat.clone()'), 'inner wall owns its stripe material');
});

test('IW-4: aquarium tank, coral and fish are fade-only occluders', async () => {
  const src = await read('src/render/stage3d.js');
  assert.match(src, /p\.type === 'tank'\)[^\n]*fadeOnly: true/);
  assert.match(src, /p\.type === 'coral'\)[^\n]*fadeOnly: true/);
  assert.match(src, /p\.type === 'fish'\)[^\n]*fadeOnly: true/);
});

test('IW-4b: the manta stays opaque — it is the aquarium\'s sight-blocking gimmick, not a fade occluder', async () => {
  // でいのスタジオ指摘の訂正: 3D のマンタが横切る間はわざと見えづらくする設計。
  // だから stage の occluder には登録しない（動く occluder の跡も残さない）。
  const src = await read('src/render/stage3d.js');
  assert.ok(!src.includes('mantaSolid'), 'no moving manta occluder');
  assert.ok(!src.includes('show.occluders'), 'the show no longer hands an occluder to the stage');
  assert.ok(!/manta[^\n]*fadeOnly/.test(src), 'the manta is never faded');
  // The manta itself is still drawn and swims on its cycle.
  assert.match(src, /manta\.position\.set\(-54 \+ phase \* 64/);
  // And the camera boom still refuses every fade-only occluder (tank/coral/fish).
  const view = await read('src/render/view.js');
  assert.ok(view.includes('|| s.fadeOnly) continue'), 'fade-only occluders never move the camera boom');
});

test('IW-4: the fade keeps each material\'s own opacity and transparency', async () => {
  const view = await read('src/render/view.js');
  assert.ok(view.includes('m.userData.occlBase ?? 1'), 'base opacity');
  assert.ok(view.includes('m.userData.occlTransparent === true'), 'original transparency kept');
  assert.ok(view.includes('m.opacity = s.fade * base'), 'fade multiplies the base');
});

/* ---------------- IW-2 ---------------- */

test('IW-2: the audio synth has a soft footstep and main wires own + nearby steps to it', async () => {
  assert.equal(typeof audio.footstep, 'function');
  const main = await read('src/main.js');
  assert.ok(main.includes('updateFootsteps()'), 'footstep clock');
  assert.ok(main.includes('audio.footstep('), 'plays through audio.js');
  assert.ok(main.includes('this.settings.sound'), 'follows the sound setting');
  // Fairness: a werewolf in human form must not sound different from a human.
  const at = main.indexOf('updateFootsteps() {');
  const body = main.slice(at, at + 2200);
  assert.ok(body.includes('isWolfForm('), 'weight only for a body in wolf form');
  assert.ok(!/role === 'werewolf'|role === 'firstWolf'/.test(body), 'footsteps never key off the hidden role');
});
