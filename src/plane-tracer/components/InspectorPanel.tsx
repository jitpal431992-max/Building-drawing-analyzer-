import React, { useEffect, useState } from 'react';
import {
  Anchor,
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Compass,
  Copy,
  Crosshair,
  Lock,
  Plus,
  RotateCcw,
  RotateCw,
  Ruler,
  Tag,
  Trash2,
  Unlock,
} from 'lucide-react';
import { getLightFloorAccent } from '../../utils/floorTheme';
import type {
  ActiveWallPoint,
  AreaMeasurement,
  CalibrationState,
  DetectedRoom,
  DoorVariant,
  LabelMode,
  LayerSettings,
  ManualDimension,
  OpeningDefaults,
  OpeningGroupSummary,
  OpeningKind,
  OpeningPreset,
  PartitionHvacSpan,
  PlanLabel,
  Point,
  RoomScheduleRow,
  ScheduleSummaryMetrics,
  StructuralGrid,
  ToolMode,
  UnitType,
  WallKind,
  WallLineWeights,
  WallOpening,
  WallSegment,
  WorkspaceClipboard,
} from '../types/floorplan';
import { StructuralGridPanel } from './StructuralGridPanel';
import {
  buildOpeningDimensionChoices,
  formatUnitDecimal,
  type OpeningDimensionChoice,
} from '../utils/wallOpsAndGroups';
import {
  COMPASS_DIRECTIONS,
  computeAreaMeasurementMetrics,
  computeDimensionMetrics,
  computeOpeningAreaSqM,
  computePlanCenter,
  distance,
  formatArea,
  formatDimension,
  getPartitionHvacBadgeLabel,
  getPartitionHvacPalette,
  getWallCompassDirection,
  metersToUnit,
  normalizeNorthAngle,
  pixelsToMeters,
  pointInPolygon,
  resolveRoomNameFromDrawing,
  unitToMeters,
} from '../utils/geometry';

export interface FloorRoomScheduleGroup {
  floorId: string;
  floorName: string;
  unit: UnitType;
  isActive: boolean;
  isReference: boolean;
  rows: RoomScheduleRow[];
  summary: ScheduleSummaryMetrics;
  totalAreaSqM: number;
}

interface InspectorPanelProps {
  calibration: CalibrationState;
  onChangeUnit: (unit: UnitType) => void;
  onToggleCalibrationLock: () => void;
  onStartCalibrate: () => void;
  labelMode: LabelMode;
  onChangeLabelMode: (mode: LabelMode) => void;
  onSwitchToManualLabelTool: () => void;
  layers: LayerSettings;
  onUpdateLayers: (patch: Partial<LayerSettings>) => void;
  walls: WallSegment[];
  openings: WallOpening[];
  selectedWallIds: string[];
  selectedOpeningIds: string[];
  selectedWall: WallSegment | null;
  activeWallPoint: ActiveWallPoint | null;
  onSetActiveWallPoint: (pt: ActiveWallPoint | null) => void;
  onPositionWallPoint: (
    wallId: string,
    endpoint: 'start' | 'end',
    targetPoint: Point,
    commit: boolean
  ) => void;
  onNudgeSelectedGroup: (dxMeters: number, dyMeters: number) => void;
  onBatchSetSelectedWallsKind: (kind: WallKind) => void;
  onDeleteSelectedGroup: () => void;
  onClearSelection: () => void;
  onUpdateWall: (id: string, patch: Partial<WallSegment>) => void;
  onResizeWallLength: (id: string, targetLengthInUnit: number) => void;
  onAlignWall: (id: string, axis: 'horizontal' | 'vertical') => void;
  onSplitWall: (id: string) => void;
  onDeleteWall: (id: string) => void;
  selectedOpening: WallOpening | null;
  onUpdateOpening: (id: string, patch: Partial<WallOpening>) => void;
  onDeleteOpening: (id: string) => void;
  activeTool: ToolMode;
  defaultDoorVariant: DoorVariant;
  onChangeDefaultDoorVariant: (variant: DoorVariant) => void;
  openingDefaults: OpeningDefaults;
  onUpdateOpeningDefaults: (patch: Partial<OpeningDefaults>) => void;
  openingGroups: OpeningGroupSummary[];
  openingGroupCodeMap: Map<string, string>;
  openingPresets: OpeningPreset[];
  onAddOpeningPreset: (preset: Omit<OpeningPreset, 'id'>) => void;
  onDeleteOpeningPreset: (presetId: string) => void;
  onPlaceOpeningPreset: (preset: OpeningPreset) => void;
  onApplyOpeningPresetToSelection: (preset: OpeningPreset) => void;
  onAssignManualGroupToOpenings: (openingIds: string[], code: string) => void;
  onApplyDimensionChoiceToOpenings: (
    openingIds: string[],
    choice: OpeningDimensionChoice
  ) => void;
  onSetOpeningGroupCode: (signature: string, code: string) => void;
  onSelectOpeningGroup: (openingIds: string[]) => void;
  onCopyOpeningGroup: (signature: string) => void;
  onApplyOpeningSizeToGroup: (opening: WallOpening) => void;
  onCopySelection: () => void;
  clipboard: WorkspaceClipboard | null;
  onStartPaste: () => void;
  onClearClipboard: () => void;
  selectedLabel: PlanLabel | null;
  onUpdateLabel: (id: string, patch: Partial<PlanLabel>) => void;
  onDeleteLabel: (id: string) => void;
  selectedDimension: ManualDimension | null;
  dimensionsCount: number;
  onUpdateDimension: (id: string, patch: Partial<ManualDimension>) => void;
  onDeleteDimension: (id: string) => void;
  onCalibrateFromDimension: (dim: ManualDimension) => void;
  detectedRooms: DetectedRoom[];
  selectedArea: AreaMeasurement | null;
  areaMeasurementsCount: number;
  onUpdateAreaMeasurement: (id: string, patch: Partial<AreaMeasurement>) => void;
  onDeleteAreaMeasurement: (id: string) => void;
  roomScheduleRows: RoomScheduleRow[];
  floorScheduleGroups?: FloorRoomScheduleGroup[];
  totalRoomAreaSqM: number;
  scheduleSummary: ScheduleSummaryMetrics;
  hoveredRoomId: string | null;
  onHoverRoom: (roomId: string | null) => void;
  selectedRoomId: string | null;
  onSelectRoomRow: (row: RoomScheduleRow) => void;
  northAngleDeg: number;
  onChangeNorthAngle: (deg: number) => void;
  activeFloorName: string;
  floorCount: number;
  isReferenceFloor: boolean;
  referenceFloorName: string;
  referencePxPerMeter: number;
  roomHvacTags: Record<string, boolean>;
  onSetRoomHvac: (roomId: string, value: boolean | undefined) => void;
  onSetRoomHvacOnFloor?: (
    floorId: string,
    roomId: string,
    value: boolean | undefined
  ) => void;
  partitionHvacSpans: PartitionHvacSpan[];
  structuralGrid: StructuralGrid;
  onAutoGenerateStructuralGrid: (spacingMeters: number) => void;
  onGenerateStructuralGridFromWalls: () => void;
  onAddGridLine: (axis: 'vertical' | 'horizontal') => void;
  onRemoveGridLine: (axis: 'vertical' | 'horizontal', lineId: string) => void;
  onFlipGridAxis: (axis: 'vertical' | 'horizontal') => void;
  onSetGridBaySpacing: (
    axis: 'vertical' | 'horizontal',
    bayIndex: number,
    spacingMeters: number
  ) => void;
  onSetGridUniformSpacing: (
    axis: 'vertical' | 'horizontal',
    spacingMeters: number
  ) => void;
  onClearStructuralGrid: () => void;
  onOpenAlignGridModal: () => void;
  onSetAsReferenceFloor: () => void;
  onSyncAllFloorsToReference: () => void;
  onSyncFromReferenceFloor: () => void;
  onJumpToRoomOnFloor: (floorId: string, roomId: string) => void;
  onSyncToInventory?: () => void;
  totalAllFloorsRooms?: number;
  widthPx?: number;
}

const UNITS: UnitType[] = ['m', 'cm', 'mm', 'ft'];

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  calibration,
  onChangeUnit,
  onToggleCalibrationLock,
  onStartCalibrate,
  labelMode,
  onChangeLabelMode,
  onSwitchToManualLabelTool,
  layers,
  onUpdateLayers,
  walls,
  openings,
  selectedWallIds,
  selectedOpeningIds,
  selectedWall,
  activeWallPoint,
  onSetActiveWallPoint,
  onPositionWallPoint,
  onNudgeSelectedGroup,
  onBatchSetSelectedWallsKind,
  onDeleteSelectedGroup,
  onClearSelection,
  onUpdateWall,
  onResizeWallLength,
  onAlignWall,
  onSplitWall,
  onDeleteWall,
  selectedOpening,
  onUpdateOpening,
  onDeleteOpening,
  activeTool,
  defaultDoorVariant,
  onChangeDefaultDoorVariant,
  openingDefaults,
  onUpdateOpeningDefaults,
  openingGroups,
  openingGroupCodeMap,
  openingPresets,
  onAddOpeningPreset,
  onDeleteOpeningPreset,
  onPlaceOpeningPreset,
  onApplyOpeningPresetToSelection,
  onAssignManualGroupToOpenings,
  onApplyDimensionChoiceToOpenings,
  onSetOpeningGroupCode,
  onSelectOpeningGroup,
  onCopyOpeningGroup,
  onApplyOpeningSizeToGroup,
  onCopySelection,
  clipboard,
  onStartPaste,
  onClearClipboard,
  selectedLabel,
  onUpdateLabel,
  onDeleteLabel,
  selectedDimension,
  dimensionsCount,
  onUpdateDimension,
  onDeleteDimension,
  onCalibrateFromDimension,
  detectedRooms,
  selectedArea,
  areaMeasurementsCount,
  onUpdateAreaMeasurement,
  onDeleteAreaMeasurement,
  roomScheduleRows,
  floorScheduleGroups,
  totalRoomAreaSqM,
  scheduleSummary,
  hoveredRoomId,
  onHoverRoom,
  selectedRoomId,
  onSelectRoomRow,
  northAngleDeg,
  onChangeNorthAngle,
  activeFloorName,
  floorCount,
  isReferenceFloor,
  referenceFloorName,
  referencePxPerMeter,
  roomHvacTags,
  onSetRoomHvac,
  onSetRoomHvacOnFloor,
  partitionHvacSpans,
  structuralGrid,
  onAutoGenerateStructuralGrid,
  onGenerateStructuralGridFromWalls,
  onAddGridLine,
  onRemoveGridLine,
  onFlipGridAxis,
  onSetGridBaySpacing,
  onSetGridUniformSpacing,
  onClearStructuralGrid,
  onOpenAlignGridModal,
  onSetAsReferenceFloor,
  onSyncAllFloorsToReference,
  onSyncFromReferenceFloor,
  onJumpToRoomOnFloor,
  onSyncToInventory,
  totalAllFloorsRooms = 0,
  widthPx = 468,
}) => {
  const formatUnitInput = (meters: number, unit: UnitType) =>
    formatUnitDecimal(meters, unit);

  const [lengthInput, setLengthInput] = useState('');
  const [openingWidthInput, setOpeningWidthInput] = useState('');
  const [openingHeightInput, setOpeningHeightInput] = useState('');
  const [openingSillInput, setOpeningSillInput] = useState('');
  const [defaultDoorWidthDraft, setDefaultDoorWidthDraft] = useState('');
  const [defaultDoorHeightDraft, setDefaultDoorHeightDraft] = useState('');
  const [defaultWindowWidthDraft, setDefaultWindowWidthDraft] = useState('');
  const [defaultWindowHeightDraft, setDefaultWindowHeightDraft] = useState('');
  const [defaultWindowSillDraft, setDefaultWindowSillDraft] = useState('');
  const [showNewPresetForm, setShowNewPresetForm] = useState(false);
  const [presetKind, setPresetKind] = useState<OpeningKind>('window');
  const [presetCodeDraft, setPresetCodeDraft] = useState('');
  const [presetWidthDraft, setPresetWidthDraft] = useState('1.2');
  const [presetHeightDraft, setPresetHeightDraft] = useState('1.2');
  const [presetSillDraft, setPresetSillDraft] = useState('0.9');
  const [presetDoorVariant, setPresetDoorVariant] = useState<DoorVariant>('single');
  const [manualGroupDraft, setManualGroupDraft] = useState('');
  const [pointXInput, setPointXInput] = useState('');
  const [pointYInput, setPointYInput] = useState('');
  const [compassDragging, setCompassDragging] = useState(false);
  const [expandedOtherFloorIds, setExpandedOtherFloorIds] = useState<Set<string>>(
    () => new Set()
  );
  const [activeFloorCollapsed, setActiveFloorCollapsed] = useState(false);
  const rowRefs = React.useRef<Record<string, HTMLTableRowElement | null>>({});

  useEffect(() => {
    setActiveFloorCollapsed(false);
    setExpandedOtherFloorIds(new Set());
  }, [activeFloorName]);

  useEffect(() => {
    if (!selectedRoomId) return;
    const el = rowRefs.current[selectedRoomId];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [selectedRoomId]);

  useEffect(() => {
    if (!selectedWall) {
      setLengthInput('');
      return;
    }
    const px = distance(selectedWall.start, selectedWall.end);
    const meters = pixelsToMeters(px, calibration.pxPerMeter);
    const val = metersToUnit(meters, calibration.unit);
    setLengthInput(
      calibration.unit === 'm'
        ? val.toFixed(2)
        : calibration.unit === 'ft'
        ? val.toFixed(2)
        : Math.round(val).toString()
    );
  }, [selectedWall, calibration.pxPerMeter, calibration.unit]);

  useEffect(() => {
    if (!selectedOpening) {
      setOpeningWidthInput('');
      setOpeningHeightInput('');
      setOpeningSillInput('');
      return;
    }
    setOpeningWidthInput(
      formatUnitInput(selectedOpening.widthMeters, calibration.unit)
    );
    const defHeight = selectedOpening.kind === 'door' ? 2.1 : 1.2;
    setOpeningHeightInput(
      formatUnitInput(selectedOpening.heightMeters ?? defHeight, calibration.unit)
    );
    setOpeningSillInput(
      formatUnitInput(selectedOpening.sillHeightMeters ?? 0.9, calibration.unit)
    );
    setManualGroupDraft(selectedOpening.manualGroupCode ?? '');
  }, [selectedOpening, calibration.unit]);

  useEffect(() => {
    setDefaultDoorWidthDraft(
      formatUnitInput(openingDefaults.doorWidthMeters, calibration.unit)
    );
    setDefaultDoorHeightDraft(
      formatUnitInput(openingDefaults.doorHeightMeters, calibration.unit)
    );
    setDefaultWindowWidthDraft(
      formatUnitInput(openingDefaults.windowWidthMeters, calibration.unit)
    );
    setDefaultWindowHeightDraft(
      formatUnitInput(openingDefaults.windowHeightMeters, calibration.unit)
    );
    setDefaultWindowSillDraft(
      formatUnitInput(openingDefaults.windowSillMeters, calibration.unit)
    );
  }, [openingDefaults, calibration.unit]);

  useEffect(() => {
    if (!selectedWall) {
      setPointXInput('');
      setPointYInput('');
      return;
    }
    const ep =
      activeWallPoint?.wallId === selectedWall.id
        ? activeWallPoint.endpoint
        : 'start';
    const pt = ep === 'start' ? selectedWall.start : selectedWall.end;
    const xm = metersToUnit(pixelsToMeters(pt.x, calibration.pxPerMeter), calibration.unit);
    const ym = metersToUnit(pixelsToMeters(pt.y, calibration.pxPerMeter), calibration.unit);
    const fmt = (v: number) =>
      calibration.unit === 'm' || calibration.unit === 'ft'
        ? v.toFixed(2)
        : Math.round(v).toString();
    setPointXInput(fmt(xm));
    setPointYInput(fmt(ym));
  }, [selectedWall, activeWallPoint, calibration.pxPerMeter, calibration.unit]);

  const outerWalls = walls.filter((w) => w.kind === 'outer');
  const innerWalls = walls.filter((w) => w.kind === 'inner');
  const doorsCount = openings.filter((o) => o.kind === 'door').length;
  const windowsCount = openings.filter((o) => o.kind === 'window').length;
  const outerLenPx = outerWalls.reduce((sum, w) => sum + distance(w.start, w.end), 0);
  const innerLenPx = innerWalls.reduce((sum, w) => sum + distance(w.start, w.end), 0);

  const handleApplyLength = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWall) return;
    const parsed = parseFloat(lengthInput);
    if (Number.isFinite(parsed) && parsed > 0) {
      onResizeWallLength(selectedWall.id, parsed);
    }
  };

  const handleApplyOpeningDimensions = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!selectedOpening) return;
    const patch: Partial<WallOpening> = {};
    const parsedW = parseFloat(openingWidthInput);
    if (Number.isFinite(parsedW) && parsedW > 0) {
      patch.widthMeters = Math.max(
        0.1,
        Math.min(12, Math.round(unitToMeters(parsedW, calibration.unit) * 1000) / 1000)
      );
    }
    const parsedH = parseFloat(openingHeightInput);
    if (Number.isFinite(parsedH) && parsedH > 0) {
      patch.heightMeters = Math.max(
        0.1,
        Math.min(6, Math.round(unitToMeters(parsedH, calibration.unit) * 1000) / 1000)
      );
    }
    if (selectedOpening.kind === 'window') {
      const parsedS = parseFloat(openingSillInput);
      if (Number.isFinite(parsedS) && parsedS >= 0) {
        patch.sillHeightMeters = Math.max(
          0,
          Math.min(4, Math.round(unitToMeters(parsedS, calibration.unit) * 1000) / 1000)
        );
      }
    }
    if (Object.keys(patch).length > 0) {
      onUpdateOpening(selectedOpening.id, patch);
    }
  };

  const windowGroups = openingGroups.filter((g) => g.kind === 'window');
  const doorGroups = openingGroups.filter((g) => g.kind === 'door');
  const windowPresets = openingPresets.filter((p) => p.kind === 'window');
  const doorPresets = openingPresets.filter((p) => p.kind === 'door');

  const windowGroupCodes = Array.from(
    new Set([...windowPresets.map((p) => p.code), ...windowGroups.map((g) => g.code)])
  );
  const doorGroupCodes = Array.from(
    new Set([...doorPresets.map((p) => p.code), ...doorGroups.map((g) => g.code)])
  );
  const allExistingGroupCodes = Array.from(new Set([...windowGroupCodes, ...doorGroupCodes]));

  const openNewPresetFormFor = (kind: OpeningKind) => {
    setPresetKind(kind);
    const defaultW = kind === 'door' ? openingDefaults.doorWidthMeters : openingDefaults.windowWidthMeters;
    const defaultH = kind === 'door' ? openingDefaults.doorHeightMeters : openingDefaults.windowHeightMeters;
    const defaultS = openingDefaults.windowSillMeters;
    setPresetCodeDraft(kind === 'door' ? `D-${openingPresets.filter((p) => p.kind === 'door').length + 1}` : `W-${openingPresets.filter((p) => p.kind === 'window').length + 1}`);
    setPresetWidthDraft(formatUnitDecimal(defaultW, calibration.unit));
    setPresetHeightDraft(formatUnitDecimal(defaultH, calibration.unit));
    setPresetSillDraft(formatUnitDecimal(defaultS, calibration.unit));
    setPresetDoorVariant(defaultDoorVariant);
    setShowNewPresetForm(true);
  };

  const handleSaveNewPreset = (e: React.FormEvent) => {
    e.preventDefault();
    const w = parseFloat(presetWidthDraft);
    const h = parseFloat(presetHeightDraft);
    const s = parseFloat(presetSillDraft);
    const code = presetCodeDraft.trim();
    if (!code || !Number.isFinite(w) || w <= 0 || !Number.isFinite(h) || h <= 0) return;
    onAddOpeningPreset({
      code,
      kind: presetKind,
      widthMeters: unitToMeters(w, calibration.unit),
      heightMeters: unitToMeters(h, calibration.unit),
      sillHeightMeters:
        presetKind === 'window' && Number.isFinite(s) && s >= 0
          ? unitToMeters(s, calibration.unit)
          : 0,
      doorVariant: presetKind === 'door' ? presetDoorVariant : undefined,
    });
    setShowNewPresetForm(false);
  };

  const updateNorthFromDialEvent = (
    e: React.PointerEvent<SVGSVGElement> | React.MouseEvent<SVGSVGElement>,
    snapStep = 5
  ) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    if (Math.hypot(dx, dy) < 4) return;
    const rawDeg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
    const step = e.shiftKey ? 1 : snapStep;
    const snapped = normalizeNorthAngle(Math.round(rawDeg / step) * step);
    onChangeNorthAngle(snapped);
  };

  const normalizedNorth = normalizeNorthAngle(northAngleDeg);

  const hvacYesCount = roomScheduleRows.filter((r) => r.hvac === true).length;
  const hvacNoCount = roomScheduleRows.filter((r) => r.hvac === false).length;
  const hvacUntaggedCount = roomScheduleRows.filter((r) => r.hvac === undefined).length;
  const roomNameMap = new Map(roomScheduleRows.map((r) => [r.room.id, r.label]));

  const effectiveFloorGroups: FloorRoomScheduleGroup[] =
    floorScheduleGroups && floorScheduleGroups.length > 0
      ? floorScheduleGroups
      : [
          {
            floorId: 'active-floor',
            floorName: activeFloorName,
            unit: calibration.unit,
            isActive: true,
            isReference: isReferenceFloor,
            rows: roomScheduleRows,
            summary: scheduleSummary,
            totalAreaSqM: totalRoomAreaSqM,
          },
        ];

  const allFloorsTotalRooms = effectiveFloorGroups.reduce(
    (sum, g) => sum + g.rows.length,
    0
  );
  const allFloorsTotalAreaSqM = effectiveFloorGroups.reduce(
    (sum, g) => sum + g.totalAreaSqM,
    0
  );
  const allFloorsOuterWallAreaSqM = effectiveFloorGroups.reduce(
    (sum, g) => sum + g.summary.outerWallAreaSqM,
    0
  );
  const allFloorsWindowCount = effectiveFloorGroups.reduce(
    (sum, g) => sum + g.summary.windowCount,
    0
  );
  const allFloorsWindowAreaSqM = effectiveFloorGroups.reduce(
    (sum, g) => sum + g.summary.windowAreaSqM,
    0
  );
  const allFloorsDoorCount = effectiveFloorGroups.reduce(
    (sum, g) => sum + g.summary.doorCount,
    0
  );
  const allFloorsDoorAreaSqM = effectiveFloorGroups.reduce(
    (sum, g) => sum + g.summary.doorAreaSqM,
    0
  );
  const allFloorsHvacYes = effectiveFloorGroups.reduce(
    (sum, g) => sum + g.rows.filter((r) => r.hvac === true).length,
    0
  );
  const allFloorsHvacNo = effectiveFloorGroups.reduce(
    (sum, g) => sum + g.rows.filter((r) => r.hvac === false).length,
    0
  );
  const allFloorsHvacUntagged = effectiveFloorGroups.reduce(
    (sum, g) => sum + g.rows.filter((r) => r.hvac === undefined).length,
    0
  );

  const toggleFloorGroup = (group: FloorRoomScheduleGroup) => {
    if (group.isActive) {
      setActiveFloorCollapsed((prev) => !prev);
      return;
    }
    setExpandedOtherFloorIds((prev) => {
      const next = new Set(prev);
      if (next.has(group.floorId)) {
        next.delete(group.floorId);
      } else {
        next.add(group.floorId);
      }
      return next;
    });
  };

  return (
    <aside
      aria-label="Properties and calibration inspector"
      data-testid="inspector-panel"
      style={{ width: `${widthPx}px` }}
      className="bg-white border-l border-slate-200 flex flex-col min-h-0 shrink-0 overflow-y-auto divide-y divide-slate-200"
    >
      {/* 1. Persistent Real-Time Room Schedule & Direction-Wise Envelope Breakdown */}
      <section className="p-4 space-y-3" aria-label="Room schedule">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-xs font-semibold text-slate-900">
              Room Schedule {effectiveFloorGroups.length > 1 ? `· ${effectiveFloorGroups.length} Floors` : `· ${activeFloorName}`}
            </h2>
            <p className="text-[11px] text-slate-500">
              Active floor expanded · other floors collapsible
            </p>
          </div>
          <div className="flex flex-col items-end gap-1 shrink-0">
            <span
              data-testid="total-room-area"
              className="text-xs font-mono tabular-nums font-semibold text-blue-700 whitespace-nowrap"
            >
              Total {formatArea(allFloorsTotalAreaSqM, calibration.unit)}
            </span>
            {effectiveFloorGroups.length > 1 && (
              <span className="text-[10px] font-mono tabular-nums text-slate-500 whitespace-nowrap">
                {activeFloorName}: {formatArea(totalRoomAreaSqM, calibration.unit)}
              </span>
            )}
            {onSyncToInventory && (totalAllFloorsRooms > 0 || allFloorsTotalRooms > 0) && (
              <button
                type="button"
                onClick={onSyncToInventory}
                data-tooltip="Update the Inventory section with every room label and calculated area across all floors"
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>Sync to Inventory ({totalAllFloorsRooms || allFloorsTotalRooms})</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {/* Manual Adjustable Direction Compass */}
        <div
          data-testid="compass-control"
          className="rounded-md border border-slate-200 bg-slate-50/70 p-2.5 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5 text-slate-700 shrink-0" />
              <span className="text-xs font-medium text-slate-900">
                Compass North
              </span>
              <span
                data-testid="compass-angle-readout"
                className="text-[11px] font-mono tabular-nums text-slate-600"
              >
                {Math.round(normalizedNorth)}°
              </span>
            </div>
            <button
              type="button"
              onClick={() => onChangeNorthAngle(0)}
              data-testid="compass-reset-btn"
              data-tooltip="Reset compass North back to 0° (top of drawing sheet)"
              className="text-[11px] font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Reset 0°
            </button>
          </div>

          <div className="flex items-center gap-2.5">
            <svg
              viewBox="0 0 64 64"
              data-testid="compass-dial-svg"
              role="slider"
              aria-label="Manual compass North angle dial"
              aria-valuemin={0}
              aria-valuemax={359}
              aria-valuenow={Math.round(normalizedNorth)}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                setCompassDragging(true);
                updateNorthFromDialEvent(e);
              }}
              onPointerMove={(e) => {
                if (compassDragging) updateNorthFromDialEvent(e);
              }}
              onPointerUp={(e) => {
                if (compassDragging) {
                  setCompassDragging(false);
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
              }}
              className="w-14 h-14 shrink-0 cursor-pointer select-none"
            >
              <circle cx="32" cy="32" r="28" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.25" />
              <line x1="32" y1="6" x2="32" y2="10" stroke="#94A3B8" strokeWidth="1.2" />
              <line x1="58" y1="32" x2="54" y2="32" stroke="#94A3B8" strokeWidth="1.2" />
              <line x1="32" y1="58" x2="32" y2="54" stroke="#94A3B8" strokeWidth="1.2" />
              <line x1="6" y1="32" x2="10" y2="32" stroke="#94A3B8" strokeWidth="1.2" />
              <g transform={`translate(32, 32) rotate(${normalizedNorth})`}>
                <polygon points="0,-22 -4.5,0 0,-3 4.5,0" fill="#DC2626" />
                <polygon points="0,20 -4,0 0,3 4,0" fill="#94A3B8" />
                <circle cx="0" cy="0" r="2.5" fill="#0F172A" />
                <text
                  x="0"
                  y="-12"
                  textAnchor="middle"
                  fontSize="7.5"
                  fontWeight="700"
                  fill="#0F172A"
                  fontFamily="JetBrains Mono, monospace"
                >
                  N
                </text>
              </g>
            </svg>

            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onChangeNorthAngle(normalizedNorth - 15)}
                  data-testid="compass-ccw-btn"
                  data-tooltip="Rotate compass North 15° counter-clockwise"
                  className="px-2 py-1 text-[11px] font-mono font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  -15°
                </button>
                <input
                  type="number"
                  min={0}
                  max={359}
                  step={1}
                  aria-label="Compass North angle in degrees"
                  data-testid="compass-angle-input"
                  value={Math.round(normalizedNorth)}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v)) {
                      onChangeNorthAngle(v);
                    }
                  }}
                  className="w-full min-w-0 px-2 py-1 text-xs text-center font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <button
                  type="button"
                  onClick={() => onChangeNorthAngle(normalizedNorth + 15)}
                  data-testid="compass-cw-btn"
                  data-tooltip="Rotate compass North 15° clockwise"
                  className="px-2 py-1 text-[11px] font-mono font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  +15°
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    { label: 'Top N', deg: 0 },
                    { label: 'Right N', deg: 90 },
                    { label: 'Btm N', deg: 180 },
                    { label: 'Left N', deg: 270 },
                  ] as const
                ).map((preset) => {
                  const active = Math.abs(normalizedNorth - preset.deg) < 0.5;
                  return (
                    <button
                      key={preset.deg}
                      type="button"
                      onClick={() => onChangeNorthAngle(preset.deg)}
                      aria-pressed={active}
                      data-tooltip={`Set sheet ${preset.label.replace(' N', '')} edge as Compass North (${preset.deg}°)`}
                      className={`py-1 text-[10px] font-mono font-medium rounded border whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Room-Wise Schedule Table */}
        <div
          data-testid="room-schedule-table"
          className="border border-slate-200 rounded-md overflow-hidden"
        >
          <table className="w-full text-[11px] border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th scope="col" className="text-left font-medium px-2 py-1.5">
                  Room
                </th>
                <th scope="col" className="text-right font-medium px-1.5 py-1.5 whitespace-nowrap">
                  Carpet
                </th>
                <th scope="col" className="text-right font-medium px-1.5 py-1.5 whitespace-nowrap">
                  Outer Wall
                </th>
                <th scope="col" className="text-right font-medium px-1.5 py-1.5 whitespace-nowrap">
                  Windows
                </th>
                <th scope="col" className="text-right font-medium px-1.5 py-1.5 whitespace-nowrap">
                  Doors
                </th>
                <th scope="col" className="text-center font-medium px-1.5 py-1.5 whitespace-nowrap">
                  HVAC
                </th>
              </tr>
            </thead>
            {effectiveFloorGroups.map((group) => {
              const accent = getLightFloorAccent(group.floorName);
              const isExpanded = group.isActive
                ? !activeFloorCollapsed
                : expandedOtherFloorIds.has(group.floorId);
              const grpHvacYes = group.rows.filter((r) => r.hvac === true).length;
              const grpHvacNo = group.rows.filter((r) => r.hvac === false).length;
              const grpHvacUntagged = group.rows.filter(
                (r) => r.hvac === undefined
              ).length;

              return (
                <tbody
                  key={group.floorId}
                  data-testid={`room-schedule-floor-group-${group.floorId}`}
                  className="divide-y divide-slate-100"
                >
                  {/* Floor-Wise Colored Group Header */}
                  <tr
                    className={`border-t border-b transition-colors ${accent.banner}`}
                  >
                    <td colSpan={6} className="p-0">
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        data-testid={`room-schedule-floor-toggle-${group.floorId}`}
                        onClick={() => toggleFloorGroup(group)}
                        className="w-full px-2 py-1.5 flex items-center justify-between gap-2 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          {isExpanded ? (
                            <ChevronDown
                              className={`w-3.5 h-3.5 shrink-0 ${accent.bannerMeta}`}
                            />
                          ) : (
                            <ChevronRight
                              className={`w-3.5 h-3.5 shrink-0 ${accent.bannerMeta}`}
                            />
                          )}
                          <span
                            aria-hidden="true"
                            className={`w-2.5 h-2.5 rounded-full shrink-0 ${accent.swatch}`}
                          />
                          <span
                            className={`text-[11px] font-semibold truncate ${accent.bannerText}`}
                          >
                            {group.floorName}
                          </span>
                          {group.isReference && (
                            <Anchor
                              className="w-3 h-3 text-blue-700 shrink-0"
                              aria-label="Reference floor"
                            />
                          )}
                          {group.isActive && (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wide shrink-0 ${accent.activeBadge}`}
                            >
                              Active
                            </span>
                          )}
                        </div>
                        <div
                          className={`flex items-center gap-2 text-[10px] font-mono tabular-nums shrink-0 whitespace-nowrap ${accent.bannerMeta}`}
                        >
                          <span>
                            {group.rows.length}{' '}
                            {group.rows.length === 1 ? 'rm' : 'rms'}
                          </span>
                          <span className={`font-semibold ${accent.bannerText}`}>
                            {formatArea(group.totalAreaSqM, group.unit)}
                          </span>
                        </div>
                      </button>
                    </td>
                  </tr>

                  {isExpanded && group.rows.length === 0 && (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-2.5 py-3 text-center text-slate-500 leading-relaxed"
                      >
                        {group.isActive
                          ? 'Connect walls into closed rooms or use Measure Area (A) to populate this floor.'
                          : `No rooms detected on ${group.floorName} yet.`}
                      </td>
                    </tr>
                  )}

                  {isExpanded &&
                    group.rows.map((row) => {
                      const isHovered =
                        group.isActive && hoveredRoomId === row.room.id;
                      const isSelected =
                        group.isActive && selectedRoomId === row.room.id;
                      const outerDirs = COMPASS_DIRECTIONS.filter(
                        (d) => (row.outerWallAreaByDir?.[d] ?? 0) > 0
                      );
                      const winDirs = COMPASS_DIRECTIONS.filter(
                        (d) => (row.windowSummary?.countByDir?.[d] ?? 0) > 0
                      );
                      return (
                        <tr
                          key={`${group.floorId}-${row.room.id}`}
                          ref={(node) => {
                            if (group.isActive) {
                              rowRefs.current[row.room.id] = node;
                            }
                          }}
                          data-testid={`room-schedule-row-${row.room.id}`}
                          data-measured={row.isMeasuredOverride ? 'true' : 'false'}
                          data-hovered={isHovered ? 'true' : 'false'}
                          data-selected={isSelected ? 'true' : 'false'}
                          data-hvac={
                            row.hvac === true
                              ? 'yes'
                              : row.hvac === false
                              ? 'no'
                              : 'untagged'
                          }
                          onMouseEnter={() => {
                            if (group.isActive) onHoverRoom(row.room.id);
                          }}
                          onMouseLeave={() => {
                            if (group.isActive) onHoverRoom(null);
                          }}
                          onClick={() => {
                            if (group.isActive) {
                              onSelectRoomRow(row);
                            } else {
                              onJumpToRoomOnFloor(group.floorId, row.room.id);
                            }
                          }}
                          title={
                            group.isActive
                              ? undefined
                              : `Switch to ${group.floorName} and focus ${row.label}`
                          }
                          className={`transition-colors cursor-pointer align-top ${
                            isSelected
                              ? 'bg-blue-100/95 text-blue-950 shadow-[inset_3px_0_0_#2563EB]'
                              : isHovered
                              ? 'bg-blue-50/80 text-blue-950'
                              : 'hover:bg-slate-50'
                          }`}
                        >
                          <td
                            className={`px-2 py-2 font-medium min-w-[100px] ${
                              isSelected || isHovered
                                ? 'text-blue-900'
                                : 'text-slate-900'
                            }`}
                          >
                            <span className="flex items-center gap-1 min-w-0">
                              {isSelected && (
                                <Crosshair className="w-3 h-3 text-blue-600 shrink-0" />
                              )}
                              <span className="block truncate">{row.label}</span>
                            </span>
                            <span className="block text-[10px] font-mono tabular-nums font-normal text-slate-500 whitespace-nowrap">
                              {row.dimensionsFormatted}
                            </span>
                            {row.gridAddress && (
                              <span
                                data-testid={`room-grid-address-${row.room.id}`}
                                className="block text-[10px] font-mono tabular-nums font-semibold text-blue-700 whitespace-nowrap"
                              >
                                Grid {row.gridAddress}
                              </span>
                            )}
                            {row.innerWallAreaSqM && row.innerWallAreaSqM > 0 ? (
                              <span className="block text-[10px] font-mono tabular-nums font-normal text-slate-400 whitespace-nowrap">
                                Inner {formatArea(row.innerWallAreaSqM, group.unit)}
                              </span>
                            ) : null}
                            {((row.aboveRooms && row.aboveRooms.length > 0) ||
                              (row.belowRooms && row.belowRooms.length > 0)) && (
                              <div
                                data-testid={`room-cross-floor-links-${row.room.id}`}
                                className="mt-1 space-y-0.5"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {row.aboveRooms?.map((link) => {
                                  const hvacText =
                                    link.hvac === true
                                      ? 'HVAC Yes'
                                      : link.hvac === false
                                      ? 'No HVAC'
                                      : 'Untagged';
                                  const meta = [
                                    link.gridAddress ? `Grid ${link.gridAddress}` : '',
                                    hvacText,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ');
                                  return (
                                    <button
                                      key={`above-${link.floorId}-${link.roomId}`}
                                      type="button"
                                      data-testid={`room-link-above-${row.room.id}-${link.roomId}`}
                                      onClick={() =>
                                        onJumpToRoomOnFloor(link.floorId, link.roomId)
                                      }
                                      data-tooltip={`Jump to ${link.roomLabel} on ${link.floorName} above (${meta})`}
                                      className="block w-full text-left text-[10px] font-mono text-indigo-700 hover:text-indigo-950 hover:underline leading-tight cursor-pointer"
                                    >
                                      <span className="flex items-center gap-1 min-w-0">
                                        <span className="shrink-0">↑</span>
                                        <span className="truncate font-medium">
                                          {link.roomLabel} ({link.floorName})
                                        </span>
                                      </span>
                                      <span className="block pl-3 text-[9.5px] text-slate-600 truncate tabular-nums">
                                        {meta}
                                      </span>
                                    </button>
                                  );
                                })}
                                {row.belowRooms?.map((link) => {
                                  const hvacText =
                                    link.hvac === true
                                      ? 'HVAC Yes'
                                      : link.hvac === false
                                      ? 'No HVAC'
                                      : 'Untagged';
                                  const meta = [
                                    link.gridAddress ? `Grid ${link.gridAddress}` : '',
                                    hvacText,
                                  ]
                                    .filter(Boolean)
                                    .join(' · ');
                                  return (
                                    <button
                                      key={`below-${link.floorId}-${link.roomId}`}
                                      type="button"
                                      data-testid={`room-link-below-${row.room.id}-${link.roomId}`}
                                      onClick={() =>
                                        onJumpToRoomOnFloor(link.floorId, link.roomId)
                                      }
                                      data-tooltip={`Jump to ${link.roomLabel} on ${link.floorName} below (${meta})`}
                                      className="block w-full text-left text-[10px] font-mono text-teal-700 hover:text-teal-950 hover:underline leading-tight cursor-pointer"
                                    >
                                      <span className="flex items-center gap-1 min-w-0">
                                        <span className="shrink-0">↓</span>
                                        <span className="truncate font-medium">
                                          {link.roomLabel} ({link.floorName})
                                        </span>
                                      </span>
                                      <span className="block pl-3 text-[9.5px] text-slate-600 truncate tabular-nums">
                                        {meta}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                            {row.hvac !== undefined &&
                              row.hvacNeighbors &&
                              row.hvacNeighbors.length > 0 && (
                                <div
                                  data-testid={`room-hvac-neighbors-${row.room.id}`}
                                  className="mt-1 space-y-0.5"
                                >
                                  {row.hvacNeighbors.map((n, idx) => {
                                    const colorClass =
                                      n.neighborHvac === true
                                        ? 'text-emerald-700'
                                        : n.neighborHvac === false
                                        ? 'text-amber-700'
                                        : n.neighborRoomId
                                        ? 'text-rose-700'
                                        : 'text-slate-500';
                                    const statusLabel = n.neighborRoomId
                                      ? n.neighborHvac === true
                                        ? 'HVAC Yes'
                                        : n.neighborHvac === false
                                        ? 'No HVAC'
                                        : 'Untagged'
                                      : 'Open';
                                    return (
                                      <span
                                        key={`${n.wallId}-${n.neighborRoomId ?? idx}`}
                                        className={`block text-[10px] font-mono font-medium leading-tight ${colorClass}`}
                                      >
                                        ⇄ {n.neighborLabel}:{' '}
                                        <span className="whitespace-nowrap">
                                          {statusLabel}
                                        </span>
                                      </span>
                                    );
                                  })}
                                </div>
                              )}
                            {row.isMeasuredOverride && (
                              <span className="block text-[10px] font-normal text-violet-700">
                                Measured
                              </span>
                            )}
                          </td>
                          <td
                            className={`px-1.5 py-2 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                              isHovered ? 'text-blue-950' : 'text-slate-900'
                            }`}
                          >
                            {row.areaFormatted}
                          </td>
                          <td className="px-1.5 py-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {outerDirs.length > 0 ? (
                              <div className="space-y-0.5">
                                {outerDirs.map((d) => (
                                  <div key={d}>
                                    <span className="font-semibold text-slate-900">
                                      {d}
                                    </span>{' '}
                                    <span>
                                      {formatArea(
                                        row.outerWallAreaByDir![d]!,
                                        group.unit
                                      )}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="px-1.5 py-2 text-right font-mono tabular-nums text-sky-800 whitespace-nowrap">
                            {winDirs.length > 0 ? (
                              <div className="space-y-0.5">
                                {winDirs.map((d) => (
                                  <div key={d}>
                                    <span className="font-semibold">{d}</span>{' '}
                                    <span>
                                      {row.windowSummary!.countByDir![d]}·
                                      {formatArea(
                                        row.windowSummary!.areaByDir?.[d] ?? 0,
                                        group.unit
                                      )}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="px-1.5 py-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {row.doorSummary && row.doorSummary.count > 0 ? (
                              <div>
                                <span className="font-semibold text-slate-900">
                                  {row.doorSummary.count}
                                </span>
                                <span className="block text-[10px] text-slate-500">
                                  {formatArea(
                                    row.doorSummary.areaMetersSq,
                                    group.unit
                                  )}
                                </span>
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td
                            className="px-1.5 py-2 text-center whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex rounded border border-slate-200 overflow-hidden bg-white">
                              <button
                                type="button"
                                data-testid={`room-hvac-yes-${row.room.id}`}
                                aria-pressed={row.hvac === true}
                                onClick={() => {
                                  const next =
                                    row.hvac === true ? undefined : true;
                                  if (onSetRoomHvacOnFloor) {
                                    onSetRoomHvacOnFloor(
                                      group.floorId,
                                      row.room.id,
                                      next
                                    );
                                  } else {
                                    onSetRoomHvac(row.room.id, next);
                                  }
                                }}
                                data-tooltip={`Mark ${row.label} as HVAC conditioned (Yes)`}
                                className={`px-1.5 py-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                                  row.hvac === true
                                    ? 'bg-emerald-600 text-white'
                                    : 'text-slate-600 hover:bg-emerald-50 hover:text-emerald-800'
                                }`}
                              >
                                Yes
                              </button>
                              <button
                                type="button"
                                data-testid={`room-hvac-no-${row.room.id}`}
                                aria-pressed={row.hvac === false}
                                onClick={() => {
                                  const next =
                                    row.hvac === false ? undefined : false;
                                  if (onSetRoomHvacOnFloor) {
                                    onSetRoomHvacOnFloor(
                                      group.floorId,
                                      row.room.id,
                                      next
                                    );
                                  } else {
                                    onSetRoomHvac(row.room.id, next);
                                  }
                                }}
                                data-tooltip={`Mark ${row.label} as non-HVAC (No)`}
                                className={`px-1.5 py-0.5 text-[10px] font-semibold border-l border-slate-200 transition-colors cursor-pointer ${
                                  row.hvac === false
                                    ? 'bg-amber-600 text-white'
                                    : 'text-slate-600 hover:bg-amber-50 hover:text-amber-800'
                                }`}
                              >
                                No
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}

                  {/* Floor Subtotal Row (when expanded & multi-floor) */}
                  {isExpanded &&
                    effectiveFloorGroups.length > 1 &&
                    group.rows.length > 0 && (
                      <tr className={`border-t font-semibold ${accent.subtotal}`}>
                        <td className="px-2 py-1 text-[10px]">
                          Subtotal ({group.rows.length})
                        </td>
                        <td className="px-1.5 py-1 text-right font-mono tabular-nums text-[10px] whitespace-nowrap">
                          {formatArea(group.totalAreaSqM, group.unit)}
                        </td>
                        <td className="px-1.5 py-1 text-right font-mono tabular-nums text-[10px] whitespace-nowrap opacity-85">
                          {formatArea(group.summary.outerWallAreaSqM, group.unit)}
                        </td>
                        <td className="px-1.5 py-1 text-right font-mono tabular-nums text-[10px] whitespace-nowrap opacity-85">
                          {group.summary.windowCount > 0
                            ? `${group.summary.windowCount}·${formatArea(
                                group.summary.windowAreaSqM,
                                group.unit
                              )}`
                            : '—'}
                        </td>
                        <td className="px-1.5 py-1 text-right font-mono tabular-nums text-[10px] whitespace-nowrap opacity-85">
                          {group.summary.doorCount > 0
                            ? `${group.summary.doorCount}·${formatArea(
                                group.summary.doorAreaSqM,
                                group.unit
                              )}`
                            : '—'}
                        </td>
                        <td className="px-1.5 py-1 text-center font-mono tabular-nums text-[10px] whitespace-nowrap opacity-85">
                          {grpHvacYes > 0 || grpHvacNo > 0
                            ? `${grpHvacYes}Y · ${grpHvacNo}N`
                            : grpHvacUntagged > 0
                            ? 'Untagged'
                            : '—'}
                        </td>
                      </tr>
                    )}
                </tbody>
              );
            })}
            <tfoot>
              <tr className="bg-slate-50 border-t border-slate-300 font-semibold text-slate-900">
                <td className="px-2 py-1.5">
                  {effectiveFloorGroups.length > 1 ? 'All Floors' : 'Rooms'} (
                  {allFloorsTotalRooms})
                </td>
                <td className="px-1.5 py-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                  {formatArea(allFloorsTotalAreaSqM, calibration.unit)}
                </td>
                <td className="px-1.5 py-1.5 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                  {formatArea(allFloorsOuterWallAreaSqM, calibration.unit)}
                </td>
                <td className="px-1.5 py-1.5 text-right font-mono tabular-nums text-sky-800 whitespace-nowrap">
                  {allFloorsWindowCount > 0
                    ? `${allFloorsWindowCount}·${formatArea(
                        allFloorsWindowAreaSqM,
                        calibration.unit
                      )}`
                    : '—'}
                </td>
                <td className="px-1.5 py-1.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                  {allFloorsDoorCount > 0
                    ? `${allFloorsDoorCount}·${formatArea(
                        allFloorsDoorAreaSqM,
                        calibration.unit
                      )}`
                    : '—'}
                </td>
                <td
                  data-testid="room-schedule-hvac-summary"
                  className="px-1.5 py-1.5 text-center font-mono tabular-nums text-[10px] text-slate-600 whitespace-nowrap"
                >
                  {allFloorsHvacYes > 0 || allFloorsHvacNo > 0
                    ? `${allFloorsHvacYes}Y · ${allFloorsHvacNo}N`
                    : allFloorsHvacUntagged > 0
                    ? 'Untagged'
                    : '—'}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Separated Direction-Wise Window & Outer Wall Breakdown */}
        <div
          data-testid="direction-schedule-table"
          className="border border-slate-200 rounded-md overflow-hidden bg-slate-50/60"
        >
          <table className="w-full text-[11px] border-collapse">
            <thead>
              <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-600">
                <th scope="col" className="text-left font-medium px-2.5 py-1.5">
                  Direction
                </th>
                <th scope="col" className="text-right font-medium px-2 py-1.5 whitespace-nowrap">
                  Outer Wall Area
                </th>
                <th scope="col" className="text-right font-medium px-2 py-1.5 whitespace-nowrap">
                  Windows
                </th>
                <th scope="col" className="text-right font-medium px-2.5 py-1.5 whitespace-nowrap">
                  Window Area
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 bg-white">
              {scheduleSummary.directionBreakdown.length === 0 ? (
                <tr>
                  <td
                    colSpan={4}
                    className="px-2.5 py-2.5 text-center text-slate-500"
                  >
                    No outer walls or windows placed yet.
                  </td>
                </tr>
              ) : (
                scheduleSummary.directionBreakdown.map((entry) => (
                  <tr
                    key={entry.direction}
                    data-testid={`direction-row-${entry.direction}`}
                  >
                    <td className="px-2.5 py-1.5 font-mono font-semibold text-slate-900">
                      {entry.direction}
                    </td>
                    <td
                      data-testid={`direction-outer-area-${entry.direction}`}
                      className="px-2 py-1.5 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap"
                    >
                      {entry.outerWallCount > 0
                        ? `${entry.outerWallCount} · ${formatArea(
                            entry.outerWallAreaSqM,
                            calibration.unit
                          )}`
                        : '—'}
                    </td>
                    <td
                      data-testid={`direction-win-count-${entry.direction}`}
                      className="px-2 py-1.5 text-right font-mono tabular-nums text-sky-700 whitespace-nowrap"
                    >
                      {entry.windowCount > 0 ? entry.windowCount : '—'}
                    </td>
                    <td
                      data-testid={`direction-win-area-${entry.direction}`}
                      className="px-2.5 py-1.5 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap"
                    >
                      {entry.windowCount > 0
                        ? formatArea(entry.windowAreaSqM, calibration.unit)
                        : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Wall & Opening Schedule Summary Totals */}
        <div
          data-testid="room-schedule-summary"
          className="border border-slate-200 rounded-md overflow-hidden bg-slate-50/70"
        >
          <table className="w-full text-[11px] border-collapse">
            <thead>
              <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-600">
                <th scope="col" className="text-left font-medium px-2.5 py-1.5">
                  Envelope &amp; Opening Totals
                </th>
                <th scope="col" className="text-right font-medium px-2 py-1.5">
                  Qty / Dir
                </th>
                <th scope="col" className="text-right font-medium px-2.5 py-1.5">
                  Total Area
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 bg-white">
              <tr>
                <td className="px-2.5 py-1.5 font-medium text-slate-800">
                  Outer Walls
                </td>
                <td
                  data-testid="schedule-outer-wall-dir"
                  className="px-2 py-1.5 text-right font-mono tabular-nums text-slate-600"
                >
                  {scheduleSummary.outerWallCount}
                  {scheduleSummary.outerWallDirections.length > 0
                    ? ` · ${scheduleSummary.outerWallDirections.join(', ')}`
                    : ''}
                </td>
                <td
                  data-testid="schedule-outer-wall-area"
                  className="px-2.5 py-1.5 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap"
                >
                  {formatArea(scheduleSummary.outerWallAreaSqM, calibration.unit)}
                </td>
              </tr>
              <tr>
                <td className="px-2.5 py-1.5 font-medium text-slate-800">
                  Inner Walls
                </td>
                <td
                  data-testid="schedule-inner-wall-count"
                  className="px-2 py-1.5 text-right font-mono tabular-nums text-slate-600"
                >
                  {scheduleSummary.innerWallCount}
                </td>
                <td
                  data-testid="schedule-inner-wall-area"
                  className="px-2.5 py-1.5 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap"
                >
                  {formatArea(scheduleSummary.innerWallAreaSqM, calibration.unit)}
                </td>
              </tr>
              <tr>
                <td className="px-2.5 py-1.5 font-medium text-slate-800">
                  Windows
                </td>
                <td
                  data-testid="schedule-windows-meta"
                  className="px-2 py-1.5 text-right font-mono tabular-nums text-sky-700"
                >
                  {scheduleSummary.windowCount}
                  {scheduleSummary.windowDirections.length > 0
                    ? ` · ${scheduleSummary.windowDirections.join(', ')}`
                    : ''}
                </td>
                <td
                  data-testid="schedule-windows-area"
                  className="px-2.5 py-1.5 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap"
                >
                  {formatArea(scheduleSummary.windowAreaSqM, calibration.unit)}
                </td>
              </tr>
              <tr>
                <td className="px-2.5 py-1.5 font-medium text-slate-800">
                  Doors
                </td>
                <td
                  data-testid="schedule-doors-count"
                  className="px-2 py-1.5 text-right font-mono tabular-nums text-slate-600"
                >
                  {scheduleSummary.doorCount}
                </td>
                <td
                  data-testid="schedule-doors-area"
                  className="px-2.5 py-1.5 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap"
                >
                  {formatArea(scheduleSummary.doorAreaSqM, calibration.unit)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Separate Window & Door Dimension Grouping Schedules */}
        <div
          data-testid="opening-groups-panel"
          className="space-y-2.5 pt-1"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-xs font-semibold text-slate-900 whitespace-nowrap">
              Opening Type Schedule
            </h3>
            <span className="text-[10px] font-mono tabular-nums text-slate-500 whitespace-nowrap">
              {windowGroups.length}W · {doorGroups.length}D
            </span>
          </div>

          <datalist id="opening-group-codes-datalist">
            {allExistingGroupCodes.map((code) => (
              <option key={code} value={code} />
            ))}
          </datalist>
          <datalist id="window-group-codes-datalist">
            {windowGroupCodes.map((code) => (
              <option key={code} value={code} />
            ))}
          </datalist>
          <datalist id="door-group-codes-datalist">
            {doorGroupCodes.map((code) => (
              <option key={code} value={code} />
            ))}
          </datalist>

          {(['window', 'door'] as OpeningKind[]).map((kind) => {
            const isDoor = kind === 'door';
            const sectionPresets = isDoor ? doorPresets : windowPresets;
            const sectionGroups = isDoor ? doorGroups : windowGroups;
            const sectionQty = sectionGroups.reduce((sum, g) => sum + g.count, 0);
            const showFormHere = showNewPresetForm && presetKind === kind;

            return (
              <div
                key={kind}
                data-testid={`${kind}-groups-section`}
                className={`border rounded-md p-2 space-y-1.5 ${
                  isDoor
                    ? 'border-slate-200 bg-slate-50/40'
                    : 'border-sky-200/80 bg-sky-50/25'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-baseline gap-1.5 min-w-0">
                    <span
                      className={`text-[11px] font-semibold whitespace-nowrap ${
                        isDoor ? 'text-slate-900' : 'text-sky-900'
                      }`}
                    >
                      {isDoor ? 'Door Groups' : 'Window Groups'}
                    </span>
                    <span className="text-[10px] font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {sectionGroups.length} grp · {sectionQty} qty
                    </span>
                  </div>
                  <button
                    type="button"
                    data-testid={`add-${kind}-preset-btn`}
                    onClick={() =>
                      showFormHere ? setShowNewPresetForm(false) : openNewPresetFormFor(kind)
                    }
                    data-tooltip={`Create a custom reusable ${kind} type with up to 3 decimals`}
                    className={`inline-flex items-center gap-0.5 px-2 py-0.5 text-[10px] font-medium border rounded whitespace-nowrap shrink-0 cursor-pointer ${
                      isDoor
                        ? 'text-slate-800 bg-white border-slate-300 hover:bg-slate-100'
                        : 'text-sky-800 bg-white border-sky-200 hover:bg-sky-50'
                    }`}
                  >
                    <Plus className="w-3 h-3" />
                    <span>{showFormHere ? 'Close' : isDoor ? 'New Door' : 'New Window'}</span>
                  </button>
                </div>

                {showFormHere && (
                  <form
                    data-testid="new-opening-preset-form"
                    onSubmit={handleSaveNewPreset}
                    className="border border-blue-200 bg-white rounded-md p-2 space-y-2"
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 text-[10px] font-semibold rounded capitalize shrink-0 ${
                          isDoor
                            ? 'bg-slate-900 text-white'
                            : 'bg-sky-700 text-white'
                        }`}
                      >
                        {kind}
                      </span>
                      <input
                        type="text"
                        required
                        maxLength={12}
                        aria-label={`Custom ${kind} preset code`}
                        data-testid="preset-code-input"
                        value={presetCodeDraft}
                        onChange={(e) => setPresetCodeDraft(e.target.value)}
                        placeholder={isDoor ? 'Code (e.g. D-Main)' : 'Code (e.g. W-Bay)'}
                        className="flex-1 min-w-0 px-2 py-0.5 text-[11px] font-mono font-semibold bg-white border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
                      />
                    </div>

                    <div className="grid grid-cols-3 gap-1.5">
                      <div>
                        <label htmlFor="preset-width-input" className="block text-[10px] text-slate-600 mb-0.5">
                          W ({calibration.unit})
                        </label>
                        <input
                          id="preset-width-input"
                          data-testid="preset-width-input"
                          type="number"
                          step="any"
                          min="0.001"
                          required
                          value={presetWidthDraft}
                          onChange={(e) => setPresetWidthDraft(e.target.value)}
                          className="w-full px-1.5 py-0.5 text-[11px] font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
                        />
                      </div>
                      <div>
                        <label htmlFor="preset-height-input" className="block text-[10px] text-slate-600 mb-0.5">
                          H ({calibration.unit})
                        </label>
                        <input
                          id="preset-height-input"
                          data-testid="preset-height-input"
                          type="number"
                          step="any"
                          min="0.001"
                          required
                          value={presetHeightDraft}
                          onChange={(e) => setPresetHeightDraft(e.target.value)}
                          className="w-full px-1.5 py-0.5 text-[11px] font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
                        />
                      </div>
                      {kind === 'window' ? (
                        <div>
                          <label htmlFor="preset-sill-input" className="block text-[10px] text-slate-600 mb-0.5">
                            Sill ({calibration.unit})
                          </label>
                          <input
                            id="preset-sill-input"
                            data-testid="preset-sill-input"
                            type="number"
                            step="any"
                            min="0"
                            value={presetSillDraft}
                            onChange={(e) => setPresetSillDraft(e.target.value)}
                            className="w-full px-1.5 py-0.5 text-[11px] font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
                          />
                        </div>
                      ) : (
                        <div>
                          <span className="block text-[10px] text-slate-600 mb-0.5">Leaf</span>
                          <select
                            aria-label="Preset door variant"
                            value={presetDoorVariant}
                            onChange={(e) => setPresetDoorVariant(e.target.value as DoorVariant)}
                            className="w-full px-1 py-0.5 text-[11px] bg-white border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
                          >
                            <option value="single">Single</option>
                            <option value="double">Double</option>
                          </select>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setShowNewPresetForm(false)}
                        data-tooltip="Cancel creating this custom opening preset"
                        className="px-2 py-0.5 text-[10px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        data-testid="save-opening-preset-btn"
                        data-tooltip={`Save this reusable ${kind} type preset across all floors`}
                        className="px-2.5 py-0.5 text-[10px] font-medium text-white bg-blue-600 hover:bg-blue-700 rounded cursor-pointer"
                      >
                        Save Type
                      </button>
                    </div>
                  </form>
                )}

                {sectionPresets.length > 0 && (
                  <div
                    data-testid={`${kind}-presets-list`}
                    className="border border-slate-200 rounded divide-y divide-slate-100 bg-white"
                  >
                    {sectionPresets.map((preset) => (
                      <div
                        key={preset.id}
                        data-testid={`opening-preset-item-${preset.code}`}
                        className="flex items-center justify-between gap-2 px-2 py-1 text-[11px]"
                      >
                        <div className="min-w-0 flex items-center gap-1.5">
                          <span
                            className={`px-1 py-0.5 rounded text-[10px] font-mono font-semibold border shrink-0 ${
                              isDoor
                                ? 'bg-slate-50 text-slate-900 border-slate-300'
                                : 'bg-sky-50 text-sky-800 border-sky-200'
                            }`}
                          >
                            {preset.code}
                          </span>
                          <span className="font-mono tabular-nums text-slate-700 truncate">
                            {formatUnitDecimal(preset.widthMeters, calibration.unit)}×
                            {formatUnitDecimal(preset.heightMeters, calibration.unit)} {calibration.unit}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {selectedOpeningIds.length > 0 && (
                            <button
                              type="button"
                              data-testid={`preset-apply-${preset.code}`}
                              onClick={() => onApplyOpeningPresetToSelection(preset)}
                              data-tooltip={`Apply ${preset.code} dimensions and group to selected opening(s)`}
                              className="px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded cursor-pointer whitespace-nowrap"
                            >
                              Apply
                            </button>
                          )}
                          <button
                            type="button"
                            data-testid={`preset-place-${preset.code}`}
                            onClick={() => onPlaceOpeningPreset(preset)}
                            data-tooltip={`Place ${preset.code} directly onto any wall on this floor`}
                            className="px-1.5 py-0.5 text-[10px] font-medium text-blue-700 bg-white border border-blue-200 hover:bg-blue-50 rounded cursor-pointer whitespace-nowrap"
                          >
                            Place
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete preset ${preset.code}`}
                            onClick={() => onDeleteOpeningPreset(preset.id)}
                            data-tooltip={`Delete custom preset ${preset.code}`}
                            className="p-0.5 text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div
                  data-testid={`${kind}-groups-table`}
                  className="border border-slate-200 rounded overflow-hidden bg-white"
                >
                  <table className="w-full text-[11px] border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th scope="col" className="text-left font-medium px-2 py-1 whitespace-nowrap">
                          Code
                        </th>
                        <th scope="col" className="text-left font-medium px-1.5 py-1">
                          Size ({calibration.unit})
                        </th>
                        <th scope="col" className="text-right font-medium px-1.5 py-1 whitespace-nowrap">
                          Qty
                        </th>
                        <th scope="col" className="text-right font-medium px-1.5 py-1 whitespace-nowrap">
                          Area
                        </th>
                        <th scope="col" className="text-right font-medium px-2 py-1 whitespace-nowrap">
                          Actions
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {sectionGroups.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-2.5 py-2 text-center text-slate-500">
                            {isDoor
                              ? 'No doors placed yet.'
                              : 'No windows placed yet.'}
                          </td>
                        </tr>
                      ) : (
                        sectionGroups.map((grp) => {
                          const isMixed = Boolean(grp.distinctSizes && grp.distinctSizes.length > 1);
                          return (
                            <tr
                              key={grp.signature}
                              data-testid={`opening-group-row-${kind}-${grp.code}`}
                              className="hover:bg-slate-50"
                            >
                              <td className="px-2 py-1.5 whitespace-nowrap">
                                <input
                                  type="text"
                                  aria-label={`Group code for ${grp.kind} ${formatUnitDecimal(grp.widthMeters, calibration.unit)}${calibration.unit}`}
                                  data-testid={`opening-group-code-input-${grp.signature}`}
                                  defaultValue={grp.code}
                                  key={`${grp.signature}-${grp.code}`}
                                  onBlur={(e) => {
                                    const trimmed = e.target.value.trim();
                                    if (trimmed !== grp.code) {
                                      if (grp.isManualGroup) {
                                        onAssignManualGroupToOpenings(grp.openingIds, trimmed);
                                      } else {
                                        onSetOpeningGroupCode(grp.signature, trimmed);
                                      }
                                    }
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      (e.target as HTMLInputElement).blur();
                                    }
                                  }}
                                  className={`w-14 px-1.5 py-0.5 text-[11px] font-mono font-semibold border rounded focus:outline-none focus:ring-1 focus:ring-blue-600 ${
                                    isDoor
                                      ? 'text-slate-900 border-slate-300 bg-slate-50'
                                      : 'text-sky-800 border-sky-200 bg-sky-50/70'
                                  }`}
                                />
                              </td>
                              <td className="px-1.5 py-1.5 min-w-0">
                                {isMixed && grp.distinctSizes ? (
                                  <>
                                    <span className="block font-mono tabular-nums text-slate-900 whitespace-nowrap">
                                      {grp.distinctSizes.length} sizes
                                    </span>
                                    <span className="block text-[10px] font-mono tabular-nums text-slate-500 truncate">
                                      {grp.distinctSizes
                                        .map(
                                          (s) =>
                                            `${formatUnitDecimal(s.widthMeters, calibration.unit)}×${formatUnitDecimal(s.heightMeters, calibration.unit)}`
                                        )
                                        .join(', ')}
                                    </span>
                                  </>
                                ) : (
                                  <>
                                    <span className="block font-mono tabular-nums text-slate-900 whitespace-nowrap">
                                      {formatUnitDecimal(grp.widthMeters, calibration.unit)}×
                                      {formatUnitDecimal(grp.heightMeters, calibration.unit)}
                                    </span>
                                    <span className="block text-[10px] text-slate-500 truncate">
                                      {grp.isManualGroup ? 'Manual · ' : ''}
                                      {isDoor
                                        ? grp.doorVariant === 'double'
                                          ? 'Double leaf'
                                          : 'Single leaf'
                                        : `Sill ${formatUnitDecimal(grp.sillHeightMeters, calibration.unit)}`}
                                    </span>
                                  </>
                                )}
                              </td>
                              <td className="px-1.5 py-1.5 text-right font-mono tabular-nums font-semibold text-slate-800 whitespace-nowrap">
                                {grp.count}
                              </td>
                              <td className="px-1.5 py-1.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                                {formatArea(grp.totalAreaSqM, calibration.unit)}
                              </td>
                              <td className="px-2 py-1.5 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    data-testid={`opening-group-select-${kind}-${grp.code}`}
                                    onClick={() => onSelectOpeningGroup(grp.openingIds)}
                                    data-tooltip={`Select all ${grp.count} ${grp.code} ${kind}s on this floor`}
                                    className="px-1.5 py-0.5 text-[10px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded cursor-pointer"
                                  >
                                    Sel
                                  </button>
                                  <button
                                    type="button"
                                    data-testid={`opening-group-copy-${kind}-${grp.code}`}
                                    onClick={() => onCopyOpeningGroup(grp.signature)}
                                    data-tooltip={`Copy ${grp.code} template and click any wall to paste matching ${kind}s`}
                                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-medium text-blue-700 bg-blue-50/70 border border-blue-200 hover:bg-blue-100/70 rounded cursor-pointer"
                                  >
                                    <Copy className="w-2.5 h-2.5" />
                                    <span>Copy</span>
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
          {clipboard && (
            <div className="flex items-center justify-between gap-2 text-[11px] bg-blue-50/60 border border-blue-200 rounded px-2 py-1">
              <span className="font-mono text-slate-700 truncate">
                {clipboard.type === 'opening'
                  ? `Clipboard: ${clipboard.groupCode} (${formatUnitDecimal(clipboard.widthMeters, calibration.unit)}${calibration.unit})`
                  : `Clipboard: ${clipboard.walls.length}w · ${clipboard.openings.length} op`}
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={onStartPaste}
                  data-tooltip="Enter paste mode to place the copied item on the active floor (Ctrl+V)"
                  className="px-1.5 py-0.5 text-[10px] font-medium text-white bg-blue-600 hover:bg-blue-700 rounded cursor-pointer"
                >
                  Paste
                </button>
                <button
                  type="button"
                  onClick={onClearClipboard}
                  data-tooltip="Clear the workspace clipboard"
                  className="px-1 py-0.5 text-[10px] text-slate-500 hover:text-red-600 cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Selected Room Card (synced from table row or canvas room click) */}
      {(() => {
        if (!selectedRoomId) return null;
        if (selectedWall || selectedOpening || selectedLabel || selectedDimension || selectedArea) {
          return null;
        }
        const row = roomScheduleRows.find((r) => r.room.id === selectedRoomId);
        if (!row) return null;
        return (
          <section
            data-testid="selected-room-panel"
            aria-label="Selected room"
            className="p-4 space-y-2.5 bg-blue-50/45"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="font-display text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                  <Crosshair className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  <span className="truncate">{row.label}</span>
                </h2>
                <p className="text-[11px] font-mono tabular-nums text-slate-600 mt-0.5">
                  {row.areaFormatted} · {row.dimensionsFormatted}
                  {row.gridAddress ? ` · Grid ${row.gridAddress}` : ''}
                </p>
              </div>
              <div className="inline-flex rounded border border-slate-200 overflow-hidden bg-white shrink-0">
                <button
                  type="button"
                  aria-pressed={row.hvac === true}
                  onClick={() =>
                    onSetRoomHvac(row.room.id, row.hvac === true ? undefined : true)
                  }
                  data-tooltip={`Mark ${row.label} as HVAC Yes`}
                  className={`px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                    row.hvac === true
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 hover:bg-emerald-50'
                  }`}
                >
                  Yes
                </button>
                <button
                  type="button"
                  aria-pressed={row.hvac === false}
                  onClick={() =>
                    onSetRoomHvac(row.room.id, row.hvac === false ? undefined : false)
                  }
                  data-tooltip={`Mark ${row.label} as HVAC No`}
                  className={`px-2 py-1 text-[11px] font-semibold border-l border-slate-200 cursor-pointer ${
                    row.hvac === false
                      ? 'bg-amber-600 text-white'
                      : 'text-slate-600 hover:bg-amber-50'
                  }`}
                >
                  No
                </button>
              </div>
            </div>

            {row.hvacNeighbors && row.hvacNeighbors.length > 0 && (
              <div className="rounded border border-blue-200/80 bg-white p-2 space-y-1">
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Shared Inner Partitions
                </span>
                {row.hvacNeighbors.map((n, idx) => {
                  const statusLabel = n.neighborRoomId
                    ? n.neighborHvac === true
                      ? 'HVAC Yes'
                      : n.neighborHvac === false
                      ? 'No HVAC'
                      : 'Untagged'
                    : 'Open';
                  const badgeClass =
                    n.neighborHvac === true
                      ? 'text-emerald-700'
                      : n.neighborHvac === false
                      ? 'text-amber-700'
                      : n.neighborRoomId
                      ? 'text-rose-700'
                      : 'text-slate-500';
                  return (
                    <div
                      key={`${n.wallId}-${n.neighborRoomId ?? idx}`}
                      className="flex items-center justify-between text-[11px] gap-2"
                    >
                      <span className="text-slate-700 truncate">⇄ {n.neighborLabel}</span>
                      <span className={`font-mono font-semibold whitespace-nowrap ${badgeClass}`}>
                        {statusLabel}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
            {((row.aboveRooms && row.aboveRooms.length > 0) ||
              (row.belowRooms && row.belowRooms.length > 0)) && (
              <div
                data-testid="selected-room-vertical-stack"
                className="rounded border border-blue-200/80 bg-white p-2 space-y-1.5"
              >
                <span className="block text-[11px] font-semibold text-slate-700">
                  Vertical Stack{row.gridAddress ? ` · Grid ${row.gridAddress}` : ''}
                </span>
                {row.aboveRooms?.map((link) => {
                  const hvacText =
                    link.hvac === true
                      ? 'HVAC Yes'
                      : link.hvac === false
                      ? 'No HVAC'
                      : 'Untagged';
                  const hvacColor =
                    link.hvac === true
                      ? 'text-emerald-700'
                      : link.hvac === false
                      ? 'text-amber-700'
                      : 'text-slate-500';
                  return (
                    <button
                      key={`sel-above-${link.floorId}-${link.roomId}`}
                      type="button"
                      onClick={() => onJumpToRoomOnFloor(link.floorId, link.roomId)}
                      data-tooltip={`Switch to ${link.floorName} and focus ${link.roomLabel}${
                        link.gridAddress ? ` (Grid ${link.gridAddress})` : ''
                      }`}
                      className="w-full text-left hover:bg-indigo-50/70 rounded px-1.5 py-1 cursor-pointer space-y-0.5"
                    >
                      <span className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-indigo-800 font-medium truncate">
                          ↑ {link.roomLabel} · {link.floorName}
                        </span>
                        <span className={`font-mono text-[10px] font-semibold whitespace-nowrap ${hvacColor}`}>
                          {hvacText}
                        </span>
                      </span>
                      <span className="block pl-3 text-[10px] font-mono tabular-nums text-slate-500 truncate">
                        {link.gridAddress ? `Grid ${link.gridAddress}` : `${Math.round(link.overlapRatio * 100)}% overlap`}
                      </span>
                    </button>
                  );
                })}
                {row.belowRooms?.map((link) => {
                  const hvacText =
                    link.hvac === true
                      ? 'HVAC Yes'
                      : link.hvac === false
                      ? 'No HVAC'
                      : 'Untagged';
                  const hvacColor =
                    link.hvac === true
                      ? 'text-emerald-700'
                      : link.hvac === false
                      ? 'text-amber-700'
                      : 'text-slate-500';
                  return (
                    <button
                      key={`sel-below-${link.floorId}-${link.roomId}`}
                      type="button"
                      onClick={() => onJumpToRoomOnFloor(link.floorId, link.roomId)}
                      data-tooltip={`Switch to ${link.floorName} and focus ${link.roomLabel}${
                        link.gridAddress ? ` (Grid ${link.gridAddress})` : ''
                      }`}
                      className="w-full text-left hover:bg-teal-50/70 rounded px-1.5 py-1 cursor-pointer space-y-0.5"
                    >
                      <span className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-teal-800 font-medium truncate">
                          ↓ {link.roomLabel} · {link.floorName}
                        </span>
                        <span className={`font-mono text-[10px] font-semibold whitespace-nowrap ${hvacColor}`}>
                          {hvacText}
                        </span>
                      </span>
                      <span className="block pl-3 text-[10px] font-mono tabular-nums text-slate-500 truncate">
                        {link.gridAddress ? `Grid ${link.gridAddress}` : `${Math.round(link.overlapRatio * 100)}% overlap`}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        );
      })()}

      {/* 2. Scale & Calibration */}
      <section className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xs font-semibold text-slate-900">
            Scale & Calibration
          </h2>
          <span
            className={`text-xs font-mono tabular-nums ${
              calibration.isCalibrated ? 'text-emerald-700 font-medium' : 'text-amber-700 font-medium'
            }`}
          >
            {calibration.isCalibrated ? 'Calibrated' : 'Uncalibrated'}
          </span>
        </div>

        <div className="flex items-center justify-between text-xs text-slate-600">
          <span>Active Ratio</span>
          <span className="font-mono tabular-nums font-medium text-slate-900">
            {calibration.pxPerMeter.toFixed(1)} px / m
          </span>
        </div>

        <div className="space-y-2">
          <button
            type="button"
            onClick={onStartCalibrate}
            data-tooltip="Pick two known points on the plan to set real-world drawing scale"
            data-shortcut="C"
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-900 bg-slate-50 border border-slate-300 rounded-md hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <Ruler className="w-3.5 h-3.5 text-blue-600" />
            <span>Calibrate 2 Points on Plan</span>
          </button>
        </div>

        {/* Display Unit Segmented Switcher */}
        <div>
          <span className="block text-xs text-slate-600 mb-1.5">Display Unit</span>
          <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-md">
            {UNITS.map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => onChangeUnit(u)}
                aria-pressed={calibration.unit === u}
                data-tooltip={`Display all lengths and areas in ${
                  u === 'm'
                    ? 'meters (m)'
                    : u === 'cm'
                    ? 'centimeters (cm)'
                    : u === 'mm'
                    ? 'millimeters (mm)'
                    : 'feet & inches (ft)'
                }`}
                className={`py-1 text-xs font-mono font-medium rounded transition-colors cursor-pointer ${
                  calibration.unit === u
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {u}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleCalibrationLock}
          aria-pressed={calibration.locked}
          data-tooltip="Toggle whether existing wall dimensions scale proportionally when recalibrating"
          className="w-full flex items-center justify-between text-xs text-slate-700 py-1 hover:text-slate-900 cursor-pointer"
        >
          <span className="flex items-center gap-2">
            {calibration.locked ? (
              <Lock className="w-3.5 h-3.5 text-blue-600" />
            ) : (
              <Unlock className="w-3.5 h-3.5 text-slate-400" />
            )}
            <span>Keep dimensions locked on recalibrate</span>
          </span>
          <span className="font-mono text-[11px] text-slate-500">
            {calibration.locked ? 'ON' : 'OFF'}
          </span>
        </button>
      </section>

      {/* 3. Multi-Selection Group Inspector */}
      {selectedWallIds.length + selectedOpeningIds.length > 1 && (
        <section className="p-4 space-y-3 bg-blue-50/40" aria-label="Selected group">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-xs font-semibold text-slate-900">
                Selected Group
              </h2>
              <p
                data-testid="multi-select-summary"
                className="text-[11px] font-mono text-blue-800 mt-0.5"
              >
                {selectedWallIds.length} wall{selectedWallIds.length === 1 ? '' : 's'} ·{' '}
                {selectedOpeningIds.length} opening{selectedOpeningIds.length === 1 ? '' : 's'}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="copy-selected-group-btn"
                onClick={onCopySelection}
                data-tooltip="Copy selected walls and their hosted doors/windows to paste on this or another floor (Ctrl+C)"
                data-shortcut="Ctrl+C"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-white border border-blue-200 rounded-md hover:bg-blue-50 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy</span>
              </button>
              <button
                type="button"
                onClick={onDeleteSelectedGroup}
                aria-label="Delete selected group"
                data-tooltip="Remove all currently selected walls and openings"
                data-shortcut="Del"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-white bg-red-600 rounded-md hover:bg-red-700 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete All</span>
              </button>
            </div>
          </div>

          {selectedWallIds.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>Move Wall Group (0.25 m)</span>
                <span className="text-[11px] text-slate-500">or Drag / Arrows</span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                <button
                  type="button"
                  onClick={() => onNudgeSelectedGroup(-0.25, 0)}
                  aria-label="Move group left"
                  data-tooltip="Nudge selected walls 0.25 m West (left)"
                  className="flex items-center justify-center py-1.5 text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onNudgeSelectedGroup(0, -0.25)}
                  aria-label="Move group up"
                  data-tooltip="Nudge selected walls 0.25 m North (up)"
                  className="flex items-center justify-center py-1.5 text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onNudgeSelectedGroup(0, 0.25)}
                  aria-label="Move group down"
                  data-tooltip="Nudge selected walls 0.25 m South (down)"
                  className="flex items-center justify-center py-1.5 text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onNudgeSelectedGroup(0.25, 0)}
                  aria-label="Move group right"
                  data-tooltip="Nudge selected walls 0.25 m East (right)"
                  className="flex items-center justify-center py-1.5 text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => onBatchSetSelectedWallsKind('outer')}
                  data-tooltip="Convert all selected walls to structural Outer Walls"
                  className="px-2 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                >
                  Set Outer Walls
                </button>
                <button
                  type="button"
                  onClick={() => onBatchSetSelectedWallsKind('inner')}
                  data-tooltip="Convert all selected walls to Inner Partitions"
                  className="px-2 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                >
                  Set Inner Walls
                </button>
              </div>
            </div>
          )}

          {selectedOpeningIds.length > 0 && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onAssignManualGroupToOpenings(selectedOpeningIds, manualGroupDraft);
              }}
              className="flex items-center gap-1.5 bg-white border border-blue-200 rounded px-2 py-1.5"
            >
              <span className="text-[11px] text-slate-600 whitespace-nowrap shrink-0">
                Group
              </span>
              <input
                type="text"
                list="opening-group-codes-datalist"
                maxLength={12}
                aria-label="Assign manual group to selected openings"
                data-testid="multi-select-manual-group-input"
                value={manualGroupDraft}
                onChange={(e) => setManualGroupDraft(e.target.value)}
                placeholder="e.g. G-Main"
                className="flex-1 min-w-0 px-1.5 py-0.5 text-[11px] font-mono bg-slate-50 border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
              />
              <button
                type="submit"
                data-testid="multi-select-assign-group-btn"
                data-tooltip="Assign all selected openings to this group code (even if dimensions differ)"
                className="px-2 py-0.5 text-[10px] font-medium text-white bg-blue-600 hover:bg-blue-700 rounded whitespace-nowrap cursor-pointer"
              >
                Assign
              </button>
            </form>
          )}

          <button
            type="button"
            onClick={onClearSelection}
            data-tooltip="Deselect all currently selected walls and openings"
            className="w-full py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded hover:bg-slate-50 cursor-pointer"
          >
            Clear Selection
          </button>
        </section>
      )}

      {/* 3b. Selected Element Inspector (Wall / Opening / Label) */}
      {selectedWall && (
        <section className="p-4 space-y-3 bg-blue-50/30">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-xs font-semibold text-slate-900">
                Selected Wall
              </h2>
              <p className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                Area{' '}
                {formatArea(
                  pixelsToMeters(distance(selectedWall.start, selectedWall.end), calibration.pxPerMeter) *
                    selectedWall.thicknessMeters,
                  calibration.unit
                )}
                {selectedWall.kind === 'outer'
                  ? ` · Facing ${getWallCompassDirection(
                      selectedWall,
                      detectedRooms,
                      computePlanCenter(walls),
                      northAngleDeg
                    )}`
                  : ''}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                data-testid="copy-selected-wall-btn"
                onClick={onCopySelection}
                data-tooltip="Copy this wall segment and any hosted doors/windows to paste on this or another floor (Ctrl+C)"
                data-shortcut="Ctrl+C"
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy</span>
              </button>
              <button
                type="button"
                onClick={() => onDeleteWall(selectedWall.id)}
                aria-label="Delete selected wall"
                data-tooltip="Delete this wall segment and any openings hosted on it"
                data-shortcut="Del"
                className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
            {(['outer', 'inner'] as WallKind[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() =>
                  onUpdateWall(selectedWall.id, {
                    kind: k,
                    thicknessMeters: k === 'outer' ? 0.24 : 0.11,
                  })
                }
                aria-pressed={selectedWall.kind === k}
                data-tooltip={
                  k === 'outer'
                    ? 'Set as thick structural Outer Wall'
                    : 'Set as thinner Inner Partition wall'
                }
                className={`py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                  selectedWall.kind === k
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {k === 'outer' ? 'Outer Wall' : 'Inner Partition'}
              </button>
            ))}
          </div>

          <form onSubmit={handleApplyLength} className="space-y-1.5">
            <label htmlFor="selected-wall-len" className="block text-xs text-slate-600">
              Exact Calibrated Length ({calibration.unit})
            </label>
            <div className="flex gap-1.5">
              <input
                id="selected-wall-len"
                type="number"
                step="any"
                min="0.01"
                value={lengthInput}
                onChange={(e) => setLengthInput(e.target.value)}
                className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="submit"
                data-tooltip="Apply the entered wall length while keeping the start corner anchored"
                className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
              >
                Set
              </button>
            </div>
          </form>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>Line Adjustment</span>
              <span className="font-mono tabular-nums text-slate-800">
                {(
                  ((Math.atan2(
                    selectedWall.end.y - selectedWall.start.y,
                    selectedWall.end.x - selectedWall.start.x
                  ) *
                    180) /
                    Math.PI +
                    360) %
                  180
                ).toFixed(1)}
                °
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => onAlignWall(selectedWall.id, 'horizontal')}
                data-tooltip="Level this wall exactly to horizontal (0°)"
                className="px-2 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
              >
                Align H
              </button>
              <button
                type="button"
                onClick={() => onAlignWall(selectedWall.id, 'vertical')}
                data-tooltip="Plumb this wall exactly to vertical (90°)"
                className="px-2 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
              >
                Align V
              </button>
              <button
                type="button"
                onClick={() => onSplitWall(selectedWall.id)}
                data-tooltip="Split this wall into two connected segments at its midpoint"
                className="px-2 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
              >
                Split
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 pt-1">
              <label htmlFor="wall-thickness-mm" className="text-xs text-slate-600 whitespace-nowrap">
                Thickness (mm)
              </label>
              <input
                id="wall-thickness-mm"
                type="number"
                min="40"
                max="800"
                step="10"
                value={Math.round(selectedWall.thicknessMeters * 1000)}
                onChange={(e) => {
                  const mm = parseFloat(e.target.value);
                  if (Number.isFinite(mm) && mm >= 30 && mm <= 1000) {
                    onUpdateWall(selectedWall.id, { thicknessMeters: mm / 1000 });
                  }
                }}
                className="w-20 px-2 py-1 text-xs text-right font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <p className="text-[11px] text-slate-500">
              Drag endpoints to snap · Drag wall to move · Shift+Click to multi-select
            </p>
          </div>

          {selectedWall.kind === 'inner' && (() => {
            const wallSpans = partitionHvacSpans.filter(
              (s) => s.wallId === selectedWall.id
            );
            if (wallSpans.length === 0) return null;
            return (
              <div
                data-testid="selected-partition-hvac-panel"
                className="pt-2 border-t border-blue-100 space-y-2"
              >
                <div className="text-xs font-medium text-slate-900">
                  Inner Partition HVAC Status
                </div>
                {wallSpans.map((span, idx) => {
                  const palette = getPartitionHvacPalette(span.status);
                  const badge = getPartitionHvacBadgeLabel(span);
                  const sides = [
                    { id: span.roomAId, hvac: span.roomAHvac, sideLabel: 'Side A' },
                    { id: span.roomBId, hvac: span.roomBHvac, sideLabel: 'Side B' },
                  ];
                  return (
                    <div
                      key={`${span.wallId}-${idx}`}
                      className="rounded-md border border-slate-200 bg-white p-2 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-slate-600">
                          {wallSpans.length > 1 ? `Span ${idx + 1}` : 'Adjacent Rooms'}
                        </span>
                        {badge ? (
                          <span
                            className="px-1.5 py-0.5 text-[10px] font-mono font-semibold rounded border"
                            style={{
                              backgroundColor: palette.badgeBg,
                              borderColor: palette.badgeBorder,
                              color: palette.badgeText,
                            }}
                          >
                            {badge}
                          </span>
                        ) : (
                          <span className="text-[10px] font-mono text-slate-400">
                            Both untagged
                          </span>
                        )}
                      </div>
                      <div className="space-y-1">
                        {sides.map((side) => {
                          if (!side.id) {
                            return (
                              <div
                                key={side.sideLabel}
                                className="flex items-center justify-between text-[11px] text-slate-400"
                              >
                                <span>{side.sideLabel}: Open / unenclosed</span>
                                <span>—</span>
                              </div>
                            );
                          }
                          const name = roomNameMap.get(side.id) ?? side.id;
                          return (
                            <div
                              key={side.id}
                              className="flex items-center justify-between gap-2 text-[11px]"
                            >
                              <span className="font-medium text-slate-800 truncate">
                                {name}
                              </span>
                              <div className="inline-flex rounded border border-slate-200 overflow-hidden bg-white shrink-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSetRoomHvac(
                                      side.id!,
                                      side.hvac === true ? undefined : true
                                    )
                                  }
                                  data-tooltip={`Mark ${name} as HVAC Yes`}
                                  className={`px-1.5 py-0.5 text-[10px] font-semibold cursor-pointer ${
                                    side.hvac === true
                                      ? 'bg-emerald-600 text-white'
                                      : 'text-slate-600 hover:bg-emerald-50'
                                  }`}
                                >
                                  Yes
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onSetRoomHvac(
                                      side.id!,
                                      side.hvac === false ? undefined : false
                                    )
                                  }
                                  data-tooltip={`Mark ${name} as HVAC No`}
                                  className={`px-1.5 py-0.5 text-[10px] font-semibold border-l border-slate-200 cursor-pointer ${
                                    side.hvac === false
                                      ? 'bg-amber-600 text-white'
                                      : 'text-slate-600 hover:bg-amber-50'
                                  }`}
                                >
                                  No
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}

          {/* Wall Point Positioning (Ctrl+Click) */}
          <div className="pt-2 border-t border-blue-100 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-medium text-slate-800">
                <Crosshair className="w-3.5 h-3.5 text-amber-600" />
                <span>Point Positioning</span>
              </span>
              <span className="text-[11px] font-mono text-slate-500">Ctrl+Click</span>
            </div>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
              {(['start', 'end'] as const).map((ep) => {
                const isArmed =
                  activeWallPoint?.wallId === selectedWall.id &&
                  activeWallPoint.endpoint === ep;
                return (
                  <button
                    key={ep}
                    type="button"
                    aria-pressed={isArmed}
                    onClick={() =>
                      onSetActiveWallPoint(
                        isArmed ? null : { wallId: selectedWall.id, endpoint: ep }
                      )
                    }
                    data-tooltip={`Arm the wall ${ep} point for Ctrl+Click or coordinate positioning`}
                    className={`py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                      isArmed
                        ? 'bg-amber-500 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {ep === 'start' ? 'Start Point' : 'End Point'}
                  </button>
                );
              })}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const vx = parseFloat(pointXInput);
                const vy = parseFloat(pointYInput);
                if (!Number.isFinite(vx) || !Number.isFinite(vy)) return;
                const ep =
                  activeWallPoint?.wallId === selectedWall.id
                    ? activeWallPoint.endpoint
                    : 'start';
                const targetPx = {
                  x: unitToMeters(vx, calibration.unit) * calibration.pxPerMeter,
                  y: unitToMeters(vy, calibration.unit) * calibration.pxPerMeter,
                };
                onPositionWallPoint(selectedWall.id, ep, targetPx, true);
              }}
              className="grid grid-cols-[1fr_1fr_auto] gap-1.5 items-end"
            >
              <div>
                <label htmlFor="wall-pt-x" className="block text-[11px] text-slate-500 mb-0.5">
                  X ({calibration.unit})
                </label>
                <input
                  id="wall-pt-x"
                  type="number"
                  step="any"
                  value={pointXInput}
                  onChange={(e) => setPointXInput(e.target.value)}
                  className="w-full px-2 py-1 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label htmlFor="wall-pt-y" className="block text-[11px] text-slate-500 mb-0.5">
                  Y ({calibration.unit})
                </label>
                <input
                  id="wall-pt-y"
                  type="number"
                  step="any"
                  value={pointYInput}
                  onChange={(e) => setPointYInput(e.target.value)}
                  className="w-full px-2 py-1 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <button
                type="submit"
                data-tooltip="Move the armed endpoint to the entered X and Y plan coordinates"
                className="px-2.5 py-1 text-xs font-medium text-white bg-slate-900 rounded hover:bg-slate-800 cursor-pointer"
              >
                Move
              </button>
            </form>
            <p className="text-[11px] text-slate-500 leading-snug">
              Ctrl+Click an endpoint to arm it, then Ctrl+Click anywhere to position it.
            </p>
          </div>

          <div>
            <label htmlFor="wall-custom-label" className="block text-xs text-slate-600 mb-1">
              Wall Note / Custom Label
            </label>
            <input
              id="wall-custom-label"
              type="text"
              value={selectedWall.customLabel ?? ''}
              onChange={(e) =>
                onUpdateWall(selectedWall.id, { customLabel: e.target.value })
              }
              placeholder="e.g. Load-bearing"
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Show dimension on this wall</span>
            <input
              type="checkbox"
              checked={selectedWall.showDimension}
              onChange={(e) =>
                onUpdateWall(selectedWall.id, { showDimension: e.target.checked })
              }
              className="accent-blue-600"
            />
          </label>
        </section>
      )}

      {activeTool === 'door' && !selectedOpening && (
        <section className="p-4 space-y-3 bg-blue-50/30" aria-label="Door placement options">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xs font-semibold text-slate-900">
              Door Placement Options
            </h2>
            <span className="font-mono tabular-nums text-[11px] text-slate-600">
              {formatUnitInput(openingDefaults.doorWidthMeters, calibration.unit)} ×{' '}
              {formatUnitInput(openingDefaults.doorHeightMeters, calibration.unit)} {calibration.unit}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
            {(['single', 'double'] as DoorVariant[]).map((variant) => (
              <button
                key={variant}
                type="button"
                onClick={() => onChangeDefaultDoorVariant(variant)}
                aria-pressed={defaultDoorVariant === variant}
                data-tooltip={`Place ${variant === 'single' ? 'a single-leaf swing door' : 'a double-leaf French door'} by default`}
                className={`py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                  defaultDoorVariant === variant
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {variant === 'single' ? 'Single Door' : 'Double Door'}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor="default-door-width"
                className="block text-[11px] text-slate-600 mb-1"
              >
                Width ({calibration.unit})
              </label>
              <input
                id="default-door-width"
                data-testid="default-door-width-input"
                type="number"
                step="any"
                min="0.3"
                value={defaultDoorWidthDraft}
                onChange={(e) => {
                  setDefaultDoorWidthDraft(e.target.value);
                  const val = parseFloat(e.target.value);
                  if (Number.isFinite(val) && val > 0) {
                    const m = unitToMeters(val, calibration.unit);
                    if (m >= 0.3 && m <= 6) {
                      onUpdateOpeningDefaults({ doorWidthMeters: m });
                    }
                  }
                }}
                onBlur={() =>
                  setDefaultDoorWidthDraft(
                    formatUnitInput(openingDefaults.doorWidthMeters, calibration.unit)
                  )
                }
                className="w-full px-2 py-1 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label
                htmlFor="default-door-height"
                className="block text-[11px] text-slate-600 mb-1"
              >
                Height ({calibration.unit})
              </label>
              <input
                id="default-door-height"
                data-testid="default-door-height-input"
                type="number"
                step="any"
                min="0.5"
                value={defaultDoorHeightDraft}
                onChange={(e) => {
                  setDefaultDoorHeightDraft(e.target.value);
                  const val = parseFloat(e.target.value);
                  if (Number.isFinite(val) && val > 0) {
                    const m = unitToMeters(val, calibration.unit);
                    if (m >= 0.5 && m <= 4) {
                      onUpdateOpeningDefaults({ doorHeightMeters: m });
                    }
                  }
                }}
                onBlur={() =>
                  setDefaultDoorHeightDraft(
                    formatUnitInput(openingDefaults.doorHeightMeters, calibration.unit)
                  )
                }
                className="w-full px-2 py-1 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-4 gap-1">
            {[0.8, 0.9, 1.0, 1.5].map((presetM) => {
              const active = Math.abs(openingDefaults.doorWidthMeters - presetM) < 0.015;
              return (
                <button
                  key={presetM}
                  type="button"
                  onClick={() => onUpdateOpeningDefaults({ doorWidthMeters: presetM })}
                  data-tooltip={`Set default door width to ${formatUnitInput(presetM, calibration.unit)} ${calibration.unit}`}
                  className={`py-1 text-[11px] font-mono tabular-nums rounded border cursor-pointer ${
                    active
                      ? 'bg-blue-600 text-white border-blue-600 font-medium'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {formatUnitInput(presetM, calibration.unit)}
                </button>
              );
            })}
          </div>

          <p className="text-[11px] text-slate-500">
            Click any wall to place a {defaultDoorVariant} door, then select it to rotate 90° or flip swing.
          </p>
        </section>
      )}

      {activeTool === 'window' && !selectedOpening && (
        <section className="p-4 space-y-3 bg-sky-50/40" aria-label="Window placement options">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xs font-semibold text-slate-900">
              Window Placement Options
            </h2>
            <span className="font-mono tabular-nums text-[11px] text-slate-600">
              {formatUnitInput(openingDefaults.windowWidthMeters, calibration.unit)} ×{' '}
              {formatUnitInput(openingDefaults.windowHeightMeters, calibration.unit)} {calibration.unit}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <div>
              <label
                htmlFor="default-window-width"
                className="block text-[11px] text-slate-600 mb-1"
              >
                Width ({calibration.unit})
              </label>
              <input
                id="default-window-width"
                data-testid="default-window-width-input"
                type="number"
                step="any"
                min="0.3"
                value={defaultWindowWidthDraft}
                onChange={(e) => {
                  setDefaultWindowWidthDraft(e.target.value);
                  const val = parseFloat(e.target.value);
                  if (Number.isFinite(val) && val > 0) {
                    const m = unitToMeters(val, calibration.unit);
                    if (m >= 0.3 && m <= 6) {
                      onUpdateOpeningDefaults({ windowWidthMeters: m });
                    }
                  }
                }}
                onBlur={() =>
                  setDefaultWindowWidthDraft(
                    formatUnitInput(openingDefaults.windowWidthMeters, calibration.unit)
                  )
                }
                className="w-full px-2 py-1 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label
                htmlFor="default-window-height"
                className="block text-[11px] text-slate-600 mb-1"
              >
                Height ({calibration.unit})
              </label>
              <input
                id="default-window-height"
                data-testid="default-window-height-input"
                type="number"
                step="any"
                min="0.3"
                value={defaultWindowHeightDraft}
                onChange={(e) => {
                  setDefaultWindowHeightDraft(e.target.value);
                  const val = parseFloat(e.target.value);
                  if (Number.isFinite(val) && val > 0) {
                    const m = unitToMeters(val, calibration.unit);
                    if (m >= 0.3 && m <= 4) {
                      onUpdateOpeningDefaults({ windowHeightMeters: m });
                    }
                  }
                }}
                onBlur={() =>
                  setDefaultWindowHeightDraft(
                    formatUnitInput(openingDefaults.windowHeightMeters, calibration.unit)
                  )
                }
                className="w-full px-2 py-1 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label
                htmlFor="default-window-sill"
                className="block text-[11px] text-slate-600 mb-1"
              >
                Sill ({calibration.unit})
              </label>
              <input
                id="default-window-sill"
                data-testid="default-window-sill-input"
                type="number"
                step="any"
                min="0"
                value={defaultWindowSillDraft}
                onChange={(e) => {
                  setDefaultWindowSillDraft(e.target.value);
                  const val = parseFloat(e.target.value);
                  if (Number.isFinite(val) && val >= 0) {
                    const m = unitToMeters(val, calibration.unit);
                    if (m >= 0 && m <= 3) {
                      onUpdateOpeningDefaults({ windowSillMeters: m });
                    }
                  }
                }}
                onBlur={() =>
                  setDefaultWindowSillDraft(
                    formatUnitInput(openingDefaults.windowSillMeters, calibration.unit)
                  )
                }
                className="w-full px-2 py-1 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-4 gap-1">
            {[0.6, 1.0, 1.2, 1.8].map((presetM) => {
              const active = Math.abs(openingDefaults.windowWidthMeters - presetM) < 0.015;
              return (
                <button
                  key={presetM}
                  type="button"
                  onClick={() => onUpdateOpeningDefaults({ windowWidthMeters: presetM })}
                  data-tooltip={`Set default window width to ${formatUnitInput(presetM, calibration.unit)} ${calibration.unit}`}
                  className={`py-1 text-[11px] font-mono tabular-nums rounded border cursor-pointer ${
                    active
                      ? 'bg-blue-600 text-white border-blue-600 font-medium'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {formatUnitInput(presetM, calibration.unit)}
                </button>
              );
            })}
          </div>

          <p className="text-[11px] text-slate-500">
            Hover over any wall and click to place a calibrated window frame with these dimensions.
          </p>
        </section>
      )}

      {selectedOpening && (
        <section className="p-4 space-y-3 bg-blue-50/30">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-xs font-semibold text-slate-900">
                Selected {selectedOpening.kind === 'door' ? 'Door' : 'Window'}
              </h2>
              {(() => {
                const hostWall = walls.find((w) => w.id === selectedOpening.wallId);
                const dir = hostWall
                  ? getWallCompassDirection(
                      hostWall,
                      detectedRooms,
                      computePlanCenter(walls),
                      northAngleDeg
                    )
                  : null;
                return (
                  <p className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                    Area {formatArea(computeOpeningAreaSqM(selectedOpening), calibration.unit)}
                    {selectedOpening.kind === 'window' && dir ? ` · Facing ${dir}` : ''}
                  </p>
                );
              })()}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                data-testid="copy-selected-opening-btn"
                onClick={onCopySelection}
                data-tooltip="Copy this opening template to paste onto any wall or floor (Ctrl+C)"
                data-shortcut="Ctrl+C"
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy</span>
              </button>
              <button
                type="button"
                onClick={() => onDeleteOpening(selectedOpening.id)}
                aria-label="Delete selected opening"
                data-tooltip="Remove this door or window opening from the wall"
                data-shortcut="Del"
                className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            </div>
          </div>

          {(() => {
            const grp = openingGroups.find((g) =>
              g.openingIds.includes(selectedOpening.id)
            );
            const code =
              openingGroupCodeMap.get(selectedOpening.id) ?? grp?.code ?? '';
            const dimChoices = buildOpeningDimensionChoices(
              selectedOpening.kind,
              openingGroups,
              openingPresets,
              calibration.unit
            );
            return (
              <div className="space-y-1.5">
                {dimChoices.length > 0 && (
                  <div className="bg-white border border-blue-200 rounded px-2 py-1.5 space-y-1">
                    <label
                      htmlFor="selected-opening-group-size-select"
                      className="block text-[10px] font-medium text-slate-600"
                    >
                      Set dimensions from group / preset
                    </label>
                    <select
                      id="selected-opening-group-size-select"
                      data-testid="selected-opening-group-size-select"
                      value=""
                      onChange={(e) => {
                        const chosen = dimChoices.find((c) => c.key === e.target.value);
                        if (chosen) {
                          onApplyDimensionChoiceToOpenings([selectedOpening.id], chosen);
                        }
                      }}
                      className="w-full px-1.5 py-1 text-[11px] font-mono bg-slate-50 border border-slate-300 rounded text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-600 cursor-pointer"
                    >
                      <option value="">
                        Choose {selectedOpening.kind} size from group...
                      </option>
                      {dimChoices.map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.label}
                          {c.source === 'preset' ? ' ★' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {grp && (
                  <div className="bg-white border border-slate-200 rounded px-2 py-1.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[11px] text-slate-600 whitespace-nowrap">
                          Group code
                        </span>
                        <input
                          type="text"
                          list="opening-group-codes-datalist"
                          aria-label="Edit opening group code"
                          data-testid="selected-opening-group-code-input"
                          defaultValue={code}
                          key={`${grp.signature}-${code}`}
                          onBlur={(e) => {
                            const nextVal = e.target.value.trim();
                            if (nextVal !== code) {
                              if (grp.isManualGroup) {
                                onAssignManualGroupToOpenings(grp.openingIds, nextVal);
                              } else {
                                onSetOpeningGroupCode(grp.signature, nextVal);
                              }
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              (e.target as HTMLInputElement).blur();
                            }
                          }}
                          className="w-16 px-1.5 py-0.5 text-[11px] font-mono font-semibold text-slate-900 border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
                        />
                        <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap">
                          ×{grp.count}
                        </span>
                      </div>
                      {grp.count > 1 && (
                        <button
                          type="button"
                          data-testid="apply-opening-size-group-btn"
                          onClick={() => onApplyOpeningSizeToGroup(selectedOpening)}
                          data-tooltip={`Sync this size across all ${grp.count} ${code} openings`}
                          className="px-2 py-0.5 text-[10px] font-medium text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded whitespace-nowrap cursor-pointer"
                        >
                          Apply to group
                        </button>
                      )}
                    </div>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        onAssignManualGroupToOpenings([selectedOpening.id], manualGroupDraft);
                      }}
                      className="flex items-center gap-1.5 pt-1 border-t border-slate-100"
                    >
                      <input
                        type="text"
                        list={
                          selectedOpening.kind === 'door'
                            ? 'door-group-codes-datalist'
                            : 'window-group-codes-datalist'
                        }
                        maxLength={12}
                        aria-label={`Manually assign this ${selectedOpening.kind} to a custom group`}
                        data-testid="manual-group-assign-input"
                        value={manualGroupDraft}
                        onChange={(e) => setManualGroupDraft(e.target.value)}
                        placeholder="Custom group (mixed sizes ok)"
                        className="flex-1 min-w-0 px-1.5 py-0.5 text-[10px] font-mono bg-slate-50 border border-slate-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
                      />
                      <button
                        type="submit"
                        data-testid="manual-group-assign-btn"
                        data-tooltip="Assign this opening to the typed group code even if its dimensions differ"
                        className="px-2 py-0.5 text-[10px] font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded whitespace-nowrap cursor-pointer"
                      >
                        Assign
                      </button>
                      {selectedOpening.manualGroupCode && (
                        <button
                          type="button"
                          data-testid="manual-group-clear-btn"
                          onClick={() => {
                            setManualGroupDraft('');
                            onAssignManualGroupToOpenings([selectedOpening.id], '');
                          }}
                          data-tooltip="Clear manual group assignment and revert to automatic grouping by size"
                          className="px-1.5 py-0.5 text-[10px] text-slate-500 hover:text-red-600 cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </form>
                  </div>
                )}
              </div>
            );
          })()}

          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
            {(['door', 'window'] as OpeningKind[]).map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() =>
                  onUpdateOpening(selectedOpening.id, {
                    kind,
                    widthMeters:
                      kind === 'door'
                        ? (selectedOpening.doorVariant ?? 'single') === 'double'
                          ? 1.5
                          : 0.9
                        : 1.2,
                  })
                }
                aria-pressed={selectedOpening.kind === kind}
                data-tooltip={
                  kind === 'door'
                    ? 'Convert this opening into a hinged Door'
                    : 'Convert this opening into a glazed Window'
                }
                className={`py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                  selectedOpening.kind === kind
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {kind === 'door' ? 'Door' : 'Window'}
              </button>
            ))}
          </div>

          {selectedOpening.kind === 'door' && (
            <div className="space-y-1.5">
              <span className="block text-xs text-slate-600">Door Configuration</span>
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
                {(['single', 'double'] as DoorVariant[]).map((variant) => {
                  const activeVariant = selectedOpening.doorVariant ?? 'single';
                  return (
                    <button
                      key={variant}
                      type="button"
                      onClick={() => {
                        const nextWidth =
                          variant === 'double' &&
                          Math.abs(selectedOpening.widthMeters - 0.9) < 0.05
                            ? 1.5
                            : variant === 'single' &&
                              Math.abs(selectedOpening.widthMeters - 1.5) < 0.05
                            ? 0.9
                            : selectedOpening.widthMeters;
                        onUpdateOpening(selectedOpening.id, {
                          doorVariant: variant,
                          widthMeters: nextWidth,
                        });
                      }}
                      aria-pressed={activeVariant === variant}
                      data-tooltip={
                        variant === 'single'
                          ? 'Use a single hinged door leaf'
                          : 'Use symmetric double door leaves'
                      }
                      className={`py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                        activeVariant === variant
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {variant === 'single' ? 'Single Door' : 'Double Door'}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <form onSubmit={handleApplyOpeningDimensions} className="space-y-2">
            <div className="space-y-1.5">
              <label htmlFor="opening-width-input" className="block text-xs text-slate-600">
                Opening Width ({calibration.unit})
              </label>
              <div className="flex gap-1.5">
                <input
                  id="opening-width-input"
                  data-testid="selected-opening-width-input"
                  type="number"
                  step="any"
                  min="0.3"
                  value={openingWidthInput}
                  onChange={(e) => setOpeningWidthInput(e.target.value)}
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <button
                  type="submit"
                  data-tooltip="Apply the entered width, height, and sill dimensions to this opening"
                  className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
                >
                  Set
                </button>
              </div>
            </div>

            <div
              className={`grid gap-2 ${
                selectedOpening.kind === 'window' ? 'grid-cols-2' : 'grid-cols-1'
              }`}
            >
              <div>
                <label
                  htmlFor="opening-height-input"
                  className="block text-[11px] text-slate-600 mb-1"
                >
                  Height ({calibration.unit})
                </label>
                <input
                  id="opening-height-input"
                  data-testid="selected-opening-height-input"
                  type="number"
                  step="any"
                  min="0.3"
                  value={openingHeightInput}
                  onChange={(e) => setOpeningHeightInput(e.target.value)}
                  onBlur={() => handleApplyOpeningDimensions()}
                  className="w-full px-2 py-1 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              {selectedOpening.kind === 'window' && (
                <div>
                  <label
                    htmlFor="opening-sill-input"
                    className="block text-[11px] text-slate-600 mb-1"
                  >
                    Sill Height ({calibration.unit})
                  </label>
                  <input
                    id="opening-sill-input"
                    data-testid="selected-opening-sill-input"
                    type="number"
                    step="any"
                    min="0"
                    value={openingSillInput}
                    onChange={(e) => setOpeningSillInput(e.target.value)}
                    onBlur={() => handleApplyOpeningDimensions()}
                    className="w-full px-2 py-1 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              )}
            </div>
          </form>

          {selectedOpening.kind === 'door' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span>Door Rotation (90°)</span>
                <span className="font-mono tabular-nums text-slate-900 font-medium">
                  {(((selectedOpening.rotationDeg ?? 0) % 360) + 360) % 360}°
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateOpening(selectedOpening.id, {
                      rotationDeg:
                        ((((selectedOpening.rotationDeg ?? 0) - 90) % 360) + 360) %
                        360,
                    })
                  }
                  data-tooltip="Rotate door orientation 90° counter-clockwise"
                  className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-blue-600" />
                  <span>Rotate -90°</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateOpening(selectedOpening.id, {
                      rotationDeg:
                        ((selectedOpening.rotationDeg ?? 0) + 90) % 360,
                    })
                  }
                  data-tooltip="Rotate door orientation 90° clockwise"
                  data-shortcut="R"
                  className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5 text-blue-600" />
                  <span>Rotate +90°</span>
                </button>
              </div>

              <div
                className={`grid gap-1.5 ${
                  (selectedOpening.doorVariant ?? 'single') === 'single'
                    ? 'grid-cols-2'
                    : 'grid-cols-1'
                }`}
              >
                <button
                  type="button"
                  onClick={() =>
                    onUpdateOpening(selectedOpening.id, {
                      swingSide: selectedOpening.swingSide === 1 ? -1 : 1,
                    })
                  }
                  data-tooltip="Flip which side of the wall the door leaf swings into"
                  className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 text-blue-600" />
                  <span>Flip Swing</span>
                </button>

                {(selectedOpening.doorVariant ?? 'single') === 'single' && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateOpening(selectedOpening.id, {
                        hingeEnd:
                          (selectedOpening.hingeEnd ?? 'start') === 'start'
                            ? 'end'
                            : 'start',
                      })
                    }
                    data-tooltip="Swap the door hinge to the opposite jamb"
                    className="flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5 text-slate-600" />
                    <span>Swap Hinge</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {selectedLabel && (
        <section className="p-4 space-y-3 bg-blue-50/30">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xs font-semibold text-slate-900">
              Selected Label
            </h2>
            <button
              type="button"
              onClick={() => onDeleteLabel(selectedLabel.id)}
              aria-label="Delete selected label"
              data-tooltip="Remove this room or callout label from the floor plan"
              data-shortcut="Del"
              className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          </div>

          <div>
            <label htmlFor="edit-label-text" className="block text-xs text-slate-600 mb-1">
              Label Title
            </label>
            <input
              id="edit-label-text"
              type="text"
              value={selectedLabel.text}
              onChange={(e) =>
                onUpdateLabel(selectedLabel.id, { text: e.target.value })
              }
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label htmlFor="edit-label-subtext" className="block text-xs text-slate-600 mb-1">
              Subtitle / Area
            </label>
            <input
              id="edit-label-subtext"
              type="text"
              value={selectedLabel.subtext ?? ''}
              onChange={(e) =>
                onUpdateLabel(selectedLabel.id, { subtext: e.target.value })
              }
              placeholder="e.g. 18.4 m²"
              className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          {(() => {
            const matchedRoom = detectedRooms.find((r) =>
              pointInPolygon(selectedLabel.position, r.polygon)
            );
            if (!matchedRoom) return null;
            const currentHvac = Object.prototype.hasOwnProperty.call(
              roomHvacTags,
              matchedRoom.id
            )
              ? roomHvacTags[matchedRoom.id]
              : undefined;
            return (
              <div className="pt-2 border-t border-blue-100 flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-700">Room HVAC</span>
                <div className="inline-flex rounded border border-slate-200 overflow-hidden bg-white">
                  <button
                    type="button"
                    aria-pressed={currentHvac === true}
                    onClick={() =>
                      onSetRoomHvac(
                        matchedRoom.id,
                        currentHvac === true ? undefined : true
                      )
                    }
                    data-tooltip="Mark this room as HVAC conditioned (Yes)"
                    className={`px-2.5 py-1 text-xs font-medium cursor-pointer ${
                      currentHvac === true
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-600 hover:bg-emerald-50'
                    }`}
                  >
                    Yes
                  </button>
                  <button
                    type="button"
                    aria-pressed={currentHvac === false}
                    onClick={() =>
                      onSetRoomHvac(
                        matchedRoom.id,
                        currentHvac === false ? undefined : false
                      )
                    }
                    data-tooltip="Mark this room as non-HVAC (No)"
                    className={`px-2.5 py-1 text-xs font-medium border-l border-slate-200 cursor-pointer ${
                      currentHvac === false
                        ? 'bg-amber-600 text-white'
                        : 'text-slate-600 hover:bg-amber-50'
                    }`}
                  >
                    No
                  </button>
                </div>
              </div>
            );
          })()}
        </section>
      )}

      {selectedDimension && (
        <section className="p-4 space-y-3 bg-teal-50/40" aria-label="Selected measure line">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xs font-semibold text-slate-900">
              Selected Measure Line
            </h2>
            <button
              type="button"
              onClick={() => onDeleteDimension(selectedDimension.id)}
              aria-label="Delete selected measure line"
              data-tooltip="Delete this manual measurement line"
              data-shortcut="Del"
              className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          </div>

          {(() => {
            const m = computeDimensionMetrics(
              selectedDimension.start,
              selectedDimension.end,
              calibration
            );
            return (
              <div className="rounded-md bg-white border border-teal-200 px-3 py-2 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-600">Real Distance</span>
                  <span
                    data-testid="selected-dimension-distance"
                    className="text-sm font-mono tabular-nums font-bold text-teal-800"
                  >
                    {m.formatted}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono tabular-nums">
                  <span>{m.meters.toFixed(3)} m</span>
                  <span>
                    {Math.round(m.pxLength)} px · {m.angleDeg.toFixed(1)}°
                  </span>
                </div>
                <div className="pt-1 border-t border-slate-100 flex items-center justify-between text-[11px]">
                  <span className="text-slate-500">Scale</span>
                  <span
                    className={`font-mono tabular-nums font-medium ${
                      calibration.isCalibrated ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {calibration.pxPerMeter.toFixed(1)} px/m{' '}
                    {calibration.isCalibrated ? '(Calibrated)' : '(Uncalibrated)'}
                  </span>
                </div>
              </div>
            );
          })()}

          <div>
            <label htmlFor="edit-dimension-note" className="block text-xs text-slate-600 mb-1">
              Measurement Note (optional)
            </label>
            <input
              id="edit-dimension-note"
              type="text"
              value={selectedDimension.label ?? ''}
              onChange={(e) =>
                onUpdateDimension(selectedDimension.id, { label: e.target.value })
              }
              placeholder="e.g. Corridor width"
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <button
            type="button"
            onClick={() => onCalibrateFromDimension(selectedDimension)}
            data-tooltip="Use this measured line as the reference span to calibrate the entire plan scale"
            className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-teal-900 bg-white border border-teal-300 rounded-md hover:bg-teal-50 cursor-pointer"
          >
            <Ruler className="w-3.5 h-3.5 text-teal-700" />
            <span>Set Calibration Scale from This Line</span>
          </button>

          <p className="text-[11px] text-slate-500 leading-snug">
            Drag either endpoint to snap onto wall corners, or drag the line to reposition.
          </p>
        </section>
      )}

      {activeTool === 'dimension' && !selectedDimension && (
        <section className="p-4 space-y-2.5 bg-teal-50/40" aria-label="Measure line options">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xs font-semibold text-slate-900">
              Manual Dimensioning
            </h2>
            <span
              className={`text-xs font-mono tabular-nums font-medium ${
                calibration.isCalibrated ? 'text-teal-700' : 'text-amber-700'
              }`}
            >
              {calibration.pxPerMeter.toFixed(1)} px/m
            </span>
          </div>
          <p className="text-[11px] text-slate-600 leading-relaxed">
            Click two points (or click & drag) anywhere on the canvas. Distance is calculated from the active calibration scale ({calibration.unit}).
          </p>
          {!calibration.isCalibrated && (
            <div className="rounded-md bg-amber-50 border border-amber-200 p-2.5 space-y-2">
              <p className="text-[11px] text-amber-900 leading-snug">
                Plan is not calibrated yet (using ~100 px/m). Calibrate first for exact real-world measurements.
              </p>
              <button
                type="button"
                onClick={onStartCalibrate}
                data-tooltip="Switch to Calibrate Scale tool to set real-world scale from 2 known points"
                data-shortcut="C"
                className="w-full px-2.5 py-1.5 text-xs font-medium text-amber-950 bg-white border border-amber-300 rounded hover:bg-amber-100/60 cursor-pointer"
              >
                Calibrate 2 Points (C)
              </button>
            </div>
          )}
        </section>
      )}

      {selectedArea && (
        <section className="p-4 space-y-3 bg-violet-50/40" aria-label="Selected area measurement">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xs font-semibold text-slate-900">
              Selected Area Measurement
            </h2>
            <button
              type="button"
              onClick={() => onDeleteAreaMeasurement(selectedArea.id)}
              aria-label="Delete selected area measurement"
              data-tooltip="Delete this custom measured area polygon and restore room auto-area"
              data-shortcut="Del"
              className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:text-red-700 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          </div>

          {(() => {
            const m = computeAreaMeasurementMetrics(
              selectedArea.points,
              calibration.pxPerMeter,
              calibration.unit,
              calibration.isCalibrated
            );
            return (
              <div className="rounded-md bg-white border border-violet-200 px-3 py-2 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-600">Measured Area</span>
                  <span
                    data-testid="selected-area-value"
                    className="text-sm font-mono tabular-nums font-bold text-violet-800"
                  >
                    {m.areaFormatted}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono tabular-nums">
                  <span>{m.dimensionsFormatted}</span>
                  <span>
                    Perim {formatDimension(m.perimeterMeters * calibration.pxPerMeter, calibration.pxPerMeter, calibration.unit, calibration.isCalibrated)}
                  </span>
                </div>
                <div className="pt-1 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500 font-mono tabular-nums">
                  <span>{selectedArea.points.length} vertices</span>
                  <span>{calibration.pxPerMeter.toFixed(1)} px/m</span>
                </div>
              </div>
            );
          })()}

          <div>
            <label htmlFor="edit-area-label" className="block text-xs text-slate-600 mb-1">
              Zone / Room Name
            </label>
            <input
              id="edit-area-label"
              data-testid="selected-area-label-input"
              type="text"
              value={selectedArea.label ?? ''}
              onChange={(e) =>
                onUpdateAreaMeasurement(selectedArea.id, { label: e.target.value })
              }
              placeholder="e.g. Net Carpet Area"
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div>
            <label htmlFor="area-target-room" className="block text-xs text-slate-600 mb-1">
              Update Room Schedule Target
            </label>
            <select
              id="area-target-room"
              data-testid="area-target-room-select"
              value={selectedArea.targetRoomId ?? ''}
              onChange={(e) =>
                onUpdateAreaMeasurement(selectedArea.id, {
                  targetRoomId: e.target.value ? e.target.value : null,
                })
              }
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="">Standalone Room Schedule Entry</option>
              {detectedRooms.map((r) => (
                <option key={r.id} value={r.id}>
                  Override {resolveRoomNameFromDrawing(r, [], [])} ({formatArea(r.areaMetersSq, calibration.unit)})
                </option>
              ))}
            </select>
          </div>

          <p className="text-[11px] text-slate-500 leading-snug">
            Drag any corner handle to adjust polygon bounds, or drag inside the polygon to move it.
          </p>
        </section>
      )}

      {activeTool === 'area' && !selectedArea && (
        <section className="p-4 space-y-2.5 bg-violet-50/40" aria-label="Area measurement options">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xs font-semibold text-slate-900">
              Area Measurement
            </h2>
            <span
              className={`text-xs font-mono tabular-nums font-medium ${
                calibration.isCalibrated ? 'text-violet-700' : 'text-amber-700'
              }`}
            >
              {calibration.pxPerMeter.toFixed(1)} px/m
            </span>
          </div>
          <p className="text-[11px] text-slate-600 leading-relaxed">
            Click polygon corners (snaps to inner wall corners). Click the start point, double-click, or press Enter to close and update the Room Schedule.
          </p>
          {!calibration.isCalibrated && (
            <div className="rounded-md bg-amber-50 border border-amber-200 p-2.5 space-y-2">
              <p className="text-[11px] text-amber-900 leading-snug">
                Plan is not calibrated yet (using ~100 px/m). Calibrate first for exact carpet areas.
              </p>
              <button
                type="button"
                onClick={onStartCalibrate}
                data-tooltip="Switch to Calibrate Scale tool to set real-world scale from 2 known points"
                data-shortcut="C"
                className="w-full px-2.5 py-1.5 text-xs font-medium text-amber-950 bg-white border border-amber-300 rounded hover:bg-amber-100/60 cursor-pointer"
              >
                Calibrate 2 Points (C)
              </button>
            </div>
          )}
        </section>
      )}

      {/* 4. Labeling Mode (Auto / Manual) */}
      <section className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xs font-semibold text-slate-900">
            Labeling Mode
          </h2>
          <span className="text-xs text-slate-500">Auto & Manual</span>
        </div>

        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-md">
          {(
            [
              { id: 'auto', label: 'Auto' },
              { id: 'manual', label: 'Manual' },
              { id: 'both', label: 'Both' },
            ] as Array<{ id: LabelMode; label: string }>
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => onChangeLabelMode(mode.id)}
              aria-pressed={labelMode === mode.id}
              data-tooltip={
                mode.id === 'auto'
                  ? 'Show automatic room detection labels only'
                  : mode.id === 'manual'
                  ? 'Show manually placed callout labels only'
                  : 'Display both automatic room labels and manual labels'
              }
              className={`py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                labelMode === mode.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>

        <div>
          <button
            type="button"
            onClick={onSwitchToManualLabelTool}
            data-tooltip="Switch to Manual Label tool to click and place custom text on the plan"
            data-shortcut="L"
            className="w-full flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 cursor-pointer"
          >
            <Tag className="w-3.5 h-3.5 text-slate-600" />
            <span>Add Manual</span>
          </button>
        </div>

        <div className="space-y-1.5 pt-1">
          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Wall dimension labels</span>
            <input
              type="checkbox"
              checked={layers.showDimensions}
              onChange={(e) => onUpdateLayers({ showDimensions: e.target.checked })}
              className="accent-blue-600"
            />
          </label>
          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Auto room area labels</span>
            <input
              type="checkbox"
              checked={layers.showRoomLabels}
              onChange={(e) => onUpdateLayers({ showRoomLabels: e.target.checked })}
              className="accent-blue-600"
            />
          </label>
          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Manual callout labels</span>
            <input
              type="checkbox"
              checked={layers.showManualLabels}
              onChange={(e) => onUpdateLayers({ showManualLabels: e.target.checked })}
              className="accent-blue-600"
            />
          </label>
        </div>
      </section>

      {/* 5. Structural Grid Lines & Cross-Floor Mapping */}
      <StructuralGridPanel
        floorName={activeFloorName}
        floorCount={floorCount}
        isReferenceFloor={isReferenceFloor}
        referenceFloorName={referenceFloorName}
        referencePxPerMeter={referencePxPerMeter}
        grid={structuralGrid}
        calibration={calibration}
        layers={layers}
        onUpdateLayers={onUpdateLayers}
        onAutoGenerate={onAutoGenerateStructuralGrid}
        onGenerateFromWalls={onGenerateStructuralGridFromWalls}
        onAddLine={onAddGridLine}
        onRemoveLine={onRemoveGridLine}
        onFlipAxis={onFlipGridAxis}
        onSetBaySpacing={onSetGridBaySpacing}
        onSetUniformSpacing={onSetGridUniformSpacing}
        onClearGrid={onClearStructuralGrid}
        onOpenAlignModal={onOpenAlignGridModal}
        onSetAsReferenceFloor={onSetAsReferenceFloor}
        onSyncAllFloorsToReference={onSyncAllFloorsToReference}
        onSyncFromReferenceFloor={onSyncFromReferenceFloor}
      />

      {/* 6. Layers & Snapping */}
      <section className="p-4 space-y-3">
        <h2 className="font-display text-xs font-semibold text-slate-900">
          Layers & Snapping
        </h2>

        <div className="space-y-2">
          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Floor plan underlay</span>
            <input
              type="checkbox"
              checked={layers.showUnderlay}
              onChange={(e) => onUpdateLayers({ showUnderlay: e.target.checked })}
              className="accent-blue-600"
            />
          </label>

          <div>
            <div className="flex items-center justify-between text-xs text-slate-600 mb-1">
              <span>Underlay opacity</span>
              <span className="font-mono tabular-nums">
                {Math.round(layers.underlayOpacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              aria-label="Underlay opacity"
              value={layers.underlayOpacity}
              onChange={(e) =>
                onUpdateLayers({ underlayOpacity: parseFloat(e.target.value) })
              }
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>

          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Outer walls layer</span>
            <input
              type="checkbox"
              checked={layers.showOuterWalls}
              onChange={(e) => onUpdateLayers({ showOuterWalls: e.target.checked })}
              className="accent-blue-600"
            />
          </label>

          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Inner partitions layer</span>
            <input
              type="checkbox"
              checked={layers.showInnerWalls}
              onChange={(e) => onUpdateLayers({ showInnerWalls: e.target.checked })}
              className="accent-blue-600"
            />
          </label>

          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Doors & windows</span>
            <input
              type="checkbox"
              checked={layers.showOpenings}
              onChange={(e) => onUpdateLayers({ showOpenings: e.target.checked })}
              className="accent-blue-600"
            />
          </label>

          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Scaled wall thickness</span>
            <input
              type="checkbox"
              checked={layers.showWallThickness}
              onChange={(e) => onUpdateLayers({ showWallThickness: e.target.checked })}
              className="accent-blue-600"
            />
          </label>

          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>HVAC zone tints &amp; partitions</span>
            <input
              type="checkbox"
              checked={layers.showHvacOverlay !== false}
              onChange={(e) => onUpdateLayers({ showHvacOverlay: e.target.checked })}
              className="accent-emerald-600"
            />
          </label>

          <div className="space-y-1.5">
            <label
              className={`flex items-center justify-between text-xs ${
                floorCount < 2 ? 'text-slate-400 cursor-not-allowed' : 'text-slate-700 cursor-pointer'
              }`}
            >
              <span>Adjacent floor ghost overlay</span>
              <input
                type="checkbox"
                data-testid="toggle-adjacent-floor-ghost-checkbox"
                disabled={floorCount < 2}
                checked={Boolean(layers.showAdjacentFloorGhost && floorCount >= 2)}
                onChange={(e) =>
                  onUpdateLayers({ showAdjacentFloorGhost: e.target.checked })
                }
                className="accent-indigo-600 disabled:cursor-not-allowed"
              />
            </label>
            {floorCount < 2 ? (
              <p className="text-[11px] text-slate-400">
                Add a second floor to preview rooms directly above or below.
              </p>
            ) : (
              layers.showAdjacentFloorGhost && (
                <div
                  role="group"
                  aria-label="Adjacent floor ghost overlay direction"
                  className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md"
                >
                  {(
                    [
                      { id: 'below', label: 'Below' },
                      { id: 'above', label: 'Above' },
                      { id: 'both', label: 'Both' },
                    ] as const
                  ).map((opt) => {
                    const active = (layers.adjacentFloorGhostMode ?? 'both') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`adjacent-ghost-mode-${opt.id}`}
                        aria-pressed={active}
                        onClick={() =>
                          onUpdateLayers({ adjacentFloorGhostMode: opt.id })
                        }
                        data-tooltip={`Show translucent ghost outline for the floor ${
                          opt.id === 'both' ? 'immediately above and below' : `immediately ${opt.id}`
                        }`}
                        className={`flex-1 px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                          active
                            ? 'bg-white text-slate-900 shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )
            )}
          </div>

          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Drafting grid</span>
            <input
              type="checkbox"
              checked={layers.showGrid}
              onChange={(e) => onUpdateLayers({ showGrid: e.target.checked })}
              className="accent-blue-600"
            />
          </label>

          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Opening group codes (D1, W1)</span>
            <input
              type="checkbox"
              data-testid="toggle-opening-group-codes-checkbox"
              checked={layers.showOpeningGroupCodes !== false}
              onChange={(e) =>
                onUpdateLayers({ showOpeningGroupCodes: e.target.checked })
              }
              className="accent-blue-600"
            />
          </label>

          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span className="font-medium text-slate-900">Master Snap (S)</span>
            <input
              type="checkbox"
              checked={layers.snapEnabled}
              onChange={(e) => onUpdateLayers({ snapEnabled: e.target.checked })}
              className="accent-blue-600"
            />
          </label>

          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Auto-weld corners & miter</span>
            <input
              type="checkbox"
              checked={layers.autoWeldCorners}
              onChange={(e) => onUpdateLayers({ autoWeldCorners: e.target.checked })}
              className="accent-emerald-600"
            />
          </label>

          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Endpoint & T-snap</span>
            <input
              type="checkbox"
              checked={layers.snapToEndpoints}
              onChange={(e) => onUpdateLayers({ snapToEndpoints: e.target.checked })}
              className="accent-blue-600"
            />
          </label>

          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Snap to 25cm grid</span>
            <input
              type="checkbox"
              checked={layers.snapToGrid}
              onChange={(e) => onUpdateLayers({ snapToGrid: e.target.checked })}
              className="accent-blue-600"
            />
          </label>

          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>45° / 90° Ortho lock</span>
            <input
              type="checkbox"
              checked={layers.orthoLock}
              onChange={(e) => onUpdateLayers({ orthoLock: e.target.checked })}
              className="accent-blue-600"
            />
          </label>
        </div>
      </section>

      {/* 6. Wall & Opening Summary */}
      <section className="p-4 space-y-2.5">
        <h2 className="font-display text-xs font-semibold text-slate-900">
          Wall & Opening Totals
        </h2>
        <dl className="space-y-1.5 text-xs">
          <div className="flex items-center justify-between">
            <dt className="text-slate-600">Outer Walls ({outerWalls.length})</dt>
            <dd className="font-mono tabular-nums font-medium text-slate-900">
              {formatDimension(
                outerLenPx,
                calibration.pxPerMeter,
                calibration.unit,
                calibration.isCalibrated
              )}
            </dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-slate-600">Inner Partitions ({innerWalls.length})</dt>
            <dd className="font-mono tabular-nums font-medium text-slate-900">
              {formatDimension(
                innerLenPx,
                calibration.pxPerMeter,
                calibration.unit,
                calibration.isCalibrated
              )}
            </dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-slate-600">Doors / Windows</dt>
            <dd className="font-mono tabular-nums font-medium text-slate-900">
              {doorsCount} / {windowsCount}
            </dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-slate-600">Measure Lines / Areas</dt>
            <dd className="font-mono tabular-nums font-medium text-slate-900">
              {dimensionsCount} / {areaMeasurementsCount}
            </dd>
          </div>
        </dl>
      </section>
    </aside>
  );
};
