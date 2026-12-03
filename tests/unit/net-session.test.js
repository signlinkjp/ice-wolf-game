/**
 * Build 43: the host/guest pipeline, played for real.
 *
 * Two OnlineSessions share one in-memory hub (a fake Realtime channel) and play
 * a whole round with the real rules on the host and the real snapshot path on
 * the guest. Each test names the failure it locks down:
 *
 *   * the guest's body is the guest's, at the seat the host gave it;
 *   * a guest's stick actually moves that body;
 *   * a closed app stops walking (stale input expires);
 *   * a double tap on start does not rebuild the rink;
 *   * the round ends on the host's last snapshot, not on "host left";
 *   * a roster broadcast that lands inside the throttle is queued, not lost;
 *   * the school's shutters are down on the guest's rink too;
 *   * every one of the six stages keeps the two phones on the same ice.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { OnlineSession } from '../../src/net/session.js';
import { ONLINE } from '../../src/config.js';
import { stageById, STAGES } from '../../src/data/stages.js';
import { createMatch, stepMatch, gimmickPhase, syncShutDoors } from '../../src/core/rules.js';
import { applySnapshot, snapshotOf } from '../../src/online.js';

/* ------------------------------------------------------------------ */
/* a fake Supabase Realtime channel                                    */
/* ------------------------------------------------------------------ */

class Hub {
  constructor() {
    this.members = new Map();
    this.stamp = 0;
  }

  join(clientId, transport, name) {
    this.members.set(clientId, { transport, name, joinedAt: ++this.stamp });
    const joins = {};
    for (const [id, m] of this.members) joins[id] = { metas: [{ name: m.name }] };
    for (const [id, m] of this.members) {
      m.transport.onMessage({ event: 'presence_state', payload: { presences: joins } });
      void id;
    }
  }

  leave(clientId) {
    this.members.delete(clientId);
    const leaves = { [clientId]: {} };
    for (const [, m] of this.members) m.transport.onMessage({ event: 'presence_diff', payload: { joins: {}, leaves } });
  }

  broadcast(from, event, payload) {
    for (const [id, m] of this.members) {
      if (id === from) continue;
      m.transport.onMessage({ event: 'broadcast', payload: { event, payload } });
    }
  }
}

class FakeTransport {
  constructor(hub, clientId, name) {
    this.hub = hub;
    this.clientId = clientId;
    this.name = name;
    this.sent = [];
  }

  async connect() {
    this.hub.join(this.clientId, this, this.name);
    return true;
  }

  onMessage(msg) {
    if (this.listener) this.listener(msg);
  }

  track() { /* presence is the hub's own list */ }

  untrack() { /* no-op */ }

  broadcast(event, payload) {
    this.sent.push({ event, payload });
    this.hub.broadcast(this.clientId, event, payload);
    return true;
  }

  close() { this.hub.leave(this.clientId); }
}

function makeApp(name) {
  const app = {
    name,
    phase: 'menu',
    pro: true,
    settings: { players: 7, wolves: 1, switches: 5, correct: 3, duration: 180, escape: true, trap: 'auto', language: 'ja' },
    stage: stageById('classic'),
    match: null,
    events: [],
    ui: {
      toasts: [],
      stamps: [],
      toast(text, kind) { this.toasts.push({ text, kind }); },
      showStamp(text, from) { this.stamps.push({ text, from }); },
      refreshOnline() {},
    },
    playerName() { return name; },
    startMatch(opts = {}) {
      this.match = createMatch(this.stage, this.settings, { seed: opts.seed });
      if (typeof opts.localSeat === 'number' && opts.localSeat > 0) {
        const i = this.match.actors.findIndex((a) => a.seat === opts.localSeat);
        if (i > 0) this.match.actors = [...this.match.actors.slice(i), ...this.match.actors.slice(0, i)];
      }
      this.phase = 'brief';
    },
    beginCountdown() { this.phase = 'play'; },
    finishMatch() {
      if (!this.match || this.match.phase !== 'result') return;
      this.phase = 'result';
      this.events.push('result');
    },
    toMenu() { this.phase = 'menu'; this.events.push('menu'); },
  };
  return app;
}

function room(hostName = 'HOST', guestName = 'GUEST') {
  const hub = new Hub();
  const hostApp = makeApp(hostName);
  const guestApp = makeApp(guestName);
  const host = new OnlineSession(hostApp, {
    cfg: { url: 'https://x.supabase.co', key: 'k'.repeat(30) },
    code: 'ABCDEF',
    host: true,
    transport: new FakeTransport(hub, 'host-client', hostName),
  });
  const guest = new OnlineSession(guestApp, {
    cfg: { url: 'https://x.supabase.co', key: 'k'.repeat(30) },
    code: 'ABCDEF',
    host: false,
    transport: new FakeTransport(hub, 'guest-client', guestName),
  });
  // RealtimeTransport carries the session's own clientId as the presence key.
  host.transport.clientId = host.clientId;
  guest.transport.clientId = guest.clientId;
  host.transport.listener = (msg) => host.onMessage(msg);
  guest.transport.listener = (msg) => guest.onMessage(msg);
  return { hub, host, guest, hostApp, guestApp };
}

const SEED = 406193;

/** A round the way main.js starts it: broadcast, host match, guest match. */
function startRound(r, stageId = 'classic') {
  const { host, guest, hostApp } = r;
  const payload = { ...host.startPayload(stageId, hostApp.settings), seed: SEED };
  hostApp.stage = stageById(stageId);
  host.broadcast('start', payload);
  hostApp.startMatch({ seed: payload.seed });
  host.attachHost(hostApp.match);
  return payload;
}

/** The host's own step, with the guest's live input, as main.js does it. */
function hostTick(host, hostApp, dt, hostInput = {}) {
  const m = hostApp.match;
  const inputs = { 0: hostInput };
  for (const seatInfo of host.room.seats) {
    if (seatInfo.seat === 0 || seatInfo.clientId === host.clientId) continue;
    const input = host.inputFor(seatInfo.seat);
    inputs[seatInfo.seat] = input ? { ...input } : { remote: true };
  }
  stepMatch(m, dt, inputs, null);
  return m;
}

async function connectedRoom() {
  const r = room();
  await r.host.connect();
  await r.guest.connect();
  // The host publishes the roster as soon as presence changes (main.js queues
  // it and flushes it on the next frame).
  r.host.sendRoom(true);
  r.host.tick();
  return r;
}

/* ------------------------------------------------------------------ */
/* tests                                                               */
/* ------------------------------------------------------------------ */

test('presence gives the guest seat 1 and the host keeps seat 0', async () => {
  const { host, guest } = await connectedRoom();
  assert.deepEqual(host.room.seats.map((s) => s.seat), [0, 1]);
  assert.equal(host.room.seats[0].clientId, host.clientId);
  assert.equal(host.room.seats[1].clientId, guest.clientId);
  assert.deepEqual(guest.room.seats.map((s) => s.seat), [0, 1]);
  assert.equal(guest.room.seats[1].clientId, guest.clientId);
  assert.equal(guest.seat, 1, 'the guest knows which seat it holds');
  assert.equal(guest.role, 'guest', 'a guest never elects itself host');
});

test('a guest moves its own body, not the host\'s', async () => {
  const { host, guest, hostApp, guestApp } = await connectedRoom();
  const payload = startRound({ host, guest, hostApp, guestApp });

  assert.equal(guestApp.match.actors[0].seat, 1, 'the guest plays seat 1');
  assert.equal(hostApp.match.actors[0].seat, 0);

  const hostSeat0 = hostApp.match.actors[0];
  const start = { x: hostSeat0.x, z: hostSeat0.z };
  const guestBody = guestApp.match.actors.find((a) => a.seat === 1);
  const guestStart = { x: guestBody.x, z: guestBody.z };

  // The guest pushes forward and sends it the way stepGuest does.
  const input = { mx: 1, mz: 0 };
  guest.sendInput(input);

  for (let i = 0; i < 60; i += 1) {
    hostTick(host, hostApp, 1 / 60, { mx: 0, mz: 0 });
    if (i % 12 === 0) host.sendSnapshot(hostApp.match);
  }
  const moved = Math.hypot(
    hostApp.match.actors.find((a) => a.seat === 1).x - guestStart.x,
    hostApp.match.actors.find((a) => a.seat === 1).z - guestStart.z,
  );
  assert.ok(moved > 0.8, `the guest's body walked ${moved.toFixed(2)} m`);
  // The classic blizzard pushes every body 1 m a second at kickoff, so the
  // host's own seat is allowed that much drift — but it must not walk 3.6 m/s
  // with a stick that belongs to someone else.
  const hostMoved = Math.hypot(hostSeat0.x - start.x, hostSeat0.z - start.z);
  assert.ok(hostMoved < 1.3, `the host's own body did not take the guest's stick (moved ${hostMoved.toFixed(2)})`);
  assert.ok(moved > 2.0, `and the guest's body walked properly (${moved.toFixed(2)} m)`);
});

test('a guest\'s snapshot lands on the right bodies', async () => {
  const { host, guest, hostApp, guestApp } = await connectedRoom();
  startRound({ host, guest, hostApp, guestApp });

  hostApp.match.actors.forEach((a, i) => { a.x = 10 + i; a.z = -5 - i; });
  host.sendSnapshot(hostApp.match);
  for (const a of guestApp.match.actors) {
    const fromHost = hostApp.match.actors.find((h) => h.seat === a.seat);
    assert.ok(Math.abs(a.x - fromHost.x) < 0.05, `seat ${a.seat} x follows the host`);
    assert.ok(Math.abs(a.z - fromHost.z) < 0.05, `seat ${a.seat} z follows the host`);
  }
});

test('stale input expires: a closed app stops walking', async () => {
  const { host, hostApp } = await connectedRoom();
  host.startPayload('classic', hostApp.settings);
  host.inputs.set(1, { input: { mx: 1, mz: 0 }, at: performance.now() - ONLINE.inputTimeoutMs - 10 });
  assert.equal(host.inputFor(1), null);
  assert.equal(host.inputs.has(1), false);
});

test('a double tap on start does not rebuild the guest\'s rink', async () => {
  const { host, guest, hostApp, guestApp } = await connectedRoom();
  const payload = { ...host.startPayload('classic', hostApp.settings), seed: SEED };
  hostApp.startMatch({ seed: payload.seed });
  host.attachHost(hostApp.match);
  guest.onBroadcast('start', payload);
  const firstMatch = guestApp.match;
  guest.onBroadcast('start', payload);
  assert.equal(guestApp.match, firstMatch, 'the second start was ignored');
});

test('the round ends on the final snapshot, not on "host left"', async () => {
  const { host, guest, hostApp, guestApp } = await connectedRoom();
  const payload = { ...host.startPayload('classic', hostApp.settings), seed: SEED };
  hostApp.startMatch({ seed: payload.seed });
  host.attachHost(hostApp.match);
  guest.onBroadcast('start', payload);
  guestApp.phase = 'play';

  hostApp.match.phase = 'result';
  hostApp.match.win = 'wolf';
  hostApp.match.winBy = 'freeze';
  host.sendSnapshot(hostApp.match);
  assert.equal(guestApp.phase, 'result');
  assert.ok(guestApp.events.includes('result'));
  assert.equal(guestApp.ui.toasts.filter((x) => x.kind === 'bad').length, 0, 'no "host left" toast');
});

test('an end broadcast after the result does not throw the guest to the menu', async () => {
  const { host, guest, hostApp, guestApp } = await connectedRoom();
  const payload = { ...host.startPayload('classic', hostApp.settings), seed: SEED };
  hostApp.startMatch({ seed: payload.seed });
  host.attachHost(hostApp.match);
  guest.onBroadcast('start', payload);
  guestApp.phase = 'play';
  hostApp.match.phase = 'result';
  hostApp.match.win = 'human';
  host.sendSnapshot(hostApp.match);
  host.broadcastEnd(hostApp.match);
  assert.equal(guestApp.phase, 'result');
  assert.ok(!guestApp.events.includes('menu'));
});

test('a roster broadcast inside the throttle is queued, not lost', async () => {
  const { host, guest } = await connectedRoom();
  const sent = host.transport.sent.filter((m) => m.event === 'room').length;
  host.roomSentAt = performance.now();
  host.sendRoom();
  assert.equal(host.transport.sent.filter((m) => m.event === 'room').length, sent, 'throttled');
  assert.equal(host.roomPending, true, 'but remembered');
  host.roomSentAt = performance.now() - 600;
  host.tick();
  assert.ok(host.transport.sent.filter((m) => m.event === 'room').length > sent, 'the queued send went out');
  void guest;
});

test('the school shutters are down on the guest\'s rink too', async () => {
  const { host, guest, hostApp, guestApp } = await connectedRoom();
  guestApp.stage = stageById('school');
  startRound({ host, guest, hostApp, guestApp }, 'school');

  const g = hostApp.match.stage.gimmick;
  // Park the clock in the middle of a lockdown.
  hostApp.match.elapsed = g.cycle.chime + 0.5;
  const gim = gimmickPhase(hostApp.match);
  syncShutDoors(hostApp.match, gim);
  assert.ok(gim.shut, 'the host is in a lockdown');
  assert.ok(hostApp.match.stage.shutDoors.length > 0);

  host.sendSnapshot(hostApp.match);
  assert.ok(guestApp.match.stage.shutDoors.length > 0, 'the guest sees the shutters');
});

test('six stages: the guest\'s world matches the host\'s from the same seed', async () => {
  for (const stage of STAGES) {
    const { host, hostApp, guestApp } = await connectedRoom();
    hostApp.stage = stage;
    const payload = host.startPayload(stage.id, hostApp.settings);
    const hostMatch = createMatch(stage, hostApp.settings, { seed: payload.seed });
    const guestMatch = createMatch(stage, hostApp.settings, { seed: payload.seed });
    assert.deepEqual(
      hostMatch.switches.map((s) => [s.x, s.z, s.correct, s.trap]),
      guestMatch.switches.map((s) => [s.x, s.z, s.correct, s.trap]),
      `${stage.id}: same switches`,
    );
    assert.deepEqual(
      hostMatch.gates.map((g) => [g.x, g.z, g.floor]),
      guestMatch.gates.map((g) => [g.x, g.z, g.floor]),
      `${stage.id}: same gates`,
    );
    assert.deepEqual(
      hostMatch.actors.map((a) => [a.seat, a.role]),
      guestMatch.actors.map((a) => [a.seat, a.role]),
      `${stage.id}: same roles`,
    );
    void host; void guestApp;
  }
});

test('a snapshot keeps switch truth and stats in step', async () => {
  const { host, hostApp, guest, guestApp } = await connectedRoom();
  const payload = { ...host.startPayload('classic', hostApp.settings), seed: SEED };
  hostApp.startMatch({ seed: payload.seed });
  host.attachHost(hostApp.match);
  guest.onBroadcast('start', payload);

  hostApp.match.switches.forEach((s, i) => { s.active = i === 0; s.triggered = i === 1; });
  hostApp.match.stats.rescued = 4;
  host.sendSnapshot(hostApp.match);
  assert.equal(guestApp.match.switches[0].active, true);
  assert.equal(guestApp.match.switches[1].triggered, true);
  assert.equal(guestApp.match.stats.rescued, 4);
});

test('positions are eased, never teleported, unless the host says so', () => {
  const match = createMatch(stageById('classic'), { players: 7 }, { seed: 7 });
  const snap = snapshotOf(match);
  applySnapshot(match, snap, { localSeat: 0 }); // the join: every body snaps once
  snap.players[1].x = match.actors[1].x + 1;
  applySnapshot(match, snap, { localSeat: 0 });
  assert.ok(Math.abs(match.actors[1].x - (snap.players[1].x)) > 0.5, 'eased, not snapped');
  snap.players[1].x = match.actors[1].x + 40;
  applySnapshot(match, snap, { localSeat: 0 });
  assert.ok(Math.abs(match.actors[1].x - snap.players[1].x) < 0.01, 'a jump is a teleport');
});
