export type WallKind = 'outer' | 'inner';

export type OpeningKind = 'door' | 'window';

export type UnitType = 'm' | 'cm' | 'mm' | 'ft';

export type ToolMode =
  | 'select'
  | 'multi-select'
  | 'outer-wall'
  | 'inner-wall'
  | 'cut-line'
  | 'door'
  | 'window'
  | 'dimension'
  | 'area'
  | 'calibrate'
  | 'label'
  | 'pan';

export type CutLineMode = 'split' | 'gap';
export type CutWallFilter = 'all' | 'outer' | 'inner';

export type LabelMode = 'auto' | 'manual' | 'both';

export interface Point {
  x: number;
  y: number;
}

export interface ActiveWallPoint {
  wallId: string;
  endpoint: 'start' | 'end';
}

export interface WallSegment {
  id: string;
  start: Point;
  end: Point;
  kind: WallKind;
  /** Wall thickness in meters (e.g. 0.24 for outer, 0.11 for inner) */
  thicknessMeters: number;
  /** Show calibrated dimension label on this wall */
  showDimension: boolean;
  /** Optional manual override or note for this wall */
  customLabel?: string;
}

export type DoorVariant = 'single' | 'double';

export interface WallOpening {
  id: string;
  wallId: string;
  /** Normalized parameter 0..1 along wall from start to end */
  t: number;
  kind: OpeningKind;
  /** Width in meters (e.g. 0.90 for door, 1.20 for window) */
  widthMeters: number;
  /** Height in meters (e.g. 2.10 for door, 1.20 for window) */
  heightMeters?: number;
  /** Sill height from floor in meters (windows, e.g. 0.90) */
  sillHeightMeters?: number;
  /** Swing direction perpendicular to wall (+1 or -1) */
  swingSide: 1 | -1;
  /** Single leaf or double leaf door */
  doorVariant?: DoorVariant;
  /** Which end of the opening holds the door hinge ('start' or 'end') */
  hingeEnd?: 'start' | 'end';
  /** Door orientation rotation in 90-degree steps (0, 90, 180, 270) */
  rotationDeg?: number;
  /** Optional user-assigned group code overriding automatic dimension grouping */
  manualGroupCode?: string;
}

export interface OpeningPreset {
  id: string;
  code: string;
  kind: OpeningKind;
  widthMeters: number;
  heightMeters: number;
  sillHeightMeters: number;
  doorVariant?: DoorVariant;
}

export interface OpeningGroupSizeOption {
  widthMeters: number;
  heightMeters: number;
  sillHeightMeters: number;
  doorVariant?: DoorVariant;
  count: number;
}

export interface OpeningDefaults {
  doorWidthMeters: number;
  doorHeightMeters: number;
  windowWidthMeters: number;
  windowHeightMeters: number;
  windowSillMeters: number;
}

export interface WallLineWeights {
  outerMm: number;
  innerMm: number;
}

export interface PlanLabel {
  id: string;
  position: Point;
  text: string;
  subtext?: string;
  source: 'auto' | 'manual';
  kind: 'room' | 'callout';
  fontSize?: number;
}

export interface DetectedRoom {
  id: string;
  /** Centerline room boundary polygon */
  polygon: Point[];
  /** Inner-wall-to-inner-wall carpet boundary polygon (inset by enclosing wall half-thicknesses) */
  carpetPolygon: Point[];
  centroid: Point;
  /** Net carpet area in m² (inner wall to inner wall minus enclosing wall thicknesses) */
  areaMetersSq: number;
  /** Centerline gross area in m² before wall thickness deduction */
  centerlineAreaMetersSq: number;
  widthMeters: number;
  heightMeters: number;
  suggestedName: string;
}

export type CompassDirection = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';

export interface RoomOpeningSummary {
  count: number;
  areaMetersSq: number;
  directions?: CompassDirection[];
}

export type PartitionHvacStatus =
  | 'both-yes'
  | 'one-yes-one-no'
  | 'one-yes-one-untagged'
  | 'both-no'
  | 'one-no-one-untagged'
  | 'single-room-yes'
  | 'single-room-no'
  | 'untagged';

export interface PartitionHvacSpan {
  wallId: string;
  tStart: number;
  tEnd: number;
  start: Point;
  end: Point;
  midpoint: Point;
  roomAId: string | null;
  roomBId: string | null;
  roomAHvac: boolean | undefined;
  roomBHvac: boolean | undefined;
  status: PartitionHvacStatus;
  /** True when at least one side has an explicit HVAC Yes/No tag */
  hasTaggedSide: boolean;
}

export interface RoomPartitionHvacNeighbor {
  wallId: string;
  neighborRoomId: string | null;
  neighborLabel: string;
  neighborHvac: boolean | undefined;
}

export interface RoomCrossFloorLink {
  floorId: string;
  floorName: string;
  roomId: string;
  roomLabel: string;
  gridAddress: string;
  hvac?: boolean;
  /** Overlap ratio (0..1) relative to the smaller room footprint in reference space */
  overlapRatio: number;
}

export interface RoomScheduleRow {
  room: DetectedRoom;
  label: string;
  matchedLabelId?: string;
  dimensionsFormatted: string;
  areaFormatted: string;
  areaMetersSq: number;
  isMeasuredOverride?: boolean;
  areaMeasurementId?: string;
  isStandaloneArea?: boolean;
  outerWallDirections?: CompassDirection[];
  outerWallAreaSqM?: number;
  outerWallAreaByDir?: Partial<Record<CompassDirection, number>>;
  innerWallAreaSqM?: number;
  windowSummary?: RoomOpeningSummary & {
    countByDir?: Partial<Record<CompassDirection, number>>;
    areaByDir?: Partial<Record<CompassDirection, number>>;
  };
  doorSummary?: RoomOpeningSummary;
  /** Explicit HVAC tag: true = Yes, false = No, undefined = Not tagged */
  hvac?: boolean;
  /** Adjacent rooms sharing an inner partition with this room */
  hvacNeighbors?: RoomPartitionHvacNeighbor[];
  /** Structural grid address of this room (e.g. "1–2 / A–B") */
  gridAddress?: string;
  /** Rooms on the floor immediately above sharing the same grid address / footprint */
  aboveRooms?: RoomCrossFloorLink[];
  /** Rooms on the floor immediately below sharing the same grid address / footprint */
  belowRooms?: RoomCrossFloorLink[];
}

export interface DirectionBreakdownEntry {
  direction: CompassDirection;
  outerWallCount: number;
  outerWallAreaSqM: number;
  windowCount: number;
  windowAreaSqM: number;
}

export interface ScheduleSummaryMetrics {
  outerWallCount: number;
  innerWallCount: number;
  outerWallAreaSqM: number;
  innerWallAreaSqM: number;
  outerWallDirections: CompassDirection[];
  outerWallDirectionAreas: Record<CompassDirection, number>;
  outerWallDirectionCounts: Record<CompassDirection, number>;
  windowCount: number;
  windowAreaSqM: number;
  windowDirections: CompassDirection[];
  windowDirectionAreas: Record<CompassDirection, number>;
  windowDirectionCounts: Record<CompassDirection, number>;
  directionBreakdown: DirectionBreakdownEntry[];
  doorCount: number;
  doorAreaSqM: number;
}

export interface CalibrationState {
  isCalibrated: boolean;
  pxPerMeter: number;
  unit: UnitType;
  locked: boolean;
  referenceStart?: Point;
  referenceEnd?: Point;
  referenceMeters?: number;
}

export type AdjacentFloorGhostMode = 'both' | 'below' | 'above';

export interface AdjacentFloorGhostRoom {
  roomId: string;
  label: string;
  polygon: Point[];
  centroid: Point;
  gridAddress: string;
  hvac?: boolean;
}

export interface AdjacentFloorGhostLayer {
  direction: 'above' | 'below';
  floorId: string;
  floorName: string;
  walls: WallSegment[];
  rooms: AdjacentFloorGhostRoom[];
}

export interface LayerSettings {
  showUnderlay: boolean;
  underlayOpacity: number;
  showGrid: boolean;
  showOuterWalls: boolean;
  showInnerWalls: boolean;
  showOpenings: boolean;
  showDimensions: boolean;
  showRoomLabels: boolean;
  showManualLabels: boolean;
  showWallThickness: boolean;
  showHvacOverlay?: boolean;
  showStructuralGrid?: boolean;
  snapToStructuralGrid?: boolean;
  showAdjacentFloorGhost?: boolean;
  adjacentFloorGhostMode?: AdjacentFloorGhostMode;
  showOpeningGroupCodes?: boolean;
  snapEnabled: boolean;
  snapToGrid: boolean;
  snapToEndpoints: boolean;
  autoWeldCorners: boolean;
  orthoLock: boolean;
}

export interface SnapResult {
  point: Point;
  snapType: 'none' | 'endpoint' | 'midpoint' | 'segment' | 'grid' | 'ortho' | 'axis';
  snappedWallId?: string;
  welded?: boolean;
  guideLines?: Array<{ from: Point; to: Point }>;
}

export interface DrawingTextHint {
  text: string;
  position: Point;
}

export interface ManualDimension {
  id: string;
  start: Point;
  end: Point;
  label?: string;
}

export interface AreaMeasurement {
  id: string;
  points: Point[];
  label?: string;
  /** Linked DetectedRoom id whose Room Schedule area is updated, or null for standalone row */
  targetRoomId?: string | null;
}

export interface GridAxisLine {
  id: string;
  label: string;
  /** Position along the perpendicular axis in floor-local canvas pixels */
  positionPx: number;
}

export interface StructuralGrid {
  enabled: boolean;
  /** Vertical lines labeled with numbers across the top axis (1, 2, 3...) */
  verticalLines: GridAxisLine[];
  /** Horizontal lines labeled with letters down the left axis (A, B, C...) */
  horizontalLines: GridAxisLine[];
  /** Nominal bay spacing in meters used when auto-generating or adding lines */
  defaultSpacingMeters: number;
  /** When true, vertical column labels count right-to-left (N...2, 1) */
  reverseVertical?: boolean;
  /** When true, horizontal row labels count bottom-to-top (...C, B, A) */
  reverseHorizontal?: boolean;
}

export interface FloorPlanLevel {
  id: string;
  name: string;
  walls: WallSegment[];
  openings: WallOpening[];
  dimensions: ManualDimension[];
  areaMeasurements: AreaMeasurement[];
  labels: PlanLabel[];
  calibration: CalibrationState;
  underlayDataUrl: string | null;
  underlaySize: { width: number; height: number };
  drawingTextHints: DrawingTextHint[];
  roomHvacTags: Record<string, boolean>;
  structuralGrid?: StructuralGrid;
  pdfMeta?: {
    fileName: string;
    pageNumber: number;
    pageCount: number;
  } | null;
}

export interface OpeningGroupSummary {
  signature: string;
  code: string;
  isCustomCode: boolean;
  isManualGroup?: boolean;
  kind: OpeningKind;
  widthMeters: number;
  heightMeters: number;
  sillHeightMeters: number;
  doorVariant?: DoorVariant;
  count: number;
  areaPerUnitSqM: number;
  totalAreaSqM: number;
  openingIds: string[];
  distinctSizes?: OpeningGroupSizeOption[];
}

export interface ClipboardOpeningPayload {
  type: 'opening';
  kind: OpeningKind;
  widthMeters: number;
  heightMeters?: number;
  sillHeightMeters?: number;
  swingSide: 1 | -1;
  doorVariant?: DoorVariant;
  hingeEnd?: 'start' | 'end';
  rotationDeg?: number;
  groupCode: string;
  manualGroupCode?: string;
}

export interface ClipboardWallItem {
  dxStart: number;
  dyStart: number;
  dxEnd: number;
  dyEnd: number;
  kind: WallKind;
  thicknessMeters: number;
  showDimension: boolean;
  customLabel?: string;
}

export interface ClipboardHostedOpeningItem {
  wallIndex: number;
  t: number;
  kind: OpeningKind;
  widthMeters: number;
  heightMeters?: number;
  sillHeightMeters?: number;
  swingSide: 1 | -1;
  doorVariant?: DoorVariant;
  hingeEnd?: 'start' | 'end';
  rotationDeg?: number;
  manualGroupCode?: string;
}

export interface ClipboardWallSectionPayload {
  type: 'walls';
  anchor: Point;
  walls: ClipboardWallItem[];
  openings: ClipboardHostedOpeningItem[];
  sourceFloorName: string;
}

export type WorkspaceClipboard = ClipboardOpeningPayload | ClipboardWallSectionPayload;

export interface FloorPlanProject {
  walls: WallSegment[];
  openings: WallOpening[];
  labels: PlanLabel[];
  dimensions?: ManualDimension[];
  areaMeasurements?: AreaMeasurement[];
  calibration: CalibrationState;
  labelMode: LabelMode;
  layers: LayerSettings;
  northAngleDeg?: number;
  floors?: FloorPlanLevel[];
  activeFloorId?: string;
  referenceFloorId?: string;
  roomHvacTags?: Record<string, boolean>;
  openingGroupCodes?: Record<string, string>;
  openingPresets?: OpeningPreset[];
}
