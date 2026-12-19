/**
 * The mode launcher (Build 46): one app, two games.
 *
 * These read the shipping file itself, so what is checked is what the app runs:
 * the twelve-language table, the shared storage keys, the PRO store adapter,
 * and the line between the version here and the version in the Xcode project.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  T,
  LANG_ORDER,
  LANG_NATIVE,
  STORAGE,
  TEXT_ORDER,
  TEXT_SCALE,
  VERSION,
  BUILD,
  text,
  languageFor,
  detectLanguage,
  nextTextScale,
  readStatus,
  createStore,
} from '../../launcher/launcher.js';

const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const read = (rel) => readFile(path.join(ROOT, rel), 'utf8');
const KANA = /[\u3040-\u309F\u30A0-\u30FF]/g;

test('the launcher carries the twelve game languages', () => {
  assert.deepEqual(LANG_ORDER, ['ja', 'en', 'zh-Hans', 'zh-Hant', 'ko', 'es', 'fr', 'de', 'pt', 'it', 'hi', 'id']);
  assert.deepEqual(Object.keys(T), LANG_ORDER, 'a table per language, in order');
  for (const code of LANG_ORDER) {
    assert.equal(typeof LANG_NATIVE[code], 'string');
    assert.ok(LANG_NATIVE[code].length > 0, `${code} names itself`);
  }
});

test('every line exists in every language, and only Japanese has kana', () => {
  const keys = Object.keys(T.ja);
  assert.ok(keys.length >= 30, `the launcher has its own strings (${keys.length})`);
  for (const code of LANG_ORDER) {
    for (const key of keys) {
      const line = T[code][key];
      assert.equal(typeof line, 'string', `${code}.${key} exists`);
      assert.ok(line.trim().length > 0, `${code}.${key} is not empty`);
      if (code !== 'ja') {
        assert.equal((line.match(KANA) || []).length, 0, `${code}.${key} has no Japanese kana`);
      }
    }
    assert.deepEqual(Object.keys(T[code]).sort(), keys.slice().sort(), `${code} has exactly the Japanese keys`);
  }
});

test('the three strings a player must understand are translated everywhere', () => {
  for (const code of LANG_ORDER) {
    assert.notEqual(text(code, 'locked'), undefined);
    assert.ok(/PRO/.test(text(code, 'locked')), `${code} names PRO when locked`);
    assert.ok(text(code, 'privacyBody').length > 40, `${code} explains what is stored`);
    assert.ok(!/—/.test(text(code, 'play')), `${code} has a real play label`);
  }
  assert.equal(text('xx', 'play'), T.en.play, 'an unknown language falls back to English');
});

test('a language the player picked in the launcher wins over the device', () => {
  assert.equal(detectLanguage({ saved: 'ja', chosen: true, tags: ['en-US'] }), 'ja');
  assert.equal(detectLanguage({ saved: 'fr', chosen: true, tags: ['ja-JP'] }), 'fr');
});

test('a saved language the player never picked does not pin the screen', () => {
  assert.equal(detectLanguage({ saved: 'en', chosen: false, tags: ['ja-JP'], inJapan: true, shell: true }), 'ja');
  assert.equal(detectLanguage({ saved: 'ko', chosen: false, tags: ['en-US'], inJapan: false, shell: true }), 'ko');
  assert.equal(detectLanguage({ saved: null, chosen: false, tags: ['pt-BR'] }), 'pt');
  assert.equal(detectLanguage({ saved: null, chosen: false, tags: [] }), 'en');
});

test('a Japanese phone in the shell is Japanese even when the web view says en-US', () => {
  assert.equal(detectLanguage({ saved: null, chosen: false, tags: ['en-US'], inJapan: true, shell: true }), 'ja');
  assert.equal(detectLanguage({ saved: null, chosen: false, tags: ['en-US'], inJapan: true, shell: false }), 'en',
    'a browser in Tokyo may belong to an English speaker');
});

test('locale tags map to the same twelve codes both games use', () => {
  const cases = {
    'ja-JP': 'ja', 'en-GB': 'en', 'zh-CN': 'zh-Hans', 'zh-TW': 'zh-Hant', 'zh-HK': 'zh-Hant',
    'ko-KR': 'ko', 'es-419': 'es', 'fr-CA': 'fr', 'de-AT': 'de', 'pt-BR': 'pt', 'it-IT': 'it',
    'hi-IN': 'hi', 'id-ID': 'id', nl: null,
  };
  for (const [tag, expected] of Object.entries(cases)) {
    assert.equal(languageFor(tag), expected, tag);
  }
});

test('the launcher shares the games\' storage keys', async () => {
  assert.equal(STORAGE.language, 'iceWolfLanguage');
  assert.equal(STORAGE.languageChosen, 'iceWolfLanguageChosen');
  assert.equal(STORAGE.pro, 'iceWolfProOwned');

  const config = await read('src/config.js');
  for (const key of Object.values(STORAGE)) {
    if (key === STORAGE.text) continue;
    assert.ok(config.includes(`'${key}'`), `the 3D game reads ${key}`);
  }
  /* The 2D game reads the language from the same key; it asks StoreKit for PRO
   * itself, so a PRO bought in the launcher is already true there. */
  const game = await read('2d/game.json');
  assert.ok(game.includes("'iceWolfLanguage'"), 'the 2D game reads iceWolfLanguage');
  assert.ok(game.includes('IceWolfStoreKit'), 'the 2D game reads the same StoreKit plugin');
  assert.ok(game.includes('jp.signlink.IceWolf.pro'), 'the 2D game sells the same product');
});

test('the store never sells anything without the native plugin', async () => {
  const store = createStore({ plugin: null, storage: memoryStorage() });
  const status = await store.proStatus();
  assert.deepEqual(status, { supported: false, pro: false, priceText: '' });
  assert.deepEqual(await store.purchase(), { result: 'unsupported', pro: false });
  assert.deepEqual(await store.restore(), { result: 'none', pro: false });
});

test('the store remembers PRO where both games look for it', async () => {
  const storage = memoryStorage({ iceWolfProOwned: '1' });
  const store = createStore({ plugin: null, storage });
  assert.equal((await store.proStatus()).pro, true);
  assert.deepEqual(await store.restore(), { result: 'restored', pro: true });
});

test('the native store drives purchase, restore and the price', async () => {
  const storage = memoryStorage();
  const calls = [];
  const plugin = {
    async proStatus() {
      calls.push('proStatus');
      return { supported: true, pro: false, priceText: '¥500', productId: 'jp.signlink.IceWolf.pro' };
    },
    async purchase(request) {
      calls.push(`purchase:${request.productId}`);
      return { result: 'purchased', pro: true, transactionId: '2000000123' };
    },
    async restore() {
      calls.push('restore');
      return { result: 'restored', pro: true };
    },
  };
  const store = createStore({ plugin, storage });
  const status = await store.proStatus();
  assert.equal(status.priceText, '¥500', 'the App Store display price is what is shown');
  assert.equal(storage.map.get('iceWolfProOwned'), '0');

  const bought = await store.purchase();
  assert.deepEqual(bought, { result: 'purchased', pro: true });
  assert.equal(storage.map.get('iceWolfProOwned'), '1');
  assert.ok(calls.includes('purchase:jp.signlink.IceWolf.pro'), 'the product id is the one App Store holds');

  assert.deepEqual(await store.restore(), { result: 'restored', pro: true });
});

test('a cancelled purchase leaves PRO off', async () => {
  const storage = memoryStorage();
  const plugin = {
    async proStatus() { return { supported: true, pro: false, priceText: '¥500' }; },
    async purchase() { return { result: 'cancelled', pro: false }; },
    async restore() { return { result: 'none', pro: false }; },
  };
  const store = createStore({ plugin, storage });
  assert.deepEqual(await store.purchase(), { result: 'cancelled', pro: false });
  assert.equal(storage.map.get('iceWolfProOwned'), undefined, 'nothing is remembered');
  assert.deepEqual(await store.restore(), { result: 'none', pro: false });
});

test('a failing plugin does not throw at the screen', async () => {
  const storage = memoryStorage({ iceWolfProOwned: '1' });
  const plugin = {
    async proStatus() { throw new Error('offline'); },
    async purchase() { throw new Error('offline'); },
    async restore() { throw new Error('offline'); },
  };
  const store = createStore({ plugin, storage });
  assert.deepEqual(await store.proStatus(), { supported: false, pro: true, priceText: '' });
  assert.deepEqual(await store.purchase(), { result: 'failed', pro: true });
  assert.deepEqual(await store.restore(), { result: 'failed', pro: true });
});

test('readStatus reduces whatever StoreKit returns to what the screen shows', () => {
  assert.deepEqual(readStatus(null), { supported: false, pro: false, priceText: '' });
  assert.deepEqual(readStatus({ supported: true, pro: 1, priceText: '¥500' }), { supported: true, pro: true, priceText: '¥500' });
  assert.deepEqual(readStatus({ supported: 'yes', pro: 0 }), { supported: true, pro: false, priceText: '' });
});

test('text size cycles and has three real steps', () => {
  assert.deepEqual(TEXT_ORDER, ['s', 'm', 'l']);
  assert.ok(TEXT_SCALE.s < TEXT_SCALE.m && TEXT_SCALE.m < TEXT_SCALE.l);
  assert.equal(nextTextScale('s'), 'm');
  assert.equal(nextTextScale('m'), 'l');
  assert.equal(nextTextScale('l'), 's');
  assert.equal(nextTextScale('unknown'), 'm', 'an unknown value starts at the middle');
});

test('the launcher shows the app version the Xcode project builds', async () => {
  const pkg = JSON.parse(await read('package.json'));
  assert.equal(VERSION, pkg.version);
  const pbx = await read('ios/App/App.xcodeproj/project.pbxproj');
  const builds = [...pbx.matchAll(/CURRENT_PROJECT_VERSION = (\d+);/g)].map((m) => m[1]);
  const versions = [...pbx.matchAll(/MARKETING_VERSION = ([\d.]+);/g)].map((m) => m[1]);
  assert.deepEqual(builds, [String(BUILD), String(BUILD)]);
  assert.deepEqual(versions, [VERSION, VERSION]);
  const html = await read('launcher/index.html');
  assert.ok(html.includes('id="ver"'), 'the version line is on the screen');
});

test('the launcher page has the two modes, the sheets and no remote file', async () => {
  const html = await read('launcher/index.html');
  for (const id of ['play2d', 'play3d', 'proSheet', 'langSheet', 'textSheet', 'privacySheet', 'buy', 'restore', 'price', 'langGrid', 'toast']) {
    assert.ok(html.includes(`id="${id}"`), `#${id}`);
  }
  assert.ok(html.includes('<script type="module" src="launcher.js"></script>'));
  assert.ok(!/https?:\/\//.test(html.replace(/<!--[\s\S]*?-->/g, '')), 'no remote script, font or stylesheet');

  const js = await read('launcher/launcher.js');
  assert.ok(js.includes("location.href = '2d/index.html'"), 'the 2D card opens 2d/index.html');
  assert.ok(js.includes("location.href = '3d/index.html'"), 'the 3D card opens 3d/index.html');
  assert.ok(js.includes('jp.signlink.IceWolf.pro'), 'the purchase uses the existing product');
});

test('the launcher keeps every data-i18n key translated', async () => {
  const html = await read('launcher/index.html');
  const keys = [...html.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(keys.length >= 20, `the page asks for its lines (${keys.length})`);
  for (const key of new Set(keys)) {
    assert.ok(key in T.ja, `data-i18n="${key}" is in the table`);
  }
});

test('the mode-return handle is injected by a tag the games can read', async () => {
  const js = await read('launcher/mode-return.js');
  assert.ok(js.includes('currentScript'), 'the script knows which game it is in');
  for (const anchor of ['left-center', 'top-left', 'bottom-left', 'top-right']) {
    assert.ok(js.includes(`iw-anchor-${anchor}`), `the ${anchor} anchor exists`);
  }
  assert.ok(js.includes('elementFromPoint'), 'the handle checks it is reachable');
  assert.ok(js.includes("location.href = '../index.html'"), 'it goes back to the launcher');
  assert.ok(js.includes('iceWolfLanguage'), 'its label speaks the chosen language');

  const assemble = await read('scripts/assemble.mjs');
  assert.ok(assemble.includes('data-game="${game}"'), 'the assembler tags each game');
});

test('the mode-return handle appears on a menu only and is hidden during a match', async () => {
  const js = await read('launcher/mode-return.js');
  assert.ok(js.includes("btn.style.display = open ? '' : 'none'"), 'the handle follows the menu state');
  assert.ok(js.includes("btn.dataset.menu = 'closed'"), 'a hidden handle records that no menu is open');
  assert.ok(!js.includes('CANDIDATES.play'), 'there is no play-screen placement any more');
  const place = js.indexOf('function place()');
  const hideAt = js.indexOf("btn.style.display = open ? '' : 'none'", place);
  const measureAt = js.indexOf('getBoundingClientRect()', place);
  assert.ok(hideAt > place && hideAt < measureAt, 'the handle is hidden before any placement is measured');
});

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(key, String(value)); },
    removeItem(key) { map.delete(key); },
  };
}
