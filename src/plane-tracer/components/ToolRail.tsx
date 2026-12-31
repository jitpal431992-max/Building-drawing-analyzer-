import React from 'react';
import {
  AppWindow,
  BoxSelect,
  DoorOpen,
  Hand,
  Maximize2,
  MousePointer2,
  PenTool,
  Pentagon,
  Redo2,
  Ruler,
  RulerDimensionLine,
  Scissors,
  Square,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ToolMode, WallLineWeights } from '../types/floorplan';

interface ToolRailProps {
  activeTool: ToolMode;
  onSelectTool: (tool: ToolMode) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetView: () => void;
  wallLineWeights: WallLineWeights;
  onUpdateWallLineWeights: (patch: Partial<WallLineWeights>) => void;
  widthPx?: number;
}

const TOOLS: Array<{
  id: ToolMode;
  label: string;
  shortcut: string;
  icon: React.ComponentType<{ className?: string }>;
  hint: string;
}> = [
  {
    id: 'select',
    label: 'Select & Edit',
    shortcut: 'V',
    icon: MousePointer2,
    hint: 'Select walls/openings (Shift+Click multi-select, Ctrl+Click wall points)',
  },
  {
    id: 'multi-select',
    label: 'Multi-Select',
    shortcut: 'M',
    icon: BoxSelect,
    hint: 'Shift+Click or drag box to select multiple walls & openings for group move/delete',
  },
  {
    id: 'outer-wall',
    label: 'Outer Wall',
    shortcut: 'O',
    icon: Square,
    hint: 'Trace thick structural exterior walls',
  },
  {
    id: 'inner-wall',
    label: 'Inner Partition',
    shortcut: 'I',
    icon: PenTool,
    hint: 'Draw thinner interior partition walls',
  },
  {
    id: 'cut-line',
    label: 'Cut Line',
    shortcut: 'X',
    icon: Scissors,
    hint: 'Split an outer or inner wall at a point, or cut out a gap between two points',
  },
  {
    id: 'door',
    label: 'Door',
    shortcut: 'D',
    icon: DoorOpen,
    hint: 'Click any wall to place a calibrated door swing',
  },
  {
    id: 'window',
    label: 'Window',
    shortcut: 'W',
    icon: AppWindow,
    hint: 'Click any wall to place a calibrated window frame',
  },
  {
    id: 'dimension',
    label: 'Measure Line',
    shortcut: 'N',
    icon: RulerDimensionLine,
    hint: 'Click or drag between any two points to measure calibrated real-world distance',
  },
  {
    id: 'area',
    label: 'Measure Area',
    shortcut: 'A',
    icon: Pentagon,
    hint: 'Click polygon corners (snaps to inner walls) to measure carpet area and update Room Schedule',
  },
  {
    id: 'calibrate',
    label: 'Calibrate Scale',
    shortcut: 'C',
    icon: Ruler,
    hint: 'Click two known points to set real scale',
  },
  {
    id: 'label',
    label: 'Manual Label',
    shortcut: 'L',
    icon: Type,
    hint: 'Place a custom room or callout label',
  },
  {
    id: 'pan',
    label: 'Pan Canvas',
    shortcut: 'H',
    icon: Hand,
    hint: 'Drag to pan around the floor plan',
  },
];

export const ToolRail: React.FC<ToolRailProps> = ({
  activeTool,
  onSelectTool,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  zoom,
  onZoomIn,
  onZoomOut,
  onResetView,
  wallLineWeights,
  onUpdateWallLineWeights,
  widthPx = 208,
}) => {
  const [outerDraft, setOuterDraft] = React.useState(String(wallLineWeights.outerMm));
  const [innerDraft, setInnerDraft] = React.useState(String(wallLineWeights.innerMm));

  React.useEffect(() => {
    setOuterDraft(String(wallLineWeights.outerMm));
  }, [wallLineWeights.outerMm]);

  React.useEffect(() => {
    setInnerDraft(String(wallLineWeights.innerMm));
  }, [wallLineWeights.innerMm]);

  const commitOuterWeight = () => {
    const val = parseFloat(outerDraft);
    if (Number.isFinite(val) && val >= 20 && val <= 1200) {
      onUpdateWallLineWeights({ outerMm: Math.round(val) });
    } else {
      setOuterDraft(String(wallLineWeights.outerMm));
    }
  };

  const commitInnerWeight = () => {
    const val = parseFloat(innerDraft);
    if (Number.isFinite(val) && val >= 20 && val <= 1000) {
      onUpdateWallLineWeights({ innerMm: Math.round(val) });
    } else {
      setInnerDraft(String(wallLineWeights.innerMm));
    }
  };

  const outerBarPx = Math.max(3, Math.min(10, Math.round(wallLineWeights.outerMm / 30)));
  const innerBarPx = Math.max(2, Math.min(8, Math.round(wallLineWeights.innerMm / 30)));

  return (
    <aside
      aria-label="Drafting tools"
      data-testid="tool-rail-panel"
      style={{ width: `${widthPx}px` }}
      className="bg-white border-r border-slate-200 flex flex-col justify-between shrink-0 select-none min-h-0"
    >
      <div className="p-3 space-y-5 flex-1 min-h-0 overflow-y-auto">
        <div>
          <h2 className="px-2 pb-2 text-xs font-semibold text-slate-500">
            Drawing Tools
          </h2>
          <div className="space-y-1">
            {TOOLS.map((tool) => {
              const Icon = tool.icon;
              const isActive = activeTool === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => onSelectTool(tool.id)}
                  data-tooltip={tool.hint}
                  data-shortcut={tool.shortcut}
                  aria-pressed={isActive}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-md text-left text-sm transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-blue-600 text-white font-medium'
                      : 'text-slate-700 hover:bg-slate-100 font-normal'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? 'text-white' : 'text-slate-500'
                      }`}
                    />
                    <span className="truncate whitespace-nowrap">{tool.label}</span>
                  </span>
                  <kbd
                    className={`text-[11px] font-mono tabular-nums px-1 rounded ${
                      isActive
                        ? 'text-blue-100 bg-blue-700/60'
                        : 'text-slate-400'
                    }`}
                  >
                    {tool.shortcut}
                  </kbd>
                </button>
              );
            })}
          </div>
        </div>

        <div className="border-t border-slate-200 pt-4">
          <h2 className="px-2 pb-2 text-xs font-semibold text-slate-500">
            Line Weight Key
          </h2>
          <div className="px-2 space-y-2 text-xs text-slate-600">
            <div className="flex items-center justify-between gap-1.5">
              <label
                htmlFor="line-weight-outer-input"
                className="flex items-center gap-1.5 min-w-0 cursor-pointer"
              >
                <span
                  style={{ height: `${outerBarPx}px` }}
                  className="inline-block w-4 shrink-0 bg-slate-900 rounded-[1px]"
                />
                <span className="truncate">Outer Wall</span>
              </label>
              <div className="flex items-center gap-1 shrink-0">
                <input
                  id="line-weight-outer-input"
                  aria-label="Outer wall line weight (mm)"
                  type="number"
                  min={20}
                  max={1200}
                  step={10}
                  value={outerDraft}
                  onChange={(e) => {
                    setOuterDraft(e.target.value);
                    const val = parseFloat(e.target.value);
                    if (Number.isFinite(val) && val >= 20 && val <= 1200) {
                      onUpdateWallLineWeights({ outerMm: Math.round(val) });
                    }
                  }}
                  onBlur={commitOuterWeight}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                  className="w-14 px-1.5 py-0.5 text-right text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-200 rounded focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <span className="font-mono text-[11px] text-slate-400">mm</span>
              </div>
            </div>
            <div className="flex items-center justify-between gap-1.5">
              <label
                htmlFor="line-weight-inner-input"
                className="flex items-center gap-1.5 min-w-0 cursor-pointer"
              >
                <span
                  style={{ height: `${innerBarPx}px` }}
                  className="inline-block w-4 shrink-0 bg-slate-600 rounded-[1px]"
                />
                <span className="truncate">Inner Wall</span>
              </label>
              <div className="flex items-center gap-1 shrink-0">
                <input
                  id="line-weight-inner-input"
                  aria-label="Inner wall line weight (mm)"
                  type="number"
                  min={20}
                  max={1000}
                  step={10}
                  value={innerDraft}
                  onChange={(e) => {
                    setInnerDraft(e.target.value);
                    const val = parseFloat(e.target.value);
                    if (Number.isFinite(val) && val >= 20 && val <= 1000) {
                      onUpdateWallLineWeights({ innerMm: Math.round(val) });
                    }
                  }}
                  onBlur={commitInnerWeight}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                  className="w-14 px-1.5 py-0.5 text-right text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-200 rounded focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <span className="font-mono text-[11px] text-slate-400">mm</span>
              </div>
            </div>
          </div>
        </div>

        <div className="border-t border-slate-200 pt-4">
          <h2 className="px-2 pb-2 text-xs font-semibold text-slate-500">
            History
          </h2>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              aria-label="Undo last action"
              data-tooltip="Undo the last drawing or edit step"
              data-shortcut="Ctrl+Z"
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>Undo</span>
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              aria-label="Redo last action"
              data-tooltip="Redo the previously undone step"
              data-shortcut="Ctrl+Shift+Z"
              className="flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
              <span>Redo</span>
            </button>
          </div>
        </div>
      </div>

      {/* Viewport Zoom Footer */}
      <div className="p-3 border-t border-slate-200 space-y-2">
        <div className="flex items-center justify-between text-xs text-slate-600 px-1">
          <span>Zoom</span>
          <span className="font-mono tabular-nums font-medium text-slate-900">
            {Math.round(zoom * 100)}%
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1">
          <button
            type="button"
            onClick={onZoomOut}
            aria-label="Zoom out"
            data-tooltip="Zoom out on the drafting canvas"
            className="flex items-center justify-center py-1.5 text-slate-700 bg-slate-50 border border-slate-200 rounded hover:bg-slate-100 cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onResetView}
            aria-label="Fit view to plan"
            data-tooltip="Reset zoom and center the drawing sheet inside the viewport"
            className="flex items-center justify-center py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded hover:bg-slate-100 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onZoomIn}
            aria-label="Zoom in"
            data-tooltip="Zoom in closer for precise wall and corner alignment"
            className="flex items-center justify-center py-1.5 text-slate-700 bg-slate-50 border border-slate-200 rounded hover:bg-slate-100 cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );
};
