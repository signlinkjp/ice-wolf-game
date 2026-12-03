/**
 * The cast: blocky toy characters that read from across the hall.
 *
 * Build 39 (look pass) replaces the rounded figurine with a 3-head-tall toy
 * brick person: a cube head with a big readable face, a box torso wearing a
 * jacket and a backpack, and box limbs on real pivots. Two rules from Build 37
 * still hold:
 *
 *   1. Every un-transformed body looks the same. Human, werewolf in human form
 *      and the trap-born third wolf wear one and the same costume, so nobody can
 *      read a role off a silhouette. Roles live in the HUD, not in the model.
 *      The local player is told apart by a gold ring on the ice and a gold name
 *      plate — nothing else.
 *   2. The wolf (the master wolf's Wolf Mode, and a werewolf's transform) is the
 *      one body that changes: horns, a mane, a red mantle, glowing eyes and a
 *      red ring at the feet.
 *
 * Direction is part of the design: the face, the zip and the toes point the way
 * the body runs, while the backpack and the hood make the back obvious, so a
 * player can tell in one glance whether a body is coming or going.
 */
import * as THREE from '../../vendor/three.module.js';
import { blobShadowTexture, nameTagTexture, standard, glow, texture } from './materials.js';

const COSTUMES = {
  classic: { human: '#d6f0ff', human2: '#2aa7d8', human3: '#173a52', skin: '#f6d4b6', wolf: '#3b404d', wolf2: '#ff5a5a' },
  aquarium: { human: '#ffe9a8', human2: '#e2a029', human3: '#0c3b4a', skin: '#f2c9a0', wolf: '#3f5d7a', wolf2: '#39d6c8' },
  park: { human: '#e3ccff', human2: '#8a5cf6', human3: '#2b1b45', skin: '#f6d4b6', wolf: '#4b3a6b', wolf2: '#ff5fa2' },
  lodge: { human: '#ffd9c4', human2: '#c0392b', human3: '#4a2c1c', skin: '#f6d4b6', wolf: '#6b4a32', wolf2: '#f7e7c6' },
  school: { human: '#cfe0ff', human2: '#2b3a67', human3: '#141d33', skin: '#f2c9a0', wolf: '#4a4a52', wolf2: '#f0efe6' },
  space: { human: '#d8ecff', human2: '#29b8e0', human3: '#1d2743', skin: '#f2c9a0', wolf: '#5a6a92', wolf2: '#59e1ff' },
};

/**
 * A name plate owns its texture: the canvas is 512 px wide, and a stage change
 * rebuilds every actor, so the plate must be released with the body instead of
 * piling up on the GPU.
 */
function labelSprite(text, color, bg) {
  const tex = nameTagTexture(text, { color, background: bg });
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  mat.userData.ownsMap = true;
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.55, 0.8, 1);
  sprite.renderOrder = 10;
  return sprite;
}

/* Build 43: ten bodies share one set of horns, ears, claws, rings and ice
   blocks. Before, every body built its own copies (~10 geometries x 10 bodies
   per match), and every rebuild threw them away. */
const shapeCache = new Map();
function cachedGeo(key, make) {
  let geo = shapeCache.get(key);
  if (!geo) {
    geo = make();
    geo.userData.shared = true;
    shapeCache.set(key, geo);
  }
  return geo;
}

/** A box whose edges are softened a little, so it reads as a toy brick. */
function block(w, h, d, material, bevel = 0.06) {
  const geo = cachedGeo(`blk|${w}|${h}|${d}|${bevel}`, () => {
    const g = new THREE.BoxGeometry(w, h, d, 2, 2, 2);
    const pos = g.attributes.position;
    const v = new THREE.Vector3();
    const kx = 1 - bevel / Math.max(w, 0.001);
    const ky = 1 - bevel / Math.max(h, 0.001);
    const kz = 1 - bevel / Math.max(d, 0.001);
    for (let i = 0; i < pos.count; i += 1) {
      v.fromBufferAttribute(pos, i);
      const cx = Math.abs(v.x) > w / 2 - 1e-4;
      const cy = Math.abs(v.y) > h / 2 - 1e-4;
      const cz = Math.abs(v.z) > d / 2 - 1e-4;
      if (cx && cy && cz) {
        v.set(v.x * kx, v.y * ky, v.z * kz);
        pos.setXYZ(i, v.x, v.y, v.z);
      }
    }
    g.computeVertexNormals();
    return g;
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  return mesh;
}

export class ActorView {
  constructor(actor, stage) {
    this.actor = actor;
    this.stageId = stage.id;
    const costume = COSTUMES[stage.id] || COSTUMES.classic;
    this.costume = costume;
    this.group = new THREE.Group();
    this.group.scale.setScalar(0.66);
    this.body = new THREE.Group();
    this.group.add(this.body);

    const isPlayer = actor.seat === 0;
    // One costume for every body. The stage only tints the jacket, exactly the
    // same for player and CPU, human and wolf alike.
    const shirt = standard({ color: costume.human2, roughness: 0.78 });
    const shirtDark = standard({ color: new THREE.Color(costume.human2).multiplyScalar(0.82).getStyle(), roughness: 0.8 });
    const pants = standard({ color: costume.human3, roughness: 0.84 });
    const skin = standard({ color: costume.skin, roughness: 0.78 });
    const accent = standard({ color: costume.human, roughness: 0.55 });
    const shoeMat = standard({ color: '#1b2433', roughness: 0.85 });
    const packMat = standard({ color: costume.human3, roughness: 0.72 });

    /* ---- torso: a jacket with a collar, zip and a backpack ---- */
    this.torso = block(0.78, 0.64, 0.46, shirt, 0.07);
    this.torso.position.y = 1.02;
    this.body.add(this.torso);
    const shoulder = block(0.86, 0.16, 0.5, shirtDark, 0.06);
    shoulder.position.y = 1.3;
    this.body.add(shoulder);
    const zip = block(0.07, 0.52, 0.04, accent, 0.01);
    zip.position.set(0, 1.02, 0.24);
    zip.castShadow = false;
    this.body.add(zip);
    const collar = block(0.46, 0.12, 0.34, accent, 0.04);
    collar.position.set(0, 1.36, 0.02);
    this.body.add(collar);
    // Backpack: the shape that says "back" from thirty metres away.
    const pack = block(0.52, 0.5, 0.26, packMat, 0.07);
    pack.position.set(0, 1.06, -0.34);
    this.body.add(pack);
    const packFlap = block(0.4, 0.12, 0.06, accent, 0.02);
    packFlap.position.set(0, 1.24, -0.48);
    packFlap.castShadow = false;
    this.body.add(packFlap);
    const packStrap = block(0.5, 0.06, 0.04, accent, 0.01);
    packStrap.position.set(0, 0.98, -0.48);
    packStrap.castShadow = false;
    this.body.add(packStrap);

    /* ---- head: a cube with a big face ---- */
    this.head = new THREE.Group();
    this.head.position.y = 1.66;
    const skull = block(0.66, 0.62, 0.62, skin, 0.08);
    this.head.add(skull);
    // Hair covers the back and sides, so the head is never a blank cube when
    // the camera looks over the shoulder.
    const hairMat = standard({ color: '#4a3529', roughness: 0.9 });
    const hairBack = block(0.7, 0.34, 0.14, hairMat, 0.04);
    hairBack.position.set(0, 0.16, -0.28);
    this.head.add(hairBack);
    for (const sx of [-1, 1]) {
      const side = block(0.08, 0.3, 0.4, hairMat, 0.03);
      side.position.set(sx * 0.31, 0.18, -0.1);
      this.head.add(side);
    }
    // Hair / knit cap: a blocky cap with a brim and a pom.
    const hair = block(0.7, 0.2, 0.66, shirtDark, 0.05);
    hair.position.y = 0.34;
    hair.castShadow = true;
    this.head.add(hair);
    const brim = block(0.72, 0.08, 0.68, accent, 0.02);
    brim.position.y = 0.24;
    brim.castShadow = false;
    this.head.add(brim);
    const pom = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 7), standard({ color: '#ffffff', roughness: 0.6 }));
    pom.position.y = 0.47;
    this.head.add(pom);
    // The face.
    const eyeWhiteMat = standard({ color: '#ffffff', roughness: 0.35 });
    this.eyeMat = new THREE.MeshStandardMaterial({ color: '#151b26', emissive: '#000000', emissiveIntensity: 0, roughness: 0.3 });
    this.eyes = [];
    for (const sx of [-1, 1]) {
      const white = block(0.17, 0.19, 0.04, eyeWhiteMat, 0.01);
      white.position.set(sx * 0.15, 0.06, 0.315);
      white.castShadow = false;
      this.head.add(white);
      const pupil = block(0.09, 0.12, 0.03, this.eyeMat, 0.01);
      pupil.position.set(sx * 0.15, 0.05, 0.34);
      pupil.castShadow = false;
      this.head.add(pupil);
      this.eyes.push(pupil);
      const brow = block(0.15, 0.032, 0.03, standard({ color: '#3a2a22', roughness: 0.6 }), 0.01);
      brow.position.set(sx * 0.15, 0.19, 0.325);
      brow.rotation.z = sx * 0.04;
      brow.castShadow = false;
      this.head.add(brow);
    }
    // A nose block and a smile: both tell the front from the back at a glance.
    const nose = block(0.1, 0.1, 0.08, skin, 0.02);
    nose.position.set(0, -0.05, 0.33);
    nose.castShadow = false;
    this.head.add(nose);
    this.mouth = block(0.13, 0.035, 0.03, standard({ color: '#7d3a46', roughness: 0.6 }), 0.01);
    this.mouth.position.set(0, -0.16, 0.325);
    this.mouth.castShadow = false;
    this.head.add(this.mouth);
    // Ears.
    for (const sx of [-1, 1]) {
      const ear = block(0.08, 0.16, 0.12, skin, 0.02);
      ear.position.set(sx * 0.35, 0.0, 0);
      this.head.add(ear);
    }
    this.body.add(this.head);

    /* ---- limbs on real pivots ---- */
    const armGeoW = 0.2;
    const makeArm = (sx) => {
      const g = new THREE.Group();
      g.position.set(sx * 0.5, 1.26, 0);
      const upper = block(armGeoW, 0.56, 0.22, shirt, 0.05);
      upper.position.y = -0.26;
      g.add(upper);
      const cuff = block(0.22, 0.1, 0.24, accent, 0.02);
      cuff.position.y = -0.52;
      cuff.castShadow = false;
      g.add(cuff);
      const hand = block(0.19, 0.16, 0.2, skin, 0.05);
      hand.position.y = -0.64;
      g.add(hand);
      return g;
    };
    this.armL = makeArm(-1);
    this.armR = makeArm(1);
    const makeLeg = (side) => {
      const g = new THREE.Group();
      g.position.set(side * 0.19, 0.7, 0);
      const leg = block(0.26, 0.58, 0.28, pants, 0.06);
      leg.position.y = -0.29;
      g.add(leg);
      const shoe = block(0.3, 0.16, 0.4, shoeMat, 0.05);
      shoe.position.set(0, -0.62, 0.05);
      g.add(shoe);
      return g;
    };
    this.legL = makeLeg(-1);
    this.legR = makeLeg(1);
    this.body.add(this.armL, this.armR, this.legL, this.legR);

    /* ---- the wolf form: horns, mane, cloak, glowing eyes ---- */
    this.wolf = new THREE.Group();
    this.wolf.visible = false;
    const hornMat = standard({ color: '#ffe0d6', emissive: '#ff3b3b', emissiveIntensity: 0.7, roughness: 0.4 });
    for (const sx of [-1, 1]) {
      const horn = new THREE.Mesh(cachedGeo('horn', () => new THREE.ConeGeometry(0.12, 0.62, 6)), hornMat);
      horn.position.set(sx * 0.24, 2.18, 0.02);
      horn.rotation.z = -sx * 0.3;
      this.wolf.add(horn);
      const ear = new THREE.Mesh(cachedGeo('ear', () => new THREE.ConeGeometry(0.15, 0.36, 4)), hornMat);
      ear.position.set(sx * 0.3, 1.94, -0.16);
      ear.rotation.z = -sx * 0.5;
      this.wolf.add(ear);
      const claw = new THREE.Mesh(cachedGeo('claw', () => new THREE.ConeGeometry(0.05, 0.14, 4)), hornMat);
      claw.position.set(sx * 0.5, 0.55, 0.14);
      this.wolf.add(claw);
    }
    const mane = block(0.9, 0.3, 0.7, standard({ color: '#2a2430', roughness: 0.9 }), 0.08);
    mane.position.y = 1.46;
    this.wolf.add(mane);
    // A fur vest over the jacket: from behind the wolf is dark and heavy, not a
    // human in a red flag.
    const vest = block(0.84, 0.56, 0.5, standard({ color: '#2f2a38', roughness: 0.92 }), 0.06);
    vest.position.y = 1.04;
    this.wolf.add(vest);
    const chest = block(0.5, 0.2, 0.06, standard({ color: '#ff5a5a', emissive: '#7d1024', emissiveIntensity: 0.5, roughness: 0.5 }), 0.02);
    chest.position.set(0, 1.2, 0.27);
    this.wolf.add(chest);
    this.wolfEyeMat = new THREE.MeshBasicMaterial({ color: '#ff2f2f' });
    for (const sx of [-0.15, 0.15]) {
      const glowEye = block(0.11, 0.07, 0.04, this.wolfEyeMat, 0.005);
      glowEye.position.set(sx, 1.73, 0.34);
      this.wolf.add(glowEye);
    }
    // A toothy muzzle.
    const muzzle = block(0.28, 0.16, 0.14, standard({ color: '#20242e', roughness: 0.8 }), 0.04);
    muzzle.position.set(0, 1.55, 0.34);
    this.wolf.add(muzzle);
    for (const sx of [-0.07, 0.07]) {
      const tooth = new THREE.Mesh(cachedGeo('tooth', () => new THREE.ConeGeometry(0.025, 0.08, 3)), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
      tooth.position.set(sx, 1.49, 0.41);
      tooth.rotation.x = Math.PI;
      this.wolf.add(tooth);
    }
    // The mantle: a mesh grid so it can actually flap.
    this.capeGeo = new THREE.PlaneGeometry(0.74, 0.74, 4, 5);
    this.capeBase = this.capeGeo.attributes.position.array.slice();
    // A torn, flared hem: the shoulders are narrow, the bottom is wide and
    // jagged, so the mantle reads as cloth instead of a flag.
    {
      const pos = this.capeGeo.attributes.position;
      for (let i = 0; i < pos.count; i += 1) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const k = 0.72 + ((0.37 - Math.min(0.37, Math.max(-0.37, y))) / 0.74) * 0.5;
        pos.setX(i, x * k);
        if (y < -0.3) pos.setY(i, y + ((i % 3) * 0.05));
      }
      this.capeBase = pos.array.slice();
      pos.needsUpdate = true;
      this.capeGeo.computeVertexNormals();
    }
    const capeMat = new THREE.MeshStandardMaterial({
      color: '#c9304a',
      roughness: 0.7,
      side: THREE.DoubleSide,
      emissive: '#7d1024',
      emissiveIntensity: 0.3,
    });
    this.cape = new THREE.Mesh(this.capeGeo, capeMat);
    this.cape.position.set(0, 1.02, -0.32);
    this.cape.rotation.x = 0.12;
    this.wolf.add(this.cape);
    for (const sx of [-1, 1]) {
      const pad = block(0.22, 0.16, 0.4, standard({ color: '#2a2430', roughness: 0.95 }), 0.04);
      pad.position.set(sx * 0.44, 1.3, 0);
      this.wolf.add(pad);
    }
    const tail = block(0.14, 0.46, 0.14, standard({ color: '#2a2430', roughness: 0.95 }), 0.04);
    tail.position.set(0, 0.74, -0.5);
    tail.rotation.x = -0.85;
    this.wolf.add(tail);
    const collarRing = new THREE.Mesh(cachedGeo('collar', () => new THREE.TorusGeometry(0.24, 0.05, 6, 14)), glow('#ff5a5a', 0.85));
    collarRing.rotation.x = Math.PI / 2;
    collarRing.position.set(0, 1.38, 0);
    this.wolf.add(collarRing);
    this.body.add(this.wolf);

    /* ---- ground rings ---- */
    if (isPlayer) {
      const ring = new THREE.Mesh(cachedGeo('ring', () => new THREE.TorusGeometry(0.72, 0.055, 8, 28)), glow('#ffd166', 0.9));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.05;
      this.group.add(ring);
      this.ring = ring;
    }
    const wolfRing = new THREE.Mesh(cachedGeo('wolfring', () => new THREE.TorusGeometry(0.76, 0.065, 8, 28)), glow('#ff3b3b', 0.95));
    wolfRing.rotation.x = -Math.PI / 2;
    wolfRing.position.y = 0.045;
    wolfRing.visible = false;
    this.group.add(wolfRing);
    this.wolfRing = wolfRing;

    // Soft contact shadow.
    const shadow = new THREE.Mesh(
      cachedGeo('blob', () => new THREE.PlaneGeometry(1.35, 1.35)),
      new THREE.MeshBasicMaterial({ map: blobShadowTexture(), transparent: true, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.03;
    this.group.add(shadow);
    this.shadow = shadow;

    /* ---- frozen ice block ---- */
    const iceMat = new THREE.MeshStandardMaterial({
      map: texture('assets/ice_freeze.png', 1, 1),
      color: '#8fe2ff',
      transparent: true,
      opacity: 0.9,
      roughness: 0.08,
      metalness: 0.2,
      emissive: '#38b6ea',
      emissiveIntensity: 0.45,
    });
    this.ice = new THREE.Mesh(cachedGeo('ice', () => new THREE.BoxGeometry(1.28, 2.0, 1.28)), iceMat);
    this.ice.position.y = 1.0;
    this.ice.visible = false;
    this.ice.castShadow = true;
    this.group.add(this.ice);
    // Bright edges make the block read as cut ice, not a blue box.
    const iceEdge = new THREE.LineSegments(
      new THREE.EdgesGeometry(this.ice.geometry),
      new THREE.LineBasicMaterial({ color: '#eafaff', transparent: true, opacity: 0.95 }),
    );
    iceEdge.position.copy(this.ice.position);
    this.ice.add(iceEdge);

    /* ---- name plate ---- */
    this.label = labelSprite(
      actor.displayName || actor.name,
      isPlayer ? '#ffe38a' : '#ffffff',
      isPlayer ? 'rgba(48,34,8,0.86)' : 'rgba(10,24,44,0.82)',
    );
    this.label.position.y = 2.55;
    this.group.add(this.label);

    this.phase = Math.random() * Math.PI * 2;
    this.puffAt = 0;
    this.hopT = -1;
    this.position = new THREE.Vector3(actor.x, 0, actor.z);
    this.group.position.copy(this.position);
    this.onPuff = null;
  }

  setLabel(text) {
    if (this.labelText === text) return;
    this.labelText = text;
    const isPlayer = this.actor.seat === 0;
    const sprite = labelSprite(text, isPlayer ? '#ffe38a' : '#ffffff', isPlayer ? 'rgba(48,34,8,0.86)' : 'rgba(10,24,44,0.82)');
    this.label.material.map = sprite.material.map;
    this.label.material.needsUpdate = true;
  }

  /** A cosmetic hop: no rule, no collision change, just the body leaving the ice. */
  jump() {
    if (this.hopT >= 0) return;
    this.hopT = 0;
    if (this.onPuff) this.onPuff(this.group.position);
  }

  update(dt, actor, opts = {}) {
    const frozen = actor.state === 'frozen' || actor.state === 'out';
    const baseY = 0;
    const x = actor.state === 'frozen' ? actor.frozenX ?? actor.x : actor.x;
    const z = actor.state === 'frozen' ? actor.frozenZ ?? actor.z : actor.z;
    const y = actor.state === 'frozen' ? baseY : actor.y ?? baseY;
    this.group.position.x += (x - this.group.position.x) * Math.min(1, dt * 18);
    this.group.position.z += (z - this.group.position.z) * Math.min(1, dt * 18);
    this.group.position.y += (y - this.group.position.y) * Math.min(1, dt * 14);
    this.group.visible = !actor.out;

    // Build 38: the master wolf wears the wolf body all match; a werewolf only
    // while transformed. `form` is the one truth both the rules and the model use.
    const wolfOn = actor.role !== 'human' && actor.form === 'wolf';
    this.wolf.visible = wolfOn;
    if (this.wolfRing) this.wolfRing.visible = wolfOn && !frozen && actor.state === 'active';
    this.body.visible = !frozen;
    this.ice.visible = frozen && actor.state === 'frozen';
    this.eyeMat.emissive.set(wolfOn ? '#ff2f2f' : '#000000');
    this.eyeMat.emissiveIntensity = wolfOn ? 0.9 : 0;
    if (this.shadow) this.shadow.visible = !actor.out && !frozen;

    if (this.label) {
      // Keep the plate readable at distance: grow it a little as the camera
      // pulls away, but never so big that it hides the hall.
      const cam = opts.camera;
      let k = 1;
      let op = actor.out ? 0.3 : 1;
      if (cam) {
        const d = Math.hypot(cam.position.x - this.group.position.x, cam.position.y - this.group.position.y, cam.position.z - this.group.position.z);
        k = Math.min(1.5, Math.max(1, d / 9));
        // Right next to the lens the plate would cover the body it names.
        if (d < 3.2) op *= Math.max(0.2, d / 3.2);
      }
      this.label.position.y = 2.55;
      this.label.scale.set(2.55 * k, 0.8 * k, 1);
      this.label.material.opacity = op;
    }

    if (frozen) {
      if (this.ice.visible) {
        this.ice.rotation.y += dt * 0.12;
        this.ice.material.emissiveIntensity = 0.22 + Math.sin(performance.now() / 600) * 0.07;
      }
      if (this.ring) this.ring.visible = false;
      this.body.position.y = 0;
      this.hopT = -1;
      return;
    }

    // Face the way we are going.
    const targetYaw = actor.yaw || 0;
    let delta = targetYaw - this.group.rotation.y;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    this.group.rotation.y += delta * Math.min(1, dt * 14);

    const running = actor.moving ? 1 : 0;
    const wolf = wolfOn ? 1 : 0;
    this.phase += dt * (running ? (wolf ? 12.5 : 10.2) : 2.2);
    const swing = running ? Math.sin(this.phase) * (wolf ? 1.15 : 1.0) : Math.sin(this.phase) * 0.05;
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;
    this.armL.rotation.x = -swing * 0.95;
    this.armR.rotation.x = swing * 0.95;
    this.armL.rotation.z = running ? 0.1 : 0.03 + Math.sin(this.phase * 0.5) * 0.02;
    this.armR.rotation.z = -this.armL.rotation.z;
    const bob = running ? Math.abs(Math.sin(this.phase)) * (wolf ? 0.1 : 0.11) : Math.sin(this.phase) * 0.012;

    // The hop: a short arc that only lives on the body, never in the rules.
    let hop = 0;
    if (this.hopT >= 0) {
      this.hopT += dt;
      const T = 0.46;
      const u = Math.min(1, this.hopT / T);
      hop = Math.sin(u * Math.PI) * 0.85;
      if (u >= 1) {
        this.hopT = -1;
        if (this.onPuff) this.onPuff(this.group.position);
      }
    }
    this.body.position.y = bob + hop;
    // A wolf leans into the chase; a runner leans into the stride.
    this.body.rotation.x = running ? (wolf ? 0.24 : 0.14) : 0.02;
    this.body.rotation.z = running ? Math.sin(this.phase) * 0.05 : Math.sin(this.phase * 0.7) * 0.01;
    // Squash on the landing frame.
    const squash = running ? 1 + Math.cos(this.phase * 2) * 0.035 : 1;
    this.body.scale.set(2 - squash, squash, 1);
    // The head leads the run, and tips back into the wolf's glare.
    this.head.rotation.x = running ? -0.1 : Math.sin(this.phase * 0.4) * 0.04;
    this.head.rotation.y = running ? 0 : Math.sin(this.phase * 0.3) * 0.12;
    this.mouth.scale.y = running ? 1.4 : 1;

    // The mantle flaps: vertex wave, cheap but alive.
    if (wolfOn) {
      const pos = this.capeGeo.attributes.position;
      const t = performance.now() / 260;
      for (let i = 0; i < pos.count; i += 1) {
        const bx = this.capeBase[i * 3];
        const by = this.capeBase[i * 3 + 1];
        const k = (0.5 - by) * 0.5 + 0.1;
        pos.setZ(i, Math.sin(t + by * 4 + bx * 3) * 0.16 * k);
        pos.setX(i, bx * (1 + k * 0.5));
      }
      pos.needsUpdate = true;
    }

    if (this.ring) {
      this.ring.rotation.z += dt * 1.2;
      this.ring.visible = actor.state === 'active';
    }

    // Snow / dust at the feet while running.
    if (running && this.onPuff) {
      this.puffAt -= dt;
      if (this.puffAt <= 0) {
        this.puffAt = opts.cadence || 0.13;
        this.onPuff(this.group.position);
      }
    }
  }
}

export function costumeOf(stageId) {
  return COSTUMES[stageId] || COSTUMES.classic;
}
