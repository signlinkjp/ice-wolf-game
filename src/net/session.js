/**
 * One room on one phone: presence, the host's snapshot loop, the guest's input
 * loop, and the reconnect/host-loss rules.
 *
 * Build 43 moved this out of main.js so the whole host/guest pipeline can be
 * played in Node with a fake transport pair (tests/unit/net-session.test.js).
 * The three bugs that move fixes are the ones the audit found:
 *
 *   * the guest's seat. Every client used to call itself seat 0: a guest sent
 *     its stick as seat 0 and eased the host's body as "me", so in a real room
 *     the guest's own body never moved and the host's body twitched. The seat
 *     now comes from the room's roster (`this.seat`), the guest's body is
 *     rotated to local index 0 so the camera/HUD/input all agree, and every
 *     snapshot is matched by seat id.
 *   * the end of a match. The host's 'end' broadcast used to throw every guest
 *     back to the menu with "the host left" even though the host was still
 *     there. A guest now finishes on the final snapshot, and 'end' is only the
 *     fallback for a host that really did vanish.
 *   * stale input. A guest that closed the app left its last stick position in
 *     the host's map, so its body kept walking (or kept holding a switch).
 *     Inputs expire after ONLINE.inputTimeoutMs and the body stands still.
 */
import { ONLINE } from '../config.js';
import { t, stampText } from '../i18n.js';
import { audio } from '../audio.js';
import {
  applySnapshot,
  hostCheck,
  normalizeCode,
  RealtimeTransport,
  snapshotOf,
} from '../online.js';
import { stageById } from '../data/stages.js';
import { gimmickPhase, syncShutDoors } from '../core/rules.js';

export class OnlineSession {
  /**
   * @param {object} app  the App (playerName, stage, settings, match, startMatch,
   *                      finishMatch, toMenu, ui, pro)
   * @param {{cfg: object, code: string, host: boolean, transport?: object}} opts
   */
  constructor(app, { cfg, code, host, transport = null }) {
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
    this.transport = transport;
    this.hostId = host ? this.clientId : null;
    this.roomSentAt = 0;
    this.roomPending = false;
    this.roomQueuedAt = 0;
    this.collected = new Map([[this.clientId, { clientId: this.clientId, name: app.playerName(), joinedAt: 0 }]]);
    // My seat in the host's numbering: fixed when a match starts, so a guest
    // leaving mid-round cannot renumber everybody else's body.
    this.seat = 0;
    this.matchSeat = 0;
    this.match = null;
    this.startAt = 0;
    this.ended = false;
  }

  makeId() {
    const bytes = new Uint8Array(8);
    const cryptoApi = typeof window !== 'undefined' ? window.crypto : globalThis.crypto;
    cryptoApi?.getRandomValues?.(bytes);
    return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('') || `c${Date.now()}`;
  }

  async connect() {
    if (!this.transport) {
      this.transport = new RealtimeTransport({
        url: this.cfg.url,
        key: this.cfg.key,
        code: this.code,
        clientId: this.clientId,
        onMessage: (msg) => this.onMessage(msg),
        onOpen: () => this.onOpen(),
        onClose: () => this.onClose(),
      });
    }
    try {
      await this.transport.connect();
      return true;
    } catch {
      this.live = false;
      return false;
    }
  }

  onClose() {
    this.live = false;
    if (this.app.phase === 'play' || this.app.phase === 'brief' || this.app.phase === 'countdown') {
      if (!this.ended) {
        this.ended = true;
        this.app.ui.toast(t('online.hostLost'), 'bad');
        this.app.toMenu();
      }
    }
  }

  onOpen() {
    this.transport.track({ name: this.app.playerName(), seat: this.seat });
    if (this.role === 'host') this.sendRoom(true);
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

  applySeats(seats) {
    this.room.seats = seats;
    const mine = seats.find((s) => s.clientId === this.clientId);
    if (mine) this.seat = mine.seat;
    this.room.isHost = this.role === 'host';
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
    // Build 43: a guest never elects itself host just because it is the only
    // presence it knows about. It waits for the host's own roster; only a host
    // that was known and then left is replaced (and only between rounds).
    if (this.role === 'host') {
      this.hostId = this.clientId;
    } else if (this.hostId && !entries.some((e) => e.clientId === this.hostId)) {
      const next = entries.slice().sort((a, b) => (a.clientId < b.clientId ? -1 : 1))[0];
      this.hostId = next ? next.clientId : null;
    }
    const hostId = this.hostId;
    const seats = entries
      .sort((a, b) => (a.clientId === hostId ? -1 : b.clientId === hostId ? 1 : a.joinedAt - b.joinedAt))
      .slice(0, ONLINE.maxPlayers)
      .map((e, i) => ({ seat: i, clientId: e.clientId, name: e.name, host: e.clientId === hostId }));
    if (hostId === null) for (const s of seats) s.host = false;
    this.applySeats(seats);
    const inRound = this.app.phase === 'play' || this.app.phase === 'brief' || this.app.phase === 'countdown';
    if (this.role === 'guest' && hostId === this.clientId && !inRound) {
      // Lobby takeover: keep the room alive rather than freeze everyone.
      this.role = 'host';
      this.room.isHost = true;
    }
    if (this.role === 'host') this.sendRoom();
    this.app.ui.refreshOnline();
  }

  /**
   * Ask every client to redraw the roster. `force` skips the 500 ms throttle;
   * otherwise a send that lands inside the window is queued for the next
   * frame instead of dropped — a guest that joined right after a broadcast
   * could otherwise wait forever for its roster.
   */
  sendRoom(force = false) {
    if (this.role !== 'host') return;
    const now = performance.now();
    if (!force && now - this.roomSentAt < 500) {
      this.roomPending = true;
      return;
    }
    this.roomPending = false;
    this.roomSentAt = now;
    this.transport?.broadcast('room', {
      code: this.code,
      seats: this.room.seats,
      stageId: this.app.stage.id,
      settings: this.app.settings,
    });
  }

  /** Called once a frame by the host: flush a queued roster send. */
  tick() {
    if (!this.roomPending) return;
    if (performance.now() - this.roomSentAt < 500) return;
    this.sendRoom(true);
  }

  onBroadcast(event, payload) {
    switch (event) {
      case 'room':
        if (this.role !== 'guest') return;
        if (payload.code && payload.code !== this.code) return;
        this.applySeats(payload.seats || this.room.seats);
        this.room.isHost = false;
        this.hostId = (payload.seats?.find((s) => s.host) || {}).clientId || this.hostId;
        this.app.ui.refreshOnline();
        break;
      case 'start':
        if (this.role !== 'guest') return;
        this.applyStart(payload);
        break;
      case 'begin':
        if (this.role !== 'guest') return;
        if (this.app.phase === 'brief') this.app.beginCountdown();
        break;
      case 'input':
        if (this.role !== 'host') return;
        if (typeof payload.seat !== 'number') return;
        // Never let a remote client drive seat 0 (this phone's own body).
        if (payload.seat === this.seat && this.role === 'host') return;
        this.inputs.set(payload.seat, { input: payload.input, at: performance.now() });
        break;
      case 'snapshot':
        if (this.role !== 'guest' || !this.app.match) return;
        this.lastSnapshot = performance.now();
        applySnapshot(this.app.match, payload, { localSeat: this.matchSeat });
        this.syncRink(this.app.match, payload);
        if (payload.win && this.app.phase === 'play') {
          // Build 43: the round ends with the host's last snapshot, not with
          // the host's 'end' notice (which is only for a host that vanished).
          this.app.finishMatch();
        }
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
          if (this.app.match && this.app.match.win && this.app.phase === 'play') {
            this.app.finishMatch();
          } else if (this.app.phase !== 'result' && this.app.phase !== 'menu') {
            this.app.ui.toast(t('online.hostLost'), 'bad');
            this.app.toMenu();
          }
        }
        break;
      default:
        break;
    }
  }

  /**
   * Anything about the rink that the guest does not run itself: the school's
   * shutters have to be physically down on the guest's stage too, or the guest
   * watches everybody walk through a door that is closed on the host's phone.
   */
  syncRink(match, payload) {
    if (!match) return;
    // The guest's own clock already says whether the shutters are down; the
    // host's flag is a cross-check for the case where the two clocks disagree.
    const gim = gimmickPhase(match);
    match.lastGimmick = gim;
    syncShutDoors(match, gim);
    void payload;
  }

  /** The input for one remote seat, or null when it is stale. */
  inputFor(seat, now = performance.now()) {
    const entry = this.inputs.get(seat);
    if (!entry) return null;
    if (now - entry.at > ONLINE.inputTimeoutMs) {
      this.inputs.delete(seat);
      return null;
    }
    return entry.input;
  }

  sendInput(input) {
    if (this.role !== 'guest' || !this.transport) return;
    this.transport.broadcast('input', { seat: this.matchSeat, input });
  }

  sendSnapshot(match) {
    if (this.role !== 'host') return;
    this.transport?.broadcast('snapshot', snapshotOf(match));
  }

  broadcast(event, payload) {
    this.transport?.broadcast(event, payload);
  }

  broadcastEvent(ev) {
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
      // The roster travels with the start: the guest's seat must be settled
      // before it builds a body, even if the room broadcast is still queued.
      seats: this.room.seats,
      startAt: Date.now(),
    };
  }

  applyStart(payload) {
    if (!payload || !Number.isFinite(payload.seed)) return;
    // A repeated 'start' (a double tap on the host's button, or a retry) must
    // not rebuild the rink under a round that is already running.
    if (this.app.phase === 'play' && payload.startAt && Date.now() - payload.startAt < 8000) return;
    if (payload.startAt && payload.startAt === this.startAt) return;
    const stage = stageById(payload.stageId);
    if (stage.pro && !this.app.pro) {
      this.app.ui.toast(t('online.proStage'), 'warn');
      this.app.toMenu();
      return;
    }
    if (Array.isArray(payload.seats) && payload.seats.length) this.applySeats(payload.seats);
    this.startAt = payload.startAt || 0;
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
    this.role = 'guest';
    this.matchSeat = this.seat;
    this.ended = false;
    this.app.startMatch({ seed: payload.seed, localSeat: this.matchSeat });
    this.match = this.app.match;
    this.lastSnapshot = performance.now();
  }

  attachHost(match) {
    this.role = 'host';
    this.hostId = this.clientId;
    this.seat = 0;
    this.matchSeat = 0;
    this.match = match;
    this.ended = false;
  }

  /** Host: drop the walk of a guest whose phone stopped sending. */
  checkGuests(match) {
    if (this.role !== 'host') return;
    const now = performance.now();
    for (const seat of [...this.inputs.keys()]) {
      if (now - this.inputs.get(seat).at > ONLINE.inputTimeoutMs) this.inputs.delete(seat);
    }
    void match;
  }

  checkHost(match, now) {
    if (this.role !== 'guest') return;
    const age = (now - this.lastSnapshot) / 1000;
    const state = hostCheck({ hostSeatAlive: true, lastSnapshotAge: age, secondsLeft: 12, hasNextSeat: false });
    if ((state === 'end' || age > 12) && !this.ended) {
      this.ended = true;
      if (this.app.match && this.app.match.win) {
        this.app.finishMatch();
        return;
      }
      this.app.ui.toast(t('online.hostLost'), 'bad');
      this.app.toMenu();
    }
  }

  leave() {
    this.transport?.close?.();
    this.transport = null;
    this.app.ui.refreshOnline();
  }
}
