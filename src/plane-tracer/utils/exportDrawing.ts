import type {
  AreaMeasurement,
  CalibrationState,
  LayerSettings,
  ManualDimension,
  PlanLabel,
  StructuralGrid,
  WallOpening,
  WallSegment,
} from '../types/floorplan';
import {
  analyzeInnerPartitionHvac,
  computeAreaMeasurementMetrics,
  computeMiteredWallPolygons,
  computeOpeningGeometry,
  computePlanCenter,
  computeWallOutwardNormal,
  containLabelBoxInPolygon,
  detectClosedRooms,
  distance,
  formatDimension,
  getPartitionHvacPalette,
  getWallCompassDirection,
  metersToPixels,
  midpoint,
  normalizeNorthAngle,
  pointInPolygon,
  vectorToCompassDirection,
} from './geometry';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildDrawingSvg(params: {
  width: number;
  height: number;
  walls: WallSegment[];
  openings?: WallOpening[];
  dimensions?: ManualDimension[];
  areaMeasurements?: AreaMeasurement[];
  labels: PlanLabel[];
  calibration: CalibrationState;
  layers: LayerSettings;
  underlayDataUrl?: string | null;
  includeUnderlay: boolean;
  northAngleDeg?: number;
  roomHvacTags?: Record<string, boolean>;
  floorName?: string;
  structuralGrid?: StructuralGrid;
  includeStructuralGrid?: boolean;
}): string {
  const {
    width,
    height,
    walls,
    openings = [],
    dimensions = [],
    areaMeasurements = [],
    labels,
    calibration,
    layers,
    underlayDataUrl,
    includeUnderlay,
    northAngleDeg = 0,
    roomHvacTags = {},
    floorName,
    structuralGrid,
    includeStructuralGrid = false,
  } = params;

  const hasExportGrid = Boolean(
    includeStructuralGrid &&
      structuralGrid &&
      (structuralGrid.verticalLines.length > 0 ||
        structuralGrid.horizontalLines.length > 0)
  );
  const sheetDims = getExportSheetDimensions(
    width,
    height,
    structuralGrid,
    hasExportGrid
  );

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${sheetDims.width} ${sheetDims.height}" width="${sheetDims.width}" height="${sheetDims.height}">`
  );
  parts.push(
    `<rect width="${sheetDims.width}" height="${sheetDims.height}" fill="#FFFFFF" />`
  );

  if (hasExportGrid) {
    parts.push(`<g transform="translate(${sheetDims.offsetX}, ${sheetDims.offsetY})">`);
    parts.push(
      `<rect x="0" y="0" width="${width}" height="${height}" fill="#FFFFFF" stroke="#E2E8F0" stroke-width="1" />`
    );
  }

  if (includeUnderlay && underlayDataUrl) {
    parts.push(
      `<image href="${underlayDataUrl}" x="0" y="0" width="${width}" height="${height}" opacity="${layers.underlayOpacity}" />`
    );
  }

  // Optional architectural structural grid lines & callout bubbles
  if (hasExportGrid && structuralGrid) {
    const bubbleOffset = 32;
    const bubbleR = 13;
    const extTail = 12;
    const sortedCols = [...structuralGrid.verticalLines].sort(
      (a, b) => a.positionPx - b.positionPx
    );
    const sortedRows = [...structuralGrid.horizontalLines].sort(
      (a, b) => a.positionPx - b.positionPx
    );
    parts.push('<g id="structural-grid">');
    for (const col of sortedCols) {
      const x = col.positionPx;
      const xStr = x.toFixed(2);
      const bw = Math.max(bubbleR * 2, col.label.length * 7.2 + 12);
      const bh = bubbleR * 2;
      parts.push(
        `<line x1="${xStr}" y1="${-(bubbleOffset - bubbleR)}" x2="${xStr}" y2="${height + extTail}" stroke="#64748B" stroke-width="1" stroke-dasharray="7 4 1.5 4" opacity="0.6" />`
      );
      parts.push(
        `<rect x="${(x - bw / 2).toFixed(2)}" y="${(-bubbleOffset - bubbleR).toFixed(2)}" width="${bw.toFixed(2)}" height="${bh}" rx="${bubbleR}" fill="#FFFFFF" stroke="#475569" stroke-width="1.4" />`
      );
      parts.push(
        `<text x="${xStr}" y="${-bubbleOffset + 4}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="11" font-weight="600" fill="#0F172A">${escapeXml(col.label)}</text>`
      );
    }
    for (const row of sortedRows) {
      const y = row.positionPx;
      const yStr = y.toFixed(2);
      const bw = Math.max(bubbleR * 2, row.label.length * 7.2 + 12);
      const bh = bubbleR * 2;
      parts.push(
        `<line x1="${-(bubbleOffset - bubbleR)}" y1="${yStr}" x2="${width + extTail}" y2="${yStr}" stroke="#64748B" stroke-width="1" stroke-dasharray="7 4 1.5 4" opacity="0.6" />`
      );
      parts.push(
        `<rect x="${(-bubbleOffset - bw / 2).toFixed(2)}" y="${(y - bubbleR).toFixed(2)}" width="${bw.toFixed(2)}" height="${bh}" rx="${bubbleR}" fill="#FFFFFF" stroke="#475569" stroke-width="1.4" />`
      );
      parts.push(
        `<text x="${-bubbleOffset}" y="${y + 4}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="11" font-weight="600" fill="#0F172A">${escapeXml(row.label)}</text>`
      );
    }
    parts.push('</g>');
  }

  // Render mitered inner partitions then outer walls + outer wall inner cores
  const visibleWalls = walls.filter((w) =>
    w.kind === 'outer' ? layers.showOuterWalls : layers.showInnerWalls
  );
  const miteredWalls = computeMiteredWallPolygons(visibleWalls, {
    pxPerMeter: calibration.pxPerMeter,
    showWallThickness: layers.showWallThickness,
    minOuterPx: 6,
    minInnerPx: 2.5,
    includeOuterCore: true,
  });

  const toSvgPts = (pts: Array<{ x: number; y: number }>) =>
    pts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');

  for (const geom of miteredWalls) {
    if (geom.kind !== 'inner' || geom.polygon.length < 3) continue;
    parts.push(`<polygon points="${toSvgPts(geom.polygon)}" fill="#475569" />`);
  }
  for (const geom of miteredWalls) {
    if (geom.kind !== 'outer' || geom.polygon.length < 3) continue;
    parts.push(`<polygon points="${toSvgPts(geom.polygon)}" fill="#0F172A" />`);
  }
  for (const geom of miteredWalls) {
    if (
      geom.kind !== 'outer' ||
      geom.thicknessPx < 6 ||
      !geom.corePolygon ||
      geom.corePolygon.length < 3
    ) {
      continue;
    }
    parts.push(`<polygon points="${toSvgPts(geom.corePolygon)}" fill="#E2E8F0" />`);
  }

  const rooms = detectClosedRooms(walls, calibration.pxPerMeter);
  const planCenter = computePlanCenter(visibleWalls);

  // Subtle floor title tag (top-left of exported sheet)
  if (floorName && floorName.trim()) {
    const safeFloor = escapeXml(floorName.trim());
    const fw = Math.max(64, floorName.trim().length * 6.8 + 18);
    parts.push(
      `<g transform="translate(18, 18)">` +
        `<rect x="0" y="0" width="${fw.toFixed(1)}" height="22" rx="3" fill="#FFFFFF" fill-opacity="0.92" stroke="#CBD5E1" stroke-width="1" />` +
        `<text x="${(fw / 2).toFixed(1)}" y="14.5" text-anchor="middle" font-family="Plus Jakarta Sans, sans-serif" font-size="11" font-weight="700" fill="#0F172A">${safeFloor}</text>` +
        `</g>`
    );
  }

  // Subtle HVAC room tints & inner partition neighbor HVAC status overlays
  if (layers.showHvacOverlay !== false && rooms.length > 0) {
    for (const room of rooms) {
      if (!Object.prototype.hasOwnProperty.call(roomHvacTags, room.id)) continue;
      const isHvac = roomHvacTags[room.id];
      const poly = room.carpetPolygon.length >= 3 ? room.carpetPolygon : room.polygon;
      if (poly.length < 3) continue;
      parts.push(
        `<polygon points="${toSvgPts(poly)}" fill="${
          isHvac ? '#10B981' : '#D97706'
        }" fill-opacity="0.08" />`
      );
    }

    if (layers.showInnerWalls) {
      const partitionSpans = analyzeInnerPartitionHvac(
        visibleWalls,
        rooms,
        roomHvacTags,
        calibration.pxPerMeter
      );
      for (const span of partitionSpans) {
        if (!span.hasTaggedSide) continue;
        const palette = getPartitionHvacPalette(span.status);
        const spanLen = distance(span.start, span.end);
        if (spanLen < 4) continue;
        const dashAttr = palette.dashed ? ` stroke-dasharray="7 4"` : '';
        parts.push(
          `<line x1="${span.start.x.toFixed(2)}" y1="${span.start.y.toFixed(2)}" x2="${span.end.x.toFixed(2)}" y2="${span.end.y.toFixed(2)}" stroke="${palette.stroke}" stroke-width="3.5"${dashAttr} />`
        );
      }
    }
  }

  // Minimalist rotatable North compass rose at top-right of drawing sheet
  {
    const cx = width - 38;
    const cy = 38;
    const normNorth = normalizeNorthAngle(northAngleDeg);
    parts.push(
      `<g transform="translate(${cx.toFixed(1)}, ${cy.toFixed(1)})">` +
        `<circle cx="0" cy="0" r="18" fill="#FFFFFF" fill-opacity="0.94" stroke="#CBD5E1" stroke-width="1" />` +
        `<g transform="rotate(${normNorth.toFixed(1)})">` +
          `<polygon points="0,-13 -3.5,0 0,-2 3.5,0" fill="#DC2626" />` +
          `<polygon points="0,12 -3,0 0,2 3,0" fill="#94A3B8" />` +
          `<text x="0" y="-5" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="7.5" font-weight="700" fill="#0F172A">N</text>` +
        `</g>` +
        (Math.round(normNorth) !== 0
          ? `<text x="0" y="27" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="8" font-weight="600" fill="#0F172A">${Math.round(
              normNorth
            )}°</text>`
          : '') +
        `</g>`
    );
  }

  // Render doors and windows
  if (layers.showOpenings) {
    for (const op of openings) {
      const wall = visibleWalls.find((w) => w.id === op.wallId);
      if (!wall) continue;
      const geom = computeOpeningGeometry(op, wall, calibration.pxPerMeter);
      if (!geom) continue;

      const wallPx = layers.showWallThickness
        ? Math.max(wall.kind === 'outer' ? 6 : 2.5, metersToPixels(wall.thicknessMeters, calibration.pxPerMeter))
        : wall.kind === 'outer'
        ? 6
        : 2.5;

      // Clear wall gap along wall axis
      parts.push(
        `<line x1="${geom.gapP1.x.toFixed(2)}" y1="${geom.gapP1.y.toFixed(2)}" x2="${geom.gapP2.x.toFixed(2)}" y2="${geom.gapP2.y.toFixed(2)}" stroke="#FFFFFF" stroke-width="${(wallPx + 2).toFixed(2)}" stroke-linecap="butt" />`
      );

      if (op.kind === 'door') {
        for (const leaf of geom.leaves) {
          parts.push(
            `<line x1="${leaf.hinge.x.toFixed(2)}" y1="${leaf.hinge.y.toFixed(2)}" x2="${leaf.leafEnd.x.toFixed(2)}" y2="${leaf.leafEnd.y.toFixed(2)}" stroke="#0F172A" stroke-width="2" />`,
            `<path d="M ${leaf.leafEnd.x.toFixed(2)} ${leaf.leafEnd.y.toFixed(2)} A ${leaf.radius.toFixed(2)} ${leaf.radius.toFixed(2)} 0 0 ${leaf.sweepFlag} ${leaf.latch.x.toFixed(2)} ${leaf.latch.y.toFixed(2)}" fill="none" stroke="#64748B" stroke-width="1.25" stroke-dasharray="4 3" />`
          );
        }
      } else {
        // Window frame + glazing double line + exterior direction tag
        const perpX = -geom.uy * (wallPx * 0.42);
        const perpY = geom.ux * (wallPx * 0.42);
        const outN = computeWallOutwardNormal(wall, rooms, planCenter);
        const dir = vectorToCompassDirection(outN.x, outN.y, northAngleDeg);
        const tagOffset = wallPx * 0.5 + 10;
        const bx = geom.center.x + outN.x * tagOffset;
        const by = geom.center.y + outN.y * tagOffset;
        const badge = `W·${dir}`;
        const bw = Math.max(24, badge.length * 6 + 8);
        parts.push(
          `<line x1="${(geom.p1.x + perpX).toFixed(2)}" y1="${(geom.p1.y + perpY).toFixed(2)}" x2="${(geom.p2.x + perpX).toFixed(2)}" y2="${(geom.p2.y + perpY).toFixed(2)}" stroke="#0284C7" stroke-width="1.5" />`,
          `<line x1="${(geom.p1.x - perpX).toFixed(2)}" y1="${(geom.p1.y - perpY).toFixed(2)}" x2="${(geom.p2.x - perpX).toFixed(2)}" y2="${(geom.p2.y - perpY).toFixed(2)}" stroke="#0284C7" stroke-width="1.5" />`,
          `<line x1="${geom.p1.x.toFixed(2)}" y1="${geom.p1.y.toFixed(2)}" x2="${geom.p2.x.toFixed(2)}" y2="${geom.p2.y.toFixed(2)}" stroke="#38BDF8" stroke-width="1.25" />`,
          `<g transform="translate(${bx.toFixed(1)}, ${by.toFixed(1)})">` +
            `<rect x="${(-bw / 2).toFixed(1)}" y="-6.5" width="${bw.toFixed(1)}" height="13" rx="2.5" fill="#F0F9FF" stroke="#0284C7" stroke-width="0.9" />` +
            `<text x="0" y="3" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="9" font-weight="700" fill="#0369A1">${escapeXml(badge)}</text>` +
            `</g>`
        );
      }
    }
  }

  // Dimension labels & outer wall compass directions
  if (visibleWalls.length > 0) {
    for (const wall of visibleWalls) {
      const lenPx = distance(wall.start, wall.end);
      const showDimCallout = layers.showDimensions && wall.showDimension && lenPx >= 16;
      const showOuterDirTag = wall.kind === 'outer' && !showDimCallout && lenPx >= 16;
      if (!showDimCallout && !showOuterDirTag) continue;

      const mid = midpoint(wall.start, wall.end);
      const dx = wall.end.x - wall.start.x;
      const dy = wall.end.y - wall.start.y;
      const angle = Math.atan2(dy, dx);
      let nx = -Math.sin(angle);
      let ny = Math.cos(angle);
      let outerDir: string | null = null;
      if (wall.kind === 'outer') {
        const outN = computeWallOutwardNormal(wall, rooms, planCenter);
        nx = outN.x;
        ny = outN.y;
        outerDir = getWallCompassDirection(wall, rooms, planCenter, northAngleDeg);
      }
      const hasCenterWindow =
        wall.kind === 'outer' &&
        layers.showOpenings &&
        openings.some(
          (op) =>
            op.wallId === wall.id &&
            op.kind === 'window' &&
            Math.abs(op.t - 0.5) < 0.22
        );
      const wallPx = layers.showWallThickness
        ? Math.max(wall.kind === 'outer' ? 6 : 2.5, metersToPixels(wall.thicknessMeters, calibration.pxPerMeter))
        : wall.kind === 'outer'
        ? 6
        : 2.5;
      const baseOuterOffset = hasCenterWindow
        ? Math.max(36, wallPx * 0.5 + 28)
        : Math.max(24, wallPx * 0.5 + 14);
      const offset = wall.kind === 'outer' ? baseOuterOffset : 15;
      const lx = mid.x + nx * offset;
      const ly = mid.y + ny * offset;
      const dimText = formatDimension(
        lenPx,
        calibration.pxPerMeter,
        calibration.unit,
        calibration.isCalibrated
      );
      const labelText = showDimCallout
        ? wall.customLabel
          ? outerDir
            ? `${wall.customLabel} · ${outerDir} · ${dimText}`
            : `${wall.customLabel} · ${dimText}`
          : outerDir
          ? `${outerDir} · ${dimText}`
          : dimText
        : outerDir ?? '';
      if (!labelText) continue;
      const boxW = Math.max(24, labelText.length * 6.3 + 12);
      parts.push(
        `<g transform="translate(${lx.toFixed(1)}, ${ly.toFixed(1)})">` +
          `<rect x="${(-boxW / 2).toFixed(1)}" y="-9" width="${boxW.toFixed(1)}" height="18" rx="3" fill="#FFFFFF" fill-opacity="0.92" stroke="#CBD5E1" stroke-width="0.75" />` +
          `<text x="0" y="3.5" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="10" font-weight="600" fill="#0F172A">${escapeXml(labelText)}</text>` +
          `</g>`
      );
    }
  }

  // Manual dimensioning lines
  if (dimensions.length > 0) {
    for (const dim of dimensions) {
      const lenPx = distance(dim.start, dim.end);
      if (lenPx < 2) continue;
      const dx = dim.end.x - dim.start.x;
      const dy = dim.end.y - dim.start.y;
      const ux = dx / lenPx;
      const uy = dy / lenPx;
      const nx = -uy;
      const ny = ux;
      const tickHalf = 7;

      const s1x = dim.start.x - nx * tickHalf;
      const s1y = dim.start.y - ny * tickHalf;
      const s2x = dim.start.x + nx * tickHalf;
      const s2y = dim.start.y + ny * tickHalf;
      const e1x = dim.end.x - nx * tickHalf;
      const e1y = dim.end.y - ny * tickHalf;
      const e2x = dim.end.x + nx * tickHalf;
      const e2y = dim.end.y + ny * tickHalf;

      const mid = midpoint(dim.start, dim.end);
      const distText = formatDimension(
        lenPx,
        calibration.pxPerMeter,
        calibration.unit,
        calibration.isCalibrated
      );
      const pillText = dim.label ? `${dim.label}: ${distText}` : distText;
      const pillW = Math.max(54, pillText.length * 6.5 + 14);

      parts.push(
        `<g>` +
          `<line x1="${dim.start.x.toFixed(2)}" y1="${dim.start.y.toFixed(2)}" x2="${dim.end.x.toFixed(2)}" y2="${dim.end.y.toFixed(2)}" stroke="#0F766E" stroke-width="1.6" />` +
          `<line x1="${s1x.toFixed(2)}" y1="${s1y.toFixed(2)}" x2="${s2x.toFixed(2)}" y2="${s2y.toFixed(2)}" stroke="#0F766E" stroke-width="1.6" />` +
          `<line x1="${e1x.toFixed(2)}" y1="${e1y.toFixed(2)}" x2="${e2x.toFixed(2)}" y2="${e2y.toFixed(2)}" stroke="#0F766E" stroke-width="1.6" />` +
          `<circle cx="${dim.start.x.toFixed(2)}" cy="${dim.start.y.toFixed(2)}" r="2.8" fill="#0F766E" />` +
          `<circle cx="${dim.end.x.toFixed(2)}" cy="${dim.end.y.toFixed(2)}" r="2.8" fill="#0F766E" />` +
          `<g transform="translate(${mid.x.toFixed(1)}, ${mid.y.toFixed(1)})">` +
            `<rect x="${(-pillW / 2).toFixed(1)}" y="-9.5" width="${pillW.toFixed(1)}" height="19" rx="3.5" fill="#0F766E" />` +
            `<text x="0" y="3.5" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="10" font-weight="600" fill="#FFFFFF">${escapeXml(pillText)}</text>` +
          `</g>` +
        `</g>`
      );
    }
  }

  // Area measurements (carpet / custom polygon zones)
  if (areaMeasurements.length > 0) {
    for (const area of areaMeasurements) {
      if (area.points.length < 3) continue;
      const m = computeAreaMeasurementMetrics(
        area.points,
        calibration.pxPerMeter,
        calibration.unit,
        calibration.isCalibrated
      );
      const ptsAttr = area.points
        .map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`)
        .join(' ');
      const badgeTitle = area.label?.trim()
        ? `${area.label.trim()} · ${m.areaFormatted}`
        : m.areaFormatted;
      const badgeW = Math.max(58, badgeTitle.length * 6.5 + 14);
      parts.push(
        `<g>` +
          `<polygon points="${ptsAttr}" fill="#0D9488" fill-opacity="0.12" stroke="#0D9488" stroke-width="1.6" stroke-dasharray="6 4" />` +
          `<g transform="translate(${m.centroid.x.toFixed(1)}, ${m.centroid.y.toFixed(1)})">` +
            `<rect x="${(-badgeW / 2).toFixed(1)}" y="-9.5" width="${badgeW.toFixed(1)}" height="19" rx="3.5" fill="#0F766E" />` +
            `<text x="0" y="3.5" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="10" font-weight="600" fill="#FFFFFF">${escapeXml(badgeTitle)}</text>` +
          `</g>` +
        `</g>`
      );
    }
  }

  // Room & manual labels (contained within their enclosing rooms)
  for (const lbl of labels) {
    if (lbl.source === 'auto' && !layers.showRoomLabels) continue;
    if (lbl.source === 'manual' && !layers.showManualLabels) continue;

    const containingRoom =
      rooms.find((r) => pointInPolygon(lbl.position, r.polygon)) ??
      (lbl.kind === 'room' && rooms.length > 0
        ? rooms.reduce((best, r) =>
            distance(lbl.position, r.centroid) <
            distance(lbl.position, best.centroid)
              ? r
              : best
          )
        : undefined);

    const baseSize = lbl.fontSize ?? 13;
    const estW =
      Math.max(lbl.text.length * baseSize * 0.62, (lbl.subtext?.length ?? 0) * 6.5) +
      16;
    const estH = lbl.subtext ? 34 : 22;

    const contained = containingRoom
      ? containLabelBoxInPolygon(lbl.position, estW, estH, containingRoom.polygon, 6)
      : { center: lbl.position, scale: 1 };

    const fontSize = (baseSize * contained.scale).toFixed(1);
    const subFontSize = (10.5 * contained.scale).toFixed(1);
    const subYOffset = (15 * contained.scale).toFixed(1);

    parts.push(
      `<g transform="translate(${contained.center.x.toFixed(1)}, ${contained.center.y.toFixed(1)})">` +
        `<text x="0" y="0" text-anchor="middle" font-family="Plus Jakarta Sans, sans-serif" font-size="${fontSize}" font-weight="700" fill="#0F172A">${escapeXml(lbl.text)}</text>` +
        (lbl.subtext
          ? `<text x="0" y="${subYOffset}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="${subFontSize}" fill="#475569">${escapeXml(lbl.subtext)}</text>`
          : '') +
        `</g>`
    );
  }

  if (hasExportGrid) {
    parts.push('</g>');
  }

  parts.push('</svg>');
  return parts.join('\n');
}

export function getExportSheetDimensions(
  width: number,
  height: number,
  structuralGrid?: StructuralGrid,
  includeStructuralGrid = false
): { width: number; height: number; offsetX: number; offsetY: number } {
  const hasGrid = Boolean(
    includeStructuralGrid &&
      structuralGrid &&
      (structuralGrid.verticalLines.length > 0 ||
        structuralGrid.horizontalLines.length > 0)
  );
  if (!hasGrid) {
    return { width, height, offsetX: 0, offsetY: 0 };
  }
  const offsetX = 56;
  const offsetY = 56;
  const rightPad = 24;
  const bottomPad = 24;
  return {
    width: width + offsetX + rightPad,
    height: height + offsetY + bottomPad,
    offsetX,
    offsetY,
  };
}

function sanitizePdfText(text: string): string {
  return text
    .replace(/²/g, '2')
    .replace(/×/g, 'x')
    .replace(/·/g, '-')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

/**
 * Generates a standards-compliant PDF 1.4 document embedding a JPEG raster image
 * of the floor plan on an A4 sheet (auto-oriented Landscape or Portrait).
 */
export function buildPdfFromJpeg(
  jpegBytes: Uint8Array,
  imageWidthPx: number,
  imageHeightPx: number,
  footerNote?: string
): Uint8Array {
  const isLandscape = imageWidthPx >= imageHeightPx;
  const pageW = isLandscape ? 841.89 : 595.28;
  const pageH = isLandscape ? 595.28 : 841.89;
  const margin = 28;
  const footerReserve = footerNote ? 20 : 0;

  const availW = pageW - margin * 2;
  const availH = pageH - margin * 2 - footerReserve;
  const scale = Math.min(availW / Math.max(1, imageWidthPx), availH / Math.max(1, imageHeightPx));
  const drawW = imageWidthPx * scale;
  const drawH = imageHeightPx * scale;
  const offsetX = (pageW - drawW) / 2;
  const offsetY = margin + footerReserve + (availH - drawH) / 2;

  const contentLines = [
    `q ${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${offsetX.toFixed(2)} ${offsetY.toFixed(2)} cm /Im0 Do Q`,
  ];
  if (footerNote) {
    const safeNote = sanitizePdfText(footerNote);
    contentLines.push(
      `BT /F1 8.5 Tf 0.28 0.33 0.41 rg ${margin.toFixed(2)} ${(margin - 8).toFixed(2)} Td (${safeNote}) Tj ET`
    );
  }
  const contentStream = contentLines.join('\n');

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    totalBytes += bytes.length;
  };
  const pushStr = (str: string) => pushBytes(encoder.encode(str));

  const offsets: number[] = [0];

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  // 1: Catalog
  offsets.push(totalBytes);
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // 2: Pages
  offsets.push(totalBytes);
  pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  // 3: Page
  offsets.push(totalBytes);
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] /Resources << /XObject << /Im0 4 0 R >> /Font << /F1 6 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );

  // 4: Image XObject (DCTDecode JPEG)
  offsets.push(totalBytes);
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${Math.round(imageWidthPx)} /Height ${Math.round(imageHeightPx)} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
  );
  pushBytes(jpegBytes);
  pushStr('\nendstream\nendobj\n');

  // 5: Page Content Stream
  const contentBytes = encoder.encode(contentStream);
  offsets.push(totalBytes);
  pushStr(`5 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`);
  pushBytes(contentBytes);
  pushStr('\nendstream\nendobj\n');

  // 6: Helvetica Font
  offsets.push(totalBytes);
  pushStr(
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n'
  );

  // XRef table
  const xrefOffset = totalBytes;
  pushStr(`xref\n0 ${offsets.length}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i < offsets.length; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`
  );

  const output = new Uint8Array(totalBytes);
  let pos = 0;
  for (const chunk of chunks) {
    output.set(chunk, pos);
    pos += chunk.length;
  }
  return output;
}

export function renderSvgToRasterBlob(
  svg: string,
  width: number,
  height: number,
  mimeType: 'image/png' | 'image/jpeg',
  quality = 0.95
): Promise<Blob | null> {
  return new Promise((resolve) => {
    const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = width * 2;
      c.height = height * 2;
      const ctx = c.getContext('2d');
      if (!ctx) {
        URL.revokeObjectURL(url);
        resolve(null);
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.scale(2, 2);
      ctx.drawImage(img, 0, 0);
      c.toBlob(
        (blob) => {
          URL.revokeObjectURL(url);
          resolve(blob);
        },
        mimeType,
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

export function triggerFileDownload(
  filename: string,
  content: string | Blob | Uint8Array,
  mimeType: string
) {
  const blob =
    content instanceof Blob
      ? content
      : content instanceof Uint8Array
      ? new Blob([new Uint8Array(content)], { type: mimeType })
      : new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

