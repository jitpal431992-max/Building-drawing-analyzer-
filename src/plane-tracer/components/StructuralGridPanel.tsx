import React, { useState } from 'react';
import {
  Anchor,
  ArrowLeftRight,
  ArrowUpDown,
  GitCompareArrows,
  Grid3X3,
  Plus,
  RefreshCw,
  Trash2,
  Wand2,
} from 'lucide-react';
import type {
  CalibrationState,
  LayerSettings,
  StructuralGrid,
  UnitType,
} from '../types/floorplan';
import { sortAndOptionallyReindex } from '../utils/structuralGrid';

import { formatUnitDecimal } from '../utils/wallOpsAndGroups';

function unitToMeters(value: number, unit: UnitType): number {
  if (unit === 'cm') return value / 100;
  if (unit === 'mm') return value / 1000;
  if (unit === 'ft') return value / 3.28084;
  return value;
}

function formatUnitValue(meters: number, unit: UnitType): string {
  return formatUnitDecimal(meters, unit);
}

interface StructuralGridPanelProps {
  floorName: string;
  floorCount: number;
  isReferenceFloor: boolean;
  referenceFloorName: string;
  referencePxPerMeter: number;
  grid: StructuralGrid;
  calibration: CalibrationState;
  layers: LayerSettings;
  onUpdateLayers: (patch: Partial<LayerSettings>) => void;
  onAutoGenerate: (spacingMeters: number) => void;
  onGenerateFromWalls: () => void;
  onAddLine: (axis: 'vertical' | 'horizontal') => void;
  onRemoveLine: (axis: 'vertical' | 'horizontal', lineId: string) => void;
  onFlipAxis: (axis: 'vertical' | 'horizontal') => void;
  onSetBaySpacing: (
    axis: 'vertical' | 'horizontal',
    bayIndex: number,
    spacingMeters: number
  ) => void;
  onSetUniformSpacing: (
    axis: 'vertical' | 'horizontal',
    spacingMeters: number
  ) => void;
  onClearGrid: () => void;
  onOpenAlignModal: () => void;
  onSetAsReferenceFloor: () => void;
  onSyncAllFloorsToReference: () => void;
  onSyncFromReferenceFloor: () => void;
}

export const StructuralGridPanel: React.FC<StructuralGridPanelProps> = ({
  floorName,
  floorCount,
  isReferenceFloor,
  referenceFloorName,
  referencePxPerMeter,
  grid,
  calibration,
  layers,
  onUpdateLayers,
  onAutoGenerate,
  onGenerateFromWalls,
  onAddLine,
  onRemoveLine,
  onFlipAxis,
  onSetBaySpacing,
  onSetUniformSpacing,
  onClearGrid,
  onOpenAlignModal,
  onSetAsReferenceFloor,
  onSyncAllFloorsToReference,
  onSyncFromReferenceFloor,
}) => {
  const unit = calibration.unit;
  const [defaultSpacingDraft, setDefaultSpacingDraft] = useState<string>(() =>
    formatUnitValue(grid.defaultSpacingMeters || 3, unit)
  );
  const [activeAxisTab, setActiveAxisTab] = useState<'vertical' | 'horizontal'>('vertical');

  const cols = sortAndOptionallyReindex(grid.verticalLines, 'vertical', false);
  const rows = sortAndOptionallyReindex(grid.horizontalLines, 'horizontal', false);
  const hasGrid = cols.length > 0 || rows.length > 0;
  const activeLines = activeAxisTab === 'vertical' ? cols : rows;
  const isVisible = layers.showStructuralGrid !== false && grid.enabled;
  const isVerticalReversed = Boolean(grid.reverseVertical);
  const isHorizontalReversed = Boolean(grid.reverseHorizontal);

  const parseDraftMeters = (): number => {
    const parsed = parseFloat(defaultSpacingDraft);
    if (!Number.isFinite(parsed) || parsed <= 0) return grid.defaultSpacingMeters || 3;
    return Math.max(0.2, Math.min(200, unitToMeters(parsed, unit)));
  };

  const summaryText = hasGrid
    ? `${cols.length} col${cols.length === 1 ? '' : 's'}${
        cols.length > 0 ? ` (${cols[0].label}–${cols[cols.length - 1].label})` : ''
      } · ${rows.length} row${rows.length === 1 ? '' : 's'}${
        rows.length > 0 ? ` (${rows[0].label}–${rows[rows.length - 1].label})` : ''
      }`
    : 'No grid axes placed';

  return (
    <section
      className="p-4 border-b border-slate-200 space-y-3"
      data-testid="structural-grid-panel"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Grid3X3 className="w-3.5 h-3.5 text-slate-600 shrink-0" />
            <h2 className="font-display text-xs font-semibold text-slate-900 truncate">
              Structural Grid · {floorName}
            </h2>
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
            {summaryText}
          </p>
        </div>

        <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer shrink-0 whitespace-nowrap pt-0.5">
          <input
            type="checkbox"
            data-testid="toggle-structural-grid-checkbox"
            checked={isVisible}
            onChange={(e) => {
              onUpdateLayers({ showStructuralGrid: e.target.checked });
            }}
            className="accent-blue-600"
          />
          <span>Show</span>
        </label>
      </div>

      {/* Reference Floor Datum Strip */}
      <div
        data-testid="reference-floor-datum-strip"
        className="rounded-md border border-slate-200 bg-slate-50/80 px-2.5 py-2 space-y-1.5"
      >
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1 font-medium text-slate-800 min-w-0">
            <Anchor className="w-3 h-3 text-blue-600 shrink-0" />
            <span className="truncate">
              {isReferenceFloor
                ? 'Reference datum for all floors'
                : `Ref: ${referenceFloorName}`}
            </span>
          </span>
          <span className="font-mono tabular-nums text-[10px] text-slate-500 shrink-0">
            {referencePxPerMeter.toFixed(1)} px/m
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {isReferenceFloor ? (
            <button
              type="button"
              data-testid="panel-sync-all-floors-btn"
              onClick={onSyncAllFloorsToReference}
              disabled={floorCount < 2}
              data-tooltip={
                floorCount < 2
                  ? 'Add another floor to share this floor’s scale and grid layout'
                  : `Apply ${floorName}’s scale, sheet size, and grid lines to all other floors`
              }
              className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-medium text-blue-700 bg-white border border-blue-200 hover:bg-blue-50 rounded transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <RefreshCw className="w-3 h-3 shrink-0" />
              <span>Sync Scale &amp; Grid to All Floors</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                data-testid="panel-sync-from-ref-btn"
                onClick={onSyncFromReferenceFloor}
                data-tooltip={`Pull ${referenceFloorName}’s scale, sheet size, and structural grid layout onto ${floorName}`}
                className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-medium text-blue-700 bg-white border border-blue-200 hover:bg-blue-50 rounded transition-colors whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className="w-3 h-3 shrink-0" />
                <span>Sync from Ref</span>
              </button>
              <button
                type="button"
                data-testid="panel-set-ref-btn"
                onClick={onSetAsReferenceFloor}
                data-tooltip={`Make ${floorName} the reference floor for scale and grid across all other floors`}
                className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded transition-colors whitespace-nowrap cursor-pointer"
              >
                Set as Ref
              </button>
            </>
          )}
        </div>
      </div>

      {/* Default bay spacing + quick generate */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5">
          <label
            htmlFor="structural-grid-spacing-input"
            className="text-[11px] text-slate-600 whitespace-nowrap shrink-0"
          >
            Bay spacing
          </label>
          <input
            id="structural-grid-spacing-input"
            data-testid="structural-grid-spacing-input"
            type="number"
            step="any"
            min="0.1"
            value={defaultSpacingDraft}
            onChange={(e) => setDefaultSpacingDraft(e.target.value)}
            className="w-20 px-2 py-1 text-xs font-mono tabular-nums border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <span className="text-[11px] font-mono text-slate-500 shrink-0">{unit}</span>
          <button
            type="button"
            data-testid="auto-generate-grid-btn"
            onClick={() => onAutoGenerate(parseDraftMeters())}
            data-tooltip="Auto-generate evenly spaced numbered columns (1, 2, 3...) and lettered rows (A, B, C...) over this floor"
            className="ml-auto inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-white bg-slate-900 hover:bg-slate-800 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Wand2 className="w-3 h-3" />
            <span>Auto Grid</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="grid-from-walls-btn"
            onClick={onGenerateFromWalls}
            data-tooltip="Place grid lines along existing outer and major inner wall centerlines"
            className="flex-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded transition-colors whitespace-nowrap cursor-pointer"
          >
            From Walls
          </button>
          <button
            type="button"
            data-testid="inspector-align-grid-btn"
            onClick={onOpenAlignModal}
            disabled={floorCount < 2}
            data-tooltip={
              floorCount < 2
                ? 'Add a second floor first to align rooms and scale across floors'
                : 'Map this floor’s grid lines to another floor to align room positions and scale'
            }
            className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-medium text-blue-700 bg-blue-50/70 border border-blue-200 hover:bg-blue-100/70 rounded transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <GitCompareArrows className="w-3 h-3 shrink-0" />
            <span>Align to Floor</span>
          </button>
        </div>
      </div>

      {/* Axis editor */}
      {hasGrid && (
        <div className="space-y-2 pt-1 border-t border-slate-100">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
              <button
                type="button"
                data-testid="grid-axis-tab-vertical"
                aria-pressed={activeAxisTab === 'vertical'}
                onClick={() => setActiveAxisTab('vertical')}
                data-tooltip="Edit numbered column grid lines across the top (1, 2, 3...)"
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  activeAxisTab === 'vertical'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Top ({cols.length > 0 ? `${cols[0].label}→${cols[cols.length - 1].label}` : '0'})
              </button>
              <button
                type="button"
                data-testid="grid-axis-tab-horizontal"
                aria-pressed={activeAxisTab === 'horizontal'}
                onClick={() => setActiveAxisTab('horizontal')}
                data-tooltip="Edit lettered row grid lines down the left side (A, B, C...)"
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  activeAxisTab === 'horizontal'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Side ({rows.length > 0 ? `${rows[0].label}→${rows[rows.length - 1].label}` : '0'})
              </button>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                data-testid="grid-apply-uniform-btn"
                onClick={() => onSetUniformSpacing(activeAxisTab, parseDraftMeters())}
                data-tooltip={`Space all ${
                  activeAxisTab === 'vertical' ? 'numbered columns' : 'lettered rows'
                } evenly using the bay spacing above`}
                className="px-1.5 py-1 text-[10px] font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                Even
              </button>
              <button
                type="button"
                data-testid="grid-add-line-btn"
                onClick={() => onAddLine(activeAxisTab)}
                data-tooltip={`Add the next ${
                  activeAxisTab === 'vertical' ? 'numbered column line' : 'lettered row line'
                }`}
                className="inline-flex items-center gap-0.5 px-1.5 py-1 text-[10px] font-medium text-blue-700 bg-white border border-blue-200 rounded hover:bg-blue-50 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3 h-3" />
                <span>Add</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="grid-flip-vertical-btn"
              aria-pressed={isVerticalReversed}
              disabled={cols.length < 2}
              onClick={() => onFlipAxis('vertical')}
              data-tooltip="Flip column grid line numbering between left-to-right (1→N) and right-to-left (N→1)"
              className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 text-[10px] font-medium border rounded transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${
                isVerticalReversed
                  ? 'bg-blue-50 text-blue-700 border-blue-300 hover:bg-blue-100'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <ArrowLeftRight className="w-3 h-3 shrink-0" />
              <span>Cols: {isVerticalReversed ? 'Right → Left' : 'Left → Right'}</span>
            </button>
            <button
              type="button"
              data-testid="grid-flip-horizontal-btn"
              aria-pressed={isHorizontalReversed}
              disabled={rows.length < 2}
              onClick={() => onFlipAxis('horizontal')}
              data-tooltip="Flip row grid line lettering between top-to-bottom (A→Z) and bottom-to-top (Z→A)"
              className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 text-[10px] font-medium border rounded transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${
                isHorizontalReversed
                  ? 'bg-blue-50 text-blue-700 border-blue-300 hover:bg-blue-100'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <ArrowUpDown className="w-3 h-3 shrink-0" />
              <span>Rows: {isHorizontalReversed ? 'Down → Up' : 'Up → Down'}</span>
            </button>
          </div>

          <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded">
            {activeLines.map((line, idx) => {
              const nextLine = activeLines[idx + 1];
              const bayMeters = nextLine
                ? Math.max(0, (nextLine.positionPx - line.positionPx) / Math.max(10, calibration.pxPerMeter))
                : null;
              return (
                <div
                  key={line.id}
                  className="px-2 py-1 flex items-center justify-between gap-2 text-[11px] bg-white hover:bg-slate-50"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="min-w-5 h-5 px-1 rounded-full border border-slate-400 bg-white text-slate-900 font-mono font-semibold text-[10px] inline-flex items-center justify-center shrink-0">
                      {line.label}
                    </span>
                    {nextLine && bayMeters !== null ? (
                      <div className="flex items-center gap-1 min-w-0">
                        <span className="text-slate-400 font-mono text-[10px]">
                          →{nextLine.label}:
                        </span>
                        <input
                          type="number"
                          step="any"
                          min="0.1"
                          aria-label={`Spacing from ${line.label} to ${nextLine.label} in ${unit}`}
                          data-testid={`grid-bay-input-${activeAxisTab}-${idx}`}
                          defaultValue={formatUnitValue(bayMeters, unit)}
                          key={`${line.id}-${nextLine.id}-${Math.round(bayMeters * 100)}-${unit}`}
                          onBlur={(e) => {
                            const parsed = parseFloat(e.target.value);
                            if (Number.isFinite(parsed) && parsed > 0) {
                              onSetBaySpacing(
                                activeAxisTab,
                                idx,
                                unitToMeters(parsed, unit)
                              );
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              (e.target as HTMLInputElement).blur();
                            }
                          }}
                          className="w-14 px-1 py-0.5 text-[11px] font-mono tabular-nums border border-slate-200 rounded focus:outline-none focus:ring-1 focus:ring-blue-600"
                        />
                        <span className="text-[10px] font-mono text-slate-400">{unit}</span>
                      </div>
                    ) : (
                      <span className="text-[10px] font-mono text-slate-400">End axis</span>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove grid line ${line.label}`}
                    data-testid={`grid-remove-line-${activeAxisTab}-${line.label}`}
                    onClick={() => onRemoveLine(activeAxisTab, line.id)}
                    data-tooltip={`Remove grid line ${line.label} and renumber remaining lines`}
                    className="p-0.5 text-slate-400 hover:text-red-600 rounded cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                data-testid="snap-to-structural-grid-checkbox"
                checked={Boolean(layers.snapToStructuralGrid)}
                onChange={(e) =>
                  onUpdateLayers({ snapToStructuralGrid: e.target.checked })
                }
                className="accent-blue-600"
              />
              <span>Snap walls to grid axes</span>
            </label>

            <button
              type="button"
              data-testid="clear-structural-grid-btn"
              onClick={onClearGrid}
              data-tooltip="Clear all numbered and lettered grid lines on this floor"
              className="text-[11px] text-slate-500 hover:text-red-600 cursor-pointer whitespace-nowrap"
            >
              Clear Grid
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
