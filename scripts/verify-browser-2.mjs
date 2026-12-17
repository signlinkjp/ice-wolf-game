/**
 * Real-browser verification, part 2 of 3 — stair and warp zones, the master
 * wolf, and the controls (stick, rescue hold, switch hold, camera).
 *
 *   node scripts/verify-browser.mjs     # sections 1-3
 *   node scripts/verify-browser-2.mjs   # sections 4-7
 *   node scripts/verify-browser-3.mjs   # sections 8-15
 *
 * SwiftShader draws this game at a few frames a second, so one process runs
 * longer than a CI step limit; the three files share one header and one
 * summary, and `npm run test:e2e` runs all three.
 *
 * It opens the actual built game in Chromium (SwiftShader WebGL) with a
 * Japanese phone profile (locale ja-JP, Asia/Tokyo), plays each of the six
 * stages, drives the controls with real pointer events, checks the Build 38
 * systems one by one (Japanese launch, opening, two halls, stair and warp
 * zones, master wolf, contact freeze, switch signs, camera occlusion, the
 * classroom lockdown) and saves representative screenshots to downloads/.
 *
 * This file is part 1 of 2 (sections 1-7); `scripts/verify-browser-2.mjs` runs
 * sections 8-15 with the same header. `npm run test:e2e` runs both.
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

console.log('\n== 4. stair and warp zones ==');
// A calm arena: nobody frozen, no match already decided by an earlier test.
const calmMatch = (id) => page.evaluate((stageId) => {
  const app = window.iceWolf;
  app.chooseStage(stageId);
  app.startMatch({});
  app.phase = 'play';
  app.ui.hideBrief();
  app.ui.showCountdown(0);
  const m = app.match;
  m.phase = 'play';
  m.win = null;
  for (const a of m.actors) {
    a.state = 'active';
    a.frozenType = null;
    a.role = 'human';
    a.form = 'human';
    a.wolfTimer = 0;
    a.isCPU = false;
  }
}, id);
await calmMatch('classic');
await wait(300);
const stairStart = await page.evaluate(() => {
  const app = window.iceWolf;
  const m = app.match;
  const p = m.actors[0];
  const stair = m.stage.stairs.find((s) => s.floor === 1);
  p.state = 'active';
  p.frozenType = null;
  p.stairLock = 0;
  p.floor = 1;
  p.x = stair.x;
  p.z = stair.z;
  window.__stairTarget = stair.toFloor;
  return { expect: stair.toFloor };
});
await page.waitForFunction(() => window.iceWolf.match.actors[0].floor === window.__stairTarget, null, { timeout: 30000 }).catch(() => {});
const stairState = await page.evaluate(() => {
  const app = window.iceWolf;
  const p = app.match.actors[0];
  const stair = app.match.stage.stairs.find((s) => s.floor === 1);
  return {
    floor: p.floor,
    x: p.x,
    z: p.z,
    exitX: stair.exitX,
    exitZ: stair.exitZ,
    state: p.state,
    matchPhase: app.match.phase,
    appPhase: app.phase,
  };
});
const stairHop = { expect: stairStart.expect, ...stairState };
check('a stair zone carries the player to the other hall', stairHop.floor === stairHop.expect && Math.hypot(stairHop.x - stairHop.exitX, stairHop.z - stairHop.exitZ) < 0.3, JSON.stringify(stairHop));
await shot('stair-zone');

await calmMatch('classic');
await wait(250);
const warpInfo = await page.evaluate(() => {
  const app = window.iceWolf;
  const m = app.match;
  const p = m.actors[0];
  const warp = m.stage.warps.find((w) => w.floor === p.floor) || m.stage.warps[0];
  p.state = 'active';
  p.frozenType = null;
  p.floor = warp.floor;
  p.warpCooldown = 0;
  p.x = warp.x;
  p.z = warp.z;
  window.__warpTo = { x: warp.toX, z: warp.toZ, floor: warp.floor };
  return { expect: warp.floor, toX: warp.toX, toZ: warp.toZ };
});
await page.waitForFunction(
  (to) => {
    const p = window.iceWolf.match.actors[0];
    // Build 42: the body comes out beside the far mouth, not on top of it.
    return Math.hypot(p.x - to.x, p.z - to.z) < 2.2;
  },
  { x: warpInfo.toX, z: warpInfo.toZ },
  { timeout: 30000 },
).catch(() => {});
const warpState = await page.evaluate(() => {
  const p = window.iceWolf.match.actors[0];
  return { floor: p.floor, x: p.x, z: p.z };
});
const warpHop = { ...warpInfo, ...warpState };
const warpOff = Math.hypot(warpHop.x - warpHop.toX, warpHop.z - warpHop.toZ);
check('a warp crosses its own floor only', warpHop.floor === warpHop.expect && warpOff < 2.6, JSON.stringify({ ...warpHop, off: Math.round(warpOff * 100) / 100 }));

console.log('\n== 5. master wolf: always a wolf, freezes on touch ==');
const masterSetup = await page.evaluate(async () => {
  const app = window.iceWolf;
  app.chooseStage('classic');
  app.startMatch({});
  app.phase = 'play';
  app.ui.hideBrief();
  app.ui.showCountdown(0);
  const m = app.match;
  m.elapsed = 3;
  const p = m.actors[0];
  p.role = 'firstWolf';
  p.form = 'wolf';
  p.state = 'active';
  p.wolfTimer = 0;
  p.wolfCooldown = 0;
  p.floor = 1;
  p.x = -20; p.z = 0;
  app.phase = 'play';
  const human = m.actors.find((a) => a.seat !== 0);
  for (const a of m.actors) if (a.seat !== 0) { a.isCPU = false; a.role = 'human'; a.state = 'active'; a.form = 'human'; a.floor = 1; a.x = 40; a.z = 15; }
  human.x = -19.2;
  human.z = 0;
  human.floor = 1;
  app.updateHud();
  window.__wolfSeat = human.seat;
  return {
    before: { wolfTimer: p.wolfTimer, state: human.state },
    wolfTimer: p.wolfTimer,
    form: p.form,
    wolfBtnHidden: document.getElementById('wolfBtn').classList.contains('hidden'),
    infectHidden: document.getElementById('infectBtn').classList.contains('hidden'),
    hint: document.getElementById('hintBar').textContent,
    roleLabel: document.getElementById('roleText').textContent,
  };
});
// Slow software frames: wait for the touch to register, then for the view.
await page.waitForFunction(() => window.iceWolf.match.actors[window.__wolfSeat].state === 'frozen', null, { timeout: 30000 }).catch(() => {});
await page.waitForFunction(() => window.iceWolf.view.actors.get(0).wolf.visible, null, { timeout: 20000 }).catch(() => {});
const masterState = await page.evaluate(() => {
  const app = window.iceWolf;
  const human = app.match.actors[window.__wolfSeat];
  return { after: human.state, wolfBodyVisible: app.view.actors.get(0).wolf.visible };
});
const master = { ...masterSetup, ...masterState };
check('master wolf freezes a human just by touching it', master.before.state === 'active' && master.after === 'frozen', JSON.stringify(master));
check('master wolf needs no Wolf Mode button', master.wolfTimer === 0 && master.wolfBtnHidden && master.form === 'wolf', JSON.stringify(master));
check('master wolf wears the wolf body all match', master.wolfBodyVisible === true);
check('master wolf hint says it is always a wolf', /マスター鬼|ずっと鬼/.test(master.hint), master.hint);
check('master wolf can still name trap ice', master.infectHidden === false);
await page.evaluate(() => {
  const app = window.iceWolf;
  const p = app.match.actors[0];
  app.view.cameraPos.set(p.x, 11.8, p.z + 9.2);
  app.view.camera.position.copy(app.view.cameraPos);
  app.view.cameraLook.set(p.x, 1.2, p.z);
  app.view.camera.lookAt(app.view.cameraLook);
});
await wait(500);
await shot('master-wolf');

const werewolf = await page.evaluate(async () => {
  const app = window.iceWolf;
  const m = app.match;
  const p = m.actors[0];
  app.phase = 'play';
  p.role = 'werewolf';
  p.form = 'human';
  p.wolfTimer = 0;
  p.wolfCooldown = 0;
  // A transform buffered by an earlier check would fire inside this window and
  // put the wolf body back on, which is not what this check is about.
  app.pending.wolf = false;
  app.updateHud();
  const btn = document.getElementById('wolfBtn');
  const visible = !btn.classList.contains('hidden');
  const wolfBodyHidden = !app.view.actors.get(0).wolf.visible;
  await new Promise((r) => setTimeout(r, 700));
  return { visible, wolfBodyHidden: !app.view.actors.get(0).wolf.visible, label: document.getElementById('wolfLabel').textContent };
});
check('a werewolf still has the transform button and a human body', werewolf.visible && werewolf.wolfBodyHidden, JSON.stringify(werewolf));

console.log('\n== 6. controls: stick, buttons, rescue, switch ==');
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
await calmScene();
await wait(400);
const before = await page.evaluate(() => { const p = window.iceWolf.match.actors[0]; return { x: p.x, z: p.z }; });
const stick = await page.locator('#stick').boundingBox();
await page.mouse.move(stick.x + stick.width / 2, stick.y + stick.height / 2);
await page.mouse.down();
await page.mouse.move(stick.x + stick.width / 2 + 46, stick.y + stick.height / 2, { steps: 6 });
// The distance is what matters, not the wall clock: this software renderer
// runs a few frames a second, so wait for the body to travel instead of for a
// fixed time.
await page.waitForFunction(
  (b) => Math.hypot(window.iceWolf.match.actors[0].x - b.x, window.iceWolf.match.actors[0].z - b.z) > 0.9,
  before,
  { timeout: 25000 },
).catch(() => {});
const after = await page.evaluate(() => { const p = window.iceWolf.match.actors[0]; return { x: p.x, z: p.z }; });
await page.mouse.up();
await wait(200);
check('fixed stick moves the player', Math.hypot(after.x - before.x, after.z - before.z) > 0.9, `${JSON.stringify(before)} -> ${JSON.stringify(after)}`);

check('no contextual action is shown when nothing is in reach', await page.locator('#actionPrompt').isHidden());
check('jump button has been removed', await page.locator('#jumpBtn').count() === 0);

// Rescue.
await calmScene();
await wait(200);
await page.evaluate(() => {
  const app = window.iceWolf;
  const m = app.match;
  const p = m.actors[0];
  const cpu = m.actors.find((a) => a.seat !== 0);
  // Stay put: a CPU that keeps playing walks to a switch before the check.
  for (const a of m.actors) if (a.seat !== 0) a.isCPU = false;
  cpu.state = 'frozen';
  cpu.frozenType = 'human';
  cpu.frozenX = p.x + 1.2;
  cpu.frozenZ = p.z;
  cpu.frozenFloor = p.floor;
  cpu.x = p.x + 1.2;
  cpu.z = p.z;
  cpu.floor = p.floor;
  app.__rescueSeat = cpu.seat;
});
await page.waitForFunction(() => !document.getElementById('actionPrompt').classList.contains('hidden'), null, { timeout: 8000 }).catch(() => {});
const promptNear = await page.evaluate(() => document.getElementById('actionLabel').textContent);
check('the rescue prompt appears only next to a frozen teammate', promptNear.length > 0, promptNear);
const ab = await page.locator('#actionBtn').boundingBox();
check('rescue action is in the lower right', ab && ab.x > 0.65 * (await page.evaluate(() => innerWidth)) && ab.y > 0.55 * (await page.evaluate(() => innerHeight)), JSON.stringify(ab));
await page.mouse.move(ab.x + ab.width / 2, ab.y + ab.height / 2);
await page.mouse.down();
await wait(150);
check('holding the action button registers', await page.evaluate(() => window.iceWolf.hold.action === true));
// Build 43: the hold gauge sits in the open bottom middle, never under the
// thumb that is pressing the corner button.
const gauge = await page.evaluate(() => {
  const g = document.getElementById('holdGauge');
  const b = document.getElementById('actionBtn');
  const gr = g.getBoundingClientRect();
  const br = b.getBoundingClientRect();
  const overlap = !(gr.right < br.left || gr.left > br.right || gr.bottom < br.top || gr.top > br.bottom);
  return {
    visible: !g.classList.contains('hidden'),
    pct: document.getElementById('hgPct').textContent,
    label: document.getElementById('hgLabel').textContent,
    bottom: Math.round(gr.bottom),
    top: Math.round(gr.top),
    right: Math.round(gr.right),
    height: Math.round(gr.height),
    buttonLeft: Math.round(br.left),
    overlap,
    centerX: Math.round(gr.left + gr.width / 2),
    width: Math.round(window.innerWidth),
  };
});
check('the hold gauge is on screen while holding', gauge.visible, JSON.stringify(gauge));
check('the gauge never sits under the thumb or the button', gauge.visible && !gauge.overlap && gauge.right < gauge.buttonLeft, JSON.stringify(gauge));
check('the gauge is centred on the bottom edge', Math.abs(gauge.centerX - gauge.width / 2) < 8, JSON.stringify(gauge));
// Build 44: the gauge is a compact pill now — still readable, but it no longer
// covers a fifth of the picture (12-04 video).
check('the gauge is compact but readable', gauge.visible && gauge.height >= 44 && gauge.height <= 62, JSON.stringify(gauge));
check('the gauge names the action and shows a percentage', /救助|Rescue|RESCUE/.test(gauge.label) && /%/.test(gauge.pct), JSON.stringify(gauge));
// The software renderer here runs a frame every few hundred ms, so the fills
// are slow; wait for the number to move instead of assuming a wall-clock rate.
await page.waitForFunction(() => parseInt(document.getElementById('hgPct').textContent, 10) > 0, null, { timeout: 20000 }).catch(() => {});
const gaugeLater = await page.evaluate(() => document.getElementById('hgPct').textContent);
check('the gauge fills as the hold goes on', parseInt(gaugeLater, 10) > 0, `${gauge.pct} -> ${gaugeLater}`);
const rescueSeat = await page.evaluate(() => window.iceWolf.__rescueSeat);
await page.waitForFunction(
  (seat) => window.iceWolf.match.actors.find((a) => a.seat === seat).state === 'active',
  rescueSeat,
  { timeout: 45000 },
).catch(() => {});
const rescueState = await page.evaluate((seat) => window.iceWolf.match.actors.find((a) => a.seat === seat).state, rescueSeat);
await page.mouse.up();
check('holding RESCUE 1.5 s thaws a frozen teammate', rescueState === 'active', rescueState);

// Switch.
await calmScene();
await wait(200);
await page.evaluate(() => {
  const app = window.iceWolf;
  const m = app.match;
  const p = m.actors[0];
  const sw = m.switches.find((s) => s.correct && !s.active);
  p.x = sw.x; p.z = sw.z; p.floor = sw.floor; p.y = 0;
  for (const a of m.actors) if (a.seat !== 0) a.isCPU = false;
  app.__switchId = sw.id;
});
await page.waitForFunction(() => !document.getElementById('actionPrompt').classList.contains('hidden'), null, { timeout: 8000 }).catch(() => {});
const swBox = await page.locator('#actionBtn').boundingBox();
await page.mouse.move(swBox.x + swBox.width / 2, swBox.y + swBox.height / 2);
await page.mouse.down();
const switchId = await page.evaluate(() => window.iceWolf.__switchId);
await page.waitForFunction((id) => window.iceWolf.match.switches[id].active, switchId, { timeout: 45000 }).catch(() => {});
const switchOn = await page.evaluate((id) => window.iceWolf.match.switches[id].active, switchId);
await page.mouse.up();
check('holding the action button 1.9 s turns a switch on', switchOn);
await shot('switch-held');

// Build 44: the gauge belongs to a body that can hold something. A frozen
// player keeps no hold, and the bar must be gone on the same frame — the 12-04
// video shows "スイッチ 70%" sitting over the ice for the rest of the match.
const gaugeAfterFreeze = await page.evaluate(async () => {
  const app = window.iceWolf;
  const m = app.match;
  const p = m.actors[0];
  const rules = await import('/src/core/rules.js');
  const sw = m.switches.find((s) => !s.active && !s.triggered) || m.switches[0];
  p.state = 'active';
  p.out = false;
  p.x = sw.x;
  p.z = sw.z;
  p.floor = sw.floor;
  p.switchHold = { id: sw.id, t: 1.1 };
  app.updateHud();
  const before = !document.getElementById('holdGauge').classList.contains('hidden');
  const wolf = m.actors.find((a) => a.role !== 'human') || m.actors[1];
  rules.freezeHuman(m, wolf, p);
  app.updateHud();
  return {
    before,
    after: document.getElementById('holdGauge').classList.contains('hidden'),
    switchHold: p.switchHold,
    label: document.getElementById('hgLabel').textContent,
  };
});
check('the hold gauge shows while a switch hold runs', gaugeAfterFreeze.before, JSON.stringify(gaugeAfterFreeze));
check('freezing the player clears the hold and hides the gauge at once', gaugeAfterFreeze.after && gaugeAfterFreeze.switchHold === null, JSON.stringify(gaugeAfterFreeze));

// And while a teammate is waking the frozen player, the same bar says so.
const incoming = await page.evaluate(async () => {
  const app = window.iceWolf;
  const m = app.match;
  app.changeLanguage('ja');
  // Hold the match still for the screenshot: a live rules step would clear the
  // helper's hold (no finger on the button) before the shot is taken. The
  // result screen is stubbed out for the same moment, and the app loop keeps
  // running so the gauge's pop-in actually gets a frame.
  window.__phase = m.phase;
  window.__finish = app.finishMatch;
  app.finishMatch = () => {};
  m.phase = 'result';
  const p = m.actors[0];
  p.state = 'frozen';
  const helper = m.actors.find((a) => a.seat !== 0);
  helper.state = 'active';
  helper.role = 'human';
  helper.out = false;
  helper.floor = p.floor;
  helper.x = p.x + 1.2;
  helper.z = p.z;
  helper.rescueHold = { seat: 0, t: 0.6 };
  app.updateHud();
  const el = document.getElementById('holdGauge');
  // The software renderer can starve the 0.14 s pop-in; for the picture, show
  // the gauge at its resting state.
  el.style.animation = 'none';
  el.style.opacity = '1';
  return {
    visible: !el.classList.contains('hidden'),
    label: document.getElementById('hgLabel').textContent,
    pct: document.getElementById('hgPct').textContent,
    incoming: el.classList.contains('incoming'),
  };
});
check('a frozen player sees the rescue coming with its own label', incoming.visible && incoming.label === '救助されています' && incoming.incoming, JSON.stringify(incoming));
// The software renderer draws a frame every few hundred ms, so give the gauge's
// 0.14 s pop-in a frame to land before the picture is taken.
await wait(2000);
await shot('gauge-incoming-rescue');
// Back on the ice: the rest of the run is about a living player.
await page.evaluate(() => {
  const app = window.iceWolf;
  const m = app.match;
  m.phase = window.__phase || 'play';
  if (window.__finish) app.finishMatch = window.__finish;
  app.resultTimer = 0;
  const p = m.actors[0];
  p.state = 'active';
  p.frozenType = null;
  for (const a of m.actors) a.rescueHold = null;
  app.hideHoldGauge();
});
await wait(150);

// Camera toggle.
await page.click('#camBtn');
await wait(500);
check('CAM switches to the overhead view', await page.evaluate(() => window.iceWolf.settings.camera) === 'top');
await page.click('#camBtn');
await wait(250);

// Touch controls.
await calmScene();
await page.evaluate(() => {
  const app = window.iceWolf;
  app.changeSettings({ controls: 'touch' });
  const p = app.match.actors[0];
  p.x = -14; p.z = 4; p.floor = 1; p.y = 0;
});
await wait(250);
const t0 = await page.evaluate(() => { const p = window.iceWolf.match.actors[0]; return { x: p.x, z: p.z }; });
await page.mouse.move(300, 380);
await page.mouse.down();
await page.mouse.move(300, 300, { steps: 6 });
await wait(1100);
await page.mouse.up();
await wait(200);
const t1 = await page.evaluate(() => { const p = window.iceWolf.match.actors[0]; return { x: p.x, z: p.z }; });
check('drag on the left half moves the player (touch mode)', Math.hypot(t1.x - t0.x, t1.z - t0.z) > 0.6, `${JSON.stringify(t0)} -> ${JSON.stringify(t1)}`);
await page.evaluate(() => window.iceWolf.changeSettings({ controls: 'stick' }));

// Build 39: the right half is the camera, and a drag there turns the view.
await calmScene();
await wait(300);
const orbitBefore = await page.evaluate(() => ({ yaw: window.iceWolf.view.camYaw, pitch: window.iceWolf.view.camPitch }));
await page.mouse.move(700, 300);
await page.mouse.down();
await page.mouse.move(800, 340, { steps: 8 });
await page.mouse.up();
await wait(200);
const orbitAfter = await page.evaluate(() => ({ yaw: window.iceWolf.view.camYaw, pitch: window.iceWolf.view.camPitch, pos: window.iceWolf.view.camera.position.toArray() }));
check('a right-screen drag orbits the camera', Math.abs(orbitAfter.yaw - orbitBefore.yaw) > 0.3 && orbitAfter.pitch > orbitBefore.pitch, JSON.stringify({ before: orbitBefore, after: orbitAfter }));

// The walk follows the camera: face the camera east, push "up", and the body
// must cross to the east rather than straight north.
const rel = await page.evaluate(async () => {
  const app = window.iceWolf;
  const m = app.match;
  const p = m.actors[0];
  p.x = -40; p.z = 0; p.floor = 1; p.state = 'active';
  app.view.camYaw = -Math.PI / 2; // camera west of the player, looking east
  const before = { x: p.x, z: p.z };
  app.move.x = 0;
  app.move.y = -1;
  // Count game frames, not wall time: the software renderer may draw only a
  // handful a second, and this check must measure the walk, not the GPU.
  for (let i = 0; i < 12; i += 1) await new Promise((r) => requestAnimationFrame(() => r()));
  app.move.x = 0;
  app.move.y = 0;
  return { before, after: { x: p.x, z: p.z } };
});
// Build 41: the classic ice keeps a little drift, so a press that follows an
// earlier run arrives with a few centimetres of cross-slide. The walk must
// still be overwhelmingly camera-relative.
check('movement is camera-relative (up walks into the picture)', rel.after.x - rel.before.x > 0.35 && Math.abs(rel.after.z - rel.before.z) < 0.5 * Math.max(0.2, rel.after.x - rel.before.x), JSON.stringify(rel));

// A thumb that barely moves inside the dead zone never walks.
await calmScene();
await wait(300);
await page.evaluate(() => {
  const app = window.iceWolf;
  const p = app.match.actors[0];
  // A calm rink: the classic gust would drift the body and look like input.
  app.match.stage = { ...app.match.stage, gimmick: null };
  p.x = -40; p.z = 0;
  app.view.camYaw = Math.PI;
});
const stickBox2 = await page.locator('#stick').boundingBox();
const deadBefore = await page.evaluate(() => { const p = window.iceWolf.match.actors[0]; return { x: p.x, z: p.z }; });
await page.mouse.move(stickBox2.x + stickBox2.width / 2, stickBox2.y + stickBox2.height / 2);
await page.mouse.down();
await page.mouse.move(stickBox2.x + stickBox2.width / 2 + 5, stickBox2.y + stickBox2.height / 2 + 3, { steps: 3 });
await wait(500);
await page.mouse.up();
await wait(150);
const deadAfter = await page.evaluate(() => { const p = window.iceWolf.match.actors[0]; return { x: p.x, z: p.z }; });
check('a thumb inside the dead zone does not walk', Math.hypot(deadAfter.x - deadBefore.x, deadAfter.z - deadBefore.z) < 0.05, JSON.stringify({ deadBefore, deadAfter }));

console.log('\n== 7. camera at a wall: never a close-up, never outside the hall ==');
const occlusion = await page.evaluate(async () => {
  const app = window.iceWolf;
  app.chooseStage('classic');
  app.startMatch({});
  app.phase = 'play';
  app.ui.hideBrief();
  app.ui.showCountdown(0);
  const m = app.match;
  const p = m.actors[0];
  for (const a of m.actors) if (a.seat !== 0) { a.isCPU = false; a.x = 40; a.z = 15; a.floor = 2; }
  // Stand right against the south outer wall with the camera pointing at it.
  p.floor = 1;
  p.state = 'active';
  p.x = -30; p.z = 25.0;
  p.yaw = 0;
  app.view.resetMatchCamera(p, 0, 0.64, 13);
  app.view.camYaw = 0; // camera due south, on the wall's line
  for (let i = 0; i < 40; i += 1) app.view.updateCamera(m, 0.05, 'normal');
  return {
    camZ: Math.round(app.view.camera.position.z * 100) / 100,
    camY: Math.round(app.view.camera.position.y * 100) / 100,
    dist: Math.round(app.view.camDist * 100) / 100,
    occluders: app.view.stageView.occluders.length,
  };
});
// Build 42: a wall at the player's back no longer pushes the camera into the
// character (Build 41 came as close as 0.95 m). The camera keeps its length and
// climbs / slides along the wall, but never leaves the rink.
check('a wall behind the player keeps the camera off the body', occlusion.dist >= 5.5, JSON.stringify(occlusion));
check('and the camera stays inside the hall', occlusion.camZ < 25.4 && occlusion.camY > 2, JSON.stringify(occlusion));
check('tall walls are registered as camera occluders', occlusion.occluders >= 5, String(occlusion.occluders));

// Every wall of every stage: the player at the wall, the camera aimed into it.
const wallViews = await page.evaluate(() => {
  const app = window.iceWolf;
  const out = [];
  const STAGES = ['classic', 'aquarium', 'park', 'lodge', 'school', 'space'];
  const SIDES = [
    { name: 'west', yaw: -Math.PI / 2 },
    { name: 'east', yaw: Math.PI / 2 },
    { name: 'north', yaw: Math.PI },
    { name: 'south', yaw: 0 },
  ];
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
    for (const a of m.actors) { a.isCPU = false; a.state = 'active'; a.floor = 2; a.x = 44; a.z = 0; }
    const p = m.actors[0];
    const b = m.stage.floors[1][0];
    const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, z0 = b.z - b.d / 2, z1 = b.z + b.d / 2;
    for (const side of SIDES) {
      p.state = 'active';
      p.role = 'human';
      p.form = 'human';
      p.floor = 1;
      p.x = side.name === 'west' ? x0 + 1.15 : side.name === 'east' ? x1 - 1.15 : b.x;
      p.z = side.name === 'north' ? z0 + 1.15 : side.name === 'south' ? z1 - 1.15 : b.z + 2;
      p.yaw = side.yaw;
      app.view.resetMatchCamera(p, 0, 0.64, 13, side.yaw);
      for (let i = 0; i < 40; i += 1) app.view.updateCamera(m, 0.05, 'normal');
      const c = app.view.camera.position;
      const target = app.view.cameraLook.clone();
      target.set(p.x, 0.9, p.z).project(app.view.camera);
      out.push({
        stage: id,
        side: side.name,
        dist: Math.round(app.view.camDist * 10) / 10,
        camY: Math.round(c.y * 10) / 10,
        inside: c.x > x0 && c.x < x1 && c.z > z0 && c.z < z1,
        playerOnScreen: Math.abs(target.x) < 1 && Math.abs(target.y) < 1 && target.z < 1,
        aboveFloor: c.y > 1.6,
      });
    }
  }
  return out;
});
const badWall = wallViews.filter((v) => v.dist < 5.4 || !v.inside || !v.playerOnScreen || !v.aboveFloor);
check('24 wall views: the camera keeps its length, stays in the hall, keeps the player on screen', badWall.length === 0, JSON.stringify(badWall.slice(0, 4)));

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
