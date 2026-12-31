import type {
  ClipboardOpeningPayload,
  ClipboardWallSectionPayload,
  CutWallFilter,
  DoorVariant,
  OpeningGroupSizeOption,
  OpeningGroupSummary,
  OpeningKind,
  OpeningPreset,
  Point,
  UnitType,
  WallOpening,
  WallSegment,
} from '../types/floorplan';
import {
  closestPointOnSegment,
  computeOpeningAreaSqM,
  distance,
  metersToUnit,
} from './geometry';

/**
 * Formats a number with up to 3 decimal places without forcing 2-decimal or
 * integer rounding, trimming redundant trailing zeros (e.g. 1.275 -> "1.275",
 * 1.250 -> "1.25", 0.900 -> "0.9", 92.5 -> "92.5").
 */
export function formatDecimalUpTo3(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 1000) / 1000;
  if (Object.is(rounded, -0) || rounded === 0) return '0';
  return rounded.toFixed(3).replace(/\.?0+$/, '');
}

/**
 * Converts meters to the target display unit and formats up to 3 decimal places
 * without auto-rounding to 2 decimals or integers.
 */
export function formatUnitDecimal(meters: number, unit: UnitType): string {
  return formatDecimalUpTo3(metersToUnit(meters, unit));
}

export interface OpeningDimensionChoice {
  key: string;
  source: 'preset' | 'group';
  code: string;
  label: string;
  kind: OpeningKind;
  widthMeters: number;
  heightMeters: number;
  sillHeightMeters: number;
  doorVariant?: DoorVariant;
  assignGroupCode?: string;
}

const MIN_WALL_SEGMENT_PX = 8;

/**
 * Deterministic dimension signature used to auto-group doors and windows
 * of identical size and door leaf configuration across floors.
 */
export function getOpeningDimensionSignature(
  opening: Pick<
    WallOpening,
    'kind' | 'widthMeters' | 'heightMeters' | 'sillHeightMeters' | 'doorVariant'
  >
): string {
  const w = Math.round(opening.widthMeters * 1000);
  const defH = opening.kind === 'door' ? 2.1 : 1.2;
  const h = Math.round((opening.heightMeters ?? defH) * 1000);
  const sill =
    opening.kind === 'window'
      ? Math.round((opening.sillHeightMeters ?? 0.9) * 1000)
      : 0;
  const variant =
    opening.kind === 'door' ? opening.doorVariant ?? 'single' : 'win';
  return `${opening.kind}|${w}|${h}|${sill}|${variant}`;
}

/**
 * Groups openings by explicit `manualGroupCode` (allowing mixed dimensions inside
 * the same group) and auto-groups unassigned openings by identical dimension
 * signature (D1, D2... / W1, W2...) with optional user code overrides.
 */
export function buildOpeningGroups(
  openings: WallOpening[],
  customCodes: Record<string, string> = {}
): OpeningGroupSummary[] {
  type Bucket = {
    isManual: boolean;
    manualCode?: string;
    sample: WallOpening;
    ids: string[];
    totalArea: number;
    sizesMap: Map<string, OpeningGroupSizeOption>;
  };

  const map = new Map<string, Bucket>();

  for (const op of openings) {
    const manual = op.manualGroupCode?.trim();
    const key = manual
      ? `manual::${op.kind}::${manual}`
      : getOpeningDimensionSignature(op);
    const dimSig = getOpeningDimensionSignature(op);
    const defH = op.kind === 'door' ? 2.1 : 1.2;
    const heightMeters = op.heightMeters ?? defH;
    const sillHeightMeters =
      op.kind === 'window' ? op.sillHeightMeters ?? 0.9 : 0;
    const doorVariant =
      op.kind === 'door' ? op.doorVariant ?? 'single' : undefined;
    const area = computeOpeningAreaSqM(op);

    const existing = map.get(key);
    if (existing) {
      existing.ids.push(op.id);
      existing.totalArea += area;
      const sizeEntry = existing.sizesMap.get(dimSig);
      if (sizeEntry) {
        sizeEntry.count += 1;
      } else {
        existing.sizesMap.set(dimSig, {
          widthMeters: op.widthMeters,
          heightMeters,
          sillHeightMeters,
          doorVariant,
          count: 1,
        });
      }
    } else {
      const sizesMap = new Map<string, OpeningGroupSizeOption>();
      sizesMap.set(dimSig, {
        widthMeters: op.widthMeters,
        heightMeters,
        sillHeightMeters,
        doorVariant,
        count: 1,
      });
      map.set(key, {
        isManual: Boolean(manual),
        manualCode: manual || undefined,
        sample: op,
        ids: [op.id],
        totalArea: area,
        sizesMap,
      });
    }
  }

  const doors: Array<[string, Bucket]> = [];
  const windows: Array<[string, Bucket]> = [];

  for (const entry of map.entries()) {
    if (entry[1].sample.kind === 'door') doors.push(entry);
    else windows.push(entry);
  }

  const sortBySizeThenQty = (
    a: [string, Bucket],
    b: [string, Bucket]
  ) => {
    if (a[1].isManual !== b[1].isManual) {
      return a[1].isManual ? -1 : 1;
    }
    if (a[1].isManual && b[1].isManual) {
      return (a[1].manualCode ?? '').localeCompare(b[1].manualCode ?? '');
    }
    if (Math.abs(a[1].sample.widthMeters - b[1].sample.widthMeters) > 0.0005) {
      return b[1].sample.widthMeters - a[1].sample.widthMeters;
    }
    const ha = a[1].sample.heightMeters ?? (a[1].sample.kind === 'door' ? 2.1 : 1.2);
    const hb = b[1].sample.heightMeters ?? (b[1].sample.kind === 'door' ? 2.1 : 1.2);
    if (Math.abs(ha - hb) > 0.0005) return hb - ha;
    return b[1].ids.length - a[1].ids.length;
  };

  doors.sort(sortBySizeThenQty);
  windows.sort(sortBySizeThenQty);

  const buildList = (
    entries: Array<[string, Bucket]>,
    prefix: 'D' | 'W'
  ): OpeningGroupSummary[] => {
    let autoIndex = 0;
    return entries.map(([signature, data]) => {
      const override = data.isManual
        ? data.manualCode
        : customCodes[signature]?.trim();
      const defaultCode = data.isManual
        ? data.manualCode ?? `${prefix}${++autoIndex}`
        : `${prefix}${++autoIndex}`;
      const defH = prefix === 'D' ? 2.1 : 1.2;
      const heightMeters = data.sample.heightMeters ?? defH;
      const sillHeightMeters =
        prefix === 'W' ? data.sample.sillHeightMeters ?? 0.9 : 0;
      const areaPerUnitSqM = computeOpeningAreaSqM(data.sample);
      const distinctSizes = Array.from(data.sizesMap.values()).sort((a, b) => {
        if (Math.abs(b.widthMeters - a.widthMeters) > 0.0005) {
          return b.widthMeters - a.widthMeters;
        }
        if (Math.abs(b.heightMeters - a.heightMeters) > 0.0005) {
          return b.heightMeters - a.heightMeters;
        }
        return b.count - a.count;
      });
      return {
        signature,
        code: override || defaultCode,
        isCustomCode: Boolean(override),
        isManualGroup: data.isManual,
        kind: data.sample.kind,
        widthMeters: data.sample.widthMeters,
        heightMeters,
        sillHeightMeters,
        doorVariant:
          prefix === 'D' ? data.sample.doorVariant ?? 'single' : undefined,
        count: data.ids.length,
        areaPerUnitSqM,
        totalAreaSqM: data.totalArea,
        openingIds: data.ids,
        distinctSizes,
      };
    });
  };

  return [...buildList(doors, 'D'), ...buildList(windows, 'W')];
}

/**
 * Builds selectable dimension choices for a placed door or window from saved
 * presets and active groups on the floor (expanding mixed-size manual groups
 * so users can pick any specific dimension inside the group).
 */
export function buildOpeningDimensionChoices(
  kind: OpeningKind,
  groups: OpeningGroupSummary[],
  presets: OpeningPreset[],
  unit: UnitType
): OpeningDimensionChoice[] {
  const choices: OpeningDimensionChoice[] = [];
  const seen = new Set<string>();

  for (const preset of presets) {
    if (preset.kind !== kind) continue;
    const sizeText = `${formatUnitDecimal(preset.widthMeters, unit)}×${formatUnitDecimal(preset.heightMeters, unit)} ${unit}`;
    const key = `preset::${preset.id}`;
    choices.push({
      key,
      source: 'preset',
      code: preset.code,
      label: `${preset.code} · ${sizeText}`,
      kind: preset.kind,
      widthMeters: preset.widthMeters,
      heightMeters: preset.heightMeters,
      sillHeightMeters: preset.kind === 'window' ? preset.sillHeightMeters : 0,
      doorVariant: preset.kind === 'door' ? preset.doorVariant ?? 'single' : undefined,
      assignGroupCode: preset.code,
    });
    seen.add(`${preset.code}|${Math.round(preset.widthMeters * 1000)}|${Math.round(preset.heightMeters * 1000)}`);
  }

  for (const grp of groups) {
    if (grp.kind !== kind) continue;
    const sizes = grp.distinctSizes && grp.distinctSizes.length > 0
      ? grp.distinctSizes
      : [
          {
            widthMeters: grp.widthMeters,
            heightMeters: grp.heightMeters,
            sillHeightMeters: grp.sillHeightMeters,
            doorVariant: grp.doorVariant,
            count: grp.count,
          },
        ];
    for (const s of sizes) {
      const dedupeKey = `${grp.code}|${Math.round(s.widthMeters * 1000)}|${Math.round(s.heightMeters * 1000)}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      const sizeText = `${formatUnitDecimal(s.widthMeters, unit)}×${formatUnitDecimal(s.heightMeters, unit)} ${unit}`;
      choices.push({
        key: `group::${grp.signature}::${Math.round(s.widthMeters * 1000)}x${Math.round(s.heightMeters * 1000)}`,
        source: 'group',
        code: grp.code,
        label: `${grp.code} · ${sizeText}`,
        kind: grp.kind,
        widthMeters: s.widthMeters,
        heightMeters: s.heightMeters,
        sillHeightMeters: grp.kind === 'window' ? s.sillHeightMeters : 0,
        doorVariant: grp.kind === 'door' ? s.doorVariant ?? 'single' : undefined,
        assignGroupCode: grp.isManualGroup ? grp.code : undefined,
      });
    }
  }

  return choices;
}

/**
 * Returns a fast lookup map from opening ID to its resolved group code (e.g. D1, W1).
 */
export function resolveOpeningGroupCodeMap(
  openings: WallOpening[],
  customCodes: Record<string, string> = {}
): Map<string, string> {
  const groups = buildOpeningGroups(openings, customCodes);
  const result = new Map<string, string>();
  for (const g of groups) {
    for (const id of g.openingIds) {
      result.set(id, g.code);
    }
  }
  return result;
}

/**
 * Finds the nearest eligible wall point matching the Cut Line filter.
 */
export function findCutCandidateWall(
  pt: Point,
  walls: WallSegment[],
  filter: CutWallFilter = 'all',
  tolerancePx = 18
): { wall: WallSegment; t: number; point: Point; distPx: number } | null {
  let best: { wall: WallSegment; t: number; point: Point; distPx: number } | null = null;
  for (const w of walls) {
    if (filter !== 'all' && w.kind !== filter) continue;
    const hit = closestPointOnSegment(pt, w.start, w.end);
    if (hit.dist <= tolerancePx && (!best || hit.dist < best.distPx)) {
      best = {
        wall: w,
        t: Math.max(0, Math.min(1, hit.t)),
        point: hit.point,
        distPx: hit.dist,
      };
    }
  }
  return best;
}

function interpolateWallPoint(wall: WallSegment, t: number): Point {
  return {
    x: Math.round((wall.start.x + (wall.end.x - wall.start.x) * t) * 100) / 100,
    y: Math.round((wall.start.y + (wall.end.y - wall.start.y) * t) * 100) / 100,
  };
}

/**
 * Splits a wall at normalized parameter `tSplit` into two joined segments,
 * re-hosting openings onto whichever surviving half contains them.
 */
export function splitWallAtParameter(
  wall: WallSegment,
  allOpenings: WallOpening[],
  tSplit: number,
  newIdA: string,
  newIdB: string,
  pxPerMeter: number
): {
  segments: WallSegment[];
  openings: WallOpening[];
  removedOpenings: number;
  splitPoint: Point;
} {
  const lenPx = Math.max(1, distance(wall.start, wall.end));
  const minT = Math.min(0.45, MIN_WALL_SEGMENT_PX / lenPx);
  const t = Math.max(minT, Math.min(1 - minT, tSplit));
  const splitPoint = interpolateWallPoint(wall, t);

  const segA: WallSegment = {
    ...wall,
    id: newIdA,
    start: { ...wall.start },
    end: { ...splitPoint },
  };
  const segB: WallSegment = {
    ...wall,
    id: newIdB,
    start: { ...splitPoint },
    end: { ...wall.end },
  };

  let removedOpenings = 0;
  const nextOpenings: WallOpening[] = [];
  for (const op of allOpenings) {
    if (op.wallId !== wall.id) {
      nextOpenings.push(op);
      continue;
    }
    const halfWidthT = (Math.max(0.2, op.widthMeters) * pxPerMeter) / (2 * lenPx);
    const opStart = op.t - halfWidthT;
    const opEnd = op.t + halfWidthT;

    // If the cut slices through the opening's center body, remove it cleanly
    if (opStart < t - 0.005 && opEnd > t + 0.005) {
      removedOpenings += 1;
      continue;
    }
    if (op.t <= t) {
      const remappedT = Math.max(0.02, Math.min(0.98, op.t / t));
      nextOpenings.push({ ...op, wallId: newIdA, t: remappedT });
    } else {
      const remappedT = Math.max(0.02, Math.min(0.98, (op.t - t) / (1 - t)));
      nextOpenings.push({ ...op, wallId: newIdB, t: remappedT });
    }
  }

  return {
    segments: [segA, segB],
    openings: nextOpenings,
    removedOpenings,
    splitPoint,
  };
}

/**
 * Cuts a gap between normalized parameters `tA` and `tB` along a wall,
 * returning up to two surviving outer wall segments and re-hosting/removing openings.
 */
export function cutGapInWall(
  wall: WallSegment,
  allOpenings: WallOpening[],
  tA: number,
  tB: number,
  newIdLeft: string,
  newIdRight: string,
  pxPerMeter: number
): {
  segments: WallSegment[];
  openings: WallOpening[];
  removedOpenings: number;
  gapMeters: number;
} {
  const lenPx = Math.max(1, distance(wall.start, wall.end));
  const tMin = Math.max(0, Math.min(1, Math.min(tA, tB)));
  const tMax = Math.max(0, Math.min(1, Math.max(tA, tB)));
  const gapPx = (tMax - tMin) * lenPx;
  const gapMeters = gapPx / Math.max(10, pxPerMeter);

  const segments: WallSegment[] = [];
  let leftWall: WallSegment | null = null;
  let rightWall: WallSegment | null = null;

  if (tMin * lenPx >= MIN_WALL_SEGMENT_PX) {
    leftWall = {
      ...wall,
      id: newIdLeft,
      start: { ...wall.start },
      end: interpolateWallPoint(wall, tMin),
    };
    segments.push(leftWall);
  }
  if ((1 - tMax) * lenPx >= MIN_WALL_SEGMENT_PX) {
    rightWall = {
      ...wall,
      id: newIdRight,
      start: interpolateWallPoint(wall, tMax),
      end: { ...wall.end },
    };
    segments.push(rightWall);
  }

  let removedOpenings = 0;
  const nextOpenings: WallOpening[] = [];
  for (const op of allOpenings) {
    if (op.wallId !== wall.id) {
      nextOpenings.push(op);
      continue;
    }
    const halfWidthT = (Math.max(0.2, op.widthMeters) * pxPerMeter) / (2 * lenPx);
    const opStart = op.t - halfWidthT;
    const opEnd = op.t + halfWidthT;

    if (leftWall && opEnd <= tMin + 0.005) {
      const remappedT = Math.max(0.02, Math.min(0.98, op.t / tMin));
      nextOpenings.push({ ...op, wallId: leftWall.id, t: remappedT });
    } else if (rightWall && opStart >= tMax - 0.005) {
      const remappedT = Math.max(0.02, Math.min(0.98, (op.t - tMax) / (1 - tMax)));
      nextOpenings.push({ ...op, wallId: rightWall.id, t: remappedT });
    } else {
      removedOpenings += 1;
    }
  }

  return {
    segments,
    openings: nextOpenings,
    removedOpenings,
    gapMeters,
  };
}

/**
 * Builds a portable opening template clipboard payload preserving dimensions,
 * swing, hinge, variant, rotation, and resolved group code.
 */
export function buildOpeningClipboard(
  opening: WallOpening,
  groupCode: string
): ClipboardOpeningPayload {
  return {
    type: 'opening',
    kind: opening.kind,
    widthMeters: opening.widthMeters,
    heightMeters: opening.heightMeters,
    sillHeightMeters: opening.sillHeightMeters,
    swingSide: opening.swingSide,
    doorVariant: opening.doorVariant,
    hingeEnd: opening.hingeEnd,
    rotationDeg: opening.rotationDeg,
    groupCode,
    manualGroupCode: opening.manualGroupCode,
  };
}

/**
 * Builds a portable wall-section clipboard payload storing wall geometry
 * relative to its bounding centroid and automatically including hosted openings.
 */
export function buildWallSectionClipboard(
  walls: WallSegment[],
  openings: WallOpening[],
  selectedWallIds: string[],
  sourceFloorName: string
): ClipboardWallSectionPayload | null {
  const idSet = new Set(selectedWallIds);
  const selectedWalls = walls.filter((w) => idSet.has(w.id));
  if (selectedWalls.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const w of selectedWalls) {
    minX = Math.min(minX, w.start.x, w.end.x);
    minY = Math.min(minY, w.start.y, w.end.y);
    maxX = Math.max(maxX, w.start.x, w.end.x);
    maxY = Math.max(maxY, w.start.y, w.end.y);
  }
  const anchor: Point = {
    x: Math.round(((minX + maxX) / 2) * 100) / 100,
    y: Math.round(((minY + maxY) / 2) * 100) / 100,
  };

  const wallIndexMap = new Map<string, number>();
  const wallItems = selectedWalls.map((w, idx) => {
    wallIndexMap.set(w.id, idx);
    return {
      dxStart: w.start.x - anchor.x,
      dyStart: w.start.y - anchor.y,
      dxEnd: w.end.x - anchor.x,
      dyEnd: w.end.y - anchor.y,
      kind: w.kind,
      thicknessMeters: w.thicknessMeters,
      showDimension: w.showDimension,
      customLabel: w.customLabel,
    };
  });

  const hostedOpenings = openings
    .filter((o) => wallIndexMap.has(o.wallId))
    .map((o) => ({
      wallIndex: wallIndexMap.get(o.wallId)!,
      t: o.t,
      kind: o.kind,
      widthMeters: o.widthMeters,
      heightMeters: o.heightMeters,
      sillHeightMeters: o.sillHeightMeters,
      swingSide: o.swingSide,
      doorVariant: o.doorVariant,
      hingeEnd: o.hingeEnd,
      rotationDeg: o.rotationDeg,
      manualGroupCode: o.manualGroupCode,
    }));

  return {
    type: 'walls',
    anchor,
    walls: wallItems,
    openings: hostedOpenings,
    sourceFloorName,
  };
}

/**
 * Instantiates a pasted opening template onto a host wall with a fresh ID.
 */
export function instantiateOpeningClipboard(
  payload: ClipboardOpeningPayload,
  wallId: string,
  t: number,
  makeId: (prefix: string) => string
): WallOpening {
  return {
    id: makeId('op'),
    wallId,
    t: Math.max(0.03, Math.min(0.97, t)),
    kind: payload.kind,
    widthMeters: payload.widthMeters,
    heightMeters: payload.heightMeters,
    sillHeightMeters: payload.sillHeightMeters,
    swingSide: payload.swingSide,
    doorVariant: payload.doorVariant,
    hingeEnd: payload.hingeEnd,
    rotationDeg: payload.rotationDeg,
    manualGroupCode: payload.manualGroupCode,
  };
}

/**
 * Instantiates a pasted wall section (with remapped hosted openings) centered
 * at `targetCenter` with independent IDs.
 */
export function instantiateWallSectionClipboard(
  payload: ClipboardWallSectionPayload,
  targetCenter: Point,
  makeId: (prefix: string) => string
): { walls: WallSegment[]; openings: WallOpening[] } {
  const newWalls: WallSegment[] = payload.walls.map((w) => ({
    id: makeId('wall'),
    start: {
      x: Math.round((targetCenter.x + w.dxStart) * 100) / 100,
      y: Math.round((targetCenter.y + w.dyStart) * 100) / 100,
    },
    end: {
      x: Math.round((targetCenter.x + w.dxEnd) * 100) / 100,
      y: Math.round((targetCenter.y + w.dyEnd) * 100) / 100,
    },
    kind: w.kind,
    thicknessMeters: w.thicknessMeters,
    showDimension: w.showDimension,
    customLabel: w.customLabel,
  }));

  const newOpenings: WallOpening[] = payload.openings
    .filter((o) => o.wallIndex >= 0 && o.wallIndex < newWalls.length)
    .map((o) => ({
      id: makeId('op'),
      wallId: newWalls[o.wallIndex].id,
      t: o.t,
      kind: o.kind,
      widthMeters: o.widthMeters,
      heightMeters: o.heightMeters,
      sillHeightMeters: o.sillHeightMeters,
      swingSide: o.swingSide,
      doorVariant: o.doorVariant,
      hingeEnd: o.hingeEnd,
      rotationDeg: o.rotationDeg,
      manualGroupCode: o.manualGroupCode,
    }));

  return { walls: newWalls, openings: newOpenings };
}
