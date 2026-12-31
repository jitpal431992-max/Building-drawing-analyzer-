import type {
  AreaMeasurement,
  CalibrationState,
  CompassDirection,
  DetectedRoom,
  DirectionBreakdownEntry,
  DrawingTextHint,
  ManualDimension,
  PartitionHvacSpan,
  PartitionHvacStatus,
  PlanLabel,
  Point,
  RoomPartitionHvacNeighbor,
  RoomScheduleRow,
  ScheduleSummaryMetrics,
  SnapResult,
  UnitType,
  WallKind,
  WallOpening,
  WallSegment,
} from '../types/floorplan';

const METERS_TO_UNIT: Record<UnitType, number> = {
  m: 1,
  cm: 100,
  mm: 1000,
  ft: 3.280839895,
};

export function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function midpoint(a: Point, b: Point): Point {
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
  };
}

export function metersToUnit(meters: number, unit: UnitType): number {
  return meters * METERS_TO_UNIT[unit];
}

export function unitToMeters(value: number, unit: UnitType): number {
  return value / METERS_TO_UNIT[unit];
}

export function pixelsToMeters(pixels: number, pxPerMeter: number): number {
  if (pxPerMeter <= 0) return 0;
  return pixels / pxPerMeter;
}

export function metersToPixels(meters: number, pxPerMeter: number): number {
  return meters * pxPerMeter;
}

export function formatDimension(
  pixels: number,
  pxPerMeter: number,
  unit: UnitType,
  isCalibrated = true
): string {
  const meters = pixelsToMeters(pixels, pxPerMeter);
  const val = metersToUnit(meters, unit);

  let formatted: string;
  if (unit === 'm') {
    formatted = `${val.toFixed(2)} m`;
  } else if (unit === 'cm') {
    formatted = `${val.toFixed(0)} cm`;
  } else if (unit === 'mm') {
    formatted = `${Math.round(val)} mm`;
  } else {
    // Feet & inches or decimal feet
    const totalInches = meters * 39.3700787;
    const feet = Math.floor(totalInches / 12);
    const inches = Math.round(totalInches % 12);
    if (inches === 12) {
      formatted = `${feet + 1}' 0"`;
    } else {
      formatted = `${feet}' ${inches}"`;
    }
  }

  return isCalibrated ? formatted : `~${formatted}`;
}

export function formatArea(areaMetersSq: number, unit: UnitType): string {
  if (unit === 'ft') {
    const sqFt = areaMetersSq * 10.7639104;
    return `${sqFt.toFixed(1)} sq ft`;
  }
  return `${areaMetersSq.toFixed(1)} m²`;
}

export function computeCalibration(
  pointA: Point,
  pointB: Point,
  realDistanceValue: number,
  unit: UnitType,
  previousCalibration: CalibrationState
): CalibrationState {
  const pxDist = distance(pointA, pointB);
  const meters = unitToMeters(realDistanceValue, unit);
  if (pxDist <= 0 || meters <= 0) {
    return previousCalibration;
  }
  const pxPerMeter = pxDist / meters;
  return {
    ...previousCalibration,
    isCalibrated: true,
    pxPerMeter,
    unit,
    referenceStart: pointA,
    referenceEnd: pointB,
    referenceMeters: meters,
  };
}

/**
 * When recalibrating after walls have already been drawn:
 * - If keepDimensions is true, scale wall & label coordinates by (newPxPerMeter / oldPxPerMeter)
 *   around anchor so every wall retains its exact physical dimension in meters.
 * - If keepDimensions is false, geometry stays aligned to the underlay image pixels and
 *   the reported dimensions update to match the new calibration scale.
 */
export function rescaleGeometryForCalibration(
  walls: WallSegment[],
  oldPxPerMeter: number,
  newPxPerMeter: number,
  anchor: Point = { x: 0, y: 0 }
): WallSegment[] {
  if (oldPxPerMeter <= 0 || newPxPerMeter <= 0) return walls;
  const factor = newPxPerMeter / oldPxPerMeter;
  if (Math.abs(factor - 1) < 1e-6) return walls;

  return walls.map((wall) => ({
    ...wall,
    start: {
      x: anchor.x + (wall.start.x - anchor.x) * factor,
      y: anchor.y + (wall.start.y - anchor.y) * factor,
    },
    end: {
      x: anchor.x + (wall.end.x - anchor.x) * factor,
      y: anchor.y + (wall.end.y - anchor.y) * factor,
    },
  }));
}

export function resizeWallToLength(
  wall: WallSegment,
  targetValueInUnit: number,
  unit: UnitType,
  pxPerMeter: number,
  anchor: 'start' | 'center' = 'start'
): WallSegment {
  const targetMeters = unitToMeters(targetValueInUnit, unit);
  const targetPixels = metersToPixels(targetMeters, pxPerMeter);
  if (targetPixels <= 1) return wall;

  const dx = wall.end.x - wall.start.x;
  const dy = wall.end.y - wall.start.y;
  const currentLen = Math.hypot(dx, dy);
  const ux = currentLen > 1e-6 ? dx / currentLen : 1;
  const uy = currentLen > 1e-6 ? dy / currentLen : 0;

  if (anchor === 'center') {
    const mid = midpoint(wall.start, wall.end);
    const half = targetPixels / 2;
    return {
      ...wall,
      start: { x: mid.x - ux * half, y: mid.y - uy * half },
      end: { x: mid.x + ux * half, y: mid.y + uy * half },
    };
  }

  return {
    ...wall,
    end: {
      x: wall.start.x + ux * targetPixels,
      y: wall.start.y + uy * targetPixels,
    },
  };
}

export function closestPointOnSegment(
  p: Point,
  a: Point,
  b: Point
): { point: Point; t: number; dist: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) {
    return { point: { ...a }, t: 0, dist: distance(p, a) };
  }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  const proj = { x: a.x + t * dx, y: a.y + t * dy };
  return { point: proj, t, dist: distance(p, proj) };
}

export function snapPoint(
  cursor: Point,
  walls: WallSegment[],
  options: {
    snapEnabled?: boolean;
    snapToEndpoints: boolean;
    autoWeldCorners?: boolean;
    snapToGrid: boolean;
    orthoLock: boolean;
    gridSizePx: number;
    endpointTolerancePx: number;
    anchorPoint?: Point | null;
    excludeWallId?: string | null;
    extraSnapPoints?: Point[];
  }
): SnapResult {
  if (options.snapEnabled === false) {
    return {
      point: { ...cursor },
      snapType: 'none',
    };
  }

  const candidateWalls = options.excludeWallId
    ? walls.filter((w) => w.id !== options.excludeWallId)
    : walls;

  // 1. Endpoint & Midpoint snap take highest priority (also active when autoWeldCorners is enabled)
  if (options.snapToEndpoints || options.autoWeldCorners) {
    let bestEndpoint: Point | null = null;
    let bestDist = options.endpointTolerancePx;
    let snappedWallId: string | undefined;

    for (const wall of candidateWalls) {
      const dStart = distance(cursor, wall.start);
      if (dStart <= bestDist) {
        bestDist = dStart;
        bestEndpoint = { ...wall.start };
        snappedWallId = wall.id;
      }
      const dEnd = distance(cursor, wall.end);
      if (dEnd <= bestDist) {
        bestDist = dEnd;
        bestEndpoint = { ...wall.end };
        snappedWallId = wall.id;
      }
    }

    if (options.snapToEndpoints && options.extraSnapPoints) {
      for (const extra of options.extraSnapPoints) {
        const de = distance(cursor, extra);
        if (de < bestDist) {
          bestDist = de;
          bestEndpoint = { ...extra };
          snappedWallId = undefined;
        }
      }
    }

    if (bestEndpoint) {
      return {
        point: bestEndpoint,
        snapType: 'endpoint',
        snappedWallId,
        welded: Boolean(options.autoWeldCorners && snappedWallId),
      };
    }
  }

  if (options.snapToEndpoints) {
    // Midpoint snap
    let bestMid: Point | null = null;
    let bestMidDist = options.endpointTolerancePx * 0.72;
    let midWallId: string | undefined;
    for (const wall of candidateWalls) {
      const m = midpoint(wall.start, wall.end);
      const dm = distance(cursor, m);
      if (dm <= bestMidDist) {
        bestMidDist = dm;
        bestMid = m;
        midWallId = wall.id;
      }
    }
    if (bestMid) {
      return {
        point: bestMid,
        snapType: 'midpoint',
        snappedWallId: midWallId,
      };
    }

    // Check segment T-junction snap
    let bestSegPoint: Point | null = null;
    let bestSegDist = options.endpointTolerancePx * 0.85;
    let segWallId: string | undefined;

    for (const wall of candidateWalls) {
      const proj = closestPointOnSegment(cursor, wall.start, wall.end);
      if (proj.dist <= bestSegDist && proj.t > 0.02 && proj.t < 0.98) {
        bestSegDist = proj.dist;
        bestSegPoint = proj.point;
        segWallId = wall.id;
      }
    }

    if (bestSegPoint) {
      return {
        point: bestSegPoint,
        snapType: 'segment',
        snappedWallId: segWallId,
      };
    }
  }

  let working = { ...cursor };
  let snapType: SnapResult['snapType'] = 'none';
  const guideLines: Array<{ from: Point; to: Point }> = [];

  // 2. Orthogonal / 45-degree lock from anchor point
  let orthoMode: 'none' | 'h' | 'v' | 'diag' = 'none';
  if (options.orthoLock && options.anchorPoint) {
    const dx = working.x - options.anchorPoint.x;
    const dy = working.y - options.anchorPoint.y;
    const len = Math.hypot(dx, dy);
    if (len > 4) {
      const angle = Math.atan2(dy, dx);
      const step = Math.PI / 4; // 45 degrees
      const nearest = Math.round(angle / step) * step;
      if (Math.abs(angle - nearest) < (14 * Math.PI) / 180) {
        working = {
          x: options.anchorPoint.x + Math.cos(nearest) * len,
          y: options.anchorPoint.y + Math.sin(nearest) * len,
        };
        snapType = 'ortho';
        const deg = Math.round(((nearest * 180) / Math.PI + 360) % 180);
        if (deg === 0 || deg === 180) orthoMode = 'h';
        else if (deg === 90) orthoMode = 'v';
        else orthoMode = 'diag';
      }
    }
  }

  // 3. Axis-extension snap to existing endpoints (helps close rectangles & align opposing walls)
  if (options.snapToEndpoints && candidateWalls.length > 0) {
    const axisTol = options.endpointTolerancePx * 0.85;
    let bestAlignX: { val: number; refPt: Point; dist: number } | null = null;
    let bestAlignY: { val: number; refPt: Point; dist: number } | null = null;

    for (const wall of candidateWalls) {
      for (const ep of [wall.start, wall.end]) {
        const dx = Math.abs(working.x - ep.x);
        const dy = Math.abs(working.y - ep.y);
        if (dx <= axisTol && (!bestAlignX || dx < bestAlignX.dist)) {
          bestAlignX = { val: ep.x, refPt: ep, dist: dx };
        }
        if (dy <= axisTol && (!bestAlignY || dy < bestAlignY.dist)) {
          bestAlignY = { val: ep.y, refPt: ep, dist: dy };
        }
      }
    }

    if (orthoMode === 'h' && bestAlignX) {
      working.x = bestAlignX.val;
      snapType = 'axis';
      guideLines.push({ from: bestAlignX.refPt, to: { ...working } });
    } else if (orthoMode === 'v' && bestAlignY) {
      working.y = bestAlignY.val;
      snapType = 'axis';
      guideLines.push({ from: bestAlignY.refPt, to: { ...working } });
    } else if (orthoMode === 'none') {
      if (bestAlignX) {
        working.x = bestAlignX.val;
        snapType = 'axis';
        guideLines.push({ from: bestAlignX.refPt, to: { ...working } });
      }
      if (bestAlignY) {
        working.y = bestAlignY.val;
        snapType = 'axis';
        guideLines.push({ from: bestAlignY.refPt, to: { ...working } });
      }
    }
  }

  // 4. Grid snap (only if not already snapped to an endpoint axis)
  if (options.snapToGrid && options.gridSizePx > 0 && snapType !== 'axis') {
    if (snapType === 'ortho' && options.anchorPoint) {
      const dx = Math.abs(working.x - options.anchorPoint.x);
      const dy = Math.abs(working.y - options.anchorPoint.y);
      if (dx > dy) {
        working.x = Math.round(working.x / options.gridSizePx) * options.gridSizePx;
      } else {
        working.y = Math.round(working.y / options.gridSizePx) * options.gridSizePx;
      }
    } else {
      working = {
        x: Math.round(working.x / options.gridSizePx) * options.gridSizePx,
        y: Math.round(working.y / options.gridSizePx) * options.gridSizePx,
      };
      snapType = 'grid';
    }
  }

  return {
    point: working,
    snapType,
    guideLines: guideLines.length > 0 ? guideLines : undefined,
  };
}

export function segmentIntersection(
  a1: Point,
  a2: Point,
  b1: Point,
  b2: Point
): Point | null {
  const dax = a2.x - a1.x;
  const day = a2.y - a1.y;
  const dbx = b2.x - b1.x;
  const dby = b2.y - b1.y;
  const denom = dax * dby - day * dbx;
  if (Math.abs(denom) < 1e-8) return null;

  const t = ((b1.x - a1.x) * dby - (b1.y - a1.y) * dbx) / denom;
  const u = ((b1.x - a1.x) * day - (b1.y - a1.y) * dax) / denom;

  if (t >= -1e-4 && t <= 1 + 1e-4 && u >= -1e-4 && u <= 1 + 1e-4) {
    return {
      x: a1.x + Math.max(0, Math.min(1, t)) * dax,
      y: a1.y + Math.max(0, Math.min(1, t)) * day,
    };
  }
  return null;
}

export function polygonSignedArea(poly: Point[]): number {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const curr = poly[i];
    const next = poly[(i + 1) % poly.length];
    sum += curr.x * next.y - next.x * curr.y;
  }
  return sum / 2;
}

export function polygonCentroid(poly: Point[]): Point {
  const area = polygonSignedArea(poly);
  if (Math.abs(area) < 1e-6) {
    const avg = poly.reduce(
      (acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }),
      { x: 0, y: 0 }
    );
    return { x: avg.x / Math.max(1, poly.length), y: avg.y / Math.max(1, poly.length) };
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const p0 = poly[i];
    const p1 = poly[(i + 1) % poly.length];
    const cross = p0.x * p1.y - p1.x * p0.y;
    cx += (p0.x + p1.x) * cross;
    cy += (p0.y + p1.y) * cross;
  }
  return {
    x: cx / (6 * area),
    y: cy / (6 * area),
  };
}

export function pointInPolygon(pt: Point, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Finds an interior label point maximizing clearance from all enclosing walls
 * (approximate pole of inaccessibility so room labels never overlap wall badges).
 */
function findInteriorLabelPoint(poly: Point[]): Point {
  const centroid = polygonCentroid(poly);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of poly) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }

  const minEdgeDist = (pt: Point): number => {
    let best = Infinity;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const d = closestPointOnSegment(pt, a, b).dist;
      if (d < best) best = d;
    }
    return best;
  };

  let bestPoint = pointInPolygon(centroid, poly) ? centroid : poly[0];
  let bestDist = pointInPolygon(centroid, poly) ? minEdgeDist(centroid) : -1;

  const steps = 10;
  for (let iy = 1; iy < steps; iy++) {
    for (let ix = 1; ix < steps; ix++) {
      const candidate = {
        x: minX + ((maxX - minX) * ix) / steps,
        y: minY + ((maxY - minY) * iy) / steps,
      };
      if (pointInPolygon(candidate, poly)) {
        const d = minEdgeDist(candidate);
        if (d > bestDist) {
          bestDist = d;
          bestPoint = candidate;
        }
      }
    }
  }
  return bestPoint;
}

function suggestRoomName(areaMetersSq: number, widthM: number, heightM: number, index: number): string {
  const aspect = Math.max(widthM, heightM) / Math.max(0.1, Math.min(widthM, heightM));
  if (aspect >= 2.7 && areaMetersSq < 12) {
    return `Hallway ${index}`;
  }
  if (areaMetersSq < 4.2) {
    return `Bath / Utility`;
  }
  if (areaMetersSq >= 22) {
    return `Living / Main Room`;
  }
  if (areaMetersSq >= 12 && areaMetersSq < 22) {
    return `Bedroom ${index}`;
  }
  return `Room ${index}`;
}

/**
 * Insets a closed room centerline polygon inward by half the thickness of each
 * enclosing wall segment, yielding the inner-wall-to-inner-wall carpet polygon.
 */
export function computeCarpetPolygon(
  poly: Point[],
  walls: WallSegment[],
  pxPerMeter: number,
  matchTolerancePx = 10
): Point[] {
  if (poly.length < 3 || pxPerMeter <= 0 || walls.length === 0) {
    return poly;
  }

  const rawSigned = polygonSignedArea(poly);
  if (Math.abs(rawSigned) < 1e-3) return poly;
  const inwardSign = rawSigned >= 0 ? 1 : -1;

  const n = poly.length;
  const edges: Array<{
    a: Point;
    b: Point;
    ux: number;
    uy: number;
    nx: number;
    ny: number;
    halfThickPx: number;
  }> = [];

  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const ux = dx / len;
    const uy = dy / len;
    // Inward unit normal
    const nx = -uy * inwardSign;
    const ny = ux * inwardSign;

    const mid = midpoint(a, b);
    let bestWall: WallSegment | null = null;
    let bestDist = matchTolerancePx;
    for (const w of walls) {
      const wdx = w.end.x - w.start.x;
      const wdy = w.end.y - w.start.y;
      const wlen = Math.hypot(wdx, wdy);
      if (wlen < 1e-6) continue;
      const dot = Math.abs((ux * wdx + uy * wdy) / wlen);
      if (dot < 0.85) continue;
      const proj = closestPointOnSegment(mid, w.start, w.end);
      if (proj.dist <= bestDist) {
        bestDist = proj.dist;
        bestWall = w;
      }
    }

    const halfThickPx = bestWall
      ? metersToPixels(bestWall.thicknessMeters, pxPerMeter) / 2
      : 0;
    edges.push({ a, b, ux, uy, nx, ny, halfThickPx });
  }

  if (edges.length < 3) return poly;

  const insetPoly: Point[] = [];
  const m = edges.length;
  for (let i = 0; i < m; i++) {
    const prev = edges[(i - 1 + m) % m];
    const curr = edges[i];
    const v = curr.a;

    const pPrev = {
      x: v.x + prev.nx * prev.halfThickPx,
      y: v.y + prev.ny * prev.halfThickPx,
    };
    const pCurr = {
      x: v.x + curr.nx * curr.halfThickPx,
      y: v.y + curr.ny * curr.halfThickPx,
    };

    const denom = prev.ux * curr.uy - prev.uy * curr.ux;
    if (Math.abs(denom) < 1e-4) {
      const avgHalf = (prev.halfThickPx + curr.halfThickPx) / 2;
      insetPoly.push({
        x: v.x + curr.nx * avgHalf,
        y: v.y + curr.ny * avgHalf,
      });
      continue;
    }

    const dx = pCurr.x - pPrev.x;
    const dy = pCurr.y - pPrev.y;
    const t = (dx * curr.uy - dy * curr.ux) / denom;
    const inter = {
      x: pPrev.x + t * prev.ux,
      y: pPrev.y + t * prev.uy,
    };

    const maxHalf = Math.max(prev.halfThickPx, curr.halfThickPx);
    const maxDist = maxHalf * 3.5;
    if (maxDist > 0 && distance(inter, v) > maxDist) {
      const vx = inter.x - v.x;
      const vy = inter.y - v.y;
      const vLen = Math.hypot(vx, vy) || 1;
      insetPoly.push({
        x: v.x + (vx / vLen) * maxDist,
        y: v.y + (vy / vLen) * maxDist,
      });
    } else {
      insetPoly.push(inter);
    }
  }

  // Guard against complete collapse when wall thickness exceeds room width
  const insetSigned = polygonSignedArea(insetPoly);
  if (insetSigned * rawSigned <= 0 || Math.abs(insetSigned) < 1e-3) {
    return poly;
  }

  return insetPoly;
}

/**
 * Extracts enclosed architectural rooms from wall segments using planar graph face traversal.
 * Automatically splits T-junctions and crossing wall segments so interior partitions subdivide outer walls.
 */
export function detectClosedRooms(
  walls: WallSegment[],
  pxPerMeter: number,
  snapTolerancePx = 8
): DetectedRoom[] {
  if (walls.length < 3 || pxPerMeter <= 0) return [];

  // 1. Collect all vertices & split points (intersections + T-junctions)
  const rawSegments: Array<{ a: Point; b: Point }> = walls
    .filter((w) => distance(w.start, w.end) > 2)
    .map((w) => ({ a: { ...w.start }, b: { ...w.end } }));

  const splitPointsPerSeg: Point[][] = rawSegments.map((s) => [s.a, s.b]);

  for (let i = 0; i < rawSegments.length; i++) {
    for (let j = i + 1; j < rawSegments.length; j++) {
      const s1 = rawSegments[i];
      const s2 = rawSegments[j];
      const inter = segmentIntersection(s1.a, s1.b, s2.a, s2.b);
      if (inter) {
        splitPointsPerSeg[i].push(inter);
        splitPointsPerSeg[j].push(inter);
      }
      // T-junction: endpoints of s2 near s1, and vice versa
      for (const ep of [s2.a, s2.b]) {
        const proj = closestPointOnSegment(ep, s1.a, s1.b);
        if (proj.dist <= snapTolerancePx) {
          splitPointsPerSeg[i].push(proj.point);
        }
      }
      for (const ep of [s1.a, s1.b]) {
        const proj = closestPointOnSegment(ep, s2.a, s2.b);
        if (proj.dist <= snapTolerancePx) {
          splitPointsPerSeg[j].push(proj.point);
        }
      }
    }
  }

  // 2. Cluster vertices within snapTolerancePx
  const nodes: Point[] = [];
  const getNodeId = (pt: Point): number => {
    for (let i = 0; i < nodes.length; i++) {
      if (distance(pt, nodes[i]) <= snapTolerancePx) {
        return i;
      }
    }
    nodes.push({ x: pt.x, y: pt.y });
    return nodes.length - 1;
  };

  // 3. Build undirected edges from split sub-segments
  const edgeKeys = new Set<string>();
  const adjacency = new Map<number, number[]>();

  const addUndirectedEdge = (u: number, v: number) => {
    if (u === v) return;
    const min = Math.min(u, v);
    const max = Math.max(u, v);
    const key = `${min}:${max}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    if (!adjacency.has(u)) adjacency.set(u, []);
    if (!adjacency.has(v)) adjacency.set(v, []);
    adjacency.get(u)!.push(v);
    adjacency.get(v)!.push(u);
  };

  for (let i = 0; i < rawSegments.length; i++) {
    const seg = rawSegments[i];
    const pts = splitPointsPerSeg[i];
    const dx = seg.b.x - seg.a.x;
    const dy = seg.b.y - seg.a.y;
    const lenSq = dx * dx + dy * dy || 1;
    pts.sort((p1, p2) => {
      const t1 = ((p1.x - seg.a.x) * dx + (p1.y - seg.a.y) * dy) / lenSq;
      const t2 = ((p2.x - seg.a.x) * dx + (p2.y - seg.a.y) * dy) / lenSq;
      return t1 - t2;
    });

    for (let k = 0; k < pts.length - 1; k++) {
      const u = getNodeId(pts[k]);
      const v = getNodeId(pts[k + 1]);
      addUndirectedEdge(u, v);
    }
  }

  // 4. Prune degree <= 1 nodes iteratively (cannot form closed rooms)
  let changed = true;
  while (changed) {
    changed = false;
    for (const [nodeId, neighbors] of adjacency.entries()) {
      if (neighbors.length <= 1) {
        for (const n of neighbors) {
          const nList = adjacency.get(n);
          if (nList) {
            adjacency.set(
              n,
              nList.filter((x) => x !== nodeId)
            );
          }
        }
        adjacency.delete(nodeId);
        changed = true;
      }
    }
  }

  if (adjacency.size < 3) return [];

  // 5. Sort neighbors around each node by outgoing angle (-PI..PI)
  const sortedNeighbors = new Map<number, number[]>();
  for (const [u, neighbors] of adjacency.entries()) {
    const pU = nodes[u];
    const sorted = [...neighbors].sort((a, b) => {
      const angA = Math.atan2(nodes[a].y - pU.y, nodes[a].x - pU.x);
      const angB = Math.atan2(nodes[b].y - pU.y, nodes[b].x - pU.x);
      return angA - angB;
    });
    sortedNeighbors.set(u, sorted);
  }

  // 6. Half-edge minimal face traversal
  const visitedHalfEdges = new Set<string>();
  const faces: Point[][] = [];

  for (const [u, neighbors] of sortedNeighbors.entries()) {
    for (const v of neighbors) {
      const startKey = `${u}->${v}`;
      if (visitedHalfEdges.has(startKey)) continue;

      const cycleNodes: number[] = [];
      let currU = u;
      let currV = v;
      let steps = 0;
      let closed = false;

      while (steps < 500) {
        steps++;
        const heKey = `${currU}->${currV}`;
        if (visitedHalfEdges.has(heKey)) {
          if (currU === u && currV === v && cycleNodes.length >= 3) {
            closed = true;
          }
          break;
        }
        visitedHalfEdges.add(heKey);
        cycleNodes.push(currU);

        // Next half-edge from currV: find currU in sortedNeighbors[currV], take previous (CCW-minimal interior turn)
        const vNeighbors = sortedNeighbors.get(currV);
        if (!vNeighbors || vNeighbors.length === 0) break;
        const backIndex = vNeighbors.indexOf(currU);
        if (backIndex === -1) break;
        const nextIndex = (backIndex - 1 + vNeighbors.length) % vNeighbors.length;
        const nextW = vNeighbors[nextIndex];
        currU = currV;
        currV = nextW;
      }

      if (closed && cycleNodes.length >= 3) {
        const poly = cycleNodes.map((idx) => nodes[idx]);
        const signedArea = polygonSignedArea(poly);
        // In screen coordinates (Y-down), minimal interior faces with backIndex - 1 have positive signed area,
        // while the infinite outer boundary has negative signed area.
        if (signedArea > 100) {
          faces.push(poly);
        }
      }
    }
  }

  // Convert faces to DetectedRoom objects and filter tiny sliver artifacts (< 0.4 m²)
  const rooms: DetectedRoom[] = [];
  let roomIdx = 1;
  for (const poly of faces) {
    const centerlineAreaPx = Math.abs(polygonSignedArea(poly));
    const centerlineAreaMetersSq = centerlineAreaPx / (pxPerMeter * pxPerMeter);
    if (centerlineAreaMetersSq < 0.4) continue;

    const carpetPolygon = computeCarpetPolygon(
      poly,
      walls,
      pxPerMeter,
      Math.max(8, snapTolerancePx)
    );
    const hasInset = carpetPolygon !== poly;
    const carpetAreaPx = hasInset
      ? Math.abs(polygonSignedArea(carpetPolygon))
      : centerlineAreaPx;
    const carpetAreaMetersSq = carpetAreaPx / (pxPerMeter * pxPerMeter);

    const boundsPoly = hasInset ? carpetPolygon : poly;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of boundsPoly) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }

    const widthMeters = (maxX - minX) / pxPerMeter;
    const heightMeters = (maxY - minY) / pxPerMeter;

    rooms.push({
      id: `room-${roomIdx}`,
      polygon: poly,
      carpetPolygon,
      centroid: findInteriorLabelPoint(boundsPoly),
      areaMetersSq: carpetAreaMetersSq,
      centerlineAreaMetersSq,
      widthMeters,
      heightMeters,
      suggestedName: suggestRoomName(carpetAreaMetersSq, widthMeters, heightMeters, roomIdx),
    });
    roomIdx++;
  }

  return rooms;
}

export function formatRoomDimensionsPair(
  widthMeters: number,
  heightMeters: number,
  unit: UnitType
): string {
  const w = metersToUnit(widthMeters, unit);
  const h = metersToUnit(heightMeters, unit);
  if (unit === 'm') {
    return `${w.toFixed(2)} × ${h.toFixed(2)} m`;
  }
  if (unit === 'ft') {
    return `${w.toFixed(1)} × ${h.toFixed(1)} ft`;
  }
  return `${Math.round(w)} × ${Math.round(h)} ${unit}`;
}

export function computeAreaMeasurementMetrics(
  points: Point[],
  pxPerMeter: number,
  unit: UnitType,
  isCalibrated = true
): {
  areaPx: number;
  areaMetersSq: number;
  areaFormatted: string;
  widthMeters: number;
  heightMeters: number;
  dimensionsFormatted: string;
  perimeterMeters: number;
  centroid: Point;
} {
  if (points.length < 3 || pxPerMeter <= 0) {
    return {
      areaPx: 0,
      areaMetersSq: 0,
      areaFormatted: formatArea(0, unit),
      widthMeters: 0,
      heightMeters: 0,
      dimensionsFormatted: formatRoomDimensionsPair(0, 0, unit),
      perimeterMeters: 0,
      centroid: points[0] ?? { x: 0, y: 0 },
    };
  }
  const areaPx = Math.abs(polygonSignedArea(points));
  const areaMetersSq = areaPx / (pxPerMeter * pxPerMeter);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let perimPx = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const next = points[(i + 1) % points.length];
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
    perimPx += distance(p, next);
  }
  const widthMeters = (maxX - minX) / pxPerMeter;
  const heightMeters = (maxY - minY) / pxPerMeter;
  const rawFormatted = formatArea(areaMetersSq, unit);
  return {
    areaPx,
    areaMetersSq,
    areaFormatted: isCalibrated ? rawFormatted : `~${rawFormatted}`,
    widthMeters,
    heightMeters,
    dimensionsFormatted: formatRoomDimensionsPair(widthMeters, heightMeters, unit),
    perimeterMeters: perimPx / pxPerMeter,
    centroid: polygonCentroid(points),
  };
}

export const COMPASS_DIRECTIONS: CompassDirection[] = [
  'N',
  'NE',
  'E',
  'SE',
  'S',
  'SW',
  'W',
  'NW',
];

const COMPASS_ORDER = new Map<CompassDirection, number>(
  COMPASS_DIRECTIONS.map((dir, idx) => [dir, idx])
);

function sortCompassDirections(dirs: Iterable<CompassDirection>): CompassDirection[] {
  return Array.from(new Set(dirs)).sort(
    (a, b) => (COMPASS_ORDER.get(a) ?? 0) - (COMPASS_ORDER.get(b) ?? 0)
  );
}

export function normalizeNorthAngle(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  return ((deg % 360) + 360) % 360;
}

/**
 * Maps an outward-facing 2D normal vector (screen coordinates: +x right, -y up)
 * to one of the 8 cardinal/intercardinal compass directions, adjusted by manual northAngleDeg
 * (0° = top of sheet is North; positive values rotate North clockwise).
 */
export function vectorToCompassDirection(
  nx: number,
  ny: number,
  northAngleDeg = 0
): CompassDirection {
  const len = Math.hypot(nx, ny);
  if (len < 1e-9) return 'N';
  const vecDeg = ((Math.atan2(nx, -ny) * 180) / Math.PI + 360) % 360;
  const relDeg = ((vecDeg - normalizeNorthAngle(northAngleDeg)) % 360 + 360) % 360;
  return COMPASS_DIRECTIONS[Math.round(relDeg / 45) % 8];
}

export function computePlanCenter(walls: WallSegment[]): Point {
  if (walls.length === 0) return { x: 0, y: 0 };
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const w of walls) {
    minX = Math.min(minX, w.start.x, w.end.x);
    maxX = Math.max(maxX, w.start.x, w.end.x);
    minY = Math.min(minY, w.start.y, w.end.y);
    maxY = Math.max(maxY, w.start.y, w.end.y);
  }
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}

/**
 * Computes the unit normal pointing outward from a wall segment.
 * Uses adjacent closed room polygons when available (pointing away from room interior),
 * falling back to pointing away from the overall plan center.
 */
export function computeWallOutwardNormal(
  wall: WallSegment,
  rooms: DetectedRoom[],
  planCenter: Point
): Point {
  const dx = wall.end.x - wall.start.x;
  const dy = wall.end.y - wall.start.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return { x: 0, y: -1 };

  const ux = dx / len;
  const uy = dy / len;
  const n1 = { x: -uy, y: ux };
  const n2 = { x: uy, y: -ux };
  const mid = midpoint(wall.start, wall.end);

  if (rooms.length > 0) {
    const probe = 6;
    const p1 = { x: mid.x + n1.x * probe, y: mid.y + n1.y * probe };
    const p2 = { x: mid.x + n2.x * probe, y: mid.y + n2.y * probe };
    const in1 = rooms.some((r) => pointInPolygon(p1, r.polygon));
    const in2 = rooms.some((r) => pointInPolygon(p2, r.polygon));
    if (in1 && !in2) return n2;
    if (in2 && !in1) return n1;
  }

  const toOutX = mid.x - planCenter.x;
  const toOutY = mid.y - planCenter.y;
  return n1.x * toOutX + n1.y * toOutY >= 0 ? n1 : n2;
}

export function getWallCompassDirection(
  wall: WallSegment,
  rooms: DetectedRoom[],
  planCenter: Point,
  northAngleDeg = 0
): CompassDirection {
  const n = computeWallOutwardNormal(wall, rooms, planCenter);
  return vectorToCompassDirection(n.x, n.y, northAngleDeg);
}

export function computeOpeningAreaSqM(
  opening: Pick<WallOpening, 'kind' | 'widthMeters' | 'heightMeters'>
): number {
  const defaultHeight = opening.kind === 'door' ? 2.1 : 1.2;
  const h = opening.heightMeters ?? defaultHeight;
  return Math.max(0, opening.widthMeters * h);
}

function createEmptyDirectionRecord(): Record<CompassDirection, number> {
  return {
    N: 0,
    NE: 0,
    E: 0,
    SE: 0,
    S: 0,
    SW: 0,
    W: 0,
    NW: 0,
  };
}

function computeMiteredWallAreaMap(
  walls: WallSegment[],
  pxPerMeter: number
): Map<string, number> {
  const areaById = new Map<string, number>();
  if (walls.length === 0 || pxPerMeter <= 0) return areaById;

  const mitered = computeMiteredWallPolygons(walls, {
    pxPerMeter,
    showWallThickness: true,
    minOuterPx: 0,
    minInnerPx: 0,
    includeOuterCore: false,
    weldEpsilonPx: 1.5,
  });

  const pxPerSqM = pxPerMeter * pxPerMeter;
  for (let i = 0; i < walls.length; i++) {
    const w = walls[i];
    const geom = mitered[i];
    const lenPx = distance(w.start, w.end);
    const fallbackAreaSqM = (lenPx / pxPerMeter) * w.thicknessMeters;
    const polyAreaSqM =
      geom && geom.polygon.length >= 3
        ? Math.abs(polygonSignedArea(geom.polygon)) / pxPerSqM
        : fallbackAreaSqM;
    areaById.set(w.id, polyAreaSqM > 1e-6 ? polyAreaSqM : fallbackAreaSqM);
  }
  return areaById;
}

/**
 * Computes plan-wide Room Schedule envelope & opening totals, separated by compass direction:
 * - Outer wall and inner wall footprint areas (using mitered non-overlapping polygons)
 * - Direction-wise outer wall counts & areas (N, NE, E, SE, S, SW, W, NW)
 * - Direction-wise window counts & areas
 * - Door count and total area
 */
export function computeScheduleSummary(
  walls: WallSegment[],
  openings: WallOpening[],
  rooms: DetectedRoom[],
  pxPerMeter: number,
  northAngleDeg = 0
): ScheduleSummaryMetrics {
  const outerWallDirectionAreas = createEmptyDirectionRecord();
  const outerWallDirectionCounts = createEmptyDirectionRecord();
  const windowDirectionAreas = createEmptyDirectionRecord();
  const windowDirectionCounts = createEmptyDirectionRecord();

  const planCenter = computePlanCenter(walls);
  const wallMap = new Map(walls.map((w) => [w.id, w]));
  const wallAreaById = computeMiteredWallAreaMap(walls, pxPerMeter);

  let outerWallCount = 0;
  let innerWallCount = 0;
  let outerWallAreaSqM = 0;
  let innerWallAreaSqM = 0;
  const outerDirSet = new Set<CompassDirection>();

  for (const w of walls) {
    const areaSqM = wallAreaById.get(w.id) ?? 0;
    if (w.kind === 'outer') {
      outerWallCount++;
      outerWallAreaSqM += areaSqM;
      const dir = getWallCompassDirection(w, rooms, planCenter, northAngleDeg);
      outerDirSet.add(dir);
      outerWallDirectionAreas[dir] += areaSqM;
      outerWallDirectionCounts[dir] += 1;
    } else {
      innerWallCount++;
      innerWallAreaSqM += areaSqM;
    }
  }

  let windowCount = 0;
  let windowAreaSqM = 0;
  const windowDirSet = new Set<CompassDirection>();
  let doorCount = 0;
  let doorAreaSqM = 0;

  for (const op of openings) {
    const hostWall = wallMap.get(op.wallId);
    if (!hostWall) continue;
    const opArea = computeOpeningAreaSqM(op);
    if (op.kind === 'window') {
      const dir = getWallCompassDirection(hostWall, rooms, planCenter, northAngleDeg);
      windowCount++;
      windowAreaSqM += opArea;
      windowDirSet.add(dir);
      windowDirectionCounts[dir] += 1;
      windowDirectionAreas[dir] += opArea;
    } else {
      doorCount++;
      doorAreaSqM += opArea;
    }
  }

  const directionBreakdown: DirectionBreakdownEntry[] = COMPASS_DIRECTIONS.filter(
    (dir) => outerWallDirectionCounts[dir] > 0 || windowDirectionCounts[dir] > 0
  ).map((dir) => ({
    direction: dir,
    outerWallCount: outerWallDirectionCounts[dir],
    outerWallAreaSqM: outerWallDirectionAreas[dir],
    windowCount: windowDirectionCounts[dir],
    windowAreaSqM: windowDirectionAreas[dir],
  }));

  return {
    outerWallCount,
    innerWallCount,
    outerWallAreaSqM,
    innerWallAreaSqM,
    outerWallDirections: sortCompassDirections(outerDirSet),
    outerWallDirectionAreas,
    outerWallDirectionCounts,
    windowCount,
    windowAreaSqM,
    windowDirections: sortCompassDirections(windowDirSet),
    windowDirectionAreas,
    windowDirectionCounts,
    directionBreakdown,
    doorCount,
    doorAreaSqM,
  };
}

function collectRoomWallAndOpeningMetadata(
  room: DetectedRoom,
  rooms: DetectedRoom[],
  walls: WallSegment[],
  openings: WallOpening[],
  planCenter: Point,
  pxPerMeter: number,
  northAngleDeg = 0,
  wallAreaById?: Map<string, number>
): Pick<
  RoomScheduleRow,
  | 'outerWallDirections'
  | 'outerWallAreaSqM'
  | 'outerWallAreaByDir'
  | 'innerWallAreaSqM'
  | 'windowSummary'
  | 'doorSummary'
> {
  if (walls.length === 0 || room.polygon.length < 3) {
    return {};
  }

  const matchedWalls = new Set<WallSegment>();
  const wallFractionById = new Map<string, number>();
  const poly = room.polygon;

  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const ux = dx / len;
    const uy = dy / len;
    const edgeMid = midpoint(a, b);

    for (const w of walls) {
      const wdx = w.end.x - w.start.x;
      const wdy = w.end.y - w.start.y;
      const wlen = Math.hypot(wdx, wdy);
      if (wlen < 1e-6) continue;
      const dot = Math.abs((ux * wdx + uy * wdy) / wlen);
      if (dot < 0.85) continue;
      const projMid = closestPointOnSegment(edgeMid, w.start, w.end);
      const wallMidProj = closestPointOnSegment(midpoint(w.start, w.end), a, b);
      if (projMid.dist <= 10 || wallMidProj.dist <= 10) {
        matchedWalls.add(w);
        const wLenSq = wdx * wdx + wdy * wdy;
        const ta = ((a.x - w.start.x) * wdx + (a.y - w.start.y) * wdy) / wLenSq;
        const tb = ((b.x - w.start.x) * wdx + (b.y - w.start.y) * wdy) / wLenSq;
        const tMin = Math.max(0, Math.min(ta, tb));
        const tMax = Math.min(1, Math.max(ta, tb));
        const overlapFrac = Math.max(0, tMax - tMin);
        const effectiveFrac =
          overlapFrac > 1e-4 ? overlapFrac : Math.min(1, len / wlen);
        const prev = wallFractionById.get(w.id) ?? 0;
        wallFractionById.set(w.id, Math.min(1, prev + effectiveFrac));
      }
    }
  }

  const outerDirSet = new Set<CompassDirection>();
  const outerWallAreaByDir: Partial<Record<CompassDirection, number>> = {};
  let outerWallAreaSqM = 0;
  let innerWallAreaSqM = 0;

  for (const w of matchedWalls) {
    const fullArea =
      wallAreaById?.get(w.id) ??
      (pxPerMeter > 0
        ? (distance(w.start, w.end) / pxPerMeter) * w.thicknessMeters
        : 0);
    const frac = wallFractionById.get(w.id) ?? 1;
    const attributedArea = fullArea * frac;

    if (w.kind === 'outer') {
      const dir = getWallCompassDirection(w, rooms, planCenter, northAngleDeg);
      outerDirSet.add(dir);
      outerWallAreaSqM += attributedArea;
      outerWallAreaByDir[dir] = (outerWallAreaByDir[dir] ?? 0) + attributedArea;
    } else {
      innerWallAreaSqM += attributedArea;
    }
  }

  let winCount = 0;
  let winArea = 0;
  const winDirSet = new Set<CompassDirection>();
  const winCountByDir: Partial<Record<CompassDirection, number>> = {};
  const winAreaByDir: Partial<Record<CompassDirection, number>> = {};
  let doorCount = 0;
  let doorArea = 0;

  if (openings.length > 0 && matchedWalls.size > 0) {
    const matchedWallMap = new Map(Array.from(matchedWalls).map((w) => [w.id, w]));
    for (const op of openings) {
      const host = matchedWallMap.get(op.wallId);
      if (!host) continue;
      const opCenter = {
        x: host.start.x + (host.end.x - host.start.x) * op.t,
        y: host.start.y + (host.end.y - host.start.y) * op.t,
      };
      // Confirm opening sits along this room's boundary edges (important when a long wall spans 2 rooms)
      let onRoomEdge = false;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        if (closestPointOnSegment(opCenter, a, b).dist <= 10) {
          onRoomEdge = true;
          break;
        }
      }
      if (!onRoomEdge) continue;

      const opArea = computeOpeningAreaSqM(op);
      if (op.kind === 'window') {
        const dir = getWallCompassDirection(host, rooms, planCenter, northAngleDeg);
        winCount++;
        winArea += opArea;
        winDirSet.add(dir);
        winCountByDir[dir] = (winCountByDir[dir] ?? 0) + 1;
        winAreaByDir[dir] = (winAreaByDir[dir] ?? 0) + opArea;
      } else {
        doorCount++;
        doorArea += opArea;
      }
    }
  }

  return {
    outerWallDirections:
      outerDirSet.size > 0 ? sortCompassDirections(outerDirSet) : undefined,
    outerWallAreaSqM: outerDirSet.size > 0 ? outerWallAreaSqM : undefined,
    outerWallAreaByDir: outerDirSet.size > 0 ? outerWallAreaByDir : undefined,
    innerWallAreaSqM: innerWallAreaSqM > 1e-6 ? innerWallAreaSqM : undefined,
    windowSummary:
      winCount > 0
        ? {
            count: winCount,
            areaMetersSq: winArea,
            directions: sortCompassDirections(winDirSet),
            countByDir: winCountByDir,
            areaByDir: winAreaByDir,
          }
        : undefined,
    doorSummary:
      doorCount > 0
        ? {
            count: doorCount,
            areaMetersSq: doorArea,
          }
        : undefined,
  };
}

export function getPartitionHvacPalette(status: PartitionHvacStatus): {
  stroke: string;
  badgeBg: string;
  badgeBorder: string;
  badgeText: string;
  dashed: boolean;
} {
  switch (status) {
    case 'both-yes':
      return {
        stroke: '#059669',
        badgeBg: '#ECFDF5',
        badgeBorder: '#059669',
        badgeText: '#065F46',
        dashed: false,
      };
    case 'one-yes-one-no':
      return {
        stroke: '#D97706',
        badgeBg: '#FFFBEB',
        badgeBorder: '#D97706',
        badgeText: '#92400E',
        dashed: true,
      };
    case 'one-yes-one-untagged':
      return {
        stroke: '#E11D48',
        badgeBg: '#FFF1F2',
        badgeBorder: '#E11D48',
        badgeText: '#9F1239',
        dashed: true,
      };
    case 'both-no':
      return {
        stroke: '#64748B',
        badgeBg: '#F1F5F9',
        badgeBorder: '#64748B',
        badgeText: '#334155',
        dashed: false,
      };
    case 'one-no-one-untagged':
      return {
        stroke: '#64748B',
        badgeBg: '#F8FAFC',
        badgeBorder: '#94A3B8',
        badgeText: '#475569',
        dashed: true,
      };
    case 'single-room-yes':
    case 'single-room-no':
      return {
        stroke: '#64748B',
        badgeBg: '#F8FAFC',
        badgeBorder: '#94A3B8',
        badgeText: '#475569',
        dashed: true,
      };
    default:
      return {
        stroke: '#475569',
        badgeBg: '#FFFFFF',
        badgeBorder: '#CBD5E1',
        badgeText: '#334155',
        dashed: false,
      };
  }
}

export function getPartitionHvacBadgeLabel(
  span: PartitionHvacSpan,
  focusedRoomId?: string | null
): string {
  if (!span.hasTaggedSide) return '';
  if (focusedRoomId && (span.roomAId === focusedRoomId || span.roomBId === focusedRoomId)) {
    const otherRoomId = span.roomAId === focusedRoomId ? span.roomBId : span.roomAId;
    const otherHvac = span.roomAId === focusedRoomId ? span.roomBHvac : span.roomAHvac;
    if (!otherRoomId) return 'Other: Open side';
    if (otherHvac === true) return 'Other: HVAC Yes';
    if (otherHvac === false) return 'Other: No HVAC';
    return 'Other: Untagged';
  }
  switch (span.status) {
    case 'both-yes':
      return 'Both HVAC: Yes';
    case 'one-yes-one-no':
      return 'HVAC: 1 Yes · 1 No';
    case 'one-yes-one-untagged':
      return 'HVAC: 1 Yes · 1 Untagged';
    case 'both-no':
      return 'Both HVAC: No';
    case 'one-no-one-untagged':
      return 'HVAC: 1 No · 1 Untagged';
    case 'single-room-yes':
      return 'HVAC: Yes | Open';
    case 'single-room-no':
      return 'HVAC: No | Open';
    default:
      return '';
  }
}

function classifyPartitionHvacStatus(
  roomAId: string | null,
  roomBId: string | null,
  hvacA: boolean | undefined,
  hvacB: boolean | undefined
): PartitionHvacStatus {
  if (roomAId && roomBId) {
    if (hvacA === true && hvacB === true) return 'both-yes';
    if ((hvacA === true && hvacB === false) || (hvacA === false && hvacB === true)) {
      return 'one-yes-one-no';
    }
    if (
      (hvacA === true && hvacB === undefined) ||
      (hvacA === undefined && hvacB === true)
    ) {
      return 'one-yes-one-untagged';
    }
    if (hvacA === false && hvacB === false) return 'both-no';
    if (
      (hvacA === false && hvacB === undefined) ||
      (hvacA === undefined && hvacB === false)
    ) {
      return 'one-no-one-untagged';
    }
    return 'untagged';
  }
  const singleHvac = roomAId ? hvacA : roomBId ? hvacB : undefined;
  if (singleHvac === true) return 'single-room-yes';
  if (singleHvac === false) return 'single-room-no';
  return 'untagged';
}

/**
 * Splits every inner partition wall at T-junctions/crossings and probes both sides
 * to report whether the neighboring room sharing that partition has HVAC tagged.
 */
export function analyzeInnerPartitionHvac(
  walls: WallSegment[],
  rooms: DetectedRoom[],
  roomHvacTags: Record<string, boolean>,
  pxPerMeter = 100
): PartitionHvacSpan[] {
  if (walls.length === 0 || rooms.length === 0) return [];

  const spans: PartitionHvacSpan[] = [];
  const snapTolPx = 10;

  for (const w of walls) {
    if (w.kind !== 'inner') continue;
    const dx = w.end.x - w.start.x;
    const dy = w.end.y - w.start.y;
    const len = Math.hypot(dx, dy);
    if (len < 4) continue;
    const lenSq = len * len;
    const ux = dx / len;
    const uy = dy / len;
    const n1 = { x: -uy, y: ux };
    const n2 = { x: uy, y: -ux };

    // Collect split parameters along this inner partition from T-junctions & intersections
    const rawTs: number[] = [0, 1];
    for (const other of walls) {
      if (other.id === w.id) continue;
      const inter = segmentIntersection(w.start, w.end, other.start, other.end);
      if (inter) {
        const t = ((inter.x - w.start.x) * dx + (inter.y - w.start.y) * dy) / lenSq;
        if (t > 0.02 && t < 0.98) rawTs.push(t);
      }
      for (const ep of [other.start, other.end]) {
        const proj = closestPointOnSegment(ep, w.start, w.end);
        if (proj.dist <= snapTolPx && proj.t > 0.02 && proj.t < 0.98) {
          rawTs.push(proj.t);
        }
      }
    }

    rawTs.sort((a, b) => a - b);
    const mergedTs: number[] = [rawTs[0]];
    for (let i = 1; i < rawTs.length; i++) {
      if (rawTs[i] - mergedTs[mergedTs.length - 1] > 0.025) {
        mergedTs.push(rawTs[i]);
      }
    }
    if (mergedTs[mergedTs.length - 1] < 0.999) {
      mergedTs.push(1);
    }

    const baseProbe = Math.max(
      8,
      (pxPerMeter > 0 ? metersToPixels(w.thicknessMeters, pxPerMeter) / 2 : 5) + 5
    );
    const findRoomAtProbe = (origin: Point, normal: Point): DetectedRoom | null => {
      for (const d of [baseProbe, baseProbe + 10, 6]) {
        const probe = { x: origin.x + normal.x * d, y: origin.y + normal.y * d };
        const found = rooms.find((r) => pointInPolygon(probe, r.polygon));
        if (found) return found;
      }
      return null;
    };

    const wallSpans: PartitionHvacSpan[] = [];
    for (let i = 0; i < mergedTs.length - 1; i++) {
      const tStart = mergedTs[i];
      const tEnd = mergedTs[i + 1];
      if ((tEnd - tStart) * len < 4) continue;
      const tMid = (tStart + tEnd) / 2;
      const spanMid = { x: w.start.x + dx * tMid, y: w.start.y + dy * tMid };
      const rA = findRoomAtProbe(spanMid, n1);
      const rB = findRoomAtProbe(spanMid, n2);
      const roomAId = rA?.id ?? null;
      const roomBId = rB && rB.id !== roomAId ? rB.id : null;
      const roomAHvac =
        roomAId && Object.prototype.hasOwnProperty.call(roomHvacTags, roomAId)
          ? roomHvacTags[roomAId]
          : undefined;
      const roomBHvac =
        roomBId && Object.prototype.hasOwnProperty.call(roomHvacTags, roomBId)
          ? roomHvacTags[roomBId]
          : undefined;
      const status = classifyPartitionHvacStatus(roomAId, roomBId, roomAHvac, roomBHvac);
      const hasTaggedSide = roomAHvac !== undefined || roomBHvac !== undefined;
      const start = { x: w.start.x + dx * tStart, y: w.start.y + dy * tStart };
      const end = { x: w.start.x + dx * tEnd, y: w.start.y + dy * tEnd };

      const prev = wallSpans[wallSpans.length - 1];
      if (
        prev &&
        prev.roomAId === roomAId &&
        prev.roomBId === roomBId
      ) {
        prev.tEnd = tEnd;
        prev.end = end;
        prev.midpoint = midpoint(prev.start, end);
      } else {
        wallSpans.push({
          wallId: w.id,
          tStart,
          tEnd,
          start,
          end,
          midpoint: spanMid,
          roomAId,
          roomBId,
          roomAHvac,
          roomBHvac,
          status,
          hasTaggedSide,
        });
      }
    }

    spans.push(...wallSpans);
  }

  return spans;
}

/**
 * Matches detected closed rooms with any manual or auto labels placed inside them,
 * applies any manual AreaMeasurement overrides linked to a room, attaches HVAC tags
 * and inner-partition neighbor HVAC status, and appends standalone AreaMeasurements.
 */
export function buildRoomScheduleRows(
  rooms: DetectedRoom[],
  labels: PlanLabel[],
  unit: UnitType,
  drawingHints: DrawingTextHint[] = [],
  areaMeasurements: AreaMeasurement[] = [],
  pxPerMeter = 100,
  walls: WallSegment[] = [],
  openings: WallOpening[] = [],
  northAngleDeg = 0,
  roomHvacTags: Record<string, boolean> = {}
): RoomScheduleRow[] {
  const roomIdSet = new Set(rooms.map((r) => r.id));
  const planCenter = computePlanCenter(walls);
  const wallAreaById = computeMiteredWallAreaMap(walls, pxPerMeter);

  const labelByRoomId = new Map<string, string>();
  const matchedByRoomId = new Map<string, PlanLabel | undefined>();
  for (const room of rooms) {
    const insideManual = labels.find(
      (l) => l.source === 'manual' && pointInPolygon(l.position, room.polygon)
    );
    const insideAuto = labels.find(
      (l) => l.source === 'auto' && pointInPolygon(l.position, room.polygon)
    );
    const matched = insideManual ?? insideAuto;
    matchedByRoomId.set(room.id, matched);
    const override = areaMeasurements.find(
      (m) => m.targetRoomId === room.id && m.points.length >= 3
    );
    const baseLabel =
      matched?.text ?? resolveRoomNameFromDrawing(room, drawingHints, []);
    labelByRoomId.set(room.id, override?.label?.trim() || baseLabel);
  }

  const partitionSpans = analyzeInnerPartitionHvac(
    walls,
    rooms,
    roomHvacTags,
    pxPerMeter
  );

  const getNeighborsForRoom = (roomId: string): RoomPartitionHvacNeighbor[] => {
    const neighbors: RoomPartitionHvacNeighbor[] = [];
    const seen = new Set<string>();
    for (const span of partitionSpans) {
      if (span.roomAId === roomId || span.roomBId === roomId) {
        const otherId = span.roomAId === roomId ? span.roomBId : span.roomAId;
        const otherHvac = span.roomAId === roomId ? span.roomBHvac : span.roomAHvac;
        const key = `${span.wallId}:${otherId ?? 'open'}`;
        if (seen.has(key)) continue;
        seen.add(key);
        neighbors.push({
          wallId: span.wallId,
          neighborRoomId: otherId,
          neighborLabel: otherId
            ? labelByRoomId.get(otherId) ?? otherId
            : 'Open side',
          neighborHvac: otherHvac,
        });
      }
    }
    return neighbors;
  };

  const rows: RoomScheduleRow[] = rooms.map((room) => {
    const matched = matchedByRoomId.get(room.id);
    const baseLabel =
      matched?.text ?? resolveRoomNameFromDrawing(room, drawingHints, []);
    const hvac = Object.prototype.hasOwnProperty.call(roomHvacTags, room.id)
      ? roomHvacTags[room.id]
      : undefined;
    const hvacNeighbors = getNeighborsForRoom(room.id);

    const meta = collectRoomWallAndOpeningMetadata(
      room,
      rooms,
      walls,
      openings,
      planCenter,
      pxPerMeter,
      northAngleDeg,
      wallAreaById
    );

    const override = areaMeasurements.find(
      (m) => m.targetRoomId === room.id && m.points.length >= 3
    );

    if (override) {
      const m = computeAreaMeasurementMetrics(override.points, pxPerMeter, unit, true);
      return {
        room,
        label: override.label?.trim() || baseLabel,
        matchedLabelId: matched?.id,
        dimensionsFormatted: m.dimensionsFormatted,
        areaFormatted: formatArea(m.areaMetersSq, unit),
        areaMetersSq: m.areaMetersSq,
        isMeasuredOverride: true,
        areaMeasurementId: override.id,
        hvac,
        hvacNeighbors: hvacNeighbors.length > 0 ? hvacNeighbors : undefined,
        ...meta,
      };
    }

    return {
      room,
      label: baseLabel,
      matchedLabelId: matched?.id,
      dimensionsFormatted: formatRoomDimensionsPair(
        room.widthMeters,
        room.heightMeters,
        unit
      ),
      areaFormatted: formatArea(room.areaMetersSq, unit),
      areaMetersSq: room.areaMetersSq,
      hvac,
      hvacNeighbors: hvacNeighbors.length > 0 ? hvacNeighbors : undefined,
      ...meta,
    };
  });

  let standaloneIdx = 1;
  for (const am of areaMeasurements) {
    if (am.points.length < 3) continue;
    const isLinkedToExistingRoom = Boolean(am.targetRoomId && roomIdSet.has(am.targetRoomId));
    if (isLinkedToExistingRoom) continue;

    const m = computeAreaMeasurementMetrics(am.points, pxPerMeter, unit, true);
    const fallbackName = `Measured Area ${standaloneIdx}`;
    const label = am.label?.trim() || fallbackName;
    standaloneIdx++;

    const syntheticRoom: DetectedRoom = {
      id: am.id,
      polygon: am.points,
      carpetPolygon: am.points,
      centroid: m.centroid,
      areaMetersSq: m.areaMetersSq,
      centerlineAreaMetersSq: m.areaMetersSq,
      widthMeters: m.widthMeters,
      heightMeters: m.heightMeters,
      suggestedName: label,
    };

    const hvac = Object.prototype.hasOwnProperty.call(roomHvacTags, am.id)
      ? roomHvacTags[am.id]
      : undefined;

    rows.push({
      room: syntheticRoom,
      label,
      dimensionsFormatted: m.dimensionsFormatted,
      areaFormatted: formatArea(m.areaMetersSq, unit),
      areaMetersSq: m.areaMetersSq,
      isMeasuredOverride: true,
      areaMeasurementId: am.id,
      isStandaloneArea: true,
      hvac,
    });
  }

  return rows;
}

/**
 * Finds the nearest wall segment to snap a door or window opening onto,
 * clamping normalized t so the opening fits within the wall bounds.
 */
export function findWallForOpeningPlacement(
  pt: Point,
  walls: WallSegment[],
  openingWidthMeters: number,
  pxPerMeter: number,
  maxDistPx = 22
): { wall: WallSegment; t: number; point: Point } | null {
  let bestWall: WallSegment | null = null;
  let bestT = 0.5;
  let bestPoint: Point = pt;
  let bestDist = maxDistPx;

  for (const wall of walls) {
    const wallLenPx = distance(wall.start, wall.end);
    if (wallLenPx < 12) continue;
    const proj = closestPointOnSegment(pt, wall.start, wall.end);
    if (proj.dist <= bestDist) {
      bestDist = proj.dist;
      bestWall = wall;
      const halfOpeningPx = metersToPixels(openingWidthMeters, pxPerMeter) / 2;
      const minT = Math.min(0.45, halfOpeningPx / wallLenPx);
      const maxT = Math.max(0.55, 1 - minT);
      const clampedT = Math.max(minT, Math.min(maxT, proj.t));
      bestT = clampedT;
      bestPoint = {
        x: wall.start.x + (wall.end.x - wall.start.x) * clampedT,
        y: wall.start.y + (wall.end.y - wall.start.y) * clampedT,
      };
    }
  }

  if (!bestWall) return null;
  return { wall: bestWall, t: bestT, point: bestPoint };
}

/**
 * Aligns a wall cleanly to horizontal (0 deg) or vertical (90 deg) around its midpoint,
 * preserving its exact calibrated length.
 */
export function alignWallToAxis(
  wall: WallSegment,
  axis: 'horizontal' | 'vertical'
): WallSegment {
  const len = distance(wall.start, wall.end);
  if (len < 1) return wall;
  const mid = midpoint(wall.start, wall.end);
  if (axis === 'horizontal') {
    const dir = wall.end.x >= wall.start.x ? 1 : -1;
    return {
      ...wall,
      start: { x: mid.x - (dir * len) / 2, y: mid.y },
      end: { x: mid.x + (dir * len) / 2, y: mid.y },
    };
  }
  const dir = wall.end.y >= wall.start.y ? 1 : -1;
  return {
    ...wall,
    start: { x: mid.x, y: mid.y - (dir * len) / 2 },
    end: { x: mid.x, y: mid.y + (dir * len) / 2 },
  };
}

/**
 * Splits a wall cleanly at its midpoint into two connected segments.
 */
export function splitWallAtMidpoint(
  wall: WallSegment,
  newIdA: string,
  newIdB: string
): [WallSegment, WallSegment] {
  const mid = midpoint(wall.start, wall.end);
  return [
    {
      ...wall,
      id: newIdA,
      end: { ...mid },
    },
    {
      ...wall,
      id: newIdB,
      start: { ...mid },
    },
  ];
}

/**
 * Resolves the best room name for each detected closed room using text labels
 * found inside the drawing (manual labels, drawing text hints, or SVG text nodes).
 */
export function resolveRoomNameFromDrawing(
  room: DetectedRoom,
  drawingHints: DrawingTextHint[],
  manualLabels: PlanLabel[]
): string {
  const insideManual = manualLabels.find((l) =>
    pointInPolygon(l.position, room.polygon)
  );
  if (insideManual) return insideManual.text;

  const insideHint = drawingHints.find((h) =>
    pointInPolygon(h.position, room.polygon)
  );
  if (insideHint) return insideHint.text;

  // Fallback: check if any hint sits very close to the room centroid if polygon barely missed
  let nearestHint: DrawingTextHint | null = null;
  let nearestDist = Infinity;
  for (const h of drawingHints) {
    const d = distance(h.position, room.centroid);
    if (d < nearestDist) {
      nearestDist = d;
      nearestHint = h;
    }
  }
  if (nearestHint && nearestDist < 36) {
    return nearestHint.text;
  }

  return room.suggestedName;
}

/**
 * Extracts text annotations and their coordinates from an uploaded SVG floor plan.
 */
export function extractSvgTextHints(svgMarkup: string): DrawingTextHint[] {
  const hints: DrawingTextHint[] = [];
  const textTagRegex = /<text\b([^>]*)>([\s\S]*?)<\/text>/gi;
  let match: RegExpExecArray | null;

  while ((match = textTagRegex.exec(svgMarkup)) !== null) {
    const attrs = match[1];
    const inner = match[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (!inner || /^\d+(\.\d+)?\s*(m|cm|mm|ft|m²|sq\s*ft)?$/i.test(inner)) {
      continue;
    }
    const xMatch = /\bx\s*=\s*["']([-+]?\d*\.?\d+)["']/i.exec(attrs);
    const yMatch = /\by\s*=\s*["']([-+]?\d*\.?\d+)["']/i.exec(attrs);
    if (xMatch && yMatch) {
      const x = parseFloat(xMatch[1]);
      const y = parseFloat(yMatch[1]);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        hints.push({ text: inner, position: { x, y } });
      }
    }
  }
  return hints;
}

function scanlineSpanAtY(poly: Point[], y: number, refX: number): [number, number] {
  const xs: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
      const t = (y - a.y) / (b.y - a.y);
      xs.push(a.x + t * (b.x - a.x));
    }
  }
  xs.sort((u, v) => u - v);
  for (let i = 0; i + 1 < xs.length; i += 2) {
    if (refX >= xs[i] - 1e-3 && refX <= xs[i + 1] + 1e-3) {
      return [xs[i], xs[i + 1]];
    }
  }
  if (xs.length >= 2) {
    return [xs[0], xs[1]];
  }
  return [refX, refX];
}

function scanlineSpanAtX(poly: Point[], x: number, refY: number): [number, number] {
  const ys: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if ((a.x <= x && b.x > x) || (b.x <= x && a.x > x)) {
      const t = (x - a.x) / (b.x - a.x);
      ys.push(a.y + t * (b.y - a.y));
    }
  }
  ys.sort((u, v) => u - v);
  for (let i = 0; i + 1 < ys.length; i += 2) {
    if (refY >= ys[i] - 1e-3 && refY <= ys[i + 1] + 1e-3) {
      return [ys[i], ys[i + 1]];
    }
  }
  if (ys.length >= 2) {
    return [ys[0], ys[1]];
  }
  return [refY, refY];
}

/**
 * Ensures a label box (width x height) stays strictly contained inside its room polygon,
 * clamping its center inside the room's interior spans and scaling down smoothly if needed.
 */
export function containLabelBoxInPolygon(
  desiredCenter: Point,
  boxW: number,
  boxH: number,
  poly: Point[],
  padding = 8
): { center: Point; scale: number; maxWidth: number } {
  if (poly.length < 3) {
    return { center: desiredCenter, scale: 1, maxWidth: boxW };
  }

  const interiorFallback = findInteriorLabelPoint(poly);
  const startPt = pointInPolygon(desiredCenter, poly)
    ? { ...desiredCenter }
    : { ...interiorFallback };

  const [xMin, xMax] = scanlineSpanAtY(poly, startPt.y, startPt.x);
  const [yMin, yMax] = scanlineSpanAtX(poly, startPt.x, startPt.y);

  const availW = Math.max(18, xMax - xMin - padding * 2);
  const availH = Math.max(14, yMax - yMin - padding * 2);

  let scale = Math.min(
    1,
    boxW > 0 ? availW / boxW : 1,
    boxH > 0 ? availH / boxH : 1
  );
  scale = Math.max(0.28, scale);

  const clampCenterForScale = (s: number, base: Point): Point => {
    const halfW = (boxW * s) / 2;
    const halfH = (boxH * s) / 2;
    const [spanX0, spanX1] = scanlineSpanAtY(poly, base.y, base.x);
    const [spanY0, spanY1] = scanlineSpanAtX(poly, base.x, base.y);
    const minCx = spanX0 + padding + halfW;
    const maxCx = spanX1 - padding - halfW;
    const minCy = spanY0 + padding + halfH;
    const maxCy = spanY1 - padding - halfH;
    return {
      x: minCx <= maxCx ? Math.max(minCx, Math.min(maxCx, base.x)) : (spanX0 + spanX1) / 2,
      y: minCy <= maxCy ? Math.max(minCy, Math.min(maxCy, base.y)) : (spanY0 + spanY1) / 2,
    };
  };

  let center = clampCenterForScale(scale, startPt);

  const cornersInside = (c: Point, s: number): boolean => {
    const hw = (boxW * s) / 2;
    const hh = (boxH * s) / 2;
    return (
      pointInPolygon({ x: c.x - hw, y: c.y - hh }, poly) &&
      pointInPolygon({ x: c.x + hw, y: c.y - hh }, poly) &&
      pointInPolygon({ x: c.x + hw, y: c.y + hh }, poly) &&
      pointInPolygon({ x: c.x - hw, y: c.y + hh }, poly)
    );
  };

  if (!cornersInside(center, scale)) {
    center = clampCenterForScale(scale, interiorFallback);
    let attempts = 0;
    while (!cornersInside(center, scale) && scale > 0.22 && attempts < 14) {
      scale = Math.max(0.22, scale * 0.88);
      center = clampCenterForScale(scale, interiorFallback);
      attempts++;
    }
  }

  return {
    center,
    scale,
    maxWidth: Math.max(18, availW),
  };
}

/**
 * Clamps a dragged label point so it stays inside its containing room polygon.
 */
export function clampPointInsidePolygon(
  pt: Point,
  poly: Point[],
  margin = 10
): Point {
  if (poly.length < 3) return pt;
  if (pointInPolygon(pt, poly)) {
    const [x0, x1] = scanlineSpanAtY(poly, pt.y, pt.x);
    const [y0, y1] = scanlineSpanAtX(poly, pt.x, pt.y);
    const cx =
      x0 + margin <= x1 - margin
        ? Math.max(x0 + margin, Math.min(x1 - margin, pt.x))
        : (x0 + x1) / 2;
    const cy =
      y0 + margin <= y1 - margin
        ? Math.max(y0 + margin, Math.min(y1 - margin, pt.y))
        : (y0 + y1) / 2;
    if (pointInPolygon({ x: cx, y: cy }, poly)) {
      return { x: cx, y: cy };
    }
    return pt;
  }

  let bestProj = pt;
  let bestDist = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const proj = closestPointOnSegment(pt, poly[i], poly[(i + 1) % poly.length]);
    if (proj.dist < bestDist) {
      bestDist = proj.dist;
      bestProj = proj.point;
    }
  }
  const interior = findInteriorLabelPoint(poly);
  const dx = interior.x - bestProj.x;
  const dy = interior.y - bestProj.y;
  const len = Math.hypot(dx, dy) || 1;
  const nudged = {
    x: bestProj.x + (dx / len) * Math.min(margin, len * 0.5),
    y: bestProj.y + (dy / len) * Math.min(margin, len * 0.5),
  };
  return pointInPolygon(nudged, poly) ? nudged : interior;
}

export interface ComputedDoorLeaf {
  hinge: Point;
  latch: Point;
  leafEnd: Point;
  radius: number;
  startAngle: number;
  endAngle: number;
  anticlockwise: boolean;
  sweepFlag: 0 | 1;
}

export interface ComputedOpeningGeometry {
  center: Point;
  /** Wall clearing gap endpoints along wall axis */
  gapP1: Point;
  gapP2: Point;
  /** Rotated frame endpoints */
  p1: Point;
  p2: Point;
  ux: number;
  uy: number;
  nx: number;
  ny: number;
  doorVariant: 'single' | 'double';
  leaves: ComputedDoorLeaf[];
  rotationDeg: number;
}

/**
 * Computes exact door/window coordinates including single/double door leaves
 * and 90-degree rotation increments.
 */
export function computeOpeningGeometry(
  op: Pick<
    WallOpening,
    't' | 'widthMeters' | 'swingSide' | 'doorVariant' | 'hingeEnd' | 'rotationDeg'
  >,
  wall: WallSegment,
  pxPerMeter: number
): ComputedOpeningGeometry | null {
  const dx = wall.end.x - wall.start.x;
  const dy = wall.end.y - wall.start.y;
  const wallLen = Math.hypot(dx, dy);
  if (wallLen < 1) return null;

  const wx = dx / wallLen;
  const wy = dy / wallLen;
  const rotDeg = (((op.rotationDeg ?? 0) % 360) + 360) % 360;
  const rotRad = (rotDeg * Math.PI) / 180;
  const cosR = Math.cos(rotRad);
  const sinR = Math.sin(rotRad);

  const ux = wx * cosR - wy * sinR;
  const uy = wx * sinR + wy * cosR;
  const nx = -uy * op.swingSide;
  const ny = ux * op.swingSide;

  const center = {
    x: wall.start.x + dx * op.t,
    y: wall.start.y + dy * op.t,
  };
  const halfW = metersToPixels(op.widthMeters, pxPerMeter) / 2;

  const gapHalf =
    rotDeg % 180 === 0
      ? halfW
      : Math.min(halfW, Math.max(4, metersToPixels(wall.thicknessMeters, pxPerMeter) * 0.65));

  const gapP1 = { x: center.x - wx * gapHalf, y: center.y - wy * gapHalf };
  const gapP2 = { x: center.x + wx * gapHalf, y: center.y + wy * gapHalf };

  const p1 = { x: center.x - ux * halfW, y: center.y - uy * halfW };
  const p2 = { x: center.x + ux * halfW, y: center.y + uy * halfW };

  const doorVariant = op.doorVariant ?? 'single';
  const leaves: ComputedDoorLeaf[] = [];

  if (doorVariant === 'double') {
    const radius = halfW;
    // Left leaf hinged at p1 swinging toward center + normal
    const leaf1End = { x: p1.x + nx * radius, y: p1.y + ny * radius };
    leaves.push({
      hinge: p1,
      latch: center,
      leafEnd: leaf1End,
      radius,
      startAngle: Math.atan2(leaf1End.y - p1.y, leaf1End.x - p1.x),
      endAngle: Math.atan2(center.y - p1.y, center.x - p1.x),
      anticlockwise: op.swingSide > 0,
      sweepFlag: op.swingSide > 0 ? 0 : 1,
    });
    // Right leaf hinged at p2 swinging toward center + normal
    const leaf2End = { x: p2.x + nx * radius, y: p2.y + ny * radius };
    leaves.push({
      hinge: p2,
      latch: center,
      leafEnd: leaf2End,
      radius,
      startAngle: Math.atan2(leaf2End.y - p2.y, leaf2End.x - p2.x),
      endAngle: Math.atan2(center.y - p2.y, center.x - p2.x),
      anticlockwise: op.swingSide < 0,
      sweepFlag: op.swingSide < 0 ? 0 : 1,
    });
  } else {
    const hingeEnd = op.hingeEnd ?? 'start';
    const hinge = hingeEnd === 'start' ? p1 : p2;
    const latch = hingeEnd === 'start' ? p2 : p1;
    const radius = halfW * 2;
    const leafEnd = { x: hinge.x + nx * radius, y: hinge.y + ny * radius };
    const anticlockwise = hingeEnd === 'start' ? op.swingSide > 0 : op.swingSide < 0;
    leaves.push({
      hinge,
      latch,
      leafEnd,
      radius,
      startAngle: Math.atan2(leafEnd.y - hinge.y, leafEnd.x - hinge.x),
      endAngle: Math.atan2(latch.y - hinge.y, latch.x - hinge.x),
      anticlockwise,
      sweepFlag: anticlockwise ? 0 : 1,
    });
  }

  return {
    center,
    gapP1,
    gapP2,
    p1,
    p2,
    ux,
    uy,
    nx,
    ny,
    doorVariant,
    leaves,
    rotationDeg: rotDeg,
  };
}

/**
 * Translates a group of selected walls simultaneously by (dx, dy).
 */
export function moveWallGroup(
  walls: WallSegment[],
  selectedWallIds: ReadonlySet<string> | string[],
  dx: number,
  dy: number
): WallSegment[] {
  const idSet =
    selectedWallIds instanceof Set ? selectedWallIds : new Set(selectedWallIds);
  if (idSet.size === 0 || (dx === 0 && dy === 0)) return walls;
  return walls.map((w) =>
    idSet.has(w.id)
      ? {
          ...w,
          start: { x: w.start.x + dx, y: w.start.y + dy },
          end: { x: w.end.x + dx, y: w.end.y + dy },
        }
      : w
  );
}

/**
 * Computes snapped (dx, dy) when dragging a group of walls so any endpoint in the group
 * snaps cleanly to endpoints of non-selected walls.
 */
export function computeWallGroupSnapDelta(
  walls: WallSegment[],
  origSelectedWalls: Array<{ id: string; start: Point; end: Point }>,
  rawDx: number,
  rawDy: number,
  snapTolerancePx: number
): { dx: number; dy: number; snappedPoint?: Point } {
  if (origSelectedWalls.length === 0 || snapTolerancePx <= 0) {
    return { dx: rawDx, dy: rawDy };
  }
  const selectedIds = new Set(origSelectedWalls.map((w) => w.id));
  const otherEndpoints: Point[] = [];
  for (const w of walls) {
    if (selectedIds.has(w.id)) continue;
    otherEndpoints.push(w.start, w.end);
  }
  if (otherEndpoints.length === 0) {
    return { dx: rawDx, dy: rawDy };
  }

  let bestDist = snapTolerancePx;
  let snapDx = rawDx;
  let snapDy = rawDy;
  let snappedPoint: Point | undefined;

  for (const orig of origSelectedWalls) {
    for (const basePt of [orig.start, orig.end]) {
      const cand = { x: basePt.x + rawDx, y: basePt.y + rawDy };
      for (const target of otherEndpoints) {
        const d = distance(cand, target);
        if (d <= bestDist) {
          bestDist = d;
          snapDx = target.x - basePt.x;
          snapDy = target.y - basePt.y;
          snappedPoint = { ...target };
        }
      }
    }
  }

  return { dx: snapDx, dy: snapDy, snappedPoint };
}

/**
 * Deletes all selected walls (along with any openings hosted on them) and
 * all individually selected openings simultaneously.
 */
export function deleteSelectionGroup(
  walls: WallSegment[],
  openings: WallOpening[],
  selectedWallIds: ReadonlySet<string> | string[],
  selectedOpeningIds: ReadonlySet<string> | string[]
): { walls: WallSegment[]; openings: WallOpening[] } {
  const wallSet =
    selectedWallIds instanceof Set ? selectedWallIds : new Set(selectedWallIds);
  const openingSet =
    selectedOpeningIds instanceof Set
      ? selectedOpeningIds
      : new Set(selectedOpeningIds);

  return {
    walls: walls.filter((w) => !wallSet.has(w.id)),
    openings: openings.filter(
      (o) => !openingSet.has(o.id) && !wallSet.has(o.wallId)
    ),
  };
}

/**
 * Selects all wall segments and openings intersecting or contained within a marquee box.
 */
export function selectItemsInMarqueeBox(
  walls: WallSegment[],
  openings: WallOpening[],
  boxA: Point,
  boxB: Point,
  options?: { showOuterWalls?: boolean; showInnerWalls?: boolean; showOpenings?: boolean }
): { wallIds: string[]; openingIds: string[] } {
  const minX = Math.min(boxA.x, boxB.x);
  const maxX = Math.max(boxA.x, boxB.x);
  const minY = Math.min(boxA.y, boxB.y);
  const maxY = Math.max(boxA.y, boxB.y);

  const inBox = (pt: Point): boolean =>
    pt.x >= minX && pt.x <= maxX && pt.y >= minY && pt.y <= maxY;

  const boxEdges: Array<[Point, Point]> = [
    [{ x: minX, y: minY }, { x: maxX, y: minY }],
    [{ x: maxX, y: minY }, { x: maxX, y: maxY }],
    [{ x: maxX, y: maxY }, { x: minX, y: maxY }],
    [{ x: minX, y: maxY }, { x: minX, y: minY }],
  ];

  const showOuter = options?.showOuterWalls ?? true;
  const showInner = options?.showInnerWalls ?? true;
  const showOpenings = options?.showOpenings ?? true;

  const wallIds: string[] = [];
  for (const w of walls) {
    if (w.kind === 'outer' && !showOuter) continue;
    if (w.kind === 'inner' && !showInner) continue;
    if (inBox(w.start) || inBox(w.end) || inBox(midpoint(w.start, w.end))) {
      wallIds.push(w.id);
      continue;
    }
    const hitsEdge = boxEdges.some(([ea, eb]) =>
      Boolean(segmentIntersection(w.start, w.end, ea, eb))
    );
    if (hitsEdge) {
      wallIds.push(w.id);
    }
  }

  const openingIds: string[] = [];
  if (showOpenings) {
    const wallMap = new Map(walls.map((w) => [w.id, w]));
    for (const op of openings) {
      const host = wallMap.get(op.wallId);
      if (!host) continue;
      if (host.kind === 'outer' && !showOuter) continue;
      if (host.kind === 'inner' && !showInner) continue;
      const cx = host.start.x + (host.end.x - host.start.x) * op.t;
      const cy = host.start.y + (host.end.y - host.start.y) * op.t;
      if (inBox({ x: cx, y: cy })) {
        openingIds.push(op.id);
      }
    }
  }

  return { wallIds, openingIds };
}

/**
 * Picks which endpoint ('start' or 'end') of a wall is closer to targetPoint.
 */
export function pickCloserWallEndpoint(
  wall: WallSegment,
  targetPoint: Point
): 'start' | 'end' {
  return distance(targetPoint, wall.start) <= distance(targetPoint, wall.end)
    ? 'start'
    : 'end';
}

/**
 * Updates the exact position of a wall's start or end point.
 */
export function positionWallPoint(
  walls: WallSegment[],
  wallId: string,
  endpoint: 'start' | 'end',
  targetPoint: Point
): WallSegment[] {
  return walls.map((w) =>
    w.id === wallId
      ? {
          ...w,
          [endpoint]: { x: targetPoint.x, y: targetPoint.y },
        }
      : w
  );
}

/**
 * Computes calibrated real-world distance metrics for a manual dimension line
 * between any two points on the canvas.
 */
export function computeDimensionMetrics(
  start: Point,
  end: Point,
  calibration: CalibrationState
): {
  pxLength: number;
  meters: number;
  formatted: string;
  angleDeg: number;
} {
  const pxLength = distance(start, end);
  const meters = pixelsToMeters(pxLength, calibration.pxPerMeter);
  const formatted = formatDimension(
    pxLength,
    calibration.pxPerMeter,
    calibration.unit,
    calibration.isCalibrated
  );
  const angleDeg =
    ((Math.atan2(end.y - start.y, end.x - start.x) * 180) / Math.PI + 360) % 360;
  return { pxLength, meters, formatted, angleDeg };
}

/**
 * Rescales manual dimension endpoints when recalibrating with locked dimensions.
 */
export function rescaleDimensionsForCalibration(
  dimensions: ManualDimension[],
  oldPxPerMeter: number,
  newPxPerMeter: number,
  anchor: Point = { x: 0, y: 0 }
): ManualDimension[] {
  if (oldPxPerMeter <= 0 || newPxPerMeter <= 0) return dimensions;
  const factor = newPxPerMeter / oldPxPerMeter;
  if (Math.abs(factor - 1) < 1e-6) return dimensions;

  return dimensions.map((dim) => ({
    ...dim,
    start: {
      x: anchor.x + (dim.start.x - anchor.x) * factor,
      y: anchor.y + (dim.start.y - anchor.y) * factor,
    },
    end: {
      x: anchor.x + (dim.end.x - anchor.x) * factor,
      y: anchor.y + (dim.end.y - anchor.y) * factor,
    },
  }));
}

export function moveManualDimension(
  dimensions: ManualDimension[],
  id: string,
  dx: number,
  dy: number
): ManualDimension[] {
  return dimensions.map((dim) =>
    dim.id === id
      ? {
          ...dim,
          start: { x: dim.start.x + dx, y: dim.start.y + dy },
          end: { x: dim.end.x + dx, y: dim.end.y + dy },
        }
      : dim
  );
}

export function positionDimensionEndpoint(
  dimensions: ManualDimension[],
  id: string,
  endpoint: 'start' | 'end',
  targetPoint: Point
): ManualDimension[] {
  return dimensions.map((dim) =>
    dim.id === id
      ? {
          ...dim,
          [endpoint]: { x: targetPoint.x, y: targetPoint.y },
        }
      : dim
  );
}

/**
 * Finds the closest existing wall endpoint within weldTolerancePx for snap-welding.
 */
export function snapWeldPoint(
  point: Point,
  walls: WallSegment[],
  weldTolerancePx: number,
  excludeWallId?: string | null
): {
  point: Point;
  welded: boolean;
  targetWallId?: string;
  targetEndpoint?: 'start' | 'end';
} {
  if (weldTolerancePx <= 0 || walls.length === 0) {
    return { point: { ...point }, welded: false };
  }

  let bestDist = weldTolerancePx;
  let bestPt: Point | null = null;
  let targetWallId: string | undefined;
  let targetEndpoint: 'start' | 'end' | undefined;

  for (const wall of walls) {
    if (excludeWallId && wall.id === excludeWallId) continue;
    const ds = distance(point, wall.start);
    if (ds <= bestDist) {
      bestDist = ds;
      bestPt = { ...wall.start };
      targetWallId = wall.id;
      targetEndpoint = 'start';
    }
    const de = distance(point, wall.end);
    if (de <= bestDist) {
      bestDist = de;
      bestPt = { ...wall.end };
      targetWallId = wall.id;
      targetEndpoint = 'end';
    }
  }

  if (bestPt) {
    return {
      point: bestPt,
      welded: true,
      targetWallId,
      targetEndpoint,
    };
  }
  return { point: { ...point }, welded: false };
}

/**
 * Snap-welds a specific wall's endpoint onto the nearest neighbor wall endpoint within
 * weldTolerancePx so meeting walls share identical junction coordinates.
 */
export function weldWallEndpoint(
  walls: WallSegment[],
  wallId: string,
  endpoint: 'start' | 'end',
  weldTolerancePx: number
): WallSegment[] {
  const targetWall = walls.find((w) => w.id === wallId);
  if (!targetWall || weldTolerancePx <= 0) return walls;

  const movingPt = targetWall[endpoint];
  const oppositePt = endpoint === 'start' ? targetWall.end : targetWall.start;
  const weld = snapWeldPoint(movingPt, walls, weldTolerancePx, wallId);
  if (!weld.welded) return walls;

  // Prevent collapsing the wall segment onto itself
  if (distance(weld.point, oppositePt) < 2) return walls;

  return walls.map((w) =>
    w.id === wallId
      ? {
          ...w,
          [endpoint]: { x: weld.point.x, y: weld.point.y },
        }
      : w
  );
}

/**
 * Snap-welds endpoints of a moved wall group onto nearby stationary wall endpoints
 * within weldTolerancePx so group moves leave clean watertight corners.
 */
export function weldMovedWallGroup(
  walls: WallSegment[],
  movedWallIds: ReadonlySet<string> | string[],
  weldTolerancePx: number
): WallSegment[] {
  const movedSet =
    movedWallIds instanceof Set ? movedWallIds : new Set(movedWallIds);
  if (movedSet.size === 0 || weldTolerancePx <= 0) return walls;

  const stationaryWalls = walls.filter((w) => !movedSet.has(w.id));
  if (stationaryWalls.length === 0) return walls;

  return walls.map((w) => {
    if (!movedSet.has(w.id)) return w;
    const startWeld = snapWeldPoint(w.start, stationaryWalls, weldTolerancePx);
    const endWeld = snapWeldPoint(w.end, stationaryWalls, weldTolerancePx);
    if (!startWeld.welded && !endWeld.welded) return w;
    const nextStart = startWeld.welded ? startWeld.point : w.start;
    const nextEnd = endWeld.welded ? endWeld.point : w.end;
    if (distance(nextStart, nextEnd) < 2) return w;
    return {
      ...w,
      start: nextStart,
      end: nextEnd,
    };
  });
}

export interface MiteredWallGeometry {
  wallId: string;
  kind: WallKind;
  thicknessPx: number;
  polygon: Point[];
  corePolygon?: Point[];
}

function intersectInfiniteLines(
  p1: Point,
  d1: Point,
  p2: Point,
  d2: Point
): Point | null {
  const denom = d1.x * d2.y - d1.y * d2.x;
  if (Math.abs(denom) < 1e-4) return null;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const t = (dx * d2.y - dy * d2.x) / denom;
  return {
    x: p1.x + t * d1.x,
    y: p1.y + t * d1.y,
  };
}

interface JunctionRay {
  wallIndex: number;
  endpoint: 'start' | 'end';
  angle: number;
  dir: Point;
  nPlus: Point;
  nMinus: Point;
  halfThick: number;
}

function computeCornerJoinPoint(
  vertex: Point,
  ownOffsetOrigin: Point,
  ownDir: Point,
  ownHalfThick: number,
  otherOffsetOrigin: Point,
  otherDir: Point,
  otherHalfThick: number,
  miterLimit: number
): Point {
  const inter = intersectInfiniteLines(
    ownOffsetOrigin,
    ownDir,
    otherOffsetOrigin,
    otherDir
  );
  if (!inter) {
    return ownOffsetOrigin;
  }

  const maxHalf = Math.max(ownHalfThick, otherHalfThick);
  const maxDist = Math.max(1, maxHalf * miterLimit);
  const distFromVertex = distance(inter, vertex);
  if (distFromVertex <= maxDist) {
    return inter;
  }

  // Clamp/bevel extreme acute miters symmetrically along the vertex->inter vector
  const vx = inter.x - vertex.x;
  const vy = inter.y - vertex.y;
  const vLen = Math.hypot(vx, vy);
  if (vLen < 1e-6) return ownOffsetOrigin;
  return {
    x: vertex.x + (vx / vLen) * maxDist,
    y: vertex.y + (vy / vLen) * maxDist,
  };
}

function solveMiterPolygonsForHalfThickness(
  walls: WallSegment[],
  halfThicknesses: number[],
  weldEpsilonPx: number,
  miterLimit: number
): Point[][] {
  const clusters: Array<{
    center: Point;
    rays: JunctionRay[];
  }> = [];

  const wallUnitDirs: Array<{ ux: number; uy: number; len: number }> = walls.map(
    (w) => {
      const dx = w.end.x - w.start.x;
      const dy = w.end.y - w.start.y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-6) return { ux: 1, uy: 0, len: 0 };
      return { ux: dx / len, uy: dy / len, len };
    }
  );

  // Build endpoint clusters per wall kind so same-kind meeting corners miter seamlessly
  const addEndpointRay = (
    wallIndex: number,
    endpoint: 'start' | 'end',
    pt: Point,
    dir: Point
  ) => {
    const kind = walls[wallIndex].kind;
    let cluster = clusters.find(
      (c) =>
        walls[c.rays[0].wallIndex].kind === kind &&
        distance(c.center, pt) <= weldEpsilonPx
    );
    if (!cluster) {
      cluster = { center: { ...pt }, rays: [] };
      clusters.push(cluster);
    }
    const nPlus = { x: -dir.y, y: dir.x };
    const nMinus = { x: dir.y, y: -dir.x };
    cluster.rays.push({
      wallIndex,
      endpoint,
      angle: Math.atan2(dir.y, dir.x),
      dir,
      nPlus,
      nMinus,
      halfThick: halfThicknesses[wallIndex],
    });
  };

  for (let i = 0; i < walls.length; i++) {
    const u = wallUnitDirs[i];
    if (u.len < 1e-6 || halfThicknesses[i] <= 0) continue;
    addEndpointRay(i, 'start', walls[i].start, { x: u.ux, y: u.uy });
    addEndpointRay(i, 'end', walls[i].end, { x: -u.ux, y: -u.uy });
  }

  // Default butt rectangles for every wall
  const polygons: Point[][] = walls.map((w, i) => {
    const u = wallUnitDirs[i];
    const h = halfThicknesses[i];
    if (u.len < 1e-6 || h <= 0) return [];
    const nL = { x: -u.uy, y: u.ux };
    const nR = { x: u.uy, y: -u.ux };
    return [
      { x: w.start.x + nL.x * h, y: w.start.y + nL.y * h }, // 0: startLeft
      { x: w.end.x + nL.x * h, y: w.end.y + nL.y * h }, // 1: endLeft
      { x: w.end.x + nR.x * h, y: w.end.y + nR.y * h }, // 2: endRight
      { x: w.start.x + nR.x * h, y: w.start.y + nR.y * h }, // 3: startRight
    ];
  });

  // Solve miter intersections at every multi-ray corner junction
  for (const cluster of clusters) {
    if (cluster.rays.length < 2) continue;
    cluster.rays.sort((a, b) => a.angle - b.angle);
    const m = cluster.rays.length;
    const v = cluster.center;

    for (let idx = 0; idx < m; idx++) {
      const ray = cluster.rays[idx];
      const nextRay = cluster.rays[(idx + 1) % m];
      const prevRay = cluster.rays[(idx - 1 + m) % m];
      const poly = polygons[ray.wallIndex];
      if (poly.length !== 4) continue;

      const ownPlusOrigin = {
        x: v.x + ray.nPlus.x * ray.halfThick,
        y: v.y + ray.nPlus.y * ray.halfThick,
      };
      const ownMinusOrigin = {
        x: v.x + ray.nMinus.x * ray.halfThick,
        y: v.y + ray.nMinus.y * ray.halfThick,
      };

      const nextMinusOrigin = {
        x: v.x + nextRay.nMinus.x * nextRay.halfThick,
        y: v.y + nextRay.nMinus.y * nextRay.halfThick,
      };
      const prevPlusOrigin = {
        x: v.x + prevRay.nPlus.x * prevRay.halfThick,
        y: v.y + prevRay.nPlus.y * prevRay.halfThick,
      };

      const plusJoin = computeCornerJoinPoint(
        v,
        ownPlusOrigin,
        ray.dir,
        ray.halfThick,
        nextMinusOrigin,
        nextRay.dir,
        nextRay.halfThick,
        miterLimit
      );
      const minusJoin = computeCornerJoinPoint(
        v,
        ownMinusOrigin,
        ray.dir,
        ray.halfThick,
        prevPlusOrigin,
        prevRay.dir,
        prevRay.halfThick,
        miterLimit
      );

      if (ray.endpoint === 'start') {
        // For start ray (dir = +u): nPlus is Left, nMinus is Right
        poly[0] = plusJoin;
        poly[3] = minusJoin;
      } else {
        // For end ray (dir = -u): nPlus is Right, nMinus is Left
        poly[2] = plusJoin;
        poly[1] = minusJoin;
      }
    }
  }

  return polygons;
}

/**
 * Computes automatically mitered CAD wall polygons (and inner core polygons for outer walls)
 * for all connected corners so wall intersections render cleanly without notches or overlaps.
 */
export function computeMiteredWallPolygons(
  walls: WallSegment[],
  options: {
    pxPerMeter: number;
    showWallThickness: boolean;
    minOuterPx?: number;
    minInnerPx?: number;
    coreWidthRatio?: number;
    minCorePx?: number;
    includeOuterCore?: boolean;
    weldEpsilonPx?: number;
    miterLimit?: number;
  }
): MiteredWallGeometry[] {
  if (walls.length === 0) return [];

  const minOuterPx = options.minOuterPx ?? 6;
  const minInnerPx = options.minInnerPx ?? 2.5;
  const weldEpsilonPx = options.weldEpsilonPx ?? 1.5;
  const miterLimit = options.miterLimit ?? 3.0;
  const coreWidthRatio = options.coreWidthRatio ?? 0.28;
  const minCorePx = options.minCorePx ?? 1.5;
  const includeOuterCore = options.includeOuterCore ?? true;

  const thicknessPxList = walls.map((w) =>
    options.showWallThickness
      ? Math.max(
          w.kind === 'outer' ? minOuterPx : minInnerPx,
          metersToPixels(w.thicknessMeters, options.pxPerMeter)
        )
      : w.kind === 'outer'
      ? minOuterPx
      : minInnerPx
  );

  const outerPolys = solveMiterPolygonsForHalfThickness(
    walls,
    thicknessPxList.map((t) => t / 2),
    weldEpsilonPx,
    miterLimit
  );

  let corePolys: Point[][] | null = null;
  if (includeOuterCore) {
    const coreHalfList = walls.map((w, i) =>
      w.kind === 'outer'
        ? Math.max(minCorePx, thicknessPxList[i] * coreWidthRatio) / 2
        : 0
    );
    corePolys = solveMiterPolygonsForHalfThickness(
      walls,
      coreHalfList,
      weldEpsilonPx,
      miterLimit
    );
  }

  return walls.map((w, i) => ({
    wallId: w.id,
    kind: w.kind,
    thicknessPx: thicknessPxList[i],
    polygon: outerPolys[i],
    corePolygon:
      corePolys && w.kind === 'outer' && corePolys[i].length >= 3
        ? corePolys[i]
        : undefined,
  }));
}

export function moveAreaMeasurement(
  areas: AreaMeasurement[],
  id: string,
  dx: number,
  dy: number
): AreaMeasurement[] {
  return areas.map((area) =>
    area.id === id
      ? {
          ...area,
          points: area.points.map((pt) => ({ x: pt.x + dx, y: pt.y + dy })),
        }
      : area
  );
}

export function positionAreaVertex(
  areas: AreaMeasurement[],
  id: string,
  vertexIndex: number,
  targetPoint: Point
): AreaMeasurement[] {
  return areas.map((area) =>
    area.id === id
      ? {
          ...area,
          points: area.points.map((pt, idx) =>
            idx === vertexIndex ? { x: targetPoint.x, y: targetPoint.y } : pt
          ),
        }
      : area
  );
}

export function rescaleAreaMeasurementsForCalibration(
  areas: AreaMeasurement[],
  oldPxPerMeter: number,
  newPxPerMeter: number,
  anchor: Point = { x: 0, y: 0 }
): AreaMeasurement[] {
  if (oldPxPerMeter <= 0 || newPxPerMeter <= 0) return areas;
  const factor = newPxPerMeter / oldPxPerMeter;
  if (Math.abs(factor - 1) < 1e-6) return areas;

  return areas.map((area) => ({
    ...area,
    points: area.points.map((pt) => ({
      x: anchor.x + (pt.x - anchor.x) * factor,
      y: anchor.y + (pt.y - anchor.y) * factor,
    })),
  }));
}

export interface CopyFloorElementsOptions {
  includeOuterWalls: boolean;
  includeInnerWalls: boolean;
  includeDoors: boolean;
  includeWindows: boolean;
  mode: 'merge' | 'replace';
  onlyWallIds?: string[];
  onlyOpeningIds?: string[];
  makeId: (prefix: string) => string;
}

export interface CopyFloorElementsResult {
  walls: WallSegment[];
  openings: WallOpening[];
  copiedOuterWalls: number;
  copiedInnerWalls: number;
  copiedDoors: number;
  copiedWindows: number;
  skippedOpenings: number;
}

/**
 * Copies selected outer walls, inner partitions, doors, and windows from a source floor
 * into a target floor with brand-new independent IDs and cloned coordinates so every
 * copied element can be edited independently without affecting the source floor.
 */
export function copyFloorElements(
  source: { walls: WallSegment[]; openings: WallOpening[] },
  target: { walls: WallSegment[]; openings: WallOpening[] },
  options: CopyFloorElementsOptions
): CopyFloorElementsResult {
  const {
    includeOuterWalls,
    includeInnerWalls,
    includeDoors,
    includeWindows,
    mode,
    onlyWallIds,
    onlyOpeningIds,
    makeId,
  } = options;

  const wallFilterSet = onlyWallIds ? new Set(onlyWallIds) : null;
  const openingFilterSet = onlyOpeningIds ? new Set(onlyOpeningIds) : null;

  const sourceWallMap = new Map(source.walls.map((w) => [w.id, w]));
  const wallIdMap = new Map<string, string>();
  const clonedWalls: WallSegment[] = [];
  let copiedOuterWalls = 0;
  let copiedInnerWalls = 0;

  for (const w of source.walls) {
    if (w.kind === 'outer' && !includeOuterWalls) continue;
    if (w.kind === 'inner' && !includeInnerWalls) continue;
    if (wallFilterSet && !wallFilterSet.has(w.id)) continue;

    const newId = makeId('wall');
    wallIdMap.set(w.id, newId);
    clonedWalls.push({
      ...w,
      id: newId,
      start: { x: w.start.x, y: w.start.y },
      end: { x: w.end.x, y: w.end.y },
    });
    if (w.kind === 'outer') copiedOuterWalls++;
    else copiedInnerWalls++;
  }

  const baseTargetWalls =
    mode === 'replace'
      ? target.walls
          .filter((w) => {
            if (w.kind === 'outer' && includeOuterWalls) return false;
            if (w.kind === 'inner' && includeInnerWalls) return false;
            return true;
          })
          .map((w) => ({
            ...w,
            start: { x: w.start.x, y: w.start.y },
            end: { x: w.end.x, y: w.end.y },
          }))
      : target.walls.map((w) => ({
          ...w,
          start: { x: w.start.x, y: w.start.y },
          end: { x: w.end.x, y: w.end.y },
        }));

  const nextWalls = [...baseTargetWalls, ...clonedWalls];
  const nextWallIds = new Set(nextWalls.map((w) => w.id));

  const baseTargetOpenings = target.openings
    .filter((op) => {
      if (!nextWallIds.has(op.wallId)) return false;
      if (mode === 'replace') {
        if (op.kind === 'door' && includeDoors) return false;
        if (op.kind === 'window' && includeWindows) return false;
      }
      return true;
    })
    .map((op) => ({ ...op }));

  const findCompatibleTargetWall = (
    srcWall: WallSegment,
    openingCenter: Point
  ): { wall: WallSegment; t: number } | null => {
    const srcDx = srcWall.end.x - srcWall.start.x;
    const srcDy = srcWall.end.y - srcWall.start.y;
    const srcLen = Math.hypot(srcDx, srcDy);
    if (srcLen < 1) return null;
    const srcUx = srcDx / srcLen;
    const srcUy = srcDy / srcLen;

    let best: { wall: WallSegment; t: number; dist: number } | null = null;
    const maxDistPx = 30;

    for (const cand of nextWalls) {
      if (cand.kind !== srcWall.kind) continue;
      const cDx = cand.end.x - cand.start.x;
      const cDy = cand.end.y - cand.start.y;
      const cLen = Math.hypot(cDx, cDy);
      if (cLen < 4) continue;
      const cUx = cDx / cLen;
      const cUy = cDy / cLen;
      // Require nearly parallel wall axis
      if (Math.abs(srcUx * cUx + srcUy * cUy) < 0.94) continue;

      const proj = closestPointOnSegment(openingCenter, cand.start, cand.end);
      if (proj.dist <= maxDistPx && (!best || proj.dist < best.dist)) {
        best = { wall: cand, t: Math.max(0.05, Math.min(0.95, proj.t)), dist: proj.dist };
      }
    }

    return best ? { wall: best.wall, t: best.t } : null;
  };

  const clonedOpenings: WallOpening[] = [];
  let copiedDoors = 0;
  let copiedWindows = 0;
  let skippedOpenings = 0;

  for (const op of source.openings) {
    if (op.kind === 'door' && !includeDoors) continue;
    if (op.kind === 'window' && !includeWindows) continue;
    if (openingFilterSet && !openingFilterSet.has(op.id)) continue;

    const remappedWallId = wallIdMap.get(op.wallId);
    if (remappedWallId) {
      clonedOpenings.push({
        ...op,
        id: makeId(op.kind),
        wallId: remappedWallId,
      });
      if (op.kind === 'door') copiedDoors++;
      else copiedWindows++;
      continue;
    }

    // Fallback when copying openings onto a floor without copying their host wall
    const srcWall = sourceWallMap.get(op.wallId);
    if (!srcWall) {
      skippedOpenings++;
      continue;
    }
    const center = {
      x: srcWall.start.x + (srcWall.end.x - srcWall.start.x) * op.t,
      y: srcWall.start.y + (srcWall.end.y - srcWall.start.y) * op.t,
    };
    const matched = findCompatibleTargetWall(srcWall, center);
    if (!matched) {
      skippedOpenings++;
      continue;
    }
    clonedOpenings.push({
      ...op,
      id: makeId(op.kind),
      wallId: matched.wall.id,
      t: matched.t,
    });
    if (op.kind === 'door') copiedDoors++;
    else copiedWindows++;
  }

  return {
    walls: nextWalls,
    openings: [...baseTargetOpenings, ...clonedOpenings],
    copiedOuterWalls,
    copiedInnerWalls,
    copiedDoors,
    copiedWindows,
    skippedOpenings,
  };
}

