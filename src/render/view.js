/**
 * The renderer, camera and the three scenes the app moves between:
 *   menu backdrop (slow orbit over the chosen stage's 1F hall),
 *   opening (a wolf chases humans across fresh ice, ~3 s, tap to skip),
 *   match (chase follow with DOROKEI-style occlusion handling, or overhead
 *   while frozen).
 */
import * as THREE from '../../vendor/three.module.js';
import { ARENA, CAMERA, FROZEN_CAM } from '../config.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/* Build 43: the camera runs every frame; these scratch vectors keep it from
   handing the garbage collector a dozen new Vector3s a second. */
const _pivot = new THREE.Vector3();
const _wanted = new THREE.Vector3();
const _look = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

/** Shortest signed angle from a to b, in radians. */
function angleDelta(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
import { floorCenter, floorBounds, isWalkable, segmentRectRange } from '../core/geometry.js';
import { buildStage, decorateZones } from './stage3d.js';
import { clearTextureCache } from './materials.js';
import { ActorView } from './actors3d.js';
import { Effects } from './effects.js';
import { warningCandidates, wallBlocksSight, warningScreenPoint } from '../core/hud-map.js';
import { audio } from '../audio.js';

/** A soft vertical sky gradient so the backdrop is not one flat colour. */
const skyCache = new Map();
function skyTexture(top, bottom) {
  const key = `${top}|${bottom}`;
  if (skyCache.has(key)) return skyCache.get(key);
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, top);
  g.addColorStop(0.62, top);
  g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 8, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  skyCache.set(key, tex);
  return tex;
}

/**
 * Free a built scene. Geometries and materials go; the texture cache in
 * materials.js stays, because the next stage reuses those canvases and images.
 * Without this, every stage switch leaked a few hundred materials into the GPU
 * process, which is what eventually broke a shader program in the browser test.
 */
function disposeGeometries(root) {
  root.traverse((o) => {
    // Build 43: geometry the stage shares (the unit box, the cached prop sizes)
    // outlives the stage — disposing it would upload it again next match.
    if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose();
    if (!o.material) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      // Sign lettering and name plates are drawn for this object alone; shared
      // stage textures stay in the materials cache.
      if (m.userData && m.userData.ownsMap && m.map) m.map.dispose();
      m.dispose();
    }
  });
}

/** The longest straight, wall-free lanes along a stage's 1F hall. */
function pickChaseLanes(stage) {
  const b = floorBounds(stage, 1);
  const lanes = [];
  for (let z = b.z0 + 3; z <= b.z1 - 3; z += 2) {
    let start = null;
    let best = null;
    for (let x = b.x0 + 2; x <= b.x1 - 2; x += 1) {
      const ok = isWalkable(stage, 1, x, z, 0.8);
      if (ok && start === null) start = x;
      if ((!ok || x >= b.x1 - 2) && start !== null) {
        const end = ok ? x : x - 1;
        if (!best || end - start > best[1] - best[0]) best = [start, end];
        start = null;
      }
    }
    if (best && best[1] - best[0] >= 10) lanes.push({ z, xa: best[0], xb: best[1] });
  }
  lanes.sort((a, c) => c.xb - c.xa - (a.xb - a.xa));
  return lanes;
}

/** A two-point run along a lane, with the wolf starting behind the runner. */
function laneToPath(lane) {
  const V = (x, z) => new THREE.Vector3(x, 0, z);
  return [V(lane.xa + 0.5, lane.z), V(lane.xa + 1.6, lane.z), V(lane.xb - 0.5, lane.z)];
}

export class View {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    // Build 43: never render more pixels than the phone can push. An iPhone at
    // devicePixelRatio 3 was drawing 9x the pixels of a 1x screen; the cap
    // starts at 2 and steps down on its own if the frames get heavy.
    this.maxPixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.pixelRatio = this.maxPixelRatio;
    this.slowFrames = 0;
    this.fastFrames = 0;
    this.qualityDrops = 0;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.1, 320);
    this.camera.position.set(-28, 18, 34);
    this.camera.lookAt(-28, 0, 0);
    // Build 39: the orbit the player owns. camYaw is the direction from the
    // player *to* the camera, so "behind the runner" is yaw + PI.
    this.camYaw = 0;
    this.camPitch = CAMERA.pitch;
    this.camDist = CAMERA.distance;
    this.camDistWanted = CAMERA.distance;
    this.manualAt = -1e9;
    // 0 = the tuned distance; a value pins the boom (staged shots, tests).
    this.distanceOverride = 0;

    this.hemi = new THREE.HemisphereLight('#eaf6ff', '#8fb0c6', 1.05);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#ffffff', 2.2);
    this.sun.position.set(16, 30, -18);
    this.sun.castShadow = true;
    // The shadow camera follows the hall being played, so a modest map stays
    // crisp: 1k over 60 m beats 2k over 92 m and costs a quarter of the fill.
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.camera.left = -30;
    this.sun.shadow.camera.right = 30;
    this.sun.shadow.camera.top = 30;
    this.sun.shadow.camera.bottom = -30;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 120;
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.04;
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.target = new THREE.Object3D();
    this.scene.add(this.sun, this.sun.target);
    this.rim = new THREE.DirectionalLight('#bfe8ff', 1.15);
    this.rim.position.set(20, 12, -22);
    this.scene.add(this.rim);
    // A soft fill from the player's side of the hall: it keeps the faces the
    // sun does not reach readable, which is most of what makes a blocky world
    // look cheap or solid.
    this.fill = new THREE.DirectionalLight('#ffffff', 0.32);
    this.fill.position.set(8, 10, 22);
    this.fill.target = new THREE.Object3D();
    this.scene.add(this.fill, this.fill.target);

    this.effects = new Effects(this.scene);
    this.stageView = null;
    this.actors = new Map();
    this.mode = 'menu';
    this.cameraPos = new THREE.Vector3(-28, 18, 34);
    this.cameraLook = new THREE.Vector3(-28, 0, 0);
    this.menuOrbit = 0;
    this.menuFocus = { x: -28, z: 0 };
    this.opening = null;
    this.shake = 0;
    // Build 37: the frozen player's camera focus offset, in metres.
    this.frozenPan = { x: 0, z: 0 };
    // Build 38: how far the camera rises when the player hugs a tall solid.
    this.camLift = 0;
    // Build 42: the extra pitch the camera takes while a wall is at the
    // player's back. Eased, and never written back into camPitch (the player's
    // own angle), so the view returns exactly to what they chose.
    this.wallPitch = CAMERA.pitch;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.maxPixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    if (this.pixelRatio > this.maxPixelRatio) this.pixelRatio = this.maxPixelRatio;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // A wide lens is what makes the hall read as a place instead of a corridor.
    this.camera.fov = w / h < 1 ? 76 : 72;
    this.camera.updateProjectionMatrix();
  }

  clearStage() {
    if (!this.stageView) return;
    this.scene.remove(this.stageView.group);
    disposeGeometries(this.stageView.group);
    this.stageView = null;
    for (const [, view] of this.actors) {
      this.scene.remove(view.group);
      disposeGeometries(view.group);
    }
    this.actors.clear();
    this.effects.clear();
  }

  setStage(stage, { keepActors = false } = {}) {
    if (this.stageView && this.stageView.stage.id === stage.id && keepActors) return this.stageView;
    const previousActors = keepActors ? this.actors : null;
    const stageChanged = !this.stageView || this.stageView.stage.id !== stage.id;
    this.clearStage();
    if (stageChanged) clearTextureCache();
    this.moodKey = '';
    const view = buildStage(stage);
    this.scene.add(view.group);
    decorateZones(view, stage);
    this.stageView = view;
    const p = stage.palette;
    // The amusement park turns cast shadows off: its ice is lit by strings of
    // lights, and one long black-purple shadow across the purple rink read as a
    // bug. Every other stage keeps the soft sun shadow.
    const shadows = stage.shadows !== false;
    this.sun.castShadow = shadows;
    this.renderer.shadowMap.enabled = shadows;
    this.scene.background = skyTexture(p.sky, p.cap);
    this.scene.fog = new THREE.Fog(p.fog, p.fogNear, p.fogFar);
    this.hemi.color.set(p.hemiSky);
    this.hemi.groundColor.set(p.hemiGround);
    this.hemi.intensity = 1.05;
    this.sun.color.set(p.sun);
    this.sun.intensity = 2.2;
    this.rim.color.set(p.accent);
    this.rim.intensity = 1.15;
    this.fill.color.set(p.sun);
    this.fill.intensity = 0.32;
    this.renderer.toneMappingExposure = p.exposure || 1.05;
    const c = floorCenter(stage, 1);
    this.menuFocus = { x: c.x, z: c.z };
    this.aimSun(c.x, c.z);
    if (previousActors) {
      this.actors = previousActors;
      for (const [, v] of this.actors) this.scene.add(v.group);
    }
    return view;
  }

  /** Rebuild every in-world sign after a language change. */
  refreshLabels() {
    this.stageView?.refreshLabels?.();
  }

  buildActors(match) {
    for (const [, view] of this.actors) {
      this.scene.remove(view.group);
      disposeGeometries(view.group);
    }
    this.actors.clear();
    for (const actor of match.actors) {
      const view = new ActorView(actor, match.stage);
      view.onPuff = (pos) => this.effects.puff(pos);
      this.scene.add(view.group);
      this.actors.set(actor.seat, view);
    }
  }

  setActorName(match, seat, name) {
    const view = this.actors.get(seat);
    if (view) view.setLabel(name);
    const actor = match.actors.find((a) => a.seat === seat);
    if (actor) actor.displayName = name;
  }

  updateActors(match, dt) {
    for (const actor of match.actors) {
      const view = this.actors.get(actor.seat);
      if (!view) continue;
      view.update(dt, actor, { camera: this.camera });
    }
  }

  /* ---------------- menu / opening ---------------- */

  showMenu(stageId) {
    this.mode = 'menu';
    this.opening = null;
    this.effects.clear();
  }

  /**
   * Build 38 opening: a 3.2 s title sequence in the world itself.
   *   0.0  a low, wide shot from the corner of the 1F hall; blizzard
   *   0.4  the master wolf bursts out and chases two humans across the ice
   *   1.7  it catches one: a freeze burst, the human becomes an ice block
   *   2.2  the camera rises and pulls back while the title slams in (DOM)
   *   3.2  the menu takes over. A tap anywhere skips at any point.
   */
  startOpening(stage) {
    this.setStage(stage);
    this.mode = 'opening';
    const make = (actor) => {
      const v = new ActorView(actor, stage);
      v.label.visible = false;
      return v;
    };
    const wolf = make({ seat: 1, name: 'W', displayName: '', role: 'firstWolf', form: 'wolf', state: 'active', x: 0, z: 0, floor: 1, wolfTimer: 0, y: 0 });
    const humanA = make({ seat: 2, name: 'H', displayName: '', role: 'human', form: 'human', state: 'active', x: 0, z: 0, floor: 1, wolfTimer: 0, y: 0 });
    const humanB = make({ seat: 3, name: 'H2', displayName: '', role: 'human', form: 'human', state: 'active', x: 0, z: 0, floor: 1, wolfTimer: 0, y: 0 });
    this.scene.add(wolf.group, humanA.group, humanB.group);
    const c = floorCenter(stage, 1);
    // The chase runs down the longest clear corridor of this stage's 1F hall,
    // so nobody ever runs through a wall in the title (every stage has one).
    const lanes = pickChaseLanes(stage);
    const laneA = lanes[0] || { z: c.z, xa: c.x - 16, xb: c.x + 16 };
    const laneB = lanes[1] || lanes[0] || { z: c.z + 4, xa: c.x - 14, xb: c.x + 14 };
    this.opening = {
      t: 0,
      t0: performance.now(),
      wolf,
      human: humanA,
      humanB,
      caught: false,
      centre: c,
      stage,
      dir: laneA.xb >= laneA.xa ? 1 : -1,
      paths: {
        a: laneToPath(laneA),
        b: laneToPath(laneB),
      },
    };
    this.effects.clear();
    audio.play('wolf');
  }

  /** Returns true when the opening has finished. */
  updateOpening(dt) {
    const o = this.opening;
    if (!o) return true;
    // Build 38: the title is driven by the wall clock, not by summed frames.
    // On a slow renderer the old sum only reached half a second in three
    // seconds of real time, which is why the opening "flashed past".
    o.t = (performance.now() - o.t0) / 1000;
    const t = o.t;
    const lerpPath = (p, u, out) => {
      const seg = Math.max(0, Math.min(1, u)) * (p.length - 1);
      const i = Math.min(p.length - 2, Math.floor(seg));
      const f = seg - i;
      out.copy(p[i]).lerp(p[i + 1], f);
      return out;
    };
    const u = Math.min(1, t / 2.6);
    const hp = new THREE.Vector3();
    const bp = new THREE.Vector3();
    const wp = new THREE.Vector3();
    lerpPath(o.paths.a, u * 1.02, hp);
    lerpPath(o.paths.b, u * 0.92, bp);
    lerpPath(o.paths.a, Math.max(0, u * 1.02 - 0.05), wp);
    o.human.group.position.copy(hp);
    o.humanB.group.position.copy(bp);
    o.wolf.group.position.copy(wp);
    const bob = (p, k) => {
      p.position.y = Math.abs(Math.sin(t * 10 + k)) * 0.13;
    };
    bob(o.human.group, 0);
    bob(o.humanB.group, 1.4);
    bob(o.wolf.group, 2.1);
    o.human.group.rotation.y = Math.atan2(hp.x - wp.x, hp.z - wp.z) + Math.PI;
    o.humanB.group.rotation.y = Math.atan2(bp.x - wp.x, bp.z - wp.z) + Math.PI;
    o.wolf.group.rotation.y = Math.atan2(hp.x - wp.x, hp.z - wp.z);
    o.human.body.rotation.x = 0.18;
    o.wolf.body.rotation.x = 0.2;
    o.human.legL.rotation.x = Math.sin(t * 12) * 0.9;
    o.human.legR.rotation.x = -Math.sin(t * 12) * 0.9;
    o.human.armL.rotation.x = -Math.sin(t * 12) * 0.7;
    o.human.armR.rotation.x = Math.sin(t * 12) * 0.7;
    o.humanB.legL.rotation.x = Math.sin(t * 12 + 1) * 0.9;
    o.humanB.legR.rotation.x = -Math.sin(t * 12 + 1) * 0.9;
    o.wolf.legL.rotation.x = Math.sin(t * 12 + 3) * 0.95;
    o.wolf.legR.rotation.x = -Math.sin(t * 12 + 3) * 0.95;
    if (Math.random() < dt * 20) this.effects.puff(o.human.group.position);
    if (Math.random() < dt * 16) this.effects.spawn(o.wolf.group.position.x, 0.2, o.wolf.group.position.z, '#ffd6d6', 1, 0.8, 0.6, 0.5);
    // The catch: the human freezes and the wolf halts over the ice block.
    if (!o.caught && t > 1.75) {
      o.caught = true;
      o.human.group.visible = false;
      this.effects.freeze(new THREE.Vector3(hp.x, 0, hp.z));
      audio.play('freeze');
      this.shakeCamera(0.35);
    }
    // Camera: a low chase cam behind the wolf, looking down the lane at the
    // runner, then a rise under the logo at the end (2.5 s).
    const focus = hp.clone().lerp(wp, 0.4);
    const rise = Math.max(0, Math.min(1, (t - 2.5) / 0.9));
    const hall = floorBounds(o.stage, 1);
    const dir = o.dir;
    const chaseX = wp.x - dir * 7.2;
    // Pick the side of the lane the camera can actually stand on, so the title
    // shot never opens behind a wall.
    const inHall = (x, z) => z > hall.z0 + 1.4 && z < hall.z1 - 1.4 && isWalkable(o.stage, 1, x, z, 0.3);
    let chaseZ = wp.z + 3.2;
    if (!inHall(chaseX, chaseZ)) chaseZ = wp.z - 3.2;
    if (!inHall(chaseX, chaseZ)) chaseZ = wp.z;
    chaseZ = Math.min(hall.z1 - 1.6, Math.max(hall.z0 + 1.6, chaseZ));
    const topX = focus.x - dir * 2.0;
    const topZ = Math.min(hall.z1 - 1.8, Math.max(hall.z0 + 1.8, focus.z + 8.5));
    const camX = chaseX + (topX - chaseX) * rise;
    const camZ = chaseZ + (topZ - chaseZ) * rise;
    const camY = 6.4 + Math.sin(t * 1.6) * 0.2 + (12.4 - 6.4) * rise * rise;
    this.camera.position.set(camX, camY, camZ);
    const lookX = hp.x + (focus.x - hp.x) * rise;
    const lookZ = hp.z + (focus.z - hp.z) * rise;
    this.camera.lookAt(lookX, 1.4 + rise * 0.2, lookZ);
    return o.t > 3.2;
  }

  endOpening() {
    if (this.opening) {
      this.scene.remove(this.opening.wolf.group, this.opening.human.group, this.opening.humanB.group);
      disposeGeometries(this.opening.wolf.group);
      disposeGeometries(this.opening.human.group);
      disposeGeometries(this.opening.humanB.group);
    }
    this.opening = null;
    this.mode = 'menu';
  }

  updateMenu(dt) {
    this.menuOrbit += dt * 0.09;
    const r = 32;
    const cx = this.menuFocus?.x ?? -28;
    const cz = this.menuFocus?.z ?? 0;
    this.camera.position.set(cx + Math.cos(this.menuOrbit) * r, 16 + Math.sin(this.menuOrbit * 0.7) * 2.2, cz + Math.sin(this.menuOrbit) * r * 0.8);
    this.camera.lookAt(cx, 1.5, cz);
  }

  /* ---------------- match camera ---------------- */

  focusPoint(match) {
    if (this.lookAtOther && performance.now() < this.lookAtOther.until) {
      const f = this.lookAtOther.floor;
      const c = floorCenter(match.stage, f);
      return { x: c.x, y: 0, z: c.z, frozen: false, otherFloor: true };
    }
    const player = match.actors[0];
    if (player.state === 'frozen') {
      // Build 37: stay with the frozen player; the stick pans the focus.
      const bx = (player.frozenX ?? player.x) + this.frozenPan.x;
      const bz = (player.frozenZ ?? player.z) + this.frozenPan.z;
      return { x: bx, y: 0, z: bz, frozen: true };
    }
    return { x: player.x, y: player.y ?? 0, z: player.z, frozen: false };
  }

  /** Move the frozen camera's focus (metres). Clamped to the arena. */
  panFrozen(dx, dz) {
    this.frozenPan.x = Math.max(-FROZEN_CAM.panX, Math.min(FROZEN_CAM.panX, this.frozenPan.x + dx));
    this.frozenPan.z = Math.max(-FROZEN_CAM.panZ, Math.min(FROZEN_CAM.panZ, this.frozenPan.z + dz));
  }

  /** Point the frozen camera at a world position (used by the ‹ › buttons). */
  setFrozenPan(x, z) {
    this.frozenPan.x = Math.max(-FROZEN_CAM.panX, Math.min(FROZEN_CAM.panX, x));
    this.frozenPan.z = Math.max(-FROZEN_CAM.panZ, Math.min(FROZEN_CAM.panZ, z));
  }

  /** CAM while frozen: glide back to the player. */
  recenterFrozen() {
    this.frozenPan.x = 0;
    this.frozenPan.z = 0;
  }

  /**
   * DOROKEI's camera lesson, applied here: anything tall between the camera and
   * the player turns semi-transparent, and the camera rises a little when the
   * player is hugging a tall solid. That is what keeps a body in an alley or
   * behind a tent visible instead of a wall filling the frame.
   */
  updateOcclusion(player) {
    const view = this.stageView;
    if (!view || !view.occluders || !player) return;
    const cam = this.camera.position;
    const px = player.x;
    const pz = player.z;
    const dx = px - cam.x;
    const dz = pz - cam.z;
    const segLen = Math.hypot(dx, dz) || 1;
    const pad = 0.2 / segLen;
    let near = 0;
    for (const occ of view.occluders) {
      const s = occ.solid;
      let block = false;
      const range = segmentRectRange(cam.x, cam.z, px, pz, s.x, s.z, s.hw, s.hd);
      if (range) {
        const t0 = Math.max(0, range[0] + pad);
        const t1 = Math.min(1, range[1] - pad);
        if (t1 > t0) {
          // Test the sight line to the player's feet-and-body, not the head:
          // a 2.8 m board can hide the legs of a body standing right behind it.
          const h = cam.y + (0.4 - cam.y) * t1;
          block = h < s.h;
        }
      }
      const want = block ? CAMERA.occludedOpacity : 1;
      s.fade += (want - s.fade) * 0.18;
      if (Math.abs(s.fade - want) < 0.004) s.fade = want;
      for (const m of s.mats) {
        // でいのスタジオ IW-1/IW-4: some occluders are already see-through (the
        // aquarium glass, the manta's fins). Fading multiplies their own opacity
        // instead of replacing it, and never turns their transparency off.
        const base = m.userData.occlBase ?? 1;
        const transparent = s.fade < 0.995 || m.userData.occlTransparent === true;
        if (m.transparent !== transparent) {
          m.transparent = transparent;
          m.depthWrite = !transparent;
          m.needsUpdate = true;
        }
        m.opacity = s.fade * base;
      }
      const ddx = Math.max(Math.abs(px - s.x) - s.hw, 0);
      const ddz = Math.max(Math.abs(pz - s.z) - s.hd, 0);
      if (Math.hypot(ddx, ddz) < CAMERA.liftRange) near = Math.max(near, s.h);
    }
    const wantLift = near > 6 ? CAMERA.lift : 0;
    this.camLift += (wantLift - this.camLift) * 0.1;
    if (Math.abs(this.camLift - wantLift) < 0.02) this.camLift = wantLift;
  }

  /** Keep the sun (and its shadow window) over the hall being played. */
  aimSun(x, z) {
    this.sun.target.position.set(x, 0, z);
    this.sun.target.updateMatrixWorld();
    this.sun.position.set(x + 16, 30, z - 18);
  }

  /**
   * Turn the chase camera. dx/dy are CSS pixels of a right-side drag: dragging
   * right swings the view right, dragging down raises the camera and looks down.
   */
  orbit(dx, dy) {
    this.camYaw -= dx * CAMERA.orbitSensitivity;
    this.camPitch = clamp(this.camPitch + dy * CAMERA.pitchSensitivity, CAMERA.pitchMin, CAMERA.pitchMax);
    this.manualAt = performance.now();
  }

  /**
   * Start a match (or a hand-placed actor) with the camera behind the runner.
   * `yawOffset` rotates it a little for staged shots; tests use the defaults.
   */
  resetMatchCamera(player, yawOffset = 0, pitch = CAMERA.pitch, dist = CAMERA.distance, absoluteYaw = null) {
    const yaw = absoluteYaw !== null
      ? absoluteYaw
      : (player && Number.isFinite(player.yaw) ? player.yaw : 0) + Math.PI + yawOffset;
    this.camYaw = yaw;
    this.camPitch = clamp(pitch, CAMERA.pitchMin, CAMERA.pitchMax);
    this.wallPitch = this.camPitch;
    this.camDist = dist;
    this.camDistWanted = dist;
    this.manualAt = performance.now() - CAMERA.autoAlignMs - 1;
    this.frozenPan.x = 0;
    this.frozenPan.z = 0;
    this.camLift = 0;
    if (player) {
      const pivot = new THREE.Vector3(player.x, (player.y || 0) + CAMERA.lookHeight, player.z);
      const dir = new THREE.Vector3(
        Math.sin(this.camYaw) * Math.cos(this.camPitch),
        Math.sin(this.camPitch),
        Math.cos(this.camYaw) * Math.cos(this.camPitch),
      );
      this.cameraPos.copy(pivot).addScaledVector(dir, this.camDist);
      this.cameraLook.copy(pivot);
      this.camera.position.copy(this.cameraPos);
      this.camera.lookAt(this.cameraLook);
    }
  }

  /**
   * The nearest wall that would sit between the player and the wanted camera
   * position, as a fraction of the boom (1 = nothing in the way). The camera
   * never slices through a wall: it pulls in just before one.
   */
  rayFraction(pivot, dir, dist) {
    const view = this.stageView;
    if (!view || !view.occluders) return 1;
    const ex = pivot.x + dir.x * dist;
    const ez = pivot.z + dir.z * dist;
    let best = 1;
    for (const occ of view.occluders) {
      const s = occ.solid;
      // A fade-only occluder (the manta gliding through the lens, a glass tank)
      // never moves the camera boom: it only turns see-through.
      if (!s || !(s.h > 0.9) || s.fadeOnly) continue;
      const range = segmentRectRange(pivot.x, pivot.z, ex, ez, s.x, s.z, s.hw, s.hd);
      if (!range) continue;
      const t0 = Math.max(0, Math.min(1, range[0]));
      if (t0 >= best) continue;
      // A wall can be looked over once the sight line is above its top. Build 41
      // treated the boundary wall as unclimbable, so backing into it pulled the
      // camera to 0.95 m from the player's back and filled the screen with the
      // character (the 12-03 videos show it).
      const y = pivot.y + dir.y * dist * t0;
      if (y > s.h + 0.3) continue;
      const pad = CAMERA.collisionPad / Math.max(0.001, dist);
      best = Math.max(0, t0 - pad);
    }
    return best;
  }

  updateCamera(match, dt, cameraMode = 'normal') {
    const f = this.focusPoint(match);
    // Unfreeze: the pan eases home so the next chase starts centred.
    if (!f.frozen) {
      this.frozenPan.x *= Math.max(0, 1 - dt * 3.2);
      this.frozenPan.z *= Math.max(0, 1 - dt * 3.2);
      if (Math.abs(this.frozenPan.x) < 0.05) this.frozenPan.x = 0;
      if (Math.abs(this.frozenPan.z) < 0.05) this.frozenPan.z = 0;
    }
    const player = match.actors[0];
    if (player) {
      const c = floorCenter(match.stage, player.floor);
      this.aimSun(c.x, c.z);
    }
    const overhead = cameraMode === 'top' || f.frozen;
    const pivot = _pivot.set(f.x, f.y + (overhead ? 0.4 : CAMERA.lookHeight), f.z);
    // Lead the chase a little in the direction of travel, so the space ahead is
    // on screen instead of the space already crossed.
    let leadX = 0;
    let leadZ = 0;
    if (!overhead && player && player.moving) {
      leadX = Math.sin(player.yaw || 0) * CAMERA.lead;
      leadZ = Math.cos(player.yaw || 0) * CAMERA.lead;
    }
    // No hand on the camera: after a moment, ease in behind the runner so a
    // chase feels like a chase without ever fighting the player's drag.
    if (!overhead && player && player.moving && performance.now() - this.manualAt > CAMERA.autoAlignMs) {
      // Only a runner heading away from the camera earns the auto-follow: a
      // player strafing across the view keeps the angle they chose.
      const away = -Math.cos((player.yaw || 0) - this.camYaw);
      if (away > 0.45) {
        const behind = (player.yaw || 0) + Math.PI;
        this.camYaw += angleDelta(this.camYaw, behind) * Math.min(1, dt * CAMERA.autoAlignRate);
      }
    }

    let wanted;
    let look;
    if (overhead) {
      const dist = CAMERA.topBehind;
      const height = CAMERA.topHeight + this.camLift * 0.5;
      wanted = _wanted.set(pivot.x + Math.sin(this.camYaw) * dist, f.y + height, pivot.z + Math.cos(this.camYaw) * dist);
      look = _look.set(pivot.x + leadX * 0.5, f.y + 0.6, pivot.z + leadZ * 0.5);
      this.camDistWanted = dist;
    } else {
      // Collision first: how much of the boom is actually free?
      // A portrait phone sees a narrow slice of the hall: stand a little
      // further back so the character does not fill it.
      const baseDist = (this.distanceOverride || CAMERA.distance) * (this.camera.aspect < 1 ? 1.2 : 1);
      const minDist = Math.min(baseDist, CAMERA.minDistance * (this.camera.aspect < 1 ? 1.12 : 1));
      const dirFor = (pitch) => _dir.set(
        Math.sin(this.camYaw) * Math.cos(pitch),
        Math.sin(pitch),
        Math.cos(this.camYaw) * Math.cos(pitch),
      );
      // Climb over the wall rather than zoom into the body (Build 42). The
      // player's own pitch is the floor of the search; if the boom is blocked
      // before minDistance, a higher angle looks over the top of the wall.
      let wantedPitch = this.camPitch;
      let bestFree = this.rayFraction(pivot, dirFor(this.camPitch), baseDist);
      for (let p = this.camPitch + 0.06; p <= CAMERA.wallPitchMax + 1e-6 && bestFree * baseDist < minDist; p += 0.06) {
        const f = this.rayFraction(pivot, dirFor(p), baseDist);
        if (f * baseDist > bestFree * baseDist) {
          bestFree = f;
          wantedPitch = p;
        }
      }
      const targetPitch = Math.max(this.camPitch, wantedPitch);
      if (targetPitch <= this.camPitch + 1e-6) this.wallPitch = this.camPitch;
      else this.wallPitch += (targetPitch - this.wallPitch) * Math.min(1, dt * 4.5);
      const pitch = Math.max(this.camPitch, this.wallPitch);
      const dir = dirFor(pitch);
      const free = this.rayFraction(pivot, dir, baseDist);
      // A wall wins over the minimum only in the sense of height: the boom keeps
      // its length and the camera stands above the wall instead.
      const target = Math.max(minDist, baseDist * free);
      this.camDistWanted = target;
      // Pull in immediately, ease back out: never a frame inside a wall.
      const rate = target < this.camDist ? 1 : Math.min(1, dt * 3.2);
      this.camDist += (target - this.camDist) * rate;
      wanted = _wanted.set(
        pivot.x + dir.x * this.camDist + leadX,
        pivot.y + dir.y * this.camDist + this.camLift,
        pivot.z + dir.z * this.camDist + leadZ,
      );
      // The camera stays in the rink. Out of the hall it looked over the wall
      // into the empty sky beside it, which is half a screen of nothing (the
      // 12-03 lodge and space videos).
      if (player && !f.otherFloor) {
        const b = floorBounds(match.stage, player.floor);
        const inset = CAMERA.wallInset;
        const clampX = (x) => clamp(x, b.x0 + inset, b.x1 - inset);
        const clampZ = (z) => clamp(z, b.z0 + inset, b.z1 - inset);
        wanted.x = clampX(wanted.x);
        wanted.z = clampZ(wanted.z);
        let horiz = Math.hypot(wanted.x - pivot.x, wanted.z - pivot.z);
        // With the player's back to a wall the camera slides along it instead of
        // sitting on top of the body: whichever sideways angle buys back the
        // most boom wins, so the view stays a chase view along the wall.
        if (horiz < minDist * 0.9) {
          let bestX = wanted.x;
          let bestZ = wanted.z;
          let bestH = horiz;
          for (const a of [0.4, -0.4, 0.7, -0.7, 1.0, -1.0]) {
            const dx = Math.sin(this.camYaw + a) * Math.cos(pitch);
            const dz = Math.cos(this.camYaw + a) * Math.cos(pitch);
            const cx = clampX(pivot.x + dx * this.camDist + leadX);
            const cz = clampZ(pivot.z + dz * this.camDist + leadZ);
            const h = Math.hypot(cx - pivot.x, cz - pivot.z);
            if (h > bestH + 0.3) {
              bestX = cx;
              bestZ = cz;
              bestH = h;
            }
          }
          wanted.x = bestX;
          wanted.z = bestZ;
          horiz = bestH;
        }
        // Still short: buy the length back in height so the body never fills
        // the frame from a wall.
        if (horiz < minDist - 0.4) {
          const need = Math.sqrt(Math.max(0, minDist * minDist - horiz * horiz));
          wanted.y = Math.max(wanted.y, pivot.y + need);
        }
        this.camDist = Math.max(this.camDist, Math.hypot(wanted.x - pivot.x, wanted.y - pivot.y, wanted.z - pivot.z));
      }
      look = _look.set(pivot.x + leadX * 0.55, pivot.y - 0.1, pivot.z + leadZ * 0.55);
    }
    // A slow, heavy follow: the camera trails, it does not stick.
    const k = 1 - Math.exp(-dt * (f.frozen ? 4.2 : CAMERA.followRate));
    this.cameraPos.lerp(wanted, k);
    this.camera.position.copy(this.cameraPos);
    if (this.shake > 0) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
      this.shake = Math.max(0, this.shake - dt * 3);
    }
    this.updateOcclusion(f.frozen ? null : player);
    // The fill rides with the camera: whichever side of a block we are looking
    // at stays readable, and the sun keeps owning the shadow.
    this.fill.position.copy(this.camera.position).addScaledVector(_up, 4);
    this.fill.target.position.set(f.x, f.y + 1, f.z);
    this.fill.target.updateMatrixWorld();
    const lookK = 1 - Math.exp(-dt * (f.frozen ? 5 : 12));
    this.cameraLook.lerp(look, lookK);
    this.camera.lookAt(this.cameraLook);
  }

  /** Project only visibly transformed enemies. A camera ray must reach a
   * body sample, not merely the point on the other side of a wall. */
  visibleWolfWarnings(match) {
    const candidates = warningCandidates(match);
    if (!candidates.length || !this.stageView) return [];
    const camera = this.camera;
    camera.updateMatrixWorld(true);
    const eye = camera.position;
    const ray = this.warningRay || (this.warningRay = new THREE.Raycaster());
    const p = match.actors[0];
    const doors = this.stageView.shutters?.filter(s => s.solid.h > 0 && s.door.floor === p.floor).map(s => s.door) || [];
    const props = this.stageView.warningProps || [];
    const results = [];
    for (const a of candidates) {
      const av = this.actors.get(a.seat);
      if (!av?.group.visible || !av.wolf.visible || !av.body.visible) continue;
      const pos = av.group.position;
      let highest = null;
      // Two body heights plus the head/ears; use rendered, interpolated location.
      for (const h of [1.75, 1.2, 0.65]) {
        const target = new THREE.Vector3(pos.x, pos.y + h * av.group.scale.y, pos.z);
        const projected = target.clone().project(camera);
        const screen = warningScreenPoint(projected, target.clone().applyMatrix4(camera.matrixWorldInverse).z);
        if (!screen) continue;
        if (wallBlocksSight(match.stage, p.floor, eye, target, doors)) continue;
        const dir = target.clone().sub(eye);
        const length = dir.length();
        ray.set(eye, dir.normalize()); ray.near = 0.01; ray.far = Math.max(0.01, length - 0.04);
        const blocked = ray.intersectObjects(props, true).some(hit => {
          const obj = hit.object;
          if (!obj.isMesh) return false;
          for (let n = obj; n; n = n.parent) if (!n.visible) return false;
          const mat = Array.isArray(obj.material) ? obj.material[hit.face?.materialIndex || 0] : obj.material;
          return mat && mat.visible !== false && (!mat.transparent || mat.opacity >= 0.8);
        });
        if (blocked) continue;
        highest = screen;
        break; // Highest visible body sample is enough; avoid extra raycasts.
      }
      if (highest) results.push({ seat: a.seat, ...highest });
    }
    return results;
  }

  render(dt) {
    const gim = this.lastGim;
    // Build 41: the lodge whiteout hides the rink (stage3d keeps names, warps,
    // stairs and waiting switches) and the park rides lift a body out of view.
    if (this.stageView) this.stageView.setWhiteout?.(Boolean(gim && gim.whiteout));
    this.applyMood(gim);
    if (this.stageView) this.stageView.update(dt, this.lastMatch || null, this.lastGim || null, this.camera);
    if (gim && gim.whiteout) {
      // Nobody's body is visible; the name plates above them are.
      for (const [, view] of this.actors) {
        if (view.body) view.body.visible = false;
        if (view.ice) view.ice.visible = false;
        if (view.shadow) view.shadow.visible = false;
        if (view.ring) view.ring.visible = false;
        if (view.wolfRing) view.wolfRing.visible = false;
      }
    }
    this.stageView?.fadeLabels?.(this.camera);
    this.effects.update(dt);
    this.renderer.render(this.scene, this.camera);
    this.adaptQuality(dt);
  }

  /**
   * Build 43: the resolution follows the phone. Two seconds of frames slower
   * than 42 fps drop the pixel ratio a quarter step (2 -> 1.75 -> 1.5 -> 1.25);
   * five calm seconds at 60 fps give it back, one step at a time. The look does
   * not change, only how many pixels each one is drawn with.
   */
  adaptQuality(dt) {
    if (!(dt > 0)) return;
    if (dt > 0.024) {
      this.slowFrames += 1;
      this.fastFrames = 0;
    } else if (dt < 0.0165) {
      this.fastFrames += 1;
      this.slowFrames = Math.max(0, this.slowFrames - 2);
    } else {
      this.slowFrames = Math.max(0, this.slowFrames - 1);
      this.fastFrames = Math.max(0, this.fastFrames - 1);
    }
    if (this.slowFrames > 120 && this.pixelRatio > 1.26) {
      this.pixelRatio = Math.max(1.25, Math.round((this.pixelRatio - 0.25) * 100) / 100);
      this.slowFrames = 0;
      this.qualityDrops += 1;
      this.renderer.setPixelRatio(this.pixelRatio);
      this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    } else if (this.fastFrames > 360 && this.pixelRatio < this.maxPixelRatio - 0.01) {
      this.pixelRatio = Math.min(this.maxPixelRatio, Math.round((this.pixelRatio + 0.25) * 100) / 100);
      this.fastFrames = 0;
      this.renderer.setPixelRatio(this.pixelRatio);
      this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    }
  }

  /**
   * Build 41: the sky and the light follow the beat — white in the lodge
   * whiteout, a dark starfield in space, a hard bright sun during the flight.
   */
  applyMood(gim) {
    const palette = this.stageView?.stage?.palette;
    if (!palette) return;
    const kind = gim ? gim.kind : '';
    const white = kind === 'lodge' && Boolean(gim.whiteout);
    const phase = kind === 'space' ? gim.phaseName : '';
    const key = `${palette.sky}|${white}|${phase}`;
    if (key === this.moodKey) return;
    this.moodKey = key;
    if (white) {
      this.scene.background = skyTexture('#ffffff', '#ffffff');
      this.scene.fog = new THREE.Fog('#ffffff', 2.5, 16);
      this.hemi.intensity = 1.5;
      this.sun.intensity = 0.6;
      this.renderer.toneMappingExposure = 1.25;
      return;
    }
    this.scene.background = skyTexture(palette.sky, palette.cap);
    this.scene.fog = new THREE.Fog(palette.fog, palette.fogNear, palette.fogFar);
    this.hemi.color.set(palette.hemiSky);
    this.hemi.intensity = 1.05;
    this.sun.color.set(palette.sun);
    this.sun.intensity = 2.2;
    this.renderer.toneMappingExposure = palette.exposure || 1.05;
    if (phase === 'space') {
      this.scene.fog = new THREE.Fog('#050a1c', 18, 78);
      this.hemi.color.set('#4a5aa0');
      this.hemi.intensity = 0.8;
      this.sun.color.set('#8fb4ff');
      this.sun.intensity = 1.4;
      this.renderer.toneMappingExposure = 1.0;
    } else if (phase === 'flight') {
      this.hemi.intensity = 1.2;
      this.sun.intensity = 2.7;
      this.renderer.toneMappingExposure = 1.16;
    }
  }

  shakeCamera(amount = 0.35) {
    this.shake = Math.max(this.shake, amount);
  }
}

export function createView(canvas) {
  return new View(canvas);
}
