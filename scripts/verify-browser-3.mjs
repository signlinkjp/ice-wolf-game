/**
 * Real-browser verification, part 2 of 2 — the second half of the same suite.
 *
 *   node scripts/verify-browser.mjs     # sections 1-7 (launch, sheets, stages,
 *                                       # zones, the master wolf, the controls)
 *   node scripts/verify-browser-2.mjs   # sections 8-15 (school, frozen camera,
 *                                       # lighting, result, layouts, the look,
 *                                       # CPUs, stage weight)
 *
 * SwiftShader renders this game at a few frames a second, so one process can
 * take longer than a CI job's step limit. The two files share the same header,
 * the same checks and the same summary; `npm run test:e2e` runs both, and each
 * exits non-zero on its own failures.
 *
 * Exit code 0 = every check in this part passed.
 */
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const PLAYWRIGHT_DIR = process.env.PLAYWRIGHT_DIR || '/workspace/work/dcd-b17/';
const BROWSERS = process.env.PLAYWRIGHT_BROWSERS_PATH || '/workspace/work/dcd-b17/browsers';
/* The shared libraries Chromium needs: an explicit BROWSER_LIBS wins, then the
 * repo's own .browser-libs/ (gitignored), then the machine-wide copies this
 * workspace keeps. A missing directory is skipped instead of breaking the run. */
const LIB_DIR = [
  process.env.BROWSER_LIBS,
  path.join(ROOT, '.browser-libs/usr/lib/x86_64-linux-gnu'),
  '/workspace/.browser-libs2/usr/lib/x86_64-linux-gnu',
  '/workspace/.browser-libs/usr/lib/x86_64-linux-gnu',
].filter((dir) => dir && existsSync(dir)).join(':');
process.env.PLAYWRIGHT_BROWSERS_PATH = BROWSERS;
process.env.LD_LIBRARY_PATH = [LIB_DIR, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':');

const require = createRequire(PLAYWRIGHT_DIR);
const { chromium } = require('playwright');
const { startServer } = await import('./serve.mjs');

const OUT = process.env.SHOT_DIR || '/workspace/downloads';
const PORT = Number(process.env.PORT || 8951);
const STAGES = ['classic', 'aquarium', 'park', 'lodge', 'school', 'space'];
const results = [];

function check(name, condition, detail = '') {
  results.push({ name, ok: Boolean(condition), detail });
  console.log(`${condition ? '  PASS' : '  FAIL'}  ${name}${detail && !condition ? `  (${detail})` : ''}`);
}

const errors = [];
const server = await startServer(PORT, 'www3d');
const browser = await chromium.launch({
  executablePath: path.join(BROWSERS, 'chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell'),
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const context = await browser.newContext({
  viewport: { width: 900, height: 600 },
  deviceScaleFactor: 1,
  locale: 'ja-JP',
  timezoneId: 'Asia/Tokyo',
});
await context.addInitScript(() => {
  // Record when the opening appears and disappears. The first launch builds the
  // scene during page load, so a post-load probe can arrive after a 3 s title
  // has already played.
  window.__openingLog = { shown: null, hidden: null, menu: null };
  const attach = () => {
    const opening = document.getElementById('opening');
    const menu = document.getElementById('menu');
    if (!opening || !menu) {
      setTimeout(attach, 30);
      return;
    }
    const note = () => {
      const t = performance.now();
      if (!opening.classList.contains('hidden') && window.__openingLog.shown === null) window.__openingLog.shown = t;
      if (opening.classList.contains('hidden') && window.__openingLog.shown !== null && window.__openingLog.hidden === null) window.__openingLog.hidden = t;
      if (!menu.classList.contains('hidden') && window.__openingLog.menu === null) window.__openingLog.menu = t;
    };
    note();
    new MutationObserver(note).observe(opening, { attributes: true, attributeFilter: ['class'] });
    new MutationObserver(note).observe(menu, { attributes: true, attributeFilter: ['class'] });
  };
  attach();
});

const page = await context.newPage();
// SwiftShader occasionally fails to validate a program after many scene
// rebuilds ("Shader Error ... VALIDATE_STATUS false"). It has been seen in
// Build 40 as well; the frame still renders, and every screenshot check below
// proves it. It is recorded as a warning, not a failure, so the functional
// checks stay strict without an environment flake hiding them.
const webglWarnings = [];
const isSoftwareGpuFlake = (text) => /WebGLProgram: Shader Error/.test(text) || /VALIDATE_STATUS false/.test(text);
page.on('console', (m) => {
  if (m.type() !== 'error') return;
  if (isSoftwareGpuFlake(m.text())) webglWarnings.push(m.text().slice(0, 90));
  else errors.push(`console: ${m.text()}`);
});
page.on('pageerror', (e) => {
  if (isSoftwareGpuFlake(e.message)) webglWarnings.push(e.message.slice(0, 90));
  else errors.push(`pageerror: ${e.message}`);
});

await mkdir(OUT, { recursive: true });
const shot = async (name) => {
  const file = path.join(OUT, `icewolf-b44-${name}.png`);
  try {
    await page.screenshot({ path: file, timeout: 25000 });
  } catch {
    // SwiftShader can stall a frame; one retry is enough.
    await page.waitForTimeout(600);
    await page.screenshot({ path: file, timeout: 25000 });
  }
  const s = await stat(file);
  check(`screenshot ${name} rendered (>40KB)`, s.size > 40000, `${s.size}B`);
  return file;
};

const wait = (ms) => page.waitForTimeout(ms);

async function overflow(selector) {
  return page.evaluate((sel) => {
    const out = [];
    for (const el of document.querySelectorAll(sel)) {
      if (el.offsetParent === null) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.left < -2 || r.right > window.innerWidth + 2) {
        out.push({ why: 'horizontal', text: (el.textContent || '').trim().slice(0, 30), r: [r.left, r.top, r.right, r.bottom] });
        continue;
      }
      const style = getComputedStyle(el);
      const clips = style.overflow !== 'visible' || style.textOverflow === 'ellipsis';
      if (!clips && el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0) {
        out.push({ why: 'text', text: (el.textContent || '').trim().slice(0, 30), r: [r.left, r.top, r.right, r.bottom] });
      }
    }
    return out;
  }, selector);
}

const startPlay = async (stageId) => page.evaluate((id) => {
  const app = window.iceWolf;
  app.chooseStage(id);
  app.startMatch({});
  app.phase = 'play';
  app.ui.hideBrief();
  app.ui.showCountdown(0);
}, stageId);

/* ------------------------------------------------------------------ */

/* A calm rink: no CPU brains, no gust, the player standing still. */
const calmScene = () => page.evaluate(() => {
  const app = window.iceWolf;
  app.changeSettings({ players: 7, wolves: 1, switches: 5, correct: 3, controls: 'stick' });
  app.startMatch({});
  app.phase = 'play';
  app.ui.hideBrief();
  app.ui.showCountdown(0);
  const m = app.match;
  for (const a of m.actors) {
    a.role = 'human';
    a.form = 'human';
    a.state = 'active';
    a.wolfTimer = 0;
    a.wolfCooldown = 1;
  }
  const p = m.actors[0];
  p.x = -12; p.z = 6; p.floor = 1; p.y = 0;
  // A calm scene really is calm: the classic gust and the aquarium current
  // drift a body that is holding a button, which is a different test.
  const g = m.stage.gimmick;
  if (g && g.gusts) for (const gust of g.gusts) gust.power = 0;
  if (g && g.current) for (const lane of g.current) lane.power = 0;
});

/* Each part is its own process: launch the app the way section 1 does. */
await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'load' });
await page.waitForFunction(() => window.iceWolf && window.iceWolf.view, null, { timeout: 60000 }).catch(() => {});
await page.waitForTimeout(1200);
await page.evaluate(() => {
  const app = window.iceWolf;
  if (app.phase === 'opening') app.skipOpening();
  app.pro = true;
  app.ui.setPro(true);
  app.ui.showMenu();
});

console.log('\n== 8. school: the classroom door really closes ==');
await page.evaluate(() => {
  const app = window.iceWolf;
  app.chooseStage('school');
  app.startMatch({});
  app.phase = 'play';
  app.ui.hideBrief();
  app.ui.showCountdown(0);
  const m = app.match;
  for (const a of m.actors) if (a.seat !== 0) { a.isCPU = false; a.x = 40; a.z = 15; a.floor = 2; }
  // Jump to the middle of the shutter window, then let the door fall.
  const cycle = m.stage.gimmick.cycle;
  m.elapsed = cycle.period + cycle.chime + 0.3;
});
// Software WebGL runs a few frames a second: wait for the door rather than
// trusting a wall-clock sleep.
const doorDown = await page.waitForFunction(
  () => window.iceWolf.view.stageView.shutters[0].mesh.position.y < 2.2,
  null,
  { timeout: 30000 },
).then(() => true).catch(() => false);
const shutterState = await page.evaluate(() => {
  const app = window.iceWolf;
  const m = app.match;
  const door = m.stage.gimmick.doors[0];
  const shutter = app.view.stageView.shutters[0];
  const p = m.actors[0];
  // Stand in the doorway: the shutter must push the body out.
  p.floor = door.floor;
  p.x = door.x;
  p.z = door.z;
  return { visible: shutter.mesh.visible, y: Math.round(shutter.mesh.position.y * 10) / 10, doorZ: door.z };
});
await page.waitForFunction((dz) => Math.abs(window.iceWolf.match.actors[0].z - dz) > 0.6, shutterState.doorZ, { timeout: 20000 }).catch(() => {});
const pushedState = await page.evaluate(() => {
  const app = window.iceWolf;
  const p = app.match.actors[0];
  const door = app.match.stage.gimmick.doors[0];
  return { pushed: Math.abs(p.z - door.z) > door.d / 2, pz: Math.round(p.z * 10) / 10 };
});
const school = { duringShut: { ...shutterState, doorDown }, ...pushedState };
check('the shutter is physically down during the lockdown', school.duringShut.visible && school.duringShut.doorDown && school.duringShut.y < 2.6, JSON.stringify(school));
check('standing in a closed doorway pushes the body out', school.pushed, JSON.stringify(school));
await page.evaluate(() => {
  const app = window.iceWolf;
  const p = app.match.actors[0];
  app.view.cameraPos.set(p.x, 11.8, p.z + 9.2);
  app.view.camera.position.copy(app.view.cameraPos);
  app.view.cameraLook.set(p.x, 1.2, p.z);
});
await wait(400);
await shot('school-lockdown');
const tallFade = await page.evaluate(() => {
  const app = window.iceWolf;
  app.chooseStage('park');
  app.startMatch({});
  app.phase = 'play';
  app.ui.hideBrief();
  app.ui.showCountdown(0);
  const m = app.match;
  const p = m.actors[0];
  for (const a of m.actors) if (a.seat !== 0) { a.isCPU = false; a.state = 'active'; a.x = 40; a.z = 10; a.floor = 2; }
  p.state = 'active';
  p.frozenType = null;
  // Behind the 9 m ferris wheel: the wheel must fade, not fill the frame.
  const ferris = m.stage.props.find((pr) => pr.type === 'ferris' && pr.floor === 2);
  p.floor = 2;
  p.x = ferris.x;
  p.z = -19;
  app.view.resetMatchCamera(p, 0, 0.24, 6.4);
  app.view.camYaw = 0; // camera due south, with the wheel between it and the body
  app.view.camDist = 6.4;
  for (let i = 0; i < 40; i += 1) app.view.updateCamera(m, 0.05, 'normal');
  const faded = app.view.stageView.occluders.filter((o) => o.solid.fade < 0.9).length;
  return {
    faded,
    dist: Math.round(app.view.camDist * 10) / 10,
    lift: Math.round(app.view.camLift * 10) / 10,
    ferris: { x: ferris.x, z: ferris.z },
  };
});
check('a tall prop never fills the frame (fade or camera pull-in)', tallFade.faded > 0 || tallFade.dist < 5.5, JSON.stringify(tallFade));
check('the camera also lifts near tall props', tallFade.lift > 0.3, JSON.stringify(tallFade));

console.log('\n== 9. frozen camera ==');
await calmScene();
await wait(200);
const frozenInfo = await page.evaluate(async () => {
  const app = window.iceWolf;
  const m = app.match;
  const p = m.actors[0];
  for (const a of m.actors) {
    if (a.seat === 0) continue;
    a.role = 'human';
    a.state = 'active';
    a.isCPU = false;
    a.floor = 2;
    a.x = 40;
    a.z = -12 + a.seat * 2;
  }
  p.state = 'frozen';
  p.frozenType = 'human';
  p.frozenX = p.x;
  p.frozenZ = p.z;
  p.frozenFloor = p.floor;
  m.spectateSeat = null;
  await new Promise((r) => setTimeout(r, 700));
  app.view.frozenPan.x = 0;
  app.view.frozenPan.z = 0;
  const focus = app.view.focusPoint(m);
  return {
    spectateSeat: m.spectateSeat,
    focusX: Math.round(focus.x * 10) / 10,
    focusZ: Math.round(focus.z * 10) / 10,
    px: Math.round(p.frozenX * 10) / 10,
    pz: Math.round(p.frozenZ * 10) / 10,
    overhead: app.view.camera.position.y > 10,
    specText: (document.getElementById('specText').textContent || '').trim(),
  };
});
check('frozen: no automatic switch to another character', frozenInfo.spectateSeat === null, JSON.stringify(frozenInfo));
check('frozen: camera stays on the player', Math.abs(frozenInfo.focusX - frozenInfo.px) < 0.5 && Math.abs(frozenInfo.focusZ - frozenInfo.pz) < 0.5, JSON.stringify(frozenInfo));
check('frozen: bar shows the camera hint', frozenInfo.specText.length > 0, frozenInfo.specText);

const posBefore = await page.evaluate(() => {
  const p = window.iceWolf.match.actors[0];
  return { x: p.frozenX, z: p.frozenZ, pan: { ...window.iceWolf.view.frozenPan } };
});
// The stick is only laid out during a match, so measure it here.
const stickBox = await page.locator('#stick').boundingBox();
await page.mouse.move(stickBox.x + stickBox.width / 2, stickBox.y + stickBox.height / 2);
await page.mouse.down();
await page.mouse.move(stickBox.x + stickBox.width / 2 + 46, stickBox.y + stickBox.height / 2, { steps: 6 });
await wait(900);
await page.mouse.up();
await wait(200);
const posAfter = await page.evaluate(() => {
  const app = window.iceWolf;
  const p = app.match.actors[0];
  return { x: p.frozenX, z: p.frozenZ, pan: { ...app.view.frozenPan } };
});
check('frozen: the stick does not move the frozen body', Math.hypot(posAfter.x - posBefore.x, posAfter.z - posBefore.z) < 0.01);
// A few software frames can be all the pan gets; any clear movement counts.
check('frozen: the stick pans the camera focus', Math.abs(posAfter.pan.x - posBefore.pan.x) > 0.6, `pan ${posBefore.pan.x} -> ${posAfter.pan.x}`);
await shot('frozen-camera-panned');

await page.click('#camBtn');
await wait(400);
const recentred = await page.evaluate(() => {
  const app = window.iceWolf;
  const p = app.match.actors[0];
  const focus = app.view.focusPoint(app.match);
  return { dx: Math.abs(focus.x - p.frozenX), dz: Math.abs(focus.z - p.frozenZ) };
});
check('frozen: CAM returns the camera to the player', recentred.dx < 0.4 && recentred.dz < 0.4, JSON.stringify(recentred));

/* the floor button looks at the other hall */
await page.evaluate(() => {
  const app = window.iceWolf;
  const p = app.match.actors[0];
  p.state = 'active';
  p.frozenType = null;
  app.lookOtherFloor();
  app.view.updateCamera(app.match, 0.5, 'normal');
});
await wait(400);
const otherFloor = await page.evaluate(() => {
  const f = window.iceWolf.view.focusPoint(window.iceWolf.match);
  const p = window.iceWolf.match.actors[0];
  return { focusX: Math.round(f.x), px: Math.round(p.x), floor: p.floor };
});
check('the floor button pans to the other hall', Math.abs(otherFloor.focusX - otherFloor.px) > 20, JSON.stringify(otherFloor));

console.log('\n== 10. stage lighting rules ==');
const lightRules = await page.evaluate(async () => {
  const app = window.iceWolf;
  const out = {};
  for (const id of ['classic', 'park']) {
    app.chooseStage(id);
    await new Promise((r) => setTimeout(r, 120));
    out[id] = { sun: app.view.sun.castShadow, map: app.view.renderer.shadowMap.enabled };
  }
  app.chooseStage('classic');
  return out;
});
check('classic keeps cast shadows', lightRules.classic.sun === true && lightRules.classic.map === true, JSON.stringify(lightRules.classic));
check('park turns cast shadows off', lightRules.park.sun === false && lightRules.park.map === false, JSON.stringify(lightRules.park));

console.log('\n== 11. result screen ==');
await page.evaluate(() => {
  const app = window.iceWolf;
  app.startMatch({ players: 7, wolves: 1 });
  app.phase = 'play';
  const m = app.match;
  for (const a of m.actors) if (a.role === 'human' && a.state === 'active') a.state = 'frozen';
});
await page.waitForFunction(() => !document.getElementById('result').classList.contains('hidden'), null, { timeout: 25000 }).catch(() => {});
check('result overlay appears when the match ends', await page.locator('#result').isVisible());
const resultText = await page.locator('#result').innerText();
check('result shows the wolf win', resultText.includes('WOLVES') || resultText.includes('人狼'), JSON.stringify(resultText).slice(0, 200));
await shot('result');
await page.click('#toMenuBtn');
await wait(600);

console.log('\n== 11b. the house rules are written down ==');
await page.evaluate(() => { window.iceWolf.changeLanguage('ja'); window.iceWolf.ui.openSettingsSheet(); });
await wait(300);
const ruleText = await page.locator('#sheetBody').innerText();
check('settings recommends 7 players / 1 wolf / 3:30 / 5 switches', /7人/.test(ruleText) && /3分30秒/.test(ruleText) && /スイッチ5個/.test(ruleText), ruleText.slice(0, 120));
check('settings explains the 60-second switch count', /60秒/.test(ruleText) && /スイッチ3個/.test(ruleText), ruleText.slice(0, 160));
const ruleOver = await page.evaluate(() => {
  const out = [];
  for (const el of document.querySelectorAll('#sheetBody .row, #sheetBody .chip, #sheetBody .hintline')) {
    if (el.offsetParent === null) continue;
    const r = el.getBoundingClientRect();
    if (r.left < -2 || r.right > window.innerWidth + 2) out.push((el.textContent || '').slice(0, 20));
  }
  return out;
});
check('the recommendation lines fit the sheet', ruleOver.length === 0, JSON.stringify(ruleOver));
await shot('settings-recommended');
await page.evaluate(() => window.iceWolf.ui.closeSheet());

console.log('\n== 12. layouts: English X-Large, Hindi Large, iPhone SE ==');
for (const [lang, size, tag] of [['en', 'xlarge', 'en-xlarge'], ['hi', 'large', 'hi-large'], ['ja', 'xlarge', 'ja-xlarge']]) {
  await page.evaluate(({ l, s }) => {
    const app = window.iceWolf;
    app.changeLanguage(l);
    app.changeSettings({ textSize: s, stage: 'classic' });
    app.startMatch({});
    app.phase = 'play';
    app.ui.hideBrief();
    app.ui.showCountdown(0);
    // A calm rink: with the match left to the CPU the wolves freeze everyone
    // and the result overlay covers the HUD we are here to measure.
    const m = app.match;
    m.duration = 9999;
    m.elapsed = 0;
    m.phase = 'play';
    m.win = null;
    for (const a of m.actors) {
      a.isCPU = false;
      a.role = 'human';
      a.form = 'human';
      a.state = 'active';
      a.floor = 1;
      a.x = 40; a.z = 10;
    }
    const p = m.actors[0];
    p.x = m.stage.playerSpawn.x;
    p.z = m.stage.playerSpawn.z;
    app.ui.hideResult();
    app.ui.hideWinner();
  }, { l: lang, s: size });
  await wait(700);
  const over = await overflow('.hud-card, .hud-btn, #hintBar, #actionLabel, .action:not(.big-action)');
  check(`${tag}: HUD fits without overflow`, over.length === 0, JSON.stringify(over).slice(0, 300));
  await shot(`hud-${tag}`);
  await page.evaluate(() => window.iceWolf.toMenu());
  await wait(300);
  await page.evaluate(() => window.iceWolf.ui.openSettingsSheet());
  await wait(300);
  const sheetOver = await overflow('#sheetBody .row, #sheetBody .chip, #sheetBody .hintline');
  check(`${tag}: settings sheet fits`, sheetOver.length === 0, JSON.stringify(sheetOver).slice(0, 300));
  await page.evaluate(() => window.iceWolf.ui.closeSheet());
}

await page.setViewportSize({ width: 750, height: 375 });
await page.evaluate(() => { window.iceWolf.changeLanguage('ja'); window.iceWolf.changeSettings({ textSize: 'xlarge' }); });
await wait(500);
const smallOver = await overflow('.menu-left, #startBtn');
check('iPhone SE landscape: home fits', smallOver.length === 0, JSON.stringify(smallOver).slice(0, 300));
await shot('home-iphone-se-ja-xlarge');
await page.setViewportSize({ width: 900, height: 600 });

console.log('\n== 13. the look pass: block cast, radar, edge HUD ==');
await page.evaluate(() => {
  const app = window.iceWolf;
  app.changeLanguage('ja');
  app.changeSettings({ textSize: 'standard', stage: 'classic' });
  app.startMatch({});
  app.phase = 'play';
  app.ui.hideBrief();
  app.ui.showCountdown(0);
  const m = app.match;
  const p = m.actors[0];
  p.x = -38; p.z = 2; p.floor = 1;
  app.view.resetMatchCamera(p, 0, 0.24, 6.4);
});
await wait(900);
const look = await page.evaluate(() => {
  const app = window.iceWolf;
  const actor = app.view.actors.get(0);
  const head = actor.head.children[0];
  const radar = document.getElementById('radar');
  const ctx = radar.getContext('2d');
  const data = ctx.getImageData(0, 0, radar.width, radar.height).data;
  let painted = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 0) painted += 1;
  const tag = actor.label.material.map;
  const role = document.getElementById('roleCard').getBoundingClientRect();
  const timer = document.getElementById('timerCard').getBoundingClientRect();
  return {
    stageId: app.stage.id,
    headType: head.geometry.type,
    headH: Math.round(head.geometry.parameters.height * 100) / 100,
    tagW: tag.image.width,
    radarPainted: painted,
    roleLeft: Math.round(role.left),
    timerCenter: Math.round(timer.left + timer.width / 2),
    width: window.innerWidth,
  };
});
check('the cast is built from blocky boxes', look.headType === 'BoxGeometry' && look.headH > 0.5, JSON.stringify(look));
check('the name plate is drawn at the high-resolution tag size', look.tagW >= 512, String(look.tagW));
check('the floor map is drawn while playing', look.radarPainted > 400, String(look.radarPainted));
check('the floor map is rectangular', await page.locator('#radar').evaluate(el => el.width === 186 && el.height === 205 && getComputedStyle(el).borderRadius !== '50%'));
check('the floor map is a size down from Build 43', await page.locator('#radar').evaluate(el => el.getBoundingClientRect().width <= 92), await page.locator('#radar').evaluate(el => String(Math.round(el.getBoundingClientRect().width))));
check('wolf warning overlay does not intercept touch', await page.locator('#wolfWarnings').evaluate(el => getComputedStyle(el).pointerEvents === 'none'));
check('the HUD is pushed to the edges (role left, clock centred)', look.roleLeft < 30 && Math.abs(look.timerCenter - look.width / 2) < 40, JSON.stringify(look));
await shot('look-pass-hud');

console.log('\n== 14. every stage: the CPUs run the match without freezing ==');
// Build 42: The 12-03 videos showed CPUs standing on the spot at walls. This
// plays 30 s of every stage inside the app itself (the same stepMatch + brain
// the phone runs) and looks for a body that stops.
const cpuRuns = await page.evaluate(() => {
  const app = window.iceWolf;
  const STAGES = ['classic', 'aquarium', 'park', 'lodge', 'school', 'space'];
  const out = [];
  for (const id of STAGES) {
    app.chooseStage(id);
    app.startMatch({});
    app.phase = 'play';
    app.ui.hideBrief();
    app.ui.showCountdown(0);
    const m = app.match;
    m.phase = 'play';
    m.win = null;
    m.duration = 9999;
    for (const a of m.actors) a.isCPU = true;
    const trail = new Map(m.actors.map((a) => [a.seat, []]));
    const worst = new Map(m.actors.map((a) => [a.seat, 0]));
    const next = new Map(m.actors.map((a) => [a.seat, 0]));
    const moved = new Map(m.actors.map((a) => [a.seat, 0]));
    let t = 0;
    for (let i = 0; i < 600; i += 1) {
      const before = m.actors.map((a) => ({ x: a.x, z: a.z }));
      app.step(0.05, performance.now());
      t += 0.05;
      m.actors.forEach((a, k) => moved.set(a.seat, moved.get(a.seat) + Math.hypot(a.x - before[k].x, a.z - before[k].z)));
      // Keep the world live: a match that ends early proves nothing about
      // whether the CPUs were moving.
      if (m.phase !== 'play') { m.phase = 'play'; m.win = null; m.timeLeft = 300; }
      for (const a of m.actors) {
        if (a.state === 'frozen' && t - (a.frozenAt || 0) > 1.5) {
          a.state = 'active';
          a.frozenType = null;
          a.form = 'human';
          if (a.ai) { a.ai.path = null; a.ai.goalKey = ''; a.ai.goal = null; }
        }
      }
      for (const a of m.actors) {
        // Seat 0 is the player's own seat: the stick holds it still on purpose.
        if (a.seat === 0) continue;
        if (a.state !== 'active' || a.ride) continue;
        if (t < next.get(a.seat)) continue;
        next.set(a.seat, t + 0.5);
        const list = trail.get(a.seat);
        list.push({ t, x: a.x, z: a.z, f: a.floor });
        const win = list.filter((p) => t - p.t <= 6);
        if (win.length >= 8) {
          let cx = 0, cz = 0;
          for (const p of win) { cx += p.x; cz += p.z; }
          cx /= win.length; cz /= win.length;
          let far = 0;
          for (const p of win) far = Math.max(far, Math.hypot(p.x - cx, p.z - cz));
          const same = win.every((p) => p.f === win[0].f);
          if (same && far < 1.15) {
            const dur = t - win[0].t + 0.5;
            worst.set(a.seat, Math.max(worst.get(a.seat), dur));
          }
        }
        if (list.length > 40) list.splice(0, list.length - 40);
      }
    }
    const active = m.actors.filter((a) => a.seat !== 0);
    const least = Math.min(...active.map((a) => moved.get(a.seat)));
    out.push({
      stage: id,
      cpus: active.length,
      leastMoved: Math.round(least * 10) / 10,
      worst: Math.round(Math.max(...active.map((a) => worst.get(a.seat))) * 10) / 10,
      switches: m.switches.filter((s) => s.active).length,
    });
  }
  return out;
});
for (const run of cpuRuns) {
  // A body may hold a job (a rescue run, a switch) for a few seconds, and the
  // brain commits to a thaw target for four at a time, so a short pause is not
  // the bug. Eight seconds of standing still in thirty is.
  check(`${run.stage}: 30 s of CPUs, nobody frozen in place`, run.worst < 8, JSON.stringify(run));
  check(`${run.stage}: every CPU covered ground`, run.leastMoved > 8, JSON.stringify(run));
}
await page.evaluate(() => window.iceWolf.toMenu());
await wait(300);

console.log('\n== 14b. the weight of a stage (Build 43) ==');
// What the phone actually holds and draws: one shared unit box instead of a
// thousand BoxGeometries, cached prop shapes, one set of body parts for ten
// bodies, and a pixel ratio the phone can keep up with.
const weight = await page.evaluate(async () => {
  const app = window.iceWolf;
  const STAGES = ['classic', 'aquarium', 'park', 'lodge', 'school', 'space'];
  const out = [];
  for (const id of STAGES) {
    app.chooseStage(id);
    const t0 = performance.now();
    app.startMatch({});
    const buildMs = Math.round(performance.now() - t0);
    app.phase = 'play';
    app.ui.hideBrief();
    app.ui.showCountdown(0);
    const m = app.match;
    m.duration = 9999; m.win = null;
    await new Promise((r) => setTimeout(r, 400));
    const info = app.view.renderer.info;
    info.autoReset = false;
    info.reset();
    await new Promise((r) => setTimeout(r, 600));
    const frames = Math.max(1, info.render.frame);
    const calls = Math.round(info.render.calls / frames);
    const tris = Math.round(info.render.triangles / frames);
    info.autoReset = true;
    const geos = new Set();
    const mats = new Set();
    let meshes = 0;
    app.view.scene.traverse((o) => {
      if (!(o.isMesh || o.isPoints || o.isSprite)) return;
      meshes += 1;
      if (o.geometry) geos.add(o.geometry.uuid);
      const mm = Array.isArray(o.material) ? o.material : [o.material];
      for (const x of mm) if (x) mats.add(x.uuid);
    });
    out.push({ stage: id, meshes, geos: geos.size, mats: mats.size, calls, tris, buildMs, pixelRatio: app.view.pixelRatio });
  }
  return out;
});
for (const w of weight) {
  check(`${w.stage}: geometry is shared, not one mesh one buffer`, w.geos < 250, JSON.stringify(w));
  check(`${w.stage}: under 200 draw calls a frame`, w.calls < 200, String(w.calls));
  check(`${w.stage}: the stage builds in under 600 ms`, w.buildMs < 600, `${w.buildMs} ms`);
}
check('the renderer never draws above 2x pixel ratio', Math.max(...weight.map((w) => w.pixelRatio)) <= 2, JSON.stringify(weight.map((w) => w.pixelRatio)));
console.log('  NOTE  weight: ' + weight.map((w) => `${w.stage} ${w.geos}geo/${w.mats}mat/${w.calls}calls/${w.buildMs}ms`).join('  '));
await page.evaluate(() => window.iceWolf.toMenu());
await wait(300);

console.log('\n== 15. no runtime errors ==');
check('no page errors or console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
if (webglWarnings.length) {
  console.log(`  NOTE  ${webglWarnings.length} SwiftShader program-validation warning(s) — the software renderer, not the game (frames still render): ${webglWarnings[0]}`);
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) {
  console.log('FAILED:');
  for (const f of failed) console.log(` - ${f.name} ${f.detail}`);
}
// SwiftShader can hold the close for a long time; the verdict is already in.
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 5000))]).catch(() => {});
try { server.close(); } catch { /* already closed */ }
process.exit(failed.length ? 1 : 0);
