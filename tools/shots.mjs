/**
 * Dev-only screenshot driver for the ICE WOLF look pass.
 *
 *   node tools/shots.mjs [outDir] [tag]
 *
 * Boots the built www/ in Chromium (SwiftShader), skips the opening, and grabs
 * the same handful of frames the report needs: a chase view in three stages,
 * a close-up of the cast, the home screen and the HUD at X-Large.
 */
import { createRequire } from 'node:module';
import { mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const PLAYWRIGHT_DIR = process.env.PLAYWRIGHT_DIR || '/workspace/work/dcd-b17/';
const BROWSERS = process.env.PLAYWRIGHT_BROWSERS_PATH || '/workspace/work/dcd-b17/browsers';
const LIB_DIR = process.env.BROWSER_LIBS || path.join(ROOT, '.browser-libs/usr/lib/x86_64-linux-gnu');
process.env.PLAYWRIGHT_BROWSERS_PATH = BROWSERS;
process.env.LD_LIBRARY_PATH = [LIB_DIR, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':');

const require = createRequire(PLAYWRIGHT_DIR);
const { chromium } = require('playwright');
const { startServer } = await import('../scripts/serve.mjs');

const OUT = process.argv[2] || '/workspace/downloads';
const TAG = process.argv[3] || 'look';
const PORT = Number(process.env.PORT || 8977);
await mkdir(OUT, { recursive: true });

const server = await startServer(PORT);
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
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text()}`);
});

await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'load' });
await page.waitForFunction(() => window.iceWolf && window.iceWolf.phase, null, { timeout: 30000 });
await page.evaluate(() => window.iceWolf.skipOpening());
await page.waitForTimeout(500);

const shot = async (name) => {
  const file = path.join(OUT, `icewolf-${TAG}-${name}.png`);
  await page.screenshot({ path: file, timeout: 25000 });
  const s = await stat(file);
  console.log(`${path.basename(file)}  ${Math.round(s.size / 1024)}KB`);
};

await page.evaluate(() => { window.iceWolf.pro = true; window.iceWolf.ui.setPro(true); });
await shot('home');

const scene = async (stage, { yaw = 0, pitch = 0.3, dist = 6.4, walk = false, x = -38, z = -2 } = {}) => {
  await page.evaluate(({ stage, yaw, pitch, dist, walk, x, z }) => {
    const app = window.iceWolf;
    app.chooseStage(stage);
    app.startMatch({ players: 8, wolves: 1 });
    app.phase = 'play';
    app.ui.hideBrief();
    app.ui.showCountdown(0);
    const m = app.match;
    const p = m.actors[0];
    p.x = x;
    p.z = z;
    p.floor = 1;
    p.yaw = 0;
    for (const a of m.actors) {
      if (a.seat === 0) continue;
      a.isCPU = false;
      a.state = 'active';
      a.floor = 1;
      a.x = p.x + Math.cos(a.seat) * (4 + a.seat * 1.7);
      a.z = p.z + Math.sin(a.seat) * (4 + a.seat * 1.7) + 3;
      a.yaw = a.seat * 0.7;
    }
    app.view.resetMatchCamera(p, yaw, pitch, dist);
    app.view.updateCamera(m, 0.5, 'normal');
    if (walk) {
      for (const a of m.actors) a.moving = true;
    }
  }, { stage, yaw, pitch, dist, walk, x, z });
  await page.waitForTimeout(900);
};

await scene('classic', { yaw: 0, pitch: 0.24 });
await shot('classic-chase');
await scene('classic', { yaw: 0.9, pitch: 0.12, dist: 5.0 });
await shot('classic-low-angle');
await scene('park', { yaw: -0.6, pitch: 0.26, x: 22, z: 2 });
await shot('park');
await scene('aquarium', { yaw: 0.3, pitch: 0.2, x: -34, z: 0 });
await shot('aquarium');
await scene('space', { yaw: -0.4, pitch: 0.26, x: -30, z: 4 });
await shot('space');
await scene('school', { yaw: 0.2, pitch: 0.22, x: -38, z: 2 });
await shot('school');

// HUD at X-Large
await page.evaluate(() => {
  window.iceWolf.changeLanguage('ja');
  window.iceWolf.changeSettings({ textSize: 'xlarge' });
  window.iceWolf.chooseStage('classic');
  window.iceWolf.startMatch({});
  window.iceWolf.phase = 'play';
  window.iceWolf.ui.hideBrief();
  window.iceWolf.ui.showCountdown(0);
});
await page.waitForTimeout(800);
await shot('hud-xlarge');
await page.evaluate(() => window.iceWolf.changeSettings({ textSize: 'standard' }));
await page.waitForTimeout(300);

// Close on the cast: a fresh, quiet match so nobody freezes the sitter.
const cast = async (name, setup) => {
  await page.evaluate((setupSrc) => {
    const app = window.iceWolf;
    app.changeSettings({ textSize: 'standard' });
    app.chooseStage('classic');
    app.startMatch({ players: 7, wolves: 1 });
    app.phase = 'play';
    app.ui.hideBrief();
    app.ui.showCountdown(0);
    const m = app.match;
    m.duration = 9999;
    for (const a of m.actors) {
      a.isCPU = false;
      a.role = 'human';
      a.form = 'human';
      a.state = 'active';
      a.wolfTimer = 0;
      a.floor = 1;
    }
    const p = m.actors[0];
    p.x = -38; p.z = 2; p.yaw = 0;
    const other = m.actors[1];
    other.x = -36.4; other.z = 3.4; other.yaw = -0.6;
    // eslint-disable-next-line no-new-func
    Function('app', 'm', 'p', setupSrc)(app, m, p);
    app.view.distanceOverride = 3.2;
    app.view.resetMatchCamera(p, 0.25, 0.06, 3.2);
    app.view.manualAt = performance.now() + 1e9; // hold the pose for the shot
    app.view.updateCamera(m, 0.6, 'normal');
  }, setup);
  await page.waitForTimeout(700);
  await shot(name);
};
await cast('cast-human', '');
await cast('cast-face', '');
await page.evaluate(() => {
  const app = window.iceWolf;
  const m = app.match;
  const p = m.actors[0];
  app.view.distanceOverride = 3.0;
  app.view.resetMatchCamera(p, Math.PI, 0.04, 3.0);
  app.view.manualAt = performance.now() + 1e9;
  app.view.updateCamera(m, 0.6, 'normal');
});
await page.waitForTimeout(600);
await shot('cast-face');
await cast('cast-wolf', "p.role='firstWolf'; p.form='wolf'; p.wolfTimer=0;");
await cast('cast-frozen', "p.state='frozen'; p.frozenType='human'; p.frozenX=p.x; p.frozenZ=p.z;");

// The contextual action only appears in reach.
await page.evaluate(() => {
  const app = window.iceWolf;
  app.view.distanceOverride = 0;
  app.chooseStage('classic');
  app.startMatch({ players: 7, wolves: 1 });
  app.phase = 'play';
  app.ui.hideBrief();
  app.ui.showCountdown(0);
  const m = app.match;
  m.stage = { ...m.stage, gimmick: null };
  for (const a of m.actors) {
    a.isCPU = false; a.role = 'human'; a.form = 'human'; a.state = 'active'; a.floor = 1;
  }
  const p = m.actors[0];
  p.x = -38; p.z = 2; p.yaw = 0;
  const ally = m.actors[1];
  ally.state = 'frozen';
  ally.frozenType = 'human';
  ally.frozenX = p.x + 1.4;
  ally.frozenZ = p.z + 0.4;
  ally.x = ally.frozenX;
  ally.z = ally.frozenZ;
  ally.floor = 1;
  for (const a of m.actors) if (a.seat > 1) { a.x = 40; a.z = 10; a.floor = 2; }
  app.view.resetMatchCamera(p, 0.2, 0.2, 6.4);
  app.view.manualAt = performance.now() + 1e9;
  app.view.updateCamera(m, 0.5, 'normal');
  app.updateHud();
});
await page.waitForTimeout(900);
await shot('prompt-rescue');

await page.evaluate(() => {
  const app = window.iceWolf;
  const m = app.match;
  const p = m.actors[0];
  const ally = m.actors[1];
  ally.state = 'active';
  const sw = m.switches.find((s) => s.floor === 1 && !s.active);
  p.x = sw.x + 1.3;
  p.z = sw.z + 0.4;
  p.yaw = Math.atan2(sw.x - p.x, sw.z - p.z);
  app.view.resetMatchCamera(p, 0, 0.22, 6.4);
  app.view.manualAt = performance.now() + 1e9;
  app.updateHud();
});
await page.waitForTimeout(700);
await shot('prompt-switch');

console.log(errors.length ? `ERRORS: ${errors.join(' | ')}` : 'no console/page errors');
await browser.close();
server.close();
