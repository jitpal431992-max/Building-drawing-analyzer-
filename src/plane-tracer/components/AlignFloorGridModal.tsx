import React, { useEffect, useMemo, useState } from 'react';
import { GitCompareArrows, Wand2, X } from 'lucide-react';
import type { FloorPlanLevel, StructuralGrid } from '../types/floorplan';
import { metersToUnit } from '../utils/geometry';
import {
  computeGridAlignmentTransform,
  hasStructuralGridLines,
  type GridAlignmentResult,
} from '../utils/structuralGrid';

export interface AlignFloorGridRequest {
  referenceFloorId: string;
  transform: GridAlignmentResult;
  scaleMode: 'uniform' | 'independent' | 'none';
  transformWalls: boolean;
  transformDimensionsAndAreas: boolean;
  transformLabels: boolean;
  syncReferenceCalibration: boolean;
}

export interface GridPreviewOverlayState {
  referenceFloorId: string;
  referenceFloorName: string;
  transform: GridAlignmentResult | null;
}

interface AlignFloorGridModalProps {
  floors: FloorPlanLevel[];
  activeFloor: FloorPlanLevel;
  defaultReferenceFloorId?: string;
  onAutoGenerateGridForFloor: (floorId: string) => void;
  onPreviewChange: (preview: GridPreviewOverlayState | null) => void;
  onApply: (req: AlignFloorGridRequest) => void;
  onClose: () => void;
}

function formatOffset(px: number, pxPerMeter: number, unit: FloorPlanLevel['calibration']['unit']): string {
  const m = px / Math.max(10, pxPerMeter);
  const val = metersToUnit(m, unit);
  const sign = val > 0.005 ? '+' : '';
  if (unit === 'mm') return `${sign}${Math.round(val)} ${unit}`;
  if (unit === 'cm') return `${sign}${val.toFixed(1)} ${unit}`;
  return `${sign}${val.toFixed(2)} ${unit}`;
}

export const AlignFloorGridModal: React.FC<AlignFloorGridModalProps> = ({
  floors,
  activeFloor,
  defaultReferenceFloorId,
  onAutoGenerateGridForFloor,
  onPreviewChange,
  onApply,
  onClose,
}) => {
  const referenceCandidates = useMemo(
    () => floors.filter((f) => f.id !== activeFloor.id),
    [activeFloor.id, floors]
  );

  const [referenceFloorId, setReferenceFloorId] = useState<string>(() => {
    if (
      defaultReferenceFloorId &&
      referenceCandidates.some((f) => f.id === defaultReferenceFloorId)
    ) {
      return defaultReferenceFloorId;
    }
    return referenceCandidates[0]?.id ?? '';
  });
  const referenceFloor =
    floors.find((f) => f.id === referenceFloorId) ?? referenceCandidates[0];

  const srcGrid: StructuralGrid | undefined = activeFloor.structuralGrid;
  const refGrid: StructuralGrid | undefined = referenceFloor?.structuralGrid;

  const [anchorColSrcId, setAnchorColSrcId] = useState<string>('');
  const [anchorColRefId, setAnchorColRefId] = useState<string>('');
  const [anchorRowSrcId, setAnchorRowSrcId] = useState<string>('');
  const [anchorRowRefId, setAnchorRowRefId] = useState<string>('');

  const [spanColSrcId, setSpanColSrcId] = useState<string>('');
  const [spanColRefId, setSpanColRefId] = useState<string>('');
  const [spanRowSrcId, setSpanRowSrcId] = useState<string>('');
  const [spanRowRefId, setSpanRowRefId] = useState<string>('');

  const [scaleMode, setScaleMode] = useState<'uniform' | 'independent' | 'none'>('uniform');
  const [transformWalls, setTransformWalls] = useState(true);
  const [transformDimensionsAndAreas, setTransformDimensionsAndAreas] = useState(true);
  const [transformLabels, setTransformLabels] = useState(true);
  const [syncReferenceCalibration, setSyncReferenceCalibration] = useState(true);
  const [showGhostPreview, setShowGhostPreview] = useState(true);

  // Sync sensible default mappings whenever floors or grids change
  useEffect(() => {
    const sCols = srcGrid?.verticalLines ?? [];
    const rCols = refGrid?.verticalLines ?? [];
    const sRows = srcGrid?.horizontalLines ?? [];
    const rRows = refGrid?.horizontalLines ?? [];

    if (!sCols.some((c) => c.id === anchorColSrcId)) setAnchorColSrcId(sCols[0]?.id ?? '');
    if (!rCols.some((c) => c.id === anchorColRefId)) setAnchorColRefId(rCols[0]?.id ?? '');
    if (!sRows.some((r) => r.id === anchorRowSrcId)) setAnchorRowSrcId(sRows[0]?.id ?? '');
    if (!rRows.some((r) => r.id === anchorRowRefId)) setAnchorRowRefId(rRows[0]?.id ?? '');

    if (!sCols.some((c) => c.id === spanColSrcId)) {
      setSpanColSrcId(sCols.length > 1 ? sCols[sCols.length - 1].id : '');
    }
    if (!rCols.some((c) => c.id === spanColRefId)) {
      setSpanColRefId(rCols.length > 1 ? rCols[rCols.length - 1].id : '');
    }
    if (!sRows.some((r) => r.id === spanRowSrcId)) {
      setSpanRowSrcId(sRows.length > 1 ? sRows[sRows.length - 1].id : '');
    }
    if (!rRows.some((r) => r.id === spanRowRefId)) {
      setSpanRowRefId(rRows.length > 1 ? rRows[rRows.length - 1].id : '');
    }
  }, [
    anchorColRefId,
    anchorColSrcId,
    anchorRowRefId,
    anchorRowSrcId,
    refGrid,
    spanColRefId,
    spanColSrcId,
    spanRowRefId,
    spanRowSrcId,
    srcGrid,
  ]);

  const srcHasGrid =
    hasStructuralGridLines(srcGrid) &&
    (srcGrid?.verticalLines.length ?? 0) > 0 &&
    (srcGrid?.horizontalLines.length ?? 0) > 0;
  const refHasGrid =
    hasStructuralGridLines(refGrid) &&
    (refGrid?.verticalLines.length ?? 0) > 0 &&
    (refGrid?.horizontalLines.length ?? 0) > 0;

  const computed = useMemo<GridAlignmentResult>(() => {
    if (!srcGrid || !refGrid || !srcHasGrid || !refHasGrid) {
      return {
        valid: false,
        reason: 'Both floors need at least one numbered column and one lettered row.',
        srcAnchor: { x: 0, y: 0 },
        refAnchor: { x: 0, y: 0 },
        offsetX: 0,
        offsetY: 0,
        scaleX: 1,
        scaleY: 1,
      };
    }
    return computeGridAlignmentTransform({
      sourceGrid: srcGrid,
      referenceGrid: refGrid,
      anchorColSourceId: anchorColSrcId,
      anchorColRefId: anchorColRefId,
      anchorRowSourceId: anchorRowSrcId,
      anchorRowRefId: anchorRowRefId,
      spanColSourceId: spanColSrcId || undefined,
      spanColRefId: spanColRefId || undefined,
      spanRowSourceId: spanRowSrcId || undefined,
      spanRowRefId: spanRowRefId || undefined,
      scaleMode,
    });
  }, [
    anchorColRefId,
    anchorColSrcId,
    anchorRowRefId,
    anchorRowSrcId,
    refGrid,
    refHasGrid,
    scaleMode,
    spanColRefId,
    spanColSrcId,
    spanRowRefId,
    spanRowSrcId,
    srcGrid,
    srcHasGrid,
  ]);

  // Publish live ghost reference overlay onto canvas while modal is open
  useEffect(() => {
    if (!showGhostPreview || !referenceFloor) {
      onPreviewChange(null);
      return;
    }
    onPreviewChange({
      referenceFloorId: referenceFloor.id,
      referenceFloorName: referenceFloor.name,
      transform: computed.valid ? computed : null,
    });
  }, [computed, onPreviewChange, referenceFloor, showGhostPreview]);

  useEffect(() => {
    return () => {
      onPreviewChange(null);
    };
  }, [onPreviewChange]);

  const refUnit = referenceFloor?.calibration.unit ?? activeFloor.calibration.unit;
  const refPxPerMeter = referenceFloor?.calibration.pxPerMeter ?? activeFloor.calibration.pxPerMeter;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!computed.valid || !referenceFloor) return;
    onApply({
      referenceFloorId: referenceFloor.id,
      transform: computed,
      scaleMode,
      transformWalls,
      transformDimensionsAndAreas,
      transformLabels,
      syncReferenceCalibration,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="align-grid-modal-title"
      data-testid="align-floor-grid-modal"
      className="fixed inset-0 z-50 flex items-center justify-end bg-slate-900/25 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md bg-white rounded-lg border border-slate-200 shadow-xl overflow-hidden mr-2"
      >
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <GitCompareArrows className="w-4 h-4 text-blue-600 shrink-0" />
            <h2
              id="align-grid-modal-title"
              className="font-display text-sm font-semibold text-slate-900 truncate"
            >
              Align {activeFloor.name} to Floor Grid
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close floor grid alignment dialog"
            data-tooltip="Close alignment dialog without changing positions or scale"
            className="p-1 text-slate-500 hover:text-slate-800 rounded hover:bg-slate-200/70 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 max-h-[76vh] overflow-y-auto">
          {/* Reference floor selector */}
          <div className="space-y-1.5">
            <label
              htmlFor="align-reference-floor-select"
              className="block text-xs font-semibold text-slate-800"
            >
              Reference Floor (Locked Target)
            </label>
            <select
              id="align-reference-floor-select"
              data-testid="align-reference-floor-select"
              value={referenceFloor?.id ?? ''}
              onChange={(e) => setReferenceFloorId(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {referenceCandidates.map((f) => {
                const vc = f.structuralGrid?.verticalLines.length ?? 0;
                const hc = f.structuralGrid?.horizontalLines.length ?? 0;
                return (
                  <option key={f.id} value={f.id}>
                    {f.name} ({vc} cols · {hc} rows · {f.calibration.pxPerMeter.toFixed(1)} px/m)
                  </option>
                );
              })}
            </select>
          </div>

          {/* Setup prompts if either floor lacks a grid */}
          {(!srcHasGrid || !refHasGrid) && (
            <div className="rounded-md border border-amber-200 bg-amber-50 p-3 space-y-2 text-xs text-amber-900">
              <p>
                Both floors need numbered column lines and lettered row lines to map positions and scale.
              </p>
              <div className="flex flex-wrap gap-2">
                {!refHasGrid && referenceFloor && (
                  <button
                    type="button"
                    data-testid="align-generate-ref-grid-btn"
                    onClick={() => onAutoGenerateGridForFloor(referenceFloor.id)}
                    data-tooltip={`Auto-generate a numbered and lettered grid for ${referenceFloor.name}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-white bg-slate-900 hover:bg-slate-800 rounded cursor-pointer"
                  >
                    <Wand2 className="w-3 h-3" />
                    <span>Auto-Grid {referenceFloor.name}</span>
                  </button>
                )}
                {!srcHasGrid && (
                  <button
                    type="button"
                    data-testid="align-generate-src-grid-btn"
                    onClick={() => onAutoGenerateGridForFloor(activeFloor.id)}
                    data-tooltip={`Auto-generate a numbered and lettered grid for ${activeFloor.name}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-white bg-blue-600 hover:bg-blue-700 rounded cursor-pointer"
                  >
                    <Wand2 className="w-3 h-3" />
                    <span>Auto-Grid {activeFloor.name}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {srcHasGrid && refHasGrid && referenceFloor && (
            <>
              {/* Anchor mapping */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                  <span className="text-xs font-semibold text-slate-800">
                    Anchor Intersection (Position)
                  </span>
                  <span className="text-[11px] text-slate-500 font-mono truncate max-w-full">
                    {activeFloor.name} → {referenceFloor.name}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <span className="text-[11px] text-slate-600">Column (Number)</span>
                    <div className="flex items-center gap-1">
                      <select
                        aria-label="Active floor anchor column"
                        data-testid="align-anchor-col-src"
                        value={anchorColSrcId}
                        onChange={(e) => setAnchorColSrcId(e.target.value)}
                        className="flex-1 px-2 py-1 text-xs font-mono border border-slate-300 rounded bg-white"
                      >
                        {srcGrid!.verticalLines.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                      <span className="text-slate-400 text-xs">→</span>
                      <select
                        aria-label="Reference floor anchor column"
                        data-testid="align-anchor-col-ref"
                        value={anchorColRefId}
                        onChange={(e) => setAnchorColRefId(e.target.value)}
                        className="flex-1 px-2 py-1 text-xs font-mono border border-slate-300 rounded bg-white"
                      >
                        {refGrid!.verticalLines.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <span className="text-[11px] text-slate-600">Row (Letter)</span>
                    <div className="flex items-center gap-1">
                      <select
                        aria-label="Active floor anchor row"
                        data-testid="align-anchor-row-src"
                        value={anchorRowSrcId}
                        onChange={(e) => setAnchorRowSrcId(e.target.value)}
                        className="flex-1 px-2 py-1 text-xs font-mono border border-slate-300 rounded bg-white"
                      >
                        {srcGrid!.horizontalLines.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                      <span className="text-slate-400 text-xs">→</span>
                      <select
                        aria-label="Reference floor anchor row"
                        data-testid="align-anchor-row-ref"
                        value={anchorRowRefId}
                        onChange={(e) => setAnchorRowRefId(e.target.value)}
                        className="flex-1 px-2 py-1 text-xs font-mono border border-slate-300 rounded bg-white"
                      >
                        {refGrid!.horizontalLines.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              </div>

              {/* Scale mode + second span mapping */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <span className="block text-xs font-semibold text-slate-800">
                  Scale Matching
                </span>
                <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-md">
                  <button
                    type="button"
                    data-testid="align-scale-mode-uniform"
                    aria-pressed={scaleMode === 'uniform'}
                    onClick={() => setScaleMode('uniform')}
                    data-tooltip="Scale evenly in X and Y using the mapped grid span"
                    className={`py-1.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                      scaleMode === 'uniform'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Uniform Scale
                  </button>
                  <button
                    type="button"
                    data-testid="align-scale-mode-independent"
                    aria-pressed={scaleMode === 'independent'}
                    onClick={() => setScaleMode('independent')}
                    data-tooltip="Scale X and Y independently to correct distorted scans"
                    className={`py-1.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                      scaleMode === 'independent'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Stretch X / Y
                  </button>
                  <button
                    type="button"
                    data-testid="align-scale-mode-none"
                    aria-pressed={scaleMode === 'none'}
                    onClick={() => setScaleMode('none')}
                    data-tooltip="Shift position only without resizing walls or rooms"
                    className={`py-1.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                      scaleMode === 'none'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Shift Only
                  </button>
                </div>

                {scaleMode !== 'none' && (
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <span className="text-[11px] text-slate-600">2nd Column (X Span)</span>
                      <div className="flex items-center gap-1">
                        <select
                          aria-label="Active floor span column"
                          data-testid="align-span-col-src"
                          value={spanColSrcId}
                          onChange={(e) => setSpanColSrcId(e.target.value)}
                          className="flex-1 px-2 py-1 text-xs font-mono border border-slate-300 rounded bg-white"
                        >
                          <option value="">None</option>
                          {srcGrid!.verticalLines.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                        <span className="text-slate-400 text-xs">→</span>
                        <select
                          aria-label="Reference floor span column"
                          data-testid="align-span-col-ref"
                          value={spanColRefId}
                          onChange={(e) => setSpanColRefId(e.target.value)}
                          className="flex-1 px-2 py-1 text-xs font-mono border border-slate-300 rounded bg-white"
                        >
                          <option value="">None</option>
                          {refGrid!.verticalLines.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="text-[11px] text-slate-600">2nd Row (Y Span)</span>
                      <div className="flex items-center gap-1">
                        <select
                          aria-label="Active floor span row"
                          data-testid="align-span-row-src"
                          value={spanRowSrcId}
                          onChange={(e) => setSpanRowSrcId(e.target.value)}
                          className="flex-1 px-2 py-1 text-xs font-mono border border-slate-300 rounded bg-white"
                        >
                          <option value="">None</option>
                          {srcGrid!.horizontalLines.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                        <span className="text-slate-400 text-xs">→</span>
                        <select
                          aria-label="Reference floor span row"
                          data-testid="align-span-row-ref"
                          value={spanRowRefId}
                          onChange={(e) => setSpanRowRefId(e.target.value)}
                          className="flex-1 px-2 py-1 text-xs font-mono border border-slate-300 rounded bg-white"
                        >
                          <option value="">None</option>
                          {refGrid!.horizontalLines.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Live computed summary */}
              <div
                data-testid="align-computed-summary"
                className="rounded-md bg-slate-50 border border-slate-200 px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums text-slate-700"
              >
                <span>
                  Shift: {formatOffset(computed.offsetX, refPxPerMeter, refUnit)},{' '}
                  {formatOffset(computed.offsetY, refPxPerMeter, refUnit)}
                </span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span>
                  Scale:{' '}
                  {scaleMode === 'independent'
                    ? `X ${(computed.scaleX * 100).toFixed(1)}% / Y ${(computed.scaleY * 100).toFixed(1)}%`
                    : `${(computed.scaleX * 100).toFixed(1)}%`}
                </span>
              </div>

              {/* Transform toggles */}
              <div className="space-y-1.5 pt-1">
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={transformWalls}
                    onChange={(e) => setTransformWalls(e.target.checked)}
                    className="accent-blue-600"
                  />
                  <span>Move &amp; scale walls, doors, and windows</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={transformDimensionsAndAreas}
                    onChange={(e) => setTransformDimensionsAndAreas(e.target.checked)}
                    className="accent-blue-600"
                  />
                  <span>Move &amp; scale measure lines and area polygons</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={transformLabels}
                    onChange={(e) => setTransformLabels(e.target.checked)}
                    className="accent-blue-600"
                  />
                  <span>Move room and manual labels</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="align-sync-calibration-checkbox"
                    checked={syncReferenceCalibration}
                    onChange={(e) => setSyncReferenceCalibration(e.target.checked)}
                    className="accent-blue-600"
                  />
                  <span>Sync calibration scale &amp; canvas size to {referenceFloor.name}</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-blue-700 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="align-show-ghost-checkbox"
                    checked={showGhostPreview}
                    onChange={(e) => setShowGhostPreview(e.target.checked)}
                    className="accent-blue-600"
                  />
                  <span>Preview {referenceFloor.name} grid &amp; walls on canvas</span>
                </label>
              </div>
            </>
          )}
        </div>

        <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            data-tooltip="Cancel alignment without changing this floor"
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!computed.valid || !srcHasGrid || !refHasGrid}
            data-testid="align-floor-submit-btn"
            data-tooltip="Apply the computed position shift and scale alignment (undoable with Ctrl+Z)"
            className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            Apply Alignment
          </button>
        </div>
      </form>
    </div>
  );
};
