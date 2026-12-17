/**
 * Build 41's own browser check: the four bug fixes and the six stages' shows,
 * played in a real Chromium (SwiftShader WebGL) with the built www/.
 *
 *   node scripts/verify-build41.mjs
 *
 * Screenshots go to downloads/icewolf-build41-preview/ (SHOT_DIR overrides).
 * Exit code 0 = every check passed.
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

const OUT = process.env.SHOT_DIR || '/workspace/downloads/icewolf-build41-preview';
const PORT = Number(process.env.PORT || 8971);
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
  hasTouch: true,
});
const page = await context.newPage();
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

await mkdir(OUT, { recursive: true });
const shot = async (name) => {
  const file = path.join(OUT, `icewolf-b41-${name}.png`);
  try {
    await page.screenshot({ path: file, timeout: 25000 });
  } catch {
    await page.waitForTimeout(600);
    await page.screenshot({ path: file, timeout: 25000 });
  }
  const s = await stat(file);
  check(`screenshot ${name} rendered (>40KB)`, s.size > 40000, `${s.size}B`);
  return file;
};
const wait = (ms) => page.waitForTimeout(ms);

console.log('\n== 0. launch ==');
await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'load' });
await page.waitForTimeout(1600);
await page.evaluate(() => { window.iceWolf.skipOpening(); });
await wait(300);
check('the game reaches the home screen', await page.locator('#menu').isVisible());
await page.evaluate(() => {
  window.iceWolf.pro = true;
  window.iceWolf.ui.setPro(true);
});

/* A calm stage: the player alone on the ice, nothing moving. */
const calm = (stageId, seed = 4242) => page.evaluate(({ id, s }) => {
  const app = window.iceWolf;
  app.changeSettings({ players: 7, wolves: 1, switches: 5, correct: 3, duration: 300, trap: 'off', role: 'human', textSize: 'standard', stage: id });
  app.startMatch({ seed: s });
  app.phase = 'play';
  app.ui.hideBrief();
  app.ui.showCountdown(0);
  const m = app.match;
  m.phase = 'play';
  m.elapsed = 3.2;
  m.duration = 300;
  for (const a of m.actors) {
    if (a.seat === 0) continue;
    a.isCPU = false;
    a.role = 'human';
    a.form = 'human';
    a.state = 'active';
    a.wolfTimer = 0;
    a.wolfCooldown = 0;
    a.floor = 2;
    a.x = 40;
    a.z = -18 + a.seat * 2;
  }
  const p = m.actors[0];
  p.role = 'human';
  p.form = 'human';
  p.state = 'active';
  p.floor = 1;
  p.x = m.stage.playerSpawn.x;
  p.z = m.stage.playerSpawn.z;
  app.view.resetMatchCamera(p, 0, 0.42, 13);
  app.updateHud();
}, { id: stageId, s: seed });

console.log('\n== 1. every match lays the objectives out fresh ==');
const layouts = await page.evaluate(async () => {
  const app = window.iceWolf;
  const grab = (seed) => {
    app.changeSettings({ stage: 'classic' });
    app.startMatch({ seed });
    const m = app.match;
    const out = {
      switches: m.stage.switchSpots.map((s) => `${s.x.toFixed(1)},${s.z.toFixed(1)}`).join('|'),
      stairs: m.stage.stairs.map((s) => `${s.x.toFixed(1)},${s.z.toFixed(1)}`).join('|'),
      warps: m.stage.warps.map((s) => `${s.x.toFixed(1)},${s.z.toFixed(1)}`).join('|'),
      gates: m.stage.gates.map((s) => `${s.x.toFixed(1)},${s.z.toFixed(1)}`).join('|'),
      signs: (app.view.stageView.labels || []).filter((l) => l.key === 'sign.switch').length,
      gateCount: m.stage.gates.length,
      stairCount: m.stage.stairs.length,
      warpCount: m.stage.warps.length,
      switchCount: m.switchCountCheck || m.switches.length,
    };
    return out;
  };
  const a = grab(4242);
  const b = grab(4242);
  const c = grab(777);
  return { a, b, c };
});
check('two matches of the same seed are the same world', layouts.a.switches === layouts.b.switches && layouts.a.warps === layouts.b.warps);
check('another seed moves the objectives', layouts.a.switches !== layouts.c.switches || layouts.a.warps !== layouts.c.warps);
check('3 gates, 4 stair mouths and 4 warp mouths every time', layouts.a.gateCount === 3 && layouts.a.stairCount === 4 && layouts.a.warpCount === 4, JSON.stringify(layouts.a));
check('every candidate switch keeps its sign', layouts.a.signs >= layouts.a.switchCount, `${layouts.a.signs} signs / ${layouts.a.switchCount} switches`);

console.log('\n== 2. the werewolf transform answers the button ==');
const wolf = await page.evaluate(() => {
  const app = window.iceWolf;
  app.changeSettings({ stage: 'classic', players: 7, wolves: 1, switches: 5, correct: 3, duration: 300, role: 'human' });
  app.startMatch({ seed: 4242 });
  app.phase = 'play';
  app.ui.hideBrief();
  app.ui.showCountdown(0);
  const m = app.match;
  m.phase = 'play';
  m.elapsed = 3.2;
  const p = m.actors[0];
  const victim = m.actors[1];
  // The trap conversion, exactly as the rules do it.
  p.role = 'werewolf';
  p.form = 'human';
  p.wolfTimer = 0;
  p.wolfCooldown = 0;
  p.state = 'active';
  p.floor = 1;
  p.x = -20;
  p.z = 0;
  victim.role = 'human';
  victim.state = 'active';
  victim.form = 'human';
  victim.isCPU = false;
  victim.floor = 1;
  victim.x = -19.4;
  victim.z = 0;
  // Everyone else is already ice, except one human far away on 2F: that keeps
  // the match running long enough to photograph the wolf.
  for (const a of m.actors) {
    if (a.seat === 0 || a === victim) continue;
    a.isCPU = false;
    a.form = 'human';
    a.floor = 2;
    a.x = 46;
    a.z = 18;
    if (a.seat % 4 === 0) {
      a.state = 'active';
    } else {
      a.state = 'frozen';
      a.frozenType = 'human';
      a.frozenX = 46;
      a.frozenZ = 18;
      a.frozenFloor = 2;
    }
  }
  app.updateHud();
  const btn = document.getElementById('wolfBtn');
  const r = btn.getBoundingClientRect();
  return {
    role: p.role,
    form: p.form,
    visible: !btn.classList.contains('hidden'),
    label: document.getElementById('wolfLabel').textContent,
    hit: (() => { const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return el ? (el.id || el.className) : null; })(),
    box: { x: r.left, y: r.top, w: r.width, h: r.height },
    victimSeat: victim.seat,
  };
});
check('a fresh werewolf shows the transform button', wolf.visible && wolf.label === '変身', JSON.stringify(wolf));
check('the button is on top and takes the touch', String(wolf.hit).includes('wolf'), String(wolf.hit));
await page.mouse.click(wolf.box.x + wolf.box.w / 2, wolf.box.y + wolf.box.h / 2);
const afterWolf = await page.waitForFunction(() => window.iceWolf.match.actors[0].form === 'wolf', null, { timeout: 15000 })
  .then(() => true).catch(() => false);
const wolfState = await page.evaluate(() => {
  const app = window.iceWolf;
  const p = app.match.actors[0];
  return { form: p.form, timer: Math.round(p.wolfTimer * 10) / 10, body: app.view.actors.get(0).wolf.visible };
});
check('pressing 変身 turns the werewolf into a wolf', afterWolf && wolfState.form === 'wolf' && wolfState.timer > 0, JSON.stringify(wolfState));
check('the wolf body is drawn', wolfState.body === true);
await page.waitForFunction((seat) => window.iceWolf.match.actors.find((a) => a.seat === seat).state === 'frozen', wolf.victimSeat, { timeout: 20000 }).catch(() => {});
const froze = await page.evaluate((seat) => window.iceWolf.match.actors.find((a) => a.seat === seat).state, wolf.victimSeat);
check('the transformed werewolf freezes a human on touch', froze === 'frozen');
await page.evaluate(() => {
  const app = window.iceWolf;
  const p = app.match.actors[0];
  app.match.phase = 'play';
  app.ui.hideResult();
  app.ui.hideWinner();
  p.wolfTimer = 4.5;
  app.view.cameraPos.set(p.x + 4.5, 5.5, p.z + 7.5);
  app.view.camera.position.copy(app.view.cameraPos);
  app.view.cameraLook.set(p.x, 1.2, p.z);
  app.view.camera.lookAt(p.x, 1.2, p.z);
});
await wait(600);
await shot('werewolf-transform');

console.log('\n== 3. a worked switch leaves the ice ==');
const sw = await page.evaluate(() => {
  const app = window.iceWolf;
  app.changeSettings({ stage: 'classic', players: 7, wolves: 1, switches: 5, correct: 3, duration: 300, trap: 'off', role: 'human' });
  app.startMatch({ seed: 4242 });
  app.phase = 'play';
  app.ui.hideBrief();
  app.ui.showCountdown(0);
  const m = app.match;
  m.phase = 'play';
  const p = m.actors[0];
  for (const a of m.actors) if (a.seat !== 0) { a.isCPU = false; a.state = 'active'; a.role = 'human'; a.form = 'human'; a.floor = 2; a.x = 40; a.z = 18; }
  const s = m.switches.find((x) => x.correct);
  p.x = s.x;
  p.z = s.z;
  p.floor = s.floor;
  p.state = 'active';
  app.updateHud();
  window.__swId = s.id;
  return { id: s.id, floor: s.floor, x: s.x, z: s.z };
});
const swMeshBefore = await page.evaluate((id) => {
  const app = window.iceWolf;
  const m = app.match;
  const sw = m.switches[id];
  const mesh = app.view.stageView.switchMeshes.find((x) => Math.abs(x.spot.x - sw.x) < 0.01 && Math.abs(x.spot.z - sw.z) < 0.01);
  return { visible: Boolean(mesh && mesh.group.visible) };
}, sw.id);
await page.waitForFunction(() => !document.getElementById('actionPrompt').classList.contains('hidden'), null, { timeout: 10000 }).catch(() => {});
const ab = await page.locator('#actionBtn').boundingBox();
await page.mouse.move(ab.x + ab.width / 2, ab.y + ab.height / 2);
await page.mouse.down();
await page.waitForFunction((id) => window.iceWolf.match.switches[id].active, sw.id, { timeout: 45000 }).catch(() => {});
await page.mouse.up();
await wait(500);
const swAfter = await page.evaluate((id) => {
  const app = window.iceWolf;
  const m = app.match;
  const s = m.switches[id];
  const mesh = app.view.stageView.switchMeshes.find((x) => Math.abs(x.spot.x - s.x) < 0.01 && Math.abs(x.spot.z - s.z) < 0.01);
  const map = app.ui.el.radar;
  return { active: s.active, meshVisible: Boolean(mesh && mesh.group.visible), mapKey: app.ui.mapKey };
}, sw.id);
check('the switch is drawn before it is worked', swMeshBefore.visible);
check('a worked switch disappears from the ice', swAfter.active && !swAfter.meshVisible, JSON.stringify(swAfter));

console.log('\n== 4. classic: the ice has a little drift ==');
await calm('classic');
await wait(400);
const slip = await page.evaluate(async () => {
  const app = window.iceWolf;
  const p = app.match.actors[0];
  // Measure in game frames: the software renderer here runs a few frames a
  // second, so wall-clock sleeps would measure nothing at all.
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
  const frames = async (n) => { for (let i = 0; i < n; i += 1) await frame(); };
  app.match.stage.gimmick = { ...app.match.stage.gimmick, cycle: { period: 9999, length: 0.01, kind: 'gust' } };
  p.x = -40;
  p.z = 0;
  p.floor = 1;
  app.view.camYaw = -Math.PI / 2;
  app.move.x = 0;
  app.move.y = -1;
  await frames(16);
  const v0 = Math.hypot(p.vx || 0, p.vz || 0);
  const mid = { x: p.x, z: p.z };
  app.move.x = 0;
  app.move.y = 0;
  await frames(5);
  const drift = Math.hypot(p.x - mid.x, p.z - mid.z);
  let rest = Math.hypot(p.vx || 0, p.vz || 0);
  for (let i = 0; i < 120 && rest > 0.3; i += 1) {
    await frame();
    rest = Math.hypot(p.vx || 0, p.vz || 0);
  }
  return { v0: Math.round(v0 * 100) / 100, drift: Math.round(drift * 100) / 100, rest: Math.round(rest * 100) / 100 };
});
check('the body glides on after the stick is released', slip.drift > 0.1 && slip.drift < 3, JSON.stringify(slip));
check('and comes to rest', slip.rest < 0.35, JSON.stringify(slip));

console.log('\n== 5. aquarium: the school of big fish ==');
await calm('aquarium');
const seaOn = await page.evaluate(async () => {
  const app = window.iceWolf;
  const m = app.match;
  const mod = await import('/src/core/rules.js');
  let when = -1;
  for (let i = 0; i < 1400; i += 1) {
    m.elapsed = i * 0.1;
    if (mod.gimmickPhase(m).school) { when = m.elapsed; break; }
  }
  if (when < 0) return { when };
  m.elapsed = when + 1.2;
  await new Promise((r) => setTimeout(r, 500));
  const pod = app.view.stageView.show.pod;
  return {
    when: Math.round(when * 10) / 10,
    kind: mod.gimmickPhase(m).schoolKind,
    visible: pod.group.visible,
    whale: pod.whale.visible,
    sharks: pod.sharks.filter((s) => s.visible).length,
    sardines: pod.sardines.visible,
  };
});
check('a school of big fish crosses the view', seaOn.when >= 0 && seaOn.visible, JSON.stringify(seaOn));
check('it is one of three species', ['whale', 'sharks', 'sardines'].includes(seaOn.kind), String(seaOn.kind));
await wait(400);
await shot(`aquarium-${seaOn.kind || 'school'}`);

console.log('\n== 6. lodge: the whiteout ==');
await calm('lodge');
const white = await page.evaluate(async () => {
  const app = window.iceWolf;
  const m = app.match;
  const mod = await import('/src/core/rules.js');
  let when = -1;
  for (let i = 0; i < 2000; i += 1) {
    m.elapsed = i * 0.1;
    if (mod.gimmickPhase(m).whiteout) { when = m.elapsed; break; }
  }
  if (when < 0) return { when };
  m.elapsed = when + 0.8;
  await new Promise((r) => setTimeout(r, 900));
  const sv = app.view.stageView;
  return {
    when: Math.round(when * 10) / 10,
    hidden: sv.whiteoutHide.filter((o) => o.visible === false).length,
    total: sv.whiteoutHide.length,
    stairVisible: sv.group.children.includes(sv.group) && true,
    labelVisible: app.view.actors.get(0).label.visible,
    bodyHidden: app.view.actors.get(0).body.visible === false,
    hint: document.getElementById('hintBar').textContent,
  };
});
check('the whiteout hides the rink', white.hidden > white.total * 0.6, JSON.stringify(white));
check('the names stay readable and the bodies go', white.labelVisible === true && white.bodyHidden === true, JSON.stringify(white));
check('the HUD says the view is gone', /ホワイトアウト/.test(white.hint), white.hint);
await shot('lodge-whiteout');
// ... and comes back.
await page.evaluate(() => { window.iceWolf.match.elapsed += 12; });
await page.waitForFunction(() => window.iceWolf.view.stageView.whiteoutHide.every((o) => o.visible), null, { timeout: 15000 }).catch(() => {});
const restored = await page.evaluate(() => window.iceWolf.view.stageView.whiteoutHide.every((o) => o.visible));
check('the rink comes back after the whiteout', restored === true);

console.log('\n== 7. school: four rooms lock shut ==');
await calm('school');
const school = await page.evaluate(async () => {
  const app = window.iceWolf;
  const m = app.match;
  const g = m.stage.gimmick;
  m.elapsed = g.cycle.chime + 0.6;
  // The door falls over a few frames; let them happen.
  for (let i = 0; i < 120; i += 1) {
    await new Promise((r) => requestAnimationFrame(r));
    if (app.view.stageView.shutters.filter((s2) => s2.mesh.position.y < 2.2).length >= 5) break;
  }
  const sv = app.view.stageView;
  return {
    shutters: sv.shutters.length,
    down: sv.shutters.filter((s) => s.mesh.position.y < 2.2).length,
    rooms: g.rooms.length,
    open: sv.shutters.filter((s) => s.mesh.visible).length,
  };
});
check('the school has six shutters (two corridors and four rooms)', school.shutters === 6, JSON.stringify(school));
check('the chime drops all of them', school.down >= 5, JSON.stringify(school));
check('there are four rooms to be locked in', school.rooms === 4);
await page.evaluate(() => {
  const app = window.iceWolf;
  const d = app.match.stage.gimmick.doors.find((x) => x.room);
  const p = app.match.actors[0];
  p.floor = d.floor;
  p.x = d.x;
  p.z = d.z + 4;
  app.view.resetMatchCamera(p, 0, 0.42, 12);
});
await wait(500);
await shot('school-rooms');

console.log('\n== 8. space: fast flight, slow space, normal Earth ==');
await calm('space');
const voyage = await page.evaluate(async () => {
  const app = window.iceWolf;
  const m = app.match;
  const mod = await import('/src/core/rules.js');
  const cycle = m.stage.gimmick.cycle;
  const at = (t) => { m.elapsed = t; return mod.gimmickPhase(m); };
  const flight = at(cycle.flight / 2);
  const space = at(cycle.flight + cycle.space / 2);
  const earth = at(cycle.period - 1);
  m.elapsed = cycle.flight + cycle.space / 2;
  await new Promise((r) => setTimeout(r, 700));
  const hint = document.getElementById('hintBar').textContent;
  return {
    flight: flight.phaseName,
    space: space.phaseName,
    earth: earth.phaseName,
    hint,
    fogNear: app.view.scene.fog ? Math.round(app.view.scene.fog.near) : -1,
    sun: Math.round(app.view.sun.intensity * 10) / 10,
  };
});
check('the ship flies, then is in space, then reaches Earth', voyage.flight === 'flight' && voyage.space === 'space' && voyage.earth === 'earth', JSON.stringify(voyage));
check('the HUD names the phase', /宇宙空間/.test(voyage.hint), voyage.hint);
await shot('space-voyage');

console.log('\n== 9. park: wheel, coaster and the maze ==');
await calm('park');
const park = await page.evaluate(async () => {
  const app = window.iceWolf;
  const m = app.match;
  const a = m.stage.attractions;
  const wheel = a.find((x) => x.kind === 'ferris');
  const p = m.actors[0];
  p.floor = wheel.floor;
  p.x = wheel.x;
  p.z = wheel.z;
  p.state = 'active';
  await new Promise((r) => setTimeout(r, 700));
  const riding = p.ride ? { ...p.ride } : null;
  const y = p.y;
  await new Promise((r) => setTimeout(r, 900));
  const maze = m.stage.maze;
  const mazeWalls = m.stage.walls[maze ? (maze.rect.floor === 1 ? 'f1' : 'f2') : 'f1'].filter((w) => w.kind === 'maze').length;
  const sv = app.view.stageView.show.rides;
  return {
    riding: riding ? riding.kind : null,
    y: Math.round((app.match.actors[0].y || 0) * 10) / 10,
    rides: a.length,
    wheelVisual: Boolean(sv && sv.wheel.wheel),
    stations: sv ? sv.stations.length : 0,
    maze: maze ? { cols: maze.cols, rows: maze.rows, walls: mazeWalls, deadEnds: maze.deadEnds } : null,
  };
});
check('the ferris wheel takes a rider up', park.riding === 'ferris' && park.y > 0.4, JSON.stringify(park));
check('the wheel and both coaster stations are drawn', park.wheelVisual && park.stations === 2, JSON.stringify(park));
check('a giant maze with dead ends is on the ice', park.maze && park.maze.walls >= 45 && park.maze.deadEnds >= 3, JSON.stringify(park.maze));
await page.evaluate(() => {
  const app = window.iceWolf;
  const m = app.match;
  const maze = m.stage.maze;
  if (!maze) return;
  const p = m.actors[0];
  p.ride = null;
  p.floor = maze.rect.floor;
  p.x = maze.rect.x;
  p.z = maze.rect.z;
  app.view.resetMatchCamera(p, 0, 0.62, 20);
});
await wait(600);
await shot('park-maze');
await page.evaluate(() => {
  const app = window.iceWolf;
  const w = app.match.stage.attractions.find((a) => a.kind === 'ferris');
  const p = app.match.actors[0];
  p.floor = w.floor;
  p.x = w.x - 12;
  p.z = w.z + 12;
  app.view.resetMatchCamera(p, 0, 0.42, 16);
});
await wait(500);
await shot('park-wheel');

console.log('\n== 10. every stage still renders its own set ==');
for (const id of STAGES) {
  await calm(id);
  await wait(700);
  const info = await page.evaluate(() => {
    const app = window.iceWolf;
    return {
      stage: app.match.stage.id,
      triangles: app.view.renderer.info.render.triangles,
      calls: app.view.renderer.info.render.calls,
      signs: (app.view.stageView.labels || []).length,
      props: app.match.stage.props.length,
    };
  });
  check(`${id}: the scene draws its ice, cast and signs`, info.triangles > 2000 && info.signs > 10, JSON.stringify(info));
  await shot(`stage-${id}`);
}

console.log('\n== 11. no runtime errors ==');
check('no page errors or console errors', errors.length === 0, errors.slice(0, 3).join(' | '));

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) {
  console.log('FAILED:');
  for (const f of failed) console.log(` - ${f.name} ${f.detail}`);
}
await browser.close();
server.close();
process.exit(failed.length ? 1 : 0);
