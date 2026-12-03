/**
 * Texture and material helpers.
 *
 * The six stages reuse the hand-drawn pictures the GDevelop build shipped
 * (assets/floor_*.png, wall_*.png, cap_*.png, ice_freeze.png, pad_*.png). Those
 * pictures are deliberately deep-toned, so each one is lifted with a white
 * screen pass at load time: the pattern and the grain stay, the arena reads
 * bright and the characters keep their silhouette against it.
 */
import * as THREE from '../../vendor/three.module.js';

const loader = new THREE.TextureLoader();
const cache = new Map();
// Every texture the shared cache owns. Anything else a material points at was
// made for one sign or one name plate and belongs to that object.
const persistent = new Set();

export function isPersistentTexture(tex) {
  return persistent.has(tex);
}

/**
 * @param {string} path
 * @param {number} repeatX
 * @param {number} repeatY
 * @param {number} lift 0..1 white lift (0 = the original picture)
 */
export function texture(path, repeatX = 1, repeatY = 1, lift = 0) {
  const key = `${path}|${repeatX}|${repeatY}|${lift}`;
  if (cache.has(key)) return cache.get(key);
  if (!lift) {
    const tex = loader.load(path);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = 4;
    return remember(key, tex);
  }
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  const image = new Image();
  image.onload = () => {
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(image, 0, 0, size, size);
    if (lift > 0) {
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = Math.min(1, lift);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, size, size);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    tex.needsUpdate = true;
  };
  image.src = path;
  return remember(key, tex);
}

/**
 * A bright, pop surface: the palette colour as the base, the hand-drawn picture
 * from the old build laid over it as fine detail. This keeps the ice-brick grain
 * and the skate marks while letting each stage be as bright as it wants.
 */
export function surface(path, baseColor, detail = 0.3, repeatX = 1, repeatY = 1) {
  const key = `s|${path}|${baseColor}|${detail}|${repeatX}|${repeatY}`;
  if (cache.has(key)) return cache.get(key);
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = baseColor;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  const image = new Image();
  image.onload = () => {
    ctx.globalAlpha = Math.max(0, Math.min(1, detail));
    ctx.drawImage(image, 0, 0, size, size);
    ctx.globalAlpha = 1;
    // A light wash pulls the detail towards the stage colour instead of the
    // picture's own dark tone.
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = baseColor;
    ctx.fillRect(0, 0, size, size);
    ctx.globalAlpha = 1;
    tex.needsUpdate = true;
  };
  image.src = path;
  return remember(key, tex);
}

/**
 * Build 39: the overhead name plate. Twice the resolution of the old tag, with
 * a dark outline under the letters, so a name stays sharp over bright ice and
 * survives the iPhone at its largest text size.
 */
export function nameTagTexture(text, { color = '#ffffff', background = 'rgba(12,28,52,0.82)', edge = 'rgba(6,20,38,0.9)' } = {}) {
  const w = 512;
  const h = 160;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  let size = 68;
  const font = (px) => `900 ${px}px system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif`;
  ctx.font = font(size);
  const maxText = w - 72;
  while (ctx.measureText(text).width > maxText && size > 30) {
    size -= 4;
    ctx.font = font(size);
  }
  const tw = Math.min(maxText, ctx.measureText(text).width);
  const bw = tw + 64;
  const bh = 86;
  const x = (w - bw) / 2;
  const y = (h - bh) / 2;
  ctx.save();
  ctx.shadowColor = 'rgba(4,16,30,0.45)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 3;
  roundRect(ctx, x, y, bw, bh, 30);
  ctx.fillStyle = background;
  ctx.fill();
  ctx.restore();
  roundRect(ctx, x, y, bw, bh, 30);
  ctx.strokeStyle = edge;
  ctx.lineWidth = 5;
  ctx.stroke();
  roundRect(ctx, x + 4, y + 4, bw - 8, bh - 8, 26);
  ctx.strokeStyle = 'rgba(255,255,255,0.34)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.font = font(size);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = edge;
  ctx.lineWidth = 9;
  ctx.strokeText(text, w / 2, y + bh / 2 + 2, tw);
  ctx.fillStyle = color;
  ctx.fillText(text, w / 2, y + bh / 2 + 2, tw);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Drop every generated texture. Called when the stage changes: the next stage
 * draws its own tiles, bricks and signs, so holding the previous stage's
 * canvases only costs GPU memory (a six-stage tour in the browser test used to
 * leak hundreds of textures and eventually broke a shader program).
 */
export function clearTextureCache() {
  for (const tex of cache.values()) {
    tex.dispose?.();
    persistent.delete(tex);
  }
  cache.clear();
}

export function standard(params) {
  return new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.02, ...params });
}

/* ------------------------------------------------------------------ */
/* Build 39: the blocky look                                           */
/* ------------------------------------------------------------------ */

/** Multiply a colour (k > 1 lifts it, k < 1 deepens it), CSS hex out. */
function shade(hex, k) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(k);
  return `#${c.getHexString()}`;
}

function tileCanvas(size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return { canvas, ctx: canvas.getContext('2d') };
}

function remember(key, tex) {
  cache.set(key, tex);
  persistent.add(tex);
  return tex;
}

function toTexture(canvas, repeatX, repeatY) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  return tex;
}

/**
 * A bright block floor: square tiles with a grout line and a raised stud on
 * each one, lit from the top left. It is drawn, not loaded, so every stage can
 * have its own colour and still read as the same toy-brick world.
 */
export function studTexture(base, { repeatX = 12, repeatY = 10, cells = 4, accent = null } = {}) {
  const key = `stud|${base}|${repeatX}|${repeatY}|${cells}|${accent}`;
  if (cache.has(key)) return cache.get(key);
  const size = 256;
  const { canvas, ctx } = tileCanvas(size);
  const cell = size / cells;
  const grout = shade(base, 0.74);
  const top = shade(base, 1.1);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  for (let y = 0; y < cells; y += 1) {
    for (let x = 0; x < cells; x += 1) {
      const px = x * cell;
      const py = y * cell;
      // A little tone per tile: enough that a 48 m rink reads as laid blocks
      // instead of one flat colour.
      const v = ((x * 7 + y * 13) % 5) / 5;
      ctx.fillStyle = shade(base, 0.94 + v * 0.05);
      ctx.fillRect(px, py, cell, cell);
      // Top-left highlight and bottom-right shade give each tile an edge.
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(px, py, cell, 3);
      ctx.fillRect(px, py, 3, cell);
      ctx.fillStyle = 'rgba(12,32,52,0.12)';
      ctx.fillRect(px, py + cell - 4, cell, 4);
      ctx.fillRect(px + cell - 4, py, 4, cell);
      // Grout.
      ctx.strokeStyle = grout;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 4;
      ctx.strokeRect(px + 2, py + 2, cell - 4, cell - 4);
      ctx.globalAlpha = 1;
      // The stud: a soft cylinder standing on the tile.
      const cx = px + cell / 2;
      const cy = py + cell / 2;
      const r = cell * 0.13;
      const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.15, cx, cy, r * 1.25);
      g.addColorStop(0, shade(base, 1.26));
      g.addColorStop(0.62, top);
      g.addColorStop(1, shade(base, 0.86));
      ctx.beginPath();
      ctx.arc(cx, cy + 2, r * 1.28, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(10,30,50,0.10)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = shade(base, 0.78);
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx - r * 0.28, cy - r * 0.3, r * 0.32, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.38)';
      ctx.fill();
    }
  }
  return remember(key, toTexture(canvas, repeatX, repeatY));
}

/**
 * A block wall: courses of bricks, a pale mortar line and a lit top edge on
 * every course, so the wall boundary is crisp from across the hall.
 */
export function brickTexture(base, { repeatX = 4, repeatY = 2, rows = 4, cols = 2 } = {}) {
  const key = `brick|${base}|${repeatX}|${repeatY}|${rows}|${cols}`;
  if (cache.has(key)) return cache.get(key);
  const size = 256;
  const { canvas, ctx } = tileCanvas(size);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  const bh = size / rows;
  const bw = size / cols;
  for (let r = 0; r < rows; r += 1) {
    const offset = (r % 2) * (bw / 2);
    for (let c = -1; c <= cols; c += 1) {
      const x = c * bw + offset;
      const y = r * bh;
      const v = ((r * 5 + c * 3 + 9) % 4) / 4;
      ctx.fillStyle = shade(base, 0.965 + v * 0.05);
      ctx.fillRect(x + 2, y + 2, bw - 4, bh - 4);
      // Lit top-left edge, shaded bottom-right edge.
      ctx.fillStyle = 'rgba(255,255,255,0.36)';
      ctx.fillRect(x + 2, y + 2, bw - 4, 3);
      ctx.fillRect(x + 2, y + 2, 3, bh - 4);
      ctx.fillStyle = 'rgba(10,26,44,0.13)';
      ctx.fillRect(x + 2, y + bh - 5, bw - 4, 3);
      ctx.fillRect(x + bw - 5, y + 2, 3, bh - 4);
    }
  }
  // Mortar grid on top of everything.
  ctx.strokeStyle = shade(base, 0.76);
  ctx.lineWidth = 3;
  for (let r = 0; r <= rows; r += 1) {
    ctx.beginPath();
    ctx.moveTo(0, r * bh);
    ctx.lineTo(size, r * bh);
    ctx.stroke();
  }
  for (let r = 0; r < rows; r += 1) {
    const offset = (r % 2) * (bw / 2);
    for (let c = 0; c <= cols; c += 1) {
      const x = c * bw + offset;
      ctx.beginPath();
      ctx.moveTo(x, r * bh);
      ctx.lineTo(x, (r + 1) * bh);
      ctx.stroke();
    }
  }
  return remember(key, toTexture(canvas, repeatX, repeatY));
}

/** A plain block colour with a soft grain: snow caps, plinths, trim. */
export function blockTexture(base, { repeatX = 1, repeatY = 1 } = {}) {
  const key = `block|${base}|${repeatX}|${repeatY}`;
  if (cache.has(key)) return cache.get(key);
  const size = 128;
  const { canvas, ctx } = tileCanvas(size);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 400; i += 1) {
    const a = Math.random() * 0.06;
    ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(20,40,60,${a * 0.7})`;
    const s = 1 + Math.random() * 2.5;
    ctx.fillRect(Math.random() * size, Math.random() * size, s, s);
  }
  return remember(key, toTexture(canvas, repeatX, repeatY));
}

export function glow(color, opacity = 0.7) {
  return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
}

/** A soft round blob used as a cheap shadow under every character. */
let blobTex = null;
export function blobShadowTexture() {
  if (blobTex) return blobTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, 'rgba(8,26,46,0.38)');
  g.addColorStop(0.65, 'rgba(8,26,46,0.18)');
  g.addColorStop(1, 'rgba(8,26,46,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  blobTex = new THREE.CanvasTexture(c);
  blobTex.colorSpace = THREE.SRGBColorSpace;
  return blobTex;
}

/** A name tag drawn to a canvas: crisp at any text size, no font files. */
export function labelTexture(text, color = '#ffffff', background = 'rgba(12,28,52,0.72)') {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 96);
  const pad = 12;
  ctx.font = 'bold 44px system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif';
  const w = Math.min(232, ctx.measureText(text).width + pad * 2);
  roundRect(ctx, (256 - w) / 2, 16, w, 60, 26);
  ctx.fillStyle = background;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 47, 220);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function disposeGroup(group) {
  group.traverse((obj) => {
    if (obj.geometry && !obj.geometry.userData?.shared) obj.geometry.dispose();
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m.map && m.map !== blobTex) m.map.dispose();
        m.dispose();
      }
    }
  });
}
