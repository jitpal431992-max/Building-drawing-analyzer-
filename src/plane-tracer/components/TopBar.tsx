import React, { useRef } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Download,
  FolderOpen,
  Trash2,
} from 'lucide-react';

export type InventorySyncMode = 'smart' | 'replace' | 'append';

interface TopBarProps {
  onUploadImage: (file: File) => void;
  onClearAll: () => void;
  onOpenExport: () => void;
  wallCount: number;
  isLoadingPdf?: boolean;
  pdfPageInfo?: { pageNumber: number; pageCount: number } | null;
  onChangePdfPage?: (pageNumber: number) => void;
  totalMappedRooms?: number;
  totalMappedAreaSqM?: number;
  syncMode?: InventorySyncMode;
  onChangeSyncMode?: (mode: InventorySyncMode) => void;
  onSyncToInventory?: () => void;
  onSkipToInventory?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  onUploadImage,
  onClearAll,
  onOpenExport,
  wallCount,
  isLoadingPdf = false,
  pdfPageInfo = null,
  onChangePdfPage,
  totalMappedRooms = 0,
  totalMappedAreaSqM = 0,
  syncMode = 'smart',
  onChangeSyncMode,
  onSyncToInventory,
  onSkipToInventory,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadImage(file);
      e.target.value = '';
    }
  };

  return (
    <div className="h-12 bg-white border-b border-slate-200 px-3 sm:px-4 flex items-center justify-between gap-3 shrink-0 z-20">
      {/* Zone 1: Compact Floor Plan Tracer Status */}
      <div className="shrink-0 flex items-center gap-2 min-w-0">
        <span className="font-display text-sm font-bold tracking-tight text-slate-900 whitespace-nowrap">
          Floor Plan Tracer
        </span>
        {totalMappedRooms > 0 && (
          <span className="hidden xl:inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-[11px] font-mono tabular-nums text-blue-800 whitespace-nowrap">
            {totalMappedRooms} {totalMappedRooms === 1 ? 'room' : 'rooms'} ·{' '}
            {totalMappedAreaSqM.toFixed(1)} m²
          </span>
        )}
      </div>

      {/* Zone 2: Plane-Tracer Single-line CAD Action Controls */}
      <nav aria-label="Floor plan actions" className="flex items-center gap-3 sm:gap-4 overflow-x-auto no-scrollbar">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/svg+xml,application/pdf,.pdf"
          onChange={handleFileChange}
          className="hidden"
          aria-label="Upload floor plan image or PDF"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={isLoadingPdf}
          data-tooltip="Import a PNG, JPG, WebP, SVG, or PDF floor plan as a tracing underlay"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 disabled:opacity-50 disabled:cursor-wait transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <FolderOpen className="w-3.5 h-3.5 text-slate-500" />
          <span>{isLoadingPdf ? 'Loading PDF...' : 'Upload Plan'}</span>
        </button>

        {pdfPageInfo && pdfPageInfo.pageCount > 1 && onChangePdfPage && (
          <div
            data-testid="pdf-page-switcher"
            className="inline-flex items-center gap-1 border border-slate-200 rounded-md px-1 py-0.5 bg-slate-50 shrink-0"
          >
            <button
              type="button"
              onClick={() => onChangePdfPage(pdfPageInfo.pageNumber - 1)}
              disabled={isLoadingPdf || pdfPageInfo.pageNumber <= 1}
              aria-label="Previous PDF page"
              data-testid="pdf-prev-page"
              data-tooltip="Switch to the previous page of the uploaded PDF floor plan"
              className="p-0.5 text-slate-600 hover:text-slate-900 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span
              data-testid="pdf-page-indicator"
              className="px-1 text-[11px] font-mono tabular-nums text-slate-700 whitespace-nowrap"
            >
              p.{pdfPageInfo.pageNumber}/{pdfPageInfo.pageCount}
            </span>
            <button
              type="button"
              onClick={() => onChangePdfPage(pdfPageInfo.pageNumber + 1)}
              disabled={isLoadingPdf || pdfPageInfo.pageNumber >= pdfPageInfo.pageCount}
              aria-label="Next PDF page"
              data-testid="pdf-next-page"
              data-tooltip="Switch to the next page of the uploaded PDF floor plan"
              className="p-0.5 text-slate-600 hover:text-slate-900 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onClearAll}
          disabled={wallCount === 0}
          data-tooltip="Remove all traced walls, openings, dimensions, area zones, and labels from the canvas"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-red-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Clear</span>
        </button>
      </nav>

      {/* Zone 3: Export + Send Room Labels & Areas to Inventory */}
      <div className="shrink-0 flex items-center gap-1.5">
        <button
          type="button"
          onClick={onOpenExport}
          data-tooltip="Export your floor plan drawing as SVG, PNG, JPEG, or PDF"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Export</span>
        </button>

        {onSyncToInventory && totalMappedRooms > 0 ? (
          <div className="inline-flex items-center gap-1">
            {onChangeSyncMode && (
              <select
                value={syncMode}
                onChange={(e) => onChangeSyncMode(e.target.value as InventorySyncMode)}
                aria-label="Inventory sync mode"
                data-tooltip="Choose how floor plan rooms update the Inventory table"
                className="hidden lg:block h-[30px] px-1.5 text-[11px] font-medium bg-white text-slate-700 border border-slate-300 rounded-md focus:outline-none focus:border-emerald-600"
              >
                <option value="smart">Smart Sync</option>
                <option value="replace">Replace All</option>
                <option value="append">Append</option>
              </select>
            )}
            <button
              type="button"
              onClick={onSyncToInventory}
              data-tooltip="Send all room labels and calculated areas across all floors to the Inventory table"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
            >
              <span>Send to Inventory ({totalMappedRooms})</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          onSkipToInventory && (
            <button
              type="button"
              onClick={onSkipToInventory}
              data-tooltip="Skip directly to the Inventory table"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Inventory</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )
        )}
      </div>
    </div>
  );
};
