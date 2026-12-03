/**
 * ICE WOLF — app shell and game loop.
 *
 * Phases: menu → (opening) → briefing → countdown → play → result → menu.
 * Input, audio, online sync and the render loop meet here; the rules themselves
 * live in core/rules.js and never touch the DOM.
 */
import { APP, ACTOR, CAMERA, CONTROLS, DEFAULT_SETTINGS, FROZEN_CAM, MATCH, STORAGE, ONLINE } from './config.js';
import { STAGE_BY_ID, STAGES, stageById } from './data/stages.js';
import { createMatch, stepMatch, mulberry32, gimmickPhase, isWolfRole, canTransform } from './core/rules.js';
import { brain } from './core/ai.js';
import { floorCenter, isWalkable } from './core/geometry.js';
import { i18n, t, stampText, STAMP_IDS } from './i18n.js';
import { audio } from './audio.js';
import { iap } from './iap.js';
import { UI } from './ui.js';
import { View } from './render/view.js';
import {
  applySnapshot,
  checkConfig,
  hostCheck,
  interpolateRemotes,
  makeRoomCode,
  normalizeCode,
  readOnlineConfig,
  RealtimeTransport,
  snapshotOf,
  validCode,
} from './online.js';

/* ------------------------------------------------------------------ */
/* settings                                                            */
/* ------------------------------------------------------------------ */

function loadSettings() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE.settings) || '{}') || {};
  } catch {
    saved = {};
  }
  const settings = { ...DEFAULT_SETTINGS, ...saved };
  // Build 38: the language is decided once, here, and i18n always initialises.
  // A saved "en" from an earlier build (WKWebView used to report en-US on a
  // Japanese phone) can no longer pin the whole app to English: only a choice
  // the player actually made in the settings sheet is kept.
  settings.language = i18n.init(settings.language);
  document.documentElement.lang = settings.language;
  if (!STAGE_BY_ID[settings.stage]) settings.stage = 'classic';
  return settings;
}

function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE.settings, JSON.stringify(settings));
  } catch {
    /* private mode */
  }
}

function loadRecord() {
  try {
    return { games: 0, humanWins: 0, wolfWins: 0, ...(JSON.parse(localStorage.getItem(STORAGE.record) || '{}') || {}) };
  } catch {
    return { games: 0, humanWins: 0, wolfWins: 0 };
  }
}

function saveRecord(rec) {
  try {
    localStorage.setItem(STORAGE.record, JSON.stringify(rec));
  } catch {
    /* ignore */
  }
}

/** Free plan never keeps a PRO-only choice. */
function clampSettings(settings, pro) {
  const s = { ...settings };
  if (!pro) {
    if (s.players > MATCH.freePlayers) s.players = MATCH.freePlayers;
    if (s.wolves > 1) s.wolves = 1;
    if (!MATCH.switchCounts.includes(s.switches) || s.switches !== MATCH.defaultSwitches) s.switches = MATCH.defaultSwitches;
    if (s.correct > 3) s.correct = 3;
    if (s.duration === 60 || s.duration > 300) s.duration = MATCH.defaultSeconds;
    if (STAGE_BY_ID[s.stage]?.pro) s.stage = 'classic';
  }
  if (s.correct > s.switches) s.correct = Math.min(3, s.switches);
  return s;
}

/* ------------------------------------------------------------------ */
/* app                                                                 */
/* ------------------------------------------------------------------ */

class App {
  constructor() {
    this.settings = loadSettings();
    this.pro = iap.restoreLocal();
    this.record = loadRecord();
    this.stage = stageById(this.settings.stage);
    this.match = null;
    this.phase = 'boot';
    this.hold = { action: false };
    this.escapeUntil = 0;
    // Build 41: one-shot presses (変身 / 指名) wait as pending input instead of
    // a single-frame flag. On an online guest the input only leaves the phone at
    // 10 Hz, so a one-frame flag was dropped nine times out of ten — the reason
    // a fresh werewolf could press 変身 and nothing happened.
    this.pending = { wolf: false, infect: null, at: 0 };
    this.move = { x: 0, y: 0 };
    this.pointer = null;
    this.countdown = 0;
    this.last = performance.now();
    this.resultTimer = 0;
    this.snapshotAt = 0;
    this.inputAt = 0;
    this.online = null;
    this.spectateIndex = 0;
    this.toastAt = 0;
    this.openingSeen = false;
    this.lastAnnounce = null;

    const canvas = document.getElementById('scene');
    this.view = new View(canvas);
    this.ui = new UI({
      onStart: () => this.startMatch(false),
      onStage: (id) => this.chooseStage(id),
      onSettings: (patch) => this.changeSettings(patch),
      onLanguage: (lang) => this.changeLanguage(lang),
      onBuyPro: () => this.buyPro(),
      onRestore: () => this.restorePro(),
      onReset: () => this.resetSettings(),
      onBriefStart: () => this.beginCountdown(),
      onAgain: () => this.startMatch(false),
      onMenu: () => this.toMenu(),
      onRestart: () => this.startMatch(false),
      onHold: (key, on) => this.setHold(key, on),
      onWolf: () => this.tapWolf(),
      onInfect: () => this.tapInfect(),
      onCamera: () => this.toggleCamera(),
      onFloor: () => this.lookOtherFloor(),
      onSpectate: (dir) => this.spectateStep(dir),
      onStamp: (id) => this.sendStamp(id),
      onSkipOpening: () => this.skipOpening(),
      getRecord: () => this.record,
      getRoom: () => (this.online ? this.online.room : null),
      getOnlineStatus: () => ({ live: Boolean(this.online && this.online.live) }),
      getPlayerName: () => this.playerName(),
      onName: (name) => this.setPlayerName(name),
      onOnlineCreate: () => this.createOnlineRoom(),
      onOnlineJoin: (code) => this.joinOnlineRoom(code),
      onOnlineLeave: () => this.leaveOnline(),
      onOnlineStart: () => this.startOnlineMatch(),
      isOnline: () => Boolean(this.online && this.online.room),
      onExit: () => this.toMenu(),
    });

    this.ui.setSettings(this.settings);
    this.ui.setStage(this.settings.stage);
    this.ui.showMenu();
    this.view.setStage(this.stage);
    this.view.showMenu(this.stage.id);
    this.bindInput();
    this.bindLifecycle();
    this.armAudioUnlock();
    requestAnimationFrame((now) => this.frame(now));
    this.boot();
  }

  playerName() {
    try {
      return localStorage.getItem(STORAGE.playerName) || 'YOU';
    } catch {
      return 'YOU';
    }
  }

  setPlayerName(name) {
    const clean = String(name || '').replace(/[\u0000-\u001f<>]/g, '').slice(0, 16) || 'YOU';
    try {
      localStorage.setItem(STORAGE.playerName, clean);
    } catch {
      /* ignore */
    }
    this.ui.toast(clean, 'good');
  }

  async boot() {
    const status = await iap.status();
    this.pro = status.pro || this.pro;
    this.settings = clampSettings(this.settings, this.pro);
    this.ui.setPro(this.pro, status.priceText);
    this.ui.applyTextSize(this.settings.textSize);
    const cfg = readOnlineConfig();
    const check = checkConfig(cfg);
    this.onlineConfig = check.ok ? cfg : null;
    setTimeout(() => this.ui.showLoading(true), 260);
    // Build 38: the title sequence runs on every launch (3.2 s, tap anywhere to
    // skip). It used to be a once-per-install flag, which is why the recording
    // went from a spinner straight to the home screen.
    this.playOpening();
  }

  playOpening() {
    this.phase = 'opening';
    this.openingSeen = false;
    this.view.startOpening(this.stage);
    this.ui.showOpening();
    this.openingStart = performance.now();
  }

  skipOpening() {
    if (this.phase !== 'opening') return;
    this.phase = 'menu';
    // The stage is already built under the title: rebuilding it here cost a
    // second on a slow GPU, so the menu seemed to ignore a tap.
    this.view.endOpening();
    this.ui.showMenu();
    audio.play('ui');
  }

  /* ---------------------------------------------------------------- */
  /* menu                                                              */
  /* ---------------------------------------------------------------- */

  chooseStage(id) {
    if (STAGE_BY_ID[id].pro && !this.pro) {
      this.ui.openProSheet();
      return;
    }
    this.settings.stage = id;
    this.stage = STAGE_BY_ID[id];
    this.saveAll();
    this.ui.setStage(id);
    this.view.setStage(this.stage);
    this.view.showMenu(id);
    audio.stageId = id;
  }

  changeSettings(patch) {
    this.settings = clampSettings({ ...this.settings, ...patch }, this.pro);
    this.saveAll();
    this.ui.setSettings(this.settings);
    audio.setSound(this.settings.sound);
    audio.setBgm(this.settings.bgm);
    if (patch.stage) this.chooseStage(patch.stage);
  }

  changeLanguage(lang) {
    i18n.set(lang);
    this.settings.language = lang;
    this.saveAll();
    this.ui.setSettings(this.settings);
    document.documentElement.lang = lang;
    // Every in-world sign (switch / stairs / warp / floor) is text too.
    this.view.refreshLabels();
  }

  resetSettings() {
    const lang = this.settings.language;
    this.settings = clampSettings({ ...DEFAULT_SETTINGS, language: lang, stage: 'classic' }, this.pro);
    this.saveAll();
    this.ui.setSettings(this.settings);
    this.ui.closeSheet();
    this.ui.toast(t('common.reset'), 'good');
  }

  saveAll() {
    saveSettings(this.settings);
  }

  async buyPro() {
    const res = await iap.purchase();
    if (res.pro) {
      this.pro = true;
      this.ui.setPro(true, iap.priceText);
      this.ui.toast(t('pro.thanks'), 'good');
      audio.play('win');
    } else if (res.result === 'unsupported') {
      this.ui.toast(t('online.practice'), 'warn');
    }
  }

  async restorePro() {
    const res = await iap.restore();
    if (res.pro) {
      this.pro = true;
      this.ui.setPro(true, iap.priceText);
      this.ui.toast(t('settings.restored'), 'good');
    } else {
      this.ui.toast(t('settings.restoreFail'), 'warn');
    }
  }

  /* ---------------------------------------------------------------- */
  /* match                                                             */
  /* ---------------------------------------------------------------- */

  startMatch(opts = {}) {
    this.escapeUntil = 0;
    this.hold.action = false;
    audio.unlock();
    audio.play('start');
    audio.setSound(this.settings.sound);
    audio.setBgm(this.settings.bgm);
    this.settings = clampSettings(this.settings, this.pro);
    this.stage = stageById(this.settings.stage);
    const seed = typeof opts === 'object' && opts.seed ? opts.seed : undefined;
    this.match = createMatch(this.stage, this.settings, { seed });
    this.match.spectateSeat = null;
    // Build 41: the match owns this kickoff's layout (random stairs, warps,
    // gates, switch spots, the park's maze and rides), so the view, the AI and
    // the rules all read the same stage object.
    this.view.setStage(this.match.stage);
    this.view.buildActors(this.match);
    // Build 39: a match opens with the camera behind the runner and the hall
    // in front of them, not with the spawn wall at their back.
    {
      const p = this.match.actors[0];
      const c = floorCenter(this.match.stage, p.floor);
      this.view.resetMatchCamera(p, 0, CAMERA.pitch, CAMERA.distance, Math.atan2(p.x - c.x, p.z - c.z));
    }
    this.view.mode = 'match';
    this.spectateIndex = 0;
    this.phase = 'brief';
    this.countdown = 0;
    this.resultTimer = 0;
    this.lastCount = null;
    this.lastAnnounce = null;
    this.ui.hideAll();
    this.ui.clearCpuLog();
    this.ui.showHud();
    this.ui.showBrief(this.match.actors[0].role);
    this.ui.updateHud(this.match, { hint: t('brief.ready') });
    audio.startMusic(this.stage.id);
    this.briefAt = performance.now();
    if (this.match.actors[0].role !== 'human') this.ui.toast(t('hud.hintWolf'), 'warn');
  }

  beginCountdown() {
    if (this.phase !== 'brief') return;
    this.phase = 'countdown';
    this.countdown = MATCH.countdownSeconds;
    this.countdownAt = performance.now();
    this.ui.hideBrief();
    this.ui.showCountdown(this.countdown);
    audio.play('ui');
  }

  finishMatch() {
    const m = this.match;
    if (!m || m.phase !== 'result') return;
    this.phase = 'result';
    const playerWon = m.win === (m.actors[0].role === 'human' ? 'human' : 'wolf');
    audio.play(playerWon ? 'win' : 'lose');
    audio.stopMusic();
    this.record.games += 1;
    if (m.win === 'human') this.record.humanWins += 1;
    else this.record.wolfWins += 1;
    saveRecord(this.record);
    this.ui.showResult(m);
    this.ui.hideWinner();
    if (this.online && this.online.role === 'host') this.online.broadcastEnd(m);
  }

  toMenu() {
    audio.stopMusic();
    this.phase = 'menu';
    this.match = null;
    this.ui.closeSheet();
    this.ui.hideAll();
    this.ui.clearCpuLog();
    this.ui.showMenu();
    this.view.endOpening();
    this.view.lookAtOther = null;
    this.view.lastMatch = null;
    this.view.lastGim = null;
    this.view.setStage(this.stage);
    this.view.showMenu(this.stage.id);
    if (this.online && this.online.room) this.leaveOnline();
  }

  /* ---------------------------------------------------------------- */
  /* input                                                             */
  /* ---------------------------------------------------------------- */

  bindInput() {
    const layer = document.getElementById('touchLayer');
    const stick = document.getElementById('stick');
    const stickPtr = { id: null, ox: 0, oy: 0, floating: false };
    const lookPtr = { id: null, x: 0, y: 0, moved: 0 };

    /** Feed the stick from a pointer position, with a dead zone and a ramp. */
    const applyStick = (cx, cy) => {
      const r = CONTROLS.stickRadius * (this.settings.textSize === 'xlarge' ? 1.2 : this.settings.textSize === 'large' ? 1.1 : 1);
      let nx = (cx - stickPtr.ox) / r;
      let ny = (cy - stickPtr.oy) / r;
      let len = Math.hypot(nx, ny);
      if (len > 1) {
        nx /= len;
        ny /= len;
        len = 1;
      }
      this.ui.setStick(nx, ny, true);
      if (len < CONTROLS.deadZone) {
        this.move.x = 0;
        this.move.y = 0;
        return;
      }
      // Ramp out of the dead zone, so the first pixel of a real push is smooth.
      const mag = (len - CONTROLS.deadZone) / (1 - CONTROLS.deadZone);
      const ux = nx / len;
      const uy = ny / len;
      this.move.x = ux * Math.min(1, mag);
      this.move.y = uy * Math.min(1, mag);
    };

    const stickStart = (e, floating) => {
      if (this.phase !== 'play') return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      stickPtr.id = e.pointerId;
      stickPtr.floating = floating;
      if (floating) {
        this.ui.moveStickTo(e.clientX, e.clientY);
        stickPtr.ox = e.clientX;
        stickPtr.oy = e.clientY;
      } else {
        const rect = stick.getBoundingClientRect();
        stickPtr.ox = rect.left + rect.width / 2;
        stickPtr.oy = rect.top + rect.height / 2;
      }
      this.ui.setStick(0, 0, true);
      this.move.x = 0;
      this.move.y = 0;
      e.currentTarget.setPointerCapture?.(e.pointerId);
    };

    const stickMove = (e) => {
      if (stickPtr.id !== e.pointerId) return;
      applyStick(e.clientX, e.clientY);
    };

    const stickEnd = (e) => {
      if (stickPtr.id === null || (e && e.pointerId !== stickPtr.id)) return;
      stickPtr.id = null;
      this.move.x = 0;
      this.move.y = 0;
      this.ui.setStick(0, 0, false);
      if (stickPtr.floating) this.ui.resetStickPosition();
    };

    // The left half starts the walk, the right half turns the head (Build 39).
    const lookStart = (e) => {
      if (this.phase !== 'play') return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (lookPtr.id !== null) return;
      lookPtr.id = e.pointerId;
      lookPtr.x = e.clientX;
      lookPtr.y = e.clientY;
      lookPtr.moved = 0;
      layer.setPointerCapture?.(e.pointerId);
    };
    const lookMove = (e) => {
      if (lookPtr.id !== e.pointerId) return;
      const dx = e.clientX - lookPtr.x;
      const dy = e.clientY - lookPtr.y;
      lookPtr.x = e.clientX;
      lookPtr.y = e.clientY;
      lookPtr.moved += Math.abs(dx) + Math.abs(dy);
      if (lookPtr.moved < CONTROLS.lookSlop) return;
      this.view.orbit(dx, dy);
    };
    const lookEnd = (e) => {
      if (lookPtr.id === null || (e && e.pointerId !== lookPtr.id)) return;
      lookPtr.id = null;
    };

    const onLayerDown = (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const w = window.innerWidth;
      // A thumb on the left walks; the right half is the camera. With the fixed
      // stick the left half is only there for the stick itself, so an empty tap
      // on that side does nothing at all.
      if (e.clientX < w * 0.45) {
        if (this.settings.controls === 'touch') stickStart(e, true);
        return;
      }
      lookStart(e);
    };

    // Always wired: the layer only receives events in touch mode (CSS
    // pointer-events), so switching the setting mid-session just works.
    layer.addEventListener('pointerdown', onLayerDown);
    layer.addEventListener('pointermove', (e) => {
      stickMove(e);
      lookMove(e);
    });
    layer.addEventListener('pointerup', (e) => { stickEnd(e); lookEnd(e); });
    layer.addEventListener('pointercancel', (e) => { stickEnd(e); lookEnd(e); });
    stick.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      stickStart(e, false);
      stick.setPointerCapture?.(e.pointerId);
    });
    stick.addEventListener('pointermove', stickMove);
    stick.addEventListener('pointerup', stickEnd);
    stick.addEventListener('pointercancel', stickEnd);
    window.addEventListener('blur', () => { stickEnd(); lookEnd(); });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { stickEnd(); lookEnd(); }
    });

    const keys = new Set();
    const keyMap = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0] };
    window.addEventListener('keydown', (e) => {
      const k = keyMap[e.key];
      if (k) {
        keys.add(e.key);
        let mx = 0;
        let my = 0;
        for (const key of keys) {
          mx += keyMap[key][0];
          my += keyMap[key][1];
        }
        const len = Math.hypot(mx, my) || 1;
        this.move.x = mx / len;
        this.move.y = my / len;
        this.ui.setStick(this.move.x, this.move.y, true);
      }
      if (e.key === 'q') this.view.orbit(22, 0);
      if (e.key === 'e') this.view.orbit(-22, 0);
    });
    window.addEventListener('keyup', (e) => {
      if (!keyMap[e.key]) return;
      keys.delete(e.key);
      if (!keys.size) {
        this.move.x = 0;
        this.move.y = 0;
        this.ui.setStick(0, 0, false);
      }
    });
  }

  /**
   * Build 39: the stick is screen-relative, so the walk has to be turned by the
   * camera. Screen up always walks into the picture, whatever way the view faces.
   */
  worldMove() {
    const yaw = this.view.camYaw;
    const s = Math.sin(yaw);
    const c = Math.cos(yaw);
    const mx = this.move.x;
    const my = this.move.y;
    return { mx: s * my + c * mx, mz: c * my - s * mx };
  }

  bindLifecycle() {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.last = performance.now();
    });
    window.addEventListener('resize', () => this.view.resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.view.resize(), 250));
    window.addEventListener('pagehide', () => {
      if (this.online && this.online.room) this.leaveOnline();
    });
  }

  /**
   * The first finger or key anywhere — the home screen included — opens the
   * WebAudio session. Passive on purpose: it never touches the gesture, so a
   * tap still belongs to whatever button it landed on.
   */
  armAudioUnlock() {
    const unlock = () => audio.unlock();
    for (const type of ['pointerdown', 'touchstart', 'keydown']) {
      window.addEventListener(type, unlock, { passive: true });
    }
  }

  setHold(key, on) {
    this.hold[key] = on;
    if (on) {
      audio.unlock();
      if (key === 'action' && this.phase === 'play' && this.match && this.ui.nearAction(this.match)?.kind === 'escape') {
        // Buffer a quick tap across render frames and 10 Hz guest input sends.
        this.escapeUntil = performance.now() + 350;
      }
    }
  }

  tapWolf() {
    if (this.phase !== 'play' || !this.match) return;
    const p = this.match.actors[0];
    // The master wolf is a wolf all match: no button, no window to open.
    if (p.role === 'human' || p.role === 'firstWolf') return;
    if (!canTransform(p)) {
      if (p.wolfCooldown > 0) this.ui.toast(t('hud.blocked'), 'warn');
      return;
    }
    this.pending.wolf = true;
    this.pending.at = performance.now();
    audio.play('wolf');
    this.view.shakeCamera(0.3);
  }

  tapInfect() {
    if (this.phase !== 'play' || !this.match) return;
    const p = this.match.actors[0];
    if (p.role !== 'firstWolf') return;
    const target = this.match.actors
      .filter((a) => a.state === 'frozen' && a.role === 'human')
      .filter((a) => a.floor === p.floor)
      .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
    if (!target) {
      this.ui.toast(t('hud.noTarget'), 'warn');
      return;
    }
    this.pending.infect = target.seat;
    this.pending.at = performance.now();
  }

  toggleCamera() {
    // While frozen the CAM button is the way home: back to the player.
    if (this.match && this.match.actors[0].state === 'frozen') {
      this.view.recenterFrozen();
      this.match.spectateSeat = null;
      audio.play('ui');
      return;
    }
    this.settings.camera = this.settings.camera === 'top' ? 'normal' : 'top';
    this.saveAll();
    audio.play('ui');
  }

  /**
   * Build 37: the stick pans the frozen camera. Drawing a stick direction while
   * frozen costs the character nothing (the rules never move a frozen body), so
   * the same finger looks around the rink.
   */
  applyFrozenPan(dt) {
    if (!this.match) return;
    const p = this.match.actors[0];
    if (p.state !== 'frozen') return;
    const w = this.worldMove();
    if (!w.mx && !w.mz) return;
    const speed = FROZEN_CAM.speed * (this.settings.camera === 'top' ? 1.2 : 1);
    // Screen up is away from the camera, whichever way the view faces.
    this.view.panFrozen(w.mx * speed * dt, w.mz * speed * dt);
    if (this.match.spectateSeat !== null) this.match.spectateSeat = null;
  }

  lookOtherFloor() {
    if (!this.match) return;
    const p = this.match.actors[0];
    this.view.lookAtOther = { until: performance.now() + 1800, floor: p.floor === 1 ? 2 : 1 };
    audio.play('ui');
  }

  /** While frozen: ‹ › jump the camera to the next teammate still on the ice. */
  spectateStep(dir) {
    if (!this.match) return;
    const player = this.match.actors[0];
    if (player.state !== 'frozen') return;
    const candidates = this.match.actors.filter((a) => a.seat !== 0 && a.state === 'active');
    if (!candidates.length) return;
    this.spectateIndex = (this.spectateIndex + dir + candidates.length) % candidates.length;
    const target = candidates[this.spectateIndex];
    this.match.spectateSeat = target.seat;
    this.view.setFrozenPan(
      target.x - (player.frozenX ?? player.x),
      target.z - (player.frozenZ ?? player.z),
    );
    audio.play('ui');
  }

  playerInput() {
    if (!this.match) return {};
    const p = this.match.actors[0];
    const w = this.worldMove();
    const input = { mx: w.mx, mz: w.mz };
    // A press stays pending until the rules have actually taken it, so a slow
    // frame or the guest's 10 Hz send can never swallow it.
    const fresh = performance.now() - this.pending.at < 2000;
    if (this.pending.wolf && fresh) input.wolf = true;
    if (this.pending.infect !== null && fresh) input.infect = this.pending.infect;
    if (this.hold.action || performance.now() < this.escapeUntil) {
      const nearFrozen = this.match.actors.some(
        (a) => a.seat !== 0 && a.state === 'frozen' && this.match.actors[0].role === 'human'
          && a.floor === p.floor && Math.hypot(a.x - p.x, a.z - p.z) <= 2.6,
      );
      const nearSwitch = this.match.switches.some(
        (s) => !s.active && !s.triggered && s.floor === p.floor && Math.hypot(s.x - p.x, s.z - p.z) <= 1.9,
      );
      const nearGate = p.role === 'human' && this.match.gates.some(g => g.open && g.floor === p.floor && Math.hypot(g.x - p.x, g.z - p.z) <= 1.8);
      if (nearGate) input.escape = true;
      else if (this.hold.action && nearFrozen) input.rescue = true;
      else if (this.hold.action && nearSwitch) input.useSwitch = true;
      else if (this.hold.action) input.rescue = true;
    }
    return { [p.seat]: input };
  }

  /* ---------------------------------------------------------------- */
  /* loop                                                              */
  /* ---------------------------------------------------------------- */

  frame(now) {
    const raw = (now - this.last) / 1000;
    this.last = now;
    const dt = Math.min(0.05, Math.max(0, raw));

    if (this.phase === 'opening') {
      const done = this.view.updateOpening(dt);
      if (done || now - this.openingStart > 5200) this.skipOpening();
      this.view.render(dt);
      requestAnimationFrame((n) => this.frame(n));
      return;
    }

    if (this.phase === 'menu') {
      this.view.updateMenu(dt);
    } else if (this.phase === 'brief' || this.phase === 'countdown') {
      this.view.updateCamera(this.match, dt, 'normal');
      if (this.phase === 'countdown') {
        const left = this.countdown - (now - this.countdownAt) / 1000;
        const n = Math.ceil(left);
        if (n !== this.lastCount) {
          this.lastCount = n;
          this.ui.showCountdown(n);
          if (n > 0) audio.play('ui');
        }
        if (left <= 0) {
          this.phase = 'play';
          this.ui.showCountdown(0);
          audio.play('start');
        }
      }
    } else if (this.phase === 'play' && this.match) {
      this.step(dt, now);
    } else if (this.phase === 'result') {
      this.match.elapsed += dt;
      this.view.updateCamera(this.match, dt, this.settings.camera);
      this.view.updateActors(this.match, dt);
    }

    if (this.match && (this.phase === 'play' || this.phase === 'result' || this.phase === 'brief')) {
      this.view.lastMatch = this.match;
      this.view.lastGim = gimmickPhase(this.match);
    } else {
      this.view.lastMatch = null;
      this.view.lastGim = null;
    }
    this.view.render(dt);
    this.ui.updateWolfWarnings(this.phase === 'play' ? this.view.visibleWolfWarnings(this.match) : []);
    requestAnimationFrame((n) => this.frame(n));
  }

  step(dt, now) {
    const m = this.match;
    const effectiveDt = m.phase === 'result' ? dt : dt;

    if (this.online && this.online.role === 'guest') {
      this.stepGuest(dt, now);
      return;
    }

    const inputs = this.playerInput();
    if (this.online && this.online.role === 'host') {
      for (const seatInfo of this.online.room.seats) {
        if (seatInfo.seat === 0 || seatInfo.clientId === this.online.clientId) continue;
        const input = this.online.inputs.get(seatInfo.seat);
        inputs[seatInfo.seat] = input ? { ...input } : { remote: true };
      }
    }
    this.applyFrozenPan(effectiveDt);
    stepMatch(m, effectiveDt, inputs, brain);
    this.settlePending();
    this.handleEvents();
    this.announceGimmick();

    if (m.phase === 'result') {
      if (!this.resultTimer) this.resultTimer = now;
      if (now - this.resultTimer > 900) this.finishMatch();
    }

    if (this.online && this.online.role === 'host') {
      if (now - this.snapshotAt > 1000 / ONLINE.snapshotHz) {
        this.snapshotAt = now;
        this.online.sendSnapshot(m);
      }
      this.online.checkGuests(m);
    }

    this.view.updateActors(m, dt);
    this.view.updateCamera(m, dt, this.settings.camera);
    this.updateHud();
    audio.stageId = this.stage.id;
  }

  stepGuest(dt, now) {
    const m = this.match;
    const input = this.playerInput()[0] || {};
    this.applyFrozenPan(dt);
    // Prediction: the local seat moves on the finger.
    const p = m.actors[0];
    if (p.state === 'active' && !p.out) {
      let mx = input.mx || 0;
      let mz = input.mz || 0;
      const len = Math.hypot(mx, mz);
      if (len > 0.08) {
        const nx = mx / Math.max(1, len);
        const nz = mz / Math.max(1, len);
        const next = { x: p.x + nx * ACTOR.speed * dt, z: p.z + nz * ACTOR.speed * dt };
        if (isWalkable(m.stage, p.floor, next.x, p.z, ACTOR.radius)) p.x = next.x;
        if (isWalkable(m.stage, p.floor, p.x, next.z, ACTOR.radius)) p.z = next.z;
        p.moving = true;
        p.yaw = Math.atan2(nx, nz);
      } else {
        p.moving = false;
      }
    }
    interpolateRemotes(m, dt, 0);
    m.elapsed += dt;

    if (now - this.inputAt > 1000 / ONLINE.inputHz) {
      this.inputAt = now;
      this.online.sendInput({ ...input, x: p.x, z: p.z, yaw: p.yaw, floor: p.floor });
    }
    this.online.checkHost(m, now);
    this.settlePending();
    this.handleEvents();
    this.view.updateActors(m, dt);
    this.view.updateCamera(m, dt, this.settings.camera);
    this.updateHud();
  }

  /**
   * Build 41: a pending one-shot press is finished only when the rules have
   * taken it (the body is a wolf, the ice has been named, or the press no
   * longer applies). Until then it rides along with every input frame.
   */
  settlePending() {
    const m = this.match;
    if (!m) return;
    const p = m.actors[0];
    if (this.pending.wolf) {
      if (p.form === 'wolf' || p.wolfTimer > 0 || p.role !== 'werewolf' || p.state !== 'active') {
        this.pending.wolf = false;
      } else if (performance.now() - this.pending.at > 2000) {
        this.pending.wolf = false;
      }
    }
    if (this.pending.infect !== null) {
      if (m.infectionUsed || p.role !== 'firstWolf' || performance.now() - this.pending.at > 2000) {
        this.pending.infect = null;
      }
    }
  }

  updateHud() {
    const m = this.match;
    if (!m) return;
    const p = m.actors[0];
    // Action ring: rescue or switch progress, whichever is running.
    let ratio = 0;
    if (p.rescueHold) ratio = p.rescueHold.t / 1.2;
    else if (p.switchHold) {
      const sw = m.switches[p.switchHold.id];
      ratio = p.switchHold.t / (sw && sw.trap ? 1.6 : 1.6);
    }
    this.ui.setActionProgress(ratio);
    // Build 37: no automatic switch to another character. The camera stays on
    // the frozen player and pans with the stick, so only a manual ‹ › target
    // (or CAM to come home) sets a spectator seat.
    if (p.state !== 'frozen') m.spectateSeat = null;
    this.ui.updateHud(m, { camYaw: this.view.camYaw });
  }

  /**
   * Build 38: every stage event announces itself — a banner, a sound, a buzz.
   * The show is only half of a gimmick; the player has to be told what just
   * happened (the classroom door in particular).
   */
  announceGimmick() {
    const m = this.match;
    const gim = m.lastGimmick;
    if (!gim) return;
    // School doors speak for themselves while they move: one announcement when
    // the chime starts, one when the shutter comes down, one when it lifts.
    if (gim.kind === 'school') {
      const key = gim.shut ? 'school-shut' : gim.chime ? 'school-chime' : 'school-open';
      if (key === this.lastAnnounce) return;
      this.lastAnnounce = key;
      if (key === 'school-chime') {
        this.ui.toast(t('fx.schoolChime', { n: Math.ceil(gim.countdown || 0) }), 'warn');
        audio.play('warning');
      } else if (key === 'school-shut') {
        this.ui.toast(t('fx.schoolDoors', { n: Math.max(1, Math.ceil(gim.countdown || 0)) }), 'bad');
        audio.play('door');
        this.vibrate(90);
        this.view.shakeCamera(0.25);
      }
      return;
    }
    let key = '';
    let text = null;
    let sound = null;
    let kind = 'warn';
    if (gim.kind === 'classic') {
      key = gim.gust ? 'gust' : 'calm';
      if (gim.gust) {
        text = t('fx.gust');
        sound = 'warning';
      }
    } else if (gim.kind === 'aquarium') {
      // The giant manta still announces itself; the school of big fish gets its
      // own notice, naming what is swimming across the view.
      if (gim.school) {
        key = `school-${gim.schoolKind}`;
        text = t(`fx.sea-${gim.schoolKind}`);
        sound = 'warning';
        kind = 'warn';
      } else {
        key = gim.manta ? 'manta' : 'calm';
        if (gim.manta) {
          text = t('fx.manta');
          sound = 'warp';
          kind = 'good';
        }
      }
    } else if (gim.kind === 'park') {
      key = gim.parade ? 'parade' : 'calm';
      if (gim.parade) {
        text = t('fx.parade');
        sound = 'gate';
        kind = 'good';
      }
    } else if (gim.kind === 'lodge') {
      key = gim.whiteoutWarn ? 'whiteout-warn' : gim.whiteout ? 'whiteout' : gim.blizzard ? 'blizzard' : 'calm';
      if (gim.whiteoutWarn) {
        text = t('fx.whiteoutWarn');
        sound = 'warning';
      } else if (gim.whiteout) {
        text = t('fx.whiteout');
        sound = 'warning';
        kind = 'bad';
        this.vibrate(70);
      } else if (gim.blizzard) {
        text = t('fx.blizzard');
        sound = 'warning';
      }
    } else if (gim.kind === 'space') {
      // The journey: flying is fast, space is slow, Earth is the ice as usual.
      key = gim.phaseName || 'calm';
      if (gim.flight) {
        text = t('fx.spaceFlight');
        sound = 'pad';
        kind = 'good';
      } else if (gim.space) {
        text = t('fx.spaceSlow');
        sound = 'warning';
      } else if (gim.earth) {
        text = t('fx.spaceEarth');
        sound = 'door';
        kind = 'good';
      }
    }
    const announceKey = `${gim.kind}:${key}`;
    if (announceKey === this.lastAnnounce) return;
    this.lastAnnounce = announceKey;
    if (text) this.ui.toast(text, kind);
    if (sound) audio.play(sound);
  }

  handleEvents() {
    const m = this.match;
    const nameOf = (seat) => {
      const actor = m.actors.find((a) => a.seat === seat);
      return actor ? (actor.displayName || actor.name) : '?';
    };
    for (const ev of m.events.splice(0)) {
      switch (ev.type) {
        case 'freeze': {
          const victim = m.actors.find((a) => a.seat === ev.seat);
          audio.play('freeze');
          if (victim) {
            this.view.effects.freeze({ x: victim.x, y: victim.floor === 2 ? 5.5 : 0, z: victim.z });
            this.view.shakeCamera(0.18);
          }
          if (ev.seat === 0) {
            this.ui.toast(t('hud.freezeBy', { name: nameOf(ev.by) }), 'bad');
            this.vibrate(120);
          } else if (ev.by === 0) {
            this.ui.toast(t('hud.frozeOther'), 'good');
          } else {
            this.ui.cpuLog(t('log.freeze', { by: nameOf(ev.by), name: nameOf(ev.seat) }), 'bad');
          }
          break;
        }
        case 'rescue':
          audio.play('rescue');
          if (ev.by === 0) this.ui.toast(t('hud.rescued'), 'good');
          else if (ev.seat === 0) this.ui.toast(t('hud.thawed'), 'good');
          else this.ui.cpuLog(t('log.rescue', { by: nameOf(ev.by), name: nameOf(ev.seat) }), 'good');
          break;
        case 'trap':
          audio.play('trap');
          this.view.shakeCamera(0.5);
          if (ev.seat === 0) this.ui.toast(t('hud.trapIce'), 'bad');
          else this.ui.cpuLog(t('log.trap', { name: nameOf(ev.seat) }), 'bad');
          break;
        case 'switchOn':
          audio.play('switch');
          if (ev.seat === 0) this.ui.toast(t('hud.switchOn', { n: ev.on, t: ev.total }), 'good');
          else this.ui.cpuLog(t('log.switchOn', { name: nameOf(ev.seat), n: ev.on, t: ev.total }), 'good');
          break;
        case 'switchMiss':
          audio.play('miss');
          if (ev.seat === 0) this.ui.toast(t('hud.switchMiss'), 'warn');
          else this.ui.cpuLog(t('log.switchMiss', { name: nameOf(ev.seat) }), 'warn');
          break;
        case 'trapSwitch':
          audio.play('trap');
          if (ev.seat === 0) this.ui.toast(t('hud.switchTrap'), 'bad');
          else this.ui.cpuLog(t('log.switchTrap', { name: nameOf(ev.seat) }), 'bad');
          break;
        case 'gateOpen': {
          audio.play('gate');
          const gate = m.gates.find((g) => g.id === ev.gate);
          if (gate) this.view.effects.gate({ x: gate.x, y: gate.floor === 2 ? 5.5 : 0, z: gate.z });
          // No actor owns this one: a gate opening is news for everybody, so it
          // keeps the centre of the screen.
          this.ui.toast(t('hud.gateOpened', { f: ev.floor }), 'good');
          break;
        }
        case 'wolf-on':
          audio.play('wolf');
          if (ev.seat === 0) {
            this.ui.toast(t('hud.wolfOn'), 'warn');
            this.vibrate(40);
          } else {
            this.ui.cpuLog(t('log.wolfOn', { name: nameOf(ev.seat) }), 'warn');
          }
          break;
        case 'wolf-off':
          if (ev.seat === 0) this.ui.toast(t('hud.wolfOff'));
          else this.ui.cpuLog(t('log.wolfOff', { name: nameOf(ev.seat) }));
          break;
        case 'infect':
          audio.play('switch');
          if (ev.by === 0) this.ui.toast(t('hud.infect'), 'warn');
          else this.ui.cpuLog(t('log.infect', { name: nameOf(ev.by) }), 'warn');
          break;
        case 'stairs':
          audio.play('stairs');
          break;
        case 'warp':
          audio.play('warp');
          break;
        case 'ride':
          audio.play(ev.kind === 'coaster' ? 'warp' : 'pad');
          this.view.shakeCamera(ev.kind === 'coaster' ? 0.35 : 0.15);
          if (ev.seat === 0) {
            this.ui.toast(t(ev.kind === 'coaster' ? 'fx.coaster' : 'fx.ferris', { n: Math.round(ev.seconds || 0) }), 'good');
          }
          break;
        case 'rideEnd':
          if (ev.seat === 0) this.ui.toast(t('fx.rideEnd'));
          break;
        case 'speedPad':
          audio.play('pad');
          break;
        case 'result':
          break;
        default:
          break;
      }
      if (this.online && this.online.role === 'host') this.online.broadcastEvent(ev);
    }
  }

  vibrate(ms) {
    if (!this.settings.vibration) return;
    try {
      navigator.vibrate?.(ms);
    } catch {
      /* not supported */
    }
  }

  /* ---------------------------------------------------------------- */
  /* online                                                            */
  /* ---------------------------------------------------------------- */

  async createOnlineRoom() {
    if (!this.pro) {
      this.ui.openProSheet();
      return;
    }
    const cfg = this.onlineConfig;
    if (!cfg) {
      this.ui.toast(t('online.notConfigured'), 'warn');
      this.ui.openOnlineSheet();
      return;
    }
    const code = makeRoomCode();
    this.online = new OnlineSession(this, { cfg, code, host: true });
    await this.online.connect();
    this.ui.toast(code, 'good');
    this.ui.refreshOnline();
  }

  async joinOnlineRoom(codeInput) {
    const code = normalizeCode(codeInput);
    if (!validCode(code)) {
      this.ui.toast(t('online.needCode'), 'warn');
      return;
    }
    const cfg = this.onlineConfig;
    if (!cfg) {
      this.ui.toast(t('online.notConfigured'), 'warn');
      return;
    }
    this.online = new OnlineSession(this, { cfg, code, host: false });
    const ok = await this.online.connect();
    if (!ok) {
      this.ui.toast(t('online.joinFail'), 'bad');
      this.online = null;
    }
    this.ui.refreshOnline();
  }

  leaveOnline() {
    if (this.online) this.online.leave();
    this.online = null;
    this.ui.refreshOnline();
  }

  startOnlineMatch() {
    if (!this.online) return;
    if (this.online.role === 'host') {
      const payload = this.online.startPayload(this.stage.id, this.settings);
      this.online.broadcast('start', payload);
      this.startMatch({ seed: payload.seed });
      this.online.attachHost(this.match);
    }
  }

  sendStamp(id) {
    if (!this.online || !this.online.room) {
      this.ui.showStamp(stampText(id, this.settings.language), '');
      return;
    }
    if (!this.online.sendStamp(id)) {
      this.ui.toast(t('online.stampCooldown'), 'warn');
    }
  }
}

/* ------------------------------------------------------------------ */
/* online session                                                      */
/* ------------------------------------------------------------------ */

class OnlineSession {
  constructor(app, { cfg, code, host }) {
    this.app = app;
    this.cfg = cfg;
    this.code = normalizeCode(code);
    this.role = host ? 'host' : 'guest';
    this.clientId = this.makeId();
    this.room = {
      code: this.code,
      isHost: host,
      seats: [{ seat: 0, clientId: this.clientId, name: app.playerName(), host: true }],
    };
    this.live = true;
    this.inputs = new Map();
    this.lastSnapshot = 0;
    this.lastStamp = 0;
    this.stampCount = 0;
    this.transport = null;
    this.hostId = host ? this.clientId : null;
    this.roomSentAt = 0;
    this.collected = new Map([[this.clientId, { clientId: this.clientId, name: app.playerName(), joinedAt: 0 }]]);
  }

  makeId() {
    const bytes = new Uint8Array(8);
    (window.crypto || {}).getRandomValues?.(bytes);
    return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('') || `c${Date.now()}`;
  }

  async connect() {
    this.transport = new RealtimeTransport({
      url: this.cfg.url,
      key: this.cfg.key,
      code: this.code,
      clientId: this.clientId,
      onMessage: (msg) => this.onMessage(msg),
      onOpen: () => this.onOpen(),
      onClose: () => {
        if (this.app.phase === 'play') {
          this.app.ui.toast(t('online.hostLost'), 'bad');
          this.app.toMenu();
        }
      },
    });
    try {
      await this.transport.connect();
      return true;
    } catch {
      this.live = false;
      return false;
    }
  }

  onOpen() {
    this.transport.track({ name: this.app.playerName(), seat: this.room.seats[0].seat });
    if (this.role === 'host') this.sendRoom();
  }

  onMessage(msg) {
    const payload = msg.payload || {};
    if (msg.event === 'presence_state' || msg.event === 'presence_diff') {
      this.collectPresence(payload);
      return;
    }
    if (msg.event === 'broadcast' && payload.event) {
      this.onBroadcast(payload.event, payload.payload || {});
    }
  }

  collectPresence(payload) {
    if (payload.joins) {
      for (const [id, entry] of Object.entries(payload.joins)) {
        const meta = (entry.metas && entry.metas[0]) || {};
        this.collected.set(id, { clientId: id, name: meta.name || 'P', joinedAt: Date.now() });
      }
    }
    if (payload.leaves) {
      for (const id of Object.keys(payload.leaves)) this.collected.delete(id);
    }
    if (payload.presences && Object.keys(payload.presences).length) {
      for (const [id, entry] of Object.entries(payload.presences)) {
        const meta = (entry.metas && entry.metas[0]) || {};
        if (!this.collected.has(id)) this.collected.set(id, { clientId: id, name: meta.name || 'P', joinedAt: Date.now() });
      }
    }
    const entries = [...this.collected.values()];
    const hostId = this.hostId || entries[0]?.clientId;
    const seats = entries
      .sort((a, b) => (a.clientId === hostId ? -1 : b.clientId === hostId ? 1 : a.joinedAt - b.joinedAt))
      .slice(0, ONLINE.maxPlayers)
      .map((e, i) => ({ seat: i, clientId: e.clientId, name: e.name, host: e.clientId === hostId }));
    this.room.seats = seats;
    this.room.isHost = this.role === 'host' || hostId === this.clientId;
    if (this.room.isHost && this.role === 'guest') {
      // Host takeover: keep the room alive rather than freezing everyone.
      this.role = 'host';
    }
    if (this.role === 'host') this.sendRoom();
    this.app.ui.refreshOnline();
  }

  sendRoom() {
    if (!this.role || this.role !== 'host') return;
    const now = performance.now();
    if (now - this.roomSentAt < 500) return;
    this.roomSentAt = now;
    this.transport.broadcast('room', {
      code: this.code,
      seats: this.room.seats,
      stageId: this.app.stage.id,
      settings: this.app.settings,
    });
  }

  onBroadcast(event, payload) {
    switch (event) {
      case 'room':
        if (this.role !== 'guest') return;
        if (payload.code && payload.code !== this.code) return;
        this.room.seats = payload.seats || this.room.seats;
        this.room.isHost = false;
        this.hostId = (payload.seats?.find((s) => s.host) || {}).clientId || this.hostId;
        this.app.ui.refreshOnline();
        break;
      case 'start':
        if (this.role !== 'guest') return;
        this.applyStart(payload);
        break;
      case 'input':
        if (this.role !== 'host') return;
        this.inputs.set(payload.seat, payload.input);
        break;
      case 'snapshot':
        if (this.role !== 'guest' || !this.app.match) return;
        this.lastSnapshot = performance.now();
        applySnapshot(this.app.match, payload, { localSeat: 0 });
        if (payload.win) this.app.match.phase = 'result';
        break;
      case 'stamp':
        if (payload.stampId) {
          this.app.ui.showStamp(stampText(payload.stampId, this.app.settings.language), payload.sender || '');
          audio.play('stamp');
        }
        break;
      case 'event':
        if (this.role !== 'guest' || !this.app.match) return;
        if (payload.ev) this.app.match.events.push(payload.ev);
        break;
      case 'end':
        if (this.role === 'guest') {
          this.app.ui.toast(t('online.hostLost'), 'bad');
          this.app.toMenu();
        }
        break;
      default:
        break;
    }
  }

  sendInput(input) {
    if (!this.role || !this.transport) return;
    if (this.role === 'host') return;
    this.transport.broadcast('input', { seat: 0, input });
  }

  sendSnapshot(match) {
    if (this.role !== 'host') return;
    this.transport.broadcast('snapshot', snapshotOf(match));
  }

  broadcast(event, payload) {
    this.transport?.broadcast(event, payload);
  }

  broadcastEvent(ev) {
    // Guests do not run the rules, so the host relays each event for their
    // notices (centre for their own seat, upper-left for everyone else's).
    if (this.role !== 'host') return;
    this.transport?.broadcast('event', { ev });
  }

  broadcastEnd(match) {
    this.broadcast('end', { win: match.win });
  }

  sendStamp(id) {
    const now = performance.now();
    if (now - this.lastStamp < ONLINE.stampCooldownMs || this.stampCount > ONLINE.stampBudget) return false;
    this.lastStamp = now;
    this.stampCount += 1;
    this.broadcast('stamp', { stampId: id, sender: this.app.playerName() });
    this.app.ui.showStamp(stampText(id, this.app.settings.language), this.app.playerName());
    audio.play('stamp');
    return true;
  }

  startPayload(stageId, settings) {
    const seed = (Math.floor(Math.random() * 0xffffff) ^ Date.now()) >>> 0;
    return {
      stageId,
      playerCount: settings.players,
      wolfCount: settings.wolves,
      switchCount: settings.switches,
      correct: settings.correct,
      matchSeconds: settings.duration,
      escape: settings.escape,
      trap: settings.trap,
      seed,
      roster: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((seat) => ({ seat })),
      startAt: Date.now(),
    };
  }

  applyStart(payload) {
    const stage = stageById(payload.stageId);
    if (stage.pro && !this.app.pro) {
      this.app.ui.toast(t('online.proStage'), 'warn');
      this.app.toMenu();
      return;
    }
    this.app.settings = {
      ...this.app.settings,
      players: payload.playerCount,
      wolves: payload.wolfCount,
      switches: payload.switchCount,
      correct: payload.correct,
      duration: payload.matchSeconds,
      escape: payload.escape,
      trap: payload.trap,
    };
    this.app.stage = stage;
    this.app.startMatch({ seed: payload.seed });
    this.role = 'guest';
    this.lastSnapshot = performance.now();
  }

  attachHost(match) {
    this.role = 'host';
    this.hostId = this.clientId;
    this.match = match;
  }

  checkGuests(match) {
    const now = performance.now();
    void now;
    // A guest whose input stack is stale is simply not moving; nothing to do.
    void match;
  }

  checkHost(match, now) {
    if (this.role !== 'guest') return;
    const age = (now - this.lastSnapshot) / 1000;
    const state = hostCheck({ hostSeatAlive: true, lastSnapshotAge: age, secondsLeft: 12, hasNextSeat: false });
    if (state === 'end' || age > 12) {
      if (!this.ended) {
        this.ended = true;
        this.app.ui.toast(t('online.hostLost'), 'bad');
        this.app.toMenu();
      }
    }
  }

  leave() {
    this.transport?.close();
    this.transport = null;
    this.app.ui.refreshOnline();
  }
}

/* ------------------------------------------------------------------ */

window.addEventListener('DOMContentLoaded', () => {
  window.iceWolf = new App();
});
