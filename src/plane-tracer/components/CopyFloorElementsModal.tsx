import React, { useMemo, useState } from 'react';
import { ArrowRightLeft, Layers, Plus, X } from 'lucide-react';
import type { FloorPlanLevel } from '../types/floorplan';

export interface CopyFloorElementsRequest {
  sourceFloorId: string;
  targetFloorIds: string[];
  newFloorName?: string;
  includeOuterWalls: boolean;
  includeInnerWalls: boolean;
  includeDoors: boolean;
  includeWindows: boolean;
  mode: 'merge' | 'replace';
  onlySelected: boolean;
  switchToTarget: boolean;
  matchScaleAndCanvas: boolean;
}

interface CopyFloorElementsModalProps {
  floors: FloorPlanLevel[];
  activeFloorId: string;
  selectedWallCount: number;
  selectedOpeningCount: number;
  selectedWallIds: string[];
  selectedOpeningIds: string[];
  onCopy: (req: CopyFloorElementsRequest) => void;
  onClose: () => void;
}

export const CopyFloorElementsModal: React.FC<CopyFloorElementsModalProps> = ({
  floors,
  activeFloorId,
  selectedWallCount,
  selectedOpeningCount,
  selectedWallIds,
  selectedOpeningIds,
  onCopy,
  onClose,
}) => {
  const [sourceFloorId, setSourceFloorId] = useState<string>(activeFloorId);
  const otherFloors = useMemo(
    () => floors.filter((f) => f.id !== sourceFloorId),
    [floors, sourceFloorId]
  );

  const [targetFloorIds, setTargetFloorIds] = useState<string[]>(() =>
    otherFloors.length > 0 ? [otherFloors[0].id] : []
  );
  const [createNewTarget, setCreateNewTarget] = useState<boolean>(
    otherFloors.length === 0
  );
  const [newFloorName, setNewFloorName] = useState<string>(() => {
    const idx = floors.length;
    return idx === 1 ? '1st Floor' : `${idx}th Floor`;
  });

  const [includeOuterWalls, setIncludeOuterWalls] = useState(true);
  const [includeInnerWalls, setIncludeInnerWalls] = useState(true);
  const [includeDoors, setIncludeDoors] = useState(true);
  const [includeWindows, setIncludeWindows] = useState(true);
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [onlySelected, setOnlySelected] = useState(false);
  const [switchToTarget, setSwitchToTarget] = useState(true);
  const [matchScaleAndCanvas, setMatchScaleAndCanvas] = useState(true);

  const hasSelectionOnActive = selectedWallCount + selectedOpeningCount > 0;
  const effectiveOnlySelected =
    onlySelected && hasSelectionOnActive && sourceFloorId === activeFloorId;

  const sourceFloor = floors.find((f) => f.id === sourceFloorId) ?? floors[0];

  const counts = useMemo(() => {
    const wFilter = effectiveOnlySelected ? new Set(selectedWallIds) : null;
    const oFilter = effectiveOnlySelected ? new Set(selectedOpeningIds) : null;
    const outer = sourceFloor.walls.filter(
      (w) => w.kind === 'outer' && (!wFilter || wFilter.has(w.id))
    ).length;
    const inner = sourceFloor.walls.filter(
      (w) => w.kind === 'inner' && (!wFilter || wFilter.has(w.id))
    ).length;
    const doors = sourceFloor.openings.filter(
      (o) => o.kind === 'door' && (!oFilter || oFilter.has(o.id))
    ).length;
    const windows = sourceFloor.openings.filter(
      (o) => o.kind === 'window' && (!oFilter || oFilter.has(o.id))
    ).length;
    return { outer, inner, doors, windows };
  }, [
    effectiveOnlySelected,
    selectedOpeningIds,
    selectedWallIds,
    sourceFloor.openings,
    sourceFloor.walls,
  ]);

  const handleChangeSource = (nextSourceId: string) => {
    setSourceFloorId(nextSourceId);
    const nextOthers = floors.filter((f) => f.id !== nextSourceId);
    setTargetFloorIds((prev) => {
      const kept = prev.filter((id) => id !== nextSourceId);
      if (kept.length > 0) return kept;
      return nextOthers.length > 0 ? [nextOthers[0].id] : [];
    });
    if (nextOthers.length === 0) {
      setCreateNewTarget(true);
    }
    if (nextSourceId !== activeFloorId) {
      setOnlySelected(false);
    }
  };

  const toggleTargetFloor = (floorId: string) => {
    setTargetFloorIds((prev) =>
      prev.includes(floorId) ? prev.filter((id) => id !== floorId) : [...prev, floorId]
    );
  };

  const totalToCopy =
    (includeOuterWalls ? counts.outer : 0) +
    (includeInnerWalls ? counts.inner : 0) +
    (includeDoors ? counts.doors : 0) +
    (includeWindows ? counts.windows : 0);

  const hasValidTarget =
    (createNewTarget && newFloorName.trim().length > 0) || targetFloorIds.length > 0;
  const anyTypeChecked =
    includeOuterWalls || includeInnerWalls || includeDoors || includeWindows;
  const canSubmit = anyTypeChecked && hasValidTarget && totalToCopy > 0;

  const missingHostOuter =
    (includeDoors || includeWindows) &&
    !includeOuterWalls &&
    sourceFloor.openings.some((o) => {
      if ((o.kind === 'door' && !includeDoors) || (o.kind === 'window' && !includeWindows)) {
        return false;
      }
      const host = sourceFloor.walls.find((w) => w.id === o.wallId);
      return host?.kind === 'outer';
    });

  const missingHostInner =
    (includeDoors || includeWindows) &&
    !includeInnerWalls &&
    sourceFloor.openings.some((o) => {
      if ((o.kind === 'door' && !includeDoors) || (o.kind === 'window' && !includeWindows)) {
        return false;
      }
      const host = sourceFloor.walls.find((w) => w.id === o.wallId);
      return host?.kind === 'inner';
    });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    onCopy({
      sourceFloorId,
      targetFloorIds,
      newFloorName: createNewTarget ? newFloorName.trim() : undefined,
      includeOuterWalls,
      includeInnerWalls,
      includeDoors,
      includeWindows,
      mode,
      onlySelected: effectiveOnlySelected,
      switchToTarget,
      matchScaleAndCanvas,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="copy-floor-modal-title"
      data-testid="copy-floor-elements-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md bg-white rounded-lg border border-slate-200 shadow-xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50">
          <div className="flex items-center gap-2 min-w-0">
            <ArrowRightLeft className="w-4 h-4 text-blue-600 shrink-0" />
            <h2
              id="copy-floor-modal-title"
              className="font-display text-sm font-semibold text-slate-900 truncate"
            >
              Copy Floor Elements
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close copy floor elements dialog"
            data-tooltip="Close dialog without copying"
            className="p-1 text-slate-500 hover:text-slate-800 rounded hover:bg-slate-200/70 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-4 max-h-[75vh] overflow-y-auto">
          {/* Source Floor */}
          <div className="space-y-1.5">
            <label
              htmlFor="copy-source-floor"
              className="block text-xs font-semibold text-slate-800"
            >
              Copy From Floor
            </label>
            <select
              id="copy-source-floor"
              data-testid="copy-source-floor-select"
              value={sourceFloorId}
              onChange={(e) => handleChangeSource(e.target.value)}
              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {floors.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name} ({f.walls.length} walls, {f.openings.length} openings)
                </option>
              ))}
            </select>
          </div>

          {/* Target Floors */}
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-slate-800">
              Copy To Floor(s)
            </span>

            {otherFloors.length > 0 && (
              <div className="space-y-1 rounded-md border border-slate-200 p-2 bg-slate-50/50">
                {otherFloors.map((floor) => {
                  const checked = targetFloorIds.includes(floor.id);
                  return (
                    <label
                      key={floor.id}
                      className="flex items-center justify-between gap-2 px-2 py-1.5 rounded hover:bg-white cursor-pointer text-xs"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          data-testid={`copy-target-floor-${floor.id}`}
                          checked={checked}
                          onChange={() => toggleTargetFloor(floor.id)}
                          className="accent-blue-600"
                        />
                        <Layers className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="font-medium text-slate-800 truncate">
                          {floor.name}
                        </span>
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {floor.walls.length}w · {floor.openings.length}o
                      </span>
                    </label>
                  );
                })}
              </div>
            )}

            <div className="rounded-md border border-slate-200 p-2 space-y-2 bg-white">
              <label className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="copy-create-new-floor-checkbox"
                  checked={createNewTarget}
                  onChange={(e) => setCreateNewTarget(e.target.checked)}
                  className="accent-blue-600"
                />
                <Plus className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span className="font-medium">Also copy into a new floor</span>
              </label>
              {createNewTarget && (
                <input
                  type="text"
                  data-testid="copy-new-floor-name-input"
                  value={newFloorName}
                  onChange={(e) => setNewFloorName(e.target.value)}
                  placeholder="New floor name (e.g. 1st Floor)"
                  aria-label="New target floor name"
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              )}
            </div>
          </div>

          {/* Element Types */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800">
                Elements to Copy (Independent &amp; Editable)
              </span>
              {hasSelectionOnActive && sourceFloorId === activeFloorId && (
                <label className="inline-flex items-center gap-1.5 text-[11px] text-blue-700 cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    data-testid="copy-only-selected-checkbox"
                    checked={onlySelected}
                    onChange={(e) => setOnlySelected(e.target.checked)}
                    className="accent-blue-600"
                  />
                  <span>Selected only</span>
                </label>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-md border border-slate-200 bg-slate-50/60 hover:bg-blue-50/40 cursor-pointer text-xs">
                <span className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    data-testid="copy-include-outer-walls"
                    checked={includeOuterWalls}
                    onChange={(e) => setIncludeOuterWalls(e.target.checked)}
                    className="accent-blue-600"
                  />
                  <span className="font-medium text-slate-800">Outer Walls</span>
                </span>
                <span className="font-mono tabular-nums text-[11px] text-slate-500">
                  {counts.outer}
                </span>
              </label>

              <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-md border border-slate-200 bg-slate-50/60 hover:bg-blue-50/40 cursor-pointer text-xs">
                <span className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    data-testid="copy-include-inner-walls"
                    checked={includeInnerWalls}
                    onChange={(e) => setIncludeInnerWalls(e.target.checked)}
                    className="accent-blue-600"
                  />
                  <span className="font-medium text-slate-800">Inner Walls</span>
                </span>
                <span className="font-mono tabular-nums text-[11px] text-slate-500">
                  {counts.inner}
                </span>
              </label>

              <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-md border border-slate-200 bg-slate-50/60 hover:bg-blue-50/40 cursor-pointer text-xs">
                <span className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    data-testid="copy-include-doors"
                    checked={includeDoors}
                    onChange={(e) => setIncludeDoors(e.target.checked)}
                    className="accent-blue-600"
                  />
                  <span className="font-medium text-slate-800">Doors</span>
                </span>
                <span className="font-mono tabular-nums text-[11px] text-slate-500">
                  {counts.doors}
                </span>
              </label>

              <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-md border border-slate-200 bg-slate-50/60 hover:bg-blue-50/40 cursor-pointer text-xs">
                <span className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    data-testid="copy-include-windows"
                    checked={includeWindows}
                    onChange={(e) => setIncludeWindows(e.target.checked)}
                    className="accent-blue-600"
                  />
                  <span className="font-medium text-slate-800">Windows</span>
                </span>
                <span className="font-mono tabular-nums text-[11px] text-slate-500">
                  {counts.windows}
                </span>
              </label>
            </div>

            {(missingHostOuter || missingHostInner) && (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5 leading-snug">
                Doors and windows without their host walls copied will attach to matching walls already on the target floor if present.
              </p>
            )}
          </div>

          {/* Copy Mode */}
          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-slate-800">
              Existing Elements on Target Floor
            </span>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
              <button
                type="button"
                data-testid="copy-mode-merge"
                aria-pressed={mode === 'merge'}
                onClick={() => setMode('merge')}
                data-tooltip="Keep existing elements on the target floor and add the copied items"
                className={`py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                  mode === 'merge'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Add to Existing
              </button>
              <button
                type="button"
                data-testid="copy-mode-replace"
                aria-pressed={mode === 'replace'}
                onClick={() => setMode('replace')}
                data-tooltip="Replace only the checked element types on the target floor"
                className={`py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                  mode === 'replace'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Replace Selected Types
              </button>
            </div>
          </div>

          <div className="space-y-2 pt-0.5">
            <label className="flex items-center justify-between gap-2 text-xs text-slate-700 cursor-pointer">
              <span className="flex items-center gap-2 min-w-0">
                <input
                  type="checkbox"
                  data-testid="copy-match-scale-canvas"
                  checked={matchScaleAndCanvas}
                  onChange={(e) => setMatchScaleAndCanvas(e.target.checked)}
                  className="accent-blue-600 shrink-0"
                />
                <span className="truncate">Match source scale &amp; canvas size</span>
              </span>
              <span className="text-[11px] font-mono tabular-nums text-slate-500 whitespace-nowrap shrink-0">
                {sourceFloor.calibration.pxPerMeter.toFixed(1)} px/m ·{' '}
                {sourceFloor.underlaySize.width}×{sourceFloor.underlaySize.height}
              </span>
            </label>

            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                data-testid="copy-switch-to-target"
                checked={switchToTarget}
                onChange={(e) => setSwitchToTarget(e.target.checked)}
                className="accent-blue-600 shrink-0"
              />
              <span>Switch to target floor after copying to edit immediately</span>
            </label>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
          <span className="text-[11px] font-mono tabular-nums text-slate-500">
            {totalToCopy} item{totalToCopy === 1 ? '' : 's'} selected
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              data-tooltip="Cancel copying floor elements"
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              data-testid="copy-floor-submit-btn"
              data-tooltip="Copy the selected walls, doors, and windows as editable copies"
              className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              Copy {totalToCopy > 0 ? `(${totalToCopy})` : ''}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
