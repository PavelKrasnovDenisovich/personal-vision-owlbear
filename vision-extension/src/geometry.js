import { MathM } from "@owlbear-rodeo/sdk";
export const DRAWN = "ru.codex.personal-vision/barrier";
export const RECORD = DRAWN + "/";
export const GUIDE = "ru.codex.personal-vision/wall-guide";

export function storedRecord(record) {
  return record && Array.isArray(record.points) && record.points.length >= 2;
}

export function guides(items) {
  return items.filter(item => item.type === "CURVE" && item.points?.length >= 2 &&
    (item.metadata?.[DRAWN] || (item.metadata?.[GUIDE] && !item.metadata.draft)));
}

export function guideId(item) {
  return item.metadata[DRAWN] ? item.id : item.metadata.wallId;
}

export function worldPoints(item) {
  const matrix = MathM.fromItem(item);
  const points = [];
  for (const local of item.points) {
    const point = { x: matrix[0]*local.x + matrix[1]*local.y + matrix[2],
      y: matrix[3]*local.x + matrix[4]*local.y + matrix[5] };
    const prev = points.at(-1);
    if (Number.isFinite(point.x) && Number.isFinite(point.y) &&
        (!prev || Math.hypot(point.x - prev.x, point.y - prev.y) > 0.01)) points.push(point);
  }
  return points;
}

export function sceneState(base, items, metadata = {}) {
  const walls = { ...base?.walls };
  for (const [key, record] of Object.entries(metadata)) {
    if (key.startsWith(RECORD) && storedRecord(record)) walls[key.slice(RECORD.length)] = record;
  }
  for (const item of guides(items)) {
    const id = guideId(item);
    const barrier = item.metadata[DRAWN] || walls[id];
    if (!barrier) continue;
    const points = worldPoints(item);
    if (points.length >= 2) walls[id] = { ...barrier, points };
  }
  return { ambient: "bright", ...base, walls };
}
export const isPortal = wall => wall?.kind === "door" || wall?.kind === "window";
export const pointsOf = wall => wall.points || [wall.start, wall.end];
const diff = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a, b) => a.x * b.x + a.y * b.y;
const cross = (a, b) => a.x * b.y - a.y * b.x;
const length = v => Math.hypot(v.x, v.y);
const along = (p, v, t) => ({ x: p.x + t * v.x, y: p.y + t * v.y });

export function midpoint(points) {
  const lengths = points.slice(1).map((p, i) => length(diff(p, points[i])));
  let remaining = lengths.reduce((a, b) => a + b, 0) / 2;
  for (const [i, size] of lengths.entries()) {
    if (size && remaining <= size) return along(points[i], diff(points[i + 1], points[i]), remaining / size);
    remaining -= size;
  }
  return points[0];
}

// Cut only the part of a wall running along an open aperture. A perpendicular
// wall meeting the jamb must remain intact.
function cutSegment(a, b, start, end, tolerance) {
  const axis = diff(end, start);
  const size = length(axis);
  const edge = diff(b, a);
  if (!size || !length(edge) || Math.abs(dot(axis, edge)) < 0.8 * size * length(edge)) return [[a, b]];
  const u = diff(a, start);
  const t0 = -dot(u, axis) / dot(edge, axis);
  const t1 = t0 + size * size / dot(edge, axis);
  const lo = Math.max(0, Math.min(t0, t1));
  const hi = Math.min(1, Math.max(t0, t1));
  if (lo >= hi || [lo, hi].some(t => Math.abs(cross(along(u, edge, t), axis)) > tolerance * size)) return [[a, b]];
  const kept = [];
  if (lo > 0) kept.push([a, along(a, edge, lo)]);
  if (hi < 1) kept.push([along(a, edge, hi), b]);
  return kept;
}

export function sightWalls(walls, dpi) {
  const openings = Object.values(walls).filter(w => isPortal(w) && w.open).map(pointsOf);
  const result = [];
  for (const [id, wall] of Object.entries(walls)) {
    if (isPortal(wall) && wall.open) continue;
    const points = pointsOf(wall);
    if (!openings.length || isPortal(wall)) {
      result.push({ id, points });
      continue;
    }
    const paths = [];
    for (let i = 1; i < points.length; i++) {
      let parts = [[points[i - 1], points[i]]];
      for (const opening of openings) {
        parts = parts.flatMap(([a, b]) => cutSegment(a, b, opening[0], opening.at(-1), dpi * 0.12));
      }
      for (const [a, b] of parts) {
        const path = paths.at(-1);
        if (path?.at(-1) === a) path.push(b);
        else paths.push([a, b]);
      }
    }
    paths.forEach((points, i) => result.push({ id: i ? id + "/" + i : id, points }));
  }
  return result;
}

export function edges(paths) {
  return paths.flatMap(({ points }) => points.slice(1).map((b, i) => [points[i], b]));
}

function hit(origin, ray, a, b) {
  const segment = diff(b, a);
  const denominator = cross(ray, segment);
  if (Math.abs(denominator) < 1e-8) return Infinity;
  const delta = diff(a, origin);
  const u = cross(delta, ray) / denominator;
  const t = cross(delta, segment) / denominator;
  return u >= -1e-7 && u <= 1.0000001 && t > 1e-7 ? t : Infinity;
}

export function obstructed(from, to, segments, includeEnd = false) {
  const ray = diff(to, from);
  return segments.some(([a, b]) => hit(from, ray, a, b) <= (includeEnd ? 1.0000001 : 0.9999999));
}

// Sample the light disc and cast extra rays on both sides of wall corners.
export function footprint(origin, radius, segments) {
  const near = segments.filter(([a, b]) =>
    Math.min(a.x, b.x) <= origin.x + radius && Math.max(a.x, b.x) >= origin.x - radius &&
    Math.min(a.y, b.y) <= origin.y + radius && Math.max(a.y, b.y) >= origin.y - radius);
  const angles = new Set(Array.from({ length: 128 }, (_, i) => (i / 64 - 1) * Math.PI));
  for (const [a, b] of near) {
    for (const p of [a, b]) {
      const angle = Math.atan2(p.y - origin.y, p.x - origin.x);
      angles.add(angle - 0.00001);
      angles.add(angle + 0.00001);
    }
    if (angles.size > 768) break;
  }
  return [...angles].sort((a, b) => a - b).map(angle => {
    const ray = { x: Math.cos(angle), y: Math.sin(angle) };
    let reach = radius;
    for (const [a, b] of near) reach = Math.min(reach, hit(origin, ray, a, b));
    return along(origin, ray, reach);
  });
}


// All three renderers share this immutable geometry until a wall or grid changes.
const layouts = new WeakMap();
export function wallLayout(walls, dpi) {
  let layout = layouts.get(walls);
  if (!layout || layout.dpi !== dpi) {
    const paths = sightWalls(walls, dpi);
    layout = { dpi, paths, segments: edges(paths) };
    layouts.set(walls, layout);
  }
  return layout;
}
