import type {
  AdjacentFloorGhostLayer,
  AdjacentFloorGhostMode,
  AreaMeasurement,
  CalibrationState,
  FloorPlanLevel,
  GridAxisLine,
  ManualDimension,
  PlanLabel,
  Point,
  RoomCrossFloorLink,
  RoomScheduleRow,
  StructuralGrid,
  WallOpening,
  WallSegment,
} from '../types/floorplan';
import { detectClosedRooms, resolveRoomNameFromDrawing } from './geometry';

const MIN_BAY_PX = 16;

function defaultMakeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Converts a 0-based row index to architectural spreadsheet letters:
 * 0 -> "A", 25 -> "Z", 26 -> "AA", 27 -> "AB".
 */
export function indexToGridLetter(index: number): string {
  let n = Math.max(0, Math.floor(index));
  let result = '';
  while (true) {
    result = String.fromCharCode(65 + (n % 26)) + result;
    n = Math.floor(n / 26) - 1;
    if (n < 0) break;
  }
  return result;
}

export function createEmptyStructuralGrid(defaultSpacingMeters = 3): StructuralGrid {
  return {
    enabled: false,
    verticalLines: [],
    horizontalLines: [],
    defaultSpacingMeters: Math.max(0.5, defaultSpacingMeters),
  };
}

export function cloneStructuralGrid(grid?: StructuralGrid | null): StructuralGrid {
  if (!grid) return createEmptyStructuralGrid();
  return {
    enabled: Boolean(grid.enabled),
    defaultSpacingMeters:
      typeof grid.defaultSpacingMeters === 'number' && grid.defaultSpacingMeters > 0
        ? grid.defaultSpacingMeters
        : 3,
    verticalLines: (grid.verticalLines ?? []).map((l) => ({ ...l })),
    horizontalLines: (grid.horizontalLines ?? []).map((l) => ({ ...l })),
    ...(grid.reverseVertical ? { reverseVertical: true } : {}),
    ...(grid.reverseHorizontal ? { reverseHorizontal: true } : {}),
  };
}

export function hasStructuralGridLines(grid?: StructuralGrid | null): boolean {
  return Boolean(
    grid && (grid.verticalLines.length > 0 || grid.horizontalLines.length > 0)
  );
}

export function sortAndOptionallyReindex(
  lines: GridAxisLine[],
  axis: 'vertical' | 'horizontal',
  reindex = false,
  reversed = false
): GridAxisLine[] {
  const sorted = [...lines]
    .sort((a, b) => a.positionPx - b.positionPx)
    .map((l) => ({ ...l }));
  if (!reindex) return sorted;
  return sorted.map((line, idx) => {
    const labelIdx = reversed ? sorted.length - 1 - idx : idx;
    return {
      ...line,
      label: axis === 'vertical' ? String(labelIdx + 1) : indexToGridLetter(labelIdx),
    };
  });
}

/**
 * Flips the numbering/lettering direction along a structural grid axis:
 * vertical toggles left-to-right (1..N) <-> right-to-left (N..1);
 * horizontal toggles top-to-bottom (A..Z) <-> bottom-to-top (Z..A).
 */
export function flipGridAxisOrder(
  grid: StructuralGrid,
  axis: 'vertical' | 'horizontal'
): StructuralGrid {
  const next = cloneStructuralGrid(grid);
  if (axis === 'vertical') {
    const nextReversed = !next.reverseVertical;
    next.reverseVertical = nextReversed ? true : undefined;
    next.verticalLines = sortAndOptionallyReindex(
      next.verticalLines,
      'vertical',
      true,
      nextReversed
    );
  } else {
    const nextReversed = !next.reverseHorizontal;
    next.reverseHorizontal = nextReversed ? true : undefined;
    next.horizontalLines = sortAndOptionallyReindex(
      next.horizontalLines,
      'horizontal',
      true,
      nextReversed
    );
  }
  return next;
}

/**
 * Generates evenly spaced numbered vertical lines (1, 2, 3...) across the top
 * and lettered horizontal lines (A, B, C...) down the left, framing walls if present
 * or the sheet bounds if empty.
 */
export function generateStructuralGrid(
  walls: WallSegment[],
  sheetSize: { width: number; height: number },
  pxPerMeter: number,
  spacingMeters = 3,
  makeId: (prefix: string) => string = defaultMakeId
): StructuralGrid {
  const safePxPerMeter = Math.max(10, pxPerMeter || 100);
  const safeSpacingMeters = Math.max(0.5, Math.min(50, spacingMeters || 3));
  let stepPx = Math.max(MIN_BAY_PX, safeSpacingMeters * safePxPerMeter);

  let minX: number;
  let maxX: number;
  let minY: number;
  let maxY: number;

  if (walls.length > 0) {
    minX = Infinity;
    maxX = -Infinity;
    minY = Infinity;
    maxY = -Infinity;
    for (const w of walls) {
      minX = Math.min(minX, w.start.x, w.end.x);
      maxX = Math.max(maxX, w.start.x, w.end.x);
      minY = Math.min(minY, w.start.y, w.end.y);
      maxY = Math.max(maxY, w.start.y, w.end.y);
    }
    minX = Math.max(0, minX);
    minY = Math.max(0, minY);
    maxX = Math.min(sheetSize.width, maxX);
    maxY = Math.min(sheetSize.height, maxY);
    if (maxX - minX < stepPx * 0.5) {
      minX = Math.max(0, sheetSize.width * 0.12);
      maxX = Math.min(sheetSize.width, sheetSize.width * 0.88);
    }
    if (maxY - minY < stepPx * 0.5) {
      minY = Math.max(0, sheetSize.height * 0.12);
      maxY = Math.min(sheetSize.height, sheetSize.height * 0.88);
    }
  } else {
    minX = Math.round(sheetSize.width * 0.1);
    maxX = Math.round(sheetSize.width * 0.9);
    minY = Math.round(sheetSize.height * 0.1);
    maxY = Math.round(sheetSize.height * 0.9);
  }

  const sliverThresholdPx = Math.max(44, stepPx * 0.35);

  const verticalLines: GridAxisLine[] = [];
  const xCount = Math.max(2, Math.ceil((maxX - minX) / stepPx) + 1);
  for (let i = 0; i < xCount; i++) {
    const pos = Math.round(minX + i * stepPx);
    if (pos > sheetSize.width + 2) break;
    verticalLines.push({
      id: makeId('gcol'),
      label: String(i + 1),
      positionPx: Math.min(sheetSize.width, Math.max(0, pos)),
    });
  }
  // Ensure the last vertical line sits cleanly at maxX without creating a cramped sliver bay
  if (walls.length > 0 && verticalLines.length >= 2) {
    const lastIdx = verticalLines.length - 1;
    const rem = maxX - verticalLines[lastIdx].positionPx;
    if (rem > 4) {
      const snappedMaxX = Math.round(Math.min(sheetSize.width, maxX));
      if (rem < sliverThresholdPx) {
        verticalLines[lastIdx] = { ...verticalLines[lastIdx], positionPx: snappedMaxX };
      } else {
        verticalLines.push({
          id: makeId('gcol'),
          label: String(verticalLines.length + 1),
          positionPx: snappedMaxX,
        });
      }
    }
  }

  const horizontalLines: GridAxisLine[] = [];
  const yCount = Math.max(2, Math.ceil((maxY - minY) / stepPx) + 1);
  for (let i = 0; i < yCount; i++) {
    const pos = Math.round(minY + i * stepPx);
    if (pos > sheetSize.height + 2) break;
    horizontalLines.push({
      id: makeId('grow'),
      label: indexToGridLetter(i),
      positionPx: Math.min(sheetSize.height, Math.max(0, pos)),
    });
  }
  if (walls.length > 0 && horizontalLines.length >= 2) {
    const lastIdx = horizontalLines.length - 1;
    const rem = maxY - horizontalLines[lastIdx].positionPx;
    if (rem > 4) {
      const snappedMaxY = Math.round(Math.min(sheetSize.height, maxY));
      if (rem < sliverThresholdPx) {
        horizontalLines[lastIdx] = { ...horizontalLines[lastIdx], positionPx: snappedMaxY };
      } else {
        horizontalLines.push({
          id: makeId('grow'),
          label: indexToGridLetter(horizontalLines.length),
          positionPx: snappedMaxY,
        });
      }
    }
  }

  return {
    enabled: true,
    verticalLines,
    horizontalLines,
    defaultSpacingMeters: safeSpacingMeters,
  };
}

function clusterAxisPositions(positions: number[], tolerancePx = 12): number[] {
  if (positions.length === 0) return [];
  const sorted = [...positions].sort((a, b) => a - b);
  const clusters: number[][] = [[sorted[0]]];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    const lastCluster = clusters[clusters.length - 1];
    const avg = lastCluster.reduce((s, v) => s + v, 0) / lastCluster.length;
    if (Math.abs(cur - avg) <= tolerancePx) {
      lastCluster.push(cur);
    } else {
      clusters.push([cur]);
    }
  }
  return clusters.map((c) => Math.round(c.reduce((s, v) => s + v, 0) / c.length));
}

/**
 * Generates structural grid lines snapped directly to distinct axis-aligned outer
 * wall centerlines (falling back to inner walls or auto-grid when none are found).
 */
export function generateGridFromOuterWalls(
  walls: WallSegment[],
  sheetSize: { width: number; height: number },
  pxPerMeter: number,
  defaultSpacingMeters = 3,
  makeId: (prefix: string) => string = defaultMakeId
): StructuralGrid {
  const sourceWalls = walls.some((w) => w.kind === 'outer')
    ? walls.filter((w) => w.kind === 'outer')
    : walls;

  const xs: number[] = [];
  const ys: number[] = [];
  for (const w of sourceWalls) {
    const dx = Math.abs(w.end.x - w.start.x);
    const dy = Math.abs(w.end.y - w.start.y);
    if (dx <= Math.max(4, dy * 0.12) && dy >= 10) {
      xs.push((w.start.x + w.end.x) / 2);
    } else if (dy <= Math.max(4, dx * 0.12) && dx >= 10) {
      ys.push((w.start.y + w.end.y) / 2);
    }
  }

  // Also include inner partition major axes if we want interior column lines
  const innerWalls = walls.filter((w) => w.kind === 'inner');
  for (const w of innerWalls) {
    const dx = Math.abs(w.end.x - w.start.x);
    const dy = Math.abs(w.end.y - w.start.y);
    if (dx <= Math.max(4, dy * 0.12) && dy >= 30) {
      xs.push((w.start.x + w.end.x) / 2);
    } else if (dy <= Math.max(4, dx * 0.12) && dx >= 30) {
      ys.push((w.start.y + w.end.y) / 2);
    }
  }

  const clusteredX = clusterAxisPositions(xs, 14);
  const clusteredY = clusterAxisPositions(ys, 14);

  if (clusteredX.length === 0 && clusteredY.length === 0) {
    return generateStructuralGrid(
      walls,
      sheetSize,
      pxPerMeter,
      defaultSpacingMeters,
      makeId
    );
  }

  return {
    enabled: true,
    defaultSpacingMeters: Math.max(0.5, defaultSpacingMeters),
    verticalLines: clusteredX.map((pos, idx) => ({
      id: makeId('gcol'),
      label: String(idx + 1),
      positionPx: Math.max(0, Math.min(sheetSize.width, pos)),
    })),
    horizontalLines: clusteredY.map((pos, idx) => ({
      id: makeId('grow'),
      label: indexToGridLetter(idx),
      positionPx: Math.max(0, Math.min(sheetSize.height, pos)),
    })),
  };
}

export function addGridLine(
  grid: StructuralGrid,
  axis: 'vertical' | 'horizontal',
  pxPerMeter: number,
  sheetSize: { width: number; height: number },
  makeId: (prefix: string) => string = defaultMakeId
): StructuralGrid {
  const next = cloneStructuralGrid(grid);
  const lines = axis === 'vertical' ? next.verticalLines : next.horizontalLines;

  const limit = axis === 'vertical' ? sheetSize.width : sheetSize.height;
  const stepPx = Math.max(MIN_BAY_PX, next.defaultSpacingMeters * Math.max(10, pxPerMeter));
  const sorted = sortAndOptionallyReindex(lines, axis, false);

  let nextPos =
    sorted.length === 0
      ? Math.round(limit * 0.2)
      : Math.round(sorted[sorted.length - 1].positionPx + stepPx);
  if (nextPos > limit) {
    // Place cleanly inside available space if end is reached
    nextPos =
      sorted.length === 0
        ? Math.round(limit * 0.5)
        : Math.min(limit, Math.round(sorted[sorted.length - 1].positionPx + 24));
  }

  const reversed =
    axis === 'vertical' ? Boolean(next.reverseVertical) : Boolean(next.reverseHorizontal);
  const newLine: GridAxisLine = {
    id: makeId(axis === 'vertical' ? 'gcol' : 'grow'),
    label: axis === 'vertical' ? String(sorted.length + 1) : indexToGridLetter(sorted.length),
    positionPx: Math.max(0, Math.min(limit, nextPos)),
  };

  next.enabled = true;
  if (axis === 'vertical') {
    next.verticalLines = sortAndOptionallyReindex([...sorted, newLine], 'vertical', true, reversed);
  } else {
    next.horizontalLines = sortAndOptionallyReindex([...sorted, newLine], 'horizontal', true, reversed);
  }
  return next;
}

export function removeGridLine(
  grid: StructuralGrid,
  axis: 'vertical' | 'horizontal',
  lineId: string,
  reindex = true
): StructuralGrid {
  const next = cloneStructuralGrid(grid);
  if (axis === 'vertical') {
    const filtered = next.verticalLines.filter((l) => l.id !== lineId);
    next.verticalLines = sortAndOptionallyReindex(
      filtered,
      'vertical',
      reindex,
      Boolean(next.reverseVertical)
    );
  } else {
    const filtered = next.horizontalLines.filter((l) => l.id !== lineId);
    next.horizontalLines = sortAndOptionallyReindex(
      filtered,
      'horizontal',
      reindex,
      Boolean(next.reverseHorizontal)
    );
  }
  return next;
}

export function moveGridLine(
  grid: StructuralGrid,
  axis: 'vertical' | 'horizontal',
  lineId: string,
  nextPositionPx: number,
  sheetSize: { width: number; height: number }
): StructuralGrid {
  const next = cloneStructuralGrid(grid);
  const limit = axis === 'vertical' ? sheetSize.width : sheetSize.height;
  const clamped = Math.max(0, Math.min(limit, Math.round(nextPositionPx * 10) / 10));

  const target = axis === 'vertical' ? next.verticalLines : next.horizontalLines;
  const idx = target.findIndex((l) => l.id === lineId);
  if (idx === -1) return next;
  target[idx] = { ...target[idx], positionPx: clamped };
  return next;
}

/**
 * Updates the spacing (in meters) between line[bayIndex] and line[bayIndex + 1],
 * shifting downstream lines along that axis to keep subsequent bay widths unchanged.
 */
export function setGridBaySpacing(
  grid: StructuralGrid,
  axis: 'vertical' | 'horizontal',
  bayIndex: number,
  spacingMeters: number,
  pxPerMeter: number,
  sheetSize: { width: number; height: number }
): StructuralGrid {
  const next = cloneStructuralGrid(grid);
  const lines = sortAndOptionallyReindex(
    axis === 'vertical' ? next.verticalLines : next.horizontalLines,
    axis,
    false
  );
  if (bayIndex < 0 || bayIndex >= lines.length - 1) return next;

  const limit = axis === 'vertical' ? sheetSize.width : sheetSize.height;
  const safeMeters = Math.max(0.2, Math.min(200, spacingMeters));
  const desiredPx = safeMeters * Math.max(10, pxPerMeter);
  const currentGap = lines[bayIndex + 1].positionPx - lines[bayIndex].positionPx;
  const delta = desiredPx - currentGap;

  for (let i = bayIndex + 1; i < lines.length; i++) {
    lines[i] = {
      ...lines[i],
      positionPx: Math.max(
        lines[i - 1].positionPx + MIN_BAY_PX * 0.5,
        Math.min(limit, Math.round((lines[i].positionPx + delta) * 10) / 10)
      ),
    };
  }

  if (axis === 'vertical') next.verticalLines = lines;
  else next.horizontalLines = lines;
  return next;
}

/**
 * Applies a uniform bay spacing (in meters) across all lines on an axis,
 * keeping the first line anchored in place.
 */
export function setGridUniformSpacing(
  grid: StructuralGrid,
  axis: 'vertical' | 'horizontal',
  spacingMeters: number,
  pxPerMeter: number,
  sheetSize: { width: number; height: number }
): StructuralGrid {
  const next = cloneStructuralGrid(grid);
  const lines = sortAndOptionallyReindex(
    axis === 'vertical' ? next.verticalLines : next.horizontalLines,
    axis,
    false
  );
  if (lines.length === 0) return next;

  const limit = axis === 'vertical' ? sheetSize.width : sheetSize.height;
  const safeMeters = Math.max(0.2, Math.min(200, spacingMeters));
  const stepPx = Math.max(MIN_BAY_PX, safeMeters * Math.max(10, pxPerMeter));
  const anchor = lines[0].positionPx;

  const updated = lines.map((l, i) => ({
    ...l,
    positionPx: Math.max(0, Math.min(limit, Math.round((anchor + i * stepPx) * 10) / 10)),
  }));

  next.defaultSpacingMeters = safeMeters;
  if (axis === 'vertical') next.verticalLines = updated;
  else next.horizontalLines = updated;
  return next;
}

export function getStructuralGridSnapPoints(grid?: StructuralGrid | null): {
  xs: number[];
  ys: number[];
  intersections: Point[];
} {
  if (!grid || !grid.enabled) {
    return { xs: [], ys: [], intersections: [] };
  }
  const xs = grid.verticalLines.map((l) => l.positionPx);
  const ys = grid.horizontalLines.map((l) => l.positionPx);
  const intersections: Point[] = [];
  for (const x of xs) {
    for (const y of ys) {
      intersections.push({ x, y });
    }
  }
  return { xs, ys, intersections };
}

export interface GridAlignmentParams {
  sourceGrid: StructuralGrid;
  referenceGrid: StructuralGrid;
  anchorColSourceId: string;
  anchorColRefId: string;
  anchorRowSourceId: string;
  anchorRowRefId: string;
  spanColSourceId?: string;
  spanColRefId?: string;
  spanRowSourceId?: string;
  spanRowRefId?: string;
  scaleMode: 'uniform' | 'independent' | 'none';
}

export interface GridAlignmentResult {
  valid: boolean;
  reason?: string;
  srcAnchor: Point;
  refAnchor: Point;
  offsetX: number;
  offsetY: number;
  scaleX: number;
  scaleY: number;
  rawScaleX?: number;
  rawScaleY?: number;
}

export function computeGridAlignmentTransform(
  params: GridAlignmentParams
): GridAlignmentResult {
  const {
    sourceGrid,
    referenceGrid,
    anchorColSourceId,
    anchorColRefId,
    anchorRowSourceId,
    anchorRowRefId,
    spanColSourceId,
    spanColRefId,
    spanRowSourceId,
    spanRowRefId,
    scaleMode,
  } = params;

  const srcColA = sourceGrid.verticalLines.find((l) => l.id === anchorColSourceId);
  const refColA = referenceGrid.verticalLines.find((l) => l.id === anchorColRefId);
  const srcRowA = sourceGrid.horizontalLines.find((l) => l.id === anchorRowSourceId);
  const refRowA = referenceGrid.horizontalLines.find((l) => l.id === anchorRowRefId);

  if (!srcColA || !refColA || !srcRowA || !refRowA) {
    return {
      valid: false,
      reason: 'Select valid anchor column and row pairs on both floors.',
      srcAnchor: { x: 0, y: 0 },
      refAnchor: { x: 0, y: 0 },
      offsetX: 0,
      offsetY: 0,
      scaleX: 1,
      scaleY: 1,
    };
  }

  const srcAnchor: Point = { x: srcColA.positionPx, y: srcRowA.positionPx };
  const refAnchor: Point = { x: refColA.positionPx, y: refRowA.positionPx };
  const offsetX = refAnchor.x - srcAnchor.x;
  const offsetY = refAnchor.y - srcAnchor.y;

  if (scaleMode === 'none') {
    return {
      valid: true,
      srcAnchor,
      refAnchor,
      offsetX,
      offsetY,
      scaleX: 1,
      scaleY: 1,
    };
  }

  let rawScaleX: number | undefined;
  let rawScaleY: number | undefined;

  if (spanColSourceId && spanColRefId) {
    const srcColB = sourceGrid.verticalLines.find((l) => l.id === spanColSourceId);
    const refColB = referenceGrid.verticalLines.find((l) => l.id === spanColRefId);
    if (srcColB && refColB && srcColB.id !== srcColA.id && refColB.id !== refColA.id) {
      const sSpan = srcColB.positionPx - srcColA.positionPx;
      const rSpan = refColB.positionPx - refColA.positionPx;
      if (Math.abs(sSpan) > 4 && Math.abs(rSpan) > 4 && sSpan * rSpan > 0) {
        rawScaleX = rSpan / sSpan;
      }
    }
  }

  if (spanRowSourceId && spanRowRefId) {
    const srcRowB = sourceGrid.horizontalLines.find((l) => l.id === spanRowSourceId);
    const refRowB = referenceGrid.horizontalLines.find((l) => l.id === spanRowRefId);
    if (srcRowB && refRowB && srcRowB.id !== srcRowA.id && refRowB.id !== refRowA.id) {
      const sSpan = srcRowB.positionPx - srcRowA.positionPx;
      const rSpan = refRowB.positionPx - refRowA.positionPx;
      if (Math.abs(sSpan) > 4 && Math.abs(rSpan) > 4 && sSpan * rSpan > 0) {
        rawScaleY = rSpan / sSpan;
      }
    }
  }

  const clampScale = (s: number) => Math.max(0.2, Math.min(5, s));

  let scaleX = 1;
  let scaleY = 1;

  if (scaleMode === 'uniform') {
    if (rawScaleX !== undefined && rawScaleY !== undefined) {
      const avg = clampScale((rawScaleX + rawScaleY) / 2);
      scaleX = avg;
      scaleY = avg;
    } else if (rawScaleX !== undefined) {
      scaleX = clampScale(rawScaleX);
      scaleY = clampScale(rawScaleX);
    } else if (rawScaleY !== undefined) {
      scaleX = clampScale(rawScaleY);
      scaleY = clampScale(rawScaleY);
    }
  } else if (scaleMode === 'independent') {
    if (rawScaleX !== undefined) scaleX = clampScale(rawScaleX);
    if (rawScaleY !== undefined) scaleY = clampScale(rawScaleY);
  }

  return {
    valid: true,
    srcAnchor,
    refAnchor,
    offsetX,
    offsetY,
    scaleX,
    scaleY,
    rawScaleX,
    rawScaleY,
  };
}

export function transformPointByAlignment(
  pt: Point,
  transform: Pick<GridAlignmentResult, 'srcAnchor' | 'refAnchor' | 'scaleX' | 'scaleY'>
): Point {
  return {
    x:
      Math.round(
        (transform.refAnchor.x + (pt.x - transform.srcAnchor.x) * transform.scaleX) * 100
      ) / 100,
    y:
      Math.round(
        (transform.refAnchor.y + (pt.y - transform.srcAnchor.y) * transform.scaleY) * 100
      ) / 100,
  };
}

export interface ApplyGridAlignmentOptions {
  transformWalls: boolean;
  transformDimensionsAndAreas: boolean;
  transformLabels: boolean;
  syncReferenceCalibration: boolean;
  referenceCalibration: CalibrationState;
  referenceGrid?: StructuralGrid;
}

export function applyGridAlignmentToFloor(
  target: {
    walls: WallSegment[];
    openings: WallOpening[];
    dimensions: ManualDimension[];
    areaMeasurements: AreaMeasurement[];
    labels: PlanLabel[];
    structuralGrid?: StructuralGrid;
    calibration: CalibrationState;
  },
  transform: GridAlignmentResult,
  options: ApplyGridAlignmentOptions
) {
  const xform = (pt: Point) => transformPointByAlignment(pt, transform);

  const walls = options.transformWalls
    ? target.walls.map((w) => ({
        ...w,
        start: xform(w.start),
        end: xform(w.end),
      }))
    : target.walls.map((w) => ({
        ...w,
        start: { ...w.start },
        end: { ...w.end },
      }));

  // Openings ride on their host walls via normalized parameter `t`
  const openings = target.openings.map((o) => ({ ...o }));

  const dimensions = options.transformDimensionsAndAreas
    ? target.dimensions.map((d) => ({
        ...d,
        start: xform(d.start),
        end: xform(d.end),
      }))
    : target.dimensions.map((d) => ({
        ...d,
        start: { ...d.start },
        end: { ...d.end },
      }));

  const areaMeasurements = options.transformDimensionsAndAreas
    ? target.areaMeasurements.map((a) => ({
        ...a,
        points: a.points.map(xform),
      }))
    : target.areaMeasurements.map((a) => ({
        ...a,
        points: a.points.map((p) => ({ ...p })),
      }));

  const labels = options.transformLabels
    ? target.labels.map((l) => ({
        ...l,
        position: xform(l.position),
      }))
    : target.labels.map((l) => ({
        ...l,
        position: { ...l.position },
      }));

  const nextGrid = cloneStructuralGrid(target.structuralGrid);
  nextGrid.verticalLines = nextGrid.verticalLines.map((l) => ({
    ...l,
    positionPx: xform({ x: l.positionPx, y: 0 }).x,
  }));
  nextGrid.horizontalLines = nextGrid.horizontalLines.map((l) => ({
    ...l,
    positionPx: xform({ x: 0, y: l.positionPx }).y,
  }));
  if (options.referenceGrid && nextGrid.defaultSpacingMeters <= 0) {
    nextGrid.defaultSpacingMeters = options.referenceGrid.defaultSpacingMeters;
  }

  const calibration: CalibrationState = options.syncReferenceCalibration
    ? {
        ...options.referenceCalibration,
        referenceStart: options.referenceCalibration.referenceStart
          ? { ...options.referenceCalibration.referenceStart }
          : undefined,
        referenceEnd: options.referenceCalibration.referenceEnd
          ? { ...options.referenceCalibration.referenceEnd }
          : undefined,
      }
    : {
        ...target.calibration,
        referenceStart: target.calibration.referenceStart
          ? xform(target.calibration.referenceStart)
          : undefined,
        referenceEnd: target.calibration.referenceEnd
          ? xform(target.calibration.referenceEnd)
          : undefined,
      };

  return {
    walls,
    openings,
    dimensions,
    areaMeasurements,
    labels,
    structuralGrid: nextGrid,
    calibration,
  };
}

export interface RectBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface RoomGridAddressInfo {
  address: string;
  colLabels: string[];
  rowLabels: string[];
  colRange: [number, number] | null;
  rowRange: [number, number] | null;
}

export function computePolygonBounds(polygon: Point[]): RectBounds {
  if (polygon.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of polygon) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

function findAxisSpanIndices(
  lines: GridAxisLine[],
  minPos: number,
  maxPos: number,
  tolPx = 12
): [number, number] | null {
  if (lines.length === 0) return null;
  if (lines.length === 1) return [0, 0];

  const center = (minPos + maxPos) / 2;
  // Nearest grid line to room min/max edges if clearly aligned or overlapping
  let startIdx = -1;
  let endIdx = -1;

  for (let i = 0; i < lines.length; i++) {
    const pos = lines[i].positionPx;
    if (pos <= minPos + tolPx) startIdx = i;
    if (endIdx === -1 && pos >= maxPos - tolPx) endIdx = i;
  }

  // If the room extends before the first grid line or past the last, clamp gracefully
  if (startIdx === -1) startIdx = 0;
  if (endIdx === -1) endIdx = lines.length - 1;

  // If a room lies strictly inside a single bay, startIdx and endIdx bracket it cleanly
  if (endIdx < startIdx) {
    let nearest = 0;
    let bestDist = Infinity;
    for (let i = 0; i < lines.length; i++) {
      const d = Math.abs(lines[i].positionPx - center);
      if (d < bestDist) {
        bestDist = d;
        nearest = i;
      }
    }
    return [nearest, nearest];
  }

  // Avoid degenerate zero-width span when room overlaps between two adjacent axes
  if (startIdx === endIdx && lines.length >= 2) {
    const pos = lines[startIdx].positionPx;
    if (center > pos + tolPx && startIdx + 1 < lines.length) {
      return [startIdx, startIdx + 1];
    }
    if (center < pos - tolPx && startIdx - 1 >= 0) {
      return [startIdx - 1, startIdx];
    }
  }

  return [startIdx, endIdx];
}

function formatAxisLabelSpan(
  lines: GridAxisLine[],
  range: [number, number] | null,
  reversed = false
): {
  text: string;
  labels: string[];
} {
  if (!range || lines.length === 0) return { text: '', labels: [] };
  const [a, b] = range;
  const startLabel = lines[a]?.label ?? '';
  const endLabel = lines[b]?.label ?? '';
  if (!startLabel) return { text: '', labels: [] };
  if (a === b || startLabel === endLabel) {
    return { text: startLabel, labels: [startLabel] };
  }
  const slice = lines.slice(a, b + 1).map((l) => l.label);
  if (reversed) {
    return {
      text: `${endLabel}–${startLabel}`,
      labels: slice.reverse(),
    };
  }
  return {
    text: `${startLabel}–${endLabel}`,
    labels: slice,
  };
}

/**
 * Computes a room's structural grid address (e.g. "1–2 / A–B") from its
 * polygon bounds relative to the sorted vertical (numbered) and horizontal
 * (lettered) grid lines.
 */
export function computeRoomGridAddress(
  polygon: Point[],
  grid?: StructuralGrid | null,
  tolPx = 12
): RoomGridAddressInfo {
  if (!grid || !hasStructuralGridLines(grid) || polygon.length === 0) {
    return {
      address: '',
      colLabels: [],
      rowLabels: [],
      colRange: null,
      rowRange: null,
    };
  }
  const cols = sortAndOptionallyReindex(grid.verticalLines, 'vertical', false);
  const rows = sortAndOptionallyReindex(grid.horizontalLines, 'horizontal', false);
  const bounds = computePolygonBounds(polygon);

  const colRange = findAxisSpanIndices(cols, bounds.minX, bounds.maxX, tolPx);
  const rowRange = findAxisSpanIndices(rows, bounds.minY, bounds.maxY, tolPx);

  const colFmt = formatAxisLabelSpan(cols, colRange, Boolean(grid.reverseVertical));
  const rowFmt = formatAxisLabelSpan(rows, rowRange, Boolean(grid.reverseHorizontal));

  const parts: string[] = [];
  if (colFmt.text) parts.push(colFmt.text);
  if (rowFmt.text) parts.push(rowFmt.text);

  return {
    address: parts.join(' / '),
    colLabels: colFmt.labels,
    rowLabels: rowFmt.labels,
    colRange,
    rowRange,
  };
}

/**
 * Returns the designated reference floor, defaulting safely to the first floor.
 */
export function resolveReferenceFloor(
  floors: FloorPlanLevel[],
  referenceFloorId?: string | null
): FloorPlanLevel | undefined {
  if (floors.length === 0) return undefined;
  if (referenceFloorId) {
    const match = floors.find((f) => f.id === referenceFloorId);
    if (match) return match;
  }
  return floors[0];
}

/**
 * Synchronizes a target floor's calibration scale, sheet dimensions, and structural
 * grid layout from the designated reference floor without overwriting the target
 * floor's walls, openings, rooms, labels, or HVAC tags.
 */
export function syncFloorToReference(
  target: FloorPlanLevel,
  reference: FloorPlanLevel
): FloorPlanLevel {
  if (target.id === reference.id) return target;
  return {
    ...target,
    calibration: {
      ...reference.calibration,
      referenceStart: reference.calibration.referenceStart
        ? { ...reference.calibration.referenceStart }
        : undefined,
      referenceEnd: reference.calibration.referenceEnd
        ? { ...reference.calibration.referenceEnd }
        : undefined,
    },
    underlaySize: {
      width: reference.underlaySize.width,
      height: reference.underlaySize.height,
    },
    structuralGrid: cloneStructuralGrid(reference.structuralGrid),
  };
}

/**
 * Synchronizes all non-reference floors in the building stack to the designated
 * reference floor's scale, canvas sheet dimensions, and structural grid layout.
 */
export function syncAllFloorsToReference(
  floors: FloorPlanLevel[],
  referenceFloorId?: string | null
): FloorPlanLevel[] {
  const reference = resolveReferenceFloor(floors, referenceFloorId);
  if (!reference) return floors;
  return floors.map((floor) => syncFloorToReference(floor, reference));
}

function rectOverlapArea(a: RectBounds, b: RectBounds): number {
  const ox = Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX));
  const oy = Math.max(0, Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY));
  return ox * oy;
}

function buildAdjacentFloorRoomRecords(
  floor: FloorPlanLevel,
  referenceGrid?: StructuralGrid | null
) {
  const rooms = detectClosedRooms(floor.walls, floor.calibration.pxPerMeter);
  const manualLabels = floor.labels.filter((l) => l.source === 'manual');
  const activeGrid = hasStructuralGridLines(referenceGrid)
    ? referenceGrid
    : floor.structuralGrid;
  return rooms.map((room) => {
    const label = resolveRoomNameFromDrawing(
      room,
      floor.drawingTextHints,
      manualLabels
    );
    const bounds = computePolygonBounds(room.polygon);
    const area = Math.max(1, (bounds.maxX - bounds.minX) * (bounds.maxY - bounds.minY));
    const addr = computeRoomGridAddress(room.polygon, activeGrid);
    const hvac = Object.prototype.hasOwnProperty.call(floor.roomHvacTags ?? {}, room.id)
      ? floor.roomHvacTags[room.id]
      : undefined;
    return {
      floorId: floor.id,
      floorName: floor.name,
      roomId: room.id,
      roomLabel: label,
      bounds,
      area,
      gridAddress: addr.address,
      hvac,
    };
  });
}

function matchRoomsAcrossFloors(
  activeBounds: RectBounds,
  activeArea: number,
  activeGridAddress: string,
  candidates: ReturnType<typeof buildAdjacentFloorRoomRecords>
): RoomCrossFloorLink[] {
  const links: RoomCrossFloorLink[] = [];
  for (const cand of candidates) {
    const overlap = rectOverlapArea(activeBounds, cand.bounds);
    const minArea = Math.max(1, Math.min(activeArea, cand.area));
    const overlapRatio = Math.min(1, overlap / minArea);
    const sameAddress =
      Boolean(activeGridAddress) &&
      Boolean(cand.gridAddress) &&
      activeGridAddress === cand.gridAddress;
    if (overlapRatio >= 0.12 || sameAddress) {
      links.push({
        floorId: cand.floorId,
        floorName: cand.floorName,
        roomId: cand.roomId,
        roomLabel: cand.roomLabel,
        gridAddress: cand.gridAddress,
        hvac: cand.hvac,
        overlapRatio,
      });
    }
  }
  return links.sort((a, b) => b.overlapRatio - a.overlapRatio);
}

/**
 * Enriches the active floor's Room Schedule rows with each room's structural
 * grid address (e.g. "1–2 / A–B") and linked rooms directly above and below
 * on adjacent floors sharing the same grid address / footprint.
 */
export function enrichRoomScheduleWithCrossFloorLinks(
  rows: RoomScheduleRow[],
  activeFloor: FloorPlanLevel,
  floors: FloorPlanLevel[],
  referenceFloorId?: string | null
): RoomScheduleRow[] {
  const referenceFloor = resolveReferenceFloor(floors, referenceFloorId);
  const gridForAddress = hasStructuralGridLines(activeFloor.structuralGrid)
    ? activeFloor.structuralGrid
    : referenceFloor?.structuralGrid;
  const referenceGrid = hasStructuralGridLines(referenceFloor?.structuralGrid)
    ? referenceFloor?.structuralGrid
    : gridForAddress;

  const activeIdx = floors.findIndex((f) => f.id === activeFloor.id);
  const floorBelow = activeIdx > 0 ? floors[activeIdx - 1] : undefined;
  const floorAbove =
    activeIdx >= 0 && activeIdx < floors.length - 1 ? floors[activeIdx + 1] : undefined;

  const belowRecords = floorBelow
    ? buildAdjacentFloorRoomRecords(floorBelow, referenceGrid)
    : [];
  const aboveRecords = floorAbove
    ? buildAdjacentFloorRoomRecords(floorAbove, referenceGrid)
    : [];

  return rows.map((row) => {
    const bounds = computePolygonBounds(row.room.polygon);
    const area = Math.max(1, (bounds.maxX - bounds.minX) * (bounds.maxY - bounds.minY));
    const addr = computeRoomGridAddress(row.room.polygon, referenceGrid);
    const displayAddr = computeRoomGridAddress(row.room.polygon, gridForAddress).address || addr.address;

    const aboveRooms =
      !row.isStandaloneArea && aboveRecords.length > 0
        ? matchRoomsAcrossFloors(bounds, area, addr.address, aboveRecords)
        : [];
    const belowRooms =
      !row.isStandaloneArea && belowRecords.length > 0
        ? matchRoomsAcrossFloors(bounds, area, addr.address, belowRecords)
        : [];

    return {
      ...row,
      gridAddress: displayAddr,
      aboveRooms,
      belowRooms,
    };
  });
}

/**
 * Builds non-interactive ghost overlay payloads for the immediate floor below
 * (activeIdx - 1) and/or above (activeIdx + 1) using the designated reference
 * floor's structural grid for consistent grid addresses.
 */
export function buildAdjacentFloorGhostLayers(
  activeFloor: FloorPlanLevel,
  floors: FloorPlanLevel[],
  referenceFloorId?: string | null,
  mode: AdjacentFloorGhostMode = 'both'
): AdjacentFloorGhostLayer[] {
  const activeIdx = floors.findIndex((f) => f.id === activeFloor.id);
  if (activeIdx < 0) return [];

  const referenceFloor = resolveReferenceFloor(floors, referenceFloorId);
  const referenceGrid = hasStructuralGridLines(referenceFloor?.structuralGrid)
    ? referenceFloor?.structuralGrid
    : hasStructuralGridLines(activeFloor.structuralGrid)
    ? activeFloor.structuralGrid
    : undefined;

  const toGhostLayer = (
    floor: FloorPlanLevel,
    direction: 'above' | 'below'
  ): AdjacentFloorGhostLayer => {
    const rooms = detectClosedRooms(floor.walls, floor.calibration.pxPerMeter);
    const manualLabels = floor.labels.filter((l) => l.source === 'manual');
    const activeGrid = hasStructuralGridLines(referenceGrid)
      ? referenceGrid
      : floor.structuralGrid;
    return {
      direction,
      floorId: floor.id,
      floorName: floor.name,
      walls: floor.walls,
      rooms: rooms.map((room) => ({
        roomId: room.id,
        label: resolveRoomNameFromDrawing(room, floor.drawingTextHints, manualLabels),
        polygon: room.polygon,
        centroid: room.centroid,
        gridAddress: computeRoomGridAddress(room.polygon, activeGrid).address,
        hvac: Object.prototype.hasOwnProperty.call(floor.roomHvacTags ?? {}, room.id)
          ? floor.roomHvacTags[room.id]
          : undefined,
      })),
    };
  };

  const result: AdjacentFloorGhostLayer[] = [];
  if ((mode === 'both' || mode === 'below') && activeIdx > 0) {
    result.push(toGhostLayer(floors[activeIdx - 1], 'below'));
  }
  if ((mode === 'both' || mode === 'above') && activeIdx < floors.length - 1) {
    result.push(toGhostLayer(floors[activeIdx + 1], 'above'));
  }
  return result;
}

