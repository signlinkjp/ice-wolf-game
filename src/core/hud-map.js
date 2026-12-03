/** Public floor-map data and conservative visibility checks. No DOM or Three.js. */
import { ARENA } from '../config.js';
import { floorBounds, wallsForFloor, segmentRectRange } from './geometry.js';

export function floorMapData(match) {
  const p = match.actors[0];
  if (!p) return null;
  const floor = p.floor;
  const here = a => a.floor === floor;
  const markers = [];
  const add = (a, kind) => markers.push({ x: a.x, z: a.z, kind });
  for (const s of match.stage.stairs.filter(here)) add(s, 'stair');
  for (const w of match.stage.warps.filter(here)) add(w, 'warp');
  for (const s of match.switches.filter(here)) if (!s.active && !s.triggered) add(s, 'switch');
  for (const g of match.gates.filter(here)) add(g, g.open ? 'gateOpen' : 'gateClosed');
  // Preserve the old radar's public frozen-actor information only.
  for (const a of match.actors) {
    if (a.seat === p.seat || a.state !== 'frozen' || a.out || !here(a)) continue;
    add({ x: a.frozenX ?? a.x, z: a.frozenZ ?? a.z }, 'frozen');
  }
  const doors = match.lastGimmick?.shut && match.stage.gimmick?.kind === 'school'
    ? match.stage.gimmick.doors.filter(here) : [];
  return { floor, bounds: floorBounds(match.stage, floor), walls: wallsForFloor(match.stage, floor),
    doors, markers, player: { x: p.x, z: p.z } };
}

export function warningCandidates(match) {
  const p = match?.actors[0];
  if (!p || p.role !== 'human' || p.state !== 'active' || p.out || match.phase !== 'play') return [];
  return match.actors.filter(a => a.seat !== p.seat && a.floor === p.floor &&
    a.role !== 'human' && a.form === 'wolf' && a.state === 'active' && !a.out);
}

/** A line to a body point, not just the camera's field of view. Opaque
 * geometry may block it; walls never act as an enemy locator. */
export function wallBlocksSight(stage, floor, eye, target, doors = []) {
  const blocks = wallsForFloor(stage, floor).map(w => ({
    ...w, h: (w.kind === 'outer' ? ARENA.outerH : ARENA.wallH) + 0.25
  })).concat(doors.map(d => ({ ...d, h: 3.2 })));
  return blocks.some(w => {
    const range = segmentRectRange(eye.x, eye.z, target.x, target.z, w.x, w.z, w.w / 2, w.d / 2);
    if (!range) return false;
    const a = Math.max(0.001, range[0]);
    const b = Math.min(0.999, range[1]);
    if (a >= b) return false;
    const ya = eye.y + (target.y - eye.y) * a;
    const yb = eye.y + (target.y - eye.y) * b;
    return Math.min(ya, yb) <= w.h && Math.max(ya, yb) >= 0;
  });
}

/** Normalized screen position; reject points behind the camera or off-screen. */
export function warningScreenPoint(ndc, cameraZ) {
  if (!(cameraZ < 0) || ![ndc.x, ndc.y, ndc.z].every(Number.isFinite) ||
      ndc.z < -1 || ndc.z > 1 || Math.abs(ndc.x) > 0.99 || Math.abs(ndc.y) > 0.99) return null;
  return { x: Math.min(0.97, Math.max(0.03,(ndc.x+1)/2)), y: Math.min(0.96,Math.max(0.04,(1-ndc.y)/2)) };
}
