import React, { useState, useMemo, useRef, useEffect } from 'react';
import { 
  Calculator, 
  Trash2, 
  Printer, 
  Download, 
  Plus, 
  ArrowLeft, 
  FileSpreadsheet,
  CornerDownRight,
  AlertTriangle,
  X,
  Search,
  GripVertical
} from 'lucide-react';
import { BOQItem, DSRMasterItem, DSRVariantItem, InventoryRow } from '../types';
import { formatINR, numberToIndianWords } from '../utils/formatters';
import {
  BoqDirectSearchEntry,
  buildBoqSearchIndex,
  groupBoqItems,
  reorderBoqGroups,
  reorderBoqSubItemWithinGroup,
} from '../utils/boqHelpers';
import { useInventorySchema } from '../context/InventorySchemaContext';
import { EstimateCostSummary } from './estimate/EstimateCostSummary';

interface EstimateBuilderProps {
  estimateItems: BOQItem[];
  inventoryRows?: InventoryRow[];
  catalogItems?: DSRMasterItem[];
  onAddCatalogItem?: (item: DSRMasterItem, variant?: DSRVariantItem, quantity?: number) => void;
  onAddAllVariants?: (item: DSRMasterItem) => void;
  onReorderEstimateItems?: (nextItems: BOQItem[]) => void;
  onUpdateQuantity: (itemId: string, qty: number) => void;
  onRemoveItem: (itemId: string) => void;
  onRemoveGroup?: (parentCode: string) => void;
  onClearEstimate: () => void;
  onBackToCatalog: () => void;
}

type BoqDragState =
  | { kind: 'group'; parentCode: string }
  | { kind: 'sub'; parentCode: string; itemId: string };

export const EstimateBuilder: React.FC<EstimateBuilderProps> = ({
  estimateItems,
  inventoryRows = [],
  catalogItems = [],
  onAddCatalogItem,
  onAddAllVariants,
  onReorderEstimateItems,
  onUpdateQuantity,
  onRemoveItem,
  onRemoveGroup,
  onClearEstimate,
  onBackToCatalog,
}) => {
  const { schema } = useInventorySchema();
  const [projectName, setProjectName] = useState('Electrical & Mechanical Installation Project');
  const [department, setDepartment] = useState('Central Public Works Department (CPWD)');
  const [location, setLocation] = useState('New Delhi');
  const [contingencyPercent, setContingencyPercent] = useState<number>(3);
  const [isClearConfirmOpen, setIsClearConfirmOpen] = useState(false);

  // Direct DSR Search Dropdown state
  const [dsrQuery, setDsrQuery] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [quickQtys, setQuickQtys] = useState<Record<string, number>>({});
  const searchContainerRef = useRef<HTMLDivElement | null>(null);

  // Serial Drag-and-Drop Reorder state
  const [dragState, setDragState] = useState<BoqDragState | null>(null);
  const [dropTarget, setDropTarget] = useState<BoqDragState | null>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(e.target as Node)
      ) {
        setIsSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const searchIndex = useMemo(
    () => buildBoqSearchIndex(catalogItems),
    [catalogItems]
  );

  const searchResults: BoqDirectSearchEntry[] = useMemo(() => {
    const q = dsrQuery.trim().toLowerCase();
    if (!q) {
      return searchIndex.slice(0, 25);
    }
    const words = q.split(/\s+/).filter(Boolean);
    const out: BoqDirectSearchEntry[] = [];
    for (const entry of searchIndex) {
      let ok = true;
      for (const w of words) {
        if (!entry.searchBlob.includes(w)) {
          ok = false;
          break;
        }
      }
      if (ok) {
        out.push(entry);
        if (out.length >= 35) break;
      }
    }
    return out;
  }, [searchIndex, dsrQuery]);

  // Group items under their Main Parent DSR Item
  const groupedBOQ = useMemo(() => groupBoqItems(estimateItems), [estimateItems]);

  // Total of DSR items
  const totalBeforeContingency = estimateItems.reduce((acc, curr) => acc + (curr.lineTotal || 0), 0);

  // Contingency (added in percentage after Total)
  const contingencyAmount = (totalBeforeContingency * contingencyPercent) / 100;
  const grandTotal = totalBeforeContingency + contingencyAmount;

  const handlePrint = () => {
    window.print();
  };

  // Download formatted Excel (.xlsx) workbook using lazy-loaded export module
  const handleExportExcel = async () => {
    const { exportEstimateExcel } = await import('./estimate/exportEstimateExcel');
    await exportEstimateExcel({
      projectName,
      department,
      location,
      groupedBOQ,
      inventoryRows,
      schema,
      totalBeforeContingency,
      contingencyPercent,
      contingencyAmount,
      grandTotal,
    });
  };

  // Export CSV conforming to "First Item then Sub-item, sub-items listed under main items"
  const handleExportCSV = () => {
    const headers = [
      'S.No',
      'Main Item Code',
      'Main Item Specification',
      'Sub-Item Code',
      'Sub-Item / Variant Name',
      'Full Description (Item + Sub-item)',
      'Category',
      'Unit',
      'Rate (INR)',
      'Quantity',
      'Total Amount (INR)'
    ];

    const rows: (string | number)[][] = [];
    let sNo = 1;

    for (const group of groupedBOQ) {
      if (group.isStandalone && group.subItems.length === 1) {
        const item = group.subItems[0];
        rows.push([
          sNo++,
          `"${group.parentCode}"`,
          `"${group.parentDescription.replace(/"/g, '""')}"`,
          `"-"`,
          `"-"`,
          `"${group.parentDescription.replace(/"/g, '""')}"`,
          `"${item.category || ''}"`,
          `"${item.unit || ''}"`,
          item.rate,
          item.quantity,
          item.lineTotal,
        ]);
      } else {
        for (let subIdx = 0; subIdx < group.subItems.length; subIdx++) {
          const sub = group.subItems[subIdx];
          const fullDesc = `${group.parentDescription} — Sub-item: ${sub.subItemName || sub.description}`;
          rows.push([
            `${sNo}.${subIdx + 1}`,
            `"${group.parentCode}"`,
            `"${group.parentDescription.replace(/"/g, '""')}"`,
            `"${sub.itemCode}"`,
            `"${(sub.subItemName || sub.description).replace(/"/g, '""')}"`,
            `"${fullDesc.replace(/"/g, '""')}"`,
            `"${sub.category || ''}"`,
            `"${sub.unit || ''}"`,
            sub.rate,
            sub.quantity,
            sub.lineTotal,
          ]);
        }
        sNo++;
      }
    }

    rows.push(['', '', '', '', '', 'Total', '', '', '', '', totalBeforeContingency]);
    rows.push(['', '', '', '', '', `Contingency (${contingencyPercent}%)`, '', '', '', '', contingencyAmount]);
    rows.push(['', '', '', '', '', 'Grand Total (Including Contingency)', '', '', '', '', grandTotal]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `CPWD_DSR_2025_BOQ_Estimate_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-3">
      {/* Top action bar (hidden during print) */}
      <div className="flex flex-wrap items-center justify-between gap-2 no-print bg-white dark:bg-slate-900/95 border border-slate-300 dark:border-slate-800 px-3.5 py-2 rounded-xl shadow-xs">
        <div className="flex items-center gap-2.5">
          <button
            onClick={onBackToCatalog}
            className="flex items-center gap-1 text-[11px] text-slate-800 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>DSR 2025</span>
          </button>
          <span className="text-xs font-bold text-slate-900 dark:text-white hidden sm:inline">
            BOQ / Detailed Estimate ({estimateItems.length} items)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {estimateItems.length > 0 && (
            <button
              onClick={handlePrint}
              className="flex items-center gap-1 text-[11px] text-slate-900 dark:text-white bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 transition-colors font-medium"
              title="Print CPWD Official BOQ Sheet"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
          )}

          {(estimateItems.length > 0 || inventoryRows.length > 0) && (
            <button
              onClick={handleExportExcel}
              className="flex items-center gap-1 text-[11px] font-semibold text-white bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 rounded-md border border-emerald-500 dark:border-emerald-400/40 transition-colors shadow-xs"
              title="Download multi-sheet Excel (.xlsx): BOQ Estimate, Floor-Wise Inventory, Load Calculations & Cooling Load"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel (.xlsx)</span>
            </button>
          )}

          {estimateItems.length > 0 && (
            <>
              <button
                onClick={handleExportCSV}
                className="flex items-center gap-1 text-[11px] text-slate-800 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 transition-colors font-medium"
                title="Download CSV formatted with Main Item and Sub-items"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>

              <button
                type="button"
                onClick={() => setIsClearConfirmOpen(true)}
                className="flex items-center gap-1 text-[11px] text-rose-800 dark:text-rose-300 hover:text-rose-950 dark:hover:text-white bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 px-2.5 py-1 rounded-md border border-rose-300 dark:border-rose-500/30 transition-colors font-medium"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Main printable Estimate Sheet */}
      <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl p-3.5 sm:p-5 shadow-md text-slate-900 dark:text-slate-100 print:bg-white print:text-black print:border-none print:p-0">
        {/* CPWD Estimate Official Header */}
        <div className="border-b border-slate-300 dark:border-slate-700 print:border-b-2 print:border-black pb-3 mb-4 text-center">
          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 print:text-gray-800">
            GOVERNMENT OF INDIA • CENTRAL PUBLIC WORKS DEPARTMENT
          </span>
          <h2 className="text-base sm:text-lg font-black mt-0.5 text-slate-950 dark:text-white print:text-black">
            BILL OF QUANTITIES (BOQ) / DETAILED ESTIMATE
          </h2>
          <p className="text-[11px] text-slate-600 dark:text-slate-400 print:text-gray-600 mt-0.5">
            Delhi Schedule of Rates (E&amp;M) 2025 • Main Item Specification with Sub-Items Listed Underneath
          </p>

          {/* Project Details inputs */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mt-3 text-left text-xs bg-slate-50 dark:bg-slate-950/60 print:bg-gray-100 p-2.5 rounded-lg border border-slate-300 dark:border-slate-800 print:border-gray-300 print-single-column">
            <div>
              <label className="text-slate-600 dark:text-slate-400 print:text-gray-600 block text-[10px] mb-0.5 font-medium">
                Name of Work:
              </label>
              <input
                type="text"
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                className="w-full bg-white dark:bg-slate-900 print:bg-transparent border border-slate-300 dark:border-slate-700 print:border-none rounded px-2 py-1 text-slate-900 dark:text-white print:text-black font-semibold text-xs focus:outline-none focus:border-emerald-600 dark:focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="text-slate-600 dark:text-slate-400 print:text-gray-600 block text-[10px] mb-0.5 font-medium">
                Department / Authority:
              </label>
              <input
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full bg-white dark:bg-slate-900 print:bg-transparent border border-slate-300 dark:border-slate-700 print:border-none rounded px-2 py-1 text-slate-900 dark:text-white print:text-black font-semibold text-xs focus:outline-none focus:border-emerald-600 dark:focus:border-emerald-500"
              />
            </div>
            <div>
              <label className="text-slate-600 dark:text-slate-400 print:text-gray-600 block text-[10px] mb-0.5 font-medium">
                Location &amp; Date:
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="flex-1 bg-white dark:bg-slate-900 print:bg-transparent border border-slate-300 dark:border-slate-700 print:border-none rounded px-2 py-1 text-slate-900 dark:text-white print:text-black font-semibold text-xs focus:outline-none focus:border-emerald-600 dark:focus:border-emerald-500"
                />
                <span className="text-slate-600 dark:text-slate-400 print:text-gray-600 self-center font-mono text-[11px]">
                  {new Date().toLocaleDateString('en-IN')}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Inline Direct DSR Search & Quick-Add Bar */}
        {onAddCatalogItem && (
          <div ref={searchContainerRef} className="relative mb-4 no-print">
            <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-950/80 border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 focus-within:border-emerald-500 transition-colors">
              <Search className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <input
                type="text"
                value={dsrQuery}
                onFocus={() => setIsSearchOpen(true)}
                onChange={(e) => {
                  setDsrQuery(e.target.value);
                  setIsSearchOpen(true);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setIsSearchOpen(false);
                  }
                }}
                placeholder="Direct DSR Search: type item code (e.g. 1.10.1, 2.3), specification, or category to add directly to BOQ..."
                className="flex-1 min-w-0 bg-transparent text-xs text-slate-950 dark:text-white placeholder:text-slate-500 focus:outline-none"
              />
              {dsrQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setDsrQuery('');
                    setIsSearchOpen(true);
                  }}
                  className="p-0.5 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                  title="Clear DSR search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0 hidden sm:inline">
                {searchIndex.length > 0 ? `${searchIndex.length.toLocaleString()} DSR lines` : 'Loading catalog...'}
              </span>
            </div>

            {isSearchOpen && (
              <div className="absolute left-0 right-0 top-full mt-1 z-30 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl shadow-xl overflow-hidden">
                <div className="px-3 py-1.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
                  <span>
                    {dsrQuery.trim()
                      ? `Showing top ${searchResults.length} matching DSR items`
                      : `Showing first ${searchResults.length} DSR items — type code or keywords to filter`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsSearchOpen(false)}
                    className="text-slate-500 hover:text-slate-900 dark:hover:text-white font-medium"
                  >
                    Close
                  </button>
                </div>

                {searchResults.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    No DSR items matched &ldquo;{dsrQuery}&rdquo;. Try a different code or keyword.
                  </div>
                ) : (
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
                    {searchResults.map((entry) => {
                      const qtyVal = quickQtys[entry.key] ?? 1;
                      return (
                        <div
                          key={entry.key}
                          className="px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                                {entry.code}
                              </span>
                              <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {entry.category} · {entry.unit}
                              </span>
                            </div>
                            <div className="text-slate-900 dark:text-slate-100 font-medium line-clamp-1">
                              {entry.subName
                                ? `${entry.subName} — ${entry.parentDescription}`
                                : entry.parentDescription}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-200 text-xs w-24 text-right">
                              {formatINR(entry.rate, false)}
                            </span>
                            <input
                              type="number"
                              min="0.1"
                              step="any"
                              value={qtyVal}
                              onChange={(e) => {
                                const parsed = parseFloat(e.target.value);
                                setQuickQtys((prev) => ({
                                  ...prev,
                                  [entry.key]: isNaN(parsed) || parsed <= 0 ? 1 : parsed,
                                }));
                              }}
                              aria-label={`Quantity for ${entry.code}`}
                              className="w-16 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-1.5 py-1 text-center font-mono tabular-nums text-xs text-slate-950 dark:text-white focus:border-emerald-500 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => onAddCatalogItem(entry.item, entry.variant, qtyVal)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors"
                            >
                              <Plus className="w-3 h-3" />
                              <span>Add</span>
                            </button>
                            {entry.isVariant && entry.activeVariantCount > 1 && onAddAllVariants && (
                              <button
                                type="button"
                                onClick={() => onAddAllVariants(entry.item)}
                                className="px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors"
                                title={`Add all ${entry.activeVariantCount} sub-items under Item ${entry.parentCode}`}
                              >
                                + All ({entry.activeVariantCount})
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Empty state */}
        {estimateItems.length === 0 ? (
          <div className="text-center py-14 px-4 space-y-3">
            <Calculator className="w-12 h-12 text-slate-400 dark:text-slate-600 mx-auto" />
            <h3 className="text-base font-semibold text-slate-800 dark:text-slate-300">No Items Added to BOQ Yet</h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto">
              Use the direct DSR search bar above or browse the DSR (E&amp;M) 2025 catalog to add items directly to your BOQ.
            </p>
            <button
              onClick={onBackToCatalog}
              className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>Browse DSR 2025 Items</span>
            </button>
          </div>
        ) : (
          <>
            {/* Table of Estimate Items with Grouping: Main Item first, then Sub-items listed underneath */}
            <div className="overflow-x-auto max-h-[60vh] overflow-y-auto rounded-xl border border-slate-300 dark:border-slate-800 print:border-black">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-100 dark:bg-slate-950 print:bg-gray-200 text-slate-800 dark:text-slate-300 print:text-black uppercase text-[10px] font-bold border-b border-slate-300 dark:border-slate-800 print:border-black sticky top-0 z-10 print:static">
                  <tr>
                    <th className="py-2.5 px-3 text-center w-20">
                      S.No
                    </th>
                    <th className="py-2.5 px-3 w-28">
                      DSR Item No.
                    </th>
                    <th className="py-2.5 px-4">
                      Description of Items &amp; Specification (First Item then Sub-Item)
                    </th>
                    <th className="py-2.5 px-3 text-center w-20">
                      Unit
                    </th>
                    <th className="py-2.5 px-3 text-right w-28">
                      Rate (₹)
                    </th>
                    <th className="py-2.5 px-3 text-center w-28">
                      Quantity
                    </th>
                    <th className="py-2.5 px-3 text-right w-32">
                      Amount (₹)
                    </th>
                    <th className="py-2.5 px-2 text-center w-12 no-print">
                      Act
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 print:divide-gray-400">
                  {groupedBOQ.map((group, groupIdx) => {
                    const hasSubItems = !group.isStandalone || group.subItems.some(i => i.isSubItem || i.subItemName);
                    const isGroupDropTarget =
                      dropTarget?.kind === 'group' && dropTarget.parentCode === group.parentCode;
                    const isGroupDragging =
                      dragState?.kind === 'group' && dragState.parentCode === group.parentCode;

                    return (
                      <React.Fragment key={group.parentCode}>
                        {/* 1. MAIN ITEM HEADER ROW (Draggable for serial group reordering) */}
                        <tr
                          onDragOver={(e) => {
                            if (
                              onReorderEstimateItems &&
                              dragState?.kind === 'group' &&
                              dragState.parentCode !== group.parentCode
                            ) {
                              e.preventDefault();
                              e.dataTransfer.dropEffect = 'move';
                              setDropTarget({ kind: 'group', parentCode: group.parentCode });
                            }
                          }}
                          onDragLeave={() => {
                            if (
                              dropTarget?.kind === 'group' &&
                              dropTarget.parentCode === group.parentCode
                            ) {
                              setDropTarget(null);
                            }
                          }}
                          onDrop={(e) => {
                            if (
                              onReorderEstimateItems &&
                              dragState?.kind === 'group' &&
                              dragState.parentCode !== group.parentCode
                            ) {
                              e.preventDefault();
                              onReorderEstimateItems(
                                reorderBoqGroups(
                                  estimateItems,
                                  dragState.parentCode,
                                  group.parentCode
                                )
                              );
                            }
                            setDragState(null);
                            setDropTarget(null);
                          }}
                          className={`border-t-2 border-slate-300 dark:border-slate-700/80 print:border-black transition-colors ${
                            isGroupDropTarget
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 ring-2 ring-inset ring-emerald-500'
                              : isGroupDragging
                              ? 'opacity-60 bg-slate-100 dark:bg-slate-900'
                              : 'bg-slate-50 dark:bg-slate-950/90 print:bg-gray-100'
                          }`}
                        >
                          <td className="py-3 px-2 text-center font-mono tabular-nums font-bold text-slate-900 dark:text-white print:text-black align-top text-xs">
                            <div className="inline-flex items-center justify-center gap-1">
                              {onReorderEstimateItems && groupedBOQ.length > 1 && (
                                <span
                                  draggable
                                  onDragStart={(e) => {
                                    e.dataTransfer.effectAllowed = 'move';
                                    e.dataTransfer.setData('text/plain', `group:${group.parentCode}`);
                                    const rowEl = (e.currentTarget as HTMLElement).closest('tr');
                                    if (rowEl) {
                                      e.dataTransfer.setDragImage(rowEl, 24, 18);
                                    }
                                    setDragState({ kind: 'group', parentCode: group.parentCode });
                                  }}
                                  onDragEnd={() => {
                                    setDragState(null);
                                    setDropTarget(null);
                                  }}
                                  className="no-print cursor-grab active:cursor-grabbing text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-0.5 rounded"
                                  title="Drag main item group to reorder serial number"
                                >
                                  <GripVertical className="w-3.5 h-3.5" />
                                </span>
                              )}
                              <span>{groupIdx + 1}</span>
                            </div>
                          </td>

                          <td className="py-3 px-3 align-top">
                            <span className="font-mono font-black text-sm px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/80 print:bg-transparent text-emerald-800 dark:text-emerald-400 print:text-black border border-emerald-400/70 dark:border-emerald-500/30 print:border-none inline-block">
                              {group.parentCode}
                            </span>
                            {hasSubItems && (
                              <span className="block text-[10px] text-slate-600 dark:text-slate-400 print:text-gray-600 mt-1">
                                {group.subItems.length} {group.subItems.length === 1 ? 'sub-item' : 'sub-items'}
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-4 align-top" colSpan={hasSubItems ? 2 : 1}>
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-600 dark:text-slate-400 print:text-gray-700">
                                <span className="font-semibold text-slate-800 dark:text-slate-300 print:text-black uppercase tracking-wider">
                                  {group.category}
                                </span>
                                {group.chapter && (
                                  <>
                                    <span>›</span>
                                    <span>{group.chapter}</span>
                                  </>
                                )}
                                {group.itemType && (
                                  <span className="text-blue-700 dark:text-blue-300 print:text-black font-medium">
                                    · {group.itemType}
                                  </span>
                                )}
                              </div>

                              <div>
                                <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300 print:text-black uppercase tracking-wider block mb-0.5">
                                  Main Item Specification:
                                </span>
                                <p className="text-slate-900 dark:text-slate-200 print:text-black text-xs leading-relaxed font-normal">
                                  {group.parentDescription}
                                </p>
                              </div>

                              {hasSubItems && (
                                <p className="text-[11px] text-slate-600 dark:text-slate-400 print:text-gray-600 italic pt-1">
                                  Selected sub-items under this item:
                                </p>
                              )}
                            </div>
                          </td>

                          {!hasSubItems ? (
                            <>
                              <td className="py-3 px-3 text-center font-mono text-slate-700 dark:text-slate-300 print:text-black align-top text-xs">
                                {group.subItems[0]?.unit || '–'}
                              </td>
                              <td className="py-3 px-3 text-right font-mono text-slate-900 dark:text-slate-200 print:text-black align-top text-xs font-semibold tabular-nums">
                                {formatINR(group.subItems[0]?.rate || 0, false)}
                              </td>
                              <td className="py-3 px-3 text-center align-top">
                                <input
                                  type="number"
                                  min="0.1"
                                  step="any"
                                  value={group.subItems[0]?.quantity || 1}
                                  onChange={(e) => onUpdateQuantity(group.subItems[0].id, parseFloat(e.target.value) || 0)}
                                  className="w-20 bg-white dark:bg-slate-900 print:bg-transparent border border-slate-300 dark:border-slate-700 print:border-gray-400 rounded px-1.5 py-1 text-center font-mono text-slate-900 dark:text-white print:text-black font-semibold text-xs focus:outline-none focus:border-emerald-600 dark:focus:border-emerald-500"
                                />
                              </td>
                              <td className="py-3 px-3 text-right font-mono font-bold text-slate-950 dark:text-white print:text-black align-top text-xs tabular-nums">
                                {formatINR(group.subItems[0]?.lineTotal || 0, false)}
                              </td>
                              <td className="py-3 px-2 text-center align-top no-print">
                                <button
                                  onClick={() => onRemoveItem(group.subItems[0].id)}
                                  className="text-slate-500 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-400 p-1"
                                  title="Remove item"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </>
                          ) : (
                            <>
                              <td className="py-3 px-3" colSpan={3} />
                              <td className="py-3 px-2 text-center align-top no-print">
                                {onRemoveGroup && (
                                  <button
                                    onClick={() => onRemoveGroup(group.parentCode)}
                                    className="text-slate-500 hover:text-rose-700 dark:hover:text-rose-400 p-1"
                                    title={`Remove all sub-items under Item ${group.parentCode}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </td>
                            </>
                          )}
                        </tr>

                        {/* 2. SUB-ITEMS ROWS LISTED UNDER MAIN ITEM (Draggable within same parentCode group) */}
                        {hasSubItems && group.subItems.map((sub, subIdx) => {
                          const canDragSub = Boolean(onReorderEstimateItems && group.subItems.length > 1);
                          const isSubDropTarget =
                            dropTarget?.kind === 'sub' &&
                            dropTarget.parentCode === group.parentCode &&
                            dropTarget.itemId === sub.id;
                          const isSubDragging =
                            dragState?.kind === 'sub' &&
                            dragState.parentCode === group.parentCode &&
                            dragState.itemId === sub.id;

                          return (
                            <tr 
                              key={sub.id}
                              onDragOver={(e) => {
                                if (
                                  onReorderEstimateItems &&
                                  dragState?.kind === 'sub' &&
                                  dragState.parentCode === group.parentCode &&
                                  dragState.itemId !== sub.id
                                ) {
                                  e.preventDefault();
                                  e.dataTransfer.dropEffect = 'move';
                                  setDropTarget({
                                    kind: 'sub',
                                    parentCode: group.parentCode,
                                    itemId: sub.id,
                                  });
                                }
                              }}
                              onDragLeave={() => {
                                if (
                                  dropTarget?.kind === 'sub' &&
                                  dropTarget.itemId === sub.id
                                ) {
                                  setDropTarget(null);
                                }
                              }}
                              onDrop={(e) => {
                                if (
                                  onReorderEstimateItems &&
                                  dragState?.kind === 'sub' &&
                                  dragState.parentCode === group.parentCode &&
                                  dragState.itemId !== sub.id
                                ) {
                                  e.preventDefault();
                                  onReorderEstimateItems(
                                    reorderBoqSubItemWithinGroup(
                                      estimateItems,
                                      group.parentCode,
                                      dragState.itemId,
                                      sub.id
                                    )
                                  );
                                }
                                setDragState(null);
                                setDropTarget(null);
                              }}
                              className={`transition-colors ${
                                isSubDropTarget
                                  ? 'bg-cyan-50 dark:bg-cyan-950/40 ring-2 ring-inset ring-cyan-500'
                                  : isSubDragging
                                  ? 'opacity-60 bg-slate-100 dark:bg-slate-800'
                                  : 'bg-white dark:bg-slate-900/40 hover:bg-slate-50 dark:hover:bg-slate-800/40 print:hover:bg-transparent'
                              }`}
                            >
                              <td className="py-2.5 px-2 text-center font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-400 print:text-gray-600">
                                <div className="inline-flex items-center justify-center gap-1">
                                  {canDragSub && (
                                    <span
                                      draggable
                                      onDragStart={(e) => {
                                        e.dataTransfer.effectAllowed = 'move';
                                        e.dataTransfer.setData(
                                          'text/plain',
                                          `sub:${group.parentCode}:${sub.id}`
                                        );
                                        const rowEl = (e.currentTarget as HTMLElement).closest('tr');
                                        if (rowEl) {
                                          e.dataTransfer.setDragImage(rowEl, 24, 16);
                                        }
                                        setDragState({
                                          kind: 'sub',
                                          parentCode: group.parentCode,
                                          itemId: sub.id,
                                        });
                                      }}
                                      onDragEnd={() => {
                                        setDragState(null);
                                        setDropTarget(null);
                                      }}
                                      className="no-print cursor-grab active:cursor-grabbing text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-0.5 rounded"
                                      title="Drag sub-item to reorder within this group"
                                    >
                                      <GripVertical className="w-3 h-3" />
                                    </span>
                                  )}
                                  <span>{groupIdx + 1}.{subIdx + 1}</span>
                                </div>
                              </td>

                              <td className="py-2.5 px-3 font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-300 print:text-black">
                                <div className="flex items-center gap-1">
                                  <CornerDownRight className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-500/70 shrink-0" />
                                  <span>{sub.itemCode}</span>
                                </div>
                              </td>

                              <td className="py-2.5 px-4 text-slate-900 dark:text-slate-200 print:text-black">
                                <div className="flex items-start gap-2">
                                  <div className="space-y-0.5">
                                    <div className="flex items-center gap-2">
                                      <span className="text-xs font-bold text-slate-950 dark:text-white print:text-black">
                                        {sub.subItemName || sub.description}
                                      </span>
                                      <span className="text-[10px] text-slate-500 dark:text-slate-400 print:text-black font-mono">
                                        · {sub.itemCode}
                                      </span>
                                    </div>
                                    <p className="text-[11px] text-slate-600 dark:text-slate-400 print:text-gray-600 line-clamp-1">
                                      Under Item {group.parentCode}: {group.parentDescription}
                                    </p>
                                  </div>
                                </div>
                              </td>

                              <td className="py-2.5 px-3 text-center font-mono text-slate-700 dark:text-slate-300 print:text-black text-xs">
                                {sub.unit}
                              </td>

                              <td className="py-2.5 px-3 text-right font-mono text-slate-900 dark:text-slate-200 print:text-black text-xs tabular-nums">
                                {formatINR(sub.rate, false)}
                              </td>

                              <td className="py-2.5 px-3 text-center">
                                <input
                                  type="number"
                                  min="0.1"
                                  step="any"
                                  value={sub.quantity}
                                  onChange={(e) => onUpdateQuantity(sub.id, parseFloat(e.target.value) || 0)}
                                  className="w-20 bg-white dark:bg-slate-950 print:bg-transparent border border-slate-300 dark:border-slate-700 print:border-gray-400 rounded px-1.5 py-1 text-center font-mono text-slate-900 dark:text-white print:text-black font-semibold text-xs focus:outline-none focus:border-emerald-600 dark:focus:border-emerald-500"
                                />
                              </td>

                              <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-950 dark:text-slate-100 print:text-black text-xs tabular-nums">
                                {formatINR(sub.lineTotal, false)}
                              </td>

                              <td className="py-2.5 px-2 text-center no-print">
                                <button
                                  onClick={() => onRemoveItem(sub.id)}
                                  className="text-slate-500 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-400 p-1 transition-colors"
                                  title={`Remove Sub-item ${sub.itemCode}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Calculations & Cost Breakdown Section */}
            <EstimateCostSummary
              totalBeforeContingency={totalBeforeContingency}
              contingencyPercent={contingencyPercent}
              contingencyAmount={contingencyAmount}
              grandTotal={grandTotal}
              onChangeContingencyPercent={setContingencyPercent}
            />
          </>
        )}
      </div>

      {/* Clear All BOQ Items Confirmation Popup */}
      {isClearConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 dark:bg-black/75 backdrop-blur-sm print:hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-boq-confirm-title"
          onClick={() => setIsClearConfirmOpen(false)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-100 dark:bg-rose-500/15 border border-rose-300 dark:border-rose-500/30 flex items-center justify-center text-rose-700 dark:text-rose-400 shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="clear-boq-confirm-title" className="text-sm font-bold text-slate-950 dark:text-white">
                    Clear All BOQ Estimate Items?
                  </h3>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    This will remove every line item from your current BOQ.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsClearConfirmOpen(false)}
                className="p-1 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800"
                aria-label="Close confirmation dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs">
              <div className="rounded-xl bg-rose-50 dark:bg-rose-950/25 border border-rose-200 dark:border-rose-500/30 p-3 space-y-1">
                <div className="flex items-center justify-between font-medium text-slate-800 dark:text-slate-200">
                  <span>Items to be cleared:</span>
                  <span className="font-mono font-bold text-rose-700 dark:text-rose-300">
                    {estimateItems.length} {estimateItems.length === 1 ? 'item' : 'items'} ({groupedBOQ.length} {groupedBOQ.length === 1 ? 'heading' : 'headings'})
                  </span>
                </div>
                <div className="flex items-center justify-between font-medium text-slate-800 dark:text-slate-200">
                  <span>Current Estimate Grand Total:</span>
                  <span className="font-mono font-bold text-slate-950 dark:text-white">
                    {formatINR(grandTotal)}
                  </span>
                </div>
              </div>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                Are you sure you want to clear all items from the BOQ estimate? Your Room Inventory, Floor Plan, and DSR Catalog schedule will not be affected.
              </p>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsClearConfirmOpen(false)}
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium text-slate-800 dark:text-slate-200 bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsClearConfirmOpen(false);
                  onClearEstimate();
                }}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 border border-rose-500 shadow-sm transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Yes, Clear All Items</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
