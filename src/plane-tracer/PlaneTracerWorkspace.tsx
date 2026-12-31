import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AlignFloorGridRequest,
  GridPreviewOverlayState,
} from './components/AlignFloorGridModal';
import type { CopyFloorElementsRequest } from './components/CopyFloorElementsModal';
import { DraftingCanvas } from './components/DraftingCanvas';
import { FloorTabsBar } from './components/FloorTabsBar';
import { InspectorPanel, type FloorRoomScheduleGroup } from './components/InspectorPanel';
import { ToolRail } from './components/ToolRail';
import { getFloorOrderRank } from '../utils/floorTheme';
import { scheduleJsonSave } from '../utils/projectJsonStore';

const CalibrationModal = lazy(() =>
  import('./components/CalibrationModal').then((m) => ({ default: m.CalibrationModal }))
);
const ExportModal = lazy(() =>
  import('./components/ExportModal').then((m) => ({ default: m.ExportModal }))
);
const CopyFloorElementsModal = lazy(() =>
  import('./components/CopyFloorElementsModal').then((m) => ({ default: m.CopyFloorElementsModal }))
);
const AlignFloorGridModal = lazy(() =>
  import('./components/AlignFloorGridModal').then((m) => ({ default: m.AlignFloorGridModal }))
);
import { ButtonTooltipLayer } from './components/TooltipHelper';
import { TopBar, type InventorySyncMode } from './components/TopBar';
import {
  STORAGE_KEY_SYNCED_ROOMS,
  type SyncedFloorPlanRoom,
} from './syncTypes';
import type {
  ActiveWallPoint,
  AreaMeasurement,
  CalibrationState,
  CutLineMode,
  CutWallFilter,
  DoorVariant,
  DrawingTextHint,
  FloorPlanLevel,
  LabelMode,
  LayerSettings,
  ManualDimension,
  OpeningDefaults,
  OpeningKind,
  OpeningPreset,
  PlanLabel,
  Point,
  RoomScheduleRow,
  StructuralGrid,
  ToolMode,
  UnitType,
  WallKind,
  WallLineWeights,
  WallOpening,
  WallSegment,
  WorkspaceClipboard,
} from './types/floorplan';
import {
  buildOpeningClipboard,
  buildOpeningGroups,
  buildWallSectionClipboard,
  cutGapInWall,
  formatUnitDecimal,
  getOpeningDimensionSignature,
  instantiateOpeningClipboard,
  instantiateWallSectionClipboard,
  resolveOpeningGroupCodeMap,
  splitWallAtParameter,
  type OpeningDimensionChoice,
} from './utils/wallOpsAndGroups';
import {
  buildDrawingSvg,
  buildPdfFromJpeg,
  getExportSheetDimensions,
  renderSvgToRasterBlob,
  triggerFileDownload,
} from './utils/exportDrawing';
import {
  addGridLine,
  applyGridAlignmentToFloor,
  buildAdjacentFloorGhostLayers,
  cloneStructuralGrid,
  createEmptyStructuralGrid,
  enrichRoomScheduleWithCrossFloorLinks,
  flipGridAxisOrder,
  generateGridFromOuterWalls,
  generateStructuralGrid,
  hasStructuralGridLines,
  removeGridLine,
  resolveReferenceFloor,
  setGridBaySpacing,
  setGridUniformSpacing,
  syncAllFloorsToReference,
  syncFloorToReference,
} from './utils/structuralGrid';
import { isPdfFile, renderPdfBytesToUnderlay } from './utils/pdfImport';
import {
  alignWallToAxis,
  analyzeInnerPartitionHvac,
  buildRoomScheduleRows,
  computeAreaMeasurementMetrics,
  computeCalibration,
  computeDimensionMetrics,
  computeScheduleSummary,
  copyFloorElements,
  deleteSelectionGroup,
  detectClosedRooms,
  distance,
  extractSvgTextHints,
  formatArea,
  moveAreaMeasurement,
  moveManualDimension,
  moveWallGroup,
  normalizeNorthAngle,
  pointInPolygon,
  positionAreaVertex,
  positionDimensionEndpoint,
  positionWallPoint,
  rescaleAreaMeasurementsForCalibration,
  rescaleDimensionsForCalibration,
  rescaleGeometryForCalibration,
  resizeWallToLength,
  resolveRoomNameFromDrawing,
  snapWeldPoint,
  splitWallAtMidpoint,
  weldMovedWallGroup,
  weldWallEndpoint,
} from './utils/geometry';

const STORAGE_KEY = 'plantrace-studio-state-v1';
const PANEL_WIDTHS_STORAGE_KEY = 'plantrace-panel-widths-v1';
const DEFAULT_SHEET_SIZE = { width: 1200, height: 820 };
const DEFAULT_TOOL_RAIL_WIDTH = 208;
const MIN_TOOL_RAIL_WIDTH = 164;
const MAX_TOOL_RAIL_WIDTH = 360;
const DEFAULT_INSPECTOR_WIDTH = 468;
const MIN_INSPECTOR_WIDTH = 320;
const MAX_INSPECTOR_WIDTH = 760;
const MIN_CANVAS_WIDTH = 280;

interface SnapshotState {
  walls: WallSegment[];
  openings: WallOpening[];
  labels: PlanLabel[];
  dimensions: ManualDimension[];
  areaMeasurements: AreaMeasurement[];
  structuralGrid?: StructuralGrid;
  calibration?: CalibrationState;
}

const DEFAULT_CALIBRATION: CalibrationState = {
  isCalibrated: false,
  pxPerMeter: 100,
  unit: 'm',
  locked: true,
};

const DEFAULT_LAYERS: LayerSettings = {
  showUnderlay: true,
  underlayOpacity: 0.45,
  showGrid: true,
  showOuterWalls: true,
  showInnerWalls: true,
  showOpenings: true,
  showDimensions: true,
  showRoomLabels: true,
  showManualLabels: true,
  showWallThickness: true,
  showHvacOverlay: true,
  showStructuralGrid: true,
  snapToStructuralGrid: true,
  showAdjacentFloorGhost: false,
  adjacentFloorGhostMode: 'both',
  showOpeningGroupCodes: true,
  snapEnabled: true,
  snapToGrid: false,
  snapToEndpoints: true,
  autoWeldCorners: true,
  orthoLock: true,
};

const DEFAULT_OPENING_DEFAULTS: OpeningDefaults = {
  doorWidthMeters: 0.9,
  doorHeightMeters: 2.1,
  windowWidthMeters: 1.2,
  windowHeightMeters: 1.2,
  windowSillMeters: 0.9,
};

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function cloneCalibration(cal: CalibrationState): CalibrationState {
  return {
    ...cal,
    referenceStart: cal.referenceStart ? { ...cal.referenceStart } : undefined,
    referenceEnd: cal.referenceEnd ? { ...cal.referenceEnd } : undefined,
  };
}

function createEmptyFloor(
  id: string,
  name: string,
  unit: UnitType = 'm',
  calibration?: CalibrationState,
  underlaySize?: { width: number; height: number }
): FloorPlanLevel {
  return {
    id,
    name,
    walls: [],
    openings: [],
    dimensions: [],
    areaMeasurements: [],
    labels: [],
    calibration: calibration
      ? cloneCalibration(calibration)
      : { ...DEFAULT_CALIBRATION, unit },
    underlayDataUrl: null,
    underlaySize: underlaySize
      ? { width: underlaySize.width, height: underlaySize.height }
      : { ...DEFAULT_SHEET_SIZE },
    drawingTextHints: [],
    roomHvacTags: {},
    structuralGrid: createEmptyStructuralGrid(),
    pdfMeta: null,
  };
}

function slugifyFloorName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'floor';
}

const INITIAL_FLOOR = createEmptyFloor('floor-1', 'Ground Floor');
const SQFT_PER_SQM = 10.7639104;
export { STORAGE_KEY_SYNCED_ROOMS, type SyncedFloorPlanRoom };

export interface PlaneTracerWorkspaceProps {
  onSendRoomsToInventory: (
    mappedRooms: SyncedFloorPlanRoom[],
    mode: InventorySyncMode
  ) => void;
  onSkipToInventory: () => void;
  onNotify?: (msg: string) => void;
}

export function PlaneTracerWorkspace({
  onSendRoomsToInventory,
  onSkipToInventory,
  onNotify,
}: PlaneTracerWorkspaceProps) {
  const [syncMode, setSyncMode] = useState<InventorySyncMode>('smart');
  const [floors, setFloors] = useState<FloorPlanLevel[]>([INITIAL_FLOOR]);
  const [activeFloorId, setActiveFloorId] = useState<string>(INITIAL_FLOOR.id);
  const [referenceFloorId, setReferenceFloorId] = useState<string>(INITIAL_FLOOR.id);
  const pdfBytesByFloorRef = useRef<Map<string, ArrayBuffer>>(new Map());
  const hasHydratedRef = useRef(false);

  const [underlayDataUrl, setUnderlayDataUrl] = useState<string | null>(null);
  const [underlayImage, setUnderlayImage] = useState<HTMLImageElement | null>(null);
  const [underlaySize, setUnderlaySize] = useState(DEFAULT_SHEET_SIZE);
  const pdfBytesRef = useRef<ArrayBuffer | null>(null);
  const [pdfMeta, setPdfMeta] = useState<{
    fileName: string;
    pageNumber: number;
    pageCount: number;
  } | null>(null);
  const [isLoadingPdf, setIsLoadingPdf] = useState(false);
  const [roomHvacTags, setRoomHvacTags] = useState<Record<string, boolean>>({});
  const [structuralGrid, setStructuralGrid] = useState<StructuralGrid>(
    createEmptyStructuralGrid()
  );

  const [walls, setWalls] = useState<WallSegment[]>([]);
  const [openings, setOpenings] = useState<WallOpening[]>([]);
  const [dimensions, setDimensions] = useState<ManualDimension[]>([]);
  const [areaMeasurements, setAreaMeasurements] = useState<AreaMeasurement[]>([]);
  const [labels, setLabels] = useState<PlanLabel[]>([]);
  const [calibration, setCalibration] = useState<CalibrationState>(DEFAULT_CALIBRATION);
  const [labelMode, setLabelMode] = useState<LabelMode>('both');
  const [layers, setLayers] = useState<LayerSettings>(DEFAULT_LAYERS);

  const [activeTool, setActiveTool] = useState<ToolMode>('outer-wall');
  const [cutLineMode, setCutLineMode] = useState<CutLineMode>('split');
  const [cutWallFilter, setCutWallFilter] = useState<CutWallFilter>('all');
  const [openingGroupCodes, setOpeningGroupCodes] = useState<Record<string, string>>({});
  const [openingPresets, setOpeningPresets] = useState<OpeningPreset[]>([]);
  const [clipboard, setClipboard] = useState<WorkspaceClipboard | null>(null);
  const [pasteActive, setPasteActive] = useState<boolean>(false);
  const [selectedWallIds, setSelectedWallIds] = useState<string[]>([]);
  const [selectedOpeningIds, setSelectedOpeningIds] = useState<string[]>([]);
  const [selectedLabelId, setSelectedLabelId] = useState<string | null>(null);
  const [selectedDimensionId, setSelectedDimensionId] = useState<string | null>(null);
  const [selectedAreaId, setSelectedAreaId] = useState<string | null>(null);
  const [activeWallPoint, setActiveWallPoint] = useState<ActiveWallPoint | null>(null);
  const [hoveredRoomId, setHoveredRoomId] = useState<string | null>(null);
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [focusRoomNonce, setFocusRoomNonce] = useState<number>(0);
  const [toolRailWidth, setToolRailWidth] = useState<number>(DEFAULT_TOOL_RAIL_WIDTH);
  const [inspectorWidth, setInspectorWidth] = useState<number>(DEFAULT_INSPECTOR_WIDTH);
  const [resizingPanel, setResizingPanel] = useState<'left' | 'right' | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const resizeDragRef = useRef<{
    side: 'left' | 'right';
    startX: number;
    startWidth: number;
  } | null>(null);

  // Hydrate saved panel widths
  useEffect(() => {
    try {
      const raw = localStorage.getItem(PANEL_WIDTHS_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (typeof parsed.toolRailWidth === 'number') {
        setToolRailWidth(
          Math.max(MIN_TOOL_RAIL_WIDTH, Math.min(MAX_TOOL_RAIL_WIDTH, parsed.toolRailWidth))
        );
      }
      if (typeof parsed.inspectorWidth === 'number') {
        setInspectorWidth(
          Math.max(MIN_INSPECTOR_WIDTH, Math.min(MAX_INSPECTOR_WIDTH, parsed.inspectorWidth))
        );
      }
    } catch {
      // Ignore malformed storage
    }
  }, []);

  useEffect(() => {
    scheduleJsonSave(PANEL_WIDTHS_STORAGE_KEY, { toolRailWidth, inspectorWidth }, 250);
  }, [toolRailWidth, inspectorWidth]);

  const handleStartPanelResize = useCallback(
    (side: 'left' | 'right', e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setResizingPanel(side);
      resizeDragRef.current = {
        side,
        startX: e.clientX,
        startWidth: side === 'left' ? toolRailWidth : inspectorWidth,
      };
    },
    [inspectorWidth, toolRailWidth]
  );

  const handleMovePanelResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const drag = resizeDragRef.current;
      if (!drag) return;
      const totalWidth = mainRef.current?.getBoundingClientRect().width ?? window.innerWidth;
      const delta = e.clientX - drag.startX;
      if (drag.side === 'left') {
        const maxAllowed = Math.min(
          MAX_TOOL_RAIL_WIDTH,
          Math.max(MIN_TOOL_RAIL_WIDTH, totalWidth - inspectorWidth - MIN_CANVAS_WIDTH)
        );
        const next = Math.round(
          Math.max(MIN_TOOL_RAIL_WIDTH, Math.min(maxAllowed, drag.startWidth + delta))
        );
        setToolRailWidth(next);
      } else {
        const maxAllowed = Math.min(
          MAX_INSPECTOR_WIDTH,
          Math.max(MIN_INSPECTOR_WIDTH, totalWidth - toolRailWidth - MIN_CANVAS_WIDTH)
        );
        const next = Math.round(
          Math.max(MIN_INSPECTOR_WIDTH, Math.min(maxAllowed, drag.startWidth - delta))
        );
        setInspectorWidth(next);
      }
    },
    [inspectorWidth, toolRailWidth]
  );

  const handleEndPanelResize = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!resizeDragRef.current) return;
    resizeDragRef.current = null;
    setResizingPanel(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  }, []);
  const [wallLineWeights, setWallLineWeights] = useState<WallLineWeights>({
    outerMm: 240,
    innerMm: 110,
  });
  const [defaultDoorVariant, setDefaultDoorVariant] =
    useState<DoorVariant>('single');
  const [openingDefaults, setOpeningDefaults] = useState<OpeningDefaults>(
    DEFAULT_OPENING_DEFAULTS
  );
  const [drawingTextHints, setDrawingTextHints] = useState<DrawingTextHint[]>([]);
  const [northAngleDeg, setNorthAngleDeg] = useState<number>(0);

  const [zoom, setZoom] = useState(0.85);
  const [pan, setPan] = useState<Point>({ x: 40, y: 40 });
  const [fitNonce, setFitNonce] = useState(0);

  // Undo / Redo stacks
  const [past, setPast] = useState<SnapshotState[]>([]);
  const [future, setFuture] = useState<SnapshotState[]>([]);

  // Modal states
  const [pendingCalibrationSpan, setPendingCalibrationSpan] = useState<{
    pointA: Point;
    pointB: Point;
  } | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [copyFloorOpen, setCopyFloorOpen] = useState(false);
  const [alignGridOpen, setAlignGridOpen] = useState(false);
  const [gridPreviewOverlay, setGridPreviewOverlay] =
    useState<GridPreviewOverlayState | null>(null);

  // Toast feedback banner
  const [notice, setNotice] = useState<string | null>(null);

  const showNotice = useCallback(
    (msg: string) => {
      setNotice(msg);
      onNotify?.(msg);
    },
    [onNotify]
  );

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 3200);
    return () => clearTimeout(t);
  }, [notice]);

  // Load image element whenever underlayDataUrl changes
  useEffect(() => {
    if (!underlayDataUrl) {
      setUnderlayImage(null);
      return;
    }
    const img = new Image();
    img.onload = () => {
      setUnderlayImage(img);
      setUnderlaySize({
        width: img.naturalWidth || DEFAULT_SHEET_SIZE.width,
        height: img.naturalHeight || DEFAULT_SHEET_SIZE.height,
      });
    };
    img.src = underlayDataUrl;
  }, [underlayDataUrl]);

  // Initialize from localStorage (supports multi-floor format & migrates legacy single-floor saves)
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.labelMode) setLabelMode(parsed.labelMode);
        if (parsed.layers) setLayers((prev) => ({ ...prev, ...parsed.layers }));
        if (parsed.wallLineWeights) {
          setWallLineWeights((prev) => ({ ...prev, ...parsed.wallLineWeights }));
        }
        if (parsed.defaultDoorVariant === 'single' || parsed.defaultDoorVariant === 'double') {
          setDefaultDoorVariant(parsed.defaultDoorVariant);
        }
        if (parsed.openingDefaults) {
          setOpeningDefaults((prev) => ({ ...prev, ...parsed.openingDefaults }));
        }
        if (typeof parsed.northAngleDeg === 'number') {
          setNorthAngleDeg(normalizeNorthAngle(parsed.northAngleDeg));
        }
        if (parsed.openingGroupCodes && typeof parsed.openingGroupCodes === 'object') {
          setOpeningGroupCodes(parsed.openingGroupCodes);
        }
        if (Array.isArray(parsed.openingPresets)) {
          setOpeningPresets(
            parsed.openingPresets.filter(
              (p: Partial<OpeningPreset>) =>
                p &&
                typeof p.id === 'string' &&
                typeof p.code === 'string' &&
                (p.kind === 'door' || p.kind === 'window') &&
                typeof p.widthMeters === 'number' &&
                p.widthMeters > 0
            )
          );
        }

        if (Array.isArray(parsed.floors) && parsed.floors.length > 0) {
          const loadedFloors: FloorPlanLevel[] = parsed.floors.map(
            (f: Partial<FloorPlanLevel>, idx: number) => ({
              id: typeof f.id === 'string' && f.id ? f.id : `floor-${idx + 1}`,
              name: typeof f.name === 'string' && f.name ? f.name : `Floor ${idx + 1}`,
              walls: Array.isArray(f.walls) ? f.walls : [],
              openings: Array.isArray(f.openings) ? f.openings : [],
              dimensions: Array.isArray(f.dimensions) ? f.dimensions : [],
              areaMeasurements: Array.isArray(f.areaMeasurements) ? f.areaMeasurements : [],
              labels: Array.isArray(f.labels) ? f.labels : [],
              calibration: f.calibration ?? DEFAULT_CALIBRATION,
              underlayDataUrl: f.underlayDataUrl ?? null,
              underlaySize: f.underlaySize ?? DEFAULT_SHEET_SIZE,
              drawingTextHints: Array.isArray(f.drawingTextHints) ? f.drawingTextHints : [],
              roomHvacTags:
                f.roomHvacTags && typeof f.roomHvacTags === 'object' ? f.roomHvacTags : {},
              structuralGrid: cloneStructuralGrid(f.structuralGrid),
              pdfMeta: f.pdfMeta ?? null,
            })
          );
          const target =
            loadedFloors.find((f) => f.id === parsed.activeFloorId) ?? loadedFloors[0];
          const refTarget =
            loadedFloors.find((f) => f.id === parsed.referenceFloorId) ?? loadedFloors[0];
          setFloors(loadedFloors);
          setActiveFloorId(target.id);
          setReferenceFloorId(refTarget.id);
          setWalls(target.walls);
          setOpenings(target.openings);
          setDimensions(target.dimensions);
          setAreaMeasurements(target.areaMeasurements);
          setLabels(target.labels);
          setCalibration(target.calibration);
          setUnderlayDataUrl(target.underlayDataUrl);
          setUnderlaySize(target.underlaySize);
          setDrawingTextHints(target.drawingTextHints);
          setRoomHvacTags(target.roomHvacTags);
          setStructuralGrid(cloneStructuralGrid(target.structuralGrid));
          setPdfMeta(target.pdfMeta ?? null);
        } else {
          // Legacy single-floor migration
          const migrated: FloorPlanLevel = {
            id: 'floor-1',
            name: 'Ground Floor',
            walls: Array.isArray(parsed.walls) ? parsed.walls : [],
            openings: Array.isArray(parsed.openings) ? parsed.openings : [],
            dimensions: Array.isArray(parsed.dimensions) ? parsed.dimensions : [],
            areaMeasurements: Array.isArray(parsed.areaMeasurements)
              ? parsed.areaMeasurements
              : [],
            labels: Array.isArray(parsed.labels) ? parsed.labels : [],
            calibration: parsed.calibration ?? DEFAULT_CALIBRATION,
            underlayDataUrl: parsed.underlayDataUrl ?? null,
            underlaySize: DEFAULT_SHEET_SIZE,
            drawingTextHints: Array.isArray(parsed.drawingTextHints)
              ? parsed.drawingTextHints
              : [],
            roomHvacTags:
              parsed.roomHvacTags && typeof parsed.roomHvacTags === 'object'
                ? parsed.roomHvacTags
                : {},
            pdfMeta: null,
          };
          setFloors([migrated]);
          setActiveFloorId(migrated.id);
          setWalls(migrated.walls);
          setOpenings(migrated.openings);
          setDimensions(migrated.dimensions);
          setAreaMeasurements(migrated.areaMeasurements);
          setLabels(migrated.labels);
          setCalibration(migrated.calibration);
          setUnderlayDataUrl(migrated.underlayDataUrl);
          setDrawingTextHints(migrated.drawingTextHints);
          setRoomHvacTags(migrated.roomHvacTags);
        }
      }
    } catch {
      // Ignore corrupted localStorage
    } finally {
      hasHydratedRef.current = true;
    }
  }, []);

  // Build up-to-date floors list reflecting the live active floor fields
  const liveFloors = useMemo<FloorPlanLevel[]>(
    () =>
      floors.map((f) =>
        f.id === activeFloorId
          ? {
              ...f,
              walls,
              openings,
              dimensions,
              areaMeasurements,
              labels,
              calibration,
              underlayDataUrl,
              underlaySize,
              drawingTextHints,
              roomHvacTags,
              structuralGrid,
              pdfMeta,
            }
          : f
      ),
    [
      activeFloorId,
      areaMeasurements,
      calibration,
      dimensions,
      drawingTextHints,
      floors,
      labels,
      openings,
      pdfMeta,
      roomHvacTags,
      structuralGrid,
      underlayDataUrl,
      underlaySize,
      walls,
    ]
  );

  const activeFloor = useMemo(
    () => liveFloors.find((f) => f.id === activeFloorId) ?? liveFloors[0],
    [activeFloorId, liveFloors]
  );

  const referenceFloor = useMemo(
    () => resolveReferenceFloor(liveFloors, referenceFloorId) ?? liveFloors[0],
    [liveFloors, referenceFloorId]
  );

  // Persist project state cleanly
  useEffect(() => {
    if (!hasHydratedRef.current) return;
    try {
      const payload = {
        floors: liveFloors,
        activeFloorId,
        referenceFloorId: referenceFloor.id,
        walls,
        openings,
        dimensions,
        areaMeasurements,
        labels,
        calibration,
        labelMode,
        layers,
        wallLineWeights,
        defaultDoorVariant,
        openingDefaults,
        underlayDataUrl,
        drawingTextHints,
        northAngleDeg,
        roomHvacTags,
        openingGroupCodes,
        openingPresets,
      };
      scheduleJsonSave(STORAGE_KEY, payload, 350);
    } catch {
      // Ignore storage errors
    }
  }, [
    activeFloorId,
    areaMeasurements,
    calibration,
    defaultDoorVariant,
    dimensions,
    drawingTextHints,
    labelMode,
    labels,
    layers,
    liveFloors,
    northAngleDeg,
    openingDefaults,
    openingGroupCodes,
    openingPresets,
    openings,
    referenceFloor.id,
    roomHvacTags,
    underlayDataUrl,
    wallLineWeights,
    walls,
  ]);

  const commitHistory = useCallback(
    (
      nextWalls: WallSegment[],
      nextLabels: PlanLabel[],
      nextOpenings: WallOpening[] = openings,
      nextDimensions: ManualDimension[] = dimensions,
      nextAreaMeasurements: AreaMeasurement[] = areaMeasurements
    ) => {
      setPast((prev) => [
        ...prev.slice(-39),
        { walls, openings, labels, dimensions, areaMeasurements },
      ]);
      setFuture([]);
      setWalls(nextWalls);
      setOpenings(nextOpenings);
      setLabels(nextLabels);
      setDimensions(nextDimensions);
      setAreaMeasurements(nextAreaMeasurements);
    },
    [walls, openings, labels, dimensions, areaMeasurements]
  );

  const clearAllSelections = useCallback(() => {
    setSelectedWallIds([]);
    setSelectedOpeningIds([]);
    setSelectedLabelId(null);
    setSelectedDimensionId(null);
    setSelectedAreaId(null);
    setActiveWallPoint(null);
    setSelectedRoomId(null);
  }, []);

  const handleUndo = useCallback(() => {
    if (past.length === 0) return;
    const prev = past[past.length - 1];
    setFuture((f) => [
      {
        walls,
        openings,
        labels,
        dimensions,
        areaMeasurements,
        structuralGrid: cloneStructuralGrid(structuralGrid),
        calibration: cloneCalibration(calibration),
      },
      ...f,
    ]);
    setPast((p) => p.slice(0, -1));
    setWalls(prev.walls);
    setOpenings(prev.openings);
    setLabels(prev.labels);
    setDimensions(prev.dimensions ?? []);
    setAreaMeasurements(prev.areaMeasurements ?? []);
    if (prev.structuralGrid) setStructuralGrid(cloneStructuralGrid(prev.structuralGrid));
    if (prev.calibration) setCalibration(cloneCalibration(prev.calibration));
    clearAllSelections();
  }, [
    past,
    walls,
    openings,
    labels,
    dimensions,
    areaMeasurements,
    structuralGrid,
    calibration,
    clearAllSelections,
  ]);

  const handleRedo = useCallback(() => {
    if (future.length === 0) return;
    const next = future[0];
    setPast((p) => [
      ...p,
      {
        walls,
        openings,
        labels,
        dimensions,
        areaMeasurements,
        structuralGrid: cloneStructuralGrid(structuralGrid),
        calibration: cloneCalibration(calibration),
      },
    ]);
    setFuture((f) => f.slice(1));
    setWalls(next.walls);
    setOpenings(next.openings);
    setLabels(next.labels);
    setDimensions(next.dimensions ?? []);
    setAreaMeasurements(next.areaMeasurements ?? []);
    if (next.structuralGrid) setStructuralGrid(cloneStructuralGrid(next.structuralGrid));
    if (next.calibration) setCalibration(cloneCalibration(next.calibration));
    clearAllSelections();
  }, [
    future,
    walls,
    openings,
    labels,
    dimensions,
    areaMeasurements,
    structuralGrid,
    calibration,
    clearAllSelections,
  ]);

  // Real-time closed room detection (carpet area) & room-wise schedule
  const detectedRooms = useMemo(
    () => detectClosedRooms(walls, calibration.pxPerMeter),
    [walls, calibration.pxPerMeter]
  );

  const partitionHvacSpans = useMemo(
    () =>
      analyzeInnerPartitionHvac(
        walls,
        detectedRooms,
        roomHvacTags,
        calibration.pxPerMeter
      ),
    [walls, detectedRooms, roomHvacTags, calibration.pxPerMeter]
  );

  const baseRoomScheduleRows = useMemo(
    () =>
      buildRoomScheduleRows(
        detectedRooms,
        labels,
        calibration.unit,
        drawingTextHints,
        areaMeasurements,
        calibration.pxPerMeter,
        walls,
        openings,
        northAngleDeg,
        roomHvacTags
      ),
    [
      detectedRooms,
      labels,
      calibration.unit,
      drawingTextHints,
      areaMeasurements,
      calibration.pxPerMeter,
      walls,
      openings,
      northAngleDeg,
      roomHvacTags,
    ]
  );

  const roomScheduleRows = useMemo(
    () =>
      enrichRoomScheduleWithCrossFloorLinks(
        baseRoomScheduleRows,
        activeFloor,
        liveFloors,
        referenceFloor.id
      ),
    [activeFloor, baseRoomScheduleRows, liveFloors, referenceFloor.id]
  );

  const scheduleSummary = useMemo(
    () =>
      computeScheduleSummary(
        walls,
        openings,
        detectedRooms,
        calibration.pxPerMeter,
        northAngleDeg
      ),
    [walls, openings, detectedRooms, calibration.pxPerMeter, northAngleDeg]
  );

  const totalRoomAreaSqM = useMemo(
    () => roomScheduleRows.reduce((sum, r) => sum + r.areaMetersSq, 0),
    [roomScheduleRows]
  );

  // Real-time floor-wise Room Schedule groups ordered in standard building sequence
  const floorScheduleGroups = useMemo<FloorRoomScheduleGroup[]>(() => {
    const groups = liveFloors.map((fl) => {
      if (fl.id === activeFloorId) {
        return {
          floorId: fl.id,
          floorName: fl.name,
          unit: fl.calibration.unit,
          isActive: true,
          isReference: fl.id === referenceFloor.id,
          rows: roomScheduleRows,
          summary: scheduleSummary,
          totalAreaSqM: totalRoomAreaSqM,
        };
      }
      const flDetectedRooms = detectClosedRooms(fl.walls, fl.calibration.pxPerMeter);
      const flRows = buildRoomScheduleRows(
        flDetectedRooms,
        fl.labels,
        fl.calibration.unit,
        fl.drawingTextHints,
        fl.areaMeasurements,
        fl.calibration.pxPerMeter,
        fl.walls,
        fl.openings,
        northAngleDeg,
        fl.roomHvacTags
      );
      const flSummary = computeScheduleSummary(
        fl.walls,
        fl.openings,
        flDetectedRooms,
        fl.calibration.pxPerMeter,
        northAngleDeg
      );
      const flTotalAreaSqM = flRows.reduce((sum, r) => sum + r.areaMetersSq, 0);
      return {
        floorId: fl.id,
        floorName: fl.name,
        unit: fl.calibration.unit,
        isActive: false,
        isReference: fl.id === referenceFloor.id,
        rows: flRows,
        summary: flSummary,
        totalAreaSqM: flTotalAreaSqM,
      };
    });

    return groups.sort((a, b) => {
      const ra = getFloorOrderRank(a.floorName);
      const rb = getFloorOrderRank(b.floorName);
      if (ra !== rb) return ra - rb;
      return a.floorName.localeCompare(b.floorName);
    });
  }, [
    liveFloors,
    activeFloorId,
    referenceFloor.id,
    roomScheduleRows,
    scheduleSummary,
    totalRoomAreaSqM,
    northAngleDeg,
  ]);

  // Collect every labeled room & its exact calculated area across ALL floors for Inventory sync
  const allFloorsMappedRooms = useMemo<SyncedFloorPlanRoom[]>(() => {
    const out: SyncedFloorPlanRoom[] = [];
    for (const grp of floorScheduleGroups) {
      for (const r of grp.rows) {
        const sqm = Number(Math.max(0, r.areaMetersSq).toFixed(2));
        const sqft = Number((Math.max(0, r.areaMetersSq) * SQFT_PER_SQM).toFixed(1));
        out.push({
          floor: grp.floorName,
          roomName: r.label.trim() || 'Unnamed Room',
          sqmt: sqm,
          sqft,
          hvac: r.hvac,
        });
      }
    }
    return out;
  }, [floorScheduleGroups]);

  const totalAllFloorsAreaSqM = useMemo(
    () => allFloorsMappedRooms.reduce((sum, r) => sum + r.sqmt, 0),
    [allFloorsMappedRooms]
  );

  // Keep latest room label & area snapshot synced to localStorage for direct Inventory tab pulls
  useEffect(() => {
    if (!hasHydratedRef.current) return;
    scheduleJsonSave(STORAGE_KEY_SYNCED_ROOMS, allFloorsMappedRooms, 300);
  }, [allFloorsMappedRooms]);

  const handleSyncToInventory = useCallback(() => {
    if (allFloorsMappedRooms.length === 0) {
      showNotice('Trace at least one closed room or add an area measurement before syncing to Inventory.');
      return;
    }
    onSendRoomsToInventory(allFloorsMappedRooms, syncMode);
  }, [allFloorsMappedRooms, onSendRoomsToInventory, syncMode, showNotice]);

  const openingGroups = useMemo(
    () => buildOpeningGroups(openings, openingGroupCodes),
    [openings, openingGroupCodes]
  );

  const openingGroupCodeMap = useMemo(
    () => resolveOpeningGroupCodeMap(openings, openingGroupCodes),
    [openings, openingGroupCodes]
  );

  const handleSetOpeningGroupCode = useCallback(
    (signature: string, rawCode: string) => {
      const cleaned = rawCode.trim();
      setOpeningGroupCodes((prev) => {
        const next = { ...prev };
        if (!cleaned) delete next[signature];
        else next[signature] = cleaned.slice(0, 12);
        return next;
      });
    },
    []
  );

  const handleAddOpeningPreset = useCallback(
    (input: Omit<OpeningPreset, 'id'>) => {
      const code = input.code.trim().slice(0, 12);
      if (!code || !(input.widthMeters > 0) || !(input.heightMeters > 0)) return;
      const preset: OpeningPreset = {
        id: makeId('preset'),
        code,
        kind: input.kind,
        widthMeters: Math.max(0.1, Math.min(12, Math.round(input.widthMeters * 1000) / 1000)),
        heightMeters: Math.max(0.1, Math.min(6, Math.round(input.heightMeters * 1000) / 1000)),
        sillHeightMeters:
          input.kind === 'window'
            ? Math.max(0, Math.min(4, Math.round((input.sillHeightMeters ?? 0.9) * 1000) / 1000))
            : 0,
        doorVariant: input.kind === 'door' ? input.doorVariant ?? 'single' : undefined,
      };
      setOpeningPresets((prev) => [...prev, preset]);
      showNotice(
        `Saved ${preset.kind} type ${preset.code} (${formatUnitDecimal(
          preset.widthMeters,
          calibration.unit
        )}×${formatUnitDecimal(preset.heightMeters, calibration.unit)} ${calibration.unit})`
      );
    },
    [calibration.unit, showNotice]
  );

  const handleDeleteOpeningPreset = useCallback(
    (presetId: string) => {
      setOpeningPresets((prev) => prev.filter((p) => p.id !== presetId));
      showNotice('Removed custom opening type preset');
    },
    [showNotice]
  );

  const handlePlaceOpeningPreset = useCallback(
    (preset: OpeningPreset) => {
      setClipboard({
        type: 'opening',
        kind: preset.kind,
        widthMeters: preset.widthMeters,
        heightMeters: preset.heightMeters,
        sillHeightMeters: preset.kind === 'window' ? preset.sillHeightMeters : undefined,
        swingSide: 1,
        doorVariant: preset.kind === 'door' ? preset.doorVariant ?? 'single' : undefined,
        hingeEnd: preset.kind === 'door' ? 'start' : undefined,
        rotationDeg: preset.kind === 'door' ? 0 : undefined,
        groupCode: preset.code,
        manualGroupCode: preset.code,
      });
      setPasteActive(true);
      setActiveWallPoint(null);
      showNotice(
        `Click any wall to place ${preset.code} (${formatUnitDecimal(
          preset.widthMeters,
          calibration.unit
        )}×${formatUnitDecimal(preset.heightMeters, calibration.unit)} ${calibration.unit}) · Esc to exit`
      );
    },
    [calibration.unit, showNotice]
  );

  const clampOpeningWidthToWall = useCallback(
    (wallId: string, desiredWidthMeters: number): { widthMeters: number; clamped: boolean } => {
      const host = walls.find((w) => w.id === wallId);
      if (!host) return { widthMeters: desiredWidthMeters, clamped: false };
      const wallLenMeters =
        distance(host.start, host.end) / Math.max(10, calibration.pxPerMeter);
      const maxFit = Math.max(0.2, Math.round((wallLenMeters - 0.04) * 1000) / 1000);
      if (desiredWidthMeters > maxFit && wallLenMeters > 0.25) {
        return { widthMeters: maxFit, clamped: true };
      }
      return { widthMeters: desiredWidthMeters, clamped: false };
    },
    [calibration.pxPerMeter, walls]
  );

  const handleApplyDimensionChoiceToOpenings = useCallback(
    (openingIds: string[], choice: OpeningDimensionChoice) => {
      if (openingIds.length === 0) return;
      const targetSet = new Set(openingIds);
      let clampedCount = 0;
      const updated = openings.map((o) => {
        if (!targetSet.has(o.id)) return o;
        const { widthMeters, clamped } = clampOpeningWidthToWall(
          o.wallId,
          choice.widthMeters
        );
        if (clamped) clampedCount += 1;
        return {
          ...o,
          widthMeters,
          heightMeters: choice.heightMeters,
          sillHeightMeters: o.kind === 'window' ? choice.sillHeightMeters : o.sillHeightMeters,
          doorVariant:
            o.kind === 'door' ? choice.doorVariant ?? o.doorVariant ?? 'single' : o.doorVariant,
          manualGroupCode:
            choice.assignGroupCode !== undefined
              ? choice.assignGroupCode.trim() || undefined
              : o.manualGroupCode,
        };
      });
      commitHistory(walls, labels, updated);
      const sizeStr = `${formatUnitDecimal(choice.widthMeters, calibration.unit)}×${formatUnitDecimal(
        choice.heightMeters,
        calibration.unit
      )} ${calibration.unit}`;
      showNotice(
        `Applied ${choice.code} (${sizeStr}) to ${targetSet.size} opening${
          targetSet.size === 1 ? '' : 's'
        }${clampedCount > 0 ? ' (clamped to wall length)' : ''}`
      );
    },
    [calibration.unit, clampOpeningWidthToWall, commitHistory, labels, openings, showNotice, walls]
  );

  const handleApplyOpeningPresetToSelection = useCallback(
    (preset: OpeningPreset) => {
      if (selectedOpeningIds.length === 0) return;
      handleApplyDimensionChoiceToOpenings(selectedOpeningIds, {
        key: `preset::${preset.id}`,
        source: 'preset',
        code: preset.code,
        label: preset.code,
        kind: preset.kind,
        widthMeters: preset.widthMeters,
        heightMeters: preset.heightMeters,
        sillHeightMeters: preset.sillHeightMeters,
        doorVariant: preset.doorVariant,
        assignGroupCode: preset.code,
      });
    },
    [handleApplyDimensionChoiceToOpenings, selectedOpeningIds]
  );

  const handleAssignManualGroupToOpenings = useCallback(
    (openingIds: string[], rawCode: string) => {
      if (openingIds.length === 0) return;
      const cleaned = rawCode.trim().slice(0, 12);
      const targetSet = new Set(openingIds);
      const updated = openings.map((o) =>
        targetSet.has(o.id)
          ? { ...o, manualGroupCode: cleaned || undefined }
          : o
      );
      commitHistory(walls, labels, updated);
      showNotice(
        cleaned
          ? `Assigned ${targetSet.size} opening${targetSet.size === 1 ? '' : 's'} to group ${cleaned}`
          : `Reset ${targetSet.size} opening${targetSet.size === 1 ? '' : 's'} to auto-group by size`
      );
    },
    [commitHistory, labels, openings, showNotice, walls]
  );

  const handleApplyOpeningSizeToGroup = useCallback(
    (sourceOpening: WallOpening) => {
      const sig = getOpeningDimensionSignature(sourceOpening);
      const selectedPrevGroup = openingGroups.find((g) =>
        g.openingIds.includes(sourceOpening.id)
      );
      if (!selectedPrevGroup) return;
      const targetIds = new Set(selectedPrevGroup.openingIds);
      const updated = openings.map((o) =>
        targetIds.has(o.id)
          ? {
              ...o,
              widthMeters: sourceOpening.widthMeters,
              heightMeters: sourceOpening.heightMeters,
              sillHeightMeters: sourceOpening.sillHeightMeters,
              doorVariant: sourceOpening.doorVariant,
            }
          : o
      );
      commitHistory(walls, labels, updated);
      showNotice(
        `Updated ${targetIds.size} opening${targetIds.size === 1 ? '' : 's'} in group ${selectedPrevGroup.code}`
      );
      void sig;
    },
    [commitHistory, labels, openingGroups, openings, showNotice, walls]
  );

  const handleSelectOpeningGroup = useCallback(
    (openingIds: string[]) => {
      if (openingIds.length === 0) return;
      setSelectedWallIds([]);
      setSelectedOpeningIds(openingIds);
      setSelectedLabelId(null);
      setSelectedDimensionId(null);
      setSelectedAreaId(null);
      setActiveWallPoint(null);
      setPasteActive(false);
      setActiveTool('select');
    },
    []
  );

  const handleCopySelection = useCallback(() => {
    if (selectedWallIds.length > 0) {
      const payload = buildWallSectionClipboard(
        walls,
        openings,
        selectedWallIds,
        activeFloor.name
      );
      if (!payload) return;
      setClipboard(payload);
      setPasteActive(false);
      showNotice(
        `Copied ${payload.walls.length} wall${payload.walls.length === 1 ? '' : 's'}${
          payload.openings.length > 0
            ? ` & ${payload.openings.length} opening${payload.openings.length === 1 ? '' : 's'}`
            : ''
        } (Ctrl+V to paste)`
      );
      return;
    }
    if (selectedOpeningIds.length > 0) {
      const op = openings.find((o) => o.id === selectedOpeningIds[0]);
      if (!op) return;
      const code = openingGroupCodeMap.get(op.id) ?? (op.kind === 'door' ? 'D' : 'W');
      setClipboard(buildOpeningClipboard(op, code));
      setPasteActive(false);
      showNotice(
        `Copied ${op.kind} ${code} (${formatUnitDecimal(op.widthMeters, calibration.unit)}${calibration.unit}) — switch floor or press Ctrl+V to paste`
      );
    }
  }, [
    activeFloor.name,
    calibration.unit,
    openingGroupCodeMap,
    openings,
    selectedOpeningIds,
    selectedWallIds,
    showNotice,
    walls,
  ]);

  const handleCopyOpeningGroup = useCallback(
    (groupSignature: string) => {
      const grp = openingGroups.find((g) => g.signature === groupSignature);
      if (!grp || grp.openingIds.length === 0) return;
      const op = openings.find((o) => o.id === grp.openingIds[0]);
      if (!op) return;
      setClipboard(buildOpeningClipboard(op, grp.code));
      setPasteActive(true);
      showNotice(
        `Copied ${grp.code} (${formatUnitDecimal(grp.widthMeters, calibration.unit)}×${formatUnitDecimal(grp.heightMeters, calibration.unit)}${calibration.unit}) — click any wall to paste`
      );
    },
    [calibration.unit, openingGroups, openings, showNotice]
  );

  const handleStartPaste = useCallback(() => {
    if (!clipboard) return;
    setPasteActive(true);
    setActiveWallPoint(null);
    if (clipboard.type === 'opening') {
      showNotice(
        `Paste mode: click any wall to place ${clipboard.groupCode} (${formatUnitDecimal(clipboard.widthMeters, calibration.unit)}${calibration.unit}) · Esc to exit`
      );
    } else {
      showNotice(
        `Paste mode: click canvas to place ${clipboard.walls.length} wall${
          clipboard.walls.length === 1 ? '' : 's'
        }${
          clipboard.openings.length > 0
            ? ` & ${clipboard.openings.length} opening${clipboard.openings.length === 1 ? '' : 's'}`
            : ''
        } · Esc to exit`
      );
    }
  }, [calibration.unit, clipboard, showNotice]);

  const handleClearClipboard = useCallback(() => {
    setClipboard(null);
    setPasteActive(false);
  }, []);

  const handlePasteOpeningAt = useCallback(
    (wallId: string, t: number) => {
      if (!clipboard || clipboard.type !== 'opening') return;
      const newOp = instantiateOpeningClipboard(clipboard, wallId, t, makeId);
      commitHistory(walls, labels, [...openings, newOp]);
      setSelectedWallIds([]);
      setSelectedOpeningIds([newOp.id]);
      showNotice(`Pasted ${clipboard.groupCode} onto ${activeFloor.name}`);
    },
    [activeFloor.name, clipboard, commitHistory, labels, openings, showNotice, walls]
  );

  const handlePasteWallsAt = useCallback(
    (targetCenter: Point) => {
      if (!clipboard || clipboard.type !== 'walls') return;
      const created = instantiateWallSectionClipboard(clipboard, targetCenter, makeId);
      commitHistory(
        [...walls, ...created.walls],
        labels,
        [...openings, ...created.openings]
      );
      setSelectedWallIds(created.walls.map((w) => w.id));
      setSelectedOpeningIds(created.openings.map((o) => o.id));
      setPasteActive(false);
      setActiveTool('select');
      showNotice(
        `Pasted ${created.walls.length} wall${created.walls.length === 1 ? '' : 's'}${
          created.openings.length > 0
            ? ` & ${created.openings.length} opening${created.openings.length === 1 ? '' : 's'}`
            : ''
        } onto ${activeFloor.name}`
      );
    },
    [activeFloor.name, clipboard, commitHistory, labels, openings, showNotice, walls]
  );

  const handleCutWallSplit = useCallback(
    (wallId: string, tSplit: number) => {
      const target = walls.find((w) => w.id === wallId);
      if (!target) return;
      const idA = makeId('wall');
      const idB = makeId('wall');
      const res = splitWallAtParameter(
        target,
        openings,
        tSplit,
        idA,
        idB,
        calibration.pxPerMeter
      );
      const nextWalls = walls.flatMap((w) => (w.id === wallId ? res.segments : [w]));
      commitHistory(nextWalls, labels, res.openings);
      setSelectedWallIds([idA]);
      setSelectedOpeningIds([]);
      setActiveWallPoint(null);
      showNotice(
        `Split ${target.kind} wall into 2 segments${
          res.removedOpenings > 0 ? ` (${res.removedOpenings} intersected opening removed)` : ''
        }`
      );
    },
    [calibration.pxPerMeter, commitHistory, labels, openings, showNotice, walls]
  );

  const handleCutWallGap = useCallback(
    (wallId: string, tStart: number, tEnd: number) => {
      const target = walls.find((w) => w.id === wallId);
      if (!target) return;
      const idLeft = makeId('wall');
      const idRight = makeId('wall');
      const res = cutGapInWall(
        target,
        openings,
        tStart,
        tEnd,
        idLeft,
        idRight,
        calibration.pxPerMeter
      );
      const nextWalls = walls.flatMap((w) => (w.id === wallId ? res.segments : [w]));
      commitHistory(nextWalls, labels, res.openings);
      setSelectedWallIds(res.segments.length > 0 ? [res.segments[0].id] : []);
      setSelectedOpeningIds([]);
      setActiveWallPoint(null);
      showNotice(
        `Cut ${res.gapMeters.toFixed(2)} m gap in ${target.kind} wall${
          res.removedOpenings > 0 ? ` (${res.removedOpenings} opening removed)` : ''
        }`
      );
    },
    [calibration.pxPerMeter, commitHistory, labels, openings, showNotice, walls]
  );

  const handleSelectTool = useCallback(
    (tool: ToolMode) => {
      setActiveTool(tool);
      setPasteActive(false);
      if (tool !== 'select' && tool !== 'multi-select') {
        clearAllSelections();
      }
    },
    [clearAllSelections]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c') {
        if (selectedWallIds.length > 0 || selectedOpeningIds.length > 0) {
          e.preventDefault();
          handleCopySelection();
          return;
        }
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'v') {
        if (clipboard) {
          e.preventDefault();
          handleStartPaste();
          return;
        }
      }

      if (e.key === 'Escape') {
        setActiveWallPoint(null);
        setPasteActive(false);
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedWallIds.length > 0 || selectedOpeningIds.length > 0) {
          e.preventDefault();
          const res = deleteSelectionGroup(
            walls,
            openings,
            selectedWallIds,
            selectedOpeningIds
          );
          const count = selectedWallIds.length + selectedOpeningIds.length;
          commitHistory(res.walls, labels, res.openings);
          setSelectedWallIds([]);
          setSelectedOpeningIds([]);
          setActiveWallPoint(null);
          if (count > 1) {
            showNotice(`Deleted ${count} selected items`);
          }
        } else if (selectedAreaId) {
          e.preventDefault();
          commitHistory(
            walls,
            labels,
            openings,
            dimensions,
            areaMeasurements.filter((a) => a.id !== selectedAreaId)
          );
          setSelectedAreaId(null);
        } else if (selectedDimensionId) {
          e.preventDefault();
          commitHistory(
            walls,
            labels,
            openings,
            dimensions.filter((d) => d.id !== selectedDimensionId)
          );
          setSelectedDimensionId(null);
        } else if (selectedLabelId) {
          e.preventDefault();
          commitHistory(
            walls,
            labels.filter((l) => l.id !== selectedLabelId),
            openings
          );
          setSelectedLabelId(null);
        }
        return;
      }

      if (
        (selectedWallIds.length > 0 || selectedDimensionId || selectedAreaId) &&
        (e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === 'ArrowUp' ||
          e.key === 'ArrowDown')
      ) {
        e.preventDefault();
        const stepPx = (e.shiftKey ? 0.1 : 0.02) * calibration.pxPerMeter;
        const dx =
          e.key === 'ArrowLeft' ? -stepPx : e.key === 'ArrowRight' ? stepPx : 0;
        const dy =
          e.key === 'ArrowUp' ? -stepPx : e.key === 'ArrowDown' ? stepPx : 0;
        if (selectedWallIds.length > 0) {
          const updated = moveWallGroup(walls, selectedWallIds, dx, dy);
          commitHistory(updated, labels, openings);
        } else if (selectedAreaId) {
          const updatedAreas = moveAreaMeasurement(areaMeasurements, selectedAreaId, dx, dy);
          commitHistory(walls, labels, openings, dimensions, updatedAreas);
        } else if (selectedDimensionId) {
          const updatedDims = moveManualDimension(dimensions, selectedDimensionId, dx, dy);
          commitHistory(walls, labels, openings, updatedDims);
        }
        return;
      }

      const key = e.key.toLowerCase();
      if (key === 'r' && selectedOpeningIds.length === 1 && selectedWallIds.length === 0) {
        const selOp = openings.find((o) => o.id === selectedOpeningIds[0]);
        if (selOp && selOp.kind === 'door') {
          e.preventDefault();
          const nextRot = ((selOp.rotationDeg ?? 0) + 90) % 360;
          commitHistory(
            walls,
            labels,
            openings.map((o) =>
              o.id === selOp.id ? { ...o, rotationDeg: nextRot } : o
            )
          );
          return;
        }
      }
      if (e.ctrlKey || e.metaKey) return;
      if (key === 'v') handleSelectTool('select');
      else if (key === 'm') handleSelectTool('multi-select');
      else if (key === 'o') handleSelectTool('outer-wall');
      else if (key === 'i') handleSelectTool('inner-wall');
      else if (key === 'x') handleSelectTool('cut-line');
      else if (key === 'd') handleSelectTool('door');
      else if (key === 'w') handleSelectTool('window');
      else if (key === 'n') handleSelectTool('dimension');
      else if (key === 'a') handleSelectTool('area');
      else if (key === 'c') handleSelectTool('calibrate');
      else if (key === 'l') handleSelectTool('label');
      else if (key === 'h') handleSelectTool('pan');
      else if (key === 's') {
        setLayers((prev) => {
          const nextSnap = !prev.snapEnabled;
          showNotice(nextSnap ? 'Snapping ON' : 'Snapping OFF');
          return { ...prev, snapEnabled: nextSnap };
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    areaMeasurements,
    calibration.pxPerMeter,
    clipboard,
    commitHistory,
    dimensions,
    handleCopySelection,
    handleRedo,
    handleSelectTool,
    handleStartPaste,
    handleUndo,
    labels,
    openings,
    selectedAreaId,
    selectedDimensionId,
    selectedLabelId,
    selectedOpeningIds,
    selectedWallIds,
    showNotice,
    walls,
  ]);

  // Handlers
  const handleUploadImage = async (file: File) => {
    if (isPdfFile(file)) {
      setIsLoadingPdf(true);
      try {
        const buffer = await file.arrayBuffer();
        const result = await renderPdfBytesToUnderlay(buffer, 1);
        pdfBytesRef.current = buffer;
        pdfBytesByFloorRef.current.set(activeFloorId, buffer);
        setPdfMeta({
          fileName: file.name,
          pageNumber: result.pageNumber,
          pageCount: result.pageCount,
        });
        setDrawingTextHints(result.textHints);
        setUnderlaySize({ width: result.width, height: result.height });
        setUnderlayDataUrl(result.dataUrl);
        setLayers((prev) => ({ ...prev, showUnderlay: true }));
        setFitNonce((n) => n + 1);
        showNotice(
          result.pageCount > 1
            ? `Loaded PDF floor plan: ${file.name} (Page 1 of ${result.pageCount})`
            : `Loaded PDF floor plan: ${file.name}`
        );
      } catch {
        pdfBytesRef.current = null;
        pdfBytesByFloorRef.current.delete(activeFloorId);
        setPdfMeta(null);
        showNotice(`Could not load PDF: ${file.name}. Ensure it is valid and not password-protected.`);
      } finally {
        setIsLoadingPdf(false);
      }
      return;
    }

    pdfBytesRef.current = null;
    pdfBytesByFloorRef.current.delete(activeFloorId);
    setPdfMeta(null);

    const isSvg =
      file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg');

    if (isSvg) {
      const textReader = new FileReader();
      textReader.onload = () => {
        if (typeof textReader.result === 'string') {
          setDrawingTextHints(extractSvgTextHints(textReader.result));
        }
      };
      textReader.readAsText(file);
    } else {
      setDrawingTextHints([]);
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setUnderlayDataUrl(reader.result);
        setLayers((prev) => ({ ...prev, showUnderlay: true }));
        setFitNonce((n) => n + 1);
        showNotice(`Loaded floor plan: ${file.name}`);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleChangePdfPage = async (nextPage: number) => {
    const bytes = pdfBytesRef.current;
    if (!bytes || !pdfMeta) return;
    if (nextPage < 1 || nextPage > pdfMeta.pageCount || nextPage === pdfMeta.pageNumber) {
      return;
    }
    setIsLoadingPdf(true);
    try {
      const result = await renderPdfBytesToUnderlay(bytes, nextPage);
      setPdfMeta({
        fileName: pdfMeta.fileName,
        pageNumber: result.pageNumber,
        pageCount: result.pageCount,
      });
      setDrawingTextHints(result.textHints);
      setUnderlaySize({ width: result.width, height: result.height });
      setUnderlayDataUrl(result.dataUrl);
      setLayers((prev) => ({ ...prev, showUnderlay: true }));
      setFitNonce((n) => n + 1);
      showNotice(
        `Showing page ${result.pageNumber} of ${result.pageCount} (${pdfMeta.fileName})`
      );
    } catch {
      showNotice(`Failed to render page ${nextPage} of ${pdfMeta.fileName}`);
    } finally {
      setIsLoadingPdf(false);
    }
  };

  const handleUpdateWallLineWeights = (patch: Partial<WallLineWeights>) => {
    const next = { ...wallLineWeights, ...patch };
    setWallLineWeights(next);
    if (walls.length > 0) {
      const updated = walls.map((w) => {
        if (w.kind === 'outer' && patch.outerMm !== undefined) {
          return { ...w, thicknessMeters: patch.outerMm / 1000 };
        }
        if (w.kind === 'inner' && patch.innerMm !== undefined) {
          return { ...w, thicknessMeters: patch.innerMm / 1000 };
        }
        return w;
      });
      setWalls(updated);
    }
  };

  const handleChangeDefaultDoorVariant = (variant: DoorVariant) => {
    setDefaultDoorVariant(variant);
    setOpeningDefaults((prev) => {
      if (variant === 'double' && Math.abs(prev.doorWidthMeters - 0.9) < 0.05) {
        return { ...prev, doorWidthMeters: 1.5 };
      }
      if (variant === 'single' && Math.abs(prev.doorWidthMeters - 1.5) < 0.05) {
        return { ...prev, doorWidthMeters: 0.9 };
      }
      return prev;
    });
  };

  const handleUpdateOpeningDefaults = (patch: Partial<OpeningDefaults>) => {
    setOpeningDefaults((prev) => ({ ...prev, ...patch }));
  };

  const handleAddWall = (start: Point, end: Point, kind: WallKind) => {
    const weldTolPx = 18 / zoom;
    const canWeld = layers.snapEnabled && layers.autoWeldCorners;
    const weldedStart = canWeld
      ? snapWeldPoint(start, walls, weldTolPx).point
      : start;
    const weldedEnd = canWeld
      ? snapWeldPoint(end, walls, weldTolPx).point
      : end;
    if (distance(weldedStart, weldedEnd) < 2) return;

    const newWall: WallSegment = {
      id: makeId('wall'),
      start: weldedStart,
      end: weldedEnd,
      kind,
      thicknessMeters:
        kind === 'outer'
          ? wallLineWeights.outerMm / 1000
          : wallLineWeights.innerMm / 1000,
      showDimension: true,
    };
    commitHistory([...walls, newWall], labels, openings);
    setSelectedWallIds([newWall.id]);
    setSelectedOpeningIds([]);
    setSelectedLabelId(null);
    setActiveWallPoint(null);
  };

  const handleAddOpening = (wallId: string, t: number, kind: OpeningKind) => {
    const newOpening: WallOpening = {
      id: makeId(kind),
      wallId,
      t,
      kind,
      widthMeters:
        kind === 'door'
          ? openingDefaults.doorWidthMeters
          : openingDefaults.windowWidthMeters,
      heightMeters:
        kind === 'door'
          ? openingDefaults.doorHeightMeters
          : openingDefaults.windowHeightMeters,
      sillHeightMeters:
        kind === 'window' ? openingDefaults.windowSillMeters : undefined,
      swingSide: 1,
      doorVariant: kind === 'door' ? defaultDoorVariant : undefined,
      hingeEnd: kind === 'door' ? 'start' : undefined,
      rotationDeg: kind === 'door' ? 0 : undefined,
    };
    commitHistory(walls, labels, [...openings, newOpening]);
    setSelectedOpeningIds([newOpening.id]);
    setSelectedWallIds([]);
    setSelectedLabelId(null);
    setActiveWallPoint(null);
  };

  const handleSelectGroup = (wallIds: string[], openingIds: string[]) => {
    setSelectedWallIds(wallIds);
    setSelectedOpeningIds(openingIds);
    if (activeWallPoint && !wallIds.includes(activeWallPoint.wallId)) {
      setActiveWallPoint(null);
    }
  };

  const handleToggleSelectWall = (id: string) => {
    setSelectedWallIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
    setActiveWallPoint(null);
  };

  const handleToggleSelectOpening = (id: string) => {
    setSelectedOpeningIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
    setActiveWallPoint(null);
  };

  const handleMoveOpening = (id: string, newT: number, commit: boolean) => {
    const updated = openings.map((o) => (o.id === id ? { ...o, t: newT } : o));
    if (commit) {
      commitHistory(walls, labels, updated);
    } else {
      setOpenings(updated);
    }
  };

  const handleUpdateOpening = (id: string, patch: Partial<WallOpening>) => {
    commitHistory(
      walls,
      labels,
      openings.map((o) => (o.id === id ? { ...o, ...patch } : o))
    );
  };

  const handleDeleteOpening = (id: string) => {
    commitHistory(
      walls,
      labels,
      openings.filter((o) => o.id !== id)
    );
    setSelectedOpeningIds((prev) => prev.filter((item) => item !== id));
  };

  const handleMoveWallEndpoint = (
    id: string,
    endpoint: 'start' | 'end',
    newPoint: Point,
    commit: boolean
  ) => {
    const weldTolPx = 18 / zoom;
    const canWeld = layers.snapEnabled && layers.autoWeldCorners;
    const targetPoint = canWeld
      ? snapWeldPoint(newPoint, walls, weldTolPx, id).point
      : newPoint;
    let updated = positionWallPoint(walls, id, endpoint, targetPoint);
    if (commit) {
      if (canWeld) {
        updated = weldWallEndpoint(updated, id, endpoint, weldTolPx);
      }
      commitHistory(updated, labels, openings);
    } else {
      setWalls(updated);
    }
  };

  const handleMoveWallGroup = (
    origWalls: Array<{ id: string; start: Point; end: Point }>,
    dx: number,
    dy: number,
    commit: boolean
  ) => {
    const origMap = new Map(origWalls.map((w) => [w.id, w]));
    let updated = walls.map((w) => {
      const orig = origMap.get(w.id);
      if (!orig) return w;
      return {
        ...w,
        start: { x: orig.start.x + dx, y: orig.start.y + dy },
        end: { x: orig.end.x + dx, y: orig.end.y + dy },
      };
    });
    if (commit) {
      if (layers.snapEnabled && layers.autoWeldCorners) {
        updated = weldMovedWallGroup(
          updated,
          origWalls.map((w) => w.id),
          18 / zoom
        );
      }
      commitHistory(updated, labels, openings);
    } else {
      setWalls(updated);
    }
  };

  const handleNudgeSelectedGroup = (dxMeters: number, dyMeters: number) => {
    if (selectedWallIds.length === 0) return;
    const dx = dxMeters * calibration.pxPerMeter;
    const dy = dyMeters * calibration.pxPerMeter;
    const updated = moveWallGroup(walls, selectedWallIds, dx, dy);
    commitHistory(updated, labels, openings);
  };

  const handleBatchSetSelectedWallsKind = (kind: WallKind) => {
    if (selectedWallIds.length === 0) return;
    const idSet = new Set(selectedWallIds);
    const thicknessMeters =
      kind === 'outer'
        ? wallLineWeights.outerMm / 1000
        : wallLineWeights.innerMm / 1000;
    const updated = walls.map((w) =>
      idSet.has(w.id) ? { ...w, kind, thicknessMeters } : w
    );
    commitHistory(updated, labels, openings);
    showNotice(
      `Updated ${selectedWallIds.length} wall${
        selectedWallIds.length === 1 ? '' : 's'
      } to ${kind === 'outer' ? 'Outer Wall' : 'Inner Partition'}`
    );
  };

  const handleDeleteSelectedGroup = () => {
    if (selectedWallIds.length === 0 && selectedOpeningIds.length === 0) return;
    const count = selectedWallIds.length + selectedOpeningIds.length;
    const res = deleteSelectionGroup(
      walls,
      openings,
      selectedWallIds,
      selectedOpeningIds
    );
    commitHistory(res.walls, labels, res.openings);
    clearAllSelections();
    showNotice(`Deleted ${count} selected item${count === 1 ? '' : 's'}`);
  };

  const handleUpdateWall = (id: string, patch: Partial<WallSegment>) => {
    const updated = walls.map((w) => (w.id === id ? { ...w, ...patch } : w));
    commitHistory(updated, labels, openings);
  };

  const handleResizeWallLength = (id: string, targetLengthInUnit: number) => {
    const updated = walls.map((w) =>
      w.id === id
        ? resizeWallToLength(w, targetLengthInUnit, calibration.unit, calibration.pxPerMeter, 'start')
        : w
    );
    commitHistory(updated, labels, openings);
    showNotice(`Wall resized to ${targetLengthInUnit} ${calibration.unit}`);
  };

  const handleAlignWall = (id: string, axis: 'horizontal' | 'vertical') => {
    const updated = walls.map((w) =>
      w.id === id ? alignWallToAxis(w, axis) : w
    );
    commitHistory(updated, labels, openings);
    showNotice(
      axis === 'horizontal'
        ? 'Wall aligned horizontally (0°)'
        : 'Wall aligned vertically (90°)'
    );
  };

  const handleSplitWall = (id: string) => {
    const target = walls.find((w) => w.id === id);
    if (!target) return;
    const idA = makeId('wall');
    const idB = makeId('wall');
    const [segA, segB] = splitWallAtMidpoint(target, idA, idB);
    const updatedWalls = walls.flatMap((w) => (w.id === id ? [segA, segB] : [w]));
    const updatedOpenings = openings.map((o) => {
      if (o.wallId !== id) return o;
      if (o.t <= 0.5) {
        return { ...o, wallId: idA, t: Math.min(0.95, o.t * 2) };
      }
      return { ...o, wallId: idB, t: Math.max(0.05, (o.t - 0.5) * 2) };
    });
    commitHistory(updatedWalls, labels, updatedOpenings);
    setSelectedWallIds([idA]);
    setSelectedOpeningIds([]);
    setActiveWallPoint(null);
    showNotice('Split wall at midpoint');
  };

  const handleDeleteWall = (id: string) => {
    commitHistory(
      walls.filter((w) => w.id !== id),
      labels,
      openings.filter((o) => o.wallId !== id)
    );
    setSelectedWallIds((prev) => prev.filter((item) => item !== id));
    if (activeWallPoint?.wallId === id) setActiveWallPoint(null);
  };

  const handleAddManualLabel = (pos: Point, text: string, subtext?: string) => {
    const lbl: PlanLabel = {
      id: makeId('lbl'),
      position: pos,
      text,
      subtext,
      source: 'manual',
      kind: 'callout',
      fontSize: 13,
    };
    commitHistory(walls, [...labels, lbl], openings);
    setSelectedLabelId(lbl.id);
    setSelectedWallIds([]);
    setSelectedOpeningIds([]);
    setActiveWallPoint(null);
  };

  const handleUpdateLabelText = (id: string, text: string) => {
    commitHistory(
      walls,
      labels.map((l) => (l.id === id ? { ...l, text } : l)),
      openings
    );
  };

  const handleUpdateLabel = (id: string, patch: Partial<PlanLabel>) => {
    commitHistory(
      walls,
      labels.map((l) => (l.id === id ? { ...l, ...patch } : l)),
      openings
    );
  };

  const handleMoveLabel = (id: string, newPos: Point, commit: boolean) => {
    const updated = labels.map((l) => (l.id === id ? { ...l, position: newPos } : l));
    if (commit) {
      commitHistory(walls, updated, openings);
    } else {
      setLabels(updated);
    }
  };

  const handleAddDimension = (start: Point, end: Point) => {
    const newDim: ManualDimension = {
      id: makeId('dim'),
      start,
      end,
    };
    commitHistory(walls, labels, openings, [...dimensions, newDim]);
    setSelectedDimensionId(newDim.id);
    setSelectedWallIds([]);
    setSelectedOpeningIds([]);
    setSelectedLabelId(null);
    setActiveWallPoint(null);
    const metrics = computeDimensionMetrics(start, end, calibration);
    showNotice(`Measured distance: ${metrics.formatted}`);
  };

  const handleMoveDimensionEndpoint = (
    id: string,
    endpoint: 'start' | 'end',
    newPoint: Point,
    commit: boolean
  ) => {
    const updated = positionDimensionEndpoint(dimensions, id, endpoint, newPoint);
    if (commit) {
      commitHistory(walls, labels, openings, updated);
    } else {
      setDimensions(updated);
    }
  };

  const handleMoveDimensionBody = (
    id: string,
    origStart: Point,
    origEnd: Point,
    dx: number,
    dy: number,
    commit: boolean
  ) => {
    const updated = dimensions.map((d) =>
      d.id === id
        ? {
            ...d,
            start: { x: origStart.x + dx, y: origStart.y + dy },
            end: { x: origEnd.x + dx, y: origEnd.y + dy },
          }
        : d
    );
    if (commit) {
      commitHistory(walls, labels, openings, updated);
    } else {
      setDimensions(updated);
    }
  };

  const handleUpdateDimension = (id: string, patch: Partial<ManualDimension>) => {
    commitHistory(
      walls,
      labels,
      openings,
      dimensions.map((d) => (d.id === id ? { ...d, ...patch } : d))
    );
  };

  const handleDeleteDimension = (id: string) => {
    commitHistory(
      walls,
      labels,
      openings,
      dimensions.filter((d) => d.id !== id)
    );
    if (selectedDimensionId === id) setSelectedDimensionId(null);
  };

  const handleAddAreaMeasurement = useCallback(
    (points: Point[]) => {
      if (points.length < 3) return;
      const metrics = computeAreaMeasurementMetrics(
        points,
        calibration.pxPerMeter,
        calibration.unit,
        calibration.isCalibrated
      );
      if (metrics.areaPx < 25) return;

      const enclosingRoom = detectedRooms.find((r) =>
        pointInPolygon(metrics.centroid, r.polygon)
      );
      const newArea: AreaMeasurement = {
        id: makeId('area'),
        points: points.map((p) => ({ ...p })),
        targetRoomId: enclosingRoom ? enclosingRoom.id : null,
      };
      commitHistory(walls, labels, openings, dimensions, [...areaMeasurements, newArea]);
      setSelectedAreaId(newArea.id);
      setSelectedDimensionId(null);
      setSelectedWallIds([]);
      setSelectedOpeningIds([]);
      setSelectedLabelId(null);
      setActiveWallPoint(null);
      setActiveTool('select');

      if (enclosingRoom) {
        const roomName = resolveRoomNameFromDrawing(
          enclosingRoom,
          drawingTextHints,
          labels.filter((l) => l.source === 'manual')
        );
        showNotice(`Updated ${roomName} carpet area: ${metrics.areaFormatted}`);
      } else {
        showNotice(`Measured area ${metrics.areaFormatted} added to Room Schedule`);
      }
    },
    [
      areaMeasurements,
      calibration.isCalibrated,
      calibration.pxPerMeter,
      calibration.unit,
      commitHistory,
      detectedRooms,
      dimensions,
      drawingTextHints,
      labels,
      openings,
      showNotice,
      walls,
    ]
  );

  const handleMoveAreaVertex = (
    id: string,
    vertexIndex: number,
    newPoint: Point,
    commit: boolean
  ) => {
    const updated = positionAreaVertex(areaMeasurements, id, vertexIndex, newPoint);
    if (commit) {
      commitHistory(walls, labels, openings, dimensions, updated);
    } else {
      setAreaMeasurements(updated);
    }
  };

  const handleMoveAreaBody = (
    id: string,
    origPoints: Point[],
    dx: number,
    dy: number,
    commit: boolean
  ) => {
    const updated = areaMeasurements.map((a) =>
      a.id === id
        ? {
            ...a,
            points: origPoints.map((pt) => ({ x: pt.x + dx, y: pt.y + dy })),
          }
        : a
    );
    if (commit) {
      commitHistory(walls, labels, openings, dimensions, updated);
    } else {
      setAreaMeasurements(updated);
    }
  };

  const handleUpdateAreaMeasurement = (id: string, patch: Partial<AreaMeasurement>) => {
    commitHistory(
      walls,
      labels,
      openings,
      dimensions,
      areaMeasurements.map((a) => (a.id === id ? { ...a, ...patch } : a))
    );
  };

  const handleDeleteAreaMeasurement = (id: string) => {
    commitHistory(
      walls,
      labels,
      openings,
      dimensions,
      areaMeasurements.filter((a) => a.id !== id)
    );
    if (selectedAreaId === id) setSelectedAreaId(null);
  };

  const handleDeleteLabel = (id: string) => {
    commitHistory(
      walls,
      labels.filter((l) => l.id !== id),
      openings
    );
    if (selectedLabelId === id) setSelectedLabelId(null);
  };

  const handleSelectRoomRow = (row: RoomScheduleRow) => {
    setSelectedRoomId(row.room.id);
    setFocusRoomNonce((n) => n + 1);
    setSelectedWallIds([]);
    setSelectedOpeningIds([]);
    setSelectedDimensionId(null);
    setActiveWallPoint(null);
    setActiveTool('select');
    if (row.areaMeasurementId) {
      setSelectedAreaId(row.areaMeasurementId);
      setSelectedLabelId(null);
      return;
    }
    if (row.matchedLabelId) {
      setSelectedLabelId(row.matchedLabelId);
      setSelectedAreaId(null);
      return;
    }
    setSelectedLabelId(null);
    setSelectedAreaId(null);
  };

  const handleConfirmCalibration = (
    realDistance: number,
    unit: UnitType,
    preserveExistingDimensions: boolean
  ) => {
    if (!pendingCalibrationSpan) return;
    const oldPxPerMeter = calibration.pxPerMeter;
    const nextCal = computeCalibration(
      pendingCalibrationSpan.pointA,
      pendingCalibrationSpan.pointB,
      realDistance,
      unit,
      calibration
    );

    let nextWalls = walls;
    let nextLabels = labels;
    let nextDimensions = dimensions;
    let nextAreaMeasurements = areaMeasurements;

    if (
      preserveExistingDimensions &&
      (walls.length > 0 || dimensions.length > 0 || areaMeasurements.length > 0)
    ) {
      const factor = nextCal.pxPerMeter / oldPxPerMeter;
      nextWalls = rescaleGeometryForCalibration(walls, oldPxPerMeter, nextCal.pxPerMeter, {
        x: 0,
        y: 0,
      });
      nextDimensions = rescaleDimensionsForCalibration(dimensions, oldPxPerMeter, nextCal.pxPerMeter, {
        x: 0,
        y: 0,
      });
      nextAreaMeasurements = rescaleAreaMeasurementsForCalibration(
        areaMeasurements,
        oldPxPerMeter,
        nextCal.pxPerMeter,
        { x: 0, y: 0 }
      );
      nextLabels = labels.map((l) => ({
        ...l,
        position: { x: l.position.x * factor, y: l.position.y * factor },
      }));
    } else {
      const rooms = detectClosedRooms(nextWalls, nextCal.pxPerMeter);
      const manualOnly = labels.filter((l) => l.source === 'manual');
      const existingAuto = labels.filter((l) => l.source === 'auto');
      if (existingAuto.length > 0 && rooms.length > 0) {
        nextLabels = [
          ...manualOnly,
          ...rooms.map((room) => ({
            id: makeId('room'),
            position: room.centroid,
            text: resolveRoomNameFromDrawing(room, drawingTextHints, manualOnly),
            subtext: formatArea(room.areaMetersSq, nextCal.unit),
            source: 'auto' as const,
            kind: 'room' as const,
            fontSize: 13,
          })),
        ];
      }
    }

    setCalibration(nextCal);
    if (
      nextWalls !== walls ||
      nextLabels !== labels ||
      nextDimensions !== dimensions ||
      nextAreaMeasurements !== areaMeasurements
    ) {
      commitHistory(nextWalls, nextLabels, openings, nextDimensions, nextAreaMeasurements);
    }
    setPendingCalibrationSpan(null);
    setActiveTool(
      areaMeasurements.length > 0 && walls.length === 0
        ? 'area'
        : dimensions.length > 0 && walls.length === 0
        ? 'dimension'
        : 'outer-wall'
    );
    showNotice(
      `Calibrated at ${nextCal.pxPerMeter.toFixed(1)} px/m (${realDistance} ${unit})${
        preserveExistingDimensions && walls.length > 0 ? ' · Wall dimensions preserved' : ''
      }`
    );
  };

  const handleChangeUnit = (unit: UnitType) => {
    setCalibration((prev) => ({ ...prev, unit }));
    const existingAuto = labels.filter((l) => l.source === 'auto');
    if (existingAuto.length > 0 && walls.length >= 3) {
      const rooms = detectClosedRooms(walls, calibration.pxPerMeter);
      const manualOnly = labels.filter((l) => l.source === 'manual');
      setLabels([
        ...manualOnly,
        ...rooms.map((room) => ({
          id: makeId('room'),
          position: room.centroid,
          text: resolveRoomNameFromDrawing(room, drawingTextHints, manualOnly),
          subtext: formatArea(room.areaMetersSq, unit),
          source: 'auto' as const,
          kind: 'room' as const,
          fontSize: 13,
        })),
      ]);
    }
  };

  const handleChangeLabelMode = (mode: LabelMode) => {
    setLabelMode(mode);
    if (mode === 'auto') {
      setLayers((prev) => ({
        ...prev,
        showDimensions: true,
        showRoomLabels: true,
        showManualLabels: false,
      }));
    } else if (mode === 'manual') {
      setLayers((prev) => ({
        ...prev,
        showRoomLabels: false,
        showManualLabels: true,
      }));
    } else {
      setLayers((prev) => ({
        ...prev,
        showDimensions: true,
        showRoomLabels: true,
        showManualLabels: true,
      }));
    }
  };

  const applyFloorToActiveState = useCallback(
    (target: FloorPlanLevel, options?: { preserveViewport?: boolean }) => {
      setActiveFloorId(target.id);
      setWalls(target.walls);
      setOpenings(target.openings);
      setDimensions(target.dimensions);
      setAreaMeasurements(target.areaMeasurements);
      setLabels(target.labels);
      setCalibration(cloneCalibration(target.calibration));
      setUnderlayDataUrl(target.underlayDataUrl);
      setUnderlaySize({ width: target.underlaySize.width, height: target.underlaySize.height });
      setDrawingTextHints(target.drawingTextHints);
      setRoomHvacTags(target.roomHvacTags ?? {});
      setStructuralGrid(cloneStructuralGrid(target.structuralGrid));
      setPdfMeta(target.pdfMeta ?? null);
      pdfBytesRef.current = pdfBytesByFloorRef.current.get(target.id) ?? null;
      setPast([]);
      setFuture([]);
      clearAllSelections();
      setHoveredRoomId(null);
      if (!options?.preserveViewport) {
        setFitNonce((n) => n + 1);
      }
    },
    [clearAllSelections]
  );

  const handleSelectFloor = useCallback(
    (targetFloorId: string) => {
      if (targetFloorId === activeFloorId) return;
      const target = liveFloors.find((f) => f.id === targetFloorId);
      if (!target) return;
      const sameSheetSize =
        target.underlaySize.width === underlaySize.width &&
        target.underlaySize.height === underlaySize.height;
      setFloors(liveFloors);
      applyFloorToActiveState(target, { preserveViewport: sameSheetSize });
      showNotice(`Switched to ${target.name}`);
    },
    [activeFloorId, applyFloorToActiveState, liveFloors, showNotice, underlaySize]
  );

  const handleAddFloor = useCallback(
    (name: string) => {
      const datum = referenceFloor ?? activeFloor;
      const nextFloor: FloorPlanLevel = {
        ...createEmptyFloor(
          makeId('floor'),
          name,
          datum.calibration.unit,
          datum.calibration,
          datum.underlaySize
        ),
        structuralGrid: cloneStructuralGrid(datum.structuralGrid),
      };
      setFloors([...liveFloors, nextFloor]);
      const sameSheetSize =
        nextFloor.underlaySize.width === underlaySize.width &&
        nextFloor.underlaySize.height === underlaySize.height;
      applyFloorToActiveState(nextFloor, { preserveViewport: sameSheetSize });
      showNotice(`Added ${name} (scale & grid synced from ${datum.name})`);
    },
    [activeFloor, applyFloorToActiveState, liveFloors, referenceFloor, showNotice, underlaySize]
  );

  const handleRenameFloor = useCallback(
    (floorId: string, nextName: string) => {
      setFloors(
        liveFloors.map((f) => (f.id === floorId ? { ...f, name: nextName } : f))
      );
      showNotice(`Renamed floor to ${nextName}`);
    },
    [liveFloors, showNotice]
  );

  const handleDuplicateFloor = useCallback(
    (floorId: string) => {
      const source = liveFloors.find((f) => f.id === floorId);
      if (!source) return;
      const newId = makeId('floor');
      const copy: FloorPlanLevel = {
        ...source,
        id: newId,
        name: `${source.name} (Copy)`,
        walls: source.walls.map((w) => ({
          ...w,
          start: { ...w.start },
          end: { ...w.end },
        })),
        openings: source.openings.map((o) => ({ ...o })),
        dimensions: source.dimensions.map((d) => ({
          ...d,
          start: { ...d.start },
          end: { ...d.end },
        })),
        areaMeasurements: source.areaMeasurements.map((a) => ({
          ...a,
          points: a.points.map((p) => ({ ...p })),
        })),
        labels: source.labels.map((l) => ({ ...l, position: { ...l.position } })),
        calibration: cloneCalibration(source.calibration),
        underlaySize: { width: source.underlaySize.width, height: source.underlaySize.height },
        drawingTextHints: source.drawingTextHints.map((h) => ({
          ...h,
          position: { ...h.position },
        })),
        roomHvacTags: { ...source.roomHvacTags },
        structuralGrid: cloneStructuralGrid(source.structuralGrid),
        pdfMeta: source.pdfMeta ? { ...source.pdfMeta } : null,
      };
      const sourceBytes = pdfBytesByFloorRef.current.get(source.id);
      if (sourceBytes) {
        pdfBytesByFloorRef.current.set(newId, sourceBytes);
      }
      setFloors([...liveFloors, copy]);
      applyFloorToActiveState(copy, {
        preserveViewport: source.id === activeFloorId,
      });
      showNotice(`Duplicated ${source.name}`);
    },
    [activeFloorId, applyFloorToActiveState, liveFloors, showNotice]
  );

  const handleDeleteFloor = useCallback(
    (floorId: string) => {
      if (liveFloors.length <= 1) return;
      const idx = liveFloors.findIndex((f) => f.id === floorId);
      if (idx === -1) return;
      const removed = liveFloors[idx];
      const remaining = liveFloors.filter((f) => f.id !== floorId);
      pdfBytesByFloorRef.current.delete(floorId);
      setFloors(remaining);
      if (floorId === referenceFloorId) {
        setReferenceFloorId(remaining[0].id);
      }
      if (floorId === activeFloorId) {
        const nextTarget = remaining[Math.max(0, idx - 1)];
        applyFloorToActiveState(nextTarget);
      }
      showNotice(`Deleted floor: ${removed.name}`);
    },
    [activeFloorId, applyFloorToActiveState, liveFloors, referenceFloorId, showNotice]
  );

  const handleCopyFloorElements = useCallback(
    (req: CopyFloorElementsRequest) => {
      const source = liveFloors.find((f) => f.id === req.sourceFloorId);
      if (!source) return;

      let nextFloors = liveFloors.map((f) => f);
      const targetIds = req.targetFloorIds.filter((id) => id !== source.id);
      let createdFloorId: string | null = null;

      const shouldMatchScaleAndCanvas = req.matchScaleAndCanvas !== false;

      if (req.newFloorName) {
        const newFloorId = makeId('floor');
        const newFloor = createEmptyFloor(
          newFloorId,
          req.newFloorName,
          source.calibration.unit,
          shouldMatchScaleAndCanvas ? source.calibration : undefined,
          shouldMatchScaleAndCanvas ? source.underlaySize : undefined
        );
        nextFloors = [...nextFloors, newFloor];
        targetIds.push(newFloorId);
        createdFloorId = newFloorId;
      }

      if (targetIds.length === 0) {
        setCopyFloorOpen(false);
        return;
      }

      const targetIdSet = new Set(targetIds);
      let totalOuter = 0;
      let totalInner = 0;
      let totalDoors = 0;
      let totalWindows = 0;
      let totalSkipped = 0;

      nextFloors = nextFloors.map((target) => {
        if (!targetIdSet.has(target.id)) return target;
        const result = copyFloorElements(source, target, {
          includeOuterWalls: req.includeOuterWalls,
          includeInnerWalls: req.includeInnerWalls,
          includeDoors: req.includeDoors,
          includeWindows: req.includeWindows,
          mode: req.mode,
          onlyWallIds: req.onlySelected ? selectedWallIds : undefined,
          onlyOpeningIds: req.onlySelected ? selectedOpeningIds : undefined,
          makeId,
        });
        totalOuter += result.copiedOuterWalls;
        totalInner += result.copiedInnerWalls;
        totalDoors += result.copiedDoors;
        totalWindows += result.copiedWindows;
        totalSkipped += result.skippedOpenings;

        return {
          ...target,
          walls: result.walls,
          openings: result.openings,
          calibration: shouldMatchScaleAndCanvas
            ? cloneCalibration(source.calibration)
            : target.calibration,
          underlaySize: shouldMatchScaleAndCanvas
            ? { width: source.underlaySize.width, height: source.underlaySize.height }
            : target.underlaySize,
          structuralGrid:
            shouldMatchScaleAndCanvas && hasStructuralGridLines(source.structuralGrid)
              ? cloneStructuralGrid(source.structuralGrid)
              : target.structuralGrid,
        };
      });

      setFloors(nextFloors);

      if (targetIdSet.has(activeFloorId)) {
        const activeUpdated = nextFloors.find((f) => f.id === activeFloorId);
        if (activeUpdated) {
          if (shouldMatchScaleAndCanvas) {
            setCalibration(cloneCalibration(activeUpdated.calibration));
            setUnderlaySize({
              width: activeUpdated.underlaySize.width,
              height: activeUpdated.underlaySize.height,
            });
          }
          commitHistory(activeUpdated.walls, labels, activeUpdated.openings);
        }
      }

      const preferredTargetId = createdFloorId ?? targetIds[0];
      if (req.switchToTarget && preferredTargetId && preferredTargetId !== activeFloorId) {
        const nextActive = nextFloors.find((f) => f.id === preferredTargetId);
        if (nextActive) {
          const sameViewportSheet =
            nextActive.underlaySize.width === underlaySize.width &&
            nextActive.underlaySize.height === underlaySize.height;
          applyFloorToActiveState(nextActive, {
            preserveViewport: shouldMatchScaleAndCanvas && sameViewportSheet,
          });
        }
      }

      setCopyFloorOpen(false);

      const parts: string[] = [];
      if (totalOuter > 0) parts.push(`${totalOuter} outer`);
      if (totalInner > 0) parts.push(`${totalInner} inner`);
      if (totalDoors > 0) parts.push(`${totalDoors} door${totalDoors === 1 ? '' : 's'}`);
      if (totalWindows > 0) parts.push(`${totalWindows} window${totalWindows === 1 ? '' : 's'}`);
      const targetLabel =
        targetIds.length === 1
          ? nextFloors.find((f) => f.id === targetIds[0])?.name ?? 'target floor'
          : `${targetIds.length} floors`;
      const summary = parts.length > 0 ? parts.join(', ') : '0 elements';
      const skipNote =
        totalSkipped > 0
          ? ` (${totalSkipped} opening${totalSkipped === 1 ? '' : 's'} skipped — no matching host wall)`
          : '';
      showNotice(`Copied ${summary} to ${targetLabel}${skipNote}`);
    },
    [
      activeFloorId,
      applyFloorToActiveState,
      commitHistory,
      labels,
      liveFloors,
      selectedOpeningIds,
      selectedWallIds,
      showNotice,
      underlaySize,
    ]
  );

  const handleSetRoomHvac = useCallback(
    (roomId: string, value: boolean | undefined) => {
      const nextTags = { ...roomHvacTags };
      if (value === undefined) {
        delete nextTags[roomId];
      } else {
        nextTags[roomId] = value;
      }
      setRoomHvacTags(nextTags);

      if (value === undefined) {
        showNotice('Cleared HVAC tag');
        return;
      }
      const nextSpans = analyzeInnerPartitionHvac(
        walls,
        detectedRooms,
        nextTags,
        calibration.pxPerMeter
      );
      const untaggedAdjCount = nextSpans.filter(
        (s) =>
          (s.roomAId === roomId && s.roomBId && s.roomBHvac === undefined) ||
          (s.roomBId === roomId && s.roomAId && s.roomAHvac === undefined)
      ).length;
      const statusText = value ? 'HVAC: Yes' : 'HVAC: No';
      showNotice(
        untaggedAdjCount > 0
          ? `Marked ${statusText} · ${untaggedAdjCount} adjacent partition room${
              untaggedAdjCount === 1 ? '' : 's'
            } untagged`
          : `Marked ${statusText}`
      );
    },
    [calibration.pxPerMeter, detectedRooms, roomHvacTags, showNotice, walls]
  );

  const handleSetRoomHvacOnFloor = useCallback(
    (floorId: string, roomId: string, value: boolean | undefined) => {
      if (floorId === activeFloorId) {
        handleSetRoomHvac(roomId, value);
        return;
      }
      setFloors((prev) =>
        prev.map((fl) => {
          if (fl.id !== floorId) return fl;
          const nextTags = { ...(fl.roomHvacTags ?? {}) };
          if (value === undefined) {
            delete nextTags[roomId];
          } else {
            nextTags[roomId] = value;
          }
          return { ...fl, roomHvacTags: nextTags };
        })
      );
      showNotice(
        value === undefined
          ? 'Cleared HVAC tag'
          : value
          ? 'Marked HVAC: Yes'
          : 'Marked HVAC: No'
      );
    },
    [activeFloorId, handleSetRoomHvac, showNotice]
  );

  const handleClearAll = () => {
    if (
      walls.length === 0 &&
      labels.length === 0 &&
      openings.length === 0 &&
      dimensions.length === 0 &&
      areaMeasurements.length === 0
    ) {
      return;
    }
    commitHistory([], [], [], [], []);
    setRoomHvacTags({});
    clearAllSelections();
    showNotice('Cleared traced walls, openings, dimensions, areas, and labels');
  };

  const handleChangeNorthAngle = useCallback((deg: number) => {
    setNorthAngleDeg(normalizeNorthAngle(deg));
  }, []);

  // Structural grid management & cross-floor alignment handlers
  const handleAutoGenerateStructuralGrid = useCallback(
    (spacingMeters: number) => {
      const next = generateStructuralGrid(
        walls,
        underlaySize,
        calibration.pxPerMeter,
        spacingMeters,
        makeId
      );
      setStructuralGrid(next);
      setLayers((prev) => ({ ...prev, showStructuralGrid: true }));
      showNotice(
        `Generated grid: ${next.verticalLines.length} cols (1–${next.verticalLines.length}) · ${next.horizontalLines.length} rows`
      );
    },
    [calibration.pxPerMeter, showNotice, underlaySize, walls]
  );

  const handleGenerateStructuralGridFromWalls = useCallback(() => {
    const next = generateGridFromOuterWalls(
      walls,
      underlaySize,
      calibration.pxPerMeter,
      structuralGrid.defaultSpacingMeters || 3,
      makeId
    );
    setStructuralGrid(next);
    setLayers((prev) => ({ ...prev, showStructuralGrid: true }));
    showNotice(
      `Mapped grid from walls: ${next.verticalLines.length} cols · ${next.horizontalLines.length} rows`
    );
  }, [calibration.pxPerMeter, showNotice, structuralGrid.defaultSpacingMeters, underlaySize, walls]);

  const handleAutoGenerateGridForFloorId = useCallback(
    (floorId: string) => {
      const target = liveFloors.find((f) => f.id === floorId);
      if (!target) return;
      const next = generateStructuralGrid(
        target.walls,
        target.underlaySize,
        target.calibration.pxPerMeter,
        target.structuralGrid?.defaultSpacingMeters || 3,
        makeId
      );
      if (floorId === activeFloorId) {
        setStructuralGrid(next);
        setLayers((prev) => ({ ...prev, showStructuralGrid: true }));
      } else {
        setFloors(
          liveFloors.map((f) =>
            f.id === floorId ? { ...f, structuralGrid: next } : f
          )
        );
      }
      showNotice(`Generated structural grid on ${target.name}`);
    },
    [activeFloorId, liveFloors, showNotice]
  );

  const handleAddGridLine = useCallback(
    (axis: 'vertical' | 'horizontal') => {
      setStructuralGrid((prev) =>
        addGridLine(prev, axis, calibration.pxPerMeter, underlaySize, makeId)
      );
    },
    [calibration.pxPerMeter, underlaySize]
  );

  const handleRemoveGridLine = useCallback(
    (axis: 'vertical' | 'horizontal', lineId: string) => {
      setStructuralGrid((prev) => removeGridLine(prev, axis, lineId, true));
    },
    []
  );

  const handleFlipGridAxis = useCallback(
    (axis: 'vertical' | 'horizontal') => {
      setStructuralGrid((prev) => {
        const next = flipGridAxisOrder(prev, axis);
        if (axis === 'vertical') {
          showNotice(
            next.reverseVertical
              ? `Flipped columns right-to-left (${next.verticalLines[0]?.label ?? ''} → ${next.verticalLines[next.verticalLines.length - 1]?.label ?? ''})`
              : `Flipped columns left-to-right (${next.verticalLines[0]?.label ?? ''} → ${next.verticalLines[next.verticalLines.length - 1]?.label ?? ''})`
          );
        } else {
          showNotice(
            next.reverseHorizontal
              ? `Flipped rows bottom-to-top (${next.horizontalLines[0]?.label ?? ''} → ${next.horizontalLines[next.horizontalLines.length - 1]?.label ?? ''})`
              : `Flipped rows top-to-bottom (${next.horizontalLines[0]?.label ?? ''} → ${next.horizontalLines[next.horizontalLines.length - 1]?.label ?? ''})`
          );
        }
        return next;
      });
    },
    [showNotice]
  );

  const handleSetGridBaySpacing = useCallback(
    (axis: 'vertical' | 'horizontal', bayIndex: number, spacingMeters: number) => {
      setStructuralGrid((prev) =>
        setGridBaySpacing(
          prev,
          axis,
          bayIndex,
          spacingMeters,
          calibration.pxPerMeter,
          underlaySize
        )
      );
    },
    [calibration.pxPerMeter, underlaySize]
  );

  const handleSetGridUniformSpacing = useCallback(
    (axis: 'vertical' | 'horizontal', spacingMeters: number) => {
      setStructuralGrid((prev) =>
        setGridUniformSpacing(
          prev,
          axis,
          spacingMeters,
          calibration.pxPerMeter,
          underlaySize
        )
      );
    },
    [calibration.pxPerMeter, underlaySize]
  );

  const handleClearStructuralGrid = useCallback(() => {
    setStructuralGrid(createEmptyStructuralGrid(structuralGrid.defaultSpacingMeters));
    showNotice('Cleared structural grid lines');
  }, [showNotice, structuralGrid.defaultSpacingMeters]);

  const handleChangeStructuralGrid = useCallback(
    (next: StructuralGrid, _commit: boolean) => {
      setStructuralGrid(next);
    },
    []
  );

  const handleApplyGridAlignment = useCallback(
    (req: AlignFloorGridRequest) => {
      const referenceFloor = liveFloors.find((f) => f.id === req.referenceFloorId);
      if (!referenceFloor) return;

      const snapshot: SnapshotState = {
        walls,
        openings,
        labels,
        dimensions,
        areaMeasurements,
        structuralGrid: cloneStructuralGrid(structuralGrid),
        calibration: cloneCalibration(calibration),
      };

      const aligned = applyGridAlignmentToFloor(
        {
          walls,
          openings,
          dimensions,
          areaMeasurements,
          labels,
          structuralGrid,
          calibration,
        },
        req.transform,
        {
          transformWalls: req.transformWalls,
          transformDimensionsAndAreas: req.transformDimensionsAndAreas,
          transformLabels: req.transformLabels,
          syncReferenceCalibration: req.syncReferenceCalibration,
          referenceCalibration: referenceFloor.calibration,
          referenceGrid: referenceFloor.structuralGrid,
        }
      );

      setPast((prev) => [...prev.slice(-39), snapshot]);
      setFuture([]);
      setWalls(aligned.walls);
      setOpenings(aligned.openings);
      setDimensions(aligned.dimensions);
      setAreaMeasurements(aligned.areaMeasurements);
      setLabels(aligned.labels);
      setStructuralGrid(aligned.structuralGrid);
      setCalibration(aligned.calibration);
      if (req.syncReferenceCalibration) {
        setUnderlaySize({
          width: referenceFloor.underlaySize.width,
          height: referenceFloor.underlaySize.height,
        });
      }
      setAlignGridOpen(false);
      setGridPreviewOverlay(null);
      clearAllSelections();

      const scaleLabel =
        req.scaleMode === 'independent'
          ? `X ${(req.transform.scaleX * 100).toFixed(1)}% / Y ${(req.transform.scaleY * 100).toFixed(1)}%`
          : `${(req.transform.scaleX * 100).toFixed(1)}%`;
      showNotice(
        `Aligned ${activeFloor.name} to ${referenceFloor.name} · scale ${scaleLabel}`
      );
    },
    [
      activeFloor.name,
      areaMeasurements,
      calibration,
      clearAllSelections,
      dimensions,
      labels,
      liveFloors,
      openings,
      showNotice,
      structuralGrid,
      walls,
    ]
  );

  const referenceOverlayProp = useMemo(() => {
    if (!alignGridOpen || !gridPreviewOverlay) return null;
    const refFloor = liveFloors.find(
      (f) => f.id === gridPreviewOverlay.referenceFloorId
    );
    if (!refFloor) return null;
    return {
      floorName: refFloor.name,
      walls: refFloor.walls,
      structuralGrid: refFloor.structuralGrid,
      refAnchor: gridPreviewOverlay.transform?.refAnchor ?? null,
    };
  }, [alignGridOpen, gridPreviewOverlay, liveFloors]);

  const adjacentFloorGhosts = useMemo(() => {
    if (!layers.showAdjacentFloorGhost || alignGridOpen || liveFloors.length < 2) {
      return [];
    }
    return buildAdjacentFloorGhostLayers(
      activeFloor,
      liveFloors,
      referenceFloor.id,
      layers.adjacentFloorGhostMode ?? 'both'
    );
  }, [
    activeFloor,
    alignGridOpen,
    layers.adjacentFloorGhostMode,
    layers.showAdjacentFloorGhost,
    liveFloors,
    referenceFloor.id,
  ]);

  const handleSetReferenceFloor = useCallback(
    (floorId: string) => {
      const target = liveFloors.find((f) => f.id === floorId);
      if (!target) return;
      setReferenceFloorId(target.id);
      showNotice(`Set ${target.name} as reference floor for scale & grid`);
    },
    [liveFloors, showNotice]
  );

  const handleSyncAllFloorsToReference = useCallback(() => {
    if (liveFloors.length < 2) return;
    const synced = syncAllFloorsToReference(liveFloors, referenceFloor.id);
    setFloors(synced);
    if (activeFloorId !== referenceFloor.id) {
      const updatedActive = synced.find((f) => f.id === activeFloorId);
      if (updatedActive) {
        setCalibration(cloneCalibration(updatedActive.calibration));
        setUnderlaySize({
          width: updatedActive.underlaySize.width,
          height: updatedActive.underlaySize.height,
        });
        setStructuralGrid(cloneStructuralGrid(updatedActive.structuralGrid));
      }
    }
    const otherCount = synced.length - 1;
    showNotice(
      `Synced scale & grid from ${referenceFloor.name} to ${otherCount} other floor${
        otherCount === 1 ? '' : 's'
      }`
    );
  }, [activeFloorId, liveFloors, referenceFloor, showNotice]);

  const handleSyncActiveFloorFromReference = useCallback(() => {
    if (activeFloorId === referenceFloor.id) return;
    const snapshot: SnapshotState = {
      walls,
      openings,
      labels,
      dimensions,
      areaMeasurements,
      structuralGrid: cloneStructuralGrid(structuralGrid),
      calibration: cloneCalibration(calibration),
    };
    const updated = syncFloorToReference(activeFloor, referenceFloor);
    setPast((prev) => [...prev.slice(-39), snapshot]);
    setFuture([]);
    setCalibration(cloneCalibration(updated.calibration));
    setUnderlaySize({
      width: updated.underlaySize.width,
      height: updated.underlaySize.height,
    });
    setStructuralGrid(cloneStructuralGrid(updated.structuralGrid));
    setLayers((prev) => ({
      ...prev,
      showStructuralGrid: hasStructuralGridLines(updated.structuralGrid)
        ? true
        : prev.showStructuralGrid,
    }));
    showNotice(`Synced scale & grid from ${referenceFloor.name}`);
  }, [
    activeFloor,
    activeFloorId,
    areaMeasurements,
    calibration,
    dimensions,
    labels,
    openings,
    referenceFloor,
    showNotice,
    structuralGrid,
    walls,
  ]);

  const handleJumpToRoomOnFloor = useCallback(
    (targetFloorId: string, targetRoomId: string) => {
      const target = liveFloors.find((f) => f.id === targetFloorId);
      if (!target) return;
      if (targetFloorId !== activeFloorId) {
        const sameSheetSize =
          target.underlaySize.width === underlaySize.width &&
          target.underlaySize.height === underlaySize.height;
        setFloors(liveFloors);
        applyFloorToActiveState(target, { preserveViewport: sameSheetSize });
      }
      setSelectedRoomId(targetRoomId);
      setFocusRoomNonce((n) => n + 1);
      setActiveTool('select');
      showNotice(`Focused linked room on ${target.name}`);
    },
    [activeFloorId, applyFloorToActiveState, liveFloors, showNotice, underlaySize]
  );

  const floorSlug = slugifyFloorName(activeFloor.name);

  const buildExportSvgMarkup = (
    includeUnderlay: boolean,
    includeStructuralGrid: boolean
  ) =>
    buildDrawingSvg({
      width: underlaySize.width,
      height: underlaySize.height,
      walls,
      openings,
      dimensions,
      areaMeasurements,
      labels,
      calibration,
      layers,
      underlayDataUrl,
      includeUnderlay,
      northAngleDeg,
      roomHvacTags,
      floorName: activeFloor.name,
      structuralGrid,
      includeStructuralGrid,
    });

  const handleExportSvg = (
    includeUnderlay: boolean,
    includeStructuralGrid: boolean
  ) => {
    const svg = buildExportSvgMarkup(includeUnderlay, includeStructuralGrid);
    triggerFileDownload(`floor-plan-${floorSlug}.svg`, svg, 'image/svg+xml');
    setExportOpen(false);
    showNotice('Downloaded SVG vector line drawing');
  };

  const handleExportPng = async (
    includeUnderlay: boolean,
    includeStructuralGrid: boolean
  ) => {
    const dims = getExportSheetDimensions(
      underlaySize.width,
      underlaySize.height,
      structuralGrid,
      includeStructuralGrid
    );
    const svg = buildExportSvgMarkup(includeUnderlay, includeStructuralGrid);
    const pngBlob = await renderSvgToRasterBlob(
      svg,
      dims.width,
      dims.height,
      'image/png'
    );
    if (pngBlob) {
      triggerFileDownload(`floor-plan-${floorSlug}.png`, pngBlob, 'image/png');
      showNotice('Downloaded high-resolution PNG sheet');
    }
    setExportOpen(false);
  };

  const handleExportJpeg = async (
    includeUnderlay: boolean,
    includeStructuralGrid: boolean
  ) => {
    const dims = getExportSheetDimensions(
      underlaySize.width,
      underlaySize.height,
      structuralGrid,
      includeStructuralGrid
    );
    const svg = buildExportSvgMarkup(includeUnderlay, includeStructuralGrid);
    const jpgBlob = await renderSvgToRasterBlob(
      svg,
      dims.width,
      dims.height,
      'image/jpeg',
      0.95
    );
    if (jpgBlob) {
      triggerFileDownload(`floor-plan-${floorSlug}.jpg`, jpgBlob, 'image/jpeg');
      showNotice('Downloaded high-resolution JPEG drawing');
    }
    setExportOpen(false);
  };

  const handleExportPdf = async (
    includeUnderlay: boolean,
    includeStructuralGrid: boolean
  ) => {
    const dims = getExportSheetDimensions(
      underlaySize.width,
      underlaySize.height,
      structuralGrid,
      includeStructuralGrid
    );
    const svg = buildExportSvgMarkup(includeUnderlay, includeStructuralGrid);
    const jpgBlob = await renderSvgToRasterBlob(
      svg,
      dims.width,
      dims.height,
      'image/jpeg',
      0.95
    );
    if (jpgBlob) {
      const jpegBytes = new Uint8Array(await jpgBlob.arrayBuffer());
      const scaleNote = calibration.isCalibrated
        ? `Scale ${calibration.pxPerMeter.toFixed(1)} px/m`
        : 'Uncalibrated';
      const footer = `PlanTrace Studio - ${activeFloor.name} - ${scaleNote} - ${detectedRooms.length} rooms (${formatArea(
        totalRoomAreaSqM,
        calibration.unit
      )}) - ${walls.length} walls, ${openings.length} openings`;
      const pdfBytes = buildPdfFromJpeg(
        jpegBytes,
        dims.width * 2,
        dims.height * 2,
        footer
      );
      triggerFileDownload(`floor-plan-${floorSlug}.pdf`, pdfBytes, 'application/pdf');
      showNotice('Downloaded PDF architectural sheet');
    }
    setExportOpen(false);
  };

  const singleSelectedWallId =
    selectedWallIds.length === 1 && selectedOpeningIds.length === 0
      ? selectedWallIds[0]
      : null;
  const singleSelectedOpeningId =
    selectedOpeningIds.length === 1 && selectedWallIds.length === 0
      ? selectedOpeningIds[0]
      : null;
  const selectedWall = singleSelectedWallId
    ? walls.find((w) => w.id === singleSelectedWallId) ?? null
    : null;
  const selectedOpening = singleSelectedOpeningId
    ? openings.find((o) => o.id === singleSelectedOpeningId) ?? null
    : null;
  const selectedLabel = labels.find((l) => l.id === selectedLabelId) ?? null;
  const selectedDimension =
    dimensions.find((d) => d.id === selectedDimensionId) ?? null;
  const selectedArea =
    areaMeasurements.find((a) => a.id === selectedAreaId) ?? null;

  return (
    <div
      data-plane-tracer-root
      className="h-[calc(100vh-80px)] min-h-[620px] w-full flex flex-col bg-slate-50 text-slate-900 overflow-hidden"
    >
      <TopBar
        onUploadImage={handleUploadImage}
        onClearAll={handleClearAll}
        onOpenExport={() => setExportOpen(true)}
        wallCount={walls.length}
        isLoadingPdf={isLoadingPdf}
        pdfPageInfo={pdfMeta}
        onChangePdfPage={handleChangePdfPage}
        totalMappedRooms={allFloorsMappedRooms.length}
        totalMappedAreaSqM={totalAllFloorsAreaSqM}
        syncMode={syncMode}
        onChangeSyncMode={setSyncMode}
        onSyncToInventory={handleSyncToInventory}
        onSkipToInventory={onSkipToInventory}
      />

      <FloorTabsBar
        floors={liveFloors}
        activeFloorId={activeFloorId}
        referenceFloorId={referenceFloor.id}
        onSelectFloor={handleSelectFloor}
        onSetReferenceFloor={handleSetReferenceFloor}
        onSyncAllToReference={handleSyncAllFloorsToReference}
        onAddFloor={handleAddFloor}
        onRenameFloor={handleRenameFloor}
        onDuplicateFloor={handleDuplicateFloor}
        onDeleteFloor={handleDeleteFloor}
        onOpenCopyElements={() => setCopyFloorOpen(true)}
        onOpenAlignGrid={() => setAlignGridOpen(true)}
      />

      <main
        ref={mainRef}
        className={`flex-1 flex min-h-0 overflow-hidden ${
          resizingPanel ? 'cursor-col-resize select-none' : ''
        }`}
      >
        <ToolRail
          activeTool={activeTool}
          onSelectTool={handleSelectTool}
          canUndo={past.length > 0}
          canRedo={future.length > 0}
          onUndo={handleUndo}
          onRedo={handleRedo}
          zoom={zoom}
          onZoomIn={() => setZoom((z) => Math.min(4, z * 1.2))}
          onZoomOut={() => setZoom((z) => Math.max(0.2, z / 1.2))}
          onResetView={() => setFitNonce((n) => n + 1)}
          wallLineWeights={wallLineWeights}
          onUpdateWallLineWeights={handleUpdateWallLineWeights}
          widthPx={toolRailWidth}
        />

        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize drawing tools panel"
          aria-valuemin={MIN_TOOL_RAIL_WIDTH}
          aria-valuemax={MAX_TOOL_RAIL_WIDTH}
          aria-valuenow={toolRailWidth}
          data-testid="resize-left-panel-handle"
          data-tooltip="Drag to resize Drawing Tools panel (double-click to reset)"
          onPointerDown={(e) => handleStartPanelResize('left', e)}
          onPointerMove={handleMovePanelResize}
          onPointerUp={handleEndPanelResize}
          onPointerCancel={handleEndPanelResize}
          onDoubleClick={() => setToolRailWidth(DEFAULT_TOOL_RAIL_WIDTH)}
          className={`group relative w-1.5 -ml-[3px] -mr-[3px] z-20 shrink-0 cursor-col-resize flex items-center justify-center transition-colors ${
            resizingPanel === 'left'
              ? 'bg-blue-500/20'
              : 'hover:bg-blue-500/15'
          }`}
        >
          <span
            className={`w-[2px] h-10 rounded-full transition-colors ${
              resizingPanel === 'left'
                ? 'bg-blue-600'
                : 'bg-slate-300/80 group-hover:bg-blue-500'
            }`}
          />
        </div>

        <div className="relative flex-1 flex min-w-0 min-h-0">
          <DraftingCanvas
            underlayImage={underlayImage}
            underlayWidth={underlaySize.width}
            underlayHeight={underlaySize.height}
            walls={walls}
            openings={openings}
            dimensions={dimensions}
            areaMeasurements={areaMeasurements}
            labels={labels}
            detectedRooms={detectedRooms}
            hoveredRoomId={hoveredRoomId}
            onHoverRoom={setHoveredRoomId}
            selectedRoomId={selectedRoomId}
            onSelectRoom={setSelectedRoomId}
            focusRoomNonce={focusRoomNonce}
            calibration={calibration}
            layers={layers}
            onUpdateLayers={(patch) => setLayers((prev) => ({ ...prev, ...patch }))}
            activeTool={activeTool}
            wallLineWeights={wallLineWeights}
            defaultDoorVariant={defaultDoorVariant}
            openingDefaults={openingDefaults}
            zoom={zoom}
            pan={pan}
            onChangeZoom={setZoom}
            onChangePan={setPan}
            selectedWallIds={selectedWallIds}
            selectedOpeningIds={selectedOpeningIds}
            selectedLabelId={selectedLabelId}
            selectedDimensionId={selectedDimensionId}
            selectedAreaId={selectedAreaId}
            activeWallPoint={activeWallPoint}
            onSelectGroup={handleSelectGroup}
            onToggleSelectWall={handleToggleSelectWall}
            onToggleSelectOpening={handleToggleSelectOpening}
            onSelectLabel={setSelectedLabelId}
            onSelectDimension={setSelectedDimensionId}
            onSelectArea={setSelectedAreaId}
            onSetActiveWallPoint={setActiveWallPoint}
            onAddWall={handleAddWall}
            onAddOpening={handleAddOpening}
            onAddDimension={handleAddDimension}
            onAddAreaMeasurement={handleAddAreaMeasurement}
            onMoveOpening={handleMoveOpening}
            onMoveWallEndpoint={handleMoveWallEndpoint}
            onMoveWallGroup={handleMoveWallGroup}
            onMoveDimensionEndpoint={handleMoveDimensionEndpoint}
            onMoveDimensionBody={handleMoveDimensionBody}
            onMoveAreaVertex={handleMoveAreaVertex}
            onMoveAreaBody={handleMoveAreaBody}
            onMoveLabel={handleMoveLabel}
            onAddManualLabel={handleAddManualLabel}
            onUpdateLabelText={handleUpdateLabelText}
            onCompleteCalibrationSpan={(pointA, pointB) =>
              setPendingCalibrationSpan({ pointA, pointB })
            }
            northAngleDeg={northAngleDeg}
            onChangeNorthAngle={handleChangeNorthAngle}
            roomHvacTags={roomHvacTags}
            partitionHvacSpans={partitionHvacSpans}
            structuralGrid={structuralGrid}
            onChangeStructuralGrid={handleChangeStructuralGrid}
            onQuickGenerateStructuralGrid={() =>
              handleAutoGenerateStructuralGrid(structuralGrid.defaultSpacingMeters || 3)
            }
            referenceOverlay={referenceOverlayProp}
            adjacentFloorGhosts={adjacentFloorGhosts}
            cutLineMode={cutLineMode}
            cutWallFilter={cutWallFilter}
            onChangeCutLineMode={setCutLineMode}
            onChangeCutWallFilter={setCutWallFilter}
            onCutWallSplit={handleCutWallSplit}
            onCutWallGap={handleCutWallGap}
            openingGroupCodeMap={openingGroupCodeMap}
            openingGroups={openingGroups}
            openingPresets={openingPresets}
            onApplyDimensionChoiceToOpenings={handleApplyDimensionChoiceToOpenings}
            clipboard={clipboard}
            pasteActive={pasteActive}
            onStartPaste={handleStartPaste}
            onCancelPaste={() => setPasteActive(false)}
            onClearClipboard={handleClearClipboard}
            onPasteOpeningAt={handlePasteOpeningAt}
            onPasteWallsAt={handlePasteWallsAt}
            fitNonce={fitNonce}
          />

          {notice && (
            <div
              role="status"
              aria-live="polite"
              className="absolute bottom-14 left-1/2 -translate-x-1/2 z-30 bg-slate-900 text-white text-xs font-medium px-3.5 py-2 rounded-md shadow-md whitespace-nowrap"
            >
              {notice}
            </div>
          )}
        </div>

        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize room schedule and properties panel"
          aria-valuemin={MIN_INSPECTOR_WIDTH}
          aria-valuemax={MAX_INSPECTOR_WIDTH}
          aria-valuenow={inspectorWidth}
          data-testid="resize-right-panel-handle"
          data-tooltip="Drag to resize Room Schedule & Inspector panel (double-click to reset)"
          onPointerDown={(e) => handleStartPanelResize('right', e)}
          onPointerMove={handleMovePanelResize}
          onPointerUp={handleEndPanelResize}
          onPointerCancel={handleEndPanelResize}
          onDoubleClick={() => setInspectorWidth(DEFAULT_INSPECTOR_WIDTH)}
          className={`group relative w-1.5 -ml-[3px] -mr-[3px] z-20 shrink-0 cursor-col-resize flex items-center justify-center transition-colors ${
            resizingPanel === 'right'
              ? 'bg-blue-500/20'
              : 'hover:bg-blue-500/15'
          }`}
        >
          <span
            className={`w-[2px] h-10 rounded-full transition-colors ${
              resizingPanel === 'right'
                ? 'bg-blue-600'
                : 'bg-slate-300/80 group-hover:bg-blue-500'
            }`}
          />
        </div>

        <InspectorPanel
          calibration={calibration}
          onChangeUnit={handleChangeUnit}
          onToggleCalibrationLock={() =>
            setCalibration((c) => ({ ...c, locked: !c.locked }))
          }
          onStartCalibrate={() => setActiveTool('calibrate')}
          labelMode={labelMode}
          onChangeLabelMode={handleChangeLabelMode}
          onSwitchToManualLabelTool={() => setActiveTool('label')}
          layers={layers}
          onUpdateLayers={(patch) => setLayers((prev) => ({ ...prev, ...patch }))}
          walls={walls}
          openings={openings}
          selectedWallIds={selectedWallIds}
          selectedOpeningIds={selectedOpeningIds}
          selectedWall={selectedWall}
          activeWallPoint={activeWallPoint}
          onSetActiveWallPoint={setActiveWallPoint}
          onPositionWallPoint={handleMoveWallEndpoint}
          onNudgeSelectedGroup={handleNudgeSelectedGroup}
          onBatchSetSelectedWallsKind={handleBatchSetSelectedWallsKind}
          onDeleteSelectedGroup={handleDeleteSelectedGroup}
          onClearSelection={clearAllSelections}
          onUpdateWall={handleUpdateWall}
          onResizeWallLength={handleResizeWallLength}
          onAlignWall={handleAlignWall}
          onSplitWall={handleSplitWall}
          onDeleteWall={handleDeleteWall}
          selectedOpening={selectedOpening}
          onUpdateOpening={handleUpdateOpening}
          onDeleteOpening={handleDeleteOpening}
          activeTool={activeTool}
          defaultDoorVariant={defaultDoorVariant}
          onChangeDefaultDoorVariant={handleChangeDefaultDoorVariant}
          openingDefaults={openingDefaults}
          onUpdateOpeningDefaults={handleUpdateOpeningDefaults}
          openingGroups={openingGroups}
          openingGroupCodeMap={openingGroupCodeMap}
          openingPresets={openingPresets}
          onAddOpeningPreset={handleAddOpeningPreset}
          onDeleteOpeningPreset={handleDeleteOpeningPreset}
          onPlaceOpeningPreset={handlePlaceOpeningPreset}
          onApplyOpeningPresetToSelection={handleApplyOpeningPresetToSelection}
          onAssignManualGroupToOpenings={handleAssignManualGroupToOpenings}
          onApplyDimensionChoiceToOpenings={handleApplyDimensionChoiceToOpenings}
          onSetOpeningGroupCode={handleSetOpeningGroupCode}
          onSelectOpeningGroup={handleSelectOpeningGroup}
          onCopyOpeningGroup={handleCopyOpeningGroup}
          onApplyOpeningSizeToGroup={handleApplyOpeningSizeToGroup}
          onCopySelection={handleCopySelection}
          clipboard={clipboard}
          onStartPaste={handleStartPaste}
          onClearClipboard={handleClearClipboard}
          selectedLabel={selectedLabel}
          onUpdateLabel={handleUpdateLabel}
          onDeleteLabel={handleDeleteLabel}
          selectedDimension={selectedDimension}
          dimensionsCount={dimensions.length}
          onUpdateDimension={handleUpdateDimension}
          onDeleteDimension={handleDeleteDimension}
          onCalibrateFromDimension={(dim) =>
            setPendingCalibrationSpan({ pointA: dim.start, pointB: dim.end })
          }
          detectedRooms={detectedRooms}
          selectedArea={selectedArea}
          areaMeasurementsCount={areaMeasurements.length}
          onUpdateAreaMeasurement={handleUpdateAreaMeasurement}
          onDeleteAreaMeasurement={handleDeleteAreaMeasurement}
          roomScheduleRows={roomScheduleRows}
          floorScheduleGroups={floorScheduleGroups}
          scheduleSummary={scheduleSummary}
          totalRoomAreaSqM={totalRoomAreaSqM}
          hoveredRoomId={hoveredRoomId}
          onHoverRoom={setHoveredRoomId}
          selectedRoomId={selectedRoomId}
          onSelectRoomRow={handleSelectRoomRow}
          northAngleDeg={northAngleDeg}
          onChangeNorthAngle={handleChangeNorthAngle}
          activeFloorName={activeFloor.name}
          floorCount={liveFloors.length}
          isReferenceFloor={activeFloor.id === referenceFloor.id}
          referenceFloorName={referenceFloor.name}
          referencePxPerMeter={referenceFloor.calibration.pxPerMeter}
          roomHvacTags={roomHvacTags}
          onSetRoomHvac={handleSetRoomHvac}
          onSetRoomHvacOnFloor={handleSetRoomHvacOnFloor}
          partitionHvacSpans={partitionHvacSpans}
          structuralGrid={structuralGrid}
          onAutoGenerateStructuralGrid={handleAutoGenerateStructuralGrid}
          onGenerateStructuralGridFromWalls={handleGenerateStructuralGridFromWalls}
          onAddGridLine={handleAddGridLine}
          onRemoveGridLine={handleRemoveGridLine}
          onFlipGridAxis={handleFlipGridAxis}
          onSetGridBaySpacing={handleSetGridBaySpacing}
          onSetGridUniformSpacing={handleSetGridUniformSpacing}
          onClearStructuralGrid={handleClearStructuralGrid}
          onOpenAlignGridModal={() => setAlignGridOpen(true)}
          onSetAsReferenceFloor={() => handleSetReferenceFloor(activeFloor.id)}
          onSyncAllFloorsToReference={handleSyncAllFloorsToReference}
          onSyncFromReferenceFloor={handleSyncActiveFloorFromReference}
          onJumpToRoomOnFloor={handleJumpToRoomOnFloor}
          onSyncToInventory={handleSyncToInventory}
          totalAllFloorsRooms={allFloorsMappedRooms.length}
          widthPx={inspectorWidth}
        />
      </main>

      <Suspense fallback={null}>
        {pendingCalibrationSpan && (
          <CalibrationModal
            pointA={pendingCalibrationSpan.pointA}
            pointB={pendingCalibrationSpan.pointB}
            currentUnit={calibration.unit}
            isAlreadyCalibrated={calibration.isCalibrated}
            existingWallCount={walls.length}
            existingDimensionCount={dimensions.length}
            defaultPreserveDimensions={calibration.locked}
            onConfirm={handleConfirmCalibration}
            onCancel={() => setPendingCalibrationSpan(null)}
          />
        )}

        {exportOpen && (
          <ExportModal
            hasUnderlay={Boolean(underlayImage)}
            hasStructuralGrid={hasStructuralGridLines(structuralGrid)}
            defaultIncludeStructuralGrid={layers.showStructuralGrid !== false && structuralGrid.enabled}
            wallCount={walls.length}
            openingCount={openings.length}
            labelCount={labels.length}
            onExportSvg={handleExportSvg}
            onExportPng={handleExportPng}
            onExportJpeg={handleExportJpeg}
            onExportPdf={handleExportPdf}
            onClose={() => setExportOpen(false)}
          />
        )}

        {copyFloorOpen && (
          <CopyFloorElementsModal
            floors={liveFloors}
            activeFloorId={activeFloorId}
            selectedWallCount={selectedWallIds.length}
            selectedOpeningCount={selectedOpeningIds.length}
            selectedWallIds={selectedWallIds}
            selectedOpeningIds={selectedOpeningIds}
            onCopy={handleCopyFloorElements}
            onClose={() => setCopyFloorOpen(false)}
          />
        )}

        {alignGridOpen && liveFloors.length >= 2 && (
          <AlignFloorGridModal
            floors={liveFloors}
            activeFloor={activeFloor}
            defaultReferenceFloorId={referenceFloor.id}
            onAutoGenerateGridForFloor={handleAutoGenerateGridForFloorId}
            onPreviewChange={setGridPreviewOverlay}
            onApply={handleApplyGridAlignment}
            onClose={() => {
              setAlignGridOpen(false);
              setGridPreviewOverlay(null);
            }}
          />
        )}
      </Suspense>

      <ButtonTooltipLayer />
    </div>
  );
}

export default PlaneTracerWorkspace;
