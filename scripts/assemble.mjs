#!/usr/bin/env node
/**
 * ICE WOLF — assemble the one app that holds both games.
 *
 *   launcher/    -> www/index.html        (mode select: 2D free / 3D PRO)
 *   www3d/       -> www/3d/               (Three.js build, from `npm run build`)
 *   build2d/     -> www/2d/               (GDevelop HTML5 export)
 *   mode-return  -> injected into both index.html files (the "❄ モード" handle)
 *
 * Usage (from the repository root):
 *   node scripts/assemble.mjs                        # www3d/ + build2d/ -> www/
 *   node scripts/assemble.mjs --three www3d --two build2d --out www
 *
 * Nothing here decides content: it copies, checks, and writes build-info.json.
 */
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('../', import.meta.url)));

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const THREE = path.resolve(ROOT, arg('three', 'www3d'));
const TWO = path.resolve(ROOT, arg('two', 'build2d'));
const OUT = path.resolve(ROOT, arg('out', 'www'));
const LAUNCHER = path.join(ROOT, 'launcher');

const LAUNCHER_FILES = ['index.html', 'launcher.css', 'launcher.js', 'launcher-hero.png'];

async function listFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listFiles(full)));
    else out.push(full);
  }
  return out;
}

async function must(dir, rel, hint) {
  try {
    await stat(path.join(dir, rel));
  } catch {
    throw new Error(`missing ${path.join(dir, rel)} — ${hint}`);
  }
}

const sameDir = (a, b) => path.resolve(a) === path.resolve(b);
if ([THREE, TWO, LAUNCHER].some((d) => sameDir(d, OUT) || OUT.startsWith(d + path.sep))) {
  throw new Error('the output folder must not sit inside one of the inputs');
}

/* ---- 1. the inputs are what we think they are ---- */
await must(THREE, 'index.html', 'run `npm run build` (Three.js -> www3d/) first');
await must(THREE, 'src/main.js', 'the Three.js build is incomplete');
await must(THREE, 'vendor/three.module.js', 'the Three.js build is incomplete');
await must(TWO, 'index.html', 'export the GDevelop project (2d/game.json -> build2d/) first');
await must(TWO, 'code0.js', 'the GDevelop export is incomplete (no code0.js)');
await must(TWO, 'ice_freeze.png', 'the GDevelop export lost its assets');
for (const f of LAUNCHER_FILES) await must(LAUNCHER, f, 'launcher/ is incomplete');
await must(LAUNCHER, 'mode-return.js', 'launcher/mode-return.js is missing');

/* ---- 2. copy ---- */
await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
for (const f of LAUNCHER_FILES) await cp(path.join(LAUNCHER, f), path.join(OUT, f));
await cp(path.join(LAUNCHER, 'mode-return.js'), path.join(OUT, 'mode-return.js'));
await cp(THREE, path.join(OUT, '3d'), { recursive: true });
await cp(TWO, path.join(OUT, '2d'), { recursive: true });

/* ---- 3. the "back to the mode select" handle, one line per game ---- */
for (const game of ['2d', '3d']) {
  const tag = `<script src="../mode-return.js" data-game="${game}"></script>`;
  const file = path.join(OUT, game, 'index.html');
  let html = await readFile(file, 'utf8');
  if (!html.includes('mode-return.js')) {
    html = html.includes('</body>') ? html.replace('</body>', `${tag}\n</body>`) : `${html}\n${tag}\n`;
    await writeFile(file, html);
  }
}

/* ---- 4. online config (same keys the 3D workflow injects) ---- */
const url = process.env.ICEWOLF_SUPABASE_URL;
const key = process.env.ICEWOLF_SUPABASE_ANON_KEY;
if (url && key) {
  const file = path.join(OUT, '3d', 'index.html');
  let html = await readFile(file, 'utf8');
  if (!html.includes('ICE_WOLF_ONLINE_CONFIG')) {
    const tag = `<script>window.ICE_WOLF_ONLINE_CONFIG=${JSON.stringify({ url, anonKey: key })};</script>`;
    html = html.includes('</head>') ? html.replace('</head>', `${tag}\n</head>`) : `${tag}\n${html}`;
    await writeFile(file, html);
  }
}

/* ---- 5. guards on the assembled app ---- */
const launcherHtml = await readFile(path.join(OUT, 'index.html'), 'utf8');
for (const needle of ['launcher.js', 'launcher.css', 'launcher-hero.png', 'proSheet', 'langSheet']) {
  if (!launcherHtml.includes(needle)) throw new Error(`launcher/index.html lost its ${needle}`);
}
if (!/<script type="module" src="launcher\.js"><\/script>/.test(launcherHtml)) {
  throw new Error('launcher.js must load as a module');
}
const launcherJs = await readFile(path.join(OUT, 'launcher.js'), 'utf8');
for (const needle of ['2d/index.html', '3d/index.html', 'jp.signlink.IceWolf.pro', 'iceWolfLanguage', 'iceWolfProOwned']) {
  if (!launcherJs.includes(needle)) throw new Error(`launcher.js no longer knows ${needle}`);
}
const twoHtml = await readFile(path.join(OUT, '2d', 'index.html'), 'utf8');
if (twoHtml.includes('gdjs') === false || twoHtml.includes('code0.js') === false) {
  throw new Error('2d/index.html is not a GDevelop export');
}
if (twoHtml.includes('</body>') && !twoHtml.includes('data-game="2d"')) throw new Error('2d got no return handle');
const threeHtml = await readFile(path.join(OUT, '3d', 'index.html'), 'utf8');
if (!threeHtml.includes('src/main.js')) throw new Error('3d/index.html is not the Three.js page');
if (!threeHtml.includes('data-game="3d"')) throw new Error('3d got no return handle');
const returnJs = await readFile(path.join(OUT, 'mode-return.js'), 'utf8');
for (const needle of ['iwModeReturn', 'top-left', 'left-center', 'elementFromPoint']) {
  if (!returnJs.includes(needle)) throw new Error(`mode-return.js no longer does ${needle}`);
}

/* ---- 6. what was built ---- */
const files = await listFiles(OUT);
const bytes = (await Promise.all(files.map(async (f) => (await stat(f)).size))).reduce((a, b) => a + b, 0);
const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));
const info = {
  app: 'ICE WOLF',
  version: pkg.version,
  layout: { launcher: true, two: '2d', three: '3d' },
  files: files.length,
  bytes,
  builtAt: new Date().toISOString(),
};
await writeFile(path.join(OUT, 'build-info.json'), `${JSON.stringify(info, null, 2)}\n`);

const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;
console.log(`assembled www/ — ${files.length} files, ${mb(bytes)} (launcher + 2d + 3d)`);
