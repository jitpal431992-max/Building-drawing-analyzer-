import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpFromLine,
  Check,
  Circle,
  Combine,
  Compass,
  Crosshair,
  FileSpreadsheet,
  FileText,
  FileUp,
  Grid2x2,
  Hexagon,
  Keyboard,
  Layers,
  Lock,
  Maximize2,
  MousePointer,
  Move,
  Plus,
  RotateCcw,
  RotateCw,
  Ruler,
  ScanText,
  Sparkles,
  Square,
  Trash2,
  Unlock,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  FloorPlanExtractedTextItem,
  FloorPlanPoint,
  FloorPlanRoom,
  FloorPlanSheet,
} from '../types';
import { FLOOR_OPTIONS } from '../data/wattageTable';
import {
  detectRoomsFromPdfTextLayer,
  extractLabelFromPdfTexts,
  getRoomImageBoundingBox,
  isLikelyDimensionOrAreaText,
  parseDimensionPair,
} from '../utils/floorPlanTextParser';
import {
  buildSplitBounds,
  computePolygonEdgeExtrusion,
  computeRectExtrusion,
  computeRectSectionExtrusion,
  computeSubdividedCircleWedges,
  computeSubdividedPolygonsWithSplits,
  computeSubdividedRectsWithSplits,
  ExtrudeProfile,
  getWorldPolygonBoundingBox,
  mergeRoomsToWorldPolygon,
  normalizeAngleSplitsDeg,
  normalizeSplits,
  RectSide,
  roomToWorldPolygon,
} from '../utils/floorPlanGeometry';

type ActiveExtrudeProfile = ExtrudeProfile | 'section';

async function loadPdfJs() {
  const [pdfjsLib, workerMod] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;
  return pdfjsLib;
}

const STORAGE_KEY_FLOOR_PLAN = 'dsr_floor_plan_mapper_v1';
const FEET_PER_METER = 3.280839895;
const SQFT_PER_SQM = 10.7639104;

const ROOM_PALETTE = [
  '#10b981', // Emerald
  '#06b6d4', // Cyan
  '#f59e0b', // Amber
  '#3b82f6', // Blue
  '#ec4899', // Pink
  '#8b5cf6', // Violet
  '#14b8a6', // Teal
  '#f97316', // Orange
];

type ActiveTool = 'select' | 'rect' | 'polygon' | 'circle' | 'calibrate' | 'measure';
type DimUnit = 'm' | 'ft';

interface ComputedRoomMetrics {
  widthM: number;
  lengthM: number;
  diameterM: number;
  perimeterM: number;
  areaSqm: number;
  areaSqft: number;
  dimLabel: string;
}

interface PolygonEdgeInfo {
  index: number;
  fromIdx: number;
  toIdx: number;
  p1: FloorPlanPoint;
  p2: FloorPlanPoint;
  midX: number;
  midY: number;
  lengthPx: number;
  lengthM: number;
  angleDeg: number;
}

interface FloorPlanMapperProps {
  onSendRoomsToInventory: (
    mappedRooms: { floor: string; roomName: string; sqmt: number; sqft: number }[],
    mode: 'smart' | 'replace' | 'append'
  ) => void;
  onSkipToInventory: () => void;
  onNotify?: (msg: string) => void;
}

function normalizeDeg(deg: number): number {
  let d = deg % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return Number(d.toFixed(1));
}

function computePolygonCentroid(points: FloorPlanPoint[]): FloorPlanPoint {
  if (!points || points.length === 0) return { x: 0, y: 0 };
  let sx = 0;
  let sy = 0;
  for (const p of points) {
    sx += p.x;
    sy += p.y;
  }
  return { x: sx / points.length, y: sy / points.length };
}

function rotatePointAround(
  pt: FloorPlanPoint,
  origin: FloorPlanPoint,
  angleDeg: number
): FloorPlanPoint {
  if (!angleDeg) return pt;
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

function recenterRotatedPolygonPoints(
  localPts: FloorPlanPoint[],
  oldCenter: FloorPlanPoint,
  rotationDeg: number
): { points: FloorPlanPoint[]; cx: number; cy: number } {
  if (!rotationDeg) {
    const c = computePolygonCentroid(localPts);
    return { points: localPts, cx: c.x, cy: c.y };
  }
  const worldPts = localPts.map((p) => rotatePointAround(p, oldCenter, rotationDeg));
  const nextCenter = computePolygonCentroid(worldPts);
  const nextLocalPts = worldPts.map((wp) => rotatePointAround(wp, nextCenter, -rotationDeg));
  return { points: nextLocalPts, cx: nextCenter.x, cy: nextCenter.y };
}

function computePolygonEdges(points: FloorPlanPoint[], pixelsPerMeter: number): PolygonEdgeInfo[] {
  const ppm = pixelsPerMeter > 0 ? pixelsPerMeter : 40;
  if (!points || points.length < 2) return [];
  const edges: PolygonEdgeInfo[] = [];
  for (let i = 0; i < points.length; i++) {
    const toIdx = (i + 1) % points.length;
    const p1 = points[i];
    const p2 = points[toIdx];
    const lengthPx = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    edges.push({
      index: i,
      fromIdx: i,
      toIdx,
      p1,
      p2,
      midX: (p1.x + p2.x) / 2,
      midY: (p1.y + p2.y) / 2,
      lengthPx,
      lengthM: lengthPx / ppm,
      angleDeg: normalizeDeg((Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI),
    });
  }
  return edges;
}

function computeRoomMetrics(room: FloorPlanRoom, pixelsPerMeter: number): ComputedRoomMetrics {
  const ppm = pixelsPerMeter > 0 ? pixelsPerMeter : 40;
  const SQFT_PER_SQM = 10.7639104;

  if (room.shapeType === 'rect') {
    const wM = (room.widthPx || 0) / ppm;
    const hM = (room.heightPx || 0) / ppm;
    const areaSqm = wM * hM;
    return {
      widthM: wM,
      lengthM: hM,
      diameterM: 0,
      perimeterM: 2 * (wM + hM),
      areaSqm,
      areaSqft: areaSqm * SQFT_PER_SQM,
      dimLabel: `${wM.toFixed(2)} × ${hM.toFixed(2)} m`,
    };
  }

  if (room.shapeType === 'circle') {
    const rM = (room.radiusPx || 0) / ppm;
    const dM = rM * 2;
    const areaSqm = Math.PI * rM * rM;
    return {
      widthM: dM,
      lengthM: dM,
      diameterM: dM,
      perimeterM: 2 * Math.PI * rM,
      areaSqm,
      areaSqft: areaSqm * SQFT_PER_SQM,
      dimLabel: `Ø ${dM.toFixed(2)} m`,
    };
  }

  const pts = room.points || [];
  if (pts.length < 3) {
    return {
      widthM: 0,
      lengthM: 0,
      diameterM: 0,
      perimeterM: 0,
      areaSqm: 0,
      areaSqft: 0,
      dimLabel: `${pts.length} pts`,
    };
  }

  let area2 = 0;
  let perimPx = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < pts.length; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % pts.length];
    area2 += p1.x * p2.y - p2.x * p1.y;
    perimPx += Math.hypot(p2.x - p1.x, p2.y - p1.y);
    if (p1.x < minX) minX = p1.x;
    if (p1.x > maxX) maxX = p1.x;
    if (p1.y < minY) minY = p1.y;
    if (p1.y > maxY) maxY = p1.y;
  }

  const areaPx = Math.abs(area2) / 2;
  const areaSqm = areaPx / (ppm * ppm);
  const wM = (maxX - minX) / ppm;
  const lM = (maxY - minY) / ppm;

  return {
    widthM: wM,
    lengthM: lM,
    diameterM: 0,
    perimeterM: perimPx / ppm,
    areaSqm,
    areaSqft: areaSqm * SQFT_PER_SQM,
    dimLabel: `${wM.toFixed(2)} × ${lM.toFixed(2)} m (${pts.length}v)`,
  };
}

function getRoomBoundingRadius(room: FloorPlanRoom): number {
  if (room.shapeType === 'circle') return room.radiusPx || 20;
  if (room.shapeType === 'rect') return (room.heightPx || 40) / 2;
  const pts = room.points || [];
  let minY = Infinity;
  for (const p of pts) {
    if (p.y < minY) minY = p.y;
  }
  return Math.max(24, room.cy - minY);
}

function acceptTwoDecimalInput(raw: string, prev: string): string | null {
  const cleaned = raw.trim();
  if (cleaned === '') return '';
  if (/^\d*(\.\d{0,2})?$/.test(cleaned)) return cleaned;
  const parsed = parseFloat(cleaned);
  if (!isNaN(parsed) && parsed >= 0 && cleaned.length - prev.length > 1) {
    return (Math.round(parsed * 100) / 100).toString();
  }
  return null;
}

function makeUprightLocalAngle(
  localAngleDeg: number,
  roomRotationDeg: number,
  canvasRotationDeg: number
): number {
  const screenDeg = normalizeDeg(localAngleDeg + roomRotationDeg + canvasRotationDeg);
  if (screenDeg > 90 && screenDeg <= 270) {
    return localAngleDeg + 180;
  }
  return localAngleDeg;
}

interface InteriorLabelSlot {
  x: number;
  y: number;
  angleDeg: number;
  availW: number;
  availH: number;
  score: number;
}

function findPolygonSlotForAngle(
  localPts: FloorPlanPoint[],
  angleDeg: number,
  idealW: number,
  idealH: number
): InteriorLabelSlot {
  const rad = (-angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rotPts = localPts.map((p) => ({
    x: p.x * cos - p.y * sin,
    y: p.x * sin + p.y * cos,
  }));

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of rotPts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const bboxW = Math.max(1, maxX - minX);
  const bboxH = Math.max(1, maxY - minY);
  const centroid = computePolygonCentroid(rotPts);

  const verticalBoundsAt = (x: number, targetY: number): { top: number; bot: number } | null => {
    const ys: number[] = [];
    for (let i = 0; i < rotPts.length; i++) {
      const p1 = rotPts[i];
      const p2 = rotPts[(i + 1) % rotPts.length];
      if ((p1.x <= x && p2.x > x) || (p2.x <= x && p1.x > x)) {
        const t = (x - p1.x) / (p2.x - p1.x);
        ys.push(p1.y + t * (p2.y - p1.y));
      }
    }
    ys.sort((a, b) => a - b);
    for (let k = 0; k + 1 < ys.length; k += 2) {
      if (targetY >= ys[k] && targetY <= ys[k + 1]) {
        return { top: ys[k], bot: ys[k + 1] };
      }
    }
    return null;
  };

  let best: InteriorLabelSlot | null = null;
  const steps = 15;
  for (let s = 1; s <= steps; s++) {
    const y = minY + (s / (steps + 1)) * bboxH;
    const xs: number[] = [];
    for (let i = 0; i < rotPts.length; i++) {
      const p1 = rotPts[i];
      const p2 = rotPts[(i + 1) % rotPts.length];
      if ((p1.y <= y && p2.y > y) || (p2.y <= y && p1.y > y)) {
        const t = (y - p1.y) / (p2.y - p1.y);
        xs.push(p1.x + t * (p2.x - p1.x));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xA = xs[k];
      const xB = xs[k + 1];
      const chordW = xB - xA;
      if (chordW < 2) continue;
      const midX = (xA + xB) / 2;
      const sampleXs = [xA + chordW * 0.25, midX, xB - chordW * 0.25];
      let minTopClear = Infinity;
      let minBotClear = Infinity;
      for (const sx of sampleXs) {
        const vb = verticalBoundsAt(sx, y);
        if (!vb) {
          minTopClear = 0;
          minBotClear = 0;
          break;
        }
        minTopClear = Math.min(minTopClear, y - vb.top);
        minBotClear = Math.min(minBotClear, vb.bot - y);
      }
      const safeH = Math.max(0, 2 * Math.min(minTopClear, minBotClear) * 0.88);
      const safeW = chordW * 0.88;
      if (safeH <= 0.5) continue;

      const wFit = Math.min(safeW / Math.max(1, idealW), 1.35);
      const hFit = Math.min(safeH / Math.max(1, idealH), 1.35);
      const distPenalty = Math.hypot(midX - centroid.x, y - centroid.y) / (Math.hypot(bboxW, bboxH) + 1);
      const areaBonus = Math.min(safeW * safeH, idealW * idealH * 4) / (idealW * idealH * 20 + 1);
      const score = wFit * 0.55 + hFit * 0.45 + areaBonus - distPenalty * 0.04;

      if (!best || score > best.score) {
        const backCos = Math.cos((angleDeg * Math.PI) / 180);
        const backSin = Math.sin((angleDeg * Math.PI) / 180);
        best = {
          x: midX * backCos - y * backSin,
          y: midX * backSin + y * backCos,
          angleDeg,
          availW: safeW,
          availH: safeH,
          score,
        };
      }
    }
  }

  if (best) return best;
  const backCos = Math.cos((angleDeg * Math.PI) / 180);
  const backSin = Math.sin((angleDeg * Math.PI) / 180);
  return {
    x: centroid.x * backCos - centroid.y * backSin,
    y: centroid.x * backSin + centroid.y * backCos,
    angleDeg,
    availW: bboxW * 0.55,
    availH: bboxH * 0.55,
    score: 0.01,
  };
}

function computeContainedLabelSlot(
  room: FloorPlanRoom,
  canvasRotationDeg: number,
  zoom: number
): InteriorLabelSlot {
  const idealW = 136 / zoom;
  const idealH = 36 / zoom;

  if (room.shapeType === 'rect') {
    const w = room.widthPx || 0;
    const h = room.heightPx || 0;
    const useVertical = h > w * 1.25 && w < idealW * 0.85;
    const rawAngle = useVertical ? -90 : 0;
    const angleDeg = makeUprightLocalAngle(rawAngle, room.rotationDeg, canvasRotationDeg);
    return {
      x: room.cx,
      y: room.cy,
      angleDeg,
      availW: (useVertical ? h : w) * 0.92,
      availH: (useVertical ? w : h) * 0.90,
      score: 1,
    };
  }

  if (room.shapeType === 'circle') {
    const r = room.radiusPx || 0;
    const angleDeg = makeUprightLocalAngle(
      -room.rotationDeg - canvasRotationDeg,
      room.rotationDeg,
      canvasRotationDeg
    );
    return {
      x: room.cx,
      y: room.cy,
      angleDeg,
      availW: r * 1.48,
      availH: r * 1.15,
      score: 1,
    };
  }

  const pts = room.points || [];
  if (pts.length < 3) {
    return {
      x: room.cx,
      y: room.cy,
      angleDeg: makeUprightLocalAngle(-room.rotationDeg - canvasRotationDeg, room.rotationDeg, canvasRotationDeg),
      availW: 20,
      availH: 20,
      score: 0,
    };
  }

  const horizAngle = makeUprightLocalAngle(
    -room.rotationDeg - canvasRotationDeg,
    room.rotationDeg,
    canvasRotationDeg
  );
  const vertAngle = makeUprightLocalAngle(
    -room.rotationDeg - canvasRotationDeg - 90,
    room.rotationDeg,
    canvasRotationDeg
  );

  const horizSlot = findPolygonSlotForAngle(pts, horizAngle, idealW, idealH);
  const vertSlot = findPolygonSlotForAngle(pts, vertAngle, idealW, idealH);
  return vertSlot.score > horizSlot.score * 1.28 ? vertSlot : horizSlot;
}

async function cropRoomImageDataUrl(
  sheet: FloorPlanSheet,
  room: FloorPlanRoom
): Promise<string | null> {
  const box = getRoomImageBoundingBox(room, 16);
  const sx = Math.max(0, Math.floor(box.x));
  const sy = Math.max(0, Math.floor(box.y));
  const sw = Math.min(sheet.width - sx, Math.max(24, Math.ceil(box.width)));
  const sh = Math.min(sheet.height - sy, Math.max(24, Math.ceil(box.height)));
  if (sw <= 10 || sh <= 10) return null;

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error('Failed to load sheet image for crop.'));
    i.src = sheet.imageDataUrl;
  });

  const canvas = document.createElement('canvas');
  const scale = Math.min(2, Math.max(1, 512 / Math.max(sw, sh)));
  canvas.width = Math.round(sw * scale);
  canvas.height = Math.round(sh * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.9);
}

async function prepareSheetImageForVision(sheet: FloorPlanSheet): Promise<string> {
  const maxDim = 1600;
  if (
    sheet.width <= maxDim &&
    sheet.height <= maxDim &&
    sheet.imageDataUrl.length < 1_200_000 &&
    !sheet.imageDataUrl.startsWith('data:image/svg')
  ) {
    return sheet.imageDataUrl;
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error('Failed to load sheet image for optimization.'));
    i.src = sheet.imageDataUrl;
  });

  const scale = Math.min(1, maxDim / Math.max(sheet.width || img.naturalWidth, sheet.height || img.naturalHeight));
  const w = Math.max(1, Math.round((sheet.width || img.naturalWidth) * scale));
  const h = Math.max(1, Math.round((sheet.height || img.naturalHeight) * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return sheet.imageDataUrl;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', 0.86);
}

async function safeReadJson(resp: Response): Promise<Record<string, unknown>> {
  const raw = await resp.text();
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {
      error: raw?.slice(0, 220) || `HTTP ${resp.status} ${resp.statusText}`,
    };
  }
}

async function runLocalOcrFloorPlanScan(
  sheet: FloorPlanSheet
): Promise<FloorPlanExtractedTextItem[]> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error('Failed to load sheet image for local OCR.'));
    i.src = sheet.imageDataUrl;
  });

  // Render crisp high-contrast image at <= 2000px for Tesseract OCR
  const targetMax = 2000;
  const srcW = sheet.width || img.naturalWidth || 1600;
  const srcH = sheet.height || img.naturalHeight || 1000;
  const scale = Math.min(2, targetMax / Math.max(srcW, srcH));
  const cw = Math.max(1, Math.round(srcW * scale));
  const ch = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, cw, ch);
  ctx.filter = 'grayscale(1) contrast(1.4)';
  ctx.drawImage(img, 0, 0, cw, ch);

  const tMod = await import('tesseract.js');
  const TesseractApi = (tMod.default || tMod) as typeof import('tesseract.js');
  const worker = await TesseractApi.createWorker('eng');
  try {
    await worker.setParameters({
      tessedit_pageseg_mode: TesseractApi.PSM.SPARSE_TEXT,
    });
    const result = await worker.recognize(canvas, {}, { blocks: true, text: true });
    const items: FloorPlanExtractedTextItem[] = [];
    const blocks = result.data.blocks || [];
    for (const block of blocks) {
      for (const para of block.paragraphs || []) {
        for (const line of para.lines || []) {
          for (const word of line.words || []) {
            const text = (word.text || '').trim();
            if (!text || word.confidence < 30) continue;
            const x0 = word.bbox.x0 / scale;
            const y0 = word.bbox.y0 / scale;
            const x1 = word.bbox.x1 / scale;
            const y1 = word.bbox.y1 / scale;
            items.push({
              text,
              x: Math.round(x0),
              y: Math.round(y1), // baseline approx matching PDF text coords
              width: Math.max(4, Math.round(x1 - x0)),
              height: Math.max(6, Math.round(y1 - y0)),
            });
          }
        }
      }
    }
    return items;
  } finally {
    await worker.terminate();
  }
}

async function runLocalOcrRoomCrop(
  croppedImageDataUrl: string
): Promise<{ roomName: string; printedDimensions: string }> {
  const tMod = await import('tesseract.js');
  const TesseractApi = (tMod.default || tMod) as typeof import('tesseract.js');
  const worker = await TesseractApi.createWorker('eng');
  try {
    await worker.setParameters({
      tessedit_pageseg_mode: TesseractApi.PSM.SPARSE_TEXT,
    });
    const result = await worker.recognize(croppedImageDataUrl, {}, { blocks: true, text: true });
    const rawLines = (result.data.text || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    let printedDimensions = '';
    const nameParts: string[] = [];
    for (const line of rawLines) {
      const dim = parseDimensionPair(line);
      if (dim) {
        if (!printedDimensions) printedDimensions = dim.rawDimText;
        const stripped = line.replace(dim.rawDimText, '').replace(/[()[\]]/g, '').trim();
        if (stripped && !isLikelyDimensionOrAreaText(stripped)) {
          nameParts.push(stripped);
        }
      } else if (!isLikelyDimensionOrAreaText(line) && line.length >= 2) {
        nameParts.push(line);
      }
    }
    return {
      roomName: nameParts.join(' ').replace(/\s+/g, ' ').trim(),
      printedDimensions,
    };
  } finally {
    await worker.terminate();
  }
}

export const FloorPlanMapper: React.FC<FloorPlanMapperProps> = ({
  onSendRoomsToInventory,
  onSkipToInventory,
  onNotify,
}) => {
  const [sheets, setSheets] = useState<FloorPlanSheet[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_FLOOR_PLAN);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.sheets)) return parsed.sheets;
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });

  const [rooms, setRooms] = useState<FloorPlanRoom[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_FLOOR_PLAN);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed.rooms)) return parsed.rooms;
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });

  const [activeSheetId, setActiveSheetId] = useState<string | null>(() => sheets[0]?.id || null);
  const [activeFloor, setActiveFloor] = useState<string>('Ground Floor');
  const [floorFilter, setFloorFilter] = useState<string>('ALL');
  const [activeTool, setActiveTool] = useState<ActiveTool>('rect');

  const [selectedRoomIds, setSelectedRoomIds] = useState<string[]>([]);
  const [hoveredRoomId, setHoveredRoomId] = useState<string | null>(null);
  const [showShortcutsHelp, setShowShortcutsHelp] = useState<boolean>(false);

  // Rectangle, Polygon & Circle Subdivision / Extrusion Facility state
  const [rectToolPanel, setRectToolPanel] = useState<'none' | 'subdivide' | 'extrude'>('none');
  const [subdivideCols, setSubdivideCols] = useState<number>(2);
  const [subdivideRows, setSubdivideRows] = useState<number>(1);
  const [subdivideColSplits, setSubdivideColSplits] = useState<number[]>([0.5]);
  const [subdivideRowSplits, setSubdivideRowSplits] = useState<number[]>([]);
  const [subdivideGapInput, setSubdivideGapInput] = useState<string>('0');
  const [syncSharedEdges, setSyncSharedEdges] = useState<boolean>(true);
  const [extrudeSide, setExtrudeSide] = useState<RectSide>('right');
  const [extrudeProfile, setExtrudeProfile] = useState<ActiveExtrudeProfile>('section');
  const [extrudeSelectedSections, setExtrudeSelectedSections] = useState<number[]>([0]);
  const [extrudeSpanPct, setExtrudeSpanPct] = useState<number>(50);
  const [extrudeDepthInput, setExtrudeDepthInput] = useState<string>('1.50');
  const [polyExtrudeEdgeIdx, setPolyExtrudeEdgeIdx] = useState<number>(0);
  const [polyExtrudeSectionCount, setPolyExtrudeSectionCount] = useState<number>(2);
  const [polyExtrudeSplits, setPolyExtrudeSplits] = useState<number[]>([0.5]);
  const [polyExtrudeSelectedSections, setPolyExtrudeSelectedSections] = useState<number[]>([0]);
  const [circleSubSectors, setCircleSubSectors] = useState<number>(2);
  const [circleSubRings, setCircleSubRings] = useState<number>(1);
  const [circleAngleSplitsDeg, setCircleAngleSplitsDeg] = useState<number[]>([0, 180]);
  const [circleRingSplits, setCircleRingSplits] = useState<number[]>([]);
  const [extrudeDragPreview, setExtrudeDragPreview] = useState<{
    side?: RectSide;
    polyEdgeIndex?: number;
    depthPx: number;
  } | null>(null);

  // Calibrated Measure Tool state
  const [measurePoints, setMeasurePoints] = useState<FloorPlanPoint[]>([]);
  const [measureClosed, setMeasureClosed] = useState<boolean>(false);
  const [measureCompleted, setMeasureCompleted] = useState<boolean>(false);

  // Marquee multi-selection draft box (image coordinates)
  const [marqueeBox, setMarqueeBox] = useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);

  // Viewport Transform State
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);

  // AI / Auto-Read & Label Extraction state
  const [autoReadLoading, setAutoReadLoading] = useState(false);
  const [extractingRoomId, setExtractingRoomId] = useState<string | null>(null);
  const [autoExtractOnDraw, setAutoExtractOnDraw] = useState<boolean>(true);
  const [detectedPrintScaleSuggestion, setDetectedPrintScaleSuggestion] = useState<{
    ppm: number;
    sampleCount: number;
  } | null>(null);

  // Typed Geometry / Resize / Edge Length Inputs State
  const [dimUnit, setDimUnit] = useState<DimUnit>('m');
  const [lockAspect, setLockAspect] = useState<boolean>(true);
  const [typedWidthInput, setTypedWidthInput] = useState<string>('');
  const [typedLengthInput, setTypedLengthInput] = useState<string>('');
  const [typedDiaInput, setTypedDiaInput] = useState<string>('');
  const [typedScalePct, setTypedScalePct] = useState<string>('100');
  const [typedEdgeInputs, setTypedEdgeInputs] = useState<Record<number, string>>({});
  const [nextPolyEdgeLen, setNextPolyEdgeLen] = useState<string>('');

  // Interactive drawing drafts
  const [rectDraft, setRectDraft] = useState<{
    cx: number;
    cy: number;
    widthPx: number;
    heightPx: number;
    rotationDeg: number;
  } | null>(null);
  const [circleDraft, setCircleDraft] = useState<{
    cx: number;
    cy: number;
    radiusPx: number;
  } | null>(null);
  const [polyPoints, setPolyPoints] = useState<FloorPlanPoint[]>([]);
  const [cursorImgPt, setCursorImgPt] = useState<FloorPlanPoint | null>(null);

  // Calibration state
  const [calPts, setCalPts] = useState<FloorPlanPoint[]>([]);
  const [calModalOpen, setCalModalOpen] = useState(false);
  const [calRealDist, setCalRealDist] = useState('5');
  const [calUnit, setCalUnit] = useState<'m' | 'ft'>('m');

  // Sync mode choice for sending to inventory
  const [syncMode, setSyncMode] = useState<'smart' | 'replace' | 'append'>('smart');

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const tableRowRefs = useRef<Record<string, HTMLTableRowElement | null>>({});
  const focusedDimFieldRef = useRef<string | null>(null);
  const clickedRoomOnDownRef = useRef<string | null>(null);

  // Pointer interaction ref for zero-lag drag operations
  const dragSessionRef = useRef<{
    kind:
      | 'pan'
      | 'marquee-select'
      | 'draw-rect'
      | 'draw-circle'
      | 'move-room'
      | 'rotate-room'
      | 'resize-rect-corner'
      | 'resize-rect-edge'
      | 'extrude-rect-edge'
      | 'extrude-poly-edge'
      | 'slide-subdivide-col'
      | 'slide-subdivide-row'
      | 'slide-poly-edge-split'
      | 'slide-circle-angle'
      | 'slide-circle-ring'
      | 'resize-circle'
      | 'move-poly-vertex';
    startClientX: number;
    startClientY: number;
    startPan: { x: number; y: number };
    startImgPt: FloorPlanPoint;
    pendingSelectRoomId?: string;
    roomSnapshot?: FloorPlanRoom;
    multiRoomSnapshots?: FloorPlanRoom[];
    sharedEdgeNeighbors?: {
      room: FloorPlanRoom;
      edge: 'left' | 'right' | 'top' | 'bottom';
    }[];
    handleIndex?: number; // corner 0..3, edge 0..3 (Top,Right,Bottom,Left), split idx, or vertex idx
    extrudeSide?: RectSide;
    polyEdgeIndex?: number;
  } | null>(null);

  const activeSheet = useMemo(
    () => sheets.find((s) => s.id === activeSheetId) || sheets[0] || null,
    [sheets, activeSheetId]
  );

  const selectedRoomId =
    selectedRoomIds.length > 0 ? selectedRoomIds[selectedRoomIds.length - 1] : null;

  const selectedRooms = useMemo(
    () => rooms.filter((r) => selectedRoomIds.includes(r.id)),
    [rooms, selectedRoomIds]
  );

  const selectedSameSheetRooms = useMemo(
    () =>
      activeSheet
        ? selectedRooms.filter((r) => r.sheetId === activeSheet.id)
        : [],
    [selectedRooms, activeSheet]
  );

  const selectedRoom = useMemo(
    () => (selectedRoomIds.length === 1 ? rooms.find((r) => r.id === selectedRoomIds[0]) || null : null),
    [rooms, selectedRoomIds]
  );

  // Sync per-shape subdivision layout & panel state when a shape is clicked/selected
  useEffect(() => {
    if (!selectedRoom) {
      if (rectToolPanel !== 'none') setRectToolPanel('none');
      setExtrudeDragPreview(null);
      return;
    }
    if (selectedRoom.shapeType === 'circle') {
      if (rectToolPanel === 'extrude') setRectToolPanel('none');
      setExtrudeDragPreview(null);
      const cSub = selectedRoom.circleSubdivision;
      const nextSectors = cSub ? Math.max(1, Math.min(16, Math.round(cSub.sectors))) : 2;
      const nextRings = cSub ? Math.max(1, Math.min(4, Math.round(cSub.rings))) : 1;
      const nextAngles = normalizeAngleSplitsDeg(cSub?.angleSplitsDeg || [], nextSectors);
      const nextRingSplits = normalizeSplits(cSub?.ringSplits || [], nextRings, 0.14);
      setCircleSubSectors(nextSectors);
      setCircleSubRings(nextRings);
      setCircleAngleSplitsDeg(nextAngles);
      setCircleRingSplits(nextRingSplits);
      return;
    }
    if (selectedRoom.shapeType === 'rect' || selectedRoom.shapeType === 'polygon') {
      const sub = selectedRoom.subdivision;
      const nextCols = sub ? Math.max(1, Math.min(12, Math.round(sub.cols))) : 2;
      const nextRows = sub ? Math.max(1, Math.min(12, Math.round(sub.rows))) : 1;
      const nextColSplits = normalizeSplits(sub?.colSplits || [], nextCols, 0.05);
      const nextRowSplits = normalizeSplits(sub?.rowSplits || [], nextRows, 0.05);
      setSubdivideCols(nextCols);
      setSubdivideRows(nextRows);
      setSubdivideColSplits(nextColSplits);
      setSubdivideRowSplits(nextRowSplits);
      const maxSec = extrudeSide === 'top' || extrudeSide === 'bottom' ? nextCols : nextRows;
      setExtrudeSelectedSections((prev) => {
        const filtered = prev.filter((idx) => idx >= 0 && idx < maxSec);
        return filtered.length > 0 ? filtered : [0];
      });
    }
    if (selectedRoom.shapeType === 'polygon') {
      const n = selectedRoom.points?.length || 0;
      const pSub = selectedRoom.polySubdivision;
      const nextEdgeIdx = n > 0 ? (((pSub?.edgeIdx ?? 0) % n) + n) % n : 0;
      const nextSecCount = pSub ? Math.max(1, Math.min(8, Math.round(pSub.sectionCount))) : 2;
      const nextSplits = normalizeSplits(pSub?.splits || [], nextSecCount, 0.05);
      setPolyExtrudeEdgeIdx(nextEdgeIdx);
      setPolyExtrudeSectionCount(nextSecCount);
      setPolyExtrudeSplits(nextSplits);
      setPolyExtrudeSelectedSections((prev) => {
        const filtered = prev.filter((idx) => idx >= 0 && idx < nextSecCount);
        return filtered.length > 0 ? filtered : [0];
      });
    }
  }, [selectedRoom?.id, selectedRoom?.shapeType, selectedRoom?.points?.length]);

  // Keep typed dimension inputs synchronized whenever selected room / unit / scale changes (without clobbering the currently focused input)
  useEffect(() => {
    if (!selectedRoom || !activeSheet) return;
    const ppm = activeSheet.pixelsPerMeter > 0 ? activeSheet.pixelsPerMeter : 40;
    const mult = dimUnit === 'ft' ? FEET_PER_METER : 1;
    const metrics = computeRoomMetrics(selectedRoom, ppm);

    if (focusedDimFieldRef.current !== 'rect-w' && focusedDimFieldRef.current !== 'poly-w') {
      setTypedWidthInput((metrics.widthM * mult).toFixed(2));
    }
    if (focusedDimFieldRef.current !== 'rect-l' && focusedDimFieldRef.current !== 'poly-l') {
      setTypedLengthInput((metrics.lengthM * mult).toFixed(2));
    }
    if (focusedDimFieldRef.current !== 'circle-d') {
      setTypedDiaInput((metrics.diameterM * mult).toFixed(2));
    }
    if (focusedDimFieldRef.current !== 'scale-pct') {
      setTypedScalePct('100');
    }

    if (selectedRoom.shapeType === 'polygon' && selectedRoom.points) {
      const edges = computePolygonEdges(selectedRoom.points, ppm);
      setTypedEdgeInputs((prev) => {
        const map: Record<number, string> = {};
        edges.forEach((ed) => {
          if (focusedDimFieldRef.current === `edge-${ed.index}` && prev[ed.index] !== undefined) {
            map[ed.index] = prev[ed.index];
          } else {
            map[ed.index] = (ed.lengthM * mult).toFixed(2);
          }
        });
        return map;
      });
    } else {
      setTypedEdgeInputs({});
    }
  }, [selectedRoom, activeSheet?.pixelsPerMeter, dimUnit]);

  useEffect(() => {
    if (activeSheet && !activeSheetId) {
      setActiveSheetId(activeSheet.id);
    }
  }, [activeSheet, activeSheetId]);

  // Persist to localStorage safely
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_FLOOR_PLAN, JSON.stringify({ sheets, rooms }));
      setStorageWarning(null);
    } catch {
      try {
        // Fallback: drop extractedTexts from persistence if quota exceeded
        const compactSheets = sheets.map(({ extractedTexts: _et, ...rest }) => rest);
        localStorage.setItem(
          STORAGE_KEY_FLOOR_PLAN,
          JSON.stringify({ sheets: compactSheets, rooms })
        );
        setStorageWarning(null);
      } catch {
        setStorageWarning(
          'Drawing file exceeds browser local-save quota; rooms remain active in this session.'
        );
      }
    }
  }, [sheets, rooms]);

  // Fit drawing nicely to viewport
  const fitSheetToViewport = useCallback((sheet: FloorPlanSheet | null) => {
    if (!sheet || !viewportRef.current) return;
    const rect = viewportRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const rad = (sheet.canvasRotationDeg * Math.PI) / 180;
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    const rotW = sheet.width * cos + sheet.height * sin;
    const rotH = sheet.width * sin + sheet.height * cos;

    const pad = 36;
    const zx = (rect.width - pad) / rotW;
    const zy = (rect.height - pad) / rotH;
    const nextZoom = Math.min(2, Math.max(0.12, Math.min(zx, zy)));
    setZoom(Number(nextZoom.toFixed(3)));
    setPan({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    if (activeSheet) {
      const id = window.setTimeout(() => fitSheetToViewport(activeSheet), 60);
      return () => window.clearTimeout(id);
    }
  }, [activeSheet?.id, fitSheetToViewport]);

  useEffect(() => {
    if (!hoveredRoomId) return;
    const tr = tableRowRefs.current[hoveredRoomId];
    if (tr) {
      tr.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [hoveredRoomId]);

  // CAD Keyboard Shortcuts (Tool quick selection, Merge, Subdivide, Extrude, Zoom, Rotate, Delete, Arrow nudge)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        targetEl?.isContentEditable
      ) {
        if (e.key === 'Escape') {
          targetEl?.blur();
        }
        return;
      }

      if (e.key === 'Escape') {
        setPolyPoints([]);
        setRectDraft(null);
        setCircleDraft(null);
        setCalPts([]);
        setCalModalOpen(false);
        setMeasurePoints([]);
        setMeasureClosed(false);
        setMeasureCompleted(false);
        setMarqueeBox(null);
        setExtrudeDragPreview(null);
        setRectToolPanel('none');
        setShowShortcutsHelp(false);
        dragSessionRef.current = null;
        if (polyPoints.length === 0 && !rectDraft && !circleDraft && calPts.length === 0 && measurePoints.length === 0) {
          setSelectedRoomIds([]);
        }
        return;
      }

      if (e.key === 'Backspace' && activeTool === 'polygon' && polyPoints.length > 0) {
        e.preventDefault();
        setPolyPoints((prev) => prev.slice(0, -1));
        return;
      }

      if (e.key === 'Backspace' && activeTool === 'measure' && measurePoints.length > 0) {
        e.preventDefault();
        setMeasurePoints((prev) => prev.slice(0, -1));
        setMeasureClosed(false);
        setMeasureCompleted(false);
        return;
      }

      if (e.key === 'Enter' && activeTool === 'polygon' && polyPoints.length >= 3) {
        e.preventDefault();
        finalizePolygon(polyPoints);
        return;
      }

      if (e.key === 'Enter' && activeTool === 'measure' && measurePoints.length >= 2) {
        e.preventDefault();
        setMeasureCompleted(true);
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedRoomIds.length > 0) {
        e.preventDefault();
        handleDeleteSelectedRooms();
        return;
      }

      if (
        selectedRooms.length > 0 &&
        ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 2;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        relocateRoomsByDelta(selectedRooms, dx, dy);
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();

      const switchTool = (nextTool: ActiveTool, label: string) => {
        setActiveTool(nextTool);
        setPolyPoints([]);
        setCalPts([]);
        setCalModalOpen(false);
        onNotify?.(`Tool: ${label}`);
      };

      if (key === 'v') {
        e.preventDefault();
        switchTool('select', 'Select / Drag (V)');
      } else if (key === 'r') {
        e.preventDefault();
        switchTool('rect', 'Rectangle (R)');
      } else if (key === 'p') {
        e.preventDefault();
        switchTool('polygon', 'Polygon (P)');
      } else if (key === 'c') {
        e.preventDefault();
        switchTool('circle', 'Circle (C)');
      } else if (key === 'k') {
        e.preventDefault();
        switchTool('calibrate', 'Calibrate Scale (K)');
      } else if (key === 'd') {
        e.preventDefault();
        switchTool('measure', 'Measure Distance (D)');
      } else if (key === 'a') {
        e.preventDefault();
        setAutoExtractOnDraw((prev) => {
          onNotify?.(`Auto Name ${!prev ? 'Enabled' : 'Disabled'} (A)`);
          return !prev;
        });
      } else if (key === 'm') {
        e.preventDefault();
        if (selectedSameSheetRooms.length >= 2) {
          handleMergeSelectedRooms();
        } else {
          onNotify?.('Shift+Click 2 or more shapes first, then press M to merge.');
        }
      } else if (key === 's') {
        e.preventDefault();
        if (selectedRoom) {
          setRectToolPanel((p) => (p === 'subdivide' ? 'none' : 'subdivide'));
        } else {
          onNotify?.('Select a shape first to open Subdivision (S).');
        }
      } else if (key === 'e') {
        e.preventDefault();
        if (selectedRoom && (selectedRoom.shapeType === 'rect' || selectedRoom.shapeType === 'polygon')) {
          setRectToolPanel((p) => (p === 'extrude' ? 'none' : 'extrude'));
        } else {
          onNotify?.('Select a Rectangle or Polygon shape first to Extrude (E).');
        }
      } else if (key === 'f' || key === '0') {
        e.preventDefault();
        if (activeSheet) fitSheetToViewport(activeSheet);
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setZoom((z) => Number(Math.min(5, z * 1.2).toFixed(3)));
      } else if (e.key === '-') {
        e.preventDefault();
        setZoom((z) => Number(Math.max(0.15, z / 1.2).toFixed(3)));
      } else if (e.key === '[') {
        e.preventDefault();
        rotateSheetBy(-90);
      } else if (e.key === ']') {
        e.preventDefault();
        rotateSheetBy(90);
      } else if (e.key === '?') {
        e.preventDefault();
        setShowShortcutsHelp((v) => !v);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  // Screen <-> Image inverse coordinate transform
  const clientToImagePoint = useCallback(
    (clientX: number, clientY: number): FloorPlanPoint | null => {
      if (!viewportRef.current || !activeSheet) return null;
      const rect = viewportRef.current.getBoundingClientRect();
      const vx = clientX - rect.left;
      const vy = clientY - rect.top;

      const dx = (vx - (rect.width / 2 + pan.x)) / zoom;
      const dy = (vy - (rect.height / 2 + pan.y)) / zoom;

      const rad = (-activeSheet.canvasRotationDeg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);

      return {
        x: dx * cos - dy * sin + activeSheet.width / 2,
        y: dx * sin + dy * cos + activeSheet.height / 2,
      };
    },
    [activeSheet, pan.x, pan.y, zoom]
  );

  const screenDeltaToImageDelta = useCallback(
    (sdx: number, sdy: number): FloorPlanPoint => {
      if (!activeSheet) return { x: sdx / zoom, y: sdy / zoom };
      const dx = sdx / zoom;
      const dy = sdy / zoom;
      const rad = (-activeSheet.canvasRotationDeg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      return {
        x: dx * cos - dy * sin,
        y: dx * sin + dy * cos,
      };
    },
    [activeSheet, zoom]
  );

  // Process uploaded Image or PDF architectural drawing (including PDF vector text layer!)
  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadError(null);
    setIsLoadingFile(true);

    try {
      const newlyAddedSheets: FloorPlanSheet[] = [];

      for (let fIdx = 0; fIdx < files.length; fIdx++) {
        const file = files[fIdx];
        const lowerName = file.name.toLowerCase();

        if (file.type === 'application/pdf' || lowerName.endsWith('.pdf')) {
          const pdfjsLib = await loadPdfJs();
          const arrayBuffer = await file.arrayBuffer();
          const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
          const totalPages = Math.min(pdf.numPages, 12);

          for (let pageNo = 1; pageNo <= totalPages; pageNo++) {
            const page = await pdf.getPage(pageNo);
            const rawVp = page.getViewport({ scale: 1 });
            const targetScale = Math.min(
              2.2,
              Math.max(1.2, 2000 / Math.max(rawVp.width, rawVp.height))
            );
            const vp = page.getViewport({ scale: targetScale });

            const canvas = document.createElement('canvas');
            canvas.width = Math.round(vp.width);
            canvas.height = Math.round(vp.height);
            const ctx = canvas.getContext('2d');
            if (!ctx) continue;

            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);

            await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
            const dataUrl = canvas.toDataURL('image/jpeg', 0.88);

            // Extract embedded CAD text items mapped to canvas pixel space
            const extractedTexts: FloorPlanExtractedTextItem[] = [];
            try {
              const textContent = await page.getTextContent();
              for (const item of textContent.items) {
                if (!('str' in item) || !item.str.trim()) continue;
                const tx = pdfjsLib.Util.transform(vp.transform, item.transform);
                const fontHeight = Math.hypot(tx[2], tx[3]) || (item.height || 10) * targetScale;
                extractedTexts.push({
                  text: item.str.trim(),
                  x: Math.round(tx[4]),
                  y: Math.round(tx[5]),
                  width: Math.round((item.width || 0) * targetScale),
                  height: Math.round(fontHeight),
                });
              }
            } catch {
              // ignore non-standard text layers
            }

            const guessedFloor =
              totalPages === 1
                ? activeFloor
                : FLOOR_OPTIONS[Math.min(FLOOR_OPTIONS.length - 1, 3 + pageNo - 1)] || activeFloor;

            newlyAddedSheets.push({
              id: `sheet_${Date.now()}_${fIdx}_${pageNo}`,
              name:
                totalPages > 1
                  ? `${file.name.replace(/\.pdf$/i, '')} · Pg ${pageNo}`
                  : file.name.replace(/\.pdf$/i, ''),
              defaultFloor: guessedFloor,
              imageDataUrl: dataUrl,
              width: canvas.width,
              height: canvas.height,
              pixelsPerMeter: 40,
              isCalibrated: false,
              canvasRotationDeg: 0,
              sourceType: 'pdf',
              pageNumber: pageNo,
              extractedTexts,
            });
          }
        } else if (
          file.type.startsWith('image/') ||
          /\.(png|jpe?g|webp|svg|bmp|gif)$/i.test(lowerName)
        ) {
          const rawUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error('Failed to read image file.'));
            reader.readAsDataURL(file);
          });

          const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const i = new Image();
            i.onload = () => resolve(i);
            i.onerror = () => reject(new Error('Invalid image file.'));
            i.src = rawUrl;
          });

          const maxDim = 2200;
          let finalUrl = rawUrl;
          let w = img.naturalWidth || 1600;
          let h = img.naturalHeight || 1000;

          if (w > maxDim || h > maxDim || lowerName.endsWith('.svg')) {
            const scale = Math.min(1, maxDim / Math.max(w, h));
            w = Math.round(w * scale);
            h = Math.round(h * scale);
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, w, h);
              ctx.drawImage(img, 0, 0, w, h);
              finalUrl = canvas.toDataURL('image/png');
            }
          }

          newlyAddedSheets.push({
            id: `sheet_${Date.now()}_${fIdx}`,
            name: file.name.replace(/\.[^/.]+$/, ''),
            defaultFloor: activeFloor,
            imageDataUrl: finalUrl,
            width: w,
            height: h,
            pixelsPerMeter: 40,
            isCalibrated: false,
            canvasRotationDeg: 0,
            sourceType: 'image',
          });
        } else {
          setUploadError(
            `Unsupported file "${file.name}". Please upload PNG, JPG, SVG, or PDF floor plans.`
          );
        }
      }

      if (newlyAddedSheets.length > 0) {
        setSheets((prev) => [...prev, ...newlyAddedSheets]);
        setActiveSheetId(newlyAddedSheets[0].id);
        setActiveFloor(newlyAddedSheets[0].defaultFloor);
        const textCount = newlyAddedSheets[0].extractedTexts?.length || 0;
        onNotify?.(
          textCount > 0
            ? `Uploaded ${newlyAddedSheets.length} sheet(s) with ${textCount} embedded PDF text labels ready for extraction.`
            : `Uploaded ${newlyAddedSheets.length} floor plan sheet(s). Draw rooms or click "Auto Read Labels & Dims".`
        );
      }
    } catch (err) {
      console.error('Architectural plan upload error:', err);
      setUploadError(
        err instanceof Error
          ? err.message
          : 'Could not process the architectural drawing. Try a PNG/JPG or PDF file.'
      );
    } finally {
      setIsLoadingFile(false);
    }
  };

  const updateActiveSheet = (patch: Partial<FloorPlanSheet>) => {
    if (!activeSheet) return;
    setSheets((prev) => prev.map((s) => (s.id === activeSheet.id ? { ...s, ...patch } : s)));
  };

  const rotateSheetBy = (deltaDeg: number) => {
    if (!activeSheet) return;
    const nextRot = normalizeDeg(activeSheet.canvasRotationDeg + deltaDeg);
    updateActiveSheet({ canvasRotationDeg: nextRot });
  };

  const handleDeleteSheet = (sheetId: string) => {
    setSheets((prev) => {
      const remaining = prev.filter((s) => s.id !== sheetId);
      if (activeSheetId === sheetId) {
        setActiveSheetId(remaining[0]?.id || null);
        setMeasurePoints([]);
        setMeasureClosed(false);
        setMeasureCompleted(false);
      }
      return remaining;
    });
    setRooms((prev) => prev.filter((r) => r.sheetId !== sheetId));
    setSelectedRoomIds([]);
  };

  const handleUpdateRoom = (roomId: string, patch: Partial<FloorPlanRoom>) => {
    setRooms((prev) => prev.map((r) => (r.id === roomId ? { ...r, ...patch } : r)));
  };

  const handleDeleteRoom = (roomId: string) => {
    setRooms((prev) => prev.filter((r) => r.id !== roomId));
    setSelectedRoomIds((prev) => prev.filter((id) => id !== roomId));
    if (hoveredRoomId === roomId) setHoveredRoomId(null);
  };

  const handleDeleteSelectedRooms = () => {
    if (selectedRoomIds.length === 0) return;
    const delSet = new Set(selectedRoomIds);
    const count = selectedRoomIds.length;
    setRooms((prev) => prev.filter((r) => !delSet.has(r.id)));
    setSelectedRoomIds([]);
    if (hoveredRoomId && delSet.has(hoveredRoomId)) setHoveredRoomId(null);
    onNotify?.(`Removed ${count} selected ${count === 1 ? 'shape' : 'shapes'}.`);
  };

  const relocateRoomByDelta = (room: FloorPlanRoom, dx: number, dy: number) => {
    if (room.shapeType === 'polygon' && room.points) {
      handleUpdateRoom(room.id, {
        cx: room.cx + dx,
        cy: room.cy + dy,
        points: room.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
      });
    } else {
      handleUpdateRoom(room.id, {
        cx: room.cx + dx,
        cy: room.cy + dy,
      });
    }
  };

  const relocateRoomsByDelta = (targetRooms: FloorPlanRoom[], dx: number, dy: number) => {
    const map = new Map(targetRooms.map((r) => [r.id, r]));
    setRooms((prev) =>
      prev.map((r) => {
        if (!map.has(r.id)) return r;
        if (r.shapeType === 'polygon' && r.points) {
          return {
            ...r,
            cx: r.cx + dx,
            cy: r.cy + dy,
            points: r.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
          };
        }
        return { ...r, cx: r.cx + dx, cy: r.cy + dy };
      })
    );
  };

  const toggleRoomSelection = (roomId: string, additive: boolean) => {
    if (!additive) {
      setSelectedRoomIds([roomId]);
      return;
    }
    setSelectedRoomIds((prev) =>
      prev.includes(roomId) ? prev.filter((id) => id !== roomId) : [...prev, roomId]
    );
  };

  // Merge Shift-clicked / multi-selected shapes into one continuous Polygon shape
  const handleMergeSelectedRooms = () => {
    if (!activeSheet) return;
    const targets = rooms.filter(
      (r) => selectedRoomIds.includes(r.id) && r.sheetId === activeSheet.id
    );
    if (targets.length < 2) {
      onNotify?.('Select at least 2 shapes on the active sheet (Shift+Click) to merge.');
      return;
    }

    const { points, hadDisjointBridge } = mergeRoomsToWorldPolygon(targets);
    if (points.length < 3) {
      onNotify?.('Could not merge selected shapes — invalid geometry.');
      return;
    }

    const centroid = computePolygonCentroid(points);
    const primary = targets[0];
    const customNames = targets
      .map((r) => r.roomName.trim())
      .filter((n) => n && !/^Room \d+$/i.test(n));
    const mergedName =
      customNames.length >= 2 && `${customNames[0]} + ${customNames[1]}`.length <= 30
        ? `${customNames[0]} + ${customNames[1]}`
        : customNames[0] || primary.roomName;

    const mergedRoom: FloorPlanRoom = {
      id: `fp_room_merged_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sheetId: activeSheet.id,
      floor: primary.floor,
      roomName: mergedName,
      shapeType: 'polygon',
      color: primary.color,
      rotationDeg: 0,
      cx: centroid.x,
      cy: centroid.y,
      points,
    };

    const mergeSet = new Set(targets.map((t) => t.id));
    const firstIdx = rooms.findIndex((r) => mergeSet.has(r.id));
    setRooms((prev) => {
      const remaining = prev.filter((r) => !mergeSet.has(r.id));
      const insertAt = Math.max(0, Math.min(remaining.length, firstIdx));
      return [...remaining.slice(0, insertAt), mergedRoom, ...remaining.slice(insertAt)];
    });
    setSelectedRoomIds([mergedRoom.id]);
    setHoveredRoomId(mergedRoom.id);
    setRectToolPanel('none');

    const m = computeRoomMetrics(mergedRoom, activeSheet.pixelsPerMeter);
    onNotify?.(
      `Merged ${targets.length} shapes into "${mergedRoom.roomName}" (${m.areaSqm.toFixed(2)} m²)${
        hadDisjointBridge ? ' (disjoint shapes bridged)' : ''
      }.`
    );
  };

  const persistRectSubdivision = (
    roomId: string,
    cols: number,
    rowsCount: number,
    colSplits: number[],
    rowSplits: number[]
  ) => {
    handleUpdateRoom(roomId, {
      subdivision: {
        cols,
        rows: rowsCount,
        colSplits,
        rowSplits,
      },
    });
  };

  const persistPolySubdivision = (
    roomId: string,
    edgeIdx: number,
    sectionCount: number,
    splits: number[]
  ) => {
    handleUpdateRoom(roomId, {
      polySubdivision: {
        edgeIdx,
        sectionCount,
        splits,
      },
    });
  };

  const persistCircleSubdivision = (
    roomId: string,
    sectors: number,
    rings: number,
    angleSplitsDeg: number[],
    ringSplits: number[]
  ) => {
    handleUpdateRoom(roomId, {
      circleSubdivision: {
        sectors,
        rings,
        angleSplitsDeg,
        ringSplits,
      },
    });
  };

  const selectPolySubdivisionEdge = (edgeIdx: number, targetRoom?: FloorPlanRoom | null) => {
    setPolyExtrudeEdgeIdx(edgeIdx);
    const roomToSave = targetRoom ?? selectedRoom;
    if (roomToSave && roomToSave.shapeType === 'polygon') {
      persistPolySubdivision(
        roomToSave.id,
        edgeIdx,
        polyExtrudeSectionCount,
        normalizeSplits(polyExtrudeSplits, polyExtrudeSectionCount, 0.05)
      );
    }
  };

  const updateSubdivideCols = (nextColsRaw: number, targetRoom?: FloorPlanRoom | null) => {
    const c = Math.max(1, Math.min(12, Math.round(nextColsRaw)));
    const nextColSplits = Array.from({ length: Math.max(0, c - 1) }, (_, i) => (i + 1) / c);
    setSubdivideCols(c);
    setSubdivideColSplits(nextColSplits);
    if (extrudeSide === 'top' || extrudeSide === 'bottom') {
      setExtrudeSelectedSections((prev) => {
        const filtered = prev.filter((idx) => idx >= 0 && idx < c);
        return filtered.length > 0 ? filtered : [0];
      });
    }
    const roomToSave = targetRoom ?? selectedRoom;
    if (roomToSave && (roomToSave.shapeType === 'rect' || roomToSave.shapeType === 'polygon')) {
      persistRectSubdivision(roomToSave.id, c, subdivideRows, nextColSplits, subdivideRowSplits);
    }
  };

  const updateSubdivideRows = (nextRowsRaw: number, targetRoom?: FloorPlanRoom | null) => {
    const r = Math.max(1, Math.min(12, Math.round(nextRowsRaw)));
    const nextRowSplits = Array.from({ length: Math.max(0, r - 1) }, (_, i) => (i + 1) / r);
    setSubdivideRows(r);
    setSubdivideRowSplits(nextRowSplits);
    if (extrudeSide === 'left' || extrudeSide === 'right') {
      setExtrudeSelectedSections((prev) => {
        const filtered = prev.filter((idx) => idx >= 0 && idx < r);
        return filtered.length > 0 ? filtered : [0];
      });
    }
    const roomToSave = targetRoom ?? selectedRoom;
    if (roomToSave && (roomToSave.shapeType === 'rect' || roomToSave.shapeType === 'polygon')) {
      persistRectSubdivision(roomToSave.id, subdivideCols, r, subdivideColSplits, nextRowSplits);
    }
  };

  const updatePolyEdgeSections = (nextCountRaw: number, targetRoom?: FloorPlanRoom | null) => {
    const c = Math.max(1, Math.min(8, Math.round(nextCountRaw)));
    const nextSplits = Array.from({ length: Math.max(0, c - 1) }, (_, i) => (i + 1) / c);
    setPolyExtrudeSectionCount(c);
    setPolyExtrudeSplits(nextSplits);
    setPolyExtrudeSelectedSections((prev) => {
      const filtered = prev.filter((idx) => idx >= 0 && idx < c);
      return filtered.length > 0 ? filtered : [0];
    });
    const roomToSave = targetRoom ?? selectedRoom;
    if (roomToSave && roomToSave.shapeType === 'polygon') {
      persistPolySubdivision(roomToSave.id, polyExtrudeEdgeIdx, c, nextSplits);
    }
  };

  const updateCircleSectors = (nextSectorsRaw: number, targetRoom?: FloorPlanRoom | null) => {
    const s = Math.max(1, Math.min(16, Math.round(nextSectorsRaw)));
    const nextAngles =
      s > 1 ? Array.from({ length: s }, (_, i) => Number(((i * 360) / s).toFixed(2))) : [];
    setCircleSubSectors(s);
    setCircleAngleSplitsDeg(nextAngles);
    const roomToSave = targetRoom ?? selectedRoom;
    if (roomToSave && roomToSave.shapeType === 'circle') {
      persistCircleSubdivision(roomToSave.id, s, circleSubRings, nextAngles, circleRingSplits);
    }
  };

  const updateCircleRings = (nextRingsRaw: number, targetRoom?: FloorPlanRoom | null) => {
    const r = Math.max(1, Math.min(4, Math.round(nextRingsRaw)));
    const nextRings = Array.from({ length: Math.max(0, r - 1) }, (_, i) => (i + 1) / r);
    setCircleSubRings(r);
    setCircleRingSplits(nextRings);
    const roomToSave = targetRoom ?? selectedRoom;
    if (roomToSave && roomToSave.shapeType === 'circle') {
      persistCircleSubdivision(roomToSave.id, circleSubSectors, r, circleAngleSplitsDeg, nextRings);
    }
  };

  const handleSelectSideForExtrude = (side: RectSide) => {
    setExtrudeSide(side);
    const maxSec = side === 'top' || side === 'bottom' ? subdivideCols : subdivideRows;
    setExtrudeSelectedSections((prev) => {
      const filtered = prev.filter((idx) => idx >= 0 && idx < maxSec);
      return filtered.length > 0 ? filtered : [0];
    });
  };

  const handleToggleExtrudeSection = (secIdx: number, multi: boolean) => {
    setExtrudeProfile('section');
    setExtrudeSelectedSections((prev) => {
      if (!multi) return [secIdx];
      if (prev.includes(secIdx)) {
        return prev.length > 1 ? prev.filter((i) => i !== secIdx) : prev;
      }
      return [...prev, secIdx].sort((a, b) => a - b);
    });
  };

  const handleSelectGridCellForExtrude = (row: number, col: number, multi: boolean) => {
    setExtrudeProfile('section');
    let targetSide: RectSide = extrudeSide;
    const touchesTop = row === 0;
    const touchesBottom = row === subdivideRows - 1;
    const touchesLeft = col === 0;
    const touchesRight = col === subdivideCols - 1;

    const currentTouches =
      (targetSide === 'top' && touchesTop) ||
      (targetSide === 'bottom' && touchesBottom) ||
      (targetSide === 'left' && touchesLeft) ||
      (targetSide === 'right' && touchesRight);

    if (!currentTouches) {
      if (touchesRight) targetSide = 'right';
      else if (touchesBottom) targetSide = 'bottom';
      else if (touchesLeft) targetSide = 'left';
      else if (touchesTop) targetSide = 'top';
    }

    const secIdx = targetSide === 'top' || targetSide === 'bottom' ? col : row;
    if (targetSide !== extrudeSide) {
      setExtrudeSide(targetSide);
      setExtrudeSelectedSections([secIdx]);
    } else {
      handleToggleExtrudeSection(secIdx, multi);
    }
  };

  // Subdivide selected Rectangle, Polygon, or Circle into editable child rooms
  const handleSubdivideSelectedShape = (cols = subdivideCols, rowsCount = subdivideRows) => {
    if (!selectedRoom || !activeSheet) return;
    const ppm = activeSheet.pixelsPerMeter > 0 ? activeSheet.pixelsPerMeter : 40;
    const gapVal = parseFloat(subdivideGapInput) || 0;
    const gapPx = Math.max(0, gapVal * (dimUnit === 'ft' ? 0.3048 : 1) * ppm);
    const parentColorIdx = ROOM_PALETTE.indexOf(selectedRoom.color);
    const baseOffset = parentColorIdx >= 0 ? parentColorIdx : rooms.length;
    let created: FloorPlanRoom[] = [];
    let summaryDesc = '';

    if (selectedRoom.shapeType === 'rect') {
      const cells = computeSubdividedRectsWithSplits(
        selectedRoom,
        subdivideColSplits,
        subdivideRowSplits,
        cols,
        rowsCount,
        gapPx
      );
      if (cells.length <= 1) {
        onNotify?.('Choose at least 2 columns or 2 rows to subdivide.');
        return;
      }
      created = cells.map((cell, idx) => ({
        id: `fp_room_sub_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        sheetId: selectedRoom.sheetId,
        floor: selectedRoom.floor,
        roomName: `${selectedRoom.roomName} · ${idx + 1}`,
        shapeType: 'rect',
        color: ROOM_PALETTE[(baseOffset + idx) % ROOM_PALETTE.length],
        rotationDeg: cell.rotationDeg,
        cx: cell.cx,
        cy: cell.cy,
        widthPx: cell.widthPx,
        heightPx: cell.heightPx,
      }));
      summaryDesc = `${created.length} rectangles (${cols}×${rowsCount})`;
    } else if (selectedRoom.shapeType === 'polygon') {
      const cells = computeSubdividedPolygonsWithSplits(
        selectedRoom,
        subdivideColSplits,
        subdivideRowSplits,
        cols,
        rowsCount,
        gapPx
      );
      if (cells.length <= 1) {
        onNotify?.('Increase columns/rows (at least 2×1 or 1×2) to subdivide polygon.');
        return;
      }
      created = cells.map((cell, idx) => ({
        id: `fp_room_psub_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        sheetId: selectedRoom.sheetId,
        floor: selectedRoom.floor,
        roomName: `${selectedRoom.roomName} · ${idx + 1}`,
        shapeType: 'polygon',
        color: ROOM_PALETTE[(baseOffset + idx) % ROOM_PALETTE.length],
        rotationDeg: cell.rotationDeg,
        cx: cell.cx,
        cy: cell.cy,
        points: cell.points,
      }));
      summaryDesc = `${created.length} polygon zones (${cols}×${rowsCount})`;
    } else if (selectedRoom.shapeType === 'circle') {
      const wedges = computeSubdividedCircleWedges(
        selectedRoom,
        circleSubSectors,
        circleSubRings,
        circleAngleSplitsDeg,
        circleRingSplits,
        gapPx
      );
      if (wedges.length <= 1) {
        onNotify?.('Choose at least 2 sectors or 2 concentric rings to subdivide circle.');
        return;
      }
      created = wedges.map((wedge, idx) => ({
        id: `fp_room_csub_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        sheetId: selectedRoom.sheetId,
        floor: selectedRoom.floor,
        roomName: `${selectedRoom.roomName} · ${idx + 1}`,
        shapeType: 'polygon',
        color: ROOM_PALETTE[(baseOffset + idx) % ROOM_PALETTE.length],
        rotationDeg: wedge.rotationDeg,
        cx: wedge.cx,
        cy: wedge.cy,
        points: wedge.points,
      }));
      summaryDesc = `${created.length} sectors (${circleSubSectors} radial × ${circleSubRings} rings)`;
    }

    if (created.length <= 1) return;
    const targetIdx = rooms.findIndex((r) => r.id === selectedRoom.id);
    setRooms((prev) => {
      const idx = targetIdx >= 0 ? targetIdx : prev.length;
      return [...prev.slice(0, idx), ...created, ...prev.slice(idx + 1)];
    });
    setSelectedRoomIds([created[0].id]);
    setHoveredRoomId(created[0].id);
    setRectToolPanel('none');
    onNotify?.(`Subdivided "${selectedRoom.roomName}" into ${summaryDesc}.`);
  };

  // Alias preserved for rectangle quick-split calls
  const handleSubdivideRect = handleSubdivideSelectedShape;

  // Extrude selected Rectangle face, wing bay, OR selected subdivided section(s)
  const applyRectExtrusionPx = (
    room: FloorPlanRoom,
    side: RectSide,
    depthPx: number,
    profile: ActiveExtrudeProfile,
    spanPct: number,
    selectedSections = extrudeSelectedSections
  ) => {
    const res =
      profile === 'section'
        ? computeRectSectionExtrusion(
            room,
            side,
            depthPx,
            side === 'top' || side === 'bottom' ? subdivideCols : subdivideRows,
            side === 'top' || side === 'bottom' ? subdivideColSplits : subdivideRowSplits,
            selectedSections
          )
        : computeRectExtrusion(room, side, depthPx, profile, spanPct);
    if (!res) return;

    const preservedGridSub = {
      cols: subdivideCols,
      rows: subdivideRows,
      colSplits: normalizeSplits(subdivideColSplits, subdivideCols, 0.05),
      rowSplits: normalizeSplits(subdivideRowSplits, subdivideRows, 0.05),
    };

    if (res.shapeType === 'rect') {
      handleUpdateRoom(room.id, {
        cx: res.cx,
        cy: res.cy,
        widthPx: res.widthPx,
        heightPx: res.heightPx,
        rotationDeg: res.rotationDeg,
        subdivision: preservedGridSub,
      });
    } else {
      // Pick the longest extruded edge along the extruded side direction so edge section sliders also remain editable
      const pts = res.points;
      const n = pts.length;
      let sArea = 0;
      for (let i = 0; i < n; i++) {
        const p1 = pts[i];
        const p2 = pts[(i + 1) % n];
        sArea += p1.x * p2.y - p2.x * p1.y;
      }
      const areaSign = sArea >= 0 ? 1 : -1;
      const targetNx = side === 'right' ? 1 : side === 'left' ? -1 : 0;
      const targetNy = side === 'bottom' ? 1 : side === 'top' ? -1 : 0;
      let bestEdgeIdx = 0;
      let bestScore = -Infinity;
      for (let i = 0; i < n; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % n];
        const ex = b.x - a.x;
        const ey = b.y - a.y;
        const eLen = Math.hypot(ex, ey) || 1;
        const lnx = (ey / eLen) * areaSign;
        const lny = (-ex / eLen) * areaSign;
        const dot = lnx * targetNx + lny * targetNy;
        if (dot > 0.7) {
          const score = dot * 1000 + eLen;
          if (score > bestScore) {
            bestScore = score;
            bestEdgeIdx = i;
          }
        }
      }
      const sideSecCount = Math.max(
        2,
        Math.min(8, side === 'top' || side === 'bottom' ? subdivideCols : subdivideRows)
      );
      const nextEdgeSplits = Array.from(
        { length: Math.max(0, sideSecCount - 1) },
        (_, i) => (i + 1) / sideSecCount
      );
      setPolyExtrudeEdgeIdx(bestEdgeIdx);
      setPolyExtrudeSectionCount(sideSecCount);
      setPolyExtrudeSplits(nextEdgeSplits);
      setPolyExtrudeSelectedSections([0]);

      handleUpdateRoom(room.id, {
        shapeType: 'polygon',
        cx: res.cx,
        cy: res.cy,
        points: res.points,
        rotationDeg: res.rotationDeg,
        widthPx: undefined,
        heightPx: undefined,
        subdivision: preservedGridSub,
        polySubdivision: {
          edgeIdx: bestEdgeIdx,
          sectionCount: sideSecCount,
          splits: nextEdgeSplits,
        },
      });
    }
    const ppm = activeSheet?.pixelsPerMeter || 40;
    const distM = (depthPx / ppm).toFixed(2);
    const label =
      profile === 'full'
        ? 'face'
        : profile === 'section'
        ? `section ${selectedSections.map((i) => i + 1).join('+')}`
        : `${profile} wing`;
    onNotify?.(`Extruded ${side} ${label} by ${distM} m (subdivision sliders preserved).`);
  };

  const applyPolygonExtrusionPx = (
    room: FloorPlanRoom,
    edgeIndex: number,
    depthPx: number,
    sectionCount = polyExtrudeSectionCount,
    splits = polyExtrudeSplits,
    selectedSections = polyExtrudeSelectedSections
  ) => {
    const res = computePolygonEdgeExtrusion(
      room,
      edgeIndex,
      depthPx,
      sectionCount,
      splits,
      selectedSections
    );
    if (!res || res.shapeType !== 'polygon') return;
    const nNext = res.points.length;
    const safeEdgeIdx = nNext > 0 ? ((edgeIndex % nNext) + nNext) % nNext : 0;
    const normPoly = normalizeSplits(splits, sectionCount, 0.05);
    const preservedGridSub = room.subdivision || {
      cols: subdivideCols,
      rows: subdivideRows,
      colSplits: normalizeSplits(subdivideColSplits, subdivideCols, 0.05),
      rowSplits: normalizeSplits(subdivideRowSplits, subdivideRows, 0.05),
    };
    setPolyExtrudeEdgeIdx(safeEdgeIdx);
    handleUpdateRoom(room.id, {
      cx: res.cx,
      cy: res.cy,
      points: res.points,
      rotationDeg: res.rotationDeg,
      subdivision: preservedGridSub,
      polySubdivision: {
        edgeIdx: safeEdgeIdx,
        sectionCount,
        splits: normPoly,
      },
    });
    const ppm = activeSheet?.pixelsPerMeter || 40;
    const distM = (depthPx / ppm).toFixed(2);
    onNotify?.(
      `Extruded edge E${edgeIndex + 1} (${selectedSections.map((i) => `S${i + 1}`).join('+')}) by ${distM} m.`
    );
  };

  const handleApplyNumericExtrude = () => {
    if (!selectedRoom || !activeSheet) return;
    const val = parseFloat(extrudeDepthInput);
    if (isNaN(val) || Math.abs(val) < 0.01) {
      onNotify?.('Enter a non-zero extrusion depth.');
      return;
    }
    const ppm = activeSheet.pixelsPerMeter > 0 ? activeSheet.pixelsPerMeter : 40;
    const depthPx = val * (dimUnit === 'ft' ? 0.3048 : 1) * ppm;
    if (selectedRoom.shapeType === 'rect') {
      applyRectExtrusionPx(
        selectedRoom,
        extrudeSide,
        depthPx,
        extrudeProfile,
        extrudeSpanPct,
        extrudeSelectedSections
      );
    } else if (selectedRoom.shapeType === 'polygon') {
      applyPolygonExtrusionPx(
        selectedRoom,
        polyExtrudeEdgeIdx,
        depthPx,
        polyExtrudeSectionCount,
        polyExtrudeSplits,
        polyExtrudeSelectedSections
      );
    }
  };

  // Extract Room Name & Printed Dimensions for a specific drawn overlay shape
  const handleExtractRoomLabel = async (room: FloorPlanRoom, forceVision = false) => {
    if (!activeSheet) return;

    // Step 1: Check embedded PDF text inside the shape first (instant, zero cost)
    if (!forceVision && activeSheet.extractedTexts && activeSheet.extractedTexts.length > 0) {
      const pdfExtracted = extractLabelFromPdfTexts(room, activeSheet.extractedTexts);
      if (pdfExtracted && (pdfExtracted.roomName || pdfExtracted.printedDimensions)) {
        handleUpdateRoom(room.id, {
          roomName: pdfExtracted.roomName || room.roomName,
          printedDimText: pdfExtracted.printedDimensions || room.printedDimText,
        });
        onNotify?.(
          `Extracted from PDF: "${pdfExtracted.roomName || room.roomName}"${
            pdfExtracted.printedDimensions ? ` (${pdfExtracted.printedDimensions})` : ''
          }`
        );
        return;
      }
    }

    // Step 2: Crop room image and call Vision text extractor endpoint
    setExtractingRoomId(room.id);
    try {
      const cropped = await cropRoomImageDataUrl(activeSheet, room);
      if (!cropped) return;

      const resp = await fetch('/api/floor-plan/extract-room', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ croppedImageDataUrl: cropped }),
      });
      const data = await safeReadJson(resp);

      let extractedName = resp.ok ? String(data.roomName || '').trim() : '';
      let extractedDim = resp.ok ? String(data.printedDimensions || '').trim() : '';

      if (!resp.ok) {
        // Fallback 1: check embedded/cached text items inside room bounds
        if (activeSheet.extractedTexts?.length) {
          const pdfHit = extractLabelFromPdfTexts(room, activeSheet.extractedTexts);
          if (pdfHit) {
            extractedName = pdfHit.roomName;
            extractedDim = pdfHit.printedDimensions;
          }
        }
        // Fallback 2: run local OCR on the cropped room box
        if (!extractedName && !extractedDim) {
          try {
            const ocr = await runLocalOcrRoomCrop(cropped);
            extractedName = ocr.roomName;
            extractedDim = ocr.printedDimensions;
          } catch {
            // ignore OCR failure and report original error if forceVision
          }
        }
      }

      if (extractedName || extractedDim) {
        handleUpdateRoom(room.id, {
          roomName: extractedName || room.roomName,
          printedDimText: extractedDim || room.printedDimText,
        });
        onNotify?.(
          `Extracted room text: "${extractedName || room.roomName}"${
            extractedDim ? ` (${extractedDim})` : ''
          }`
        );
      } else if (!resp.ok && forceVision) {
        setUploadError(String(data?.error || 'Could not extract room label.'));
      } else if (forceVision) {
        onNotify?.('No readable room label text found inside that overlay.');
      }
    } catch (err) {
      if (forceVision) {
        setUploadError(
          err instanceof Error ? err.message : 'Room text extraction failed.'
        );
      }
    } finally {
      setExtractingRoomId(null);
    }
  };

  // Create a room overlay (and auto-extract room label if enabled)
  const addMappedRoom = (
    partial: Omit<FloorPlanRoom, 'id' | 'sheetId' | 'floor' | 'roomName' | 'color'>
  ) => {
    if (!activeSheet) return;
    const nextNum = rooms.length + 1;
    const color = ROOM_PALETTE[(nextNum - 1) % ROOM_PALETTE.length];
    const newRoom: FloorPlanRoom = {
      id: `fp_room_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sheetId: activeSheet.id,
      floor: activeFloor,
      roomName: `Room ${nextNum}`,
      color,
      ...partial,
    };

    // Instant synchronous check on embedded PDF text so initial name populates immediately
    if (autoExtractOnDraw && activeSheet.extractedTexts?.length) {
      const hit = extractLabelFromPdfTexts(newRoom, activeSheet.extractedTexts);
      if (hit) {
        if (hit.roomName) newRoom.roomName = hit.roomName;
        if (hit.printedDimensions) newRoom.printedDimText = hit.printedDimensions;
      }
    }

    setRooms((prev) => [...prev, newRoom]);
    setSelectedRoomIds([newRoom.id]);
    setHoveredRoomId(newRoom.id);

    // If auto-extract is enabled and no embedded PDF text matched inside this shape, try Vision crop async
    if (
      autoExtractOnDraw &&
      (!activeSheet.extractedTexts?.length || newRoom.roomName === `Room ${nextNum}`)
    ) {
      void handleExtractRoomLabel(newRoom, false);
    }
  };

  const finalizePolygon = (pts: FloorPlanPoint[]) => {
    if (pts.length < 3) return;
    const centroid = computePolygonCentroid(pts);
    addMappedRoom({
      shapeType: 'polygon',
      rotationDeg: 0,
      cx: centroid.x,
      cy: centroid.y,
      points: pts,
    });
    setPolyPoints([]);
  };

  // Apply text-layer / OCR room clusters onto the active sheet
  const applyTextClustersAsRooms = (
    clusters: ReturnType<typeof detectRoomsFromPdfTextLayer>,
    sourceLabel: string
  ) => {
    if (!activeSheet || clusters.length === 0) return;
    const ppm = activeSheet.pixelsPerMeter > 0 ? activeSheet.pixelsPerMeter : 40;
    const created: FloorPlanRoom[] = clusters.map((c, idx) => {
      const wPx = c.widthMeters > 0 ? c.widthMeters * ppm : 140;
      const hPx = c.lengthMeters > 0 ? c.lengthMeters * ppm : 110;
      return {
        id: `fp_room_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        sheetId: activeSheet.id,
        floor: activeFloor,
        roomName: c.roomName,
        printedDimText: c.printedDimensions || undefined,
        shapeType: 'rect',
        color: ROOM_PALETTE[(rooms.length + idx) % ROOM_PALETTE.length],
        rotationDeg: 0,
        cx: c.cx,
        cy: c.cy,
        widthPx: wPx,
        heightPx: hPx,
      };
    });

    setRooms((prev) => [...prev, ...created]);
    setSelectedRoomIds([created[0].id]);
    setActiveTool('select');
    onNotify?.(
      `Extracted ${created.length} room labels & dimensions via ${sourceLabel}. Drag boxes to align walls.`
    );
  };

  // Auto-Read FULL Floor Plan Labels & Dimensions (Vision AI + CAD PDF Text + Local OCR Fallback)
  const handleAutoReadFloorPlan = async (mode: 'vision' | 'pdf' | 'ocr' = 'vision') => {
    if (!activeSheet) return;
    setUploadError(null);
    setAutoReadLoading(true);
    setDetectedPrintScaleSuggestion(null);

    try {
      if (mode === 'pdf' && activeSheet.extractedTexts?.length) {
        const clusters = detectRoomsFromPdfTextLayer(
          activeSheet.extractedTexts,
          activeSheet.width,
          activeSheet.height
        );
        if (clusters.length === 0) {
          onNotify?.('No standard room text clusters detected in PDF text layer.');
          return;
        }
        applyTextClustersAsRooms(clusters, 'PDF text layer');
        return;
      }

      if (mode === 'ocr') {
        const ocrTokens = await runLocalOcrFloorPlanScan(activeSheet);
        if (ocrTokens.length > 0) {
          updateActiveSheet({ extractedTexts: ocrTokens });
        }
        const clusters = detectRoomsFromPdfTextLayer(
          ocrTokens,
          activeSheet.width,
          activeSheet.height
        );
        if (clusters.length === 0) {
          onNotify?.(
            ocrTokens.length > 0
              ? 'OCR read text on the sheet, but no standard room label/dimension pairs matched. Draw a shape with Auto Name On to extract text per room.'
              : 'Local OCR did not detect readable room text on this image.'
          );
          return;
        }
        applyTextClustersAsRooms(clusters, 'Local OCR');
        return;
      }

      const visionImageUrl = await prepareSheetImageForVision(activeSheet);
      const resp = await fetch('/api/floor-plan/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageDataUrl: visionImageUrl,
          sheetName: activeSheet.name,
        }),
      });

      const data = await safeReadJson(resp);
      if (!resp.ok) {
        // Fallback 1: CAD PDF embedded text layer
        if (activeSheet.extractedTexts && activeSheet.extractedTexts.length > 0) {
          const clusters = detectRoomsFromPdfTextLayer(
            activeSheet.extractedTexts,
            activeSheet.width,
            activeSheet.height
          );
          if (clusters.length > 0) {
            applyTextClustersAsRooms(clusters, 'PDF text fallback (Vision AI busy)');
            return;
          }
        }
        // Fallback 2: Local client-side OCR scan for raster PNG/JPG or scanned PDFs
        try {
          const ocrTokens = await runLocalOcrFloorPlanScan(activeSheet);
          if (ocrTokens.length > 0) {
            updateActiveSheet({ extractedTexts: ocrTokens });
            const clusters = detectRoomsFromPdfTextLayer(
              ocrTokens,
              activeSheet.width,
              activeSheet.height
            );
            if (clusters.length > 0) {
              applyTextClustersAsRooms(clusters, 'Local OCR fallback (Vision AI busy)');
              return;
            }
          }
        } catch {
          // fall through to show Vision error message
        }
        setUploadError(String(data?.error || 'Auto-read failed.'));
        return;
      }

      const detectedList = Array.isArray(data.rooms)
        ? (data.rooms as Record<string, unknown>[])
        : [];
      if (detectedList.length === 0) {
        if (activeSheet.extractedTexts && activeSheet.extractedTexts.length > 0) {
          const clusters = detectRoomsFromPdfTextLayer(
            activeSheet.extractedTexts,
            activeSheet.width,
            activeSheet.height
          );
          if (clusters.length > 0) {
            applyTextClustersAsRooms(clusters, 'PDF text layer');
            return;
          }
        }
        onNotify?.('No labeled rooms detected on this sheet.');
        return;
      }

      // Compute auto-scale candidate from boxes that also have printed dimensions
      const ppmSamples: number[] = [];
      for (const d of detectedList) {
        if (!Array.isArray(d.box2d) || d.box2d.length < 4) continue;
        const [ymin, xmin, ymax, xmax] = d.box2d.map(Number);
        const bwPx = (Math.abs(xmax - xmin) / 1000) * activeSheet.width;
        const bhPx = (Math.abs(ymax - ymin) / 1000) * activeSheet.height;
        let wM = Number(d.widthMeters) || 0;
        let lM = Number(d.lengthMeters) || 0;
        if ((wM <= 0 || lM <= 0) && d.printedDimensions) {
          const parsedDim = parseDimensionPair(String(d.printedDimensions));
          if (parsedDim) {
            wM = parsedDim.widthMeters;
            lM = parsedDim.lengthMeters;
          }
        }
        if (bwPx > 15 && bhPx > 15 && wM > 0.5 && lM > 0.5) {
          const ratio1 = bwPx / wM;
          const ratio2 = bhPx / lM;
          const alt1 = bwPx / lM;
          const alt2 = bhPx / wM;
          const errDirect = Math.abs(ratio1 - ratio2);
          const errSwapped = Math.abs(alt1 - alt2);
          ppmSamples.push(
            errDirect <= errSwapped ? (ratio1 + ratio2) / 2 : (alt1 + alt2) / 2
          );
        }
      }

      let effectivePpm = activeSheet.pixelsPerMeter;
      if (ppmSamples.length > 0) {
        ppmSamples.sort((a, b) => a - b);
        const medianPpm = Number(ppmSamples[Math.floor(ppmSamples.length / 2)].toFixed(2));
        if (!activeSheet.isCalibrated && medianPpm > 3) {
          effectivePpm = medianPpm;
          updateActiveSheet({ pixelsPerMeter: medianPpm, isCalibrated: true });
        } else if (medianPpm > 3) {
          setDetectedPrintScaleSuggestion({
            ppm: medianPpm,
            sampleCount: ppmSamples.length,
          });
        }
      }

      const createdRooms: FloorPlanRoom[] = [];
      detectedList.forEach((d, idx) => {
        const box = Array.isArray(d.box2d) && d.box2d.length === 4 ? d.box2d.map(Number) : null;
        if (!box) return;
        const [ymin, xmin, ymax, xmax] = box;
        const rawX1 = (Math.max(0, Math.min(1000, xmin)) / 1000) * activeSheet.width;
        const rawX2 = (Math.max(0, Math.min(1000, xmax)) / 1000) * activeSheet.width;
        const rawY1 = (Math.max(0, Math.min(1000, ymin)) / 1000) * activeSheet.height;
        const rawY2 = (Math.max(0, Math.min(1000, ymax)) / 1000) * activeSheet.height;
        const x1 = Math.min(rawX1, rawX2);
        const x2 = Math.max(rawX1, rawX2);
        const y1 = Math.min(rawY1, rawY2);
        const y2 = Math.max(rawY1, rawY2);
        const wPx = Math.max(18, x2 - x1);
        const hPx = Math.max(18, y2 - y1);
        const cx = (x1 + x2) / 2;
        const cy = (y1 + y2) / 2;

        const hint = String(d.shapeHint || '').toLowerCase();
        const isCircle = hint === 'circle';
        let roomName = String(d.roomName || '').trim() || `Room ${rooms.length + idx + 1}`;
        let printedDimText = String(d.printedDimensions || '').trim() || undefined;
        const color = ROOM_PALETTE[(rooms.length + idx) % ROOM_PALETTE.length];

        const draftRoom: FloorPlanRoom = isCircle
          ? {
              id: `fp_room_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
              sheetId: activeSheet.id,
              floor: activeFloor,
              roomName,
              printedDimText,
              shapeType: 'circle',
              color,
              rotationDeg: 0,
              cx,
              cy,
              radiusPx: Math.min(wPx, hPx) / 2,
            }
          : {
              id: `fp_room_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
              sheetId: activeSheet.id,
              floor: activeFloor,
              roomName,
              printedDimText,
              shapeType: 'rect',
              color,
              rotationDeg: 0,
              cx,
              cy,
              widthPx: wPx,
              heightPx: hPx,
            };

        // Cross-enrich from embedded PDF CAD text if available inside that room bounds
        if (activeSheet.extractedTexts?.length) {
          const pdfHit = extractLabelFromPdfTexts(draftRoom, activeSheet.extractedTexts);
          if (pdfHit) {
            if (!printedDimText && pdfHit.printedDimensions) {
              printedDimText = pdfHit.printedDimensions;
              draftRoom.printedDimText = printedDimText;
            }
            if (roomName.startsWith('Room ') && pdfHit.roomName) {
              roomName = pdfHit.roomName;
              draftRoom.roomName = roomName;
            }
          }
        }

        createdRooms.push(draftRoom);
      });

      if (createdRooms.length > 0) {
        setRooms((prev) => [...prev, ...createdRooms]);
        setSelectedRoomIds([createdRooms[0].id]);
        setActiveTool('select');
        onNotify?.(
          `Auto-mapped ${createdRooms.length} rooms with labels & dimensions (Scale: ${effectivePpm.toFixed(1)} px/m).`
        );
      }
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Auto-read room labels & dimensions failed.'
      );
    } finally {
      setAutoReadLoading(false);
    }
  };

  // Manual Geometry & Edge Typing Handlers
  const unitFactorToMeters = dimUnit === 'ft' ? 0.3048 : 1;

  const applyTypedRectSize = (nextWStr: string, nextLStr: string) => {
    if (!selectedRoom || selectedRoom.shapeType !== 'rect' || !activeSheet) return;
    const ppm = activeSheet.pixelsPerMeter > 0 ? activeSheet.pixelsPerMeter : 40;
    const wVal = parseFloat(nextWStr);
    const lVal = parseFloat(nextLStr);
    const patch: Partial<FloorPlanRoom> = {};
    if (!isNaN(wVal) && wVal > 0) {
      patch.widthPx = Math.max(8, wVal * unitFactorToMeters * ppm);
    }
    if (!isNaN(lVal) && lVal > 0) {
      patch.heightPx = Math.max(8, lVal * unitFactorToMeters * ppm);
    }
    if (Object.keys(patch).length > 0) {
      handleUpdateRoom(selectedRoom.id, patch);
    }
  };

  const applyTypedPolygonResize = (targetWStr: string, targetLStr: string, changedAxis: 'w' | 'l') => {
    if (!selectedRoom || selectedRoom.shapeType !== 'polygon' || !selectedRoom.points || !activeSheet) return;
    const ppm = activeSheet.pixelsPerMeter > 0 ? activeSheet.pixelsPerMeter : 40;
    const curMetrics = computeRoomMetrics(selectedRoom, ppm);
    if (curMetrics.widthM <= 0 || curMetrics.lengthM <= 0) return;

    const wVal = parseFloat(targetWStr) * unitFactorToMeters;
    const lVal = parseFloat(targetLStr) * unitFactorToMeters;

    let sx = !isNaN(wVal) && wVal > 0 ? wVal / curMetrics.widthM : 1;
    let sy = !isNaN(lVal) && lVal > 0 ? lVal / curMetrics.lengthM : 1;

    if (lockAspect) {
      if (changedAxis === 'w' && !isNaN(wVal) && wVal > 0) sy = sx;
      if (changedAxis === 'l' && !isNaN(lVal) && lVal > 0) sx = sy;
    }

    const nextPts = selectedRoom.points.map((p) => ({
      x: selectedRoom.cx + (p.x - selectedRoom.cx) * sx,
      y: selectedRoom.cy + (p.y - selectedRoom.cy) * sy,
    }));
    const nextCentroid = computePolygonCentroid(nextPts);
    handleUpdateRoom(selectedRoom.id, {
      points: nextPts,
      cx: nextCentroid.x,
      cy: nextCentroid.y,
    });
  };

  const applyTypedScalePct = () => {
    if (!selectedRoom) return;
    const pct = parseFloat(typedScalePct);
    if (isNaN(pct) || pct <= 0) return;
    const factor = pct / 100;

    if (selectedRoom.shapeType === 'rect') {
      handleUpdateRoom(selectedRoom.id, {
        widthPx: Math.max(8, (selectedRoom.widthPx || 20) * factor),
        heightPx: Math.max(8, (selectedRoom.heightPx || 20) * factor),
      });
    } else if (selectedRoom.shapeType === 'circle') {
      handleUpdateRoom(selectedRoom.id, {
        radiusPx: Math.max(6, (selectedRoom.radiusPx || 20) * factor),
      });
    } else if (selectedRoom.shapeType === 'polygon' && selectedRoom.points) {
      const nextPts = selectedRoom.points.map((p) => ({
        x: selectedRoom.cx + (p.x - selectedRoom.cx) * factor,
        y: selectedRoom.cy + (p.y - selectedRoom.cy) * factor,
      }));
      handleUpdateRoom(selectedRoom.id, { points: nextPts });
    }
    setTypedScalePct('100');
  };

  const applyTypedCircleSize = (diaStr: string) => {
    if (!selectedRoom || selectedRoom.shapeType !== 'circle' || !activeSheet) return;
    const ppm = activeSheet.pixelsPerMeter > 0 ? activeSheet.pixelsPerMeter : 40;
    const dVal = parseFloat(diaStr);
    if (!isNaN(dVal) && dVal > 0) {
      handleUpdateRoom(selectedRoom.id, {
        radiusPx: Math.max(6, ((dVal * unitFactorToMeters) / 2) * ppm),
      });
    }
  };

  // Manual edge length typing for individual Polygon edge Ei (moves end vertex P_{toIdx} along edge direction)
  const applyPolygonEdgeLength = (edgeIndex: number, rawLengthStr: string) => {
    if (!selectedRoom || selectedRoom.shapeType !== 'polygon' || !selectedRoom.points || !activeSheet) return;
    const val = parseFloat(rawLengthStr);
    if (isNaN(val) || val <= 0) return;
    const ppm = activeSheet.pixelsPerMeter > 0 ? activeSheet.pixelsPerMeter : 40;
    const targetPx = val * unitFactorToMeters * ppm;

    const pts = selectedRoom.points.map((p) => ({ ...p }));
    const fromIdx = edgeIndex;
    const toIdx = (edgeIndex + 1) % pts.length;
    const p1 = pts[fromIdx];
    const p2 = pts[toIdx];
    const curLen = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const ux = curLen > 0.001 ? (p2.x - p1.x) / curLen : 1;
    const uy = curLen > 0.001 ? (p2.y - p1.y) / curLen : 0;

    pts[toIdx] = {
      x: p1.x + ux * targetPx,
      y: p1.y + uy * targetPx,
    };

    const recentered = recenterRotatedPolygonPoints(
      pts,
      { x: selectedRoom.cx, y: selectedRoom.cy },
      selectedRoom.rotationDeg
    );
    handleUpdateRoom(selectedRoom.id, {
      points: recentered.points,
      cx: recentered.cx,
      cy: recentered.cy,
    });
  };

  // Extend live polygon draft along cursor direction by typed edge length
  const addPolygonPointByTypedLength = () => {
    if (!activeSheet || polyPoints.length === 0) return;
    const val = parseFloat(nextPolyEdgeLen);
    if (isNaN(val) || val <= 0) return;
    const ppm = activeSheet.pixelsPerMeter > 0 ? activeSheet.pixelsPerMeter : 40;
    const lenPx = val * unitFactorToMeters * ppm;
    const last = polyPoints[polyPoints.length - 1];
    const refPt = cursorImgPt || { x: last.x + 100, y: last.y };
    const dx = refPt.x - last.x;
    const dy = refPt.y - last.y;
    const d = Math.hypot(dx, dy);
    const ux = d > 1 ? dx / d : 1;
    const uy = d > 1 ? dy / d : 0;
    setPolyPoints((prev) => [...prev, { x: last.x + ux * lenPx, y: last.y + uy * lenPx }]);
    setNextPolyEdgeLen('');
  };

  // Mouse / Pointer handlers on canvas
  const handleViewportMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!activeSheet) return;
    if (e.button === 1 || (e.button === 0 && e.altKey)) {
      e.preventDefault();
      dragSessionRef.current = {
        kind: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPan: { ...pan },
        startImgPt: { x: 0, y: 0 },
      };
      return;
    }

    if (e.button !== 0) return;
    const pt = clientToImagePoint(e.clientX, e.clientY);
    if (!pt) return;

    if (activeTool === 'calibrate') {
      if (calPts.length === 0 || calPts.length >= 2) {
        setCalPts([pt]);
        setCalModalOpen(false);
      } else {
        setCalPts([calPts[0], pt]);
        setCalModalOpen(true);
      }
      return;
    }

    if (activeTool === 'measure') {
      if (measureCompleted) {
        setMeasurePoints([pt]);
        setMeasureClosed(false);
        setMeasureCompleted(false);
        return;
      }
      if (measurePoints.length >= 3) {
        const first = measurePoints[0];
        const dist = Math.hypot(pt.x - first.x, pt.y - first.y);
        if (dist <= 16 / zoom) {
          setMeasureClosed(true);
          setMeasureCompleted(true);
          return;
        }
      }
      setMeasurePoints((prev) => [...prev, pt]);
      return;
    }

    if (activeTool === 'polygon') {
      if (polyPoints.length >= 3) {
        const first = polyPoints[0];
        const dist = Math.hypot(pt.x - first.x, pt.y - first.y);
        if (dist <= 16 / zoom) {
          finalizePolygon(polyPoints);
          return;
        }
      }
      setPolyPoints((prev) => [...prev, pt]);
      return;
    }

    if (activeTool === 'rect') {
      if (e.shiftKey) {
        clickedRoomOnDownRef.current = null;
        dragSessionRef.current = {
          kind: 'marquee-select',
          startClientX: e.clientX,
          startClientY: e.clientY,
          startPan: { ...pan },
          startImgPt: pt,
        };
        setMarqueeBox({ x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y });
        return;
      }
      const hitRoomId = clickedRoomOnDownRef.current;
      clickedRoomOnDownRef.current = null;
      if (!hitRoomId) {
        setSelectedRoomIds([]);
      }
      dragSessionRef.current = {
        kind: 'draw-rect',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPan: { ...pan },
        startImgPt: pt,
        pendingSelectRoomId: hitRoomId || undefined,
      };
      setRectDraft({
        cx: pt.x,
        cy: pt.y,
        widthPx: 0,
        heightPx: 0,
        rotationDeg: normalizeDeg(-activeSheet.canvasRotationDeg),
      });
      return;
    }

    if (activeTool === 'circle') {
      if (e.shiftKey) {
        clickedRoomOnDownRef.current = null;
        dragSessionRef.current = {
          kind: 'marquee-select',
          startClientX: e.clientX,
          startClientY: e.clientY,
          startPan: { ...pan },
          startImgPt: pt,
        };
        setMarqueeBox({ x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y });
        return;
      }
      const hitRoomId = clickedRoomOnDownRef.current;
      clickedRoomOnDownRef.current = null;
      if (!hitRoomId) {
        setSelectedRoomIds([]);
      }
      dragSessionRef.current = {
        kind: 'draw-circle',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPan: { ...pan },
        startImgPt: pt,
        pendingSelectRoomId: hitRoomId || undefined,
      };
      setCircleDraft({ cx: pt.x, cy: pt.y, radiusPx: 0 });
      return;
    }

    if (activeTool === 'select') {
      if (e.shiftKey) {
        dragSessionRef.current = {
          kind: 'marquee-select',
          startClientX: e.clientX,
          startClientY: e.clientY,
          startPan: { ...pan },
          startImgPt: pt,
        };
        setMarqueeBox({ x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y });
        return;
      }
      setSelectedRoomIds([]);
      dragSessionRef.current = {
        kind: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPan: { ...pan },
        startImgPt: pt,
      };
    }
  };

  const handleViewportDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (activeTool === 'polygon' && polyPoints.length >= 3) {
      e.preventDefault();
      finalizePolygon(polyPoints);
    } else if (activeTool === 'measure' && measurePoints.length >= 2) {
      e.preventDefault();
      setMeasureCompleted(true);
    }
  };

  const handleShapeMouseDown = (
    e: React.MouseEvent,
    room: FloorPlanRoom,
    kind:
      | 'move-room'
      | 'rotate-room'
      | 'resize-rect-corner'
      | 'resize-rect-edge'
      | 'extrude-rect-edge'
      | 'extrude-poly-edge'
      | 'slide-subdivide-col'
      | 'slide-subdivide-row'
      | 'slide-poly-edge-split'
      | 'slide-circle-angle'
      | 'slide-circle-ring'
      | 'resize-circle'
      | 'move-poly-vertex',
    handleIndex?: number,
    side?: RectSide,
    polyEdgeIndex?: number
  ) => {
    if (e.button !== 0 || e.altKey) return;

    // Shift+Click on any shape toggles multi-selection (works in select, rect, circle)
    if (
      kind === 'move-room' &&
      e.shiftKey &&
      activeTool !== 'polygon' &&
      activeTool !== 'calibrate' &&
      activeTool !== 'measure'
    ) {
      e.stopPropagation();
      toggleRoomSelection(room.id, true);
      return;
    }

    // Allow clicking existing shapes in rect/circle tools to select them if user doesn't drag-draw
    if (activeTool !== 'select' && kind === 'move-room') {
      if (activeTool === 'rect' || activeTool === 'circle') {
        clickedRoomOnDownRef.current = room.id;
      }
      return;
    }
    e.stopPropagation();
    const pt = clientToImagePoint(e.clientX, e.clientY);
    if (!pt) return;

    // If dragging one of multiple already-selected shapes, keep the multi-selection intact and move all together
    const alreadyMulti =
      kind === 'move-room' && selectedRoomIds.length > 1 && selectedRoomIds.includes(room.id);
    if (!alreadyMulti) {
      setSelectedRoomIds([room.id]);
    }
    if (kind === 'extrude-rect-edge' && side) {
      if (extrudeProfile === 'section' && handleIndex !== undefined) {
        if (e.shiftKey && extrudeSide === side) {
          handleToggleExtrudeSection(handleIndex, true);
        } else {
          setExtrudeSide(side);
          setExtrudeSelectedSections([handleIndex]);
        }
      } else {
        setExtrudeSide(side);
      }
      setExtrudeDragPreview({ side, depthPx: 0 });
    }
    if (kind === 'extrude-poly-edge' && polyEdgeIndex !== undefined) {
      if (handleIndex !== undefined) {
        if (e.shiftKey && polyExtrudeEdgeIdx === polyEdgeIndex) {
          setPolyExtrudeSelectedSections((prev) =>
            prev.includes(handleIndex)
              ? prev.length > 1
                ? prev.filter((i) => i !== handleIndex)
                : prev
              : [...prev, handleIndex].sort((a, b) => a - b)
          );
        } else {
          setPolyExtrudeEdgeIdx(polyEdgeIndex);
          setPolyExtrudeSelectedSections([handleIndex]);
        }
      } else {
        setPolyExtrudeEdgeIdx(polyEdgeIndex);
      }
      setExtrudeDragPreview({ polyEdgeIndex, depthPx: 0 });
    }

    // Detect abutting subdivided rectangle neighbors sharing this edge when Sync Shared Edges is active
    let sharedEdgeNeighbors:
      | { room: FloorPlanRoom; edge: 'left' | 'right' | 'top' | 'bottom' }[]
      | undefined;
    if (
      kind === 'resize-rect-edge' &&
      syncSharedEdges &&
      room.shapeType === 'rect' &&
      handleIndex !== undefined &&
      activeSheet
    ) {
      const hw = (room.widthPx || 40) / 2;
      const hh = (room.heightPx || 40) / 2;
      const rad = (-room.rotationDeg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const edgeNames: ('top' | 'right' | 'bottom' | 'left')[] = ['top', 'right', 'bottom', 'left'];
      const oppEdgeMap: Record<'top' | 'right' | 'bottom' | 'left', 'top' | 'right' | 'bottom' | 'left'> = {
        top: 'bottom',
        bottom: 'top',
        left: 'right',
        right: 'left',
      };
      const targetEdge = edgeNames[handleIndex] || 'right';
      const expectedOpp = oppEdgeMap[targetEdge];
      const tol = 4;

      const found: { room: FloorPlanRoom; edge: 'left' | 'right' | 'top' | 'bottom' }[] = [];
      for (const other of rooms) {
        if (other.id === room.id || other.sheetId !== room.sheetId || other.shapeType !== 'rect') continue;
        const rotDiff = Math.abs(normalizeDeg(other.rotationDeg - room.rotationDeg));
        if (rotDiff > 1 && rotDiff < 359) continue;
        const dx = other.cx - room.cx;
        const dy = other.cy - room.cy;
        const olx = dx * cos - dy * sin;
        const oly = dx * sin + dy * cos;
        const ohw = (other.widthPx || 40) / 2;
        const ohh = (other.heightPx || 40) / 2;

        if (targetEdge === 'right' || targetEdge === 'left') {
          const yOverlap = Math.min(hh, oly + ohh) - Math.max(-hh, oly - ohh);
          if (yOverlap < 8) continue;
          const dist =
            targetEdge === 'right'
              ? Math.abs(hw - (olx - ohw))
              : Math.abs(-hw - (olx + ohw));
          if (dist <= tol) {
            found.push({ room: { ...other }, edge: expectedOpp });
          }
        } else {
          const xOverlap = Math.min(hw, olx + ohw) - Math.max(-hw, olx - ohw);
          if (xOverlap < 8) continue;
          const dist =
            targetEdge === 'bottom'
              ? Math.abs(hh - (oly - ohh))
              : Math.abs(-hh - (oly + ohh));
          if (dist <= tol) {
            found.push({ room: { ...other }, edge: expectedOpp });
          }
        }
      }
      if (found.length > 0) {
        sharedEdgeNeighbors = found;
      }
    }

    dragSessionRef.current = {
      kind,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPan: { ...pan },
      startImgPt: pt,
      roomSnapshot: {
        ...room,
        points: room.points ? room.points.map((p) => ({ ...p })) : undefined,
      },
      multiRoomSnapshots: alreadyMulti
        ? rooms
            .filter((r) => selectedRoomIds.includes(r.id))
            .map((r) => ({ ...r, points: r.points ? r.points.map((p) => ({ ...p })) : undefined }))
        : undefined,
      sharedEdgeNeighbors,
      handleIndex,
      extrudeSide: side,
      polyEdgeIndex,
    };
  };

  const handleViewportMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const pt = clientToImagePoint(e.clientX, e.clientY);
    if (pt) setCursorImgPt(pt);

    const session = dragSessionRef.current;
    if (!session || !activeSheet) return;

    if (session.kind === 'pan') {
      setPan({
        x: session.startPan.x + (e.clientX - session.startClientX),
        y: session.startPan.y + (e.clientY - session.startClientY),
      });
      return;
    }

    if (!pt) return;

    if (session.kind === 'marquee-select') {
      setMarqueeBox({
        x1: session.startImgPt.x,
        y1: session.startImgPt.y,
        x2: pt.x,
        y2: pt.y,
      });
      return;
    }

    if (session.kind === 'draw-rect') {
      const rot = normalizeDeg(-activeSheet.canvasRotationDeg);
      const rad = (-rot * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const dx = pt.x - session.startImgPt.x;
      const dy = pt.y - session.startImgPt.y;
      const localW = dx * cos - dy * sin;
      const localH = dx * sin + dy * cos;

      setRectDraft({
        cx: (session.startImgPt.x + pt.x) / 2,
        cy: (session.startImgPt.y + pt.y) / 2,
        widthPx: Math.abs(localW),
        heightPx: Math.abs(localH),
        rotationDeg: rot,
      });
      return;
    }

    if (session.kind === 'draw-circle') {
      const r = Math.hypot(pt.x - session.startImgPt.x, pt.y - session.startImgPt.y);
      setCircleDraft({
        cx: session.startImgPt.x,
        cy: session.startImgPt.y,
        radiusPx: r,
      });
      return;
    }

    const snap = session.roomSnapshot;
    if (!snap) return;

    if (session.kind === 'slide-subdivide-col' && session.handleIndex !== undefined) {
      let rawFrac = 0.5;
      let spanW = 40;
      if (snap.shapeType === 'polygon' && snap.points && snap.points.length >= 3) {
        const localPt = rotatePointAround(pt, { x: snap.cx, y: snap.cy }, -snap.rotationDeg);
        const box = getWorldPolygonBoundingBox(snap.points);
        spanW = Math.max(12, box.maxX - box.minX);
        rawFrac = (localPt.x - box.minX) / spanW;
      } else {
        spanW = snap.widthPx || 40;
        const rad = (-snap.rotationDeg * Math.PI) / 180;
        const dx = pt.x - snap.cx;
        const dy = pt.y - snap.cy;
        const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
        rawFrac = (lx + spanW / 2) / spanW;
      }
      const minSpan = Math.min(0.08, Math.max(0.03, 10 / Math.max(20, spanW)));
      const idx = session.handleIndex;
      const cur = normalizeSplits(subdivideColSplits, subdivideCols, minSpan);
      const low = idx === 0 ? minSpan : cur[idx - 1] + minSpan;
      const high = idx === cur.length - 1 ? 1 - minSpan : cur[idx + 1] - minSpan;
      cur[idx] = Math.max(low, Math.min(high, rawFrac));
      const nextSplits = [...cur];
      setSubdivideColSplits(nextSplits);
      persistRectSubdivision(snap.id, subdivideCols, subdivideRows, nextSplits, subdivideRowSplits);
      return;
    }

    if (session.kind === 'slide-subdivide-row' && session.handleIndex !== undefined) {
      let rawFrac = 0.5;
      let spanH = 40;
      if (snap.shapeType === 'polygon' && snap.points && snap.points.length >= 3) {
        const localPt = rotatePointAround(pt, { x: snap.cx, y: snap.cy }, -snap.rotationDeg);
        const box = getWorldPolygonBoundingBox(snap.points);
        spanH = Math.max(12, box.maxY - box.minY);
        rawFrac = (localPt.y - box.minY) / spanH;
      } else {
        spanH = snap.heightPx || 40;
        const rad = (-snap.rotationDeg * Math.PI) / 180;
        const dx = pt.x - snap.cx;
        const dy = pt.y - snap.cy;
        const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
        rawFrac = (ly + spanH / 2) / spanH;
      }
      const minSpan = Math.min(0.08, Math.max(0.03, 10 / Math.max(20, spanH)));
      const idx = session.handleIndex;
      const cur = normalizeSplits(subdivideRowSplits, subdivideRows, minSpan);
      const low = idx === 0 ? minSpan : cur[idx - 1] + minSpan;
      const high = idx === cur.length - 1 ? 1 - minSpan : cur[idx + 1] - minSpan;
      cur[idx] = Math.max(low, Math.min(high, rawFrac));
      const nextSplits = [...cur];
      setSubdivideRowSplits(nextSplits);
      persistRectSubdivision(snap.id, subdivideCols, subdivideRows, subdivideColSplits, nextSplits);
      return;
    }

    if (
      session.kind === 'slide-circle-angle' &&
      session.handleIndex !== undefined &&
      circleSubSectors > 1
    ) {
      const idx = session.handleIndex;
      const n = circleSubSectors;
      const cur = normalizeAngleSplitsDeg(circleAngleSplitsDeg, n);
      const minSpan = Math.min(12, 300 / Math.max(2, n));
      let deg = ((Math.atan2(pt.y - snap.cy, pt.x - snap.cx) * 180) / Math.PI) - snap.rotationDeg;
      deg = ((deg % 360) + 360) % 360;
      const low = idx === 0 ? Math.max(0, cur[n - 1] - 360 + minSpan) : cur[idx - 1] + minSpan;
      const high =
        idx === n - 1 ? Math.min(359.5, 360 + cur[0] - minSpan) : cur[idx + 1] - minSpan;
      const nextAngles = [...cur];
      nextAngles[idx] = Number(Math.max(low, Math.min(high, deg)).toFixed(2));
      setCircleAngleSplitsDeg(nextAngles);
      persistCircleSubdivision(snap.id, circleSubSectors, circleSubRings, nextAngles, circleRingSplits);
      return;
    }

    if (
      session.kind === 'slide-circle-ring' &&
      session.handleIndex !== undefined &&
      circleSubRings > 1
    ) {
      const R = Math.max(8, snap.radiusPx || 40);
      const rawFrac = Math.hypot(pt.x - snap.cx, pt.y - snap.cy) / R;
      const minSpan = 0.14;
      const idx = session.handleIndex;
      const cur = normalizeSplits(circleRingSplits, circleSubRings, minSpan);
      const low = idx === 0 ? minSpan : cur[idx - 1] + minSpan;
      const high = idx === cur.length - 1 ? 1 - minSpan : cur[idx + 1] - minSpan;
      cur[idx] = Math.max(low, Math.min(high, rawFrac));
      const nextRings = [...cur];
      setCircleRingSplits(nextRings);
      persistCircleSubdivision(snap.id, circleSubSectors, circleSubRings, circleAngleSplitsDeg, nextRings);
      return;
    }

    if (
      session.kind === 'slide-poly-edge-split' &&
      session.handleIndex !== undefined &&
      session.polyEdgeIndex !== undefined &&
      snap.points
    ) {
      const n = snap.points.length;
      const eIdx = ((session.polyEdgeIndex % n) + n) % n;
      const a = snap.points[eIdx];
      const b = snap.points[(eIdx + 1) % n];
      const localPt = rotatePointAround(pt, { x: snap.cx, y: snap.cy }, -snap.rotationDeg);
      const ex = b.x - a.x;
      const ey = b.y - a.y;
      const lenSq = ex * ex + ey * ey || 1;
      const rawFrac = ((localPt.x - a.x) * ex + (localPt.y - a.y) * ey) / lenSq;
      const minSpan = 0.05;
      const idx = session.handleIndex;
      const cur = normalizeSplits(polyExtrudeSplits, polyExtrudeSectionCount, minSpan);
      const low = idx === 0 ? minSpan : cur[idx - 1] + minSpan;
      const high = idx === cur.length - 1 ? 1 - minSpan : cur[idx + 1] - minSpan;
      cur[idx] = Math.max(low, Math.min(high, rawFrac));
      const nextSplits = [...cur];
      setPolyExtrudeSplits(nextSplits);
      persistPolySubdivision(snap.id, eIdx, polyExtrudeSectionCount, nextSplits);
      return;
    }

    if (session.kind === 'move-room') {
      const delta = screenDeltaToImageDelta(
        e.clientX - session.startClientX,
        e.clientY - session.startClientY
      );
      if (session.multiRoomSnapshots && session.multiRoomSnapshots.length > 1) {
        const snapMap = new Map(session.multiRoomSnapshots.map((s) => [s.id, s]));
        setRooms((prev) =>
          prev.map((r) => {
            const rs = snapMap.get(r.id);
            if (!rs) return r;
            if (rs.shapeType === 'polygon' && rs.points) {
              return {
                ...r,
                cx: rs.cx + delta.x,
                cy: rs.cy + delta.y,
                points: rs.points.map((p) => ({ x: p.x + delta.x, y: p.y + delta.y })),
              };
            }
            return { ...r, cx: rs.cx + delta.x, cy: rs.cy + delta.y };
          })
        );
        return;
      }
      if (snap.shapeType === 'polygon' && snap.points) {
        handleUpdateRoom(snap.id, {
          cx: snap.cx + delta.x,
          cy: snap.cy + delta.y,
          points: snap.points.map((p) => ({ x: p.x + delta.x, y: p.y + delta.y })),
        });
      } else {
        handleUpdateRoom(snap.id, {
          cx: snap.cx + delta.x,
          cy: snap.cy + delta.y,
        });
      }
      return;
    }

    if (session.kind === 'rotate-room') {
      const angleRad = Math.atan2(pt.y - snap.cy, pt.x - snap.cx);
      let deg = (angleRad * 180) / Math.PI + 90;
      if (e.shiftKey) {
        deg = Math.round(deg / 15) * 15;
      }
      handleUpdateRoom(snap.id, { rotationDeg: normalizeDeg(deg) });
      return;
    }

    if (session.kind === 'resize-circle') {
      const newR = Math.max(8, Math.hypot(pt.x - snap.cx, pt.y - snap.cy));
      handleUpdateRoom(snap.id, { radiusPx: newR });
      return;
    }

    if (session.kind === 'extrude-rect-edge' && session.extrudeSide) {
      const rad = (-snap.rotationDeg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const dx = pt.x - session.startImgPt.x;
      const dy = pt.y - session.startImgPt.y;
      const ldx = dx * cos - dy * sin;
      const ldy = dx * sin + dy * cos;
      const s = session.extrudeSide;
      const depthPx = s === 'top' ? -ldy : s === 'bottom' ? ldy : s === 'right' ? ldx : -ldx;
      setExtrudeDragPreview({ side: s, depthPx });
      return;
    }

    if (
      session.kind === 'extrude-poly-edge' &&
      session.polyEdgeIndex !== undefined &&
      snap.points &&
      snap.points.length >= 3
    ) {
      const pts = snap.points;
      const n = pts.length;
      const eIdx = ((session.polyEdgeIndex % n) + n) % n;
      const a = pts[eIdx];
      const b = pts[(eIdx + 1) % n];
      const ex = b.x - a.x;
      const ey = b.y - a.y;
      const edgeLen = Math.hypot(ex, ey) || 1;
      let sArea = 0;
      for (let i = 0; i < n; i++) {
        const p1 = pts[i];
        const p2 = pts[(i + 1) % n];
        sArea += p1.x * p2.y - p2.x * p1.y;
      }
      const areaSign = sArea >= 0 ? 1 : -1;
      const lnx = (ey / edgeLen) * areaSign;
      const lny = (-ex / edgeLen) * areaSign;

      const rad = (-snap.rotationDeg * Math.PI) / 180;
      const dx = pt.x - session.startImgPt.x;
      const dy = pt.y - session.startImgPt.y;
      const ldx = dx * Math.cos(rad) - dy * Math.sin(rad);
      const ldy = dx * Math.sin(rad) + dy * Math.cos(rad);
      const depthPx = ldx * lnx + ldy * lny;
      setExtrudeDragPreview({ polyEdgeIndex: eIdx, depthPx });
      return;
    }

    // Opposite-corner or opposite-edge anchored Rectangle Resize in local rotated coords
    if (session.kind === 'resize-rect-corner' || session.kind === 'resize-rect-edge') {
      const rad = (-snap.rotationDeg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const dx = pt.x - snap.cx;
      const dy = pt.y - snap.cy;
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;

      const hw = (snap.widthPx || 40) / 2;
      const hh = (snap.heightPx || 40) / 2;
      let left = -hw;
      let right = hw;
      let top = -hh;
      let bottom = hh;
      const minSz = 12;

      // Clamp edge movement so abutting shared neighbor rectangles never collapse below minSz
      let minDeltaAllow = -Infinity;
      let maxDeltaAllow = Infinity;
      if (session.kind === 'resize-rect-edge' && session.sharedEdgeNeighbors?.length) {
        const eIdx = session.handleIndex ?? 1;
        for (const nb of session.sharedEdgeNeighbors) {
          const nw = nb.room.widthPx || 40;
          const nh = nb.room.heightPx || 40;
          if (eIdx === 1) {
            maxDeltaAllow = Math.min(maxDeltaAllow, nw - minSz);
          } else if (eIdx === 3) {
            minDeltaAllow = Math.max(minDeltaAllow, -(nw - minSz));
          } else if (eIdx === 2) {
            maxDeltaAllow = Math.min(maxDeltaAllow, nh - minSz);
          } else {
            minDeltaAllow = Math.max(minDeltaAllow, -(nh - minSz));
          }
        }
      }

      if (session.kind === 'resize-rect-corner') {
        const cIdx = session.handleIndex ?? 2;
        if (cIdx === 0) {
          left = Math.min(right - minSz, lx);
          top = Math.min(bottom - minSz, ly);
        } else if (cIdx === 1) {
          right = Math.max(left + minSz, lx);
          top = Math.min(bottom - minSz, ly);
        } else if (cIdx === 2) {
          right = Math.max(left + minSz, lx);
          bottom = Math.max(top + minSz, ly);
        } else {
          left = Math.min(right - minSz, lx);
          bottom = Math.max(top + minSz, ly);
        }
      } else {
        const eIdx = session.handleIndex ?? 1;
        if (eIdx === 0) {
          const clampedLy = Math.max(-hh + minDeltaAllow, Math.min(bottom - minSz, ly));
          top = clampedLy;
        } else if (eIdx === 1) {
          const clampedLx = Math.min(hw + maxDeltaAllow, Math.max(left + minSz, lx));
          right = clampedLx;
        } else if (eIdx === 2) {
          const clampedLy = Math.min(hh + maxDeltaAllow, Math.max(top + minSz, ly));
          bottom = clampedLy;
        } else {
          const clampedLx = Math.max(-hw + minDeltaAllow, Math.min(right - minSz, lx));
          left = clampedLx;
        }
      }

      const newW = right - left;
      const newH = bottom - top;
      const dcxLocal = (left + right) / 2;
      const dcyLocal = (top + bottom) / 2;

      const fwdRad = (snap.rotationDeg * Math.PI) / 180;
      const fCos = Math.cos(fwdRad);
      const fSin = Math.sin(fwdRad);
      const worldShiftX = dcxLocal * fCos - dcyLocal * fSin;
      const worldShiftY = dcxLocal * fSin + dcyLocal * fCos;

      if (session.kind === 'resize-rect-edge' && session.sharedEdgeNeighbors?.length) {
        const eIdx = session.handleIndex ?? 1;
        const edgeDelta =
          eIdx === 0 ? top - -hh : eIdx === 1 ? right - hw : eIdx === 2 ? bottom - hh : left - -hw;
        const nbMap = new Map(session.sharedEdgeNeighbors.map((nb) => [nb.room.id, nb]));

        setRooms((prev) =>
          prev.map((r) => {
            if (r.id === snap.id) {
              return {
                ...r,
                cx: snap.cx + worldShiftX,
                cy: snap.cy + worldShiftY,
                widthPx: newW,
                heightPx: newH,
              };
            }
            const nb = nbMap.get(r.id);
            if (!nb) return r;
            const nSnap = nb.room;
            const nw = nSnap.widthPx || 40;
            const nh = nSnap.heightPx || 40;
            let nextNW = nw;
            let nextNH = nh;
            let nDcx = 0;
            let nDcy = 0;
            if (nb.edge === 'left') {
              nextNW = Math.max(minSz, nw - edgeDelta);
              nDcx = edgeDelta / 2;
            } else if (nb.edge === 'right') {
              nextNW = Math.max(minSz, nw + edgeDelta);
              nDcx = edgeDelta / 2;
            } else if (nb.edge === 'top') {
              nextNH = Math.max(minSz, nh - edgeDelta);
              nDcy = edgeDelta / 2;
            } else {
              nextNH = Math.max(minSz, nh + edgeDelta);
              nDcy = edgeDelta / 2;
            }
            const nRad = (nSnap.rotationDeg * Math.PI) / 180;
            const nShiftX = nDcx * Math.cos(nRad) - nDcy * Math.sin(nRad);
            const nShiftY = nDcx * Math.sin(nRad) + nDcy * Math.cos(nRad);
            return {
              ...r,
              cx: nSnap.cx + nShiftX,
              cy: nSnap.cy + nShiftY,
              widthPx: nextNW,
              heightPx: nextNH,
            };
          })
        );
      } else {
        handleUpdateRoom(snap.id, {
          cx: snap.cx + worldShiftX,
          cy: snap.cy + worldShiftY,
          widthPx: newW,
          heightPx: newH,
        });
      }
      return;
    }

    // Drag individual Polygon vertex (keeping unmoved vertices anchored in world space)
    if (session.kind === 'move-poly-vertex' && snap.points && session.handleIndex !== undefined) {
      const localPt = rotatePointAround(pt, { x: snap.cx, y: snap.cy }, -snap.rotationDeg);
      const updatedPts = snap.points.map((p, i) =>
        i === session.handleIndex ? localPt : p
      );
      const recentered = recenterRotatedPolygonPoints(
        updatedPts,
        { x: snap.cx, y: snap.cy },
        snap.rotationDeg
      );
      handleUpdateRoom(snap.id, {
        points: recentered.points,
        cx: recentered.cx,
        cy: recentered.cy,
      });
    }
  };

  const handleViewportMouseUp = () => {
    const session = dragSessionRef.current;
    dragSessionRef.current = null;
    if (!session) return;

    if (session.kind === 'marquee-select' && marqueeBox && activeSheet) {
      const minX = Math.min(marqueeBox.x1, marqueeBox.x2);
      const maxX = Math.max(marqueeBox.x1, marqueeBox.x2);
      const minY = Math.min(marqueeBox.y1, marqueeBox.y2);
      const maxY = Math.max(marqueeBox.y1, marqueeBox.y2);
      if (maxX - minX > 6 || maxY - minY > 6) {
        const hitIds = rooms
          .filter((r) => r.sheetId === activeSheet.id)
          .filter((r) => {
            const box = getWorldPolygonBoundingBox(roomToWorldPolygon(r, 12));
            return !(box.maxX < minX || box.minX > maxX || box.maxY < minY || box.minY > maxY);
          })
          .map((r) => r.id);
        if (hitIds.length > 0) {
          setSelectedRoomIds((prev) => Array.from(new Set([...prev, ...hitIds])));
        }
      }
      setMarqueeBox(null);
    }

    if (session.kind === 'extrude-rect-edge' && session.roomSnapshot && extrudeDragPreview) {
      if (Math.abs(extrudeDragPreview.depthPx) >= 4 && extrudeDragPreview.side) {
        applyRectExtrusionPx(
          session.roomSnapshot,
          extrudeDragPreview.side,
          extrudeDragPreview.depthPx,
          extrudeProfile,
          extrudeSpanPct,
          extrudeSelectedSections
        );
      }
      setExtrudeDragPreview(null);
    }

    if (session.kind === 'extrude-poly-edge' && session.roomSnapshot && extrudeDragPreview) {
      if (Math.abs(extrudeDragPreview.depthPx) >= 4 && extrudeDragPreview.polyEdgeIndex !== undefined) {
        applyPolygonExtrusionPx(
          session.roomSnapshot,
          extrudeDragPreview.polyEdgeIndex,
          extrudeDragPreview.depthPx,
          polyExtrudeSectionCount,
          polyExtrudeSplits,
          polyExtrudeSelectedSections
        );
      }
      setExtrudeDragPreview(null);
    }

    if (session.kind === 'draw-rect' && rectDraft) {
      if (rectDraft.widthPx >= 10 && rectDraft.heightPx >= 10) {
        addMappedRoom({
          shapeType: 'rect',
          cx: rectDraft.cx,
          cy: rectDraft.cy,
          widthPx: rectDraft.widthPx,
          heightPx: rectDraft.heightPx,
          rotationDeg: rectDraft.rotationDeg,
        });
      } else if (session.pendingSelectRoomId) {
        setSelectedRoomIds([session.pendingSelectRoomId]);
        setHoveredRoomId(session.pendingSelectRoomId);
      }
      setRectDraft(null);
    }

    if (session.kind === 'draw-circle' && circleDraft) {
      if (circleDraft.radiusPx >= 8) {
        addMappedRoom({
          shapeType: 'circle',
          cx: circleDraft.cx,
          cy: circleDraft.cy,
          radiusPx: circleDraft.radiusPx,
          rotationDeg: 0,
        });
      } else if (session.pendingSelectRoomId) {
        setSelectedRoomIds([session.pendingSelectRoomId]);
        setHoveredRoomId(session.pendingSelectRoomId);
      }
      setCircleDraft(null);
    }
  };

  const handleWheelZoom = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!activeSheet) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    setZoom((prev) => Number(Math.min(5, Math.max(0.15, prev * factor)).toFixed(3)));
  };

  // Insert vertex along polygon edge midpoint
  const splitPolygonEdge = (room: FloorPlanRoom, edgeIdx: number) => {
    if (!room.points || room.points.length < 3) return;
    const p1 = room.points[edgeIdx];
    const p2 = room.points[(edgeIdx + 1) % room.points.length];
    const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
    const nextPts = [
      ...room.points.slice(0, edgeIdx + 1),
      mid,
      ...room.points.slice(edgeIdx + 1),
    ];
    const recentered = recenterRotatedPolygonPoints(
      nextPts,
      { x: room.cx, y: room.cy },
      room.rotationDeg
    );
    handleUpdateRoom(room.id, {
      points: recentered.points,
      cx: recentered.cx,
      cy: recentered.cy,
    });
  };

  // Remove polygon vertex on double-click if > 3 vertices
  const removePolygonVertex = (room: FloorPlanRoom, vertexIdx: number) => {
    if (!room.points || room.points.length <= 3) return;
    const nextPts = room.points.filter((_, i) => i !== vertexIdx);
    const recentered = recenterRotatedPolygonPoints(
      nextPts,
      { x: room.cx, y: room.cy },
      room.rotationDeg
    );
    handleUpdateRoom(room.id, {
      points: recentered.points,
      cx: recentered.cx,
      cy: recentered.cy,
    });
  };

  // Apply 2-point calibration
  const applyCalibration = () => {
    if (!activeSheet || calPts.length < 2) return;
    const distPx = Math.hypot(calPts[1].x - calPts[0].x, calPts[1].y - calPts[0].y);
    const entered = parseFloat(calRealDist);
    if (!entered || entered <= 0 || distPx <= 1) return;
    const meters = calUnit === 'ft' ? entered * 0.3048 : entered;
    const nextPpm = distPx / meters;
    updateActiveSheet({ pixelsPerMeter: Number(nextPpm.toFixed(3)), isCalibrated: true });
    setCalPts([]);
    setCalModalOpen(false);
    setActiveTool('select');
    onNotify?.(
      `Scale calibrated: ${nextPpm.toFixed(1)} px/m (${entered} ${calUnit}). All room dimensions updated.`
    );
  };

  const focusRoomOnCanvas = (room: FloorPlanRoom) => {
    if (room.sheetId !== activeSheet?.id) {
      setActiveSheetId(room.sheetId);
    }
    setSelectedRoomIds([room.id]);
    setHoveredRoomId(room.id);
    const targetSheet = sheets.find((s) => s.id === room.sheetId);
    if (!targetSheet) return;
    const rad = (targetSheet.canvasRotationDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const dx = room.cx - targetSheet.width / 2;
    const dy = room.cy - targetSheet.height / 2;
    const rx = dx * cos - dy * sin;
    const ry = dx * sin + dy * cos;
    setPan({ x: -rx * zoom, y: -ry * zoom });
  };

  const tableEntries = useMemo(() => {
    return rooms
      .filter((r) => floorFilter === 'ALL' || r.floor === floorFilter)
      .map((room) => {
        const sheet = sheets.find((s) => s.id === room.sheetId);
        const ppm = sheet?.pixelsPerMeter || 40;
        const metrics = computeRoomMetrics(room, ppm);
        return { room, sheet, metrics };
      });
  }, [rooms, sheets, floorFilter]);

  const activeSheetRooms = useMemo(
    () => (activeSheet ? rooms.filter((r) => r.sheetId === activeSheet.id) : []),
    [rooms, activeSheet]
  );

  const handleTableRowEnter = (room: FloorPlanRoom) => {
    setHoveredRoomId(room.id);
    if (activeSheet && room.sheetId !== activeSheet.id) {
      setActiveSheetId(room.sheetId);
    }
  };

  const totals = useMemo(() => {
    return tableEntries.reduce(
      (acc, item) => ({
        count: acc.count + 1,
        areaSqm: acc.areaSqm + item.metrics.areaSqm,
        areaSqft: acc.areaSqft + item.metrics.areaSqft,
      }),
      { count: 0, areaSqm: 0, areaSqft: 0 }
    );
  }, [tableEntries]);

  const allMappedEntries = useMemo(() => {
    return rooms.map((room) => {
      const sheet = sheets.find((s) => s.id === room.sheetId);
      const metrics = computeRoomMetrics(room, sheet?.pixelsPerMeter || 40);
      return { room, sheet, metrics };
    });
  }, [rooms, sheets]);

  const floorBreakdown = useMemo(() => {
    const map = new Map<string, { rooms: number; sqm: number; sqft: number }>();
    for (const { room, metrics } of allMappedEntries) {
      const cur = map.get(room.floor) || { rooms: 0, sqm: 0, sqft: 0 };
      cur.rooms += 1;
      cur.sqm += metrics.areaSqm;
      cur.sqft += metrics.areaSqft;
      map.set(room.floor, cur);
    }
    return FLOOR_OPTIONS.filter((f) => map.has(f)).map((f) => ({
      floor: f,
      ...map.get(f)!,
    }));
  }, [allMappedEntries]);

  const handleExportTakeoffExcel = async () => {
    if (allMappedEntries.length === 0) return;
    const XLSX = await import('xlsx');
    const dateStr = new Date().toLocaleDateString('en-IN');

    const sheet1Rows: (string | number)[][] = [
      ['ARCHITECTURAL FLOOR PLAN — ROOM DIMENSION & AREA TAKEOFF SCHEDULE'],
      [
        `Generated: ${dateStr}  |  Total Rooms: ${allMappedEntries.length}  |  Total Area: ${allMappedEntries
          .reduce((s, e) => s + e.metrics.areaSqm, 0)
          .toFixed(2)} m²`,
      ],
      [],
      [
        'S.No',
        'Floor / Level',
        'Room Name',
        'Printed Label / Dims',
        'Overlay Shape',
        'Calculated Dimensions (m)',
        'Perimeter (m)',
        'Rotation (°)',
        'Area (SQMT)',
        'Area (Sqft)',
        'Plan Sheet',
      ],
    ];

    allMappedEntries.forEach(({ room, sheet, metrics }, idx) => {
      sheet1Rows.push([
        idx + 1,
        room.floor,
        room.roomName,
        room.printedDimText || '-',
        room.shapeType === 'rect' ? 'Rectangle' : room.shapeType === 'polygon' ? 'Polygon' : 'Circle',
        metrics.dimLabel,
        Number(metrics.perimeterM.toFixed(2)),
        room.rotationDeg,
        Number(metrics.areaSqm.toFixed(2)),
        Number(metrics.areaSqft.toFixed(1)),
        sheet?.name || '-',
      ]);
    });

    sheet1Rows.push([
      '',
      'GRAND TOTAL',
      `${allMappedEntries.length} rooms`,
      '',
      '',
      '',
      '',
      '',
      Number(allMappedEntries.reduce((s, e) => s + e.metrics.areaSqm, 0).toFixed(2)),
      Number(allMappedEntries.reduce((s, e) => s + e.metrics.areaSqft, 0).toFixed(1)),
      '',
    ]);

    const floorRows: (string | number)[][] = [
      ['FLOOR-WISE AREA SUMMARY FROM ARCHITECTURAL DRAWING'],
      [],
      ['S.No', 'Floor / Level', 'Rooms Mapped', 'Total Area (SQMT)', 'Total Area (Sqft)'],
    ];
    floorBreakdown.forEach((f, idx) => {
      floorRows.push([idx + 1, f.floor, f.rooms, Number(f.sqm.toFixed(2)), Number(f.sqft.toFixed(1))]);
    });

    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.aoa_to_sheet(sheet1Rows);
    ws1['!cols'] = [
      { wch: 7 },
      { wch: 16 },
      { wch: 24 },
      { wch: 18 },
      { wch: 13 },
      { wch: 22 },
      { wch: 14 },
      { wch: 12 },
      { wch: 14 },
      { wch: 14 },
      { wch: 22 },
    ];
    ws1['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: 10 } },
      { s: { r: 1, c: 0 }, e: { r: 1, c: 10 } },
    ];
    XLSX.utils.book_append_sheet(wb, ws1, 'Mapped Rooms');

    const ws2 = XLSX.utils.aoa_to_sheet(floorRows);
    ws2['!cols'] = [{ wch: 7 }, { wch: 18 }, { wch: 14 }, { wch: 18 }, { wch: 18 }];
    ws2['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 4 } }];
    XLSX.utils.book_append_sheet(wb, ws2, 'Floor Summary');

    XLSX.writeFile(wb, `Floor_Plan_Room_Takeoff_${Date.now()}.xlsx`);
    onNotify?.('Exported mapped rooms and floor summary to Excel (.xlsx).');
  };

  const handleSyncToInventory = () => {
    if (allMappedEntries.length === 0) return;
    onSendRoomsToInventory(
      allMappedEntries.map(({ room, metrics }) => ({
        floor: room.floor,
        roomName: room.roomName.trim() || 'Unnamed Room',
        sqmt: Number(metrics.areaSqm.toFixed(2)),
        sqft: Number(metrics.areaSqft.toFixed(1)),
      })),
      syncMode
    );
  };

  const hoveredRoomMeta = useMemo(() => {
    if (!hoveredRoomId || !activeSheet) return null;
    const room = activeSheetRooms.find((r) => r.id === hoveredRoomId);
    if (!room) return null;
    return { room, metrics: computeRoomMetrics(room, activeSheet.pixelsPerMeter) };
  }, [hoveredRoomId, activeSheet, activeSheetRooms]);

  const selectedRoomPolygonEdges = useMemo(() => {
    if (!selectedRoom || selectedRoom.shapeType !== 'polygon' || !selectedRoom.points || !activeSheet) {
      return [];
    }
    return computePolygonEdges(selectedRoom.points, activeSheet.pixelsPerMeter);
  }, [selectedRoom, activeSheet]);

  const selectedRoomMetrics = useMemo(() => {
    if (!selectedRoom || !activeSheet) return null;
    return computeRoomMetrics(selectedRoom, activeSheet.pixelsPerMeter);
  }, [selectedRoom, activeSheet]);

  const selectedRoomsSummary = useMemo(() => {
    if (!activeSheet || selectedSameSheetRooms.length < 2) return null;
    return selectedSameSheetRooms.reduce(
      (acc, r) => {
        const m = computeRoomMetrics(r, activeSheet.pixelsPerMeter);
        return {
          count: acc.count + 1,
          areaSqm: acc.areaSqm + m.areaSqm,
          areaSqft: acc.areaSqft + m.areaSqft,
        };
      },
      { count: 0, areaSqm: 0, areaSqft: 0 }
    );
  }, [activeSheet, selectedSameSheetRooms]);

  const measureStats = useMemo(() => {
    if (!activeSheet || measurePoints.length === 0) return null;
    const ppm = activeSheet.pixelsPerMeter > 0 ? activeSheet.pixelsPerMeter : 40;
    const segments: {
      p1: FloorPlanPoint;
      p2: FloorPlanPoint;
      midX: number;
      midY: number;
      lenPx: number;
      lenM: number;
      lenFt: number;
    }[] = [];

    for (let i = 0; i < measurePoints.length - 1; i++) {
      const p1 = measurePoints[i];
      const p2 = measurePoints[i + 1];
      const lenPx = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const lenM = lenPx / ppm;
      segments.push({
        p1,
        p2,
        midX: (p1.x + p2.x) / 2,
        midY: (p1.y + p2.y) / 2,
        lenPx,
        lenM,
        lenFt: lenM * FEET_PER_METER,
      });
    }

    if (measureClosed && measurePoints.length >= 3) {
      const p1 = measurePoints[measurePoints.length - 1];
      const p2 = measurePoints[0];
      const lenPx = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const lenM = lenPx / ppm;
      segments.push({
        p1,
        p2,
        midX: (p1.x + p2.x) / 2,
        midY: (p1.y + p2.y) / 2,
        lenPx,
        lenM,
        lenFt: lenM * FEET_PER_METER,
      });
    }

    const lastPlaced = measurePoints[measurePoints.length - 1];
    const hasLive = !measureCompleted && activeTool === 'measure' && cursorImgPt !== null;
    const liveSeg =
      hasLive && cursorImgPt
        ? (() => {
            const dxPx = cursorImgPt.x - lastPlaced.x;
            const dyPx = cursorImgPt.y - lastPlaced.y;
            const lenPx = Math.hypot(dxPx, dyPx);
            const lenM = lenPx / ppm;
            return {
              p1: lastPlaced,
              p2: cursorImgPt,
              midX: (lastPlaced.x + cursorImgPt.x) / 2,
              midY: (lastPlaced.y + cursorImgPt.y) / 2,
              lenPx,
              lenM,
              lenFt: lenM * FEET_PER_METER,
              dxM: Math.abs(dxPx) / ppm,
              dyM: Math.abs(dyPx) / ppm,
            };
          })()
        : null;

    const placedLenM = segments.reduce((sum, s) => sum + s.lenM, 0);
    const totalLenM = placedLenM + (liveSeg ? liveSeg.lenM : 0);
    const lastSegment = liveSeg
      ? liveSeg
      : segments.length > 0
      ? {
          ...segments[segments.length - 1],
          dxM: Math.abs(segments[segments.length - 1].p2.x - segments[segments.length - 1].p1.x) / ppm,
          dyM: Math.abs(segments[segments.length - 1].p2.y - segments[segments.length - 1].p1.y) / ppm,
        }
      : null;

    let areaSqm = 0;
    let centroid: FloorPlanPoint | null = null;
    const polyPts =
      measureClosed || measureCompleted || !hasLive
        ? measurePoints
        : cursorImgPt
        ? [...measurePoints, cursorImgPt]
        : measurePoints;
    if (polyPts.length >= 3) {
      let a2 = 0;
      let sx = 0;
      let sy = 0;
      for (let i = 0; i < polyPts.length; i++) {
        const a = polyPts[i];
        const b = polyPts[(i + 1) % polyPts.length];
        a2 += a.x * b.y - b.x * a.y;
        sx += a.x;
        sy += a.y;
      }
      areaSqm = Math.abs(a2) / 2 / (ppm * ppm);
      centroid = { x: sx / polyPts.length, y: sy / polyPts.length };
    }

    return {
      ppm,
      isCalibrated: activeSheet.isCalibrated,
      segments,
      liveSeg,
      totalLenM,
      totalLenFt: totalLenM * FEET_PER_METER,
      lastSegment,
      areaSqm,
      areaSqft: areaSqm * SQFT_PER_SQM,
      centroid,
    };
  }, [activeSheet, measurePoints, measureClosed, measureCompleted, activeTool, cursorImgPt]);

  // SVG overlay shape renderer with multi-selection highlight, subdivide grid preview, extrude handles, and resize/rotate handles
  const renderRoomShape = (room: FloorPlanRoom) => {
    if (!activeSheet) return null;
    const metrics = computeRoomMetrics(room, activeSheet.pixelsPerMeter);
    const isHovered = hoveredRoomId === room.id;
    const isSelected = selectedRoomIds.includes(room.id);
    const isSingleSelected = isSelected && selectedRoomIds.length === 1;
    const someHovered = hoveredRoomId !== null;
    const dimOpacity = someHovered && !isHovered ? 0.32 : 1;

    const strokeW = (isHovered ? 3.5 : isSelected ? 2.8 : 2) / zoom;
    const fillAlpha = isHovered ? 0.36 : isSelected ? 0.28 : 0.16;
    const handleRadius = 5.5 / zoom;
    const rotStemLen = 28 / zoom;
    const topOffset = getRoomBoundingRadius(room);
    const polyEdges =
      isSingleSelected && room.shapeType === 'polygon' && room.points
        ? computePolygonEdges(room.points, activeSheet.pixelsPerMeter)
        : [];

    const clipId = `room-clip-${room.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const labelSlot = computeContainedLabelSlot(room, activeSheet.canvasRotationDeg, zoom);
    const boxW = Math.min(136 / zoom, Math.max(0, labelSlot.availW));
    const boxH = Math.min(36 / zoom, Math.max(0, labelSlot.availH));
    const showLabel = boxW >= 4 / zoom && boxH >= 4 / zoom;
    const showSubLine = boxH >= 20 / zoom && boxW >= 42 / zoom;
    const rawName = (room.roomName || 'Room').trim() || 'Room';
    const targetNameSize = Math.min(11.5 / zoom, showSubLine ? boxH * 0.34 : boxH * 0.56);
    const minNameSize = Math.min(targetNameSize, 7 / zoom);
    const nameFitSize = Math.max(
      minNameSize,
      Math.min(targetNameSize, (boxW * 0.88) / Math.max(rawName.length * 0.58, 1))
    );
    const maxNameChars = Math.max(2, Math.floor((boxW * 0.88) / Math.max(0.01, nameFitSize * 0.58)));
    const displayName =
      rawName.length > maxNameChars ? `${rawName.slice(0, Math.max(1, maxNameChars - 1))}…` : rawName;

    const fullSub = `${metrics.areaSqm.toFixed(1)} m² · ${metrics.dimLabel}`;
    const shortSub = `${metrics.areaSqm.toFixed(1)} m²`;
    const subFitSize = Math.min(9.5 / zoom, boxH * 0.27);
    const fitsFullSub = fullSub.length * subFitSize * 0.6 <= boxW * 0.90;
    const rawSub = fitsFullSub ? fullSub : shortSub;
    const maxSubChars = Math.max(2, Math.floor((boxW * 0.90) / Math.max(0.01, subFitSize * 0.6)));
    const displaySub =
      rawSub.length > maxSubChars ? `${rawSub.slice(0, Math.max(1, maxSubChars - 1))}…` : rawSub;

    return (
      <g
        key={room.id}
        style={{
          opacity: dimOpacity,
          transition: 'opacity 140ms ease',
          cursor: activeTool === 'select' ? 'move' : 'crosshair',
        }}
        onMouseEnter={() => setHoveredRoomId(room.id)}
        onMouseLeave={() => setHoveredRoomId((cur) => (cur === room.id ? null : cur))}
        onMouseDown={(e) => handleShapeMouseDown(e, room, 'move-room')}
      >
        {/* Main Rotated Shape Geometry */}
        <g transform={`rotate(${room.rotationDeg}, ${room.cx}, ${room.cy})`}>
          <defs>
            <clipPath id={clipId}>
              {room.shapeType === 'rect' && (
                <rect
                  x={room.cx - (room.widthPx || 0) / 2}
                  y={room.cy - (room.heightPx || 0) / 2}
                  width={room.widthPx || 0}
                  height={room.heightPx || 0}
                  rx={2 / zoom}
                />
              )}
              {room.shapeType === 'circle' && (
                <circle cx={room.cx} cy={room.cy} r={room.radiusPx || 0} />
              )}
              {room.shapeType === 'polygon' && room.points && room.points.length >= 3 && (
                <polygon points={room.points.map((p) => `${p.x},${p.y}`).join(' ')} />
              )}
            </clipPath>
          </defs>

          {room.shapeType === 'rect' && (
            <rect
              x={room.cx - (room.widthPx || 0) / 2}
              y={room.cy - (room.heightPx || 0) / 2}
              width={room.widthPx || 0}
              height={room.heightPx || 0}
              fill={room.color}
              fillOpacity={fillAlpha}
              stroke={isHovered ? '#ffffff' : room.color}
              strokeWidth={strokeW}
              rx={2 / zoom}
            />
          )}

          {room.shapeType === 'circle' && (
            <circle
              cx={room.cx}
              cy={room.cy}
              r={room.radiusPx || 0}
              fill={room.color}
              fillOpacity={fillAlpha}
              stroke={isHovered ? '#ffffff' : room.color}
              strokeWidth={strokeW}
            />
          )}

          {room.shapeType === 'polygon' && room.points && room.points.length >= 3 && (
            <polygon
              points={room.points.map((p) => `${p.x},${p.y}`).join(' ')}
              fill={room.color}
              fillOpacity={fillAlpha}
              stroke={isHovered ? '#ffffff' : room.color}
              strokeWidth={strokeW}
              strokeLinejoin="round"
            />
          )}

          {/* Contained Room Label — clipped and scaled strictly inside the shape */}
          {showLabel && (
            <g clipPath={`url(#${clipId})`} style={{ pointerEvents: 'none' }}>
              <g transform={`translate(${labelSlot.x}, ${labelSlot.y}) rotate(${labelSlot.angleDeg})`}>
                <rect
                  x={-boxW / 2}
                  y={-boxH / 2}
                  width={boxW}
                  height={boxH}
                  rx={Math.min(4 / zoom, boxW * 0.12, boxH * 0.2)}
                  fill={isHovered ? '#0f172a' : 'rgba(15, 23, 42, 0.86)'}
                  stroke={isHovered ? '#ffffff' : room.color}
                  strokeWidth={Math.min((isHovered ? 1.6 : 0.9) / zoom, boxW * 0.04, boxH * 0.08)}
                />
                <text
                  x={0}
                  y={showSubLine ? -boxH * 0.13 : nameFitSize * 0.34}
                  textAnchor="middle"
                  fill="#ffffff"
                  fontSize={nameFitSize}
                  fontWeight="700"
                  fontFamily="Plus Jakarta Sans, sans-serif"
                >
                  {displayName}
                </text>
                {showSubLine && (
                  <text
                    x={0}
                    y={boxH * 0.27}
                    textAnchor="middle"
                    fill={isHovered ? '#6ee7b7' : '#cbd5e1'}
                    fontSize={subFitSize}
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {displaySub}
                  </text>
                )}
              </g>
            </g>
          )}

          {/* Outer spotlight glow ring when hovered */}
          {isHovered && room.shapeType === 'rect' && (
            <rect
              x={room.cx - (room.widthPx || 0) / 2 - 4 / zoom}
              y={room.cy - (room.heightPx || 0) / 2 - 4 / zoom}
              width={(room.widthPx || 0) + 8 / zoom}
              height={(room.heightPx || 0) + 8 / zoom}
              fill="none"
              stroke={room.color}
              strokeWidth={2 / zoom}
              strokeDasharray={`${6 / zoom} ${4 / zoom}`}
            />
          )}
          {isHovered && room.shapeType === 'circle' && (
            <circle
              cx={room.cx}
              cy={room.cy}
              r={(room.radiusPx || 0) + 4 / zoom}
              fill="none"
              stroke={room.color}
              strokeWidth={2 / zoom}
              strokeDasharray={`${6 / zoom} ${4 / zoom}`}
            />
          )}

          {/* Multi-selection highlight ring */}
          {isSelected && selectedRoomIds.length > 1 && room.shapeType === 'rect' && (
            <rect
              x={room.cx - (room.widthPx || 0) / 2 - 4 / zoom}
              y={room.cy - (room.heightPx || 0) / 2 - 4 / zoom}
              width={(room.widthPx || 0) + 8 / zoom}
              height={(room.heightPx || 0) + 8 / zoom}
              fill="none"
              stroke="#fbbf24"
              strokeWidth={2.2 / zoom}
              strokeDasharray={`${5 / zoom} ${3 / zoom}`}
              style={{ pointerEvents: 'none' }}
            />
          )}
          {isSelected && selectedRoomIds.length > 1 && room.shapeType === 'circle' && (
            <circle
              cx={room.cx}
              cy={room.cy}
              r={(room.radiusPx || 0) + 4 / zoom}
              fill="none"
              stroke="#fbbf24"
              strokeWidth={2.2 / zoom}
              strokeDasharray={`${5 / zoom} ${3 / zoom}`}
              style={{ pointerEvents: 'none' }}
            />
          )}
          {isSelected && selectedRoomIds.length > 1 && room.shapeType === 'polygon' && room.points && (
            <polygon
              points={room.points.map((p) => `${p.x},${p.y}`).join(' ')}
              fill="none"
              stroke="#fbbf24"
              strokeWidth={3 / zoom}
              strokeDasharray={`${5 / zoom} ${3 / zoom}`}
              style={{ pointerEvents: 'none' }}
            />
          )}

          {/* Selection Handles (Relocate grip, Rotation handle, Corner & Side Edge resize, Polygon Vertex handles) */}
          {isSingleSelected && (
            <>
              {/* Rotation Handle above top center */}
              <line
                x1={room.cx}
                y1={room.cy - topOffset}
                x2={room.cx}
                y2={room.cy - topOffset - rotStemLen}
                stroke="#f8fafc"
                strokeWidth={1.5 / zoom}
                strokeDasharray={`${3 / zoom} ${3 / zoom}`}
              />
              <circle
                cx={room.cx}
                cy={room.cy - topOffset - rotStemLen}
                r={handleRadius * 1.15}
                fill="#10b981"
                stroke="#ffffff"
                strokeWidth={1.8 / zoom}
                style={{ cursor: 'grab' }}
                onMouseDown={(e) => handleShapeMouseDown(e, room, 'rotate-room')}
              />

              {/* Rectangle Corner & Side-Edge Midpoint Handles */}
              {room.shapeType === 'rect' && (
                <>
                  {[
                    { x: room.cx - (room.widthPx || 0) / 2, y: room.cy - (room.heightPx || 0) / 2 },
                    { x: room.cx + (room.widthPx || 0) / 2, y: room.cy - (room.heightPx || 0) / 2 },
                    { x: room.cx + (room.widthPx || 0) / 2, y: room.cy + (room.heightPx || 0) / 2 },
                    { x: room.cx - (room.widthPx || 0) / 2, y: room.cy + (room.heightPx || 0) / 2 },
                  ].map((corner, cIdx) => (
                    <rect
                      key={`c_${cIdx}`}
                      x={corner.x - handleRadius}
                      y={corner.y - handleRadius}
                      width={handleRadius * 2}
                      height={handleRadius * 2}
                      fill="#ffffff"
                      stroke={room.color}
                      strokeWidth={1.6 / zoom}
                      style={{ cursor: 'nwse-resize' }}
                      onMouseDown={(e) => handleShapeMouseDown(e, room, 'resize-rect-corner', cIdx)}
                    />
                  ))}

                  {/* Side Edge Midpoint Handles (Top, Right, Bottom, Left) */}
                  {[
                    { x: room.cx, y: room.cy - (room.heightPx || 0) / 2, cur: 'ns-resize' },
                    { x: room.cx + (room.widthPx || 0) / 2, y: room.cy, cur: 'ew-resize' },
                    { x: room.cx, y: room.cy + (room.heightPx || 0) / 2, cur: 'ns-resize' },
                    { x: room.cx - (room.widthPx || 0) / 2, y: room.cy, cur: 'ew-resize' },
                  ].map((edgePt, eIdx) => (
                    <rect
                      key={`e_${eIdx}`}
                      x={edgePt.x - handleRadius * 0.85}
                      y={edgePt.y - handleRadius * 0.85}
                      width={handleRadius * 1.7}
                      height={handleRadius * 1.7}
                      rx={2 / zoom}
                      fill="#06b6d4"
                      stroke="#ffffff"
                      strokeWidth={1.4 / zoom}
                      style={{ cursor: edgePt.cur }}
                      onMouseDown={(e) => handleShapeMouseDown(e, room, 'resize-rect-edge', eIdx)}
                    />
                  ))}
                </>
              )}

              {/* Polygon Vertex Handles + Midpoint Split Handles + Clickable Edge Subdivide Badges */}
              {room.shapeType === 'polygon' && room.points && (() => {
                const pts = room.points;
                const n = pts.length;
                const activePolyEdgeIdx = n > 0 ? ((polyExtrudeEdgeIdx % n) + n) % n : 0;
                let sArea = 0;
                for (let i = 0; i < n; i++) {
                  const p1 = pts[i];
                  const p2 = pts[(i + 1) % n];
                  sArea += p1.x * p2.y - p2.x * p1.y;
                }
                const areaSign = sArea >= 0 ? 1 : -1;

                return (
                <>
                  {polyEdges.map((ed) => {
                    const isActivePolyEdge = ed.index === activePolyEdgeIdx;
                    const a = pts[ed.index];
                    const b = pts[(ed.index + 1) % n];
                    const ex = b.x - a.x;
                    const ey = b.y - a.y;
                    const eLen = Math.hypot(ex, ey) || 1;
                    const nx = (ey / eLen) * areaSign;
                    const ny = (-ex / eLen) * areaSign;
                    // On active edge with splits, tuck vertex-split handle slightly inward so it never overlaps cyan slider dots
                    const vSplitX = isActivePolyEdge && polyExtrudeSectionCount > 1 ? ed.midX - nx * (12 / zoom) : ed.midX;
                    const vSplitY = isActivePolyEdge && polyExtrudeSectionCount > 1 ? ed.midY - ny * (12 / zoom) : ed.midY;

                    return (
                    <g key={`pe_${ed.index}`}>
                      {isActivePolyEdge && polyExtrudeSectionCount > 1 && (
                        <line
                          x1={ed.midX}
                          y1={ed.midY}
                          x2={vSplitX}
                          y2={vSplitY}
                          stroke="#38bdf8"
                          strokeWidth={1 / zoom}
                          strokeDasharray={`${2.5 / zoom} ${2 / zoom}`}
                          style={{ pointerEvents: 'none' }}
                        />
                      )}
                      {/* Midpoint click to split edge (insert vertex) */}
                      <circle
                        cx={vSplitX}
                        cy={vSplitY}
                        r={handleRadius * 0.8}
                        fill="#0f172a"
                        stroke="#38bdf8"
                        strokeWidth={1.3 / zoom}
                        style={{ cursor: 'copy' }}
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          splitPolygonEdge(room, ed.index);
                        }}
                      />
                      {/* Clickable Edge number badge E1..En to select edge for subdivision */}
                      <g
                        transform={`translate(${ed.midX}, ${ed.midY - 12 / zoom}) rotate(${
                          -room.rotationDeg - activeSheet.canvasRotationDeg
                        })`}
                        style={{ cursor: 'pointer', pointerEvents: 'auto' }}
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          selectPolySubdivisionEdge(ed.index, room);
                        }}
                      >
                        <rect
                          x={-30 / zoom}
                          y={-8 / zoom}
                          width={60 / zoom}
                          height={15 / zoom}
                          rx={3 / zoom}
                          fill={isActivePolyEdge ? 'rgba(8, 51, 68, 0.96)' : 'rgba(15, 23, 42, 0.92)'}
                          stroke={isActivePolyEdge ? '#22d3ee' : '#38bdf8'}
                          strokeWidth={(isActivePolyEdge ? 1.5 : 0.9) / zoom}
                        />
                        <text
                          x={0}
                          y={2.5 / zoom}
                          textAnchor="middle"
                          fill={isActivePolyEdge ? '#67e8f9' : '#bae6fd'}
                          fontSize={8.5 / zoom}
                          fontFamily="JetBrains Mono, monospace"
                          fontWeight={isActivePolyEdge ? '700' : '500'}
                        >
                          E{ed.index + 1}:{ed.lengthM.toFixed(2)}m
                        </text>
                      </g>
                    </g>
                    );
                  })}

                  {/* Draggable Corner Vertices */}
                  {room.points.map((pt, vIdx) => (
                    <rect
                      key={`pv_${vIdx}`}
                      x={pt.x - handleRadius}
                      y={pt.y - handleRadius}
                      width={handleRadius * 2}
                      height={handleRadius * 2}
                      fill="#ffffff"
                      stroke={room.color}
                      strokeWidth={1.8 / zoom}
                      style={{ cursor: 'crosshair' }}
                      onMouseDown={(e) => handleShapeMouseDown(e, room, 'move-poly-vertex', vIdx)}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        removePolygonVertex(room, vIdx);
                      }}
                    />
                  ))}
                </>
                );
              })()}

              {/* Resize Handle + Circle Radial/Ring Subdivision Handles & Quick-Split Bar */}
              {room.shapeType === 'circle' && (() => {
                const R = Math.max(8, room.radiusPx || 40);
                const showCircleSub =
                  rectToolPanel === 'subdivide' || Boolean(room.circleSubdivision);
                const gapPx =
                  rectToolPanel === 'subdivide'
                    ? Math.max(
                        0,
                        (parseFloat(subdivideGapInput) || 0) *
                          (dimUnit === 'ft' ? 0.3048 : 1) *
                          activeSheet.pixelsPerMeter
                      )
                    : 0;
                const normAngles =
                  circleSubSectors > 1
                    ? normalizeAngleSplitsDeg(circleAngleSplitsDeg, circleSubSectors)
                    : [];
                const normRings =
                  circleSubRings > 1
                    ? normalizeSplits(circleRingSplits, circleSubRings, 0.14)
                    : [];
                const wedges = showCircleSub
                  ? computeSubdividedCircleWedges(
                      room,
                      circleSubSectors,
                      circleSubRings,
                      circleAngleSplitsDeg,
                      circleRingSplits,
                      gapPx
                    )
                  : [];
                const u = 1 / zoom;
                const barRot = -room.rotationDeg - activeSheet.canvasRotationDeg;
                const canSplitCircle = circleSubSectors * circleSubRings > 1;

                return (
                  <g>
                    <circle
                      cx={room.cx + R}
                      cy={room.cy}
                      r={handleRadius}
                      fill="#ffffff"
                      stroke={room.color}
                      strokeWidth={1.6 / zoom}
                      style={{ cursor: 'ew-resize' }}
                      onMouseDown={(e) => handleShapeMouseDown(e, room, 'resize-circle')}
                    />

                    {showCircleSub && (
                      <g>
                        {wedges.map((w, wIdx) => (
                          <g key={`cw_${wIdx}`} style={{ pointerEvents: 'none' }}>
                            <polygon
                              points={w.points.map((p) => `${p.x},${p.y}`).join(' ')}
                              fill={rectToolPanel === 'subdivide' ? 'rgba(6, 182, 212, 0.14)' : 'rgba(6, 182, 212, 0.06)'}
                              stroke="#22d3ee"
                              strokeWidth={1.3 / zoom}
                              strokeDasharray={`${5 / zoom} ${3 / zoom}`}
                            />
                            {R * zoom > 46 && wedges.length <= 16 && (
                              <text
                                x={w.cx}
                                y={w.cy + 3 / zoom}
                                textAnchor="middle"
                                fill="#cffafe"
                                fontSize={8.5 / zoom}
                                fontFamily="JetBrains Mono, monospace"
                                transform={`rotate(${barRot}, ${w.cx}, ${w.cy})`}
                              >
                                S{wIdx + 1}
                              </text>
                            )}
                          </g>
                        ))}

                        {/* Draggable Concentric Ring Handles along -45° */}
                        {normRings.map((rf, rIdx) => {
                          const rr = rf * R;
                          const hx = room.cx + Math.cos(-Math.PI / 4) * rr;
                          const hy = room.cy + Math.sin(-Math.PI / 4) * rr;
                          return (
                            <g key={`c_ring_${rIdx}`}>
                              <circle
                                cx={room.cx}
                                cy={room.cy}
                                r={rr}
                                fill="none"
                                stroke="#22d3ee"
                                strokeWidth={1.8 / zoom}
                                style={{ pointerEvents: 'none' }}
                              />
                              <circle
                                cx={hx}
                                cy={hy}
                                r={5.5 / zoom}
                                fill="#0f172a"
                                stroke="#22d3ee"
                                strokeWidth={1.7 / zoom}
                                style={{ cursor: 'nesw-resize' }}
                                onMouseDown={(e) =>
                                  handleShapeMouseDown(e, room, 'slide-circle-ring', rIdx)
                                }
                              />
                            </g>
                          );
                        })}

                        {/* Draggable Radial Ray Angle Handles */}
                        {normAngles.map((deg, aIdx) => {
                          const rad = (deg * Math.PI) / 180;
                          const x2 = room.cx + Math.cos(rad) * R;
                          const y2 = room.cy + Math.sin(rad) * R;
                          const hx = room.cx + Math.cos(rad) * (R * 0.78);
                          const hy = room.cy + Math.sin(rad) * (R * 0.78);
                          return (
                            <g
                              key={`c_ang_${aIdx}`}
                              style={{ cursor: 'grab' }}
                              onMouseDown={(e) =>
                                handleShapeMouseDown(e, room, 'slide-circle-angle', aIdx)
                              }
                            >
                              <line
                                x1={room.cx}
                                y1={room.cy}
                                x2={x2}
                                y2={y2}
                                stroke="transparent"
                                strokeWidth={12 / zoom}
                              />
                              <line
                                x1={room.cx}
                                y1={room.cy}
                                x2={x2}
                                y2={y2}
                                stroke="#22d3ee"
                                strokeWidth={2 / zoom}
                              />
                              <circle
                                cx={hx}
                                cy={hy}
                                r={5.5 / zoom}
                                fill="#0f172a"
                                stroke="#22d3ee"
                                strokeWidth={1.7 / zoom}
                              />
                              <circle
                                cx={hx}
                                cy={hy}
                                r={2 / zoom}
                                fill="#67e8f9"
                                style={{ pointerEvents: 'none' }}
                              />
                            </g>
                          );
                        })}

                        {/* On-Shape Floating Circle Subdivision Stepper */}
                        <g transform={`translate(${room.cx}, ${room.cy + R + 24 * u}) rotate(${barRot})`}>
                          <rect
                            x={-110 * u}
                            y={-11 * u}
                            width={220 * u}
                            height={22 * u}
                            rx={5 * u}
                            fill="rgba(15, 23, 42, 0.94)"
                            stroke="#22d3ee"
                            strokeWidth={1.1 * u}
                            onMouseDown={(e) => e.stopPropagation()}
                          />
                          <text x={-100 * u} y={3.5 * u} fill="#94a3b8" fontSize={8.5 * u} fontFamily="JetBrains Mono, monospace" style={{ pointerEvents: 'none' }}>Sec</text>
                          <g style={{ cursor: 'pointer' }} onMouseDown={(e) => { e.stopPropagation(); updateCircleSectors(circleSubSectors - 1, room); }}>
                            <rect x={-78 * u} y={-7.5 * u} width={14 * u} height={15 * u} rx={3 * u} fill="#1e293b" stroke="#475569" strokeWidth={0.8 * u} />
                            <text x={-71 * u} y={3 * u} textAnchor="middle" fill="#e2e8f0" fontSize={10 * u} fontFamily="JetBrains Mono, monospace">-</text>
                          </g>
                          <text x={-55 * u} y={3.5 * u} textAnchor="middle" fill="#67e8f9" fontSize={9.5 * u} fontWeight="700" fontFamily="JetBrains Mono, monospace" style={{ pointerEvents: 'none' }}>{circleSubSectors}</text>
                          <g style={{ cursor: 'pointer' }} onMouseDown={(e) => { e.stopPropagation(); updateCircleSectors(circleSubSectors + 1, room); }}>
                            <rect x={-46 * u} y={-7.5 * u} width={14 * u} height={15 * u} rx={3 * u} fill="#1e293b" stroke="#475569" strokeWidth={0.8 * u} />
                            <text x={-39 * u} y={3 * u} textAnchor="middle" fill="#e2e8f0" fontSize={10 * u} fontFamily="JetBrains Mono, monospace">+</text>
                          </g>
                          <text x={-24 * u} y={3.5 * u} fill="#94a3b8" fontSize={8.5 * u} fontFamily="JetBrains Mono, monospace" style={{ pointerEvents: 'none' }}>Rng</text>
                          <g style={{ cursor: 'pointer' }} onMouseDown={(e) => { e.stopPropagation(); updateCircleRings(circleSubRings - 1, room); }}>
                            <rect x={-2 * u} y={-7.5 * u} width={14 * u} height={15 * u} rx={3 * u} fill="#1e293b" stroke="#475569" strokeWidth={0.8 * u} />
                            <text x={5 * u} y={3 * u} textAnchor="middle" fill="#e2e8f0" fontSize={10 * u} fontFamily="JetBrains Mono, monospace">-</text>
                          </g>
                          <text x={20 * u} y={3.5 * u} textAnchor="middle" fill="#67e8f9" fontSize={9.5 * u} fontWeight="700" fontFamily="JetBrains Mono, monospace" style={{ pointerEvents: 'none' }}>{circleSubRings}</text>
                          <g style={{ cursor: 'pointer' }} onMouseDown={(e) => { e.stopPropagation(); updateCircleRings(circleSubRings + 1, room); }}>
                            <rect x={28 * u} y={-7.5 * u} width={14 * u} height={15 * u} rx={3 * u} fill="#1e293b" stroke="#475569" strokeWidth={0.8 * u} />
                            <text x={35 * u} y={3 * u} textAnchor="middle" fill="#e2e8f0" fontSize={10 * u} fontFamily="JetBrains Mono, monospace">+</text>
                          </g>
                          <g
                            style={{ cursor: canSplitCircle ? 'pointer' : 'not-allowed', opacity: canSplitCircle ? 1 : 0.45 }}
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              if (canSplitCircle) handleSubdivideSelectedShape();
                            }}
                          >
                            <rect x={48 * u} y={-7.5 * u} width={54 * u} height={15 * u} rx={3 * u} fill="#0891b2" stroke="#22d3ee" strokeWidth={0.8 * u} />
                            <text x={75 * u} y={3 * u} textAnchor="middle" fill="#ffffff" fontSize={8.5 * u} fontWeight="700" fontFamily="Plus Jakarta Sans, sans-serif">
                              Split ({circleSubSectors * circleSubRings})
                            </text>
                          </g>
                        </g>
                      </g>
                    )}
                  </g>
                );
              })()}

              {/* Always-Visible Live Subdivide Grid, Manual Sliding Handles & Inline Canvas Controls on Selected Rectangle */}
              {room.shapeType === 'rect' &&
                (() => {
                  const totalW = room.widthPx || 40;
                  const totalH = room.heightPx || 40;
                  const gapPx =
                    rectToolPanel === 'subdivide'
                      ? Math.max(
                          0,
                          (parseFloat(subdivideGapInput) || 0) *
                            (dimUnit === 'ft' ? 0.3048 : 1) *
                            activeSheet.pixelsPerMeter
                        )
                      : 0;
                  const cells = computeSubdividedRectsWithSplits(
                    room,
                    subdivideColSplits,
                    subdivideRowSplits,
                    subdivideCols,
                    subdivideRows,
                    gapPx
                  );
                  const normCols = normalizeSplits(subdivideColSplits, subdivideCols);
                  const normRows = normalizeSplits(subdivideRowSplits, subdivideRows);
                  const rad = (-room.rotationDeg * Math.PI) / 180;
                  const isSectionExtrude = rectToolPanel === 'extrude' && extrudeProfile === 'section';
                  const isSubdividePanel = rectToolPanel === 'subdivide';
                  const selectedSet = new Set(extrudeSelectedSections);
                  const barY =
                    room.cy + totalH / 2 + (rectToolPanel === 'extrude' ? 46 : 26) / zoom;
                  const barRot = -room.rotationDeg - activeSheet.canvasRotationDeg;
                  const canSplitNow = subdivideCols * subdivideRows > 1;
                  const u = 1 / zoom;

                  return (
                    <g>
                      {cells.map((cell, cIdx) => {
                        const localCx = cell.cx - room.cx;
                        const localCy = cell.cy - room.cy;
                        const lx = localCx * Math.cos(rad) - localCy * Math.sin(rad);
                        const ly = localCx * Math.sin(rad) + localCy * Math.cos(rad);
                        const touchesSide =
                          isSectionExtrude &&
                          ((extrudeSide === 'top' && cell.row === 0 && selectedSet.has(cell.col)) ||
                            (extrudeSide === 'bottom' &&
                              cell.row === subdivideRows - 1 &&
                              selectedSet.has(cell.col)) ||
                            (extrudeSide === 'left' && cell.col === 0 && selectedSet.has(cell.row)) ||
                            (extrudeSide === 'right' &&
                              cell.col === subdivideCols - 1 &&
                              selectedSet.has(cell.row)));

                        return (
                          <g
                            key={`sub_prev_${cIdx}`}
                            style={{
                              cursor: isSectionExtrude ? 'pointer' : 'default',
                              pointerEvents: isSectionExtrude ? 'auto' : 'none',
                            }}
                            onMouseDown={(e) => {
                              if (!isSectionExtrude) return;
                              e.stopPropagation();
                              handleSelectGridCellForExtrude(cell.row, cell.col, e.shiftKey);
                            }}
                          >
                            <rect
                              x={room.cx + lx - cell.widthPx / 2}
                              y={room.cy + ly - cell.heightPx / 2}
                              width={cell.widthPx}
                              height={cell.heightPx}
                              fill={
                                touchesSide
                                  ? 'rgba(245, 158, 11, 0.28)'
                                  : isSubdividePanel
                                  ? 'rgba(6, 182, 212, 0.14)'
                                  : 'rgba(6, 182, 212, 0.05)'
                              }
                              stroke={touchesSide ? '#fbbf24' : '#22d3ee'}
                              strokeWidth={(touchesSide ? 2.1 : 1.2) / zoom}
                              strokeDasharray={`${5 / zoom} ${3 / zoom}`}
                            />
                            {cell.widthPx * zoom > 44 && cell.heightPx * zoom > 28 && (isSubdividePanel || isSectionExtrude) && (
                              <text
                                x={room.cx + lx}
                                y={room.cy + ly + 3 / zoom}
                                textAnchor="middle"
                                fill={touchesSide ? '#fef3c7' : '#cffafe'}
                                fontSize={8.5 / zoom}
                                fontFamily="JetBrains Mono, monospace"
                                style={{ pointerEvents: 'none' }}
                              >
                                {(cell.widthPx / activeSheet.pixelsPerMeter).toFixed(1)}×
                                {(cell.heightPx / activeSheet.pixelsPerMeter).toFixed(1)}m
                              </text>
                            )}
                          </g>
                        );
                      })}

                      {/* Manually Slidable Vertical Subdivide Dividers */}
                      {normCols.map((frac, sIdx) => {
                        const xPos = room.cx - totalW / 2 + frac * totalW;
                        const yTop = room.cy - totalH / 2;
                        const yBot = room.cy + totalH / 2;
                        return (
                          <g
                            key={`slide_c_${sIdx}`}
                            style={{ cursor: 'ew-resize' }}
                            onMouseDown={(e) =>
                              handleShapeMouseDown(e, room, 'slide-subdivide-col', sIdx)
                            }
                          >
                            <line
                              x1={xPos}
                              y1={yTop}
                              x2={xPos}
                              y2={yBot}
                              stroke="transparent"
                              strokeWidth={12 / zoom}
                            />
                            <line
                              x1={xPos}
                              y1={yTop}
                              x2={xPos}
                              y2={yBot}
                              stroke="#22d3ee"
                              strokeWidth={2 / zoom}
                            />
                            <rect
                              x={xPos - 5 / zoom}
                              y={room.cy - 11 / zoom}
                              width={10 / zoom}
                              height={22 / zoom}
                              rx={4 / zoom}
                              fill="#0f172a"
                              stroke="#22d3ee"
                              strokeWidth={1.6 / zoom}
                            />
                            <line
                              x1={xPos - 1.5 / zoom}
                              y1={room.cy - 5 / zoom}
                              x2={xPos - 1.5 / zoom}
                              y2={room.cy + 5 / zoom}
                              stroke="#67e8f9"
                              strokeWidth={1 / zoom}
                            />
                            <line
                              x1={xPos + 1.5 / zoom}
                              y1={room.cy - 5 / zoom}
                              x2={xPos + 1.5 / zoom}
                              y2={room.cy + 5 / zoom}
                              stroke="#67e8f9"
                              strokeWidth={1 / zoom}
                            />
                          </g>
                        );
                      })}

                      {/* Manually Slidable Horizontal Subdivide Dividers */}
                      {normRows.map((frac, sIdx) => {
                        const yPos = room.cy - totalH / 2 + frac * totalH;
                        const xLeft = room.cx - totalW / 2;
                        const xRight = room.cx + totalW / 2;
                        return (
                          <g
                            key={`slide_r_${sIdx}`}
                            style={{ cursor: 'ns-resize' }}
                            onMouseDown={(e) =>
                              handleShapeMouseDown(e, room, 'slide-subdivide-row', sIdx)
                            }
                          >
                            <line
                              x1={xLeft}
                              y1={yPos}
                              x2={xRight}
                              y2={yPos}
                              stroke="transparent"
                              strokeWidth={12 / zoom}
                            />
                            <line
                              x1={xLeft}
                              y1={yPos}
                              x2={xRight}
                              y2={yPos}
                              stroke="#22d3ee"
                              strokeWidth={2 / zoom}
                            />
                            <rect
                              x={room.cx - 11 / zoom}
                              y={yPos - 5 / zoom}
                              width={22 / zoom}
                              height={10 / zoom}
                              rx={4 / zoom}
                              fill="#0f172a"
                              stroke="#22d3ee"
                              strokeWidth={1.6 / zoom}
                            />
                            <line
                              x1={room.cx - 5 / zoom}
                              y1={yPos - 1.5 / zoom}
                              x2={room.cx + 5 / zoom}
                              y2={yPos - 1.5 / zoom}
                              stroke="#67e8f9"
                              strokeWidth={1 / zoom}
                            />
                            <line
                              x1={room.cx - 5 / zoom}
                              y1={yPos + 1.5 / zoom}
                              x2={room.cx + 5 / zoom}
                              y2={yPos + 1.5 / zoom}
                              stroke="#67e8f9"
                              strokeWidth={1 / zoom}
                            />
                          </g>
                        );
                      })}

                      {/* On-Shape Floating Subdivision Stepper & Quick-Split Bar */}
                      <g transform={`translate(${room.cx}, ${barY}) rotate(${barRot})`}>
                        <rect
                          x={-114 * u}
                          y={-11 * u}
                          width={228 * u}
                          height={22 * u}
                          rx={5 * u}
                          fill="rgba(15, 23, 42, 0.94)"
                          stroke="#22d3ee"
                          strokeWidth={1.1 * u}
                          onMouseDown={(e) => e.stopPropagation()}
                        />
                        {/* Columns - / + */}
                        <text
                          x={-104 * u}
                          y={3.5 * u}
                          fill="#94a3b8"
                          fontSize={9 * u}
                          fontFamily="JetBrains Mono, monospace"
                          style={{ pointerEvents: 'none' }}
                        >
                          C
                        </text>
                        <g
                          style={{ cursor: 'pointer' }}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            updateSubdivideCols(subdivideCols - 1, room);
                          }}
                        >
                          <rect
                            x={-94 * u}
                            y={-7.5 * u}
                            width={14 * u}
                            height={15 * u}
                            rx={3 * u}
                            fill="#1e293b"
                            stroke="#475569"
                            strokeWidth={0.8 * u}
                          />
                          <text x={-87 * u} y={3 * u} textAnchor="middle" fill="#e2e8f0" fontSize={10 * u} fontFamily="JetBrains Mono, monospace">-</text>
                        </g>
                        <text
                          x={-71 * u}
                          y={3.5 * u}
                          textAnchor="middle"
                          fill="#67e8f9"
                          fontSize={9.5 * u}
                          fontWeight="700"
                          fontFamily="JetBrains Mono, monospace"
                          style={{ pointerEvents: 'none' }}
                        >
                          {subdivideCols}
                        </text>
                        <g
                          style={{ cursor: 'pointer' }}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            updateSubdivideCols(subdivideCols + 1, room);
                          }}
                        >
                          <rect
                            x={-62 * u}
                            y={-7.5 * u}
                            width={14 * u}
                            height={15 * u}
                            rx={3 * u}
                            fill="#1e293b"
                            stroke="#475569"
                            strokeWidth={0.8 * u}
                          />
                          <text x={-55 * u} y={3 * u} textAnchor="middle" fill="#e2e8f0" fontSize={10 * u} fontFamily="JetBrains Mono, monospace">+</text>
                        </g>

                        {/* Rows - / + */}
                        <text
                          x={-40 * u}
                          y={3.5 * u}
                          fill="#94a3b8"
                          fontSize={9 * u}
                          fontFamily="JetBrains Mono, monospace"
                          style={{ pointerEvents: 'none' }}
                        >
                          R
                        </text>
                        <g
                          style={{ cursor: 'pointer' }}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            updateSubdivideRows(subdivideRows - 1, room);
                          }}
                        >
                          <rect
                            x={-30 * u}
                            y={-7.5 * u}
                            width={14 * u}
                            height={15 * u}
                            rx={3 * u}
                            fill="#1e293b"
                            stroke="#475569"
                            strokeWidth={0.8 * u}
                          />
                          <text x={-23 * u} y={3 * u} textAnchor="middle" fill="#e2e8f0" fontSize={10 * u} fontFamily="JetBrains Mono, monospace">-</text>
                        </g>
                        <text
                          x={-7 * u}
                          y={3.5 * u}
                          textAnchor="middle"
                          fill="#67e8f9"
                          fontSize={9.5 * u}
                          fontWeight="700"
                          fontFamily="JetBrains Mono, monospace"
                          style={{ pointerEvents: 'none' }}
                        >
                          {subdivideRows}
                        </text>
                        <g
                          style={{ cursor: 'pointer' }}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            updateSubdivideRows(subdivideRows + 1, room);
                          }}
                        >
                          <rect
                            x={2 * u}
                            y={-7.5 * u}
                            width={14 * u}
                            height={15 * u}
                            rx={3 * u}
                            fill="#1e293b"
                            stroke="#475569"
                            strokeWidth={0.8 * u}
                          />
                          <text x={9 * u} y={3 * u} textAnchor="middle" fill="#e2e8f0" fontSize={10 * u} fontFamily="JetBrains Mono, monospace">+</text>
                        </g>

                        {/* Split action button */}
                        <g
                          style={{ cursor: canSplitNow ? 'pointer' : 'not-allowed', opacity: canSplitNow ? 1 : 0.45 }}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            if (canSplitNow) {
                              handleSubdivideRect(subdivideCols, subdivideRows);
                            }
                          }}
                        >
                          <rect
                            x={22 * u}
                            y={-7.5 * u}
                            width={46 * u}
                            height={15 * u}
                            rx={3 * u}
                            fill="#0891b2"
                            stroke="#22d3ee"
                            strokeWidth={0.8 * u}
                          />
                          <text
                            x={45 * u}
                            y={3 * u}
                            textAnchor="middle"
                            fill="#ffffff"
                            fontSize={8.5 * u}
                            fontWeight="700"
                            fontFamily="Plus Jakarta Sans, sans-serif"
                          >
                            Split ({subdivideCols * subdivideRows})
                          </text>
                        </g>

                        {/* Quick Extrude toggle */}
                        <g
                          style={{ cursor: 'pointer' }}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setRectToolPanel((p) => (p === 'extrude' ? 'none' : 'extrude'));
                          }}
                        >
                          <rect
                            x={73 * u}
                            y={-7.5 * u}
                            width={35 * u}
                            height={15 * u}
                            rx={3 * u}
                            fill={rectToolPanel === 'extrude' ? '#d97706' : '#1e293b'}
                            stroke="#f59e0b"
                            strokeWidth={0.8 * u}
                          />
                          <text
                            x={90.5 * u}
                            y={3 * u}
                            textAnchor="middle"
                            fill={rectToolPanel === 'extrude' ? '#ffffff' : '#fcd34d'}
                            fontSize={8.5 * u}
                            fontWeight="700"
                            fontFamily="Plus Jakarta Sans, sans-serif"
                          >
                            Ext
                          </text>
                        </g>
                      </g>
                    </g>
                  );
                })()}

              {/* Interactive Canvas Extrude Arrow Handles on Rectangle (Per-Section when in Subdivided Section mode, or 4 Faces) */}
              {room.shapeType === 'rect' && rectToolPanel === 'extrude' && (() => {
                const w = room.widthPx || 40;
                const h = room.heightPx || 40;
                const hw = w / 2;
                const hh = h / 2;
                const offset = 20 / zoom;
                const arrowSz = 8 / zoom;

                if (extrudeProfile === 'section' && (subdivideCols > 1 || subdivideRows > 1)) {
                  const uBounds = buildSplitBounds(subdivideColSplits, subdivideCols);
                  const vBounds = buildSplitBounds(subdivideRowSplits, subdivideRows);
                  const selectedSet = new Set(extrudeSelectedSections);
                  const handles: {
                    side: RectSide;
                    secIdx: number;
                    x: number;
                    y: number;
                    rot: number;
                    cur: string;
                    segX1: number;
                    segY1: number;
                    segX2: number;
                    segY2: number;
                  }[] = [];

                  for (let c = 0; c < subdivideCols; c++) {
                    const x1 = room.cx - hw + uBounds[c] * w;
                    const x2 = room.cx - hw + uBounds[c + 1] * w;
                    const mx = (x1 + x2) / 2;
                    handles.push({
                      side: 'top',
                      secIdx: c,
                      x: mx,
                      y: room.cy - hh - offset,
                      rot: -90,
                      cur: 'ns-resize',
                      segX1: x1 + 2 / zoom,
                      segY1: room.cy - hh,
                      segX2: x2 - 2 / zoom,
                      segY2: room.cy - hh,
                    });
                    handles.push({
                      side: 'bottom',
                      secIdx: c,
                      x: mx,
                      y: room.cy + hh + offset,
                      rot: 90,
                      cur: 'ns-resize',
                      segX1: x1 + 2 / zoom,
                      segY1: room.cy + hh,
                      segX2: x2 - 2 / zoom,
                      segY2: room.cy + hh,
                    });
                  }
                  for (let r = 0; r < subdivideRows; r++) {
                    const y1 = room.cy - hh + vBounds[r] * h;
                    const y2 = room.cy - hh + vBounds[r + 1] * h;
                    const my = (y1 + y2) / 2;
                    handles.push({
                      side: 'right',
                      secIdx: r,
                      x: room.cx + hw + offset,
                      y: my,
                      rot: 0,
                      cur: 'ew-resize',
                      segX1: room.cx + hw,
                      segY1: y1 + 2 / zoom,
                      segX2: room.cx + hw,
                      segY2: y2 - 2 / zoom,
                    });
                    handles.push({
                      side: 'left',
                      secIdx: r,
                      x: room.cx - hw - offset,
                      y: my,
                      rot: 180,
                      cur: 'ew-resize',
                      segX1: room.cx - hw,
                      segY1: y1 + 2 / zoom,
                      segX2: room.cx - hw,
                      segY2: y2 - 2 / zoom,
                    });
                  }

                  return (
                    <g>
                      {handles.map((sh) => {
                        const isActiveSec = extrudeSide === sh.side && selectedSet.has(sh.secIdx);
                        return (
                          <g key={`ext_sec_${sh.side}_${sh.secIdx}`}>
                            <line
                              x1={sh.segX1}
                              y1={sh.segY1}
                              x2={sh.segX2}
                              y2={sh.segY2}
                              stroke={isActiveSec ? '#fbbf24' : '#38bdf8'}
                              strokeWidth={(isActiveSec ? 4.2 : 2) / zoom}
                              strokeLinecap="round"
                            />
                            <g
                              transform={`translate(${sh.x}, ${sh.y}) rotate(${sh.rot})`}
                              style={{ cursor: sh.cur }}
                              onMouseDown={(e) =>
                                handleShapeMouseDown(e, room, 'extrude-rect-edge', sh.secIdx, sh.side)
                              }
                            >
                              <circle
                                cx={0}
                                cy={0}
                                r={arrowSz * 1.05}
                                fill={isActiveSec ? '#f59e0b' : '#0f172a'}
                                stroke={isActiveSec ? '#fef3c7' : '#fbbf24'}
                                strokeWidth={1.6 / zoom}
                              />
                              <polygon
                                points={`${arrowSz * 0.55},0 ${-arrowSz * 0.42},${-arrowSz * 0.44} ${-arrowSz * 0.42},${arrowSz * 0.44}`}
                                fill={isActiveSec ? '#0f172a' : '#fbbf24'}
                              />
                            </g>
                          </g>
                        );
                      })}
                    </g>
                  );
                }

                const sideHandles: { side: RectSide; x: number; y: number; rot: number; cur: string }[] = [
                  { side: 'top', x: room.cx, y: room.cy - hh - offset, rot: -90, cur: 'ns-resize' },
                  { side: 'right', x: room.cx + hw + offset, y: room.cy, rot: 0, cur: 'ew-resize' },
                  { side: 'bottom', x: room.cx, y: room.cy + hh + offset, rot: 90, cur: 'ns-resize' },
                  { side: 'left', x: room.cx - hw - offset, y: room.cy, rot: 180, cur: 'ew-resize' },
                ];
                return (
                  <g>
                    {sideHandles.map((sh) => {
                      const isActiveSide = extrudeSide === sh.side;
                      return (
                        <g
                          key={`ext_h_${sh.side}`}
                          transform={`translate(${sh.x}, ${sh.y}) rotate(${sh.rot})`}
                          style={{ cursor: sh.cur }}
                          onMouseDown={(e) =>
                            handleShapeMouseDown(e, room, 'extrude-rect-edge', undefined, sh.side)
                          }
                        >
                          <circle
                            cx={0}
                            cy={0}
                            r={arrowSz * 1.15}
                            fill={isActiveSide ? '#f59e0b' : '#0f172a'}
                            stroke="#fbbf24"
                            strokeWidth={1.6 / zoom}
                          />
                          <polygon
                            points={`${arrowSz * 0.6},0 ${-arrowSz * 0.45},${-arrowSz * 0.48} ${-arrowSz * 0.45},${arrowSz * 0.48}`}
                            fill={isActiveSide ? '#0f172a' : '#fbbf24'}
                          />
                        </g>
                      );
                    })}
                  </g>
                );
              })()}

              {/* Polygon Grid Subdivision Overlay + Edge Section Split Handles + Extrude Arrows + Inline Bar */}
              {room.shapeType === 'polygon' &&
                room.points &&
                room.points.length >= 3 &&
                (() => {
                  const pts = room.points;
                  const n = pts.length;
                  const activeIdx = ((polyExtrudeEdgeIdx % n) + n) % n;
                  let sArea = 0;
                  let polyMaxY = -Infinity;
                  for (let i = 0; i < n; i++) {
                    const p1 = pts[i];
                    const p2 = pts[(i + 1) % n];
                    sArea += p1.x * p2.y - p2.x * p1.y;
                    if (p1.y > polyMaxY) polyMaxY = p1.y;
                  }
                  const areaSign = sArea >= 0 ? 1 : -1;
                  const bounds = buildSplitBounds(polyExtrudeSplits, polyExtrudeSectionCount);
                  const normPolySplits = normalizeSplits(polyExtrudeSplits, polyExtrudeSectionCount);
                  const selectedSet = new Set(polyExtrudeSelectedSections);
                  const arrowSz = 7.5 / zoom;
                  const offset = 18 / zoom;
                  const isPolyExtrude = rectToolPanel === 'extrude';
                  const isPolySubdivide = rectToolPanel === 'subdivide';
                  const showPolyGrid = isPolySubdivide || Boolean(room.subdivision);
                  const u = 1 / zoom;
                  const polyBarY = polyMaxY + (isPolyExtrude ? 36 : 24) * u;
                  const barRot = -room.rotationDeg - activeSheet.canvasRotationDeg;

                  const polyBox = getWorldPolygonBoundingBox(pts);
                  const polyTotalW = Math.max(12, polyBox.maxX - polyBox.minX);
                  const polyTotalH = Math.max(12, polyBox.maxY - polyBox.minY);
                  const normGridCols = normalizeSplits(subdivideColSplits, subdivideCols);
                  const normGridRows = normalizeSplits(subdivideRowSplits, subdivideRows);
                  const polyGapPx = isPolySubdivide
                    ? Math.max(
                        0,
                        (parseFloat(subdivideGapInput) || 0) *
                          (dimUnit === 'ft' ? 0.3048 : 1) *
                          activeSheet.pixelsPerMeter
                      )
                    : 0;
                  const polyGridCells = showPolyGrid
                    ? computeSubdividedPolygonsWithSplits(
                        room,
                        subdivideColSplits,
                        subdivideRowSplits,
                        subdivideCols,
                        subdivideRows,
                        polyGapPx
                      )
                    : [];
                  const canSplitPolyGrid = subdivideCols * subdivideRows > 1 && polyGridCells.length > 1;

                  return (
                    <g>
                      {/* Polygon Grid Subdivision Preview + Slidable Handles (visible in Subdivision mode or on extruded subdivided polygons) */}
                      {showPolyGrid && (
                        <g>
                          {polyGridCells.map((cell, cIdx) => {
                            const worldCellPts = cell.points.map((cp) => {
                              const offsetPt = rotatePointAround(
                                { x: cell.cx + (cp.x - cell.cx), y: cell.cy + (cp.y - cell.cy) },
                                { x: cell.cx, y: cell.cy },
                                cell.rotationDeg
                              );
                              return rotatePointAround(
                                offsetPt,
                                { x: room.cx, y: room.cy },
                                -room.rotationDeg
                              );
                            });
                            const cellMid = {
                              x: worldCellPts.reduce((s, p) => s + p.x, 0) / worldCellPts.length,
                              y: worldCellPts.reduce((s, p) => s + p.y, 0) / worldCellPts.length,
                            };
                            return (
                              <g key={`pgrid_${cIdx}`} style={{ pointerEvents: 'none' }}>
                                <polygon
                                  points={worldCellPts.map((p) => `${p.x},${p.y}`).join(' ')}
                                  fill={isPolySubdivide ? 'rgba(6, 182, 212, 0.14)' : 'rgba(6, 182, 212, 0.05)'}
                                  stroke="#22d3ee"
                                  strokeWidth={1.2 / zoom}
                                  strokeDasharray={`${5 / zoom} ${3 / zoom}`}
                                />
                                {cell.widthPx * zoom > 44 && cell.heightPx * zoom > 28 && isPolySubdivide && (
                                  <text
                                    x={cellMid.x}
                                    y={cellMid.y + 3 / zoom}
                                    textAnchor="middle"
                                    fill="#cffafe"
                                    fontSize={8.5 / zoom}
                                    fontFamily="JetBrains Mono, monospace"
                                    transform={`rotate(${barRot}, ${cellMid.x}, ${cellMid.y})`}
                                  >
                                    {(cell.widthPx / activeSheet.pixelsPerMeter).toFixed(1)}×
                                    {(cell.heightPx / activeSheet.pixelsPerMeter).toFixed(1)}m
                                  </text>
                                )}
                              </g>
                            );
                          })}

                          {/* Draggable Vertical Grid Split Handles */}
                          {normGridCols.map((frac, sIdx) => {
                            const xPos = polyBox.minX + frac * polyTotalW;
                            const midY = (polyBox.minY + polyBox.maxY) / 2;
                            return (
                              <g
                                key={`pslide_c_${sIdx}`}
                                style={{ cursor: 'ew-resize' }}
                                onMouseDown={(e) =>
                                  handleShapeMouseDown(e, room, 'slide-subdivide-col', sIdx)
                                }
                              >
                                <line x1={xPos} y1={polyBox.minY} x2={xPos} y2={polyBox.maxY} stroke="transparent" strokeWidth={12 / zoom} />
                                <line x1={xPos} y1={polyBox.minY} x2={xPos} y2={polyBox.maxY} stroke="#22d3ee" strokeWidth={1.8 / zoom} strokeDasharray={isPolySubdivide ? undefined : `${4 / zoom} ${2 / zoom}`} />
                                <rect x={xPos - 5 / zoom} y={midY - 10 / zoom} width={10 / zoom} height={20 / zoom} rx={4 / zoom} fill="#0f172a" stroke="#22d3ee" strokeWidth={1.5 / zoom} />
                                <line x1={xPos - 1.5 / zoom} y1={midY - 4 / zoom} x2={xPos - 1.5 / zoom} y2={midY + 4 / zoom} stroke="#67e8f9" strokeWidth={1 / zoom} />
                                <line x1={xPos + 1.5 / zoom} y1={midY - 4 / zoom} x2={xPos + 1.5 / zoom} y2={midY + 4 / zoom} stroke="#67e8f9" strokeWidth={1 / zoom} />
                              </g>
                            );
                          })}

                          {/* Draggable Horizontal Grid Split Handles */}
                          {normGridRows.map((frac, sIdx) => {
                            const yPos = polyBox.minY + frac * polyTotalH;
                            const midX = (polyBox.minX + polyBox.maxX) / 2;
                            return (
                              <g
                                key={`pslide_r_${sIdx}`}
                                style={{ cursor: 'ns-resize' }}
                                onMouseDown={(e) =>
                                  handleShapeMouseDown(e, room, 'slide-subdivide-row', sIdx)
                                }
                              >
                                <line x1={polyBox.minX} y1={yPos} x2={polyBox.maxX} y2={yPos} stroke="transparent" strokeWidth={12 / zoom} />
                                <line x1={polyBox.minX} y1={yPos} x2={polyBox.maxX} y2={yPos} stroke="#22d3ee" strokeWidth={1.8 / zoom} strokeDasharray={isPolySubdivide ? undefined : `${4 / zoom} ${2 / zoom}`} />
                                <rect x={midX - 10 / zoom} y={yPos - 5 / zoom} width={20 / zoom} height={10 / zoom} rx={4 / zoom} fill="#0f172a" stroke="#22d3ee" strokeWidth={1.5 / zoom} />
                                <line x1={midX - 4 / zoom} y1={yPos - 1.5 / zoom} x2={midX + 4 / zoom} y2={yPos - 1.5 / zoom} stroke="#67e8f9" strokeWidth={1 / zoom} />
                                <line x1={midX - 4 / zoom} y1={yPos + 1.5 / zoom} x2={midX + 4 / zoom} y2={yPos + 1.5 / zoom} stroke="#67e8f9" strokeWidth={1 / zoom} />
                              </g>
                            );
                          })}
                        </g>
                      )}

                      {/* Clickable Edge Selector Strips on all edges */}
                      {pts.map((a, idx) => {
                        const b = pts[(idx + 1) % n];
                        const isSelEdge = idx === activeIdx;
                        return (
                          <line
                            key={`poly_ext_sel_${idx}`}
                            x1={a.x}
                            y1={a.y}
                            x2={b.x}
                            y2={b.y}
                            stroke={isSelEdge ? (isPolyExtrude ? '#fbbf24' : '#22d3ee') : 'transparent'}
                            strokeWidth={(isSelEdge ? 3.2 : 8) / zoom}
                            style={{ cursor: 'pointer' }}
                            onMouseDown={(e) => {
                              e.stopPropagation();
                              selectPolySubdivisionEdge(idx, room);
                            }}
                          />
                        );
                      })}

                      {/* Active Edge Subdivided Sections + Sliding Split Dots + Outward Extrude Handles */}
                      {(() => {
                        const a = pts[activeIdx];
                        const b = pts[(activeIdx + 1) % n];
                        const dx = b.x - a.x;
                        const dy = b.y - a.y;
                        const len = Math.hypot(dx, dy) || 1;
                        const nx = (dy / len) * areaSign;
                        const ny = (-dx / len) * areaSign;
                        const normalAngleDeg = (Math.atan2(ny, nx) * 180) / Math.PI;

                        return (
                          <>
                            {Array.from({ length: polyExtrudeSectionCount }, (_, secIdx) => {
                              const t0 = bounds[secIdx];
                              const t1 = bounds[secIdx + 1];
                              const tm = (t0 + t1) / 2;
                              const hx = a.x + dx * tm + nx * offset;
                              const hy = a.y + dy * tm + ny * offset;
                              const isSecActive = isPolyExtrude && selectedSet.has(secIdx);
                              return (
                                <g key={`poly_sec_${secIdx}`}>
                                  <line
                                    x1={a.x + dx * t0}
                                    y1={a.y + dy * t0}
                                    x2={a.x + dx * t1}
                                    y2={a.y + dy * t1}
                                    stroke={isSecActive ? '#f59e0b' : secIdx % 2 === 0 ? '#22d3ee' : '#38bdf8'}
                                    strokeWidth={(isSecActive ? 4.5 : 2.6) / zoom}
                                    style={{ pointerEvents: 'none' }}
                                  />
                                  {isPolyExtrude && (
                                    <g
                                      transform={`translate(${hx}, ${hy}) rotate(${normalAngleDeg})`}
                                      style={{ cursor: 'pointer' }}
                                      onMouseDown={(e) =>
                                        handleShapeMouseDown(
                                          e,
                                          room,
                                          'extrude-poly-edge',
                                          secIdx,
                                          undefined,
                                          activeIdx
                                        )
                                      }
                                    >
                                      <circle
                                        cx={0}
                                        cy={0}
                                        r={arrowSz * 1.05}
                                        fill={isSecActive ? '#f59e0b' : '#0f172a'}
                                        stroke={isSecActive ? '#fef3c7' : '#fbbf24'}
                                        strokeWidth={1.6 / zoom}
                                      />
                                      <polygon
                                        points={`${arrowSz * 0.55},0 ${-arrowSz * 0.42},${-arrowSz * 0.44} ${-arrowSz * 0.42},${arrowSz * 0.44}`}
                                        fill={isSecActive ? '#0f172a' : '#fbbf24'}
                                      />
                                    </g>
                                  )}
                                </g>
                              );
                            })}

                            {/* Manually Slidable Split Handles along Selected Polygon Edge */}
                            {normPolySplits.map((frac, spIdx) => {
                              const sx = a.x + dx * frac;
                              const sy = a.y + dy * frac;
                              const edgeAngleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
                              return (
                                <g
                                  key={`poly_split_${spIdx}`}
                                  transform={`translate(${sx}, ${sy}) rotate(${edgeAngleDeg})`}
                                  style={{ cursor: 'grab' }}
                                  onMouseDown={(e) =>
                                    handleShapeMouseDown(
                                      e,
                                      room,
                                      'slide-poly-edge-split',
                                      spIdx,
                                      undefined,
                                      activeIdx
                                    )
                                  }
                                >
                                  <rect
                                    x={-5 / zoom}
                                    y={-9 / zoom}
                                    width={10 / zoom}
                                    height={18 / zoom}
                                    rx={4 / zoom}
                                    fill="#0f172a"
                                    stroke="#22d3ee"
                                    strokeWidth={1.7 / zoom}
                                  />
                                  <line
                                    x1={0}
                                    y1={-4.5 / zoom}
                                    x2={0}
                                    y2={4.5 / zoom}
                                    stroke="#67e8f9"
                                    strokeWidth={1.3 / zoom}
                                  />
                                </g>
                              );
                            })}
                          </>
                        );
                      })()}

                      {/* On-Shape Floating Polygon Subdivision & Extrude Stepper */}
                      <g transform={`translate(${room.cx}, ${polyBarY}) rotate(${barRot})`}>
                        <rect
                          x={-152 * u}
                          y={-11 * u}
                          width={304 * u}
                          height={22 * u}
                          rx={5 * u}
                          fill="rgba(15, 23, 42, 0.94)"
                          stroke="#22d3ee"
                          strokeWidth={1.1 * u}
                          onMouseDown={(e) => e.stopPropagation()}
                        />
                        {/* Grid Cols */}
                        <text x={-144 * u} y={3.5 * u} fill="#94a3b8" fontSize={8.5 * u} fontFamily="JetBrains Mono, monospace" style={{ pointerEvents: 'none' }}>C</text>
                        <g style={{ cursor: 'pointer' }} onMouseDown={(e) => { e.stopPropagation(); updateSubdivideCols(subdivideCols - 1, room); }}>
                          <rect x={-135 * u} y={-7.5 * u} width={13 * u} height={15 * u} rx={3 * u} fill="#1e293b" stroke="#475569" strokeWidth={0.8 * u} />
                          <text x={-128.5 * u} y={3 * u} textAnchor="middle" fill="#e2e8f0" fontSize={10 * u} fontFamily="JetBrains Mono, monospace">-</text>
                        </g>
                        <text x={-114 * u} y={3.5 * u} textAnchor="middle" fill="#67e8f9" fontSize={9 * u} fontWeight="700" fontFamily="JetBrains Mono, monospace" style={{ pointerEvents: 'none' }}>{subdivideCols}</text>
                        <g style={{ cursor: 'pointer' }} onMouseDown={(e) => { e.stopPropagation(); updateSubdivideCols(subdivideCols + 1, room); }}>
                          <rect x={-106 * u} y={-7.5 * u} width={13 * u} height={15 * u} rx={3 * u} fill="#1e293b" stroke="#475569" strokeWidth={0.8 * u} />
                          <text x={-99.5 * u} y={3 * u} textAnchor="middle" fill="#e2e8f0" fontSize={10 * u} fontFamily="JetBrains Mono, monospace">+</text>
                        </g>
                        {/* Grid Rows */}
                        <text x={-87 * u} y={3.5 * u} fill="#94a3b8" fontSize={8.5 * u} fontFamily="JetBrains Mono, monospace" style={{ pointerEvents: 'none' }}>R</text>
                        <g style={{ cursor: 'pointer' }} onMouseDown={(e) => { e.stopPropagation(); updateSubdivideRows(subdivideRows - 1, room); }}>
                          <rect x={-78 * u} y={-7.5 * u} width={13 * u} height={15 * u} rx={3 * u} fill="#1e293b" stroke="#475569" strokeWidth={0.8 * u} />
                          <text x={-71.5 * u} y={3 * u} textAnchor="middle" fill="#e2e8f0" fontSize={10 * u} fontFamily="JetBrains Mono, monospace">-</text>
                        </g>
                        <text x={-57 * u} y={3.5 * u} textAnchor="middle" fill="#67e8f9" fontSize={9 * u} fontWeight="700" fontFamily="JetBrains Mono, monospace" style={{ pointerEvents: 'none' }}>{subdivideRows}</text>
                        <g style={{ cursor: 'pointer' }} onMouseDown={(e) => { e.stopPropagation(); updateSubdivideRows(subdivideRows + 1, room); }}>
                          <rect x={-49 * u} y={-7.5 * u} width={13 * u} height={15 * u} rx={3 * u} fill="#1e293b" stroke="#475569" strokeWidth={0.8 * u} />
                          <text x={-42.5 * u} y={3 * u} textAnchor="middle" fill="#e2e8f0" fontSize={10 * u} fontFamily="JetBrains Mono, monospace">+</text>
                        </g>
                        {/* Split Grid */}
                        <g
                          style={{ cursor: canSplitPolyGrid ? 'pointer' : 'not-allowed', opacity: canSplitPolyGrid ? 1 : 0.45 }}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            if (canSplitPolyGrid) handleSubdivideSelectedShape(subdivideCols, subdivideRows);
                          }}
                        >
                          <rect x={-31 * u} y={-7.5 * u} width={38 * u} height={15 * u} rx={3 * u} fill="#0891b2" stroke="#22d3ee" strokeWidth={0.8 * u} />
                          <text x={-12 * u} y={3 * u} textAnchor="middle" fill="#ffffff" fontSize={8 * u} fontWeight="700" fontFamily="Plus Jakarta Sans, sans-serif">
                            Split
                          </text>
                        </g>
                        {/* Edge Sections */}
                        <text
                          x={14 * u}
                          y={3.5 * u}
                          fill="#67e8f9"
                          fontSize={8.5 * u}
                          fontWeight="700"
                          fontFamily="JetBrains Mono, monospace"
                          style={{ pointerEvents: 'none' }}
                        >
                          E{activeIdx + 1}
                        </text>
                        <g
                          style={{ cursor: 'pointer' }}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            updatePolyEdgeSections(polyExtrudeSectionCount - 1, room);
                          }}
                        >
                          <rect x={31 * u} y={-7.5 * u} width={13 * u} height={15 * u} rx={3 * u} fill="#1e293b" stroke="#475569" strokeWidth={0.8 * u} />
                          <text x={37.5 * u} y={3 * u} textAnchor="middle" fill="#e2e8f0" fontSize={10 * u} fontFamily="JetBrains Mono, monospace">-</text>
                        </g>
                        <text
                          x={60 * u}
                          y={3.5 * u}
                          textAnchor="middle"
                          fill="#e2e8f0"
                          fontSize={8.5 * u}
                          fontFamily="JetBrains Mono, monospace"
                          style={{ pointerEvents: 'none' }}
                        >
                          {polyExtrudeSectionCount}S
                        </text>
                        <g
                          style={{ cursor: 'pointer' }}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            updatePolyEdgeSections(polyExtrudeSectionCount + 1, room);
                          }}
                        >
                          <rect x={76 * u} y={-7.5 * u} width={13 * u} height={15 * u} rx={3 * u} fill="#1e293b" stroke="#475569" strokeWidth={0.8 * u} />
                          <text x={82.5 * u} y={3 * u} textAnchor="middle" fill="#e2e8f0" fontSize={10 * u} fontFamily="JetBrains Mono, monospace">+</text>
                        </g>
                        <g
                          style={{ cursor: 'pointer' }}
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setRectToolPanel((p) => (p === 'extrude' ? 'none' : 'extrude'));
                          }}
                        >
                          <rect
                            x={95 * u}
                            y={-7.5 * u}
                            width={50 * u}
                            height={15 * u}
                            rx={3 * u}
                            fill={isPolyExtrude ? '#d97706' : '#1e293b'}
                            stroke="#f59e0b"
                            strokeWidth={0.8 * u}
                          />
                          <text
                            x={120 * u}
                            y={3 * u}
                            textAnchor="middle"
                            fill={isPolyExtrude ? '#ffffff' : '#fcd34d'}
                            fontSize={8.5 * u}
                            fontWeight="700"
                            fontFamily="Plus Jakarta Sans, sans-serif"
                          >
                            Extrude
                          </text>
                        </g>
                      </g>
                    </g>
                  );
                })()}

              {/* Dedicated Center Relocate Grip Handle */}
              <circle
                cx={labelSlot.x}
                cy={labelSlot.y}
                r={5.5 / zoom}
                fill="#f59e0b"
                fillOpacity={0.9}
                stroke="#ffffff"
                strokeWidth={1.5 / zoom}
                style={{ cursor: 'move' }}
                onMouseDown={(e) => {
                  e.stopPropagation();
                  setSelectedRoomIds([room.id]);
                  const pt = clientToImagePoint(e.clientX, e.clientY);
                  if (!pt) return;
                  dragSessionRef.current = {
                    kind: 'move-room',
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    startPan: { ...pan },
                    startImgPt: pt,
                    roomSnapshot: {
                      ...room,
                      points: room.points ? room.points.map((p) => ({ ...p })) : undefined,
                    },
                  };
                }}
              />
            </>
          )}
        </g>
      </g>
    );
  };

  return (
    <div className="space-y-3">
      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,.pdf,application/pdf"
        className="hidden"
        onChange={(e) => {
          handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Compact Page Header */}
      <div className="bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-800 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-xs dark:shadow-none">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
            <span className="font-semibold text-emerald-700 dark:text-emerald-400">Step 1 · Floor Plan Takeoff</span>
            <span aria-hidden="true">·</span>
            <span>CAD Overlay &amp; Auto Label Reader</span>
            {activeSheet && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  {activeSheet.isCalibrated
                    ? `Calibrated ${activeSheet.pixelsPerMeter.toFixed(1)} px/m`
                    : `Default ${activeSheet.pixelsPerMeter.toFixed(0)} px/m`}
                </span>
              </>
            )}
          </div>
          <h2 className="text-sm sm:text-base font-bold text-slate-950 dark:text-white truncate">
            Architectural Floor Plan Room Mapper
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 text-xs font-medium border border-slate-300 dark:border-slate-700 transition-colors whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>{sheets.length > 0 ? 'Add Floor Sheet' : 'Upload Drawing (PDF / Image)'}</span>
          </button>

          {allMappedEntries.length > 0 && (
            <button
              type="button"
              onClick={handleExportTakeoffExcel}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-medium border border-slate-300 dark:border-slate-700 transition-colors whitespace-nowrap"
              title="Download mapped rooms & floor summary Excel"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Export Excel</span>
            </button>
          )}

          <button
            type="button"
            onClick={onSkipToInventory}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white text-xs font-medium border border-slate-300 dark:border-slate-700 transition-colors whitespace-nowrap"
            title="Proceed directly to Step 2 Inventory without a drawing"
          >
            <span>Skip to Inventory</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>

          {allMappedEntries.length > 0 && (
            <button
              type="button"
              onClick={handleSyncToInventory}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold border border-emerald-500 dark:border-emerald-400/30 transition-colors whitespace-nowrap"
              title="Send all mapped rooms, levels & areas (SQMT/Sqft) into Step 2 Inventory"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Send {allMappedEntries.length} Rooms to Inventory</span>
            </button>
          )}
        </div>
      </div>

      {uploadError && (
        <div className="bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-500/40 text-rose-900 dark:text-rose-200 text-xs px-3.5 py-2 rounded-lg flex items-center justify-between gap-2">
          <span>{uploadError}</span>
          <button
            onClick={() => setUploadError(null)}
            className="text-rose-700 dark:text-rose-300 hover:text-rose-950 dark:hover:text-white text-xs shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {storageWarning && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-500/30 text-amber-900 dark:text-amber-200 text-xs px-3.5 py-1.5 rounded-lg">
          {storageWarning}
        </div>
      )}

      {detectedPrintScaleSuggestion && activeSheet && (
        <div className="bg-cyan-50 dark:bg-cyan-950/50 border border-cyan-300 dark:border-cyan-500/40 text-cyan-950 dark:text-cyan-100 text-xs px-3.5 py-2 rounded-lg flex flex-wrap items-center justify-between gap-2">
          <span>
            Detected printed dimensions match a scale of{' '}
            <strong className="font-mono">{detectedPrintScaleSuggestion.ppm} px/m</strong> across{' '}
            {detectedPrintScaleSuggestion.sampleCount} rooms.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                updateActiveSheet({
                  pixelsPerMeter: detectedPrintScaleSuggestion.ppm,
                  isCalibrated: true,
                });
                setDetectedPrintScaleSuggestion(null);
                onNotify?.(
                  `Applied auto-detected scale (${detectedPrintScaleSuggestion.ppm} px/m).`
                );
              }}
              className="px-2.5 py-1 rounded bg-cyan-600 hover:bg-cyan-500 text-white font-semibold"
            >
              Apply Scale
            </button>
            <button
              type="button"
              onClick={() => setDetectedPrintScaleSuggestion(null)}
              className="text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white"
            >
              Ignore
            </button>
          </div>
        </div>
      )}

      {!activeSheet ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingFile(true);
          }}
          onDragLeave={() => setIsDraggingFile(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingFile(false);
            handleFilesSelected(e.dataTransfer.files);
          }}
          className={`border-2 border-dashed rounded-xl p-10 text-center transition-colors min-h-[calc(100vh-215px)] flex flex-col items-center justify-center ${
            isDraggingFile
              ? 'border-emerald-500 dark:border-emerald-400 bg-emerald-50 dark:bg-emerald-950/20'
              : 'border-slate-300 dark:border-slate-700/80 bg-white dark:bg-[#0f172a]'
          }`}
        >
          <div className="max-w-xl mx-auto space-y-4">
            <div className="w-12 h-12 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 flex items-center justify-center mx-auto text-emerald-600 dark:text-emerald-400">
              <FileUp className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-base font-bold text-slate-950 dark:text-white">
                {isLoadingFile
                  ? 'Rendering Architectural Drawing...'
                  : 'Upload Civil Architectural Floor Plan (If Available)'}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Drop PNG, JPG, SVG, or multi-page PDF architectural plans here. Auto-read room labels
                and dimensions or map rooms manually using{' '}
                <strong className="text-slate-900 dark:text-slate-200">Rectangle</strong>,{' '}
                <strong className="text-slate-900 dark:text-slate-200">Polygon</strong>, or{' '}
                <strong className="text-slate-900 dark:text-slate-200">Circle</strong> overlays with drag relocation,
                typed edge sizing, rotation, and direct Inventory sync.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                disabled={isLoadingFile}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
              >
                <Upload className="w-4 h-4" />
                <span>{isLoadingFile ? 'Processing File...' : 'Select Floor Plan File'}</span>
              </button>

              <button
                type="button"
                onClick={onSkipToInventory}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-medium border border-slate-300 dark:border-slate-700 transition-colors"
              >
                <span>No Drawing Available · Go to Inventory</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* WORKSPACE: Left CAD Tool Dock (all tools + shortcuts) | Center Canvas | Right Table & Inspector */
        <div className="flex flex-col lg:flex-row gap-3 items-stretch">
          {/* LEFT SIDE CAD TOOL DOCK: All Floor Plan Tools + Keyboard Shortcuts */}
          <aside
            aria-label="Floor plan tools"
            className="w-full lg:w-[196px] xl:w-[212px] shrink-0 bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-800 rounded-lg p-2.5 flex flex-col gap-2.5 lg:h-[calc(100vh-175px)] lg:overflow-y-auto shadow-xs dark:shadow-none"
          >
            {/* Section 1: Draw & Selection Tools */}
            <div className="space-y-1">
              <div className="flex items-center justify-between px-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Draw &amp; Select
                </span>
                <button
                  type="button"
                  onClick={() => setShowShortcutsHelp((v) => !v)}
                  className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono border transition-colors ${
                    showShortcutsHelp
                      ? 'bg-cyan-100 dark:bg-cyan-600/25 text-cyan-800 dark:text-cyan-200 border-cyan-400 dark:border-cyan-500/50'
                      : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700 hover:text-slate-950 dark:hover:text-white'
                  }`}
                  title="Show keyboard shortcuts (?)"
                >
                  <Keyboard className="w-3 h-3" />
                  <span>?</span>
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-6 lg:grid-cols-1 gap-1">
                {(
                  [
                    { id: 'select', label: 'Select / Drag', shortcut: 'V', icon: <MousePointer className="w-3.5 h-3.5 shrink-0" /> },
                    { id: 'rect', label: 'Rectangle', shortcut: 'R', icon: <Square className="w-3.5 h-3.5 shrink-0" /> },
                    { id: 'polygon', label: 'Polygon', shortcut: 'P', icon: <Hexagon className="w-3.5 h-3.5 shrink-0" /> },
                    { id: 'circle', label: 'Circle', shortcut: 'C', icon: <Circle className="w-3.5 h-3.5 shrink-0" /> },
                    { id: 'calibrate', label: 'Calibrate', shortcut: 'K', icon: <Crosshair className="w-3.5 h-3.5 shrink-0" /> },
                    { id: 'measure', label: 'Measure', shortcut: 'D', icon: <Ruler className="w-3.5 h-3.5 shrink-0" /> },
                  ] as { id: ActiveTool; label: string; shortcut: string; icon: React.ReactNode }[]
                ).map((tool) => {
                  const isOn = activeTool === tool.id;
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => {
                        setActiveTool(tool.id);
                        setPolyPoints([]);
                        setCalPts([]);
                        setCalModalOpen(false);
                      }}
                      title={`${tool.label} (${tool.shortcut})`}
                      className={`flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded text-[11px] font-medium border transition-colors whitespace-nowrap ${
                        isOn
                          ? tool.id === 'calibrate'
                            ? 'bg-amber-100 dark:bg-amber-600/25 text-amber-900 dark:text-amber-200 border-amber-400 dark:border-amber-500/50 font-semibold'
                            : tool.id === 'measure'
                            ? 'bg-cyan-100 dark:bg-cyan-600/25 text-cyan-900 dark:text-cyan-200 border-cyan-400 dark:border-cyan-500/50 font-semibold'
                            : 'bg-emerald-100 dark:bg-emerald-600/25 text-emerald-900 dark:text-emerald-300 border-emerald-400 dark:border-emerald-500/50 font-semibold'
                          : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-800 hover:bg-slate-200 dark:hover:bg-slate-800 hover:text-slate-950 dark:hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        {tool.icon}
                        <span className="truncate">{tool.label}</span>
                      </span>
                      <kbd className="font-mono text-[10px] px-1 py-0 rounded bg-white/80 dark:bg-slate-950/80 border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 shrink-0">
                        {tool.shortcut}
                      </kbd>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Section 2: Shape Modify (Merge Multi-Select, Subdivision, Extrude Shape, Delete) */}
            <div className="space-y-1 pt-2 border-t border-slate-200 dark:border-slate-800">
              <span className="block px-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Shape Operations
              </span>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-1 gap-1">
                <button
                  type="button"
                  disabled={selectedSameSheetRooms.length < 2}
                  onClick={handleMergeSelectedRooms}
                  title="Shift+Click multiple shapes, then Merge into one shape (M)"
                  className={`flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded text-[11px] font-medium border transition-colors whitespace-nowrap ${
                    selectedSameSheetRooms.length >= 2
                      ? 'bg-amber-100 dark:bg-amber-600/25 hover:bg-amber-200 dark:hover:bg-amber-600/35 text-amber-950 dark:text-amber-200 border-amber-400 dark:border-amber-500/50 font-semibold'
                      : 'bg-slate-50 dark:bg-slate-900/60 text-slate-400 dark:text-slate-600 border-slate-200 dark:border-slate-800/80 cursor-not-allowed'
                  }`}
                >
                  <span className="flex items-center gap-1.5 truncate">
                    <Combine className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      Merge{selectedSameSheetRooms.length >= 2 ? ` (${selectedSameSheetRooms.length})` : ''}
                    </span>
                  </span>
                  <kbd className="font-mono text-[10px] px-1 py-0 rounded bg-white/80 dark:bg-slate-950/80 border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 shrink-0">
                    M
                  </kbd>
                </button>

                <button
                  type="button"
                  disabled={!selectedRoom}
                  onClick={() =>
                    setRectToolPanel((p) => (p === 'subdivide' ? 'none' : 'subdivide'))
                  }
                  title="Subdivide selected Rectangle, Polygon, or Circle (S)"
                  className={`flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded text-[11px] font-medium border transition-colors whitespace-nowrap ${
                    !selectedRoom
                      ? 'bg-slate-50 dark:bg-slate-900/60 text-slate-400 dark:text-slate-600 border-slate-200 dark:border-slate-800/80 cursor-not-allowed'
                      : rectToolPanel === 'subdivide'
                      ? 'bg-cyan-100 dark:bg-cyan-600/25 text-cyan-900 dark:text-cyan-200 border-cyan-400 dark:border-cyan-500/50 font-semibold'
                      : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-800 hover:bg-slate-200 dark:hover:bg-slate-800 hover:text-slate-950 dark:hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-1.5 truncate">
                    <Grid2x2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Subdivision</span>
                  </span>
                  <kbd className="font-mono text-[10px] px-1 py-0 rounded bg-white/80 dark:bg-slate-950/80 border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 shrink-0">
                    S
                  </kbd>
                </button>

                <button
                  type="button"
                  disabled={!selectedRoom || selectedRoom.shapeType === 'circle'}
                  onClick={() =>
                    setRectToolPanel((p) => (p === 'extrude' ? 'none' : 'extrude'))
                  }
                  title="Extrude selected face, wing, or subdivided section of Rectangle or Polygon (E)"
                  className={`flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded text-[11px] font-medium border transition-colors whitespace-nowrap ${
                    !selectedRoom || selectedRoom.shapeType === 'circle'
                      ? 'bg-slate-50 dark:bg-slate-900/60 text-slate-400 dark:text-slate-600 border-slate-200 dark:border-slate-800/80 cursor-not-allowed'
                      : rectToolPanel === 'extrude'
                      ? 'bg-amber-100 dark:bg-amber-600/25 text-amber-900 dark:text-amber-200 border-amber-400 dark:border-amber-500/50 font-semibold'
                      : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-800 hover:bg-slate-200 dark:hover:bg-slate-800 hover:text-slate-950 dark:hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-1.5 truncate">
                    <ArrowUpFromLine className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Extrude Shape</span>
                  </span>
                  <kbd className="font-mono text-[10px] px-1 py-0 rounded bg-white/80 dark:bg-slate-950/80 border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 shrink-0">
                    E
                  </kbd>
                </button>

                <button
                  type="button"
                  disabled={selectedRoomIds.length === 0}
                  onClick={handleDeleteSelectedRooms}
                  title="Delete selected shape(s) (Del)"
                  className={`flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded text-[11px] font-medium border transition-colors whitespace-nowrap ${
                    selectedRoomIds.length > 0
                      ? 'bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/40 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-500/40'
                      : 'bg-slate-50 dark:bg-slate-900/60 text-slate-400 dark:text-slate-600 border-slate-200 dark:border-slate-800/80 cursor-not-allowed'
                  }`}
                >
                  <span className="flex items-center gap-1.5 truncate">
                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      Delete{selectedRoomIds.length > 1 ? ` (${selectedRoomIds.length})` : ''}
                    </span>
                  </span>
                  <kbd className="font-mono text-[10px] px-1 py-0 rounded bg-white/80 dark:bg-slate-950/80 border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 shrink-0">
                    Del
                  </kbd>
                </button>
              </div>
            </div>

            {/* Section 3: Auto-Read & Label Tools */}
            <div className="space-y-1 pt-2 border-t border-slate-200 dark:border-slate-800">
              <span className="block px-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Label Extraction
              </span>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-1 gap-1">
                <button
                  type="button"
                  onClick={() => setAutoExtractOnDraw((v) => !v)}
                  className={`flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded text-[11px] font-medium border transition-colors whitespace-nowrap ${
                    autoExtractOnDraw
                      ? 'bg-emerald-50 dark:bg-slate-800 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/40'
                      : 'bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-800 hover:text-slate-950 dark:hover:text-slate-200'
                  }`}
                  title="Automatically extract room label text when finishing a shape (A)"
                >
                  <span className="flex items-center gap-1.5 truncate">
                    <ScanText className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Auto Name: {autoExtractOnDraw ? 'On' : 'Off'}</span>
                  </span>
                  <kbd className="font-mono text-[10px] px-1 py-0 rounded bg-white/80 dark:bg-slate-950/80 border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 shrink-0">
                    A
                  </kbd>
                </button>

                <button
                  type="button"
                  disabled={autoReadLoading}
                  onClick={() => handleAutoReadFloorPlan('vision')}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-cyan-50 dark:bg-cyan-600/20 hover:bg-cyan-100 dark:hover:bg-cyan-600/35 disabled:opacity-50 text-cyan-800 dark:text-cyan-200 border border-cyan-300 dark:border-cyan-500/40 text-[11px] font-semibold transition-colors whitespace-nowrap"
                  title="Automatically read room labels, printed dimensions & map overlays from the uploaded floor plan"
                >
                  <Sparkles className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-300 shrink-0" />
                  <span className="truncate">{autoReadLoading ? 'Reading...' : 'Auto Read Plan'}</span>
                </button>

                <button
                  type="button"
                  disabled={autoReadLoading}
                  onClick={() => handleAutoReadFloorPlan('ocr')}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-50 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-800 text-[11px] font-medium transition-colors whitespace-nowrap"
                  title="Run browser OCR on drawing text & dimensions"
                >
                  <ScanText className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span className="truncate">OCR Scan</span>
                </button>

                {activeSheet.extractedTexts && activeSheet.extractedTexts.length > 0 && (
                  <button
                    type="button"
                    disabled={autoReadLoading}
                    onClick={() => handleAutoReadFloorPlan('pdf')}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-50 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-800 text-[11px] font-medium transition-colors whitespace-nowrap"
                    title="Scan embedded CAD PDF text layer directly offline"
                  >
                    <FileText className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="truncate">PDF Text</span>
                  </button>
                )}
              </div>
            </div>

            {/* Section 4: View Zoom & Sheet Rotation */}
            <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
              <span className="block px-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                View &amp; Rotate
              </span>

              <div className="flex items-center justify-between gap-1 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded px-1.5 py-1">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Number(Math.max(0.15, z / 1.2).toFixed(3)))}
                  className="p-1 text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800 rounded"
                  title="Zoom out (-)"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono tabular-nums text-[11px] text-slate-700 dark:text-slate-300 text-center">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Number(Math.min(5, z * 1.2).toFixed(3)))}
                  className="p-1 text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800 rounded"
                  title="Zoom in (+)"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => fitSheetToViewport(activeSheet)}
                  className="p-1 text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800 rounded"
                  title="Fit floor plan to view (F or 0)"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center justify-between gap-1 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded px-1.5 py-1">
                <Compass className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400 shrink-0" />
                <button
                  type="button"
                  onClick={() => rotateSheetBy(-90)}
                  className="p-1 text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800 rounded"
                  title="Rotate floor plan -90° ([)"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
                <input
                  type="number"
                  min={-180}
                  max={180}
                  step={1}
                  value={activeSheet.canvasRotationDeg}
                  onChange={(e) =>
                    updateActiveSheet({
                      canvasRotationDeg: normalizeDeg(parseFloat(e.target.value) || 0),
                    })
                  }
                  className="w-11 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1 py-0.5 text-center font-mono tabular-nums text-[11px] text-cyan-700 dark:text-cyan-300 focus:outline-none focus:border-cyan-500"
                  title="Drawing rotation angle (-180° to +180°)"
                />
                <button
                  type="button"
                  onClick={() => rotateSheetBy(90)}
                  className="p-1 text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800 rounded"
                  title="Rotate floor plan +90° (])"
                >
                  <RotateCw className="w-3 h-3" />
                </button>
                {activeSheet.canvasRotationDeg !== 0 && (
                  <button
                    type="button"
                    onClick={() => updateActiveSheet({ canvasRotationDeg: 0 })}
                    className="text-[10px] text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white px-0.5"
                    title="Reset rotation to 0°"
                  >
                    0°
                  </button>
                )}
              </div>
            </div>

            <div className="mt-auto pt-2 border-t border-slate-200 dark:border-slate-800 text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed hidden lg:block">
              <div><strong className="text-slate-700 dark:text-slate-300">Shift+Click</strong> shapes to multi-select &amp; merge (<span className="font-mono">M</span>)</div>
              <div><strong className="text-slate-700 dark:text-slate-300">Shift+Drag</strong> empty canvas for box select</div>
            </div>
          </aside>

          {/* CENTER PANEL: Sheet Bar + Architectural Drawing Canvas */}
          <div className="flex-1 min-w-0 bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-800 rounded-lg flex flex-col overflow-hidden min-h-[540px] lg:h-[calc(100vh-175px)] shadow-xs dark:shadow-none">
            {/* Compact Sheet Switcher & Floor Level Bar */}
            <div className="px-3 py-1.5 border-b border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-[#0b111d] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                {sheets.map((sheet) => {
                  const isActive = sheet.id === activeSheet.id;
                  const count = rooms.filter((r) => r.sheetId === sheet.id).length;
                  return (
                    <div
                      key={sheet.id}
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] border transition-colors shrink-0 ${
                        isActive
                          ? 'bg-emerald-50 dark:bg-emerald-600/20 text-emerald-800 dark:text-emerald-300 border-emerald-400 dark:border-emerald-500/40 font-semibold'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-800 hover:text-slate-950 dark:hover:text-slate-200'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSheetId(sheet.id);
                          setActiveFloor(sheet.defaultFloor);
                          setPolyPoints([]);
                          setCalPts([]);
                          setMeasurePoints([]);
                          setMeasureClosed(false);
                          setMeasureCompleted(false);
                        }}
                        className="truncate max-w-[140px]"
                      >
                        {sheet.name} ({count})
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSheet(sheet.id)}
                        className="text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400"
                        title="Remove sheet"
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center gap-1 px-2 py-1 rounded text-[11px] text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800 border border-dashed border-slate-300 dark:border-slate-700 shrink-0"
                  title="Add another floor plan sheet"
                >
                  <Plus className="w-3 h-3" />
                  <span>Sheet</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5 text-[11px] shrink-0">
                <Layers className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
                <span className="text-slate-600 dark:text-slate-400">Level:</span>
                <select
                  value={activeFloor}
                  onChange={(e) => {
                    setActiveFloor(e.target.value);
                    updateActiveSheet({ defaultFloor: e.target.value });
                  }}
                  className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-2 py-0.5 text-[11px] text-slate-950 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                >
                  {FLOOR_OPTIONS.map((fl) => (
                    <option key={fl} value={fl}>
                      {fl}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Keyboard Shortcuts Quick Reference Bar (toggled via ? key or button) */}
            {showShortcutsHelp && (
              <div className="px-3 py-2 bg-slate-100 dark:bg-slate-900 border-b border-slate-300 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-700 dark:text-slate-300">
                  <span><kbd className="font-mono px-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded">V</kbd> Select</span>
                  <span><kbd className="font-mono px-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded">R</kbd> Rect</span>
                  <span><kbd className="font-mono px-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded">P</kbd> Polygon</span>
                  <span><kbd className="font-mono px-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded">C</kbd> Circle</span>
                  <span><kbd className="font-mono px-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded">K</kbd> Calibrate</span>
                  <span><kbd className="font-mono px-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded">D</kbd> Measure</span>
                  <span><kbd className="font-mono px-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded">M</kbd> Merge</span>
                  <span><kbd className="font-mono px-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded">S</kbd> Subdivision</span>
                  <span><kbd className="font-mono px-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded">E</kbd> Extrude</span>
                  <span><kbd className="font-mono px-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded">A</kbd> Auto Name</span>
                  <span><kbd className="font-mono px-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded">+ / - / F</kbd> Zoom / Fit</span>
                  <span><kbd className="font-mono px-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded">[ / ]</kbd> Rotate</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowShortcutsHelp(false)}
                  className="text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white font-semibold shrink-0"
                >
                  Close
                </button>
              </div>
            )}

            {/* Contextual Tool Helper Bar: Calibrate OR Polygon Edge-Length Entry */}
            {(activeTool === 'calibrate' || activeTool === 'polygon') && (
              <div className="px-3 py-1.5 bg-slate-50 dark:bg-slate-900/95 border-b border-slate-300 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                {activeTool === 'calibrate' && (
                  <div className="flex flex-wrap items-center gap-2 text-amber-800 dark:text-amber-200">
                    <Ruler className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                    {calPts.length === 0 && (
                      <span>Click Point 1 on a known dimension line or wall.</span>
                    )}
                    {calPts.length === 1 && (
                      <span>Click Point 2 at the opposite end of that dimension line.</span>
                    )}
                    {calPts.length >= 2 && calModalOpen && (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono">
                          Span: {Math.hypot(calPts[1].x - calPts[0].x, calPts[1].y - calPts[0].y).toFixed(1)} px =
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={calRealDist}
                          onChange={(e) => {
                            const next = acceptTwoDecimalInput(e.target.value, calRealDist);
                            if (next !== null) setCalRealDist(next);
                          }}
                          className="w-20 bg-white dark:bg-slate-950 border border-amber-400 dark:border-amber-500/60 rounded px-2 py-0.5 text-slate-950 dark:text-white font-mono text-xs focus:outline-none"
                          autoFocus
                        />
                        <select
                          value={calUnit}
                          onChange={(e) => setCalUnit(e.target.value as 'm' | 'ft')}
                          className="bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-0.5 text-slate-950 dark:text-white text-xs"
                        >
                          <option value="m">Meters (m)</option>
                          <option value="ft">Feet (ft)</option>
                        </select>
                        <button
                          type="button"
                          onClick={applyCalibration}
                          className="px-2.5 py-0.5 rounded bg-amber-600 hover:bg-amber-500 text-white font-semibold"
                        >
                          Apply Scale
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCalPts([]);
                            setCalModalOpen(false);
                          }}
                          className="text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white"
                        >
                          Reset
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {activeTool === 'polygon' && (
                  <div className="flex flex-wrap items-center justify-between w-full gap-2 text-emerald-800 dark:text-emerald-200">
                    <span>
                      Click vertices ({polyPoints.length} placed). Double-click, press Enter, or click first dot to close.
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {polyPoints.length >= 1 && (
                        <div className="flex items-center gap-1 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-0.5">
                          <span className="text-slate-600 dark:text-slate-400">Next Edge ({dimUnit}):</span>
                          <input
                            type="text"
                            inputMode="decimal"
                            placeholder="e.g. 4.25"
                            value={nextPolyEdgeLen}
                            onChange={(e) => {
                              const next = acceptTwoDecimalInput(e.target.value, nextPolyEdgeLen);
                              if (next !== null) setNextPolyEdgeLen(next);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                addPolygonPointByTypedLength();
                              }
                            }}
                            className="w-16 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-1 py-0 text-slate-950 dark:text-white font-mono text-[11px] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={addPolygonPointByTypedLength}
                            className="px-1.5 py-0.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white font-semibold"
                          >
                            +Pt
                          </button>
                        </div>
                      )}
                      {polyPoints.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setPolyPoints((p) => p.slice(0, -1))}
                          className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700"
                        >
                          Undo Pt
                        </button>
                      )}
                      {polyPoints.length >= 3 && (
                        <button
                          type="button"
                          onClick={() => finalizePolygon(polyPoints)}
                          className="px-2.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
                        >
                          Finish Polygon
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Main Interactive Architectural Canvas Viewport */}
            <div
              ref={viewportRef}
              onMouseDown={handleViewportMouseDown}
              onDoubleClick={handleViewportDoubleClick}
              onMouseMove={handleViewportMouseMove}
              onMouseUp={handleViewportMouseUp}
              onMouseLeave={() => {
                setCursorImgPt(null);
                handleViewportMouseUp();
              }}
              onWheel={handleWheelZoom}
              className="relative flex-1 min-h-[420px] bg-slate-200 dark:bg-[#080c12] overflow-hidden select-none"
              style={{
                cursor: activeTool === 'select' ? 'grab' : 'crosshair',
              }}
            >
              <div
                className="absolute inset-0 pointer-events-none opacity-35 dark:opacity-25"
                style={{
                  backgroundImage: 'radial-gradient(#64748b 1px, transparent 1px)',
                  backgroundSize: '20px 20px',
                }}
              />

              {/* Transformed Stage (Drawing + SVG Overlay) */}
              <div
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: '50%',
                  width: activeSheet.width,
                  height: activeSheet.height,
                  marginLeft: -activeSheet.width / 2,
                  marginTop: -activeSheet.height / 2,
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${activeSheet.canvasRotationDeg}deg)`,
                  transformOrigin: 'center center',
                }}
              >
                <img
                  src={activeSheet.imageDataUrl}
                  alt={activeSheet.name}
                  draggable={false}
                  referrerPolicy="no-referrer"
                  style={{
                    width: activeSheet.width,
                    height: activeSheet.height,
                    display: 'block',
                    pointerEvents: 'none',
                  }}
                />

                <svg
                  width={activeSheet.width}
                  height={activeSheet.height}
                  viewBox={`0 0 ${activeSheet.width} ${activeSheet.height}`}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    overflow: 'visible',
                  }}
                >
                  {activeSheetRooms.map((room) => renderRoomShape(room))}

                  {/* Live Rectangle Draft */}
                  {rectDraft && rectDraft.widthPx > 2 && rectDraft.heightPx > 2 && (() => {
                    const useVert = rectDraft.heightPx > rectDraft.widthPx * 1.25 && rectDraft.widthPx < 100 / zoom;
                    const draftAngle = makeUprightLocalAngle(
                      useVert ? -90 : 0,
                      rectDraft.rotationDeg,
                      activeSheet.canvasRotationDeg
                    );
                    const availW = (useVert ? rectDraft.heightPx : rectDraft.widthPx) * 0.92;
                    const availH = (useVert ? rectDraft.widthPx : rectDraft.heightPx) * 0.88;
                    const dw = Math.min(110 / zoom, availW);
                    const dh = Math.min(24 / zoom, availH);
                    const fontS = Math.min(10.5 / zoom, dh * 0.55, dw * 0.11);
                    return (
                      <g transform={`rotate(${rectDraft.rotationDeg}, ${rectDraft.cx}, ${rectDraft.cy})`}>
                        <defs>
                          <clipPath id="rect-draft-clip">
                            <rect
                              x={rectDraft.cx - rectDraft.widthPx / 2}
                              y={rectDraft.cy - rectDraft.heightPx / 2}
                              width={rectDraft.widthPx}
                              height={rectDraft.heightPx}
                            />
                          </clipPath>
                        </defs>
                        <rect
                          x={rectDraft.cx - rectDraft.widthPx / 2}
                          y={rectDraft.cy - rectDraft.heightPx / 2}
                          width={rectDraft.widthPx}
                          height={rectDraft.heightPx}
                          fill="#10b981"
                          fillOpacity={0.22}
                          stroke="#34d399"
                          strokeWidth={2.5 / zoom}
                          strokeDasharray={`${6 / zoom} ${4 / zoom}`}
                        />
                        {dw >= 8 / zoom && dh >= 6 / zoom && (
                          <g clipPath="url(#rect-draft-clip)" style={{ pointerEvents: 'none' }}>
                            <g transform={`translate(${rectDraft.cx}, ${rectDraft.cy}) rotate(${draftAngle})`}>
                              <rect
                                x={-dw / 2}
                                y={-dh / 2}
                                width={dw}
                                height={dh}
                                rx={Math.min(4 / zoom, dh * 0.25)}
                                fill="#0f172a"
                                stroke="#34d399"
                                strokeWidth={Math.min(1 / zoom, dh * 0.08)}
                              />
                              <text
                                x={0}
                                y={fontS * 0.35}
                                textAnchor="middle"
                                fill="#6ee7b7"
                                fontSize={fontS}
                                fontFamily="JetBrains Mono, monospace"
                              >
                                {(rectDraft.widthPx / activeSheet.pixelsPerMeter).toFixed(2)}×
                                {(rectDraft.heightPx / activeSheet.pixelsPerMeter).toFixed(2)}m
                              </text>
                            </g>
                          </g>
                        )}
                      </g>
                    );
                  })()}

                  {/* Live Circle Draft */}
                  {circleDraft && circleDraft.radiusPx > 2 && (
                    <g>
                      <circle
                        cx={circleDraft.cx}
                        cy={circleDraft.cy}
                        r={circleDraft.radiusPx}
                        fill="#06b6d4"
                        fillOpacity={0.22}
                        stroke="#22d3ee"
                        strokeWidth={2.5 / zoom}
                        strokeDasharray={`${6 / zoom} ${4 / zoom}`}
                      />
                      <line
                        x1={circleDraft.cx}
                        y1={circleDraft.cy}
                        x2={circleDraft.cx + circleDraft.radiusPx}
                        y2={circleDraft.cy}
                        stroke="#22d3ee"
                        strokeWidth={1.5 / zoom}
                      />
                      <g
                        transform={`translate(${circleDraft.cx}, ${circleDraft.cy}) rotate(${-activeSheet.canvasRotationDeg})`}
                      >
                        <rect
                          x={-48 / zoom}
                          y={-12 / zoom}
                          width={96 / zoom}
                          height={22 / zoom}
                          rx={4 / zoom}
                          fill="#0f172a"
                          stroke="#22d3ee"
                          strokeWidth={1 / zoom}
                        />
                        <text
                          x={0}
                          y={3 / zoom}
                          textAnchor="middle"
                          fill="#67e8f9"
                          fontSize={10 / zoom}
                          fontFamily="JetBrains Mono, monospace"
                        >
                          Ø {((circleDraft.radiusPx * 2) / activeSheet.pixelsPerMeter).toFixed(2)}m
                        </text>
                      </g>
                    </g>
                  )}

                  {/* Live Polygon Draft + Edge Length Readout */}
                  {polyPoints.length > 0 && (
                    <g>
                      <polyline
                        points={[...polyPoints, ...(cursorImgPt ? [cursorImgPt] : [])]
                          .map((p) => `${p.x},${p.y}`)
                          .join(' ')}
                        fill="rgba(16, 185, 129, 0.14)"
                        stroke="#34d399"
                        strokeWidth={2.2 / zoom}
                        strokeDasharray={`${5 / zoom} ${3 / zoom}`}
                      />
                      {cursorImgPt && polyPoints.length >= 1 && (
                        <g
                          transform={`translate(${
                            (polyPoints[polyPoints.length - 1].x + cursorImgPt.x) / 2
                          }, ${
                            (polyPoints[polyPoints.length - 1].y + cursorImgPt.y) / 2 - 12 / zoom
                          }) rotate(${-activeSheet.canvasRotationDeg})`}
                          style={{ pointerEvents: 'none' }}
                        >
                          <rect
                            x={-28 / zoom}
                            y={-9 / zoom}
                            width={56 / zoom}
                            height={16 / zoom}
                            rx={3 / zoom}
                            fill="#0f172a"
                            stroke="#34d399"
                            strokeWidth={1 / zoom}
                          />
                          <text
                            x={0}
                            y={2.5 / zoom}
                            textAnchor="middle"
                            fill="#6ee7b7"
                            fontSize={9.5 / zoom}
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {(
                              Math.hypot(
                                cursorImgPt.x - polyPoints[polyPoints.length - 1].x,
                                cursorImgPt.y - polyPoints[polyPoints.length - 1].y
                              ) / activeSheet.pixelsPerMeter
                            ).toFixed(2)}
                            m
                          </text>
                        </g>
                      )}
                      {polyPoints.map((pt, idx) => (
                        <circle
                          key={idx}
                          cx={pt.x}
                          cy={pt.y}
                          r={(idx === 0 && polyPoints.length >= 3 ? 7 : 4.5) / zoom}
                          fill={idx === 0 ? '#fbbf24' : '#34d399'}
                          stroke="#0f172a"
                          strokeWidth={1.5 / zoom}
                        />
                      ))}
                    </g>
                  )}

                  {/* Live Extrusion Preview (Rectangle face/wing/subdivided-section OR Polygon edge section) */}
                  {selectedRoom &&
                    rectToolPanel === 'extrude' &&
                    (selectedRoom.shapeType === 'rect' || selectedRoom.shapeType === 'polygon') &&
                    (() => {
                      const ppm = activeSheet.pixelsPerMeter > 0 ? activeSheet.pixelsPerMeter : 40;
                      const previewDepthPx = extrudeDragPreview
                        ? extrudeDragPreview.depthPx
                        : (parseFloat(extrudeDepthInput) || 0) * (dimUnit === 'ft' ? 0.3048 : 1) * ppm;
                      if (Math.abs(previewDepthPx) < 2) return null;

                      let ext = null;
                      if (selectedRoom.shapeType === 'rect') {
                        const previewSide = extrudeDragPreview?.side || extrudeSide;
                        ext =
                          extrudeProfile === 'section'
                            ? computeRectSectionExtrusion(
                                selectedRoom,
                                previewSide,
                                previewDepthPx,
                                previewSide === 'top' || previewSide === 'bottom' ? subdivideCols : subdivideRows,
                                previewSide === 'top' || previewSide === 'bottom'
                                  ? subdivideColSplits
                                  : subdivideRowSplits,
                                extrudeSelectedSections
                              )
                            : computeRectExtrusion(
                                selectedRoom,
                                previewSide,
                                previewDepthPx,
                                extrudeProfile,
                                extrudeSpanPct
                              );
                      } else if (selectedRoom.shapeType === 'polygon') {
                        const edgeIdx =
                          extrudeDragPreview?.polyEdgeIndex !== undefined
                            ? extrudeDragPreview.polyEdgeIndex
                            : polyExtrudeEdgeIdx;
                        ext = computePolygonEdgeExtrusion(
                          selectedRoom,
                          edgeIdx,
                          previewDepthPx,
                          polyExtrudeSectionCount,
                          polyExtrudeSplits,
                          polyExtrudeSelectedSections
                        );
                      }

                      if (!ext) return null;
                      return (
                        <g style={{ pointerEvents: 'none' }}>
                          {ext.shapeType === 'rect' ? (
                            <g transform={`rotate(${ext.rotationDeg}, ${ext.cx}, ${ext.cy})`}>
                              <rect
                                x={ext.cx - ext.widthPx / 2}
                                y={ext.cy - ext.heightPx / 2}
                                width={ext.widthPx}
                                height={ext.heightPx}
                                fill="rgba(245, 158, 11, 0.16)"
                                stroke="#fbbf24"
                                strokeWidth={2.2 / zoom}
                                strokeDasharray={`${6 / zoom} ${3 / zoom}`}
                              />
                            </g>
                          ) : (
                            <g transform={`rotate(${ext.rotationDeg}, ${ext.cx}, ${ext.cy})`}>
                              <polygon
                                points={ext.points.map((p) => `${p.x},${p.y}`).join(' ')}
                                fill="rgba(245, 158, 11, 0.18)"
                                stroke="#fbbf24"
                                strokeWidth={2.2 / zoom}
                                strokeDasharray={`${6 / zoom} ${3 / zoom}`}
                              />
                            </g>
                          )}
                          <g
                            transform={`translate(${ext.cx}, ${ext.cy}) rotate(${-activeSheet.canvasRotationDeg})`}
                          >
                            <rect
                              x={-44 / zoom}
                              y={-11 / zoom}
                              width={88 / zoom}
                              height={20 / zoom}
                              rx={4 / zoom}
                              fill="#0f172a"
                              stroke="#fbbf24"
                              strokeWidth={1 / zoom}
                            />
                            <text
                              x={0}
                              y={3 / zoom}
                              textAnchor="middle"
                              fill="#fde68a"
                              fontSize={9.5 / zoom}
                              fontFamily="JetBrains Mono, monospace"
                            >
                              Extrude {previewDepthPx >= 0 ? '+' : ''}
                              {(previewDepthPx / ppm).toFixed(2)}m
                            </text>
                          </g>
                        </g>
                      );
                    })()}

                  {/* Marquee Multi-Selection Box (Shift+Drag) */}
                  {marqueeBox && (
                    <rect
                      x={Math.min(marqueeBox.x1, marqueeBox.x2)}
                      y={Math.min(marqueeBox.y1, marqueeBox.y2)}
                      width={Math.abs(marqueeBox.x2 - marqueeBox.x1)}
                      height={Math.abs(marqueeBox.y2 - marqueeBox.y1)}
                      fill="rgba(251, 191, 36, 0.14)"
                      stroke="#fbbf24"
                      strokeWidth={1.8 / zoom}
                      strokeDasharray={`${5 / zoom} ${3 / zoom}`}
                      style={{ pointerEvents: 'none' }}
                    />
                  )}

                  {/* Calibration Line */}
                  {calPts.length > 0 && (
                    <g>
                      {calPts.length === 1 && cursorImgPt && (
                        <line
                          x1={calPts[0].x}
                          y1={calPts[0].y}
                          x2={cursorImgPt.x}
                          y2={cursorImgPt.y}
                          stroke="#fbbf24"
                          strokeWidth={2.5 / zoom}
                          strokeDasharray={`${5 / zoom} ${4 / zoom}`}
                        />
                      )}
                      {calPts.length >= 2 && (
                        <line
                          x1={calPts[0].x}
                          y1={calPts[0].y}
                          x2={calPts[1].x}
                          y2={calPts[1].y}
                          stroke="#fbbf24"
                          strokeWidth={3 / zoom}
                        />
                      )}
                      {calPts.map((pt, i) => (
                        <circle
                          key={i}
                          cx={pt.x}
                          cy={pt.y}
                          r={6 / zoom}
                          fill="#fbbf24"
                          stroke="#0f172a"
                          strokeWidth={1.5 / zoom}
                        />
                      ))}
                    </g>
                  )}

                  {/* Calibrated Measure Polyline / Polygon Overlay */}
                  {measurePoints.length > 0 && measureStats && (
                    <g style={{ pointerEvents: 'none' }}>
                      {measureClosed && measurePoints.length >= 3 && (
                        <polygon
                          points={measurePoints.map((p) => `${p.x},${p.y}`).join(' ')}
                          fill="rgba(16, 185, 129, 0.14)"
                          stroke="#10b981"
                          strokeWidth={2.5 / zoom}
                        />
                      )}
                      {!measureClosed && measurePoints.length >= 2 && (
                        <polyline
                          points={measurePoints.map((p) => `${p.x},${p.y}`).join(' ')}
                          fill="none"
                          stroke="#10b981"
                          strokeWidth={2.6 / zoom}
                        />
                      )}
                      {measureStats.liveSeg && (
                        <line
                          x1={measureStats.liveSeg.p1.x}
                          y1={measureStats.liveSeg.p1.y}
                          x2={measureStats.liveSeg.p2.x}
                          y2={measureStats.liveSeg.p2.y}
                          stroke="#fbbf24"
                          strokeWidth={2.2 / zoom}
                          strokeDasharray={`${5 / zoom} ${4 / zoom}`}
                        />
                      )}
                      {measureStats.segments.map((seg, sIdx) => (
                        <g
                          key={`mseg_${sIdx}`}
                          transform={`translate(${seg.midX}, ${seg.midY - 10 / zoom}) rotate(${-activeSheet.canvasRotationDeg})`}
                        >
                          <rect
                            x={-30 / zoom}
                            y={-8 / zoom}
                            width={60 / zoom}
                            height={15 / zoom}
                            rx={3 / zoom}
                            fill="#0f172a"
                            stroke="#10b981"
                            strokeWidth={1 / zoom}
                          />
                          <text
                            x={0}
                            y={2.5 / zoom}
                            textAnchor="middle"
                            fill="#6ee7b7"
                            fontSize={9 / zoom}
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {dimUnit === 'ft' ? `${seg.lenFt.toFixed(2)}ft` : `${seg.lenM.toFixed(2)}m`}
                          </text>
                        </g>
                      ))}
                      {measureStats.liveSeg && measureStats.liveSeg.lenPx > 4 && (
                        <g
                          transform={`translate(${measureStats.liveSeg.midX}, ${measureStats.liveSeg.midY - 12 / zoom}) rotate(${-activeSheet.canvasRotationDeg})`}
                        >
                          <rect
                            x={-32 / zoom}
                            y={-9 / zoom}
                            width={64 / zoom}
                            height={16 / zoom}
                            rx={3 / zoom}
                            fill="#0f172a"
                            stroke="#fbbf24"
                            strokeWidth={1 / zoom}
                          />
                          <text
                            x={0}
                            y={2.5 / zoom}
                            textAnchor="middle"
                            fill="#fde68a"
                            fontSize={9.5 / zoom}
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {dimUnit === 'ft'
                              ? `${measureStats.liveSeg.lenFt.toFixed(2)}ft`
                              : `${measureStats.liveSeg.lenM.toFixed(2)}m`}
                          </text>
                        </g>
                      )}
                      {measureClosed && measureStats.centroid && measureStats.areaSqm > 0 && (
                        <g
                          transform={`translate(${measureStats.centroid.x}, ${measureStats.centroid.y}) rotate(${-activeSheet.canvasRotationDeg})`}
                        >
                          <rect
                            x={-44 / zoom}
                            y={-11 / zoom}
                            width={88 / zoom}
                            height={20 / zoom}
                            rx={4 / zoom}
                            fill="rgba(15, 23, 42, 0.92)"
                            stroke="#22d3ee"
                            strokeWidth={1.1 / zoom}
                          />
                          <text
                            x={0}
                            y={3 / zoom}
                            textAnchor="middle"
                            fill="#67e8f9"
                            fontSize={9.5 / zoom}
                            fontWeight="700"
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {measureStats.areaSqm.toFixed(2)} m²
                          </text>
                        </g>
                      )}
                      {measurePoints.map((pt, i) => (
                        <circle
                          key={`mp_${i}`}
                          cx={pt.x}
                          cy={pt.y}
                          r={(i === 0 && !measureClosed && measurePoints.length >= 3 ? 6.5 : 4.5) / zoom}
                          fill={i === 0 && !measureClosed && measurePoints.length >= 3 ? '#fbbf24' : '#10b981'}
                          stroke="#0f172a"
                          strokeWidth={1.5 / zoom}
                        />
                      ))}
                    </g>
                  )}
                </svg>
              </div>

              {/* Floating Spotlight Callout */}
              {hoveredRoomMeta && (
                <div className="absolute top-3 left-3 pointer-events-none bg-white/95 dark:bg-slate-950/95 border border-emerald-500/60 rounded-lg px-3 py-2 shadow-lg text-xs max-w-xs">
                  <div className="flex items-center gap-2 font-bold text-slate-950 dark:text-white">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: hoveredRoomMeta.room.color }}
                    />
                    <span className="truncate">{hoveredRoomMeta.room.roomName}</span>
                    <span className="text-slate-600 dark:text-slate-400 font-normal">
                      · {hoveredRoomMeta.room.floor}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 font-mono tabular-nums text-[11px] text-emerald-700 dark:text-emerald-300">
                    <span>{hoveredRoomMeta.metrics.areaSqm.toFixed(2)} m²</span>
                    <span className="text-slate-400 dark:text-slate-500">·</span>
                    <span>{hoveredRoomMeta.metrics.areaSqft.toFixed(1)} sq.ft</span>
                    <span className="text-slate-400 dark:text-slate-500">·</span>
                    <span className="text-cyan-700 dark:text-cyan-300">{hoveredRoomMeta.metrics.dimLabel}</span>
                    {hoveredRoomMeta.room.printedDimText && (
                      <>
                        <span className="text-slate-400 dark:text-slate-500">·</span>
                        <span className="text-amber-700 dark:text-amber-300">
                          Plan: {hoveredRoomMeta.room.printedDimText}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              )}

              {/* Floating Calibration-Based Measure Readout Card */}
              {(activeTool === 'measure' || measurePoints.length > 0) && (
                <div
                  onMouseDown={(e) => e.stopPropagation()}
                  className="absolute top-3 right-3 bg-white/95 dark:bg-slate-950/95 border border-cyan-500/60 rounded-lg px-3 py-2 shadow-lg text-[11px] max-w-sm space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-1.5 font-bold text-slate-950 dark:text-white">
                      <Ruler className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                      <span>Measure</span>
                    </div>
                    {activeSheet.isCalibrated ? (
                      <span className="font-mono text-[10px] text-emerald-700 dark:text-emerald-300">
                        Calibrated {activeSheet.pixelsPerMeter.toFixed(1)} px/m
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTool('calibrate');
                          setCalPts([]);
                        }}
                        className="font-mono text-[10px] text-amber-700 dark:text-amber-300 hover:underline"
                      >
                        Default {activeSheet.pixelsPerMeter.toFixed(1)} px/m · Calibrate (K)
                      </button>
                    )}
                  </div>

                  {measurePoints.length === 0 ? (
                    <div className="text-slate-600 dark:text-slate-400">
                      Click points on the floor plan to measure distance &amp; area using sheet calibration.
                    </div>
                  ) : (
                    measureStats && (
                      <div className="space-y-1 font-mono tabular-nums">
                        <div className="flex flex-wrap items-center gap-2 text-slate-900 dark:text-slate-100">
                          <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                            Total: {measureStats.totalLenM.toFixed(2)} m
                          </span>
                          <span className="text-slate-400">·</span>
                          <span>{measureStats.totalLenFt.toFixed(2)} ft</span>
                        </div>
                        {measureStats.lastSegment && (
                          <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-600 dark:text-slate-400">
                            <span>Seg: {measureStats.lastSegment.lenM.toFixed(2)} m</span>
                            <span>ΔX: {measureStats.lastSegment.dxM.toFixed(2)} m</span>
                            <span>ΔY: {measureStats.lastSegment.dyM.toFixed(2)} m</span>
                          </div>
                        )}
                        {measurePoints.length >= 3 && (
                          <div className="text-[10px] text-cyan-700 dark:text-cyan-300">
                            Area: {measureStats.areaSqm.toFixed(2)} m² ({measureStats.areaSqft.toFixed(1)} sq.ft)
                          </div>
                        )}
                      </div>
                    )
                  )}

                  {measurePoints.length > 0 && (
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setMeasurePoints((p) => p.slice(0, -1));
                          setMeasureClosed(false);
                          setMeasureCompleted(false);
                        }}
                        className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700"
                      >
                        Undo
                      </button>
                      {!measureCompleted && measurePoints.length >= 2 && (
                        <button
                          type="button"
                          onClick={() => setMeasureCompleted(true)}
                          className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
                        >
                          Finish
                        </button>
                      )}
                      {measureCompleted && (
                        <button
                          type="button"
                          onClick={() => {
                            setMeasurePoints([]);
                            setMeasureClosed(false);
                            setMeasureCompleted(false);
                            setActiveTool('measure');
                          }}
                          className="px-2 py-0.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white font-semibold"
                        >
                          New Measure
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setMeasurePoints([]);
                          setMeasureClosed(false);
                          setMeasureCompleted(false);
                        }}
                        className="ml-auto px-2 py-0.5 rounded text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                      >
                        Clear
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Bottom Canvas Helper */}
              <div className="absolute bottom-2.5 left-3 right-3 pointer-events-none flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="pointer-events-auto bg-white/95 dark:bg-slate-950/90 border border-slate-300 dark:border-slate-800 rounded px-2.5 py-1 text-slate-700 dark:text-slate-300 flex items-center gap-2 shadow-xs">
                  <span>
                    Sheet: <strong className="text-slate-950 dark:text-white">{activeSheet.name}</strong>
                  </span>
                  <span className="text-slate-400 dark:text-slate-600">|</span>
                  <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    {activeSheet.width}×{activeSheet.height}px · Rot {activeSheet.canvasRotationDeg}°
                  </span>
                </div>

                <div className="pointer-events-auto bg-white/95 dark:bg-slate-950/90 border border-slate-300 dark:border-slate-800 rounded px-2.5 py-1 text-slate-600 dark:text-slate-400 hidden sm:block shadow-xs">
                  Shift+Click shapes to select &amp; merge (M) · Drag handles to resize/extrude · Arrow keys nudge
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT PANEL: Multi-Select Merge / Geometry Editor + Side-by-Side Table */}
          <div className="w-full lg:w-[355px] xl:w-[405px] shrink-0 bg-white dark:bg-[#0f172a] border border-slate-300 dark:border-slate-800 rounded-lg flex flex-col overflow-hidden min-h-[540px] lg:h-[calc(100vh-175px)] shadow-xs dark:shadow-none">
            {/* Table Header & Floor Filter */}
            <div className="px-3.5 py-2.5 border-b border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-[#0b111d] space-y-2 shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs sm:text-sm font-bold text-slate-950 dark:text-white">
                    Mapped Rooms &amp; Dimensions Table
                  </h3>
                  <div className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                    <span>
                      {totals.count} {totals.count === 1 ? 'room' : 'rooms'}
                    </span>
                    <span>·</span>
                    <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                      {totals.areaSqm.toFixed(2)} m²
                    </span>
                    <span>·</span>
                    <span>{totals.areaSqft.toFixed(1)} sq.ft</span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <select
                    value={floorFilter}
                    onChange={(e) => setFloorFilter(e.target.value)}
                    className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                    title="Filter table by floor level"
                  >
                    <option value="ALL">All Floors ({rooms.length})</option>
                    {FLOOR_OPTIONS.filter((fl) => rooms.some((r) => r.floor === fl)).map((fl) => (
                      <option key={fl} value={fl}>
                        {fl} ({rooms.filter((r) => r.floor === fl).length})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Scale & Sync bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200 dark:border-slate-800/80 text-[11px]">
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-600 dark:text-slate-400">Scale (px/m):</span>
                  <input
                    type="number"
                    min={1}
                    step="0.5"
                    value={activeSheet.pixelsPerMeter}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      if (val > 0) updateActiveSheet({ pixelsPerMeter: val, isCalibrated: true });
                    }}
                    className="w-16 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-0.5 font-mono tabular-nums text-cyan-700 dark:text-cyan-300 text-[11px] focus:outline-none focus:border-cyan-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTool('calibrate');
                      setCalPts([]);
                    }}
                    className="text-amber-700 dark:text-amber-300 hover:text-amber-900 dark:hover:text-amber-200 underline underline-offset-2 ml-1"
                  >
                    2-Pt Calibrate
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="text-slate-600 dark:text-slate-400">Sync:</span>
                  <select
                    value={syncMode}
                    onChange={(e) => setSyncMode(e.target.value as 'smart' | 'replace' | 'append')}
                    className="bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-0.5 text-[11px] text-slate-800 dark:text-slate-200"
                  >
                    <option value="smart">Smart Merge</option>
                    <option value="replace">Replace All</option>
                    <option value="append">Append Rows</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Multi-Selection & Merge Banner (when 2+ shapes selected via Shift+Click or Marquee) */}
            {selectedSameSheetRooms.length >= 2 && selectedRoomsSummary && (
              <div className="px-3.5 py-2.5 border-b border-amber-300 dark:border-amber-500/40 bg-amber-50/90 dark:bg-amber-950/35 space-y-2 shrink-0 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-amber-950 dark:text-amber-200">
                      {selectedRoomsSummary.count} Shapes Selected
                    </div>
                    <div className="font-mono tabular-nums text-[10px] text-amber-800 dark:text-amber-300/90">
                      Combined area: {selectedRoomsSummary.areaSqm.toFixed(2)} m² · {selectedRoomsSummary.areaSqft.toFixed(1)} sq.ft
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleMergeSelectedRooms}
                      className="flex items-center gap-1 px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white font-semibold transition-colors whitespace-nowrap"
                      title="Merge selected shapes into one continuous polygon (M)"
                    >
                      <Combine className="w-3.5 h-3.5" />
                      <span>Merge Shapes</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDeleteSelectedRooms}
                      className="p-1.5 rounded bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                      title="Delete selected shapes (Del)"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedRoomIds([])}
                      className="px-2 py-1 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white"
                    >
                      Clear
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Selected Room Geometry, Resize, Subdivide, Extrude & Manual Edge Length Panel */}
            {selectedRoom && selectedRoomMetrics && (
              <div className="px-3.5 py-2.5 border-b border-slate-300 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-950/80 space-y-2 shrink-0 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: selectedRoom.color }}
                    />
                    <span className="font-bold text-slate-950 dark:text-white truncate">
                      {selectedRoom.roomName}
                    </span>
                    <span className="text-slate-600 dark:text-slate-400 capitalize">
                      ({selectedRoom.shapeType})
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {/* Unit Switch m / ft */}
                    <div className="flex items-center bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded p-0.5">
                      {(['m', 'ft'] as DimUnit[]).map((u) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() => setDimUnit(u)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                            dimUnit === u
                              ? 'bg-emerald-600 text-white'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                          }`}
                        >
                          {u}
                        </button>
                      ))}
                    </div>

                    {/* Extract Room Label Text & Dims inside this shape */}
                    <button
                      type="button"
                      disabled={extractingRoomId === selectedRoom.id}
                      onClick={() => handleExtractRoomLabel(selectedRoom, true)}
                      className="flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-50 dark:bg-cyan-600/20 hover:bg-cyan-100 dark:hover:bg-cyan-600/35 disabled:opacity-50 text-cyan-800 dark:text-cyan-200 border border-cyan-300 dark:border-cyan-500/40 font-medium"
                      title="Extract printed room label text inside this shape"
                    >
                      <ScanText className="w-3 h-3" />
                      <span>
                        {extractingRoomId === selectedRoom.id ? 'Reading...' : 'Extract Name'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Rectangle Typed Resize + Subdivide & Extrude Facility */}
                {selectedRoom.shapeType === 'rect' && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-1 text-slate-700 dark:text-slate-300">
                        <span>W ({dimUnit}):</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={typedWidthInput}
                          onFocus={() => {
                            focusedDimFieldRef.current = 'rect-w';
                          }}
                          onChange={(e) => {
                            const next = acceptTwoDecimalInput(e.target.value, typedWidthInput);
                            if (next === null) return;
                            setTypedWidthInput(next);
                            applyTypedRectSize(next, typedLengthInput);
                          }}
                          onBlur={() => {
                            focusedDimFieldRef.current = null;
                            const ppm = activeSheet && activeSheet.pixelsPerMeter > 0 ? activeSheet.pixelsPerMeter : 40;
                            const mult = dimUnit === 'ft' ? FEET_PER_METER : 1;
                            const parsed = parseFloat(typedWidthInput);
                            if (!isNaN(parsed) && parsed > 0) {
                              const rounded = Math.round(parsed * 100) / 100;
                              applyTypedRectSize(rounded.toFixed(2), typedLengthInput);
                              setTypedWidthInput(rounded.toFixed(2));
                            } else {
                              setTypedWidthInput((computeRoomMetrics(selectedRoom, ppm).widthM * mult).toFixed(2));
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.currentTarget.blur();
                            }
                          }}
                          className="w-16 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 focus:border-emerald-500 rounded px-1.5 py-0.5 font-mono text-slate-950 dark:text-white"
                        />
                      </label>
                      <label className="flex items-center gap-1 text-slate-700 dark:text-slate-300">
                        <span>L ({dimUnit}):</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={typedLengthInput}
                          onFocus={() => {
                            focusedDimFieldRef.current = 'rect-l';
                          }}
                          onChange={(e) => {
                            const next = acceptTwoDecimalInput(e.target.value, typedLengthInput);
                            if (next === null) return;
                            setTypedLengthInput(next);
                            applyTypedRectSize(typedWidthInput, next);
                          }}
                          onBlur={() => {
                            focusedDimFieldRef.current = null;
                            const ppm = activeSheet && activeSheet.pixelsPerMeter > 0 ? activeSheet.pixelsPerMeter : 40;
                            const mult = dimUnit === 'ft' ? FEET_PER_METER : 1;
                            const parsed = parseFloat(typedLengthInput);
                            if (!isNaN(parsed) && parsed > 0) {
                              const rounded = Math.round(parsed * 100) / 100;
                              applyTypedRectSize(typedWidthInput, rounded.toFixed(2));
                              setTypedLengthInput(rounded.toFixed(2));
                            } else {
                              setTypedLengthInput((computeRoomMetrics(selectedRoom, ppm).lengthM * mult).toFixed(2));
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.currentTarget.blur();
                            }
                          }}
                          className="w-16 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 focus:border-emerald-500 rounded px-1.5 py-0.5 font-mono text-slate-950 dark:text-white"
                        />
                      </label>
                      <div className="flex items-center gap-1">
                        <span className="text-slate-600 dark:text-slate-400">Scale %:</span>
                        <input
                          type="number"
                          min="5"
                          step="5"
                          value={typedScalePct}
                          onFocus={() => {
                            focusedDimFieldRef.current = 'scale-pct';
                          }}
                          onBlur={() => {
                            focusedDimFieldRef.current = null;
                          }}
                          onChange={(e) => setTypedScalePct(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && applyTypedScalePct()}
                          className="w-12 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-1 py-0.5 font-mono text-cyan-700 dark:text-cyan-300"
                        />
                        <button
                          type="button"
                          onClick={applyTypedScalePct}
                          className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700"
                        >
                          Apply
                        </button>
                      </div>
                    </div>

                    {/* Rectangle Facility Toggles: Subdivision (S), Extrude (E), & Sync Shared Edges */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setRectToolPanel((p) => (p === 'subdivide' ? 'none' : 'subdivide'))
                        }
                        className={`flex items-center gap-1 px-2 py-1 rounded border font-semibold transition-colors ${
                          rectToolPanel === 'subdivide'
                            ? 'bg-cyan-600 text-white border-cyan-500'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Grid2x2 className="w-3 h-3" />
                        <span>Subdivision</span>
                        <kbd className="font-mono text-[9px] opacity-80">S</kbd>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setRectToolPanel((p) => (p === 'extrude' ? 'none' : 'extrude'))
                        }
                        className={`flex items-center gap-1 px-2 py-1 rounded border font-semibold transition-colors ${
                          rectToolPanel === 'extrude'
                            ? 'bg-amber-600 text-white border-amber-500'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-800'
                        }`}
                      >
                        <ArrowUpFromLine className="w-3 h-3" />
                        <span>Extrude</span>
                        <kbd className="font-mono text-[9px] opacity-80">E</kbd>
                      </button>

                      <label
                        className="ml-auto flex items-center gap-1 text-[10px] text-slate-600 dark:text-slate-400 cursor-pointer select-none"
                        title="When dragging a side edge handle on a split room, slide the touching neighbor wall edge simultaneously"
                      >
                        <input
                          type="checkbox"
                          checked={syncSharedEdges}
                          onChange={(e) => setSyncSharedEdges(e.target.checked)}
                          className="accent-cyan-600 rounded"
                        />
                        <span>Slide Shared Edges</span>
                      </label>
                    </div>

                    {/* Subdivision Facility Panel with Manual Divider Sliders */}
                    {rectToolPanel === 'subdivide' && (
                      <div className="p-2 rounded border border-cyan-300 dark:border-cyan-500/40 bg-cyan-50/70 dark:bg-slate-900 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span className="font-semibold text-cyan-900 dark:text-cyan-200">
                            Subdivision (drag cyan handles to slide)
                          </span>
                          <div className="flex items-center gap-1">
                            {[
                              { label: '2×1', c: 2, r: 1 },
                              { label: '1×2', c: 1, r: 2 },
                              { label: '2×2', c: 2, r: 2 },
                              { label: '3×1', c: 3, r: 1 },
                            ].map((preset) => (
                              <button
                                key={preset.label}
                                type="button"
                                onClick={() => {
                                  updateSubdivideCols(preset.c);
                                  updateSubdivideRows(preset.r);
                                }}
                                className={`px-1.5 py-0.5 rounded font-mono text-[10px] border ${
                                  subdivideCols === preset.c && subdivideRows === preset.r
                                    ? 'bg-cyan-600 text-white border-cyan-500'
                                    : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                                }`}
                              >
                                {preset.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <label className="flex items-center gap-1">
                            <span className="text-slate-600 dark:text-slate-400">Cols:</span>
                            <input
                              type="number"
                              min={1}
                              max={12}
                              value={subdivideCols}
                              onChange={(e) =>
                                updateSubdivideCols(parseInt(e.target.value, 10) || 1)
                              }
                              className="w-11 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1 py-0.5 font-mono text-center text-slate-950 dark:text-white"
                            />
                          </label>
                          <label className="flex items-center gap-1">
                            <span className="text-slate-600 dark:text-slate-400">Rows:</span>
                            <input
                              type="number"
                              min={1}
                              max={12}
                              value={subdivideRows}
                              onChange={(e) =>
                                updateSubdivideRows(parseInt(e.target.value, 10) || 1)
                              }
                              className="w-11 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1 py-0.5 font-mono text-center text-slate-950 dark:text-white"
                            />
                          </label>
                          <label className="flex items-center gap-1">
                            <span className="text-slate-600 dark:text-slate-400">Gap ({dimUnit}):</span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={subdivideGapInput}
                              onChange={(e) => {
                                const next = acceptTwoDecimalInput(e.target.value, subdivideGapInput);
                                if (next !== null) setSubdivideGapInput(next);
                              }}
                              className="w-12 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1 py-0.5 font-mono text-slate-950 dark:text-white"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => handleSubdivideRect(subdivideCols, subdivideRows)}
                            className="ml-auto px-2.5 py-1 rounded bg-cyan-600 hover:bg-cyan-500 text-white font-semibold"
                          >
                            Split ({subdivideCols * subdivideRows})
                          </button>
                        </div>

                        {/* Manual Edge Divider Sliders */}
                        {(subdivideColSplits.length > 0 || subdivideRowSplits.length > 0) && (
                          <div className="pt-1.5 border-t border-cyan-200 dark:border-cyan-500/20 space-y-1.5">
                            <div className="flex items-center justify-between text-[10px]">
                              <span className="text-cyan-900 dark:text-cyan-300 font-medium">
                                Manual Edge Slide Positions
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  updateSubdivideCols(subdivideCols);
                                  updateSubdivideRows(subdivideRows);
                                }}
                                className="text-cyan-700 dark:text-cyan-400 hover:underline"
                              >
                                Reset Equal
                              </button>
                            </div>
                            <div className="space-y-1 max-h-24 overflow-y-auto pr-1">
                              {normalizeSplits(subdivideColSplits, subdivideCols).map((val, idx) => (
                                <div key={`cs_${idx}`} className="flex items-center gap-2 text-[10px]">
                                  <span className="w-10 font-mono text-slate-600 dark:text-slate-400 shrink-0">
                                    Col {idx + 1}
                                  </span>
                                  <input
                                    type="range"
                                    min={5}
                                    max={95}
                                    step={1}
                                    value={Math.round(val * 100)}
                                    onChange={(e) => {
                                      const target = (parseFloat(e.target.value) || 50) / 100;
                                      const cur = normalizeSplits(subdivideColSplits, subdivideCols, 0.05);
                                      const low = idx === 0 ? 0.05 : cur[idx - 1] + 0.05;
                                      const high = idx === cur.length - 1 ? 0.95 : cur[idx + 1] - 0.05;
                                      cur[idx] = Math.max(low, Math.min(high, target));
                                      const next = [...cur];
                                      setSubdivideColSplits(next);
                                      if (selectedRoom) {
                                        persistRectSubdivision(selectedRoom.id, subdivideCols, subdivideRows, next, subdivideRowSplits);
                                      }
                                    }}
                                    className="flex-1 accent-cyan-600 h-1.5"
                                  />
                                  <span className="w-9 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                                    {Math.round(val * 100)}%
                                  </span>
                                </div>
                              ))}
                              {normalizeSplits(subdivideRowSplits, subdivideRows).map((val, idx) => (
                                <div key={`rs_${idx}`} className="flex items-center gap-2 text-[10px]">
                                  <span className="w-10 font-mono text-slate-600 dark:text-slate-400 shrink-0">
                                    Row {idx + 1}
                                  </span>
                                  <input
                                    type="range"
                                    min={5}
                                    max={95}
                                    step={1}
                                    value={Math.round(val * 100)}
                                    onChange={(e) => {
                                      const target = (parseFloat(e.target.value) || 50) / 100;
                                      const cur = normalizeSplits(subdivideRowSplits, subdivideRows, 0.05);
                                      const low = idx === 0 ? 0.05 : cur[idx - 1] + 0.05;
                                      const high = idx === cur.length - 1 ? 0.95 : cur[idx + 1] - 0.05;
                                      cur[idx] = Math.max(low, Math.min(high, target));
                                      const next = [...cur];
                                      setSubdivideRowSplits(next);
                                      if (selectedRoom) {
                                        persistRectSubdivision(selectedRoom.id, subdivideCols, subdivideRows, subdivideColSplits, next);
                                      }
                                    }}
                                    className="flex-1 accent-cyan-600 h-1.5"
                                  />
                                  <span className="w-9 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                                    {Math.round(val * 100)}%
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Extrusion Facility Panel with Subdivided Section Selector */}
                    {rectToolPanel === 'extrude' && (
                      <div className="p-2 rounded border border-amber-300 dark:border-amber-500/40 bg-amber-50/70 dark:bg-slate-900 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span className="font-semibold text-amber-950 dark:text-amber-200">
                            Extrude Section / Face (or drag yellow arrows)
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1">
                          <span className="text-slate-600 dark:text-slate-400 mr-1">Side:</span>
                          {(['top', 'right', 'bottom', 'left'] as RectSide[]).map((side) => (
                            <button
                              key={side}
                              type="button"
                              onClick={() => handleSelectSideForExtrude(side)}
                              className={`px-1.5 py-0.5 rounded capitalize text-[10px] border ${
                                extrudeSide === side
                                  ? 'bg-amber-600 text-white border-amber-500 font-semibold'
                                  : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                              }`}
                            >
                              {side}
                            </button>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-1">
                          <span className="text-slate-600 dark:text-slate-400 mr-1">Mode:</span>
                          {(
                            [
                              { id: 'section', label: 'Subdivided Section' },
                              { id: 'full', label: 'Full Face' },
                              { id: 'start', label: 'Wing Start (L)' },
                              { id: 'center', label: 'Center Bay (T)' },
                              { id: 'end', label: 'Wing End (L)' },
                            ] as { id: ActiveExtrudeProfile; label: string }[]
                          ).map((prof) => (
                            <button
                              key={prof.id}
                              type="button"
                              onClick={() => setExtrudeProfile(prof.id)}
                              className={`px-1.5 py-0.5 rounded text-[10px] border ${
                                extrudeProfile === prof.id
                                  ? 'bg-emerald-600 text-white border-emerald-500 font-semibold'
                                  : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                              }`}
                            >
                              {prof.label}
                            </button>
                          ))}
                        </div>

                        {/* Subdivided Section Grid & Edge Segment Selector */}
                        {extrudeProfile === 'section' && (() => {
                          const sideSecCount =
                            extrudeSide === 'top' || extrudeSide === 'bottom'
                              ? subdivideCols
                              : subdivideRows;
                          const sideSplits =
                            extrudeSide === 'top' || extrudeSide === 'bottom'
                              ? subdivideColSplits
                              : subdivideRowSplits;
                          const sideBounds = buildSplitBounds(sideSplits, sideSecCount);
                          const ppm = activeSheet && activeSheet.pixelsPerMeter > 0 ? activeSheet.pixelsPerMeter : 40;
                          const mult = dimUnit === 'ft' ? FEET_PER_METER : 1;
                          const sidePxLen =
                            extrudeSide === 'top' || extrudeSide === 'bottom'
                              ? selectedRoom.widthPx || 40
                              : selectedRoom.heightPx || 40;
                          const uBounds = buildSplitBounds(subdivideColSplits, subdivideCols);
                          const vBounds = buildSplitBounds(subdivideRowSplits, subdivideRows);

                          return (
                            <div className="p-1.5 rounded border border-amber-200 dark:border-slate-700 bg-white/90 dark:bg-slate-950 space-y-1.5">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                                <span className="font-medium text-slate-800 dark:text-slate-200">
                                  Subdivide Grid &amp; Select Section
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <label className="flex items-center gap-1">
                                    <span className="text-slate-500">C:</span>
                                    <input
                                      type="number"
                                      min={1}
                                      max={12}
                                      value={subdivideCols}
                                      onChange={(e) =>
                                        updateSubdivideCols(parseInt(e.target.value, 10) || 1)
                                      }
                                      className="w-10 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-1 py-0 font-mono text-center"
                                    />
                                  </label>
                                  <label className="flex items-center gap-1">
                                    <span className="text-slate-500">R:</span>
                                    <input
                                      type="number"
                                      min={1}
                                      max={12}
                                      value={subdivideRows}
                                      onChange={(e) =>
                                        updateSubdivideRows(parseInt(e.target.value, 10) || 1)
                                      }
                                      className="w-10 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-1 py-0 font-mono text-center"
                                    />
                                  </label>
                                </div>
                              </div>

                              {/* Interactive 2D Section Picker proportional to manual splits */}
                              <div className="flex items-start gap-2">
                                <div
                                  className="w-24 h-16 border border-slate-400 dark:border-slate-700 rounded overflow-hidden shrink-0 grid bg-slate-100 dark:bg-slate-900"
                                  style={{
                                    gridTemplateColumns: Array.from(
                                      { length: subdivideCols },
                                      (_, c) => `${((uBounds[c + 1] - uBounds[c]) * 100).toFixed(2)}%`
                                    ).join(' '),
                                    gridTemplateRows: Array.from(
                                      { length: subdivideRows },
                                      (_, r) => `${((vBounds[r + 1] - vBounds[r]) * 100).toFixed(2)}%`
                                    ).join(' '),
                                  }}
                                  title="Click a subdivided section to target it for extrusion (Shift+Click to multi-select)"
                                >
                                  {Array.from({ length: subdivideRows }, (_, r) =>
                                    Array.from({ length: subdivideCols }, (_, c) => {
                                      const activeCell =
                                        (extrudeSide === 'top' &&
                                          r === 0 &&
                                          extrudeSelectedSections.includes(c)) ||
                                        (extrudeSide === 'bottom' &&
                                          r === subdivideRows - 1 &&
                                          extrudeSelectedSections.includes(c)) ||
                                        (extrudeSide === 'left' &&
                                          c === 0 &&
                                          extrudeSelectedSections.includes(r)) ||
                                        (extrudeSide === 'right' &&
                                          c === subdivideCols - 1 &&
                                          extrudeSelectedSections.includes(r));
                                      return (
                                        <button
                                          key={`gcell_${r}_${c}`}
                                          type="button"
                                          onClick={(e) =>
                                            handleSelectGridCellForExtrude(r, c, e.shiftKey)
                                          }
                                          className={`border border-slate-300/70 dark:border-slate-700/80 text-[8px] font-mono leading-none flex items-center justify-center transition-colors ${
                                            activeCell
                                              ? 'bg-amber-500 text-slate-950 font-bold'
                                              : 'hover:bg-cyan-500/20 text-slate-600 dark:text-slate-400'
                                          }`}
                                        >
                                          {r + 1},{c + 1}
                                        </button>
                                      );
                                    })
                                  )}
                                </div>

                                <div className="flex-1 min-w-0 space-y-1">
                                  <div className="text-[10px] text-slate-600 dark:text-slate-400">
                                    {extrudeSide} edge sections (Shift+Click multi):
                                  </div>
                                  <div className="flex flex-wrap gap-1">
                                    {Array.from({ length: sideSecCount }, (_, idx) => {
                                      const spanDim =
                                        (((sideBounds[idx + 1] - sideBounds[idx]) * sidePxLen) / ppm) *
                                        mult;
                                      const isSel = extrudeSelectedSections.includes(idx);
                                      return (
                                        <button
                                          key={`esec_${idx}`}
                                          type="button"
                                          onClick={(e) =>
                                            handleToggleExtrudeSection(idx, e.shiftKey)
                                          }
                                          className={`px-1.5 py-0.5 rounded font-mono text-[10px] border transition-colors ${
                                            isSel
                                              ? 'bg-amber-600 text-white border-amber-500 font-semibold'
                                              : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:border-amber-400'
                                          }`}
                                        >
                                          S{idx + 1} ({spanDim.toFixed(1)}
                                          {dimUnit})
                                        </button>
                                      );
                                    })}
                                    {sideSecCount > 1 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExtrudeSelectedSections(
                                            Array.from({ length: sideSecCount }, (_, i) => i)
                                          )
                                        }
                                        className="px-1.5 py-0.5 rounded text-[10px] border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300"
                                      >
                                        All
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </div>

                              {/* Slide divider slider for active side inside Extrude */}
                              {sideSplits.length > 0 && (
                                <div className="pt-1 border-t border-slate-200 dark:border-slate-800 space-y-1">
                                  {normalizeSplits(sideSplits, sideSecCount, 0.05).map((val, idx) => (
                                    <div key={`ex_sl_${idx}`} className="flex items-center gap-2 text-[10px]">
                                      <span className="w-12 font-mono text-cyan-700 dark:text-cyan-300 shrink-0">
                                        Split {idx + 1}
                                      </span>
                                      <input
                                        type="range"
                                        min={5}
                                        max={95}
                                        step={1}
                                        value={Math.round(val * 100)}
                                        onChange={(e) => {
                                          const target = (parseFloat(e.target.value) || 50) / 100;
                                          const isCol = extrudeSide === 'top' || extrudeSide === 'bottom';
                                          const cur = normalizeSplits(isCol ? subdivideColSplits : subdivideRowSplits, sideSecCount, 0.05);
                                          const low = idx === 0 ? 0.05 : cur[idx - 1] + 0.05;
                                          const high = idx === cur.length - 1 ? 0.95 : cur[idx + 1] - 0.05;
                                          cur[idx] = Math.max(low, Math.min(high, target));
                                          const next = [...cur];
                                          if (isCol) {
                                            setSubdivideColSplits(next);
                                            if (selectedRoom) {
                                              persistRectSubdivision(selectedRoom.id, subdivideCols, subdivideRows, next, subdivideRowSplits);
                                            }
                                          } else {
                                            setSubdivideRowSplits(next);
                                            if (selectedRoom) {
                                              persistRectSubdivision(selectedRoom.id, subdivideCols, subdivideRows, subdivideColSplits, next);
                                            }
                                          }
                                        }}
                                        className="flex-1 accent-cyan-600 h-1.5"
                                      />
                                      <span className="w-9 text-right font-mono tabular-nums">
                                        {Math.round(val * 100)}%
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        <div className="flex flex-wrap items-center gap-2">
                          {(extrudeProfile === 'start' ||
                            extrudeProfile === 'center' ||
                            extrudeProfile === 'end') && (
                            <label className="flex items-center gap-1">
                              <span className="text-slate-600 dark:text-slate-400">Span %:</span>
                              <input
                                type="number"
                                min={15}
                                max={90}
                                step={5}
                                value={extrudeSpanPct}
                                onChange={(e) =>
                                  setExtrudeSpanPct(Math.max(15, Math.min(90, parseInt(e.target.value, 10) || 50)))
                                }
                                className="w-12 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1 py-0.5 font-mono text-slate-950 dark:text-white"
                              />
                            </label>
                          )}
                          <label className="flex items-center gap-1">
                            <span className="text-slate-600 dark:text-slate-400">Depth ({dimUnit}):</span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={extrudeDepthInput}
                              onChange={(e) => {
                                const cleaned = e.target.value.trim();
                                if (cleaned === '' || cleaned === '-' || /^-?\d*(\.\d{0,2})?$/.test(cleaned)) {
                                  setExtrudeDepthInput(cleaned);
                                }
                              }}
                              onKeyDown={(e) => e.key === 'Enter' && handleApplyNumericExtrude()}
                              className="w-16 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-0.5 font-mono text-slate-950 dark:text-white"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={handleApplyNumericExtrude}
                            className="ml-auto px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white font-semibold"
                          >
                            Apply Extrude
                          </button>
                        </div>

                        {/* Always show Col/Row subdivision sliders inside Extrude even in Full/Wing mode */}
                        {extrudeProfile !== 'section' && (subdivideColSplits.length > 0 || subdivideRowSplits.length > 0) && (
                          <div className="pt-1.5 border-t border-amber-200 dark:border-slate-800 space-y-1">
                            <div className="text-[10px] font-medium text-cyan-800 dark:text-cyan-300">
                              Subdivision Sliders ({subdivideCols}×{subdivideRows})
                            </div>
                            {normalizeSplits(subdivideColSplits, subdivideCols).map((val, idx) => (
                              <div key={`ex_all_cs_${idx}`} className="flex items-center gap-2 text-[10px]">
                                <span className="w-10 font-mono text-slate-600 dark:text-slate-400 shrink-0">Col {idx + 1}</span>
                                <input
                                  type="range"
                                  min={5}
                                  max={95}
                                  step={1}
                                  value={Math.round(val * 100)}
                                  onChange={(e) => {
                                    const target = (parseFloat(e.target.value) || 50) / 100;
                                    const cur = normalizeSplits(subdivideColSplits, subdivideCols, 0.05);
                                    const low = idx === 0 ? 0.05 : cur[idx - 1] + 0.05;
                                    const high = idx === cur.length - 1 ? 0.95 : cur[idx + 1] - 0.05;
                                    cur[idx] = Math.max(low, Math.min(high, target));
                                    const next = [...cur];
                                    setSubdivideColSplits(next);
                                    if (selectedRoom) persistRectSubdivision(selectedRoom.id, subdivideCols, subdivideRows, next, subdivideRowSplits);
                                  }}
                                  className="flex-1 accent-cyan-600 h-1.5"
                                />
                                <span className="w-9 text-right font-mono tabular-nums">{Math.round(val * 100)}%</span>
                              </div>
                            ))}
                            {normalizeSplits(subdivideRowSplits, subdivideRows).map((val, idx) => (
                              <div key={`ex_all_rs_${idx}`} className="flex items-center gap-2 text-[10px]">
                                <span className="w-10 font-mono text-slate-600 dark:text-slate-400 shrink-0">Row {idx + 1}</span>
                                <input
                                  type="range"
                                  min={5}
                                  max={95}
                                  step={1}
                                  value={Math.round(val * 100)}
                                  onChange={(e) => {
                                    const target = (parseFloat(e.target.value) || 50) / 100;
                                    const cur = normalizeSplits(subdivideRowSplits, subdivideRows, 0.05);
                                    const low = idx === 0 ? 0.05 : cur[idx - 1] + 0.05;
                                    const high = idx === cur.length - 1 ? 0.95 : cur[idx + 1] - 0.05;
                                    cur[idx] = Math.max(low, Math.min(high, target));
                                    const next = [...cur];
                                    setSubdivideRowSplits(next);
                                    if (selectedRoom) persistRectSubdivision(selectedRoom.id, subdivideCols, subdivideRows, subdivideColSplits, next);
                                  }}
                                  className="flex-1 accent-cyan-600 h-1.5"
                                />
                                <span className="w-9 text-right font-mono tabular-nums">{Math.round(val * 100)}%</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Persistent Subdivision Sliders strip whenever a subdivided/extruded rectangle is selected */}
                    {rectToolPanel === 'none' && Boolean(selectedRoom.subdivision) && (subdivideColSplits.length > 0 || subdivideRowSplits.length > 0) && (
                      <div className="p-2 rounded border border-cyan-300/70 dark:border-cyan-500/30 bg-cyan-50/50 dark:bg-slate-900/80 space-y-1">
                        <div className="flex items-center justify-between text-[10px]">
                          <span className="font-semibold text-cyan-900 dark:text-cyan-200">
                            Subdivision Sliders ({subdivideCols}×{subdivideRows})
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              updateSubdivideCols(subdivideCols);
                              updateSubdivideRows(subdivideRows);
                            }}
                            className="text-cyan-700 dark:text-cyan-400 hover:underline"
                          >
                            Reset Equal
                          </button>
                        </div>
                        {normalizeSplits(subdivideColSplits, subdivideCols).map((val, idx) => (
                          <div key={`pers_cs_${idx}`} className="flex items-center gap-2 text-[10px]">
                            <span className="w-10 font-mono text-slate-600 dark:text-slate-400 shrink-0">Col {idx + 1}</span>
                            <input
                              type="range"
                              min={5}
                              max={95}
                              step={1}
                              value={Math.round(val * 100)}
                              onChange={(e) => {
                                const target = (parseFloat(e.target.value) || 50) / 100;
                                const cur = normalizeSplits(subdivideColSplits, subdivideCols, 0.05);
                                const low = idx === 0 ? 0.05 : cur[idx - 1] + 0.05;
                                const high = idx === cur.length - 1 ? 0.95 : cur[idx + 1] - 0.05;
                                cur[idx] = Math.max(low, Math.min(high, target));
                                const next = [...cur];
                                setSubdivideColSplits(next);
                                persistRectSubdivision(selectedRoom.id, subdivideCols, subdivideRows, next, subdivideRowSplits);
                              }}
                              className="flex-1 accent-cyan-600 h-1.5"
                            />
                            <span className="w-9 text-right font-mono tabular-nums">{Math.round(val * 100)}%</span>
                          </div>
                        ))}
                        {normalizeSplits(subdivideRowSplits, subdivideRows).map((val, idx) => (
                          <div key={`pers_rs_${idx}`} className="flex items-center gap-2 text-[10px]">
                            <span className="w-10 font-mono text-slate-600 dark:text-slate-400 shrink-0">Row {idx + 1}</span>
                            <input
                              type="range"
                              min={5}
                              max={95}
                              step={1}
                              value={Math.round(val * 100)}
                              onChange={(e) => {
                                const target = (parseFloat(e.target.value) || 50) / 100;
                                const cur = normalizeSplits(subdivideRowSplits, subdivideRows, 0.05);
                                const low = idx === 0 ? 0.05 : cur[idx - 1] + 0.05;
                                const high = idx === cur.length - 1 ? 0.95 : cur[idx + 1] - 0.05;
                                cur[idx] = Math.max(low, Math.min(high, target));
                                const next = [...cur];
                                setSubdivideRowSplits(next);
                                persistRectSubdivision(selectedRoom.id, subdivideCols, subdivideRows, subdivideColSplits, next);
                              }}
                              className="flex-1 accent-cyan-600 h-1.5"
                            />
                            <span className="w-9 text-right font-mono tabular-nums">{Math.round(val * 100)}%</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Circle Typed Resize + Subdivision Facility */}
                {selectedRoom.shapeType === 'circle' && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-1 text-slate-700 dark:text-slate-300">
                        <span>Diameter ({dimUnit}):</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={typedDiaInput}
                          onFocus={() => {
                            focusedDimFieldRef.current = 'circle-d';
                          }}
                          onChange={(e) => {
                            const next = acceptTwoDecimalInput(e.target.value, typedDiaInput);
                            if (next === null) return;
                            setTypedDiaInput(next);
                            applyTypedCircleSize(next);
                          }}
                          onBlur={() => {
                            focusedDimFieldRef.current = null;
                            const ppm = activeSheet && activeSheet.pixelsPerMeter > 0 ? activeSheet.pixelsPerMeter : 40;
                            const mult = dimUnit === 'ft' ? FEET_PER_METER : 1;
                            const parsed = parseFloat(typedDiaInput);
                            if (!isNaN(parsed) && parsed > 0) {
                              const rounded = Math.round(parsed * 100) / 100;
                              applyTypedCircleSize(rounded.toFixed(2));
                              setTypedDiaInput(rounded.toFixed(2));
                            } else {
                              setTypedDiaInput((computeRoomMetrics(selectedRoom, ppm).diameterM * mult).toFixed(2));
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.currentTarget.blur();
                            }
                          }}
                          className="w-16 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 focus:border-emerald-500 rounded px-1.5 py-0.5 font-mono text-slate-950 dark:text-white"
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() =>
                          setRectToolPanel((p) => (p === 'subdivide' ? 'none' : 'subdivide'))
                        }
                        className={`flex items-center gap-1 px-2 py-1 rounded border font-semibold transition-colors ${
                          rectToolPanel === 'subdivide'
                            ? 'bg-cyan-600 text-white border-cyan-500'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Grid2x2 className="w-3 h-3" />
                        <span>Subdivision</span>
                        <kbd className="font-mono text-[9px] opacity-80">S</kbd>
                      </button>
                    </div>

                    {(rectToolPanel === 'subdivide' || Boolean(selectedRoom.circleSubdivision)) && (
                      <div className="p-2 rounded border border-cyan-300 dark:border-cyan-500/40 bg-cyan-50/70 dark:bg-slate-900 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span className="font-semibold text-cyan-900 dark:text-cyan-200">
                            Subdivision — Circle (drag cyan rays &amp; rings)
                          </span>
                          <div className="flex flex-wrap items-center gap-1">
                            {[
                              { label: '2 Wedges', s: 2, r: 1 },
                              { label: '4 Quad', s: 4, r: 1 },
                              { label: '6 Radial', s: 6, r: 1 },
                              { label: '2×2 Rings', s: 2, r: 2 },
                            ].map((preset) => (
                              <button
                                key={preset.label}
                                type="button"
                                onClick={() => {
                                  const nextA = Array.from({ length: preset.s }, (_, i) => Number(((i * 360) / preset.s).toFixed(2)));
                                  const nextR = Array.from({ length: Math.max(0, preset.r - 1) }, (_, i) => (i + 1) / preset.r);
                                  setCircleSubSectors(preset.s);
                                  setCircleSubRings(preset.r);
                                  setCircleAngleSplitsDeg(nextA);
                                  setCircleRingSplits(nextR);
                                  persistCircleSubdivision(selectedRoom.id, preset.s, preset.r, nextA, nextR);
                                }}
                                className={`px-1.5 py-0.5 rounded font-mono text-[10px] border ${
                                  circleSubSectors === preset.s && circleSubRings === preset.r
                                    ? 'bg-cyan-600 text-white border-cyan-500'
                                    : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                                }`}
                              >
                                {preset.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <label className="flex items-center gap-1">
                            <span className="text-slate-600 dark:text-slate-400">Sectors:</span>
                            <input
                              type="number"
                              min={1}
                              max={16}
                              value={circleSubSectors}
                              onChange={(e) => updateCircleSectors(parseInt(e.target.value, 10) || 1)}
                              className="w-11 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1 py-0.5 font-mono text-center text-slate-950 dark:text-white"
                            />
                          </label>
                          <label className="flex items-center gap-1">
                            <span className="text-slate-600 dark:text-slate-400">Rings:</span>
                            <input
                              type="number"
                              min={1}
                              max={4}
                              value={circleSubRings}
                              onChange={(e) => updateCircleRings(parseInt(e.target.value, 10) || 1)}
                              className="w-11 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1 py-0.5 font-mono text-center text-slate-950 dark:text-white"
                            />
                          </label>
                          <label className="flex items-center gap-1">
                            <span className="text-slate-600 dark:text-slate-400">Gap ({dimUnit}):</span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={subdivideGapInput}
                              onChange={(e) => {
                                const next = acceptTwoDecimalInput(e.target.value, subdivideGapInput);
                                if (next !== null) setSubdivideGapInput(next);
                              }}
                              className="w-12 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1 py-0.5 font-mono text-slate-950 dark:text-white"
                            />
                          </label>
                          <button
                            type="button"
                            disabled={circleSubSectors * circleSubRings <= 1}
                            onClick={() => handleSubdivideSelectedShape()}
                            className="ml-auto px-2.5 py-1 rounded bg-cyan-600 hover:bg-cyan-500 disabled:opacity-45 text-white font-semibold"
                          >
                            Split ({circleSubSectors * circleSubRings})
                          </button>
                        </div>

                        {(circleSubSectors > 1 || circleSubRings > 1) && (
                          <div className="pt-1.5 border-t border-cyan-200 dark:border-cyan-500/20 space-y-1.5">
                            <div className="flex items-center justify-between text-[10px]">
                              <span className="text-cyan-900 dark:text-cyan-300 font-medium">
                                Manual Angle &amp; Ring Sliders
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  const nextA = circleSubSectors > 1 ? Array.from({ length: circleSubSectors }, (_, i) => Number(((i * 360) / circleSubSectors).toFixed(2))) : [];
                                  const nextR = Array.from({ length: Math.max(0, circleSubRings - 1) }, (_, i) => (i + 1) / circleSubRings);
                                  setCircleAngleSplitsDeg(nextA);
                                  setCircleRingSplits(nextR);
                                  persistCircleSubdivision(selectedRoom.id, circleSubSectors, circleSubRings, nextA, nextR);
                                }}
                                className="text-cyan-700 dark:text-cyan-400 hover:underline"
                              >
                                Reset Equal
                              </button>
                            </div>
                            <div className="space-y-1 max-h-28 overflow-y-auto pr-1">
                              {circleSubSectors > 1 &&
                                normalizeAngleSplitsDeg(circleAngleSplitsDeg, circleSubSectors).map((deg, idx, arr) => {
                                  const minSpan = Math.min(12, 300 / Math.max(2, arr.length));
                                  const low = idx === 0 ? Math.max(0, arr[arr.length - 1] - 360 + minSpan) : arr[idx - 1] + minSpan;
                                  const high = idx === arr.length - 1 ? Math.min(359, 360 + arr[0] - minSpan) : arr[idx + 1] - minSpan;
                                  return (
                                    <div key={`cang_sl_${idx}`} className="flex items-center gap-2 text-[10px]">
                                      <span className="w-11 font-mono text-slate-600 dark:text-slate-400 shrink-0">
                                        Ray {idx + 1}
                                      </span>
                                      <input
                                        type="range"
                                        min={Math.ceil(low)}
                                        max={Math.floor(high)}
                                        step={1}
                                        value={Math.round(deg)}
                                        onChange={(e) => {
                                          const target = parseFloat(e.target.value) || 0;
                                          const next = [...arr];
                                          next[idx] = Math.max(low, Math.min(high, target));
                                          setCircleAngleSplitsDeg(next);
                                          persistCircleSubdivision(selectedRoom.id, circleSubSectors, circleSubRings, next, circleRingSplits);
                                        }}
                                        className="flex-1 accent-cyan-600 h-1.5"
                                      />
                                      <span className="w-9 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                                        {Math.round(deg)}°
                                      </span>
                                    </div>
                                  );
                                })}
                              {circleSubRings > 1 &&
                                normalizeSplits(circleRingSplits, circleSubRings, 0.14).map((val, idx, arr) => (
                                  <div key={`crng_sl_${idx}`} className="flex items-center gap-2 text-[10px]">
                                    <span className="w-11 font-mono text-slate-600 dark:text-slate-400 shrink-0">
                                      Ring {idx + 1}
                                    </span>
                                    <input
                                      type="range"
                                      min={14}
                                      max={86}
                                      step={1}
                                      value={Math.round(val * 100)}
                                      onChange={(e) => {
                                        const target = (parseFloat(e.target.value) || 50) / 100;
                                        const cur = [...arr];
                                        const low = idx === 0 ? 0.14 : cur[idx - 1] + 0.14;
                                        const high = idx === cur.length - 1 ? 0.86 : cur[idx + 1] - 0.14;
                                        cur[idx] = Math.max(low, Math.min(high, target));
                                        setCircleRingSplits(cur);
                                        persistCircleSubdivision(selectedRoom.id, circleSubSectors, circleSubRings, circleAngleSplitsDeg, cur);
                                      }}
                                      className="flex-1 accent-cyan-600 h-1.5"
                                    />
                                    <span className="w-9 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                                      {Math.round(val * 100)}%
                                    </span>
                                  </div>
                                ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Polygon Resize Options + Manual Individual Edge Length Typing */}
                {selectedRoom.shapeType === 'polygon' && (
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex items-center gap-1 text-slate-700 dark:text-slate-300">
                        <span>W ({dimUnit}):</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={typedWidthInput}
                          onFocus={() => {
                            focusedDimFieldRef.current = 'poly-w';
                          }}
                          onChange={(e) => {
                            const next = acceptTwoDecimalInput(e.target.value, typedWidthInput);
                            if (next !== null) setTypedWidthInput(next);
                          }}
                          onBlur={() => {
                            focusedDimFieldRef.current = null;
                            const parsed = parseFloat(typedWidthInput);
                            if (!isNaN(parsed) && parsed > 0) {
                              const rounded = (Math.round(parsed * 100) / 100).toFixed(2);
                              applyTypedPolygonResize(rounded, typedLengthInput, 'w');
                              setTypedWidthInput(rounded);
                            } else if (activeSheet) {
                              const ppm = activeSheet.pixelsPerMeter > 0 ? activeSheet.pixelsPerMeter : 40;
                              const mult = dimUnit === 'ft' ? FEET_PER_METER : 1;
                              setTypedWidthInput((computeRoomMetrics(selectedRoom, ppm).widthM * mult).toFixed(2));
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.currentTarget.blur();
                            }
                          }}
                          className="w-16 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 focus:border-emerald-500 rounded px-1.5 py-0.5 font-mono text-slate-950 dark:text-white"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => setLockAspect((v) => !v)}
                        className="p-1 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white"
                        title={lockAspect ? 'Aspect ratio locked' : 'Aspect ratio unlocked'}
                      >
                        {lockAspect ? <Lock className="w-3 h-3 text-emerald-600 dark:text-emerald-400" /> : <Unlock className="w-3 h-3" />}
                      </button>
                      <label className="flex items-center gap-1 text-slate-700 dark:text-slate-300">
                        <span>L ({dimUnit}):</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={typedLengthInput}
                          onFocus={() => {
                            focusedDimFieldRef.current = 'poly-l';
                          }}
                          onChange={(e) => {
                            const next = acceptTwoDecimalInput(e.target.value, typedLengthInput);
                            if (next !== null) setTypedLengthInput(next);
                          }}
                          onBlur={() => {
                            focusedDimFieldRef.current = null;
                            const parsed = parseFloat(typedLengthInput);
                            if (!isNaN(parsed) && parsed > 0) {
                              const rounded = (Math.round(parsed * 100) / 100).toFixed(2);
                              applyTypedPolygonResize(typedWidthInput, rounded, 'l');
                              setTypedLengthInput(rounded);
                            } else if (activeSheet) {
                              const ppm = activeSheet.pixelsPerMeter > 0 ? activeSheet.pixelsPerMeter : 40;
                              const mult = dimUnit === 'ft' ? FEET_PER_METER : 1;
                              setTypedLengthInput((computeRoomMetrics(selectedRoom, ppm).lengthM * mult).toFixed(2));
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.currentTarget.blur();
                            }
                          }}
                          className="w-16 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 focus:border-emerald-500 rounded px-1.5 py-0.5 font-mono text-slate-950 dark:text-white"
                        />
                      </label>
                      <div className="flex items-center gap-1">
                        <span className="text-slate-600 dark:text-slate-400">Scale %:</span>
                        <input
                          type="number"
                          min="5"
                          step="5"
                          value={typedScalePct}
                          onFocus={() => {
                            focusedDimFieldRef.current = 'scale-pct';
                          }}
                          onBlur={() => {
                            focusedDimFieldRef.current = null;
                          }}
                          onChange={(e) => setTypedScalePct(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && applyTypedScalePct()}
                          className="w-12 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-1 py-0.5 font-mono text-cyan-700 dark:text-cyan-300"
                        />
                        <button
                          type="button"
                          onClick={applyTypedScalePct}
                          className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700"
                        >
                          Resize
                        </button>
                      </div>
                    </div>

                    {/* Edge-by-Edge Manual Size Typing */}
                    {selectedRoomPolygonEdges.length > 0 && (
                      <div className="bg-white dark:bg-slate-900/90 border border-slate-300 dark:border-slate-800 rounded p-1.5">
                        <div className="flex items-center justify-between text-[10px] text-slate-600 dark:text-slate-400 mb-1">
                          <span>Manual Edge Lengths ({dimUnit}) — Press Enter or Set:</span>
                          <span>Click blue dot on canvas to split edge</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
                          {selectedRoomPolygonEdges.map((ed) => (
                            <div
                              key={ed.index}
                              className="flex items-center gap-1 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded px-1.5 py-0.5"
                            >
                              <span className="font-mono text-sky-700 dark:text-sky-300 font-semibold">
                                E{ed.index + 1}
                              </span>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={typedEdgeInputs[ed.index] ?? ''}
                                onFocus={() => {
                                  focusedDimFieldRef.current = `edge-${ed.index}`;
                                }}
                                onChange={(e) => {
                                  const prevVal = typedEdgeInputs[ed.index] ?? '';
                                  const next = acceptTwoDecimalInput(e.target.value, prevVal);
                                  if (next === null) return;
                                  setTypedEdgeInputs((prev) => ({
                                    ...prev,
                                    [ed.index]: next,
                                  }));
                                }}
                                onBlur={() => {
                                  focusedDimFieldRef.current = null;
                                  const raw = typedEdgeInputs[ed.index] || '';
                                  const parsed = parseFloat(raw);
                                  const mult = dimUnit === 'ft' ? FEET_PER_METER : 1;
                                  const curDisp = Math.round(ed.lengthM * mult * 100) / 100;
                                  if (!isNaN(parsed) && parsed > 0) {
                                    const rounded = Math.round(parsed * 100) / 100;
                                    if (Math.abs(rounded - curDisp) >= 0.005) {
                                      applyPolygonEdgeLength(ed.index, rounded.toFixed(2));
                                    }
                                    setTypedEdgeInputs((prev) => ({
                                      ...prev,
                                      [ed.index]: rounded.toFixed(2),
                                    }));
                                  } else {
                                    setTypedEdgeInputs((prev) => ({
                                      ...prev,
                                      [ed.index]: curDisp.toFixed(2),
                                    }));
                                  }
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    const raw = typedEdgeInputs[ed.index] || '';
                                    const parsed = parseFloat(raw);
                                    if (!isNaN(parsed) && parsed > 0) {
                                      applyPolygonEdgeLength(
                                        ed.index,
                                        (Math.round(parsed * 100) / 100).toFixed(2)
                                      );
                                    }
                                    e.currentTarget.blur();
                                  }
                                }}
                                className="w-14 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-1 py-0 font-mono text-slate-950 dark:text-white text-[11px]"
                              />
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => {
                                  focusedDimFieldRef.current = null;
                                  const raw = typedEdgeInputs[ed.index] || '';
                                  const parsed = parseFloat(raw);
                                  if (!isNaN(parsed) && parsed > 0) {
                                    applyPolygonEdgeLength(
                                      ed.index,
                                      (Math.round(parsed * 100) / 100).toFixed(2)
                                    );
                                  }
                                }}
                                className="text-[10px] text-emerald-700 dark:text-emerald-400 hover:text-emerald-900 dark:hover:text-emerald-300 font-semibold"
                              >
                                Set
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Polygon Subdivision (S) & Extrude Shape (E) Facility Toggles */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          setRectToolPanel((p) => (p === 'subdivide' ? 'none' : 'subdivide'))
                        }
                        className={`flex items-center gap-1 px-2 py-1 rounded border font-semibold transition-colors ${
                          rectToolPanel === 'subdivide'
                            ? 'bg-cyan-600 text-white border-cyan-500'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Grid2x2 className="w-3 h-3" />
                        <span>Subdivision</span>
                        <kbd className="font-mono text-[9px] opacity-80">S</kbd>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setRectToolPanel((p) => (p === 'extrude' ? 'none' : 'extrude'))
                        }
                        className={`flex items-center gap-1 px-2 py-1 rounded border font-semibold transition-colors ${
                          rectToolPanel === 'extrude'
                            ? 'bg-amber-600 text-white border-amber-500'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-800'
                        }`}
                      >
                        <ArrowUpFromLine className="w-3 h-3" />
                        <span>Extrude Shape</span>
                        <kbd className="font-mono text-[9px] opacity-80">E</kbd>
                      </button>
                    </div>

                    {/* Polygon Grid Subdivision Panel + Persistent Sliders (visible in Subdivision mode or on any extruded subdivided polygon) */}
                    {(rectToolPanel === 'subdivide' || Boolean(selectedRoom.subdivision)) && (
                      <div className="p-2 rounded border border-cyan-300 dark:border-cyan-500/40 bg-cyan-50/70 dark:bg-slate-900 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span className="font-semibold text-cyan-900 dark:text-cyan-200">
                            {rectToolPanel === 'subdivide'
                              ? 'Subdivision — Polygon (drag cyan handles)'
                              : `Subdivision Sliders (${subdivideCols}×${subdivideRows})`}
                          </span>
                          <div className="flex items-center gap-1">
                            {[
                              { label: '2×1', c: 2, r: 1 },
                              { label: '1×2', c: 1, r: 2 },
                              { label: '2×2', c: 2, r: 2 },
                              { label: '3×1', c: 3, r: 1 },
                            ].map((preset) => (
                              <button
                                key={`pgrid_${preset.label}`}
                                type="button"
                                onClick={() => {
                                  updateSubdivideCols(preset.c);
                                  updateSubdivideRows(preset.r);
                                }}
                                className={`px-1.5 py-0.5 rounded font-mono text-[10px] border ${
                                  subdivideCols === preset.c && subdivideRows === preset.r
                                    ? 'bg-cyan-600 text-white border-cyan-500'
                                    : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                                }`}
                              >
                                {preset.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <label className="flex items-center gap-1">
                            <span className="text-slate-600 dark:text-slate-400">Cols:</span>
                            <input
                              type="number"
                              min={1}
                              max={12}
                              value={subdivideCols}
                              onChange={(e) =>
                                updateSubdivideCols(parseInt(e.target.value, 10) || 1)
                              }
                              className="w-11 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1 py-0.5 font-mono text-center text-slate-950 dark:text-white"
                            />
                          </label>
                          <label className="flex items-center gap-1">
                            <span className="text-slate-600 dark:text-slate-400">Rows:</span>
                            <input
                              type="number"
                              min={1}
                              max={12}
                              value={subdivideRows}
                              onChange={(e) =>
                                updateSubdivideRows(parseInt(e.target.value, 10) || 1)
                              }
                              className="w-11 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1 py-0.5 font-mono text-center text-slate-950 dark:text-white"
                            />
                          </label>
                          <label className="flex items-center gap-1">
                            <span className="text-slate-600 dark:text-slate-400">Gap ({dimUnit}):</span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={subdivideGapInput}
                              onChange={(e) => {
                                const next = acceptTwoDecimalInput(e.target.value, subdivideGapInput);
                                if (next !== null) setSubdivideGapInput(next);
                              }}
                              className="w-12 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1 py-0.5 font-mono text-slate-950 dark:text-white"
                            />
                          </label>
                          <button
                            type="button"
                            disabled={subdivideCols * subdivideRows <= 1}
                            onClick={() => handleSubdivideSelectedShape(subdivideCols, subdivideRows)}
                            className="ml-auto px-2.5 py-1 rounded bg-cyan-600 hover:bg-cyan-500 disabled:opacity-45 text-white font-semibold"
                          >
                            Split ({subdivideCols * subdivideRows})
                          </button>
                        </div>

                        {(subdivideColSplits.length > 0 || subdivideRowSplits.length > 0) && (
                          <div className="pt-1.5 border-t border-cyan-200 dark:border-cyan-500/20 space-y-1">
                            <div className="flex items-center justify-between text-[10px]">
                              <span className="text-cyan-900 dark:text-cyan-300 font-medium">
                                Grid Divider Sliders
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  updateSubdivideCols(subdivideCols);
                                  updateSubdivideRows(subdivideRows);
                                }}
                                className="text-cyan-700 dark:text-cyan-400 hover:underline"
                              >
                                Reset Equal
                              </button>
                            </div>
                            {normalizeSplits(subdivideColSplits, subdivideCols).map((val, idx) => (
                              <div key={`pgrid_cs_${idx}`} className="flex items-center gap-2 text-[10px]">
                                <span className="w-10 font-mono text-slate-600 dark:text-slate-400 shrink-0">
                                  Col {idx + 1}
                                </span>
                                <input
                                  type="range"
                                  min={5}
                                  max={95}
                                  step={1}
                                  value={Math.round(val * 100)}
                                  onChange={(e) => {
                                    const target = (parseFloat(e.target.value) || 50) / 100;
                                    const cur = normalizeSplits(subdivideColSplits, subdivideCols, 0.05);
                                    const low = idx === 0 ? 0.05 : cur[idx - 1] + 0.05;
                                    const high = idx === cur.length - 1 ? 0.95 : cur[idx + 1] - 0.05;
                                    cur[idx] = Math.max(low, Math.min(high, target));
                                    const next = [...cur];
                                    setSubdivideColSplits(next);
                                    persistRectSubdivision(selectedRoom.id, subdivideCols, subdivideRows, next, subdivideRowSplits);
                                  }}
                                  className="flex-1 accent-cyan-600 h-1.5"
                                />
                                <span className="w-9 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                                  {Math.round(val * 100)}%
                                </span>
                              </div>
                            ))}
                            {normalizeSplits(subdivideRowSplits, subdivideRows).map((val, idx) => (
                              <div key={`pgrid_rs_${idx}`} className="flex items-center gap-2 text-[10px]">
                                <span className="w-10 font-mono text-slate-600 dark:text-slate-400 shrink-0">
                                  Row {idx + 1}
                                </span>
                                <input
                                  type="range"
                                  min={5}
                                  max={95}
                                  step={1}
                                  value={Math.round(val * 100)}
                                  onChange={(e) => {
                                    const target = (parseFloat(e.target.value) || 50) / 100;
                                    const cur = normalizeSplits(subdivideRowSplits, subdivideRows, 0.05);
                                    const low = idx === 0 ? 0.05 : cur[idx - 1] + 0.05;
                                    const high = idx === cur.length - 1 ? 0.95 : cur[idx + 1] - 0.05;
                                    cur[idx] = Math.max(low, Math.min(high, target));
                                    const next = [...cur];
                                    setSubdivideRowSplits(next);
                                    persistRectSubdivision(selectedRoom.id, subdivideCols, subdivideRows, subdivideColSplits, next);
                                  }}
                                  className="flex-1 accent-cyan-600 h-1.5"
                                />
                                <span className="w-9 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                                  {Math.round(val * 100)}%
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Persistent Edge Section Subdivision Sliders when extruded or inside Extrude/Subdivide */}
                    {rectToolPanel !== 'extrude' &&
                      Boolean(selectedRoom.polySubdivision) &&
                      selectedRoomPolygonEdges.length > 0 && (
                        <div className="p-2 rounded border border-cyan-300/70 dark:border-cyan-500/30 bg-cyan-50/50 dark:bg-slate-900/80 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
                            <span className="font-semibold text-cyan-900 dark:text-cyan-200">
                              Edge E{((polyExtrudeEdgeIdx % selectedRoomPolygonEdges.length) + selectedRoomPolygonEdges.length) % selectedRoomPolygonEdges.length + 1} Subdivision Sliders
                            </span>
                            <label className="flex items-center gap-1">
                              <span className="text-slate-600 dark:text-slate-400">Sections:</span>
                              <input
                                type="number"
                                min={1}
                                max={8}
                                value={polyExtrudeSectionCount}
                                onChange={(e) => updatePolyEdgeSections(parseInt(e.target.value, 10) || 1)}
                                className="w-10 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1 py-0 font-mono text-center"
                              />
                            </label>
                          </div>
                          {polyExtrudeSectionCount > 1 &&
                            normalizeSplits(polyExtrudeSplits, polyExtrudeSectionCount, 0.05).map(
                              (val, idx) => (
                                <div key={`psl_p_${idx}`} className="flex items-center gap-2 text-[10px]">
                                  <span className="w-12 font-mono text-cyan-700 dark:text-cyan-300 shrink-0">
                                    Split {idx + 1}
                                  </span>
                                  <input
                                    type="range"
                                    min={5}
                                    max={95}
                                    step={1}
                                    value={Math.round(val * 100)}
                                    onChange={(e) => {
                                      const target = (parseFloat(e.target.value) || 50) / 100;
                                      const cur = normalizeSplits(polyExtrudeSplits, polyExtrudeSectionCount, 0.05);
                                      const low = idx === 0 ? 0.05 : cur[idx - 1] + 0.05;
                                      const high = idx === cur.length - 1 ? 0.95 : cur[idx + 1] - 0.05;
                                      cur[idx] = Math.max(low, Math.min(high, target));
                                      const next = [...cur];
                                      setPolyExtrudeSplits(next);
                                      persistPolySubdivision(selectedRoom.id, polyExtrudeEdgeIdx, polyExtrudeSectionCount, next);
                                    }}
                                    className="flex-1 accent-cyan-600 h-1.5"
                                  />
                                  <span className="w-9 text-right font-mono tabular-nums">
                                    {Math.round(val * 100)}%
                                  </span>
                                </div>
                              )
                            )}
                        </div>
                      )}

                    {rectToolPanel === 'extrude' && selectedRoomPolygonEdges.length > 0 && (() => {
                      const activeEdge =
                        selectedRoomPolygonEdges.find((e) => e.index === polyExtrudeEdgeIdx) ||
                        selectedRoomPolygonEdges[0];
                      const pBounds = buildSplitBounds(polyExtrudeSplits, polyExtrudeSectionCount);
                      const mult = dimUnit === 'ft' ? FEET_PER_METER : 1;

                      return (
                        <div className="p-2 rounded border border-amber-300 dark:border-amber-500/40 bg-amber-50/70 dark:bg-slate-900 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-1">
                            <span className="font-semibold text-amber-950 dark:text-amber-200">
                              Polygon Edge Section Extrude
                            </span>
                            <label className="flex items-center gap-1 text-[10px]">
                              <span className="text-slate-600 dark:text-slate-400">Sections:</span>
                              <input
                                type="number"
                                min={1}
                                max={8}
                                value={polyExtrudeSectionCount}
                                onChange={(e) =>
                                  updatePolyEdgeSections(parseInt(e.target.value, 10) || 1)
                                }
                                className="w-10 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1 py-0 font-mono text-center"
                              />
                            </label>
                          </div>

                          <div className="flex flex-wrap items-center gap-1">
                            <span className="text-slate-600 dark:text-slate-400 mr-1">Edge:</span>
                              {selectedRoomPolygonEdges.map((ed) => (
                              <button
                                key={`pe_btn_${ed.index}`}
                                type="button"
                                onClick={() => selectPolySubdivisionEdge(ed.index)}
                                className={`px-1.5 py-0.5 rounded font-mono text-[10px] border ${
                                  activeEdge.index === ed.index
                                    ? 'bg-amber-600 text-white border-amber-500 font-semibold'
                                    : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                                }`}
                              >
                                E{ed.index + 1}
                              </button>
                            ))}
                          </div>

                          <div className="flex flex-wrap items-center gap-1">
                            <span className="text-slate-600 dark:text-slate-400 mr-1">Section:</span>
                            {Array.from({ length: polyExtrudeSectionCount }, (_, idx) => {
                              const secLen =
                                activeEdge.lengthM * (pBounds[idx + 1] - pBounds[idx]) * mult;
                              const isSel = polyExtrudeSelectedSections.includes(idx);
                              return (
                                <button
                                  key={`psec_${idx}`}
                                  type="button"
                                  onClick={(e) => {
                                    setPolyExtrudeSelectedSections((prev) => {
                                      if (!e.shiftKey) return [idx];
                                      if (prev.includes(idx)) {
                                        return prev.length > 1
                                          ? prev.filter((i) => i !== idx)
                                          : prev;
                                      }
                                      return [...prev, idx].sort((a, b) => a - b);
                                    });
                                  }}
                                  className={`px-1.5 py-0.5 rounded font-mono text-[10px] border ${
                                    isSel
                                      ? 'bg-emerald-600 text-white border-emerald-500 font-semibold'
                                      : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                                  }`}
                                >
                                  S{idx + 1} ({secLen.toFixed(1)}
                                  {dimUnit})
                                </button>
                              );
                            })}
                          </div>

                          {polyExtrudeSectionCount > 1 && (
                            <div className="space-y-1 pt-1 border-t border-amber-200 dark:border-slate-800">
                              {normalizeSplits(polyExtrudeSplits, polyExtrudeSectionCount, 0.05).map(
                                (val, idx) => (
                                  <div key={`psl_${idx}`} className="flex items-center gap-2 text-[10px]">
                                    <span className="w-12 font-mono text-cyan-700 dark:text-cyan-300 shrink-0">
                                      Split {idx + 1}
                                    </span>
                                    <input
                                      type="range"
                                      min={5}
                                      max={95}
                                      step={1}
                                      value={Math.round(val * 100)}
                                      onChange={(e) => {
                                        const target = (parseFloat(e.target.value) || 50) / 100;
                                        const cur = normalizeSplits(polyExtrudeSplits, polyExtrudeSectionCount, 0.05);
                                        const low = idx === 0 ? 0.05 : cur[idx - 1] + 0.05;
                                        const high =
                                          idx === cur.length - 1 ? 0.95 : cur[idx + 1] - 0.05;
                                        cur[idx] = Math.max(low, Math.min(high, target));
                                        const next = [...cur];
                                        setPolyExtrudeSplits(next);
                                        if (selectedRoom) {
                                          persistPolySubdivision(selectedRoom.id, polyExtrudeEdgeIdx, polyExtrudeSectionCount, next);
                                        }
                                      }}
                                      className="flex-1 accent-cyan-600 h-1.5"
                                    />
                                    <span className="w-9 text-right font-mono tabular-nums">
                                      {Math.round(val * 100)}%
                                    </span>
                                  </div>
                                )
                              )}
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-2">
                            <label className="flex items-center gap-1">
                              <span className="text-slate-600 dark:text-slate-400">Depth ({dimUnit}):</span>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={extrudeDepthInput}
                                onChange={(e) => {
                                  const cleaned = e.target.value.trim();
                                  if (
                                    cleaned === '' ||
                                    cleaned === '-' ||
                                    /^-?\d*(\.\d{0,2})?$/.test(cleaned)
                                  ) {
                                    setExtrudeDepthInput(cleaned);
                                  }
                                }}
                                onKeyDown={(e) => e.key === 'Enter' && handleApplyNumericExtrude()}
                                className="w-16 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-0.5 font-mono text-slate-950 dark:text-white"
                              />
                            </label>
                            <button
                              type="button"
                              onClick={handleApplyNumericExtrude}
                              className="ml-auto px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white font-semibold"
                            >
                              Apply Extrude
                            </button>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* Relocate Controls (Drag instruction + Precision Nudge) */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200 dark:border-slate-800/70">
                  <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
                    <Move className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                    <span>Relocate (or drag shape / amber dot):</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => relocateRoomByDelta(selectedRoom, -5, 0)}
                      className="p-1 rounded bg-white dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                      title="Move Left"
                    >
                      <ArrowLeft className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => relocateRoomByDelta(selectedRoom, 0, -5)}
                      className="p-1 rounded bg-white dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                      title="Move Up"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => relocateRoomByDelta(selectedRoom, 0, 5)}
                      className="p-1 rounded bg-white dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                      title="Move Down"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => relocateRoomByDelta(selectedRoom, 5, 0)}
                      className="p-1 rounded bg-white dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200"
                      title="Move Right"
                    >
                      <ArrowRight className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTool('select')}
                      className={`ml-1 px-2 py-0.5 rounded border text-[10px] font-semibold ${
                        activeTool === 'select'
                          ? 'bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-400 dark:border-amber-500/40'
                          : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:text-slate-950 dark:hover:text-white'
                      }`}
                    >
                      Drag Tool
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Scrollable Rooms Table */}
            <div className="flex-1 overflow-auto">
              {tableEntries.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center p-6 text-center space-y-2">
                  <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800/80 border border-slate-300 dark:border-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-400">
                    <Square className="w-5 h-5" />
                  </div>
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">No Rooms Mapped Yet</p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 max-w-xs leading-relaxed">
                    Click <strong className="text-cyan-700 dark:text-cyan-300">Auto Read Labels &amp; Dims</strong> above
                    the drawing, or pick <strong className="text-emerald-700 dark:text-emerald-300">Rectangle</strong>,{' '}
                    <strong className="text-emerald-700 dark:text-emerald-300">Polygon</strong>, or{' '}
                    <strong className="text-emerald-700 dark:text-emerald-300">Circle</strong> to trace rooms directly.
                  </p>
                </div>
              ) : (
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-950 text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 border-b border-slate-300 dark:border-slate-800">
                    <tr>
                      <th className="py-2 px-2 w-10 text-center">#</th>
                      <th className="py-2 px-2">Room Name</th>
                      <th className="py-2 px-2 w-28">Level</th>
                      <th className="py-2 px-2">Dim &amp; Rot (°)</th>
                      <th className="py-2 px-2 text-right w-20">SQMT</th>
                      <th className="py-2 px-2 text-right w-20">Sqft</th>
                      <th className="py-2 px-1.5 text-center w-20">Act</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
                    {tableEntries.map(({ room, metrics }, idx) => {
                      const isHovered = hoveredRoomId === room.id;
                      const isSelected = selectedRoomIds.includes(room.id);
                      return (
                        <tr
                          key={room.id}
                          ref={(el) => {
                            tableRowRefs.current[room.id] = el;
                          }}
                          onMouseEnter={() => handleTableRowEnter(room)}
                          onMouseLeave={() =>
                            setHoveredRoomId((cur) => (cur === room.id ? null : cur))
                          }
                          onClick={(e) =>
                            toggleRoomSelection(room.id, e.shiftKey || e.ctrlKey || e.metaKey)
                          }
                          className={`transition-colors cursor-pointer ${
                            isHovered
                              ? 'bg-emerald-50 dark:bg-emerald-500/20 ring-1 ring-inset ring-emerald-500/60 dark:ring-emerald-400/60'
                              : isSelected
                              ? 'bg-amber-50/80 dark:bg-amber-950/30'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <td className="py-1.5 px-2 text-center align-middle">
                            <div className="flex flex-col items-center gap-0.5">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onClick={(e) => e.stopPropagation()}
                                onChange={() => toggleRoomSelection(room.id, true)}
                                title="Select / Multi-select shape for Merge (M)"
                                className="w-3 h-3 accent-amber-500 cursor-pointer"
                              />
                              <span
                                className="w-2.5 h-2.5 rounded-xs"
                                style={{ backgroundColor: room.color }}
                                title={room.shapeType}
                              />
                              <span className="font-mono tabular-nums text-[10px] text-slate-600 dark:text-slate-400">
                                {idx + 1}
                              </span>
                            </div>
                          </td>

                          {/* Editable Room Name */}
                          <td className="py-1.5 px-2 align-middle">
                            <input
                              type="text"
                              value={room.roomName}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleRoomSelection(room.id, e.shiftKey || e.ctrlKey || e.metaKey);
                              }}
                              onChange={(e) =>
                                handleUpdateRoom(room.id, { roomName: e.target.value })
                              }
                              className={`w-full min-w-[96px] rounded px-1.5 py-1 text-xs font-medium focus:outline-none ${
                                isHovered
                                  ? 'bg-white dark:bg-slate-950 border border-emerald-500 dark:border-emerald-400 text-slate-950 dark:text-white'
                                  : 'bg-white dark:bg-slate-900/90 border border-slate-300 dark:border-slate-700/80 text-slate-950 dark:text-slate-100 focus:border-emerald-500'
                              }`}
                              placeholder="Enter room name"
                            />
                            {room.printedDimText && (
                              <span className="block text-[10px] font-mono text-amber-700 dark:text-amber-300/90 mt-0.5 truncate">
                                Plan: {room.printedDimText}
                              </span>
                            )}
                          </td>

                          {/* Editable Level / Floor */}
                          <td className="py-1.5 px-2 align-middle">
                            <select
                              value={room.floor}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => handleUpdateRoom(room.id, { floor: e.target.value })}
                              className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700/80 rounded px-1 py-1 text-[11px] text-slate-900 dark:text-slate-200 focus:outline-none focus:border-emerald-500"
                            >
                              {FLOOR_OPTIONS.map((fl) => (
                                <option key={fl} value={fl}>
                                  {fl}
                                </option>
                              ))}
                            </select>
                          </td>

                          {/* Dimensions & Editable Rotation */}
                          <td className="py-1.5 px-2 align-middle">
                            <div className="font-mono tabular-nums text-[11px] text-slate-800 dark:text-slate-200 whitespace-nowrap">
                              {metrics.dimLabel}
                            </div>
                            <div className="flex items-center gap-1 mt-0.5">
                              <span className="text-[10px] text-slate-500">Rot:</span>
                              <input
                                type="number"
                                step={1}
                                value={room.rotationDeg}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) =>
                                  handleUpdateRoom(room.id, {
                                    rotationDeg: normalizeDeg(parseFloat(e.target.value) || 0),
                                  })
                                }
                                className="w-12 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700/80 rounded px-1 py-0 text-center font-mono tabular-nums text-[10px] text-cyan-700 dark:text-cyan-300 focus:outline-none focus:border-cyan-500"
                              />
                              <span className="text-[10px] text-slate-500">°</span>
                            </div>
                          </td>

                          {/* Area SQMT */}
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-300 align-middle">
                            {metrics.areaSqm.toFixed(2)}
                          </td>

                          {/* Area Sqft */}
                          <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 align-middle">
                            {metrics.areaSqft.toFixed(1)}
                          </td>

                          {/* Extract Label, Locate & Delete */}
                          <td className="py-1.5 px-1.5 text-center align-middle">
                            <div className="flex items-center justify-center gap-0.5">
                              <button
                                type="button"
                                disabled={extractingRoomId === room.id}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleExtractRoomLabel(room, true);
                                }}
                                className="p-1 rounded text-slate-500 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 hover:bg-slate-200 dark:hover:bg-slate-800 disabled:opacity-40"
                                title="Extract room label & dimensions from drawing inside this shape"
                              >
                                <ScanText className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  focusRoomOnCanvas(room);
                                }}
                                className="p-1 rounded text-slate-500 dark:text-slate-400 hover:text-cyan-700 dark:hover:text-cyan-300 hover:bg-slate-200 dark:hover:bg-slate-800"
                                title="Center room on drawing"
                              >
                                <Crosshair className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteRoom(room.id);
                                }}
                                className="p-1 rounded text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-950/50"
                                title="Delete room"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            {/* Pinned Floor Summary & Sync Footer */}
            {allMappedEntries.length > 0 && (
              <div className="px-3.5 py-2.5 border-t border-slate-300 dark:border-slate-800 bg-slate-50 dark:bg-[#0b111d] space-y-2 shrink-0">
                {floorBreakdown.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-700 dark:text-slate-300">
                    <span className="text-slate-600 dark:text-slate-400 font-semibold">By Level:</span>
                    {floorBreakdown.map((f) => (
                      <span key={f.floor} className="font-mono tabular-nums">
                        <span className="text-slate-800 dark:text-slate-200">{f.floor}</span> ({f.rooms}) ·{' '}
                        <span className="text-emerald-700 dark:text-emerald-400">{f.sqm.toFixed(1)} m²</span>
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-slate-600 dark:text-slate-400">
                    Populate Step 2 Inventory with mapped room names, levels &amp; areas.
                  </span>
                  <button
                    type="button"
                    onClick={handleSyncToInventory}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                  >
                    <span>Push to Inventory</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
