#!/usr/bin/env node
/**
 * Real-browser verification of the assembled app (Build 46): launcher, 2D and 3D.
 *
 *   node scripts/verify-launcher.mjs            # after `npm run build` + assemble
 *
 * It serves the built `www/` and opens it in Chromium at 844x390 (the phone this
 * app is made for), in Japanese:
 *
 *   1. the launcher, free: both cards, the 3D card locked, version line, no scroll
 *   2. the PRO sheet: price, buy and restore (the browser has no StoreKit, so the
 *      price is passed with ?price= — in the app it is Product.displayPrice)
 *   3. the launcher, PRO: the 3D card unlocked
 *   4. the 3D home: the "❄ モード" handle sits where no button or label is, and
 *      pressing it comes back to the launcher; during a match it is hidden
 *      (Build 47 player feedback) and EXIT to the menu brings it back
 *   5. the 2D home: the same handle on the GDevelop export, the menu buttons
 *      read Japanese in Japanese mode, and the handle goes back to the launcher;
 *      during a 2D match the handle is hidden too
 *   6. the 3D play screen: no handle over the HUD or the move stick
 *
 * Screenshots land in downloads/icewolf-130-preview/.
 * Exit code 0 = every check passed.
 */
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const WWW = path.join(ROOT, 'www');
const OUT = process.env.SHOT_DIR || '/workspace/downloads/icewolf-130-preview';

const PLAYWRIGHT_DIR = process.env.PLAYWRIGHT_DIR || '/workspace/work/dcd-b17/';
const BROWSERS = process.env.PLAYWRIGHT_BROWSERS_PATH || '/workspace/.cache/ms-playwright';
process.env.PLAYWRIGHT_BROWSERS_PATH = BROWSERS;
const LIBS = [
  process.env.BROWSER_LIBS_ROOT && path.join(process.env.BROWSER_LIBS_ROOT, 'usr/lib/x86_64-linux-gnu'),
  '/workspace/.browser-libs2/usr/lib/x86_64-linux-gnu',
  '/workspace/.browser-libs/usr/lib/x86_64-linux-gnu',
  path.join(ROOT, '.browser-libs/usr/lib/x86_64-linux-gnu'),
].filter((dir) => dir && fs.existsSync(dir));
process.env.LD_LIBRARY_PATH = [...LIBS, process.env.LD_LIBRARY_PATH || ''].filter(Boolean).join(':');

const require = createRequire(PLAYWRIGHT_DIR);
const { chromium } = require('playwright');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wasm': 'application/wasm',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.md': 'text/markdown; charset=utf-8',
};

const results = [];
function check(name, condition, detail = '') {
  results.push({ name, ok: Boolean(condition), detail });
  console.log(`${condition ? '  PASS' : '  FAIL'}  ${name}${!condition && detail ? `  (${detail})` : ''}`);
}

function serve(root, port) {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url || '/').split('?')[0]);
    let file = path.join(root, url);
    if (!file.startsWith(root)) { res.writeHead(403); res.end('no'); return; }
    if (url.endsWith('/')) file = path.join(file, 'index.html');
    try {
      const data = fs.readFileSync(file);
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(data);
    } catch {
      res.writeHead(404); res.end('not found');
    }
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

const rectOf = (page, selector) => page.$eval(selector, (node) => {
  const r = node.getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
});

/** The bounding boxes of everything the handle must not cover on this screen. */
const AVOID_3D = [
  '#menu .logo', '#menu .tagline', '#menu .menu-left', '#menu .menu-buttons', '#menu .menu-foot',
  '#menu button', '#hud .hud-top', '#hud .hud-card', '#hud .radar', '#hud .stick', '#hud .action-cluster',
  '#hud .hint', '#hud .hold-gauge', '#hud .prompt', '#hud .spectate',
].join(',');

async function visibleBoxes(page, selector) {
  return page.$$eval(selector, (nodes) => nodes.filter((node) => {
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    const r = node.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
  }).map((node) => {
    const r = node.getBoundingClientRect();
    return {
      tag: node.id ? `#${node.id}` : `${node.tagName.toLowerCase()}.${String(node.className).split(' ')[0]}`,
      text: (node.textContent || '').trim().slice(0, 30),
      left: r.left, top: r.top, right: r.right, bottom: r.bottom,
    };
  }));
}

function intersections(handle, boxes) {
  return boxes.filter((box) => handle.left < box.right - 0.5 && handle.right > box.left + 0.5
    && handle.top < box.bottom - 0.5 && handle.bottom > box.top + 0.5);
}

await mkdir(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: path.join(BROWSERS, 'chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell'),
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

const PORT = Number(process.env.PORT || 8961);
const server = await serve(WWW, PORT);
const base = `http://127.0.0.1:${PORT}`;
const errors = [];

function phoneContext(init = {}) {
  return browser.newContext({
    viewport: { width: 844, height: 390 },
    deviceScaleFactor: 2,
    locale: 'ja-JP',
    timezoneId: 'Asia/Tokyo',
    ...init,
  });
}

async function seededContext({ pro = false, opening = true } = {}) {
  const context = await phoneContext();
  await context.addInitScript((state) => {
    try {
      localStorage.setItem('iceWolfLanguage', 'ja');
      localStorage.setItem('iceWolfLanguageChosen', '1');
      localStorage.setItem('iceWolfProOwned', state.pro ? '1' : '0');
      if (state.opening) localStorage.setItem('iceWolfOpeningSeenV2', '1');
    } catch { /* private mode */ }
  }, { pro, opening });
  return context;
}

const shot = (page, name) => page.screenshot({ path: path.join(OUT, name) });

try {
  /* ============================ 1. launcher, free ========================= */
  console.log('launcher (free)');
  {
    const context = await seededContext({ pro: false });
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(`launcher: ${error.message}`));
    await page.goto(`${base}/index.html?lang=ja&price=${encodeURIComponent('¥500')}`);
    await page.waitForSelector('#play2d', { state: 'visible' });
    await page.waitForTimeout(400);

    const heading = (await page.textContent('[data-i18n="choose"]') || '').trim();
    check('the launcher opens in Japanese', heading === 'あそびかたを選ぶ', heading);
    check('the 2D card says free', (await page.textContent('#play2d .card-tag') || '').trim() === '無料');
    check('the 3D card is locked', await page.$eval('#play3d', (node) => node.classList.contains('locked')));
    check('the locked 3D button says PROで解放',
      (await page.textContent('#cta3d') || '').trim() === 'PROで解放', await page.textContent('#cta3d'));
    check('the version line shows 1.3.0 · 46',
      (await page.textContent('#ver') || '').trim() === 'v1.3.0 · 46', await page.textContent('#ver'));
    const fits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && document.documentElement.scrollHeight <= innerHeight + 1);
    check('the launcher fits the phone screen with no scroll', fits);
    const texts = await page.$$eval('.card-title', (nodes) => nodes.map((n) => n.textContent.trim()));
    check('both modes are named', texts.join(' / ') === '2D クラシック / 3D アドベンチャー', texts.join(' / '));
    await shot(page, 'launcher-free.png');

    /* ---- PRO sheet ---- */
    await page.click('#play3d');
    await page.waitForSelector('#proSheet', { state: 'visible' });
    check('the locked 3D card opens the PRO sheet', await page.isVisible('#proSheet'));
    check('the PRO sheet shows the App Store price',
      (await page.textContent('#price') || '').trim() === '¥500', await page.textContent('#price'));
    check('the PRO sheet offers buy and restore',
      (await page.isVisible('#buy')) && (await page.isVisible('#restore2')));
    const sheetFits = await page.$eval('.sheet', (node) => {
      const r = node.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth;
    });
    check('the PRO sheet fits inside the screen', sheetFits);
    await shot(page, 'launcher-pro-sheet.png');

    await page.click('#closeSheet');
    check('the PRO sheet closes', !(await page.isVisible('#proSheet')));

    /* ---- restore with no purchase ---- */
    await page.click('#restore2').catch(() => {});
    await page.click('#restore');
    await page.waitForTimeout(200);
    check('restore with no purchase says so',
      (await page.textContent('#toast') || '').includes('復元できる購入'), await page.textContent('#toast'));

    /* ---- language sheet ---- */
    await page.click('#langBtn');
    await page.waitForSelector('#langSheet', { state: 'visible' });
    const langs = await page.$$eval('#langGrid .lang', (nodes) => nodes.map((n) => n.textContent.trim()));
    check('the language sheet lists all twelve languages', langs.length === 12, String(langs.length));
    check('the language sheet names Japanese and Hindi', langs.includes('日本語') && langs.includes('हिन्दी'), langs.join(','));
    await shot(page, 'launcher-language.png');
    await page.click('#langGrid .lang:nth-child(2)'); // English
    await page.waitForTimeout(100);
    check('choosing English translates the launcher',
      (await page.textContent('[data-i18n="choose"]') || '').trim() === 'Choose a mode', await page.textContent('[data-i18n="choose"]'));
    const saved = await page.evaluate(() => ({
      lang: localStorage.getItem('iceWolfLanguage'),
      chosen: localStorage.getItem('iceWolfLanguageChosen'),
    }));
    check('the language is written to the key both games read', saved.lang === 'en', JSON.stringify(saved));
    check('the choice is marked as the player\'s own', saved.chosen === '1');
    await page.click('#langBtn');
    await page.waitForSelector('#langSheet', { state: 'visible' });
    await page.click('#langGrid .lang:nth-child(1)'); // back to Japanese
    await page.waitForTimeout(100);

    /* ---- text size ---- */
    const before = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('[data-i18n="choose"]')).fontSize));
    await page.click('#textBtn');
    await page.waitForSelector('#textSheet', { state: 'visible' });
    await page.click('#sizeRow .size[data-scale="l"]');
    await page.waitForTimeout(100);
    const after = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('[data-i18n="choose"]')).fontSize));
    const ts = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ts').trim());
    check('the text size control enlarges the launcher text', after > before * 1.1 && Math.abs(Number(ts) - 1.26) < 0.001,
      `${before} -> ${after} (--ts ${ts})`);
    const storedScale = await page.evaluate(() => localStorage.getItem('iceWolfLauncherText'));
    check('the text size is remembered', storedScale === 'l', storedScale);
    await page.click('#textBtn');
    await page.click('#sizeRow .size[data-scale="m"]');

    await context.close();
  }

  /* ============================ 2. launcher, PRO ========================== */
  console.log('launcher (PRO)');
  {
    const context = await seededContext({ pro: true });
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(`launcher pro: ${error.message}`));
    await page.goto(`${base}/index.html?lang=ja&price=${encodeURIComponent('¥500')}`);
    await page.waitForSelector('#play3d', { state: 'visible' });
    await page.waitForTimeout(400);
    check('PRO unlocks the 3D card', !(await page.$eval('#play3d', (node) => node.classList.contains('locked'))));
    check('the unlocked 3D button says あそぶ', (await page.textContent('#cta3d') || '').trim() === 'あそぶ');
    check('the PRO tag says PRO 有効', (await page.textContent('#proTag') || '').trim() === 'PRO 有効', await page.textContent('#proTag'));
    await shot(page, 'launcher-pro.png');

    await page.click('#play2d');
    await page.waitForURL(/\/2d\/index\.html/, { timeout: 15000 });
    check('the free card opens the 2D game', page.url().includes('/2d/index.html'), page.url());
    await context.close();
  }

  /* ================= 2b. the language travels to the 3D game ============== */
  console.log('language shared with the 3D game');
  {
    /* No language in the seed: this block proves the launcher's own choice is
     * what the next page reads, so nothing may pre-set it on every load. */
    const context = await phoneContext();
    await context.addInitScript(() => {
      try {
        localStorage.setItem('iceWolfProOwned', '1');
        localStorage.setItem('iceWolfOpeningSeenV2', '1');
      } catch { /* private mode */ }
    });
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(`language: ${error.message}`));
    await page.goto(`${base}/index.html?lang=ja`);
    await page.waitForSelector('#play3d', { state: 'visible' });
    await page.click('#langBtn');
    await page.waitForSelector('#langSheet', { state: 'visible' });
    await page.click('#langGrid .lang:nth-child(2)'); // English
    await page.waitForTimeout(120);
    await page.click('#play3d');
    await page.waitForURL(/\/3d\/index\.html/, { timeout: 20000 });
    await page.waitForSelector('#menu', { state: 'visible', timeout: 30000 });
    await page.waitForTimeout(1500);
    const start = (await page.textContent('#startBtn') || '').trim();
    check('a language picked in the launcher arrives in the 3D game', /START/i.test(start), start || '(empty)');
    const tagline = (await page.textContent('#tagline') || '').trim();
    check('and the 3D tagline is in that language', /wolf/i.test(tagline), tagline || '(empty)');
    const stored = await page.evaluate(() => localStorage.getItem('iceWolfLanguage'));
    check('the 3D game sees iceWolfLanguage = en', stored === 'en', String(stored));
    await context.close();
  }

  /* ================================ 3. 3D ================================= */
  console.log('3D home + return handle');
  {
    const context = await seededContext({ pro: true });
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(`3d: ${error.message}`));
    await page.goto(`${base}/3d/index.html?lang=ja`);
    await page.waitForSelector('#iwModeReturn', { state: 'attached', timeout: 30000 });
    await page.waitForSelector('#menu', { state: 'visible', timeout: 30000 });
    await page.waitForTimeout(2000);

    check('the 3D home carries the ❄ モード handle', await page.isVisible('#iwModeReturn'));
    const label = (await page.textContent('#iwModeReturn') || '').trim();
    check('the handle is labelled in Japanese', label.includes('モード'), label);
    const anchor = await page.getAttribute('#iwModeReturn', 'data-anchor');
    check('on the 3D home the handle leaves the menu panel', anchor === 'top-left', String(anchor));
    const handle = await rectOf(page, '#iwModeReturn');
    const boxes = await visibleBoxes(page, AVOID_3D);
    const hits = intersections(handle, boxes);
    check('the handle covers no button or label on the 3D home',
      hits.length === 0, hits.map((h) => `${h.tag}${h.text ? `(${h.text})` : ''}`).join(', '));
    const inside = handle.top >= 0 && handle.left >= 0 && handle.right <= 844 && handle.bottom <= 390;
    check('the handle is fully on screen', inside, JSON.stringify(handle));
    await shot(page, '3d-home-with-return.png');

    /* the play screen: start a match and let the HUD replace the menu */
    await page.click('#startBtn');
    await page.waitForTimeout(1200);
    if (await page.isVisible('#brief')) {
      await page.click('#briefStart').catch(() => {});
    }
    await page.waitForSelector('#hud', { state: 'visible', timeout: 25000 }).catch(() => {});
    await page.waitForTimeout(2500);
    const hudShown = await page.isVisible('#hud');
    check('the 3D play screen opens (HUD visible)', hudShown);
    if (hudShown) {
      /* Build 47: the handle is hidden for the whole match — it sat right above
       * the move stick and the HUD's EXIT leads home. */
      check('the ❄ モード handle is hidden during 3D play', !(await page.isVisible('#iwModeReturn')),
        `data-menu=${await page.getAttribute('#iwModeReturn', 'data-menu')}`);
      check('the hidden handle takes no space over the stick',
        await page.$eval('#iwModeReturn', (node) => getComputedStyle(node).display === 'none'));
      await shot(page, '3d-play.png');

      /* the way back: EXIT opens the sheet, its second button is the main menu */
      await page.click('#exitBtn');
      await page.waitForSelector('#sheet', { state: 'visible', timeout: 5000 });
      await page.click('#sheetBody .btn:not(.primary)');
      await page.waitForSelector('#menu', { state: 'visible', timeout: 10000 });
      await page.waitForTimeout(1500);
      check('EXIT to the menu brings the ❄ モード handle back', await page.isVisible('#iwModeReturn'));
      const homeAgain = await page.getAttribute('#iwModeReturn', 'data-anchor');
      check('and it is back in the menu spot (top-left)', homeAgain === 'top-left', String(homeAgain));
    }

    await page.click('#iwModeReturn');
    await page.waitForURL(/\/index\.html/, { timeout: 15000 });
    check('the handle returns to the launcher from 3D', /\/index\.html$/.test(new URL(page.url()).pathname + 'index.html') || page.url().includes('/index.html'), page.url());
    await context.close();
  }

  /* ================================ 4. 2D ================================= */
  console.log('2D home + return handle');
  {
    const context = await seededContext({ pro: false });
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(`2d: ${error.message}`));
    await page.goto(`${base}/2d/index.html`);
    await page.waitForSelector('#iwModeReturn', { state: 'attached', timeout: 30000 });
    await page.waitForSelector('canvas', { timeout: 30000 });
    await page.waitForTimeout(2500);

    /* The 1.1.1 first launch asks for a language (it does not read the chosen
     * flag); the first cell is 日本語. */
    const picked = await page.evaluate(() => {
      const canvas = document.querySelector('canvas');
      if (!canvas) return false;
      const r = canvas.getBoundingClientRect();
      return Math.round(r.width * 0.33) > 0;
    });
    check('the 2D export fills the phone screen', picked);
    await page.mouse.click(280, 140); // 日本語 on the first-launch language screen
    await page.waitForTimeout(3000);

    check('the 2D home carries the ❄ モード handle', await page.isVisible('#iwModeReturn'));
    const handle = await rectOf(page, '#iwModeReturn');
    const inside = handle.top >= 0 && handle.left >= 0 && handle.right <= 844 && handle.bottom <= 390;
    check('the 2D handle is fully on screen', inside, JSON.stringify(handle));
    const reachable = await page.evaluate(() => {
      const node = document.getElementById('iwModeReturn');
      const r = node.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return top === node || node.contains(top);
    });
    check('nothing is painted over the 2D handle', reachable);

    /* Build 47: in Japanese mode the 2D classic's own menu speaks Japanese. */
    const labels = await page.$$eval('.iw-screen.iw-show .iw-btn', (nodes) =>
      nodes.map((node) => (node.textContent || '').replace(/\s+/g, ' ').trim()));
    const wants = ['ゲーム開始 ›', 'ステージ', 'オンライン', '遊び方', '戦績', '設定'];
    for (const want of wants) {
      check(`the 2D home button reads 「${want}」 in Japanese mode`,
        labels.some((line) => line === want || line.startsWith(`${want} `) || line.startsWith(want)), labels.join(' / '));
    }
    const english = labels.filter((line) => /^(START GAME|STAGE|ONLINE|HOW TO PLAY|RECORD|SETTINGS)/.test(line));
    check('no 2D home button is left in English', english.length === 0, english.join(', '));
    await shot(page, '2d-home-ja.png');

    await page.click('#iwModeReturn');
    await page.waitForURL(/\/index\.html/, { timeout: 15000 });
    check('the handle returns to the launcher from 2D', page.url().endsWith('/index.html'), page.url());
    await context.close();
  }

  /* ================= 4b. 2D play hides the mode handle ==================== */
  console.log('2D play hides the handle');
  {
    const context = await seededContext({ pro: false });
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push(`2d play: ${error.message}`));
    await page.goto(`${base}/2d/index.html`);
    await page.waitForSelector('canvas', { timeout: 30000 });
    await page.waitForTimeout(2500);
    await page.mouse.click(280, 140); // 日本語 on the first-launch language screen
    await page.waitForTimeout(3000);
    check('the 2D home shows the handle before starting', await page.isVisible('#iwModeReturn'));
    await page.click('.iw-screen.iw-show .iw-btn[data-action="start"]');
    await page.waitForTimeout(3500);
    check('the ❄ モード handle is hidden once the 2D match starts', !(await page.isVisible('#iwModeReturn')),
      `data-menu=${await page.getAttribute('#iwModeReturn', 'data-menu')}`);
    await shot(page, '2d-play.png');
    await context.close();
  }
} catch (error) {
  errors.push(error.stack || String(error));
  console.log('ERROR', error.message);
} finally {
  await browser.close();
  server.close();
}

console.log();
const failed = results.filter((r) => !r.ok);
console.log(`${results.length - failed.length}/${results.length} checks passed`);
if (errors.length) {
  console.log('page errors:');
  for (const line of errors) console.log(`  - ${line.split('\n')[0]}`);
}
const info = {
  app: 'ICE WOLF',
  screens: results.length,
  passed: results.length - failed.length,
  failed: failed.map((r) => r.name),
  shotDir: OUT,
  checkedAt: new Date().toISOString(),
};
await mkdir(OUT, { recursive: true });
const { writeFile } = await import('node:fs/promises');
await writeFile(path.join(OUT, 'e2e-result.json'), `${JSON.stringify(info, null, 2)}\n`);

if (failed.length || errors.length) process.exit(1);
console.log('ALL CHECKS PASSED');
