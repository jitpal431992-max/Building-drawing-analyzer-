import { FloorPlanPoint, FloorPlanRoom } from '../types';

export type RectSide = 'top' | 'right' | 'bottom' | 'left';
export type ExtrudeProfile = 'full' | 'start' | 'center' | 'end';

const EPS = 1e-6;

export function signedArea2(pts: FloorPlanPoint[]): number {
  if (pts.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % pts.length];
    sum += p1.x * p2.y - p2.x * p1.y;
  }
  return sum;
}

export function ensurePositiveAreaOrder(pts: FloorPlanPoint[]): FloorPlanPoint[] {
  const cleaned = removeConsecutiveDuplicatePoints(pts);
  if (cleaned.length < 3) return cleaned;
  return signedArea2(cleaned) < 0 ? [...cleaned].reverse() : cleaned;
}

export function computeCentroid(pts: FloorPlanPoint[]): FloorPlanPoint {
  if (!pts.length) return { x: 0, y: 0 };
  let sx = 0;
  let sy = 0;
  for (const p of pts) {
    sx += p.x;
    sy += p.y;
  }
  return { x: sx / pts.length, y: sy / pts.length };
}

export function rotatePtAround(
  pt: FloorPlanPoint,
  origin: FloorPlanPoint,
  angleDeg: number
): FloorPlanPoint {
  if (!angleDeg) return { x: pt.x, y: pt.y };
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = pt.x - origin.x;
  const dy = pt.y - origin.y;
  return {
    x: origin.x + dx * cos - dy * sin,
    y: origin.y + dx * sin + dy * cos,
  };
}

export function recenterPolygonWithRotation(
  localPts: FloorPlanPoint[],
  oldCenter: FloorPlanPoint,
  rotationDeg: number
): { points: FloorPlanPoint[]; cx: number; cy: number } {
  if (!rotationDeg) {
    const c = computeCentroid(localPts);
    return { points: localPts, cx: c.x, cy: c.y };
  }
  const worldPts = localPts.map((p) => rotatePtAround(p, oldCenter, rotationDeg));
  const nextCenter = computeCentroid(worldPts);
  const nextLocalPts = worldPts.map((wp) => rotatePtAround(wp, nextCenter, -rotationDeg));
  return { points: nextLocalPts, cx: nextCenter.x, cy: nextCenter.y };
}

export function roomToWorldPolygon(room: FloorPlanRoom, circleSegments = 32): FloorPlanPoint[] {
  if (room.shapeType === 'rect') {
    const hw = (room.widthPx || 0) / 2;
    const hh = (room.heightPx || 0) / 2;
    const corners: FloorPlanPoint[] = [
      { x: room.cx - hw, y: room.cy - hh },
      { x: room.cx + hw, y: room.cy - hh },
      { x: room.cx + hw, y: room.cy + hh },
      { x: room.cx - hw, y: room.cy + hh },
    ];
    return ensurePositiveAreaOrder(
      corners.map((c) => rotatePtAround(c, { x: room.cx, y: room.cy }, room.rotationDeg))
    );
  }

  if (room.shapeType === 'circle') {
    const r = room.radiusPx || 0;
    const pts: FloorPlanPoint[] = [];
    for (let i = 0; i < circleSegments; i++) {
      const a = (i / circleSegments) * Math.PI * 2;
      pts.push({
        x: room.cx + Math.cos(a) * r,
        y: room.cy + Math.sin(a) * r,
      });
    }
    return ensurePositiveAreaOrder(pts);
  }

  const raw = room.points || [];
  if (raw.length < 3) return [];
  return ensurePositiveAreaOrder(
    raw.map((p) => rotatePtAround(p, { x: room.cx, y: room.cy }, room.rotationDeg))
  );
}

export function getWorldPolygonBoundingBox(pts: FloorPlanPoint[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
} {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

function removeConsecutiveDuplicatePoints(pts: FloorPlanPoint[], tol = 1e-3): FloorPlanPoint[] {
  const out: FloorPlanPoint[] = [];
  for (const p of pts) {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > tol) {
      out.push({ x: p.x, y: p.y });
    }
  }
  if (out.length > 1 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].y - out[out.length - 1].y) <= tol) {
    out.pop();
  }
  return out;
}

export function simplifyCollinearPolygon(pts: FloorPlanPoint[], colTol = 0.35): FloorPlanPoint[] {
  let cur = removeConsecutiveDuplicatePoints(pts, 0.25);
  let changed = true;
  while (changed && cur.length > 3) {
    changed = false;
    const next: FloorPlanPoint[] = [];
    for (let i = 0; i < cur.length; i++) {
      const prev = cur[(i - 1 + cur.length) % cur.length];
      const curr = cur[i];
      const nxt = cur[(i + 1) % cur.length];
      const v1x = curr.x - prev.x;
      const v1y = curr.y - prev.y;
      const v2x = nxt.x - curr.x;
      const v2y = nxt.y - curr.y;
      const l1 = Math.hypot(v1x, v1y);
      const l2 = Math.hypot(v2x, v2y);
      if (l1 < 0.25 || l2 < 0.25) {
        changed = true;
        continue;
      }
      // Perpendicular distance from curr to line (prev -> nxt)
      const baseLen = Math.hypot(nxt.x - prev.x, nxt.y - prev.y);
      const cross = Math.abs((curr.x - prev.x) * (nxt.y - prev.y) - (curr.y - prev.y) * (nxt.x - prev.x));
      const dot = v1x * v2x + v1y * v2y;
      const perpDist = baseLen > EPS ? cross / baseLen : 0;
      if (perpDist <= colTol && dot > 0) {
        changed = true;
        continue;
      }
      next.push(curr);
    }
    cur = next;
  }
  return cur;
}

function pointToSegmentDistSq(p: FloorPlanPoint, a: FloorPlanPoint, b: FloorPlanPoint): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const wx = p.x - a.x;
  const wy = p.y - a.y;
  const lenSq = vx * vx + vy * vy;
  if (lenSq <= EPS) return wx * wx + wy * wy;
  const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / lenSq));
  const px = a.x + t * vx;
  const py = a.y + t * vy;
  return (p.x - px) ** 2 + (p.y - py) ** 2;
}

function pointPolygonBoundaryDist(p: FloorPlanPoint, poly: FloorPlanPoint[]): number {
  let minSq = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const dSq = pointToSegmentDistSq(p, a, b);
    if (dSq < minSq) minSq = dSq;
  }
  return Math.sqrt(minSq);
}

function isPointStrictlyInsidePolygon(p: FloorPlanPoint, poly: FloorPlanPoint[], boundaryTol = 0.08): boolean {
  if (pointPolygonBoundaryDist(p, poly) <= boundaryTol) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect = yi > p.y !== yj > p.y && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function isPointInOrOnPolygon(p: FloorPlanPoint, poly: FloorPlanPoint[], boundaryTol = 0.08): boolean {
  if (pointPolygonBoundaryDist(p, poly) <= boundaryTol) return true;
  return isPointStrictlyInsidePolygon(p, poly, boundaryTol);
}

function segmentIntersectionParams(
  a1: FloorPlanPoint,
  a2: FloorPlanPoint,
  b1: FloorPlanPoint,
  b2: FloorPlanPoint
): number[] {
  const rx = a2.x - a1.x;
  const ry = a2.y - a1.y;
  const sx = b2.x - b1.x;
  const sy = b2.y - b1.y;
  const rLen = Math.hypot(rx, ry);
  const sLen = Math.hypot(sx, sy);
  if (rLen < EPS || sLen < EPS) return [];

  const rxs = rx * sy - ry * sx;
  const qpx = b1.x - a1.x;
  const qpy = b1.y - a1.y;
  const qpxr = qpx * ry - qpy * rx;

  // Parallel or collinear check using scaled tolerance
  if (Math.abs(rxs) <= 1e-5 * rLen * sLen) {
    // Check collinearity distance from b1 to line (a1, a2)
    if (Math.abs(qpxr) / rLen <= 0.15) {
      const rr = rx * rx + ry * ry;
      const t0 = ((b1.x - a1.x) * rx + (b1.y - a1.y) * ry) / rr;
      const t1 = ((b2.x - a1.x) * rx + (b2.y - a1.y) * ry) / rr;
      const out: number[] = [];
      if (t0 > 1e-4 && t0 < 1 - 1e-4) out.push(t0);
      if (t1 > 1e-4 && t1 < 1 - 1e-4) out.push(t1);
      return out;
    }
    return [];
  }

  const t = (qpx * sy - qpy * sx) / rxs;
  const u = qpxr / rxs;
  if (t >= -1e-4 && t <= 1 + 1e-4 && u >= -1e-4 && u <= 1 + 1e-4) {
    const clampedT = Math.max(0, Math.min(1, t));
    if (clampedT > 1e-4 && clampedT < 1 - 1e-4) return [clampedT];
  }
  return [];
}

interface DirectedSeg {
  a: FloorPlanPoint;
  b: FloorPlanPoint;
  source: 'A' | 'B';
}

function splitPolygonSegments(poly: FloorPlanPoint[], other: FloorPlanPoint[], source: 'A' | 'B'): DirectedSeg[] {
  const segs: DirectedSeg[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a1 = poly[i];
    const a2 = poly[(i + 1) % poly.length];
    const ts: number[] = [0, 1];
    for (let j = 0; j < other.length; j++) {
      const b1 = other[j];
      const b2 = other[(j + 1) % other.length];
      const hits = segmentIntersectionParams(a1, a2, b1, b2);
      for (const t of hits) ts.push(t);
    }
    ts.sort((x, y) => x - y);
    const dedupTs: number[] = [];
    for (const t of ts) {
      if (dedupTs.length === 0 || t - dedupTs[dedupTs.length - 1] > 1e-4) {
        dedupTs.push(t);
      }
    }
    if (dedupTs[dedupTs.length - 1] < 1 - 1e-4) dedupTs[dedupTs.length - 1] = 1;

    for (let k = 0; k < dedupTs.length - 1; k++) {
      const t0 = dedupTs[k];
      const t1 = dedupTs[k + 1];
      const p1 = { x: a1.x + (a2.x - a1.x) * t0, y: a1.y + (a2.y - a1.y) * t0 };
      const p2 = { x: a1.x + (a2.x - a1.x) * t1, y: a1.y + (a2.y - a1.y) * t1 };
      if (Math.hypot(p2.x - p1.x, p2.y - p1.y) > 0.05) {
        segs.push({ a: p1, b: p2, source });
      }
    }
  }
  return segs;
}

function isSamePoint(p1: FloorPlanPoint, p2: FloorPlanPoint, tol = 0.65): boolean {
  return Math.hypot(p1.x - p2.x, p1.y - p2.y) <= tol;
}

export function polygonsOverlapOrTouch(polyA: FloorPlanPoint[], polyB: FloorPlanPoint[], touchTol = 3.5): boolean {
  const boxA = getWorldPolygonBoundingBox(polyA);
  const boxB = getWorldPolygonBoundingBox(polyB);
  if (
    boxA.maxX + touchTol < boxB.minX ||
    boxB.maxX + touchTol < boxA.minX ||
    boxA.maxY + touchTol < boxB.minY ||
    boxB.maxY + touchTol < boxA.minY
  ) {
    return false;
  }

  for (const p of polyA) {
    if (isPointInOrOnPolygon(p, polyB, touchTol)) return true;
  }
  for (const p of polyB) {
    if (isPointInOrOnPolygon(p, polyA, touchTol)) return true;
  }

  for (let i = 0; i < polyA.length; i++) {
    const a1 = polyA[i];
    const a2 = polyA[(i + 1) % polyA.length];
    for (let j = 0; j < polyB.length; j++) {
      const b1 = polyB[j];
      const b2 = polyB[(j + 1) % polyB.length];
      if (segmentIntersectionParams(a1, a2, b1, b2).length > 0) return true;
      if (
        pointToSegmentDistSq(a1, b1, b2) <= touchTol * touchTol ||
        pointToSegmentDistSq(a2, b1, b2) <= touchTol * touchTol ||
        pointToSegmentDistSq(b1, a1, a2) <= touchTol * touchTol ||
        pointToSegmentDistSq(b2, a1, a2) <= touchTol * touchTol
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Exact 2D Planar Arrangement Boolean Union of two simple polygons.
 * Returns null if polygons are disjoint (do not overlap or touch).
 */
export function unionTwoPolygons(
  rawA: FloorPlanPoint[],
  rawB: FloorPlanPoint[]
): FloorPlanPoint[] | null {
  const polyA = ensurePositiveAreaOrder(rawA);
  const polyB = ensurePositiveAreaOrder(rawB);
  if (polyA.length < 3 || polyB.length < 3) return null;
  if (!polygonsOverlapOrTouch(polyA, polyB, 0.8)) return null;

  const segsA = splitPolygonSegments(polyA, polyB, 'A');
  const segsB = splitPolygonSegments(polyB, polyA, 'B');

  // Match shared boundary sub-segments and filter interior sub-segments
  const kept: DirectedSeg[] = [];
  const skipB = new Set<number>();

  for (let i = 0; i < segsA.length; i++) {
    const sa = segsA[i];
    const midA = { x: (sa.a.x + sa.b.x) / 2, y: (sa.a.y + sa.b.y) / 2 };

    // Check if coincident with any segment in B
    let coincidentAction: 'none' | 'same' | 'opposite' = 'none';
    for (let j = 0; j < segsB.length; j++) {
      if (skipB.has(j)) continue;
      const sb = segsB[j];
      if (isSamePoint(sa.a, sb.a) && isSamePoint(sa.b, sb.b)) {
        skipB.add(j);
        coincidentAction = 'same';
        break;
      }
      if (isSamePoint(sa.a, sb.b) && isSamePoint(sa.b, sb.a)) {
        skipB.add(j);
        coincidentAction = 'opposite';
        break;
      }
    }

    if (coincidentAction === 'opposite') {
      continue; // Shared interior edge vanishes
    }
    if (coincidentAction === 'same') {
      kept.push(sa);
      continue;
    }

    if (!isPointStrictlyInsidePolygon(midA, polyB, 0.15)) {
      kept.push(sa);
    }
  }

  for (let j = 0; j < segsB.length; j++) {
    if (skipB.has(j)) continue;
    const sb = segsB[j];
    const midB = { x: (sb.a.x + sb.b.x) / 2, y: (sb.a.y + sb.b.y) / 2 };
    if (!isPointStrictlyInsidePolygon(midB, polyA, 0.15)) {
      kept.push(sb);
    }
  }

  if (kept.length < 3) return null;

  // Snap endpoints within tolerance so chaining is watertight
  const anchors: FloorPlanPoint[] = [];
  const snapPt = (p: FloorPlanPoint): FloorPlanPoint => {
    for (const a of anchors) {
      if (Math.hypot(p.x - a.x, p.y - a.y) <= 0.65) return a;
    }
    const copy = { x: p.x, y: p.y };
    anchors.push(copy);
    return copy;
  };

  const graphSegs = kept
    .map((s) => ({ a: snapPt(s.a), b: snapPt(s.b) }))
    .filter((s) => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y) > 0.1);

  const used = new Array<boolean>(graphSegs.length).fill(false);
  const loops: FloorPlanPoint[][] = [];

  for (let startIdx = 0; startIdx < graphSegs.length; startIdx++) {
    if (used[startIdx]) continue;
    used[startIdx] = true;
    const loop: FloorPlanPoint[] = [graphSegs[startIdx].a, graphSegs[startIdx].b];
    let head = graphSegs[startIdx].b;
    let prev = graphSegs[startIdx].a;
    let guard = 0;

    while (!isSamePoint(head, loop[0], 0.65) && guard < graphSegs.length + 4) {
      guard++;
      const inAngle = Math.atan2(head.y - prev.y, head.x - prev.x);
      let bestIdx = -1;
      let bestTurn = Infinity;

      for (let k = 0; k < graphSegs.length; k++) {
        if (used[k]) continue;
        if (!isSamePoint(graphSegs[k].a, head, 0.65)) continue;
        const outAngle = Math.atan2(graphSegs[k].b.y - graphSegs[k].a.y, graphSegs[k].b.x - graphSegs[k].a.x);
        // Rightmost/outermost turn in Y-down positive-area orientation
        let turn = outAngle - inAngle;
        while (turn <= -Math.PI) turn += Math.PI * 2;
        while (turn > Math.PI) turn -= Math.PI * 2;
        if (turn < bestTurn) {
          bestTurn = turn;
          bestIdx = k;
        }
      }

      if (bestIdx === -1) break;
      used[bestIdx] = true;
      prev = head;
      head = graphSegs[bestIdx].b;
      if (!isSamePoint(head, loop[0], 0.65)) {
        loop.push(head);
      }
    }

    if (loop.length >= 3 && isSamePoint(head, loop[0], 0.65)) {
      loops.push(simplifyCollinearPolygon(loop));
    }
  }

  if (loops.length === 0) return null;

  // Choose largest absolute area loop (outer boundary)
  loops.sort((l1, l2) => Math.abs(signedArea2(l2)) - Math.abs(signedArea2(l1)));
  const outer = loops[0];
  if (outer.length < 3 || Math.abs(signedArea2(outer)) < 4) return null;
  return ensurePositiveAreaOrder(outer);
}

/**
 * Bridge two disjoint polygons with a zero-area double-edge between their closest vertices
 * so a single valid polygon holds both islands with exact sum of areas.
 */
function bridgeDisjointPolygons(rawA: FloorPlanPoint[], rawB: FloorPlanPoint[]): FloorPlanPoint[] {
  const polyA = ensurePositiveAreaOrder(rawA);
  const polyB = ensurePositiveAreaOrder(rawB);
  let bestI = 0;
  let bestJ = 0;
  let bestDistSq = Infinity;

  for (let i = 0; i < polyA.length; i++) {
    for (let j = 0; j < polyB.length; j++) {
      const dSq = (polyA[i].x - polyB[j].x) ** 2 + (polyA[i].y - polyB[j].y) ** 2;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestI = i;
        bestJ = j;
      }
    }
  }

  const reorderedA = [...polyA.slice(bestI), ...polyA.slice(0, bestI)];
  const reorderedB = [...polyB.slice(bestJ), ...polyB.slice(0, bestJ)];

  return [
    ...reorderedA,
    { ...polyA[bestI] },
    ...reorderedB,
    { ...polyB[bestJ] },
  ];
}

/**
 * Merge multiple FloorPlanRooms into one unified polygon point array in world image coordinates.
 * Uses exact Boolean Union for overlapping/touching shapes, with a tiny wall-gap snap (<=3px),
 * and zero-area closest-vertex bridging if shapes are completely disjoint.
 */
export function mergeRoomsToWorldPolygon(roomsToMerge: FloorPlanRoom[]): {
  points: FloorPlanPoint[];
  hadDisjointBridge: boolean;
} {
  const polys = roomsToMerge
    .map((r) => roomToWorldPolygon(r))
    .filter((p) => p.length >= 3);

  if (polys.length === 0) return { points: [], hadDisjointBridge: false };
  if (polys.length === 1) return { points: polys[0], hadDisjointBridge: false };

  let current = polys[0];
  let pool = polys.slice(1);
  let hadDisjointBridge = false;

  // Greedily union any overlapping/touching polygons first
  while (pool.length > 0) {
    let mergedAny = false;
    const nextPool: FloorPlanPoint[][] = [];

    for (const candidate of pool) {
      // If slightly gapped (<= 3px), nudge candidate slightly toward contact edge so wall seam fuses cleanly
      let adjusted = candidate;
      if (!polygonsOverlapOrTouch(current, candidate, 0.7) && polygonsOverlapOrTouch(current, candidate, 3.2)) {
        const c1 = computeCentroid(current);
        const c2 = computeCentroid(candidate);
        const dx = c1.x - c2.x;
        const dy = c1.y - c2.y;
        const len = Math.hypot(dx, dy) || 1;
        adjusted = candidate.map((p) => ({ x: p.x + (dx / len) * 3.0, y: p.y + (dy / len) * 3.0 }));
      }

      const unioned = unionTwoPolygons(current, adjusted);
      if (unioned) {
        current = unioned;
        mergedAny = true;
      } else {
        nextPool.push(candidate);
      }
    }

    if (!mergedAny) {
      // Bridge closest disjoint polygon and continue
      let bestIdx = 0;
      let bestDistSq = Infinity;
      for (let idx = 0; idx < nextPool.length; idx++) {
        for (const pa of current) {
          for (const pb of nextPool[idx]) {
            const d = (pa.x - pb.x) ** 2 + (pa.y - pb.y) ** 2;
            if (d < bestDistSq) {
              bestDistSq = d;
              bestIdx = idx;
            }
          }
        }
      }
      current = bridgeDisjointPolygons(current, nextPool[bestIdx]);
      hadDisjointBridge = true;
      nextPool.splice(bestIdx, 1);
    }

    pool = nextPool;
  }

  return {
    points: current,
    hadDisjointBridge,
  };
}

export function normalizeSplits(
  splits: number[],
  count: number,
  minSpan = 0.04
): number[] {
  const safeCount = Math.max(1, Math.min(12, Math.round(count)));
  if (safeCount <= 1) return [];
  const need = safeCount - 1;
  const fallback = Array.from({ length: need }, (_, i) => (i + 1) / safeCount);
  if (!splits || splits.length !== need) return fallback;

  const sorted = [...splits].map((v) => (Number.isFinite(v) ? v : 0.5)).sort((a, b) => a - b);
  const clamped: number[] = [];
  for (let i = 0; i < need; i++) {
    const low = i === 0 ? minSpan : clamped[i - 1] + minSpan;
    const high = 1 - (need - i) * minSpan;
    if (low > high) return fallback;
    clamped.push(Math.max(low, Math.min(high, sorted[i])));
  }
  return clamped;
}

export function buildSplitBounds(splits: number[], count: number, minSpan = 0.04): number[] {
  return [0, ...normalizeSplits(splits, count, minSpan), 1];
}

export interface SubdividedCell {
  cx: number;
  cy: number;
  widthPx: number;
  heightPx: number;
  rotationDeg: number;
  row: number;
  col: number;
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

/**
 * Compute subdivided child rectangle geometries using custom normalized split positions [0..1].
 */
export function computeSubdividedRectsWithSplits(
  room: FloorPlanRoom,
  colSplits: number[],
  rowSplits: number[],
  cols: number,
  rows: number,
  wallGapPx = 0
): SubdividedCell[] {
  const safeCols = Math.max(1, Math.min(12, Math.round(cols)));
  const safeRows = Math.max(1, Math.min(12, Math.round(rows)));
  const totalW = room.widthPx || 40;
  const totalH = room.heightPx || 40;

  const uBounds = buildSplitBounds(colSplits, safeCols, Math.min(0.08, 8 / Math.max(20, totalW)));
  const vBounds = buildSplitBounds(rowSplits, safeRows, Math.min(0.08, 8 / Math.max(20, totalH)));

  const gapX = safeCols > 1 ? Math.max(0, Math.min(wallGapPx, (totalW - safeCols * 8) / (safeCols - 1))) : 0;
  const gapY = safeRows > 1 ? Math.max(0, Math.min(wallGapPx, (totalH - safeRows * 8) / (safeRows - 1))) : 0;

  const usableW = totalW - gapX * (safeCols - 1);
  const usableH = totalH - gapY * (safeRows - 1);

  const out: SubdividedCell[] = [];
  let cursorY = -totalH / 2;

  for (let r = 0; r < safeRows; r++) {
    const v0 = vBounds[r];
    const v1 = vBounds[r + 1];
    const cellH = Math.max(4, (v1 - v0) * usableH);
    const localY = cursorY + cellH / 2;
    let cursorX = -totalW / 2;

    for (let c = 0; c < safeCols; c++) {
      const u0 = uBounds[c];
      const u1 = uBounds[c + 1];
      const cellW = Math.max(4, (u1 - u0) * usableW);
      const localX = cursorX + cellW / 2;
      const worldCenter = rotatePtAround(
        { x: room.cx + localX, y: room.cy + localY },
        { x: room.cx, y: room.cy },
        room.rotationDeg
      );
      out.push({
        cx: worldCenter.x,
        cy: worldCenter.y,
        widthPx: cellW,
        heightPx: cellH,
        rotationDeg: room.rotationDeg,
        row: r,
        col: c,
        u0,
        u1,
        v0,
        v1,
      });
      cursorX += cellW + gapX;
    }
    cursorY += cellH + gapY;
  }

  return out;
}

/**
 * Compute subdivided child rectangle geometries inside a parent rectangle (preserving rotation).
 */
export function computeSubdividedRects(
  room: FloorPlanRoom,
  cols: number,
  rows: number,
  wallGapPx = 0
): SubdividedCell[] {
  return computeSubdividedRectsWithSplits(room, [], [], cols, rows, wallGapPx);
}

export type ExtrudeResult =
  | {
      shapeType: 'rect';
      cx: number;
      cy: number;
      widthPx: number;
      heightPx: number;
      rotationDeg: number;
    }
  | {
      shapeType: 'polygon';
      cx: number;
      cy: number;
      points: FloorPlanPoint[];
      rotationDeg: number;
    };

/**
 * Extrude a rectangle face (full edge OR partial wing/bay creating an L-shape/T-shape/notch polygon).
 */
export function computeRectExtrusion(
  room: FloorPlanRoom,
  side: RectSide,
  depthPx: number,
  profile: ExtrudeProfile = 'full',
  spanPct = 50
): ExtrudeResult | null {
  if (room.shapeType !== 'rect') return null;
  const w = room.widthPx || 40;
  const h = room.heightPx || 40;
  const hw = w / 2;
  const hh = h / 2;
  const minSize = 8;

  if (profile === 'full') {
    let nextW = w;
    let nextH = h;
    let localDx = 0;
    let localDy = 0;

    if (side === 'top') {
      nextH = Math.max(minSize, h + depthPx);
      localDy = -(nextH - h) / 2;
    } else if (side === 'bottom') {
      nextH = Math.max(minSize, h + depthPx);
      localDy = (nextH - h) / 2;
    } else if (side === 'right') {
      nextW = Math.max(minSize, w + depthPx);
      localDx = (nextW - w) / 2;
    } else {
      nextW = Math.max(minSize, w + depthPx);
      localDx = -(nextW - w) / 2;
    }

    const worldCenter = rotatePtAround(
      { x: room.cx + localDx, y: room.cy + localDy },
      { x: room.cx, y: room.cy },
      room.rotationDeg
    );

    return {
      shapeType: 'rect',
      cx: worldCenter.x,
      cy: worldCenter.y,
      widthPx: nextW,
      heightPx: nextH,
      rotationDeg: room.rotationDeg,
    };
  }

  // Wing / Bay extrusion (L-shape, T-shape, or inward notch)
  const frac = Math.max(0.1, Math.min(0.95, spanPct / 100));
  const maxInward = side === 'top' || side === 'bottom' ? -(h - minSize) : -(w - minSize);
  const clampedDepth = Math.max(maxInward, depthPx);
  if (Math.abs(clampedDepth) < 1) return null;

  const { cx, cy } = room;
  let localPts: FloorPlanPoint[] = [];

  if (side === 'top') {
    const wingW = w * frac;
    const xA = profile === 'start' ? -hw : profile === 'center' ? -wingW / 2 : hw - wingW;
    const xB = xA + wingW;
    if (profile === 'start') {
      localPts = [
        { x: cx - hw, y: cy - hh - clampedDepth },
        { x: cx + xB, y: cy - hh - clampedDepth },
        { x: cx + xB, y: cy - hh },
        { x: cx + hw, y: cy - hh },
        { x: cx + hw, y: cy + hh },
        { x: cx - hw, y: cy + hh },
      ];
    } else if (profile === 'center') {
      localPts = [
        { x: cx - hw, y: cy - hh },
        { x: cx + xA, y: cy - hh },
        { x: cx + xA, y: cy - hh - clampedDepth },
        { x: cx + xB, y: cy - hh - clampedDepth },
        { x: cx + xB, y: cy - hh },
        { x: cx + hw, y: cy - hh },
        { x: cx + hw, y: cy + hh },
        { x: cx - hw, y: cy + hh },
      ];
    } else {
      localPts = [
        { x: cx - hw, y: cy - hh },
        { x: cx + xA, y: cy - hh },
        { x: cx + xA, y: cy - hh - clampedDepth },
        { x: cx + hw, y: cy - hh - clampedDepth },
        { x: cx + hw, y: cy + hh },
        { x: cx - hw, y: cy + hh },
      ];
    }
  } else if (side === 'right') {
    const wingH = h * frac;
    const yA = profile === 'start' ? -hh : profile === 'center' ? -wingH / 2 : hh - wingH;
    const yB = yA + wingH;
    if (profile === 'start') {
      localPts = [
        { x: cx - hw, y: cy - hh },
        { x: cx + hw + clampedDepth, y: cy - hh },
        { x: cx + hw + clampedDepth, y: cy + yB },
        { x: cx + hw, y: cy + yB },
        { x: cx + hw, y: cy + hh },
        { x: cx - hw, y: cy + hh },
      ];
    } else if (profile === 'center') {
      localPts = [
        { x: cx - hw, y: cy - hh },
        { x: cx + hw, y: cy - hh },
        { x: cx + hw, y: cy + yA },
        { x: cx + hw + clampedDepth, y: cy + yA },
        { x: cx + hw + clampedDepth, y: cy + yB },
        { x: cx + hw, y: cy + yB },
        { x: cx + hw, y: cy + hh },
        { x: cx - hw, y: cy + hh },
      ];
    } else {
      localPts = [
        { x: cx - hw, y: cy - hh },
        { x: cx + hw, y: cy - hh },
        { x: cx + hw, y: cy + yA },
        { x: cx + hw + clampedDepth, y: cy + yA },
        { x: cx + hw + clampedDepth, y: cy + hh },
        { x: cx - hw, y: cy + hh },
      ];
    }
  } else if (side === 'bottom') {
    const wingW = w * frac;
    const xA = profile === 'start' ? -hw : profile === 'center' ? -wingW / 2 : hw - wingW;
    const xB = xA + wingW;
    if (profile === 'start') {
      localPts = [
        { x: cx - hw, y: cy - hh },
        { x: cx + hw, y: cy - hh },
        { x: cx + hw, y: cy + hh },
        { x: cx + xB, y: cy + hh },
        { x: cx + xB, y: cy + hh + clampedDepth },
        { x: cx - hw, y: cy + hh + clampedDepth },
      ];
    } else if (profile === 'center') {
      localPts = [
        { x: cx - hw, y: cy - hh },
        { x: cx + hw, y: cy - hh },
        { x: cx + hw, y: cy + hh },
        { x: cx + xB, y: cy + hh },
        { x: cx + xB, y: cy + hh + clampedDepth },
        { x: cx + xA, y: cy + hh + clampedDepth },
        { x: cx + xA, y: cy + hh },
        { x: cx - hw, y: cy + hh },
      ];
    } else {
      localPts = [
        { x: cx - hw, y: cy - hh },
        { x: cx + hw, y: cy - hh },
        { x: cx + hw, y: cy + hh + clampedDepth },
        { x: cx + xA, y: cy + hh + clampedDepth },
        { x: cx + xA, y: cy + hh },
        { x: cx - hw, y: cy + hh },
      ];
    }
  } else {
    // left
    const wingH = h * frac;
    const yA = profile === 'start' ? -hh : profile === 'center' ? -wingH / 2 : hh - wingH;
    const yB = yA + wingH;
    if (profile === 'start') {
      localPts = [
        { x: cx - hw - clampedDepth, y: cy - hh },
        { x: cx + hw, y: cy - hh },
        { x: cx + hw, y: cy + hh },
        { x: cx - hw, y: cy + hh },
        { x: cx - hw, y: cy + yB },
        { x: cx - hw - clampedDepth, y: cy + yB },
      ];
    } else if (profile === 'center') {
      localPts = [
        { x: cx - hw, y: cy - hh },
        { x: cx + hw, y: cy - hh },
        { x: cx + hw, y: cy + hh },
        { x: cx - hw, y: cy + hh },
        { x: cx - hw, y: cy + yB },
        { x: cx - hw - clampedDepth, y: cy + yB },
        { x: cx - hw - clampedDepth, y: cy + yA },
        { x: cx - hw, y: cy + yA },
      ];
    } else {
      localPts = [
        { x: cx - hw, y: cy - hh },
        { x: cx + hw, y: cy - hh },
        { x: cx + hw, y: cy + hh },
        { x: cx - hw - clampedDepth, y: cy + hh },
        { x: cx - hw - clampedDepth, y: cy + yA },
        { x: cx - hw, y: cy + yA },
      ];
    }
  }

  const recentered = recenterPolygonWithRotation(localPts, { x: cx, y: cy }, room.rotationDeg);
  return {
    shapeType: 'polygon',
    cx: recentered.cx,
    cy: recentered.cy,
    points: ensurePositiveAreaOrder(recentered.points),
    rotationDeg: room.rotationDeg,
  };
}

/**
 * Extrude one or more specific subdivided sections along any side of a rectangle.
 * Supports arbitrary custom split positions and contiguous or non-contiguous section selection.
 */
export function computeRectSectionExtrusion(
  room: FloorPlanRoom,
  side: RectSide,
  depthPx: number,
  sectionCount: number,
  splits: number[],
  selectedIndices: number[]
): ExtrudeResult | null {
  if (room.shapeType !== 'rect') return null;
  const safeCount = Math.max(1, Math.min(12, Math.round(sectionCount)));
  const validIndices = Array.from(
    new Set(selectedIndices.filter((i) => Number.isInteger(i) && i >= 0 && i < safeCount))
  ).sort((a, b) => a - b);

  if (validIndices.length === 0) return null;
  if (safeCount === 1 || validIndices.length === safeCount) {
    return computeRectExtrusion(room, side, depthPx, 'full', 100);
  }

  const w = room.widthPx || 40;
  const h = room.heightPx || 40;
  const hw = w / 2;
  const hh = h / 2;
  const minSize = 8;
  const maxInward = side === 'top' || side === 'bottom' ? -(h - minSize) : -(w - minSize);
  const clampedDepth = Math.max(maxInward, depthPx);
  if (Math.abs(clampedDepth) < 1) return null;

  const bounds = buildSplitBounds(splits, safeCount);
  const selectedSet = new Set(validIndices);

  // Merge contiguous selected intervals [t0, t1]
  const intervals: [number, number][] = [];
  for (let i = 0; i < safeCount; i++) {
    if (!selectedSet.has(i)) continue;
    const t0 = bounds[i];
    const t1 = bounds[i + 1];
    const prev = intervals[intervals.length - 1];
    if (prev && Math.abs(prev[1] - t0) < 1e-6) {
      prev[1] = t1;
    } else {
      intervals.push([t0, t1]);
    }
  }
  if (intervals.length === 0) return null;

  const { cx, cy } = room;
  const pts: FloorPlanPoint[] = [];

  if (side === 'top') {
    const yBase = cy - hh;
    const yExt = yBase - clampedDepth;
    let curX = cx - hw;
    pts.push({ x: curX, y: Math.abs(intervals[0][0]) < 1e-6 ? yExt : yBase });
    for (const [t0, t1] of intervals) {
      const x0 = cx - hw + t0 * w;
      const x1 = cx - hw + t1 * w;
      if (Math.abs(x0 - curX) > 0.2) {
        pts.push({ x: x0, y: yBase });
        pts.push({ x: x0, y: yExt });
      }
      pts.push({ x: x1, y: yExt });
      if (t1 < 1 - 1e-6) {
        pts.push({ x: x1, y: yBase });
      }
      curX = x1;
    }
    if (Math.abs(curX - (cx + hw)) > 0.2) {
      pts.push({ x: cx + hw, y: yBase });
    }
    pts.push({ x: cx + hw, y: cy + hh });
    pts.push({ x: cx - hw, y: cy + hh });
  } else if (side === 'right') {
    const xBase = cx + hw;
    const xExt = xBase + clampedDepth;
    pts.push({ x: cx - hw, y: cy - hh });
    let curY = cy - hh;
    pts.push({ x: Math.abs(intervals[0][0]) < 1e-6 ? xExt : xBase, y: curY });
    for (const [t0, t1] of intervals) {
      const y0 = cy - hh + t0 * h;
      const y1 = cy - hh + t1 * h;
      if (Math.abs(y0 - curY) > 0.2) {
        pts.push({ x: xBase, y: y0 });
        pts.push({ x: xExt, y: y0 });
      }
      pts.push({ x: xExt, y: y1 });
      if (t1 < 1 - 1e-6) {
        pts.push({ x: xBase, y: y1 });
      }
      curY = y1;
    }
    if (Math.abs(curY - (cy + hh)) > 0.2) {
      pts.push({ x: xBase, y: cy + hh });
    }
    pts.push({ x: cx - hw, y: cy + hh });
  } else if (side === 'bottom') {
    // Bottom perimeter runs right -> left in positive-area order, so invert intervals from right edge
    const yBase = cy + hh;
    const yExt = yBase + clampedDepth;
    pts.push({ x: cx - hw, y: cy - hh });
    pts.push({ x: cx + hw, y: cy - hh });
    const revIntervals = [...intervals].reverse();
    let curX = cx + hw;
    pts.push({ x: curX, y: Math.abs(revIntervals[0][1] - 1) < 1e-6 ? yExt : yBase });
    for (const [t0, t1] of revIntervals) {
      const xRight = cx - hw + t1 * w;
      const xLeft = cx - hw + t0 * w;
      if (Math.abs(curX - xRight) > 0.2) {
        pts.push({ x: xRight, y: yBase });
        pts.push({ x: xRight, y: yExt });
      }
      pts.push({ x: xLeft, y: yExt });
      if (t0 > 1e-6) {
        pts.push({ x: xLeft, y: yBase });
      }
      curX = xLeft;
    }
    if (Math.abs(curX - (cx - hw)) > 0.2) {
      pts.push({ x: cx - hw, y: yBase });
    }
  } else {
    // Left perimeter runs bottom -> top in positive-area order
    const xBase = cx - hw;
    const xExt = xBase - clampedDepth;
    pts.push({ x: cx - hw, y: cy - hh });
    pts.push({ x: cx + hw, y: cy - hh });
    pts.push({ x: cx + hw, y: cy + hh });
    const revIntervals = [...intervals].reverse();
    let curY = cy + hh;
    pts.push({ x: Math.abs(revIntervals[0][1] - 1) < 1e-6 ? xExt : xBase, y: curY });
    for (const [t0, t1] of revIntervals) {
      const yBottom = cy - hh + t1 * h;
      const yTop = cy - hh + t0 * h;
      if (Math.abs(curY - yBottom) > 0.2) {
        pts.push({ x: xBase, y: yBottom });
        pts.push({ x: xExt, y: yBottom });
      }
      pts.push({ x: xExt, y: yTop });
      if (t0 > 1e-6) {
        pts.push({ x: xBase, y: yTop });
      }
      curY = yTop;
    }
    if (Math.abs(curY - (cy - hh)) > 0.2) {
      pts.push({ x: xBase, y: cy - hh });
    }
  }

  const cleaned = simplifyCollinearPolygon(pts);
  const recentered = recenterPolygonWithRotation(cleaned, { x: cx, y: cy }, room.rotationDeg);
  return {
    shapeType: 'polygon',
    cx: recentered.cx,
    cy: recentered.cy,
    points: ensurePositiveAreaOrder(recentered.points),
    rotationDeg: room.rotationDeg,
  };
}

/**
 * Extrude selected subdivided section(s) of any polygon edge along its outward normal.
 */
export function computePolygonEdgeExtrusion(
  room: FloorPlanRoom,
  edgeIndex: number,
  depthPx: number,
  sectionCount: number,
  splits: number[],
  selectedIndices: number[]
): ExtrudeResult | null {
  if (room.shapeType !== 'polygon' || !room.points || room.points.length < 3) return null;
  if (Math.abs(depthPx) < 1) return null;

  const rawWorld = room.points.map((p) =>
    rotatePtAround(p, { x: room.cx, y: room.cy }, room.rotationDeg)
  );
  // Preserve winding direction in local coords while computing edge index on original point order
  const pts = room.points;
  const n = pts.length;
  const idx = ((edgeIndex % n) + n) % n;
  const a = pts[idx];
  const b = pts[(idx + 1) % n];

  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const edgeLen = Math.hypot(dx, dy);
  if (edgeLen < 4) return null;

  // Determine outward normal based on polygon signedArea2 (Y-down coordinates)
  const areaSign = signedArea2(pts) >= 0 ? 1 : -1;
  const nx = (dy / edgeLen) * areaSign;
  const ny = (-dx / edgeLen) * areaSign;

  const safeCount = Math.max(1, Math.min(12, Math.round(sectionCount)));
  const validIndices = Array.from(
    new Set(selectedIndices.filter((i) => Number.isInteger(i) && i >= 0 && i < safeCount))
  ).sort((a, b) => a - b);
  if (validIndices.length === 0) return null;

  const bounds = buildSplitBounds(splits, safeCount);
  const selectedSet = new Set(validIndices);

  const intervals: [number, number][] = [];
  for (let i = 0; i < safeCount; i++) {
    if (!selectedSet.has(i)) continue;
    const t0 = bounds[i];
    const t1 = bounds[i + 1];
    const prev = intervals[intervals.length - 1];
    if (prev && Math.abs(prev[1] - t0) < 1e-6) {
      prev[1] = t1;
    } else {
      intervals.push([t0, t1]);
    }
  }
  if (intervals.length === 0) return null;

  // Build stepped edge points replacing edge A -> B
  const steppedEdgePts: FloorPlanPoint[] = [];
  let curT = 0;
  for (const [t0, t1] of intervals) {
    if (t0 > curT + 1e-4) {
      steppedEdgePts.push({ x: a.x + dx * t0, y: a.y + dy * t0 });
    }
    steppedEdgePts.push({
      x: a.x + dx * t0 + nx * depthPx,
      y: a.y + dy * t0 + ny * depthPx,
    });
    steppedEdgePts.push({
      x: a.x + dx * t1 + nx * depthPx,
      y: a.y + dy * t1 + ny * depthPx,
    });
    if (t1 < 1 - 1e-4) {
      steppedEdgePts.push({ x: a.x + dx * t1, y: a.y + dy * t1 });
    }
    curT = t1;
  }

  let candidateLocal: FloorPlanPoint[] = [];
  if (intervals[0][0] > 1e-4) {
    candidateLocal.push({ x: a.x, y: a.y });
  }
  candidateLocal.push(...steppedEdgePts);
  for (let k = 1; k < n; k++) {
    const pIdx = (idx + k) % n;
    if (k === 1 && intervals[intervals.length - 1][1] >= 1 - 1e-4) {
      continue; // B corner replaced by extruded point
    }
    candidateLocal.push({ x: pts[pIdx].x, y: pts[pIdx].y });
  }

  // If outward extrusion could intersect another wing, fuse cleanly with unionTwoPolygons
  if (depthPx > 0 && rawWorld.length >= 3) {
    let fused: FloorPlanPoint[] = ensurePositiveAreaOrder(rawWorld);
    const baseOverlap = 0.25;
    let unionOk = true;
    for (const [t0, t1] of intervals) {
      const la0 = { x: a.x + dx * t0 - nx * baseOverlap, y: a.y + dy * t0 - ny * baseOverlap };
      const la1 = { x: a.x + dx * t1 - nx * baseOverlap, y: a.y + dy * t1 - ny * baseOverlap };
      const lb1 = { x: a.x + dx * t1 + nx * depthPx, y: a.y + dy * t1 + ny * depthPx };
      const lb0 = { x: a.x + dx * t0 + nx * depthPx, y: a.y + dy * t0 + ny * depthPx };
      const worldWing = [la0, la1, lb1, lb0].map((p) =>
        rotatePtAround(p, { x: room.cx, y: room.cy }, room.rotationDeg)
      );
      const u = unionTwoPolygons(fused, worldWing);
      if (u) {
        fused = u;
      } else {
        unionOk = false;
        break;
      }
    }
    if (unionOk) {
      const simplifiedWorld = simplifyCollinearPolygon(fused);
      const nextCenter = computeCentroid(simplifiedWorld);
      const nextLocal = simplifiedWorld.map((wp) =>
        rotatePtAround(wp, nextCenter, -room.rotationDeg)
      );
      return {
        shapeType: 'polygon',
        cx: nextCenter.x,
        cy: nextCenter.y,
        points: ensurePositiveAreaOrder(nextLocal),
        rotationDeg: room.rotationDeg,
      };
    }
  }

  const cleanedLocal = simplifyCollinearPolygon(candidateLocal);
  if (cleanedLocal.length < 3) return null;
  const recentered = recenterPolygonWithRotation(
    cleanedLocal,
    { x: room.cx, y: room.cy },
    room.rotationDeg
  );
  return {
    shapeType: 'polygon',
    cx: recentered.cx,
    cy: recentered.cy,
    points: ensurePositiveAreaOrder(recentered.points),
    rotationDeg: room.rotationDeg,
  };
}

/**
 * Sutherland-Hodgman clip of a polygon against an axis-aligned rectangle [minX, maxX] x [minY, maxY].
 */
function clipPolygonToAxisRect(
  pts: FloorPlanPoint[],
  minX: number,
  maxX: number,
  minY: number,
  maxY: number
): FloorPlanPoint[] {
  if (pts.length < 3 || maxX <= minX || maxY <= minY) return [];

  const clipEdge = (
    poly: FloorPlanPoint[],
    inside: (p: FloorPlanPoint) => boolean,
    intersect: (a: FloorPlanPoint, b: FloorPlanPoint) => FloorPlanPoint
  ): FloorPlanPoint[] => {
    if (poly.length === 0) return [];
    const out: FloorPlanPoint[] = [];
    let prev = poly[poly.length - 1];
    let prevIn = inside(prev);
    for (const curr of poly) {
      const currIn = inside(curr);
      if (currIn) {
        if (!prevIn) out.push(intersect(prev, curr));
        out.push(curr);
      } else if (prevIn) {
        out.push(intersect(prev, curr));
      }
      prev = curr;
      prevIn = currIn;
    }
    return out;
  };

  let cur = pts;
  cur = clipEdge(
    cur,
    (p) => p.x >= minX - 1e-6,
    (a, b) => {
      const t = Math.abs(b.x - a.x) < EPS ? 0 : (minX - a.x) / (b.x - a.x);
      return { x: minX, y: a.y + t * (b.y - a.y) };
    }
  );
  cur = clipEdge(
    cur,
    (p) => p.x <= maxX + 1e-6,
    (a, b) => {
      const t = Math.abs(b.x - a.x) < EPS ? 0 : (maxX - a.x) / (b.x - a.x);
      return { x: maxX, y: a.y + t * (b.y - a.y) };
    }
  );
  cur = clipEdge(
    cur,
    (p) => p.y >= minY - 1e-6,
    (a, b) => {
      const t = Math.abs(b.y - a.y) < EPS ? 0 : (minY - a.y) / (b.y - a.y);
      return { x: a.x + t * (b.x - a.x), y: minY };
    }
  );
  cur = clipEdge(
    cur,
    (p) => p.y <= maxY + 1e-6,
    (a, b) => {
      const t = Math.abs(b.y - a.y) < EPS ? 0 : (maxY - a.y) / (b.y - a.y);
      return { x: a.x + t * (b.x - a.x), y: maxY };
    }
  );

  return simplifyCollinearPolygon(cur);
}

export interface SubdividedPolygonCell {
  cx: number;
  cy: number;
  points: FloorPlanPoint[];
  rotationDeg: number;
  widthPx: number;
  heightPx: number;
  row: number;
  col: number;
}

/**
 * Subdivide any polygon (including extruded L/T/U shapes) into grid sub-polygons
 * using custom normalized split positions [0..1] across its local bounding box.
 */
export function computeSubdividedPolygonsWithSplits(
  room: FloorPlanRoom,
  colSplits: number[],
  rowSplits: number[],
  cols: number,
  rows: number,
  wallGapPx = 0
): SubdividedPolygonCell[] {
  if (room.shapeType !== 'polygon' || !room.points || room.points.length < 3) return [];
  const box = getWorldPolygonBoundingBox(room.points);
  const totalW = Math.max(12, box.maxX - box.minX);
  const totalH = Math.max(12, box.maxY - box.minY);

  const safeCols = Math.max(1, Math.min(12, Math.round(cols)));
  const safeRows = Math.max(1, Math.min(12, Math.round(rows)));

  const uBounds = buildSplitBounds(colSplits, safeCols, Math.min(0.08, 8 / Math.max(20, totalW)));
  const vBounds = buildSplitBounds(rowSplits, safeRows, Math.min(0.08, 8 / Math.max(20, totalH)));

  const gapX = safeCols > 1 ? Math.max(0, Math.min(wallGapPx, (totalW - safeCols * 8) / (safeCols - 1))) : 0;
  const gapY = safeRows > 1 ? Math.max(0, Math.min(wallGapPx, (totalH - safeRows * 8) / (safeRows - 1))) : 0;

  const out: SubdividedPolygonCell[] = [];
  for (let r = 0; r < safeRows; r++) {
    const rawY0 = box.minY + vBounds[r] * totalH + (r > 0 ? gapY / 2 : 0);
    const rawY1 = box.minY + vBounds[r + 1] * totalH - (r < safeRows - 1 ? gapY / 2 : 0);
    if (rawY1 - rawY0 < 4) continue;

    for (let c = 0; c < safeCols; c++) {
      const rawX0 = box.minX + uBounds[c] * totalW + (c > 0 ? gapX / 2 : 0);
      const rawX1 = box.minX + uBounds[c + 1] * totalW - (c < safeCols - 1 ? gapX / 2 : 0);
      if (rawX1 - rawX0 < 4) continue;

      const clipped = clipPolygonToAxisRect(room.points, rawX0, rawX1, rawY0, rawY1);
      if (clipped.length < 3 || Math.abs(signedArea2(clipped)) < 18) continue;

      const cBox = getWorldPolygonBoundingBox(clipped);
      const recentered = recenterPolygonWithRotation(
        clipped,
        { x: room.cx, y: room.cy },
        room.rotationDeg
      );
      out.push({
        cx: recentered.cx,
        cy: recentered.cy,
        points: ensurePositiveAreaOrder(recentered.points),
        rotationDeg: room.rotationDeg,
        widthPx: cBox.maxX - cBox.minX,
        heightPx: cBox.maxY - cBox.minY,
        row: r,
        col: c,
      });
    }
  }

  return out;
}

/**
 * Normalize circle sector divider ray angles in degrees [0..360), sorted ascending.
 */
export function normalizeAngleSplitsDeg(
  angles: number[],
  sectors: number,
  minSpanDeg = 12
): number[] {
  const safeSectors = Math.max(1, Math.min(16, Math.round(sectors)));
  if (safeSectors <= 1) return [];
  const step = 360 / safeSectors;
  const fallback = Array.from({ length: safeSectors }, (_, i) => Number((i * step).toFixed(2)));
  if (!angles || angles.length !== safeSectors) return fallback;

  const norm = angles
    .map((a) => (((Number.isFinite(a) ? a : 0) % 360) + 360) % 360)
    .sort((a, b) => a - b);

  const effMin = Math.min(minSpanDeg, 300 / safeSectors);
  const out: number[] = [];
  for (let i = 0; i < safeSectors; i++) {
    const prev = i === 0 ? -Infinity : out[i - 1] + effMin;
    const maxAllow = Math.min(
      359.5,
      360 - (safeSectors - i) * effMin + (i === 0 ? 0 : out[0])
    );
    let val = norm[i];
    if (i > 0) val = Math.max(prev, Math.min(maxAllow, val));
    else val = Math.max(0, Math.min(360 - safeSectors * effMin, val));
    out.push(val);
  }
  return out;
}

export interface SubdividedCircleWedge {
  cx: number;
  cy: number;
  points: FloorPlanPoint[];
  rotationDeg: number;
  sectorIdx: number;
  ringIdx: number;
  a0Deg: number;
  a1Deg: number;
  rInner: number;
  rOuter: number;
  midAngleDeg: number;
  midRadius: number;
}

/**
 * Subdivide a circle into pie wedges / concentric annular ring sector polygons.
 */
export function computeSubdividedCircleWedges(
  room: FloorPlanRoom,
  sectors: number,
  rings: number,
  angleSplitsDeg: number[],
  ringSplits: number[],
  wallGapPx = 0
): SubdividedCircleWedge[] {
  if (room.shapeType !== 'circle') return [];
  const R = Math.max(8, room.radiusPx || 40);
  const safeSectors = Math.max(1, Math.min(16, Math.round(sectors)));
  const safeRings = Math.max(1, Math.min(4, Math.round(rings)));

  const rayAngles =
    safeSectors > 1 ? normalizeAngleSplitsDeg(angleSplitsDeg, safeSectors) : [0];
  const rBounds = buildSplitBounds(ringSplits, safeRings, 0.14);
  const gapR = safeRings > 1 ? Math.max(0, Math.min(wallGapPx, R * 0.15)) : 0;

  const out: SubdividedCircleWedge[] = [];

  for (let ri = 0; ri < safeRings; ri++) {
    const rInner = Math.max(0, rBounds[ri] * R + (ri > 0 ? gapR / 2 : 0));
    const rOuter = Math.max(rInner + 4, rBounds[ri + 1] * R - (ri < safeRings - 1 ? gapR / 2 : 0));

    if (safeSectors === 1) {
      // Full ring or disk approximated smoothly
      const segs = 36;
      const pts: FloorPlanPoint[] = [];
      for (let k = 0; k < segs; k++) {
        const rad = (k / segs) * Math.PI * 2;
        pts.push({ x: room.cx + Math.cos(rad) * rOuter, y: room.cy + Math.sin(rad) * rOuter });
      }
      if (rInner > 2) {
        // Keyhole bridge for annular ring polygon
        pts.push({ x: room.cx + rOuter, y: room.cy });
        for (let k = segs; k >= 0; k--) {
          const rad = (k / segs) * Math.PI * 2;
          pts.push({ x: room.cx + Math.cos(rad) * rInner, y: room.cy + Math.sin(rad) * rInner });
        }
      }
      const c = computeCentroid(pts);
      out.push({
        cx: c.x,
        cy: c.y,
        points: ensurePositiveAreaOrder(pts),
        rotationDeg: 0,
        sectorIdx: 0,
        ringIdx: ri,
        a0Deg: 0,
        a1Deg: 360,
        rInner,
        rOuter,
        midAngleDeg: 0,
        midRadius: (rInner + rOuter) / 2,
      });
      continue;
    }

    for (let si = 0; si < safeSectors; si++) {
      const a0 = rayAngles[si];
      const nextA = si === safeSectors - 1 ? rayAngles[0] + 360 : rayAngles[si + 1];
      const span = Math.max(8, nextA - a0);
      const halfGapDeg =
        wallGapPx > 0
          ? Math.min(span * 0.2, ((wallGapPx / 2) / Math.max(12, (rInner + rOuter) / 2)) * (180 / Math.PI))
          : 0;
      const startDeg = a0 + halfGapDeg;
      const endDeg = nextA - halfGapDeg;
      const steps = Math.max(4, Math.ceil((endDeg - startDeg) / 9));

      const pts: FloorPlanPoint[] = [];
      for (let k = 0; k <= steps; k++) {
        const deg = startDeg + ((endDeg - startDeg) * k) / steps;
        const rad = (deg * Math.PI) / 180;
        pts.push({
          x: room.cx + Math.cos(rad) * rOuter,
          y: room.cy + Math.sin(rad) * rOuter,
        });
      }
      if (rInner > 2) {
        for (let k = steps; k >= 0; k--) {
          const deg = startDeg + ((endDeg - startDeg) * k) / steps;
          const rad = (deg * Math.PI) / 180;
          pts.push({
            x: room.cx + Math.cos(rad) * rInner,
            y: room.cy + Math.sin(rad) * rInner,
          });
        }
      } else {
        pts.push({ x: room.cx, y: room.cy });
      }

      const cleaned = simplifyCollinearPolygon(pts, 0.12);
      const midDeg = (startDeg + endDeg) / 2;
      const midRad = (midDeg * Math.PI) / 180;
      const midR = rInner > 2 ? (rInner + rOuter) / 2 : rOuter * 0.58;
      const c = {
        x: room.cx + Math.cos(midRad) * midR,
        y: room.cy + Math.sin(midRad) * midR,
      };
      out.push({
        cx: c.x,
        cy: c.y,
        points: ensurePositiveAreaOrder(cleaned),
        rotationDeg: 0,
        sectorIdx: si,
        ringIdx: ri,
        a0Deg: a0,
        a1Deg: nextA,
        rInner,
        rOuter,
        midAngleDeg: midDeg,
        midRadius: midR,
      });
    }
  }

  return out;
}


