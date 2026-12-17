/* ICE WOLF — the way back to the mode select (2D and 3D share this file).
 *
 * `scripts/assemble.mjs` adds one line to each game's index.html:
 *   <script src="../mode-return.js" data-game="2d|3d"></script>
 * The games themselves are not touched. The handle lives on top of the page as
 * a small pill, and where it sits is decided by measurement, not by guesswork:
 *
 *   3D home  -> top-left corner, in the open sky above the menu panel
 *   3D play  -> the left edge, halfway down (no HUD there)
 *   2D       -> the left edge, halfway down (the menu art leaves it empty)
 *
 * If the first spot would cover a button, a HUD card or the menu panel, the
 * next candidate is used, so a later HUD change cannot bury the handle in a
 * label. It fades back after four seconds so it never pulls the eye from play.
 *
 * z-index 2147483647 is deliberate: the 2D game builds its menu as a DOM
 * overlay at 2147483400, and a handle under it could neither be seen nor
 * tapped.
 */
(function () {
  if (window.__iceWolfModeReturn) return;
  window.__iceWolfModeReturn = true;

  var script = document.currentScript;
  var game = (script && script.dataset && script.dataset.game) || (/\/2d\//.test(location.pathname) ? '2d' : '3d');

  var MODE_WORD = {
    ja: 'モード', en: 'MODE', 'zh-Hans': '模式', 'zh-Hant': '模式', ko: '모드',
    es: 'MODO', fr: 'MODE', de: 'MODUS', pt: 'MODO', it: 'MODO', hi: 'मोड', id: 'MODE',
  };
  var BACK_LABEL = {
    ja: 'モード選択へ戻る', en: 'Back to mode select', 'zh-Hans': '返回模式选择', 'zh-Hant': '返回模式選擇',
    ko: '모드 선택으로 돌아가기', es: 'Volver a elegir modo', fr: 'Retour au choix du mode',
    de: 'Zurück zur Modusauswahl', pt: 'Voltar à escolha de modo', it: 'Torna alla scelta della modalità',
    hi: 'मोड चुनने पर वापस', id: 'Kembali ke pilih mode',
  };

  function savedLanguage() {
    try {
      var value = localStorage.getItem('iceWolfLanguage');
      if (value && MODE_WORD[value]) return value;
    } catch (error) { /* private mode */ }
    return 'ja';
  }

  var css = document.createElement('style');
  css.textContent = [
    '#iwModeReturn{position:fixed;z-index:2147483647;display:flex;align-items:center;gap:5px;',
    'border:1px solid var(--iw-pill-line);background:var(--iw-pill-bg);color:var(--iw-pill-fg);',
    'font:700 11px/1 system-ui,-apple-system,"Hiragino Sans","Noto Sans JP",sans-serif;letter-spacing:.3px;',
    'padding:8px 10px;opacity:.92;transition:opacity .25s,transform .25s;',
    '-webkit-tap-highlight-color:transparent;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.35);}',
    '#iwModeReturn:active{opacity:1;transform:scale(.97);}',
    /* The 3D home is a pale ice sky, so a navy chip reads there; the 2D home is
       navy, so its chip goes light. Each game keeps its own look. */
    '.iw-theme-3d{--iw-pill-bg:rgba(9,30,50,.86);--iw-pill-fg:#e2f5ff;--iw-pill-line:rgba(150,220,255,.45);}',
    '.iw-theme-2d{--iw-pill-bg:linear-gradient(180deg,#eaf9ff,#bfe0f2);--iw-pill-fg:#062337;--iw-pill-line:rgba(120,190,230,.7);}',
    '#iwModeReturn.iw-anchor-left-center{left:0;top:50%;transform:translateY(-50%);border-left:0;border-radius:0 12px 12px 0;padding-left:max(7px,env(safe-area-inset-left,0px));}',
    '#iwModeReturn.iw-anchor-left-center:active{transform:translateY(-50%) scale(.97);}',
    '#iwModeReturn.iw-anchor-top-left{left:calc(6px + env(safe-area-inset-left,0px));top:calc(6px + env(safe-area-inset-top,0px));border-radius:12px;}',
    '#iwModeReturn.iw-anchor-bottom-left{left:calc(6px + env(safe-area-inset-left,0px));bottom:calc(6px + env(safe-area-inset-bottom,0px));border-radius:12px;}',
    '#iwModeReturn.iw-anchor-top-right{right:calc(6px + env(safe-area-inset-right,0px));top:calc(6px + env(safe-area-inset-top,0px));border-radius:12px;}',
    'body.iw-mode-faded #iwModeReturn{opacity:.72;}',
  ].join('');
  (document.head || document.documentElement).appendChild(css);

  var lang = savedLanguage();
  var btn = document.createElement('button');
  btn.id = 'iwModeReturn';
  btn.type = 'button';
  btn.setAttribute('aria-label', BACK_LABEL[lang] || BACK_LABEL.ja);
  btn.textContent = '❄ ' + (MODE_WORD[lang] || MODE_WORD.ja);
  btn.addEventListener('click', function (event) {
    event.preventDefault();
    event.stopPropagation();
    location.href = '../index.html';
  });

  /* ---- where the handle may go ---- */
  var CANDIDATES = game === '3d'
    ? { menu: ['top-left', 'left-center', 'top-right', 'bottom-left'], play: ['left-center', 'top-left', 'bottom-left', 'top-right'] }
    : { menu: ['left-center', 'bottom-left', 'top-left', 'top-right'], play: ['left-center', 'bottom-left', 'top-left', 'top-right'] };

  /* Elements the handle must never cover (the games' own controls and labels). */
  var AVOID = [
    '#hud button', '#hud .hud-card', '#hud .radar', '#hud .stick', '#hud .action-cluster',
    '#hud .hint', '#hud .hold-gauge', '#hud .prompt', '#hud .spectate', '#hud .timer',
    '#menu .menu-left', '#menu .logo', '#menu .tagline', '#menu .menu-buttons', '#menu .menu-foot',
    '#menu .menu-hint', '#menu button', '#opening .opening-title', '#opening .skip',
    '#brief .btn', '#result .btn', '#sheet .sheet-card', '#settingsSheet .sheet-card',
    /* the 2D game's own menu overlay (GDevelop draws it as DOM on the canvas) */
    '.iw-btn', '.iw-title', '.iw-tag', '.iw-hero-img', '.iw-version', '.iw-stage-now',
  ].join(',');

  function isShown(node) {
    if (!node || node === btn) return false;
    var style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    if (Number(style.opacity) === 0) return false;
    var rect = node.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  /* A mode select is on screen: the 3D menu, or the 2D menu overlay that the
   * GDevelop build puts over its canvas. */
  function menuIsOpen() {
    var menu = document.getElementById('menu');
    if (menu) {
      if (menu.classList.contains('hidden')) return false;
      var style = getComputedStyle(menu);
      if (style.display !== 'none' && style.visibility !== 'hidden' && menu.getBoundingClientRect().width > 0) return true;
    }
    var two = document.querySelector('.iw-screen.iw-show .iw-menu');
    if (two) {
      var twoStyle = getComputedStyle(two);
      var rect = two.getBoundingClientRect();
      if (twoStyle.display !== 'none' && twoStyle.visibility !== 'hidden' && rect.width > 0) return true;
    }
    return false;
  }

  function overlaps(rect) {
    var nodes = document.querySelectorAll(AVOID);
    for (var i = 0; i < nodes.length; i += 1) {
      if (!isShown(nodes[i])) continue;
      var other = nodes[i].getBoundingClientRect();
      if (rect.left < other.right - 0.5 && rect.right > other.left + 0.5
        && rect.top < other.bottom - 0.5 && rect.bottom > other.top + 0.5) return true;
    }
    return false;
  }

  function place() {
    if (!btn.isConnected) return;
    var open = menuIsOpen();
    var list = open ? CANDIDATES.menu : CANDIDATES.play;
    var chosen = list[list.length - 1];
    for (var i = 0; i < list.length; i += 1) {
      btn.className = 'iw-theme-' + game + ' iw-anchor-' + list[i];
      void btn.offsetWidth;
      var rect = btn.getBoundingClientRect();
      /* A element painted over the handle would make it unreachable. */
      var top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      var reachable = top === btn || btn.contains(top);
      if (reachable && !overlaps(rect)) { chosen = list[i]; break; }
    }
    btn.className = 'iw-theme-' + game + ' iw-anchor-' + chosen;
    btn.dataset.anchor = chosen;
    btn.dataset.menu = open ? 'open' : 'closed';

    /* Solid while a menu is on screen; it only fades back into the game. */
    clearTimeout(place.fadeTimer);
    if (open) {
      document.body.classList.remove('iw-mode-faded');
    } else {
      place.fadeTimer = setTimeout(function () { document.body.classList.add('iw-mode-faded'); }, 5000);
    }
  }

  function start() {
    document.body.appendChild(btn);
    place();
    requestAnimationFrame(place);
    setTimeout(place, 350);
    setTimeout(place, 1200);

    /* The 3D menu comes and goes; the HUD appears with it. */
    var menu = document.getElementById('menu');
    if (menu && window.MutationObserver) {
      new MutationObserver(place).observe(menu, { attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
    }
    var hud = document.getElementById('hud');
    if (hud && window.MutationObserver) {
      new MutationObserver(place).observe(hud, { attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
    }
    window.addEventListener('resize', place);
    window.addEventListener('orientationchange', place);

    /* The 2D menu appears a moment after the canvas; watch for that too. */
    setInterval(function () {
      var open = menuIsOpen();
      if (open !== (btn.dataset.menu === 'open')) place();
    }, 1200);

    /* Any touch brings the handle back to full strength for five seconds. */
    var wake = function () {
      document.body.classList.remove('iw-mode-faded');
      clearTimeout(place.fadeTimer);
      if (btn.dataset.menu !== 'open') {
        place.fadeTimer = setTimeout(function () { document.body.classList.add('iw-mode-faded'); }, 5000);
      }
    };
    window.addEventListener('touchstart', wake, { passive: true });
    window.addEventListener('mousedown', wake, { passive: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
