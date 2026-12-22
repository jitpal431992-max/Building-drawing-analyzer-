import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Scale,
  Plus,
  Copy,
  Check,
  Download,
  Trash2,
  AlertTriangle,
  Search,
  Sparkles,
  FileText,
  Table2,
  Tag,
  SlidersHorizontal,
  ArrowUpRight,
  ArrowDownRight,
  Equal,
  Star,
} from 'lucide-react';
import { DSRMasterItem, DSRVariantItem } from '../types';
import { formatRateINR } from '../utils/formatters';
import {
  buildComparisonCsv,
  buildKeyDiffHighlights,
  buildSpecComparisonRows,
  buildTagComparison,
  buildVariantMatrix,
  CompareEntry,
  computeWordDiffAgainstBaseline,
  DiffToken,
  makeCompareKey,
} from '../utils/dsrCompare';

interface CompareDrawerModalProps {
  isOpen: boolean;
  entries: CompareEntry[];
  allItems: DSRMasterItem[];
  maxItems?: number;
  onClose: () => void;
  onRemove: (key: string) => void;
  onClear: () => void;
  onAddEntry: (item: DSRMasterItem, variant?: DSRVariantItem) => void;
  onAddToEstimate: (item: DSRMasterItem, variant?: DSRVariantItem) => void;
  onViewPdfPage?: (page: number) => void;
  onNotify?: (msg: string) => void;
}

type CompareTab = 'specs' | 'text-diff' | 'variants' | 'tags';

function renderTokenStream(tokens: DiffToken[], mode: 'baseline' | 'target') {
  return tokens.map((tok, i) => {
    const needsSpace =
      i > 0 && !/^[.,;:)/]$/.test(tok.text) && !/^[(\/]$/.test(tokens[i - 1].text);
    const prefix = needsSpace ? ' ' : '';

    if (tok.kind === 'changed') {
      return (
        <React.Fragment key={i}>
          {prefix}
          <mark className="bg-amber-200/90 dark:bg-amber-500/30 text-amber-950 dark:text-amber-100 rounded px-0.5 font-semibold border-b-2 border-amber-500/70">
            {tok.text}
          </mark>
        </React.Fragment>
      );
    }

    if (tok.kind === 'missing') {
      return (
        <React.Fragment key={i}>
          {prefix}
          <mark
            className={
              mode === 'baseline'
                ? 'bg-sky-200/80 dark:bg-sky-500/25 text-sky-950 dark:text-sky-100 rounded px-0.5 font-semibold border-b-2 border-sky-500/60'
                : 'bg-rose-200/80 dark:bg-rose-500/25 text-rose-900 dark:text-rose-200 line-through rounded px-0.5'
            }
          >
            {tok.text}
          </mark>
        </React.Fragment>
      );
    }

    return (
      <React.Fragment key={i}>
        {prefix}
        <span className="text-slate-700 dark:text-slate-300">{tok.text}</span>
      </React.Fragment>
    );
  });
}

function getDeltaVsBaseline(baseline: CompareEntry, target: CompareEntry): {
  label: string;
  tone: 'same' | 'higher' | 'lower' | 'none';
} {
  if (baseline.ref.key === target.ref.key) {
    return { label: 'Baseline', tone: 'same' };
  }
  const bVal = baseline.rateNum ?? baseline.rateMin;
  const tVal = target.rateNum ?? target.rateMin;
  if (bVal === null || tVal === null) {
    return { label: '', tone: 'none' };
  }
  const isRange =
    (baseline.rateNum === null && baseline.rateMin !== null) ||
    (target.rateNum === null && target.rateMin !== null);
  const diff = tVal - bVal;
  if (Math.abs(diff) < 0.01) {
    return { label: isRange ? 'Same min rate' : 'Same rate', tone: 'same' };
  }
  const pct = bVal > 0 ? (diff / bVal) * 100 : null;
  const sign = diff > 0 ? '+' : '−';
  const absDiff = Math.abs(diff).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  const pctStr = pct !== null ? ` (${diff > 0 ? '+' : ''}${pct.toFixed(1)}%)` : '';
  return {
    label: `${sign}₹ ${absDiff}${pctStr}${isRange ? ' min' : ''}`,
    tone: diff > 0 ? 'higher' : 'lower',
  };
}

export const CompareDrawerModal: React.FC<CompareDrawerModalProps> = ({
  isOpen,
  entries,
  allItems,
  maxItems = 4,
  onClose,
  onRemove,
  onClear,
  onAddEntry,
  onAddToEstimate,
  onViewPdfPage,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<CompareTab>('specs');
  const [diffOnly, setDiffOnly] = useState<boolean>(true);
  const [baselineKey, setBaselineKey] = useState<string>('');
  const [highlightDiff, setHighlightDiff] = useState<boolean>(true);
  const [copied, setCopied] = useState<boolean>(false);
  const [showAddPicker, setShowAddPicker] = useState<boolean>(false);
  const [pickerQuery, setPickerQuery] = useState<string>('');
  const [onlyDiffVariants, setOnlyDiffVariants] = useState<boolean>(false);

  // Ensure baseline stays valid as items are added/removed
  useEffect(() => {
    if (entries.length === 0) {
      setBaselineKey('');
    } else if (!entries.some((e) => e.ref.key === baselineKey)) {
      setBaselineKey(entries[0].ref.key);
    }
  }, [entries, baselineKey]);

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showAddPicker) setShowAddPicker(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose, showAddPicker]);

  const baselineIndex = useMemo(() => {
    const idx = entries.findIndex((e) => e.ref.key === baselineKey);
    return idx >= 0 ? idx : 0;
  }, [entries, baselineKey]);

  const baselineEntry = entries[baselineIndex] || entries[0];

  const specRows = useMemo(() => buildSpecComparisonRows(entries), [entries]);
  const highlights = useMemo(
    () => buildKeyDiffHighlights(entries, specRows),
    [entries, specRows]
  );
  const variantMatrix = useMemo(() => buildVariantMatrix(entries), [entries]);
  const tagComparison = useMemo(() => buildTagComparison(entries), [entries]);

  const visibleSpecRows = useMemo(() => {
    const nonEmpty = specRows.filter((r) => r.status !== 'empty');
    if (!diffOnly || entries.length < 2) return nonEmpty;
    return nonEmpty.filter((r) => r.status === 'diff' || r.status === 'unique');
  }, [specRows, diffOnly, entries.length]);

  const diffSpecCount = useMemo(
    () => specRows.filter((r) => r.status === 'diff' || r.status === 'unique').length,
    [specRows]
  );

  const sameSpecCount = useMemo(
    () => specRows.filter((r) => r.status === 'same').length,
    [specRows]
  );

  // Word-level diffs vs baseline
  const descriptionDiffs = useMemo(() => {
    if (!baselineEntry || entries.length < 2) return null;
    const baseText = baselineEntry.item.d || '';
    const perEntry = entries.map((e, idx) => {
      if (idx === baselineIndex) {
        return { isBaseline: true, tokens: [] as DiffToken[] };
      }
      const { targetTokens } = computeWordDiffAgainstBaseline(baseText, e.item.d || '');
      return { isBaseline: false, tokens: targetTokens };
    });

    // Compute baseline highlights against the first non-baseline item so unique baseline terms stand out too
    const compareTarget = entries.find((_, idx) => idx !== baselineIndex);
    const baselineTokens = compareTarget
      ? computeWordDiffAgainstBaseline(baseText, compareTarget.item.d || '').baselineTokens
      : [];

    return { baselineTokens, perEntry };
  }, [entries, baselineEntry, baselineIndex]);

  // Quick unit mismatch check
  const hasUnitMismatch = useMemo(() => {
    const units = new Set(
      entries.map((e) => (e.unit && e.unit !== '–' ? e.unit.toLowerCase() : '')).filter(Boolean)
    );
    return units.size > 1;
  }, [entries]);

  // Lowest single numeric rate index for badge
  const lowestRateKey = useMemo(() => {
    if (entries.length < 2 || hasUnitMismatch) return null;
    const candidates = entries.filter((e) => (e.rateNum ?? e.rateMin) !== null);
    if (candidates.length < 2) return null;
    let best = candidates[0];
    let bestVal = (best.rateNum ?? best.rateMin) as number;
    for (const c of candidates.slice(1)) {
      const val = (c.rateNum ?? c.rateMin) as number;
      if (val < bestVal) {
        best = c;
        bestVal = val;
      }
    }
    const allEqual = candidates.every((c) => ((c.rateNum ?? c.rateMin) as number) === bestVal);
    return allEqual ? null : best.ref.key;
  }, [entries, hasUnitMismatch]);

  // Quick search results for "Add Item" inside modal
  const pickerResults = useMemo(() => {
    if (!showAddPicker) return [];
    const existingKeys = new Set(entries.map((e) => e.ref.key));
    const q = pickerQuery.trim().toLowerCase();
    const words = q.split(/\s+/).filter(Boolean);
    const out: Array<{ item: DSRMasterItem; variant?: DSRVariantItem; key: string }> = [];

    for (const it of allItems) {
      if (it.isDeleted) continue;
      if (words.length > 0) {
        const blob = `${it.c} ${it.t} ${it.h} ${it.d} ${(it.tg || []).join(' ')}`.toLowerCase();
        const itemMatches = words.every((w) => blob.includes(w));
        if (!itemMatches) continue;
      }
      const key = makeCompareKey(it.id);
      if (!existingKeys.has(key)) {
        out.push({ item: it, key });
      }
      if (out.length >= 25) break;
    }
    return out;
  }, [showAddPicker, pickerQuery, allItems, entries]);

  // Grouped spec rows for visual clarity
  const groupedSpecRows = useMemo(() => {
    const groups: Array<{ name: string; rows: typeof visibleSpecRows }> = [];
    const map = new Map<string, typeof visibleSpecRows>();
    for (const row of visibleSpecRows) {
      if (!map.has(row.group)) {
        const list: typeof visibleSpecRows = [];
        map.set(row.group, list);
        groups.push({ name: row.group, rows: list });
      }
      map.get(row.group)!.push(row);
    }
    return groups;
  }, [visibleSpecRows]);

  const displayedVariantRows = useMemo(() => {
    if (!onlyDiffVariants) return variantMatrix;
    return variantMatrix.filter((r) => r.differs);
  }, [variantMatrix, onlyDiffVariants]);

  const handleCopySummary = () => {
    const lines: string[] = [
      `CPWD DSR (E&M) 2025 — Specification Comparison (${entries.map((e) => e.displayCode).join(' vs ')})`,
      '',
    ];
    if (highlights.length > 0) {
      lines.push('Key Differences:');
      highlights.forEach((h) => lines.push(`• ${h.label}: ${h.summary}`));
      lines.push('');
    }
    lines.push('Rates:');
    entries.forEach((e) => {
      lines.push(`• ${e.displayCode} (${e.unit}): ${e.rateLabel}`);
    });
    navigator.clipboard.writeText(lines.join('\n'));
    setCopied(true);
    onNotify?.('Copied comparison summary to clipboard.');
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadCsv = () => {
    const csv = buildComparisonCsv(entries, specRows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `DSR_2025_Compare_${entries.map((e) => e.displayCode.replace(/[^\w.-]/g, '')).join('_vs_')}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onNotify?.('Exported comparison table as CSV.');
  };

  if (!isOpen) return null;

  const canAddMore = entries.length < maxItems;
  const colTemplate = {
    gridTemplateColumns: `200px repeat(${Math.max(1, entries.length)}, minmax(220px, 1fr))`,
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white dark:bg-[#0d121b] border border-slate-300 dark:border-slate-700 rounded-2xl shadow-2xl w-full max-w-[1440px] max-h-[92vh] flex flex-col overflow-hidden">
        {/* Sticky Modal Header */}
        <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/90 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-500/20 border border-emerald-300 dark:border-emerald-500/40 flex items-center justify-center shrink-0">
              <Scale className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2 truncate">
                <span>DSR 2025 Specification Comparison</span>
                <span className="font-mono text-xs font-semibold px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                  {entries.length}/{maxItems}
                </span>
              </h2>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                Side-by-side rates, technical specs, clause diffs, and variant matching
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {canAddMore && (
              <button
                type="button"
                onClick={() => setShowAddPicker((prev) => !prev)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Item</span>
              </button>
            )}
            {entries.length >= 2 && (
              <>
                <button
                  type="button"
                  onClick={handleCopySummary}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 transition-colors"
                  title="Copy text comparison summary"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden sm:inline">{copied ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 transition-colors"
                  title="Export comparison table as CSV"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">CSV</span>
                </button>
              </>
            )}
            {entries.length > 0 && (
              <button
                type="button"
                onClick={onClear}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-slate-300 dark:border-slate-700 transition-colors"
                title="Clear all compared items"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Clear</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors"
              aria-label="Close comparison"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Optional Inline Quick Add Search Panel */}
        {showAddPicker && canAddMore && (
          <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-emerald-50/50 dark:bg-slate-900/90 shrink-0">
            <div className="flex items-center gap-2 mb-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-2" />
                <input
                  type="search"
                  autoFocus
                  value={pickerQuery}
                  onChange={(e) => setPickerQuery(e.target.value)}
                  placeholder="Search DSR 2025 item code or spec to add (e.g. 1.3, modular switch, RCCB, 4 core)…"
                  className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg pl-8.5 pr-3 py-1.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-emerald-500"
                />
              </div>
              <button
                type="button"
                onClick={() => setShowAddPicker(false)}
                className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Done
              </button>
            </div>
            <div className="max-h-44 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
              {pickerResults.length === 0 ? (
                <div className="p-3 text-xs text-slate-500 text-center">
                  No additional matching DSR 2025 items found.
                </div>
              ) : (
                pickerResults.map(({ item, key }) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      onAddEntry(item);
                      if (entries.length + 1 >= maxItems) {
                        setShowAddPicker(false);
                      }
                    }}
                    className="w-full px-3 py-2 text-left hover:bg-emerald-50 dark:hover:bg-slate-900 flex items-center justify-between gap-3 transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-xs text-emerald-700 dark:text-emerald-400">
                          {item.c}
                        </span>
                        <span className="text-[11px] font-medium text-blue-700 dark:text-blue-300 truncate">
                          {item.t}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate mt-0.5">
                        {item.d}
                      </p>
                    </div>
                    <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 shrink-0 inline-flex items-center gap-1">
                      <Plus className="w-3 h-3" /> Add
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto">
          {entries.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <Scale className="w-10 h-10 text-slate-400 mx-auto" />
              <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                No DSR 2025 items selected for comparison
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                Click the <strong>Compare</strong> button on up to {maxItems} items or individual
                variants in the DSR 2025 catalog, or click <strong>Add Item</strong> above to pick
                items directly.
              </p>
              <button
                type="button"
                onClick={() => setShowAddPicker(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" /> Add First Item
              </button>
            </div>
          ) : (
            <div className="p-4 sm:p-5 space-y-4">
              {/* Unit Mismatch Warning Banner */}
              {hasUnitMismatch && (
                <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-300 dark:border-rose-800/60 flex items-start gap-2.5 text-xs text-rose-900 dark:text-rose-200">
                  <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <strong className="font-semibold">Different units of measurement detected.</strong>{' '}
                    Direct rate comparisons may not be apples-to-apples:{' '}
                    <span className="font-mono">
                      {entries.map((e) => `${e.displayCode} (${e.unit})`).join(' · ')}
                    </span>
                  </div>
                </div>
              )}

              {/* Key Differences at a Glance Strip */}
              {entries.length >= 2 && highlights.length > 0 && (
                <div className="rounded-xl border border-amber-300/80 dark:border-amber-500/35 bg-amber-50/70 dark:bg-amber-950/20 p-3 sm:p-3.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900 dark:text-amber-300 mb-2">
                    <Sparkles className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                    <span>Key Differences at a Glance</span>
                    <span className="ml-auto text-[11px] font-medium text-amber-800/80 dark:text-amber-300/80 font-mono">
                      {diffSpecCount} differing · {sameSpecCount} matching specs
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {highlights.map((h, i) => {
                      const cls =
                        h.tone === 'rose'
                          ? 'bg-rose-100/90 dark:bg-rose-950/60 border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-200'
                          : h.tone === 'emerald'
                          ? 'bg-emerald-100/90 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
                          : h.tone === 'cyan'
                          ? 'bg-cyan-100/80 dark:bg-cyan-950/50 border-cyan-300 dark:border-cyan-700 text-cyan-900 dark:text-cyan-200'
                          : 'bg-white/90 dark:bg-slate-900/90 border-amber-300/80 dark:border-amber-600/40 text-slate-900 dark:text-slate-100';
                      return (
                        <div key={`${h.label}-${i}`} className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${cls}`}>
                          <span className="font-bold uppercase tracking-wide text-[10px] opacity-80 block">
                            {h.label}
                          </span>
                          <span className="font-medium leading-snug block mt-0.5">{h.summary}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Single-item prompt */}
              {entries.length === 1 && (
                <div className="rounded-xl border border-dashed border-emerald-400 dark:border-emerald-500/40 bg-emerald-50/50 dark:bg-emerald-950/15 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900 dark:text-emerald-200">
                  <span>
                    Select at least <strong>1 more DSR 2025 item</strong> to highlight specification
                    and rate differences side-by-side.
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAddPicker(true)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add 2nd Item
                  </button>
                </div>
              )}

              {/* Navigation Tabs + View Options */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('specs')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      activeTab === 'specs'
                        ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                        : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Spec Comparison</span>
                    {entries.length >= 2 && (
                      <span
                        className={`font-mono text-[10px] px-1 rounded ${
                          activeTab === 'specs'
                            ? 'bg-white/25 dark:bg-slate-950/20'
                            : 'bg-amber-200 dark:bg-amber-500/25 text-amber-900 dark:text-amber-300'
                        }`}
                      >
                        {diffSpecCount} diff
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('text-diff')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      activeTab === 'text-diff'
                        ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                        : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Full Spec Diff</span>
                  </button>

                  {variantMatrix.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('variants')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        activeTab === 'variants'
                          ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                          : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Table2 className="w-3.5 h-3.5" />
                      <span>Variant Rates</span>
                      <span className="font-mono text-[10px] opacity-80">({variantMatrix.length})</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setActiveTab('tags')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      activeTab === 'tags'
                        ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                        : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Tag className="w-3.5 h-3.5" />
                    <span>Tags &amp; Footnotes</span>
                    {entries.length >= 2 && (
                      <span className="font-mono text-[10px] opacity-80">
                        ({tagComparison.allDiffering.length} unique)
                      </span>
                    )}
                  </button>
                </div>

                {/* Contextual Controls */}
                <div className="flex items-center gap-2 text-xs">
                  {activeTab === 'specs' && entries.length >= 2 && (
                    <label className="inline-flex items-center gap-1.5 cursor-pointer select-none font-medium text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={diffOnly}
                        onChange={(e) => setDiffOnly(e.target.checked)}
                        className="accent-emerald-600 rounded"
                      />
                      <span>Differences only</span>
                    </label>
                  )}
                  {activeTab === 'text-diff' && entries.length >= 2 && (
                    <label className="inline-flex items-center gap-1.5 cursor-pointer select-none font-medium text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={highlightDiff}
                        onChange={(e) => setHighlightDiff(e.target.checked)}
                        className="accent-amber-500 rounded"
                      />
                      <span>Highlight differing words</span>
                    </label>
                  )}
                  {activeTab === 'variants' && entries.length >= 2 && (
                    <label className="inline-flex items-center gap-1.5 cursor-pointer select-none font-medium text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        checked={onlyDiffVariants}
                        onChange={(e) => setOnlyDiffVariants(e.target.checked)}
                        className="accent-emerald-600 rounded"
                      />
                      <span>Only differing rows</span>
                    </label>
                  )}
                </div>
              </div>

              {/* Scrollable Comparison Grid Wrapper */}
              <div className="overflow-x-auto pb-1">
                <div className="min-w-[680px] space-y-3">
                  {/* Sticky Column Header Cards */}
                  <div className="grid gap-2.5" style={colTemplate}>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3 flex flex-col justify-between">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Reference Baseline
                        </span>
                        <div className="text-xs font-semibold text-slate-900 dark:text-white mt-1 font-mono">
                          {baselineEntry.displayCode}
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 leading-snug">
                          Rate deltas &amp; text diffs are measured against the baseline item.
                        </p>
                      </div>
                      <div className="flex items-center gap-2 mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-[10px] font-semibold">
                        <span className="inline-flex items-center gap-1 text-amber-800 dark:text-amber-300">
                          <span className="w-2 h-2 rounded-sm bg-amber-400 inline-block" /> Differs
                        </span>
                        <span className="inline-flex items-center gap-1 text-cyan-800 dark:text-cyan-300">
                          <span className="w-2 h-2 rounded-sm bg-cyan-400 inline-block" /> Unique
                        </span>
                      </div>
                    </div>

                    {entries.map((entry) => {
                      const isBase = entry.ref.key === baselineEntry.ref.key;
                      const isLowest = entry.ref.key === lowestRateKey;
                      const delta = getDeltaVsBaseline(baselineEntry, entry);
                      return (
                        <div
                          key={entry.ref.key}
                          className={`rounded-xl border p-3 flex flex-col justify-between transition-colors ${
                            isBase
                              ? 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-400 dark:border-emerald-500/50'
                              : 'bg-white dark:bg-slate-900/90 border-slate-300 dark:border-slate-700'
                          }`}
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                <span className="font-mono font-bold text-sm text-emerald-800 dark:text-emerald-400">
                                  {entry.displayCode}
                                </span>
                                {entry.item.p && onViewPdfPage && (
                                  <button
                                    type="button"
                                    onClick={() => onViewPdfPage(entry.item.p)}
                                    className="text-[10px] font-mono px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300"
                                    title={`Open PDF page ${entry.item.p}`}
                                  >
                                    p.{entry.item.p}
                                  </button>
                                )}
                                {isLowest && (
                                  <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-600 text-white">
                                    Lowest
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => onRemove(entry.ref.key)}
                                className="p-1 -m-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded"
                                title="Remove from comparison"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            <div className="text-[11px] font-semibold text-blue-700 dark:text-blue-300 mt-1 line-clamp-1">
                              {entry.displayTitle}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {entry.item.g} › {entry.item.h}
                            </div>

                            {/* Rate readout + Delta vs Baseline */}
                            <div className="mt-2 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                              <div className="flex items-baseline justify-between gap-1.5 flex-wrap">
                                <span className="font-mono font-bold text-sm text-slate-950 dark:text-white tabular-nums">
                                  {entry.rateLabel}
                                </span>
                                <span className="text-[11px] text-slate-600 dark:text-slate-400">
                                  / {entry.unit}
                                </span>
                              </div>
                              {entries.length >= 2 && delta.label && (
                                <div className="mt-1">
                                  <span
                                    className={`inline-flex items-center gap-0.5 text-[10px] font-semibold font-mono px-1.5 py-0.5 rounded ${
                                      delta.tone === 'higher'
                                        ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300'
                                        : delta.tone === 'lower'
                                        ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                                        : 'bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                                    }`}
                                  >
                                    {delta.tone === 'higher' && <ArrowUpRight className="w-3 h-3" />}
                                    {delta.tone === 'lower' && <ArrowDownRight className="w-3 h-3" />}
                                    {delta.tone === 'same' && <Equal className="w-2.5 h-2.5" />}
                                    {delta.label}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Column Actions */}
                          <div className="flex items-center gap-1.5 mt-2.5 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                            {entries.length >= 2 && (
                              <button
                                type="button"
                                onClick={() => setBaselineKey(entry.ref.key)}
                                disabled={isBase}
                                className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded text-[10px] font-semibold transition-colors ${
                                  isBase
                                    ? 'bg-emerald-600/15 text-emerald-800 dark:text-emerald-300 border border-emerald-400/50 cursor-default'
                                    : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700'
                                }`}
                              >
                                <Star className={`w-2.5 h-2.5 ${isBase ? 'fill-current' : ''}`} />
                                {isBase ? 'Baseline' : 'Set Base'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                onAddToEstimate(
                                  entry.item,
                                  entry.variant || entry.activeVariants[0]
                                )
                              }
                              className="inline-flex items-center justify-center gap-1 px-2 py-1 rounded text-[10px] font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
                              title="Add to BOQ Estimate"
                            >
                              <Plus className="w-3 h-3" /> BOQ
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* TAB 1: Structured Specification Matrix */}
                  {activeTab === 'specs' && (
                    <div className="space-y-3">
                      {groupedSpecRows.length === 0 ? (
                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-8 text-center text-xs text-slate-600 dark:text-slate-400">
                          All extracted structured specifications are identical across these items.
                          Uncheck <strong>Differences only</strong> to view matching specs, or open{' '}
                          <strong>Full Spec Diff</strong> to check clause-level wording differences.
                        </div>
                      ) : (
                        groupedSpecRows.map((group) => (
                          <div
                            key={group.name}
                            className="rounded-xl border border-slate-300 dark:border-slate-800 overflow-hidden"
                          >
                            <div className="bg-slate-100 dark:bg-slate-900 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 border-b border-slate-300 dark:border-slate-800">
                              {group.name}
                            </div>
                            <div className="divide-y divide-slate-200 dark:divide-slate-800/80">
                              {group.rows.map((row) => {
                                const isDiff = row.status === 'diff';
                                const isUnique = row.status === 'unique';
                                const rowBg = isDiff
                                  ? 'bg-amber-50/70 dark:bg-amber-950/18'
                                  : isUnique
                                  ? 'bg-cyan-50/60 dark:bg-cyan-950/18'
                                  : 'bg-white dark:bg-slate-950/40';
                                return (
                                  <div
                                    key={row.id}
                                    className={`grid gap-2.5 px-3 py-2.5 items-start ${rowBg}`}
                                    style={colTemplate}
                                  >
                                    <div className="pr-2">
                                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                                        {row.label}
                                      </div>
                                      {entries.length >= 2 && (
                                        <span
                                          className={`inline-block mt-1 text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded ${
                                            isDiff
                                              ? 'bg-amber-200 dark:bg-amber-500/25 text-amber-900 dark:text-amber-200'
                                              : isUnique
                                              ? 'bg-cyan-200 dark:bg-cyan-500/25 text-cyan-900 dark:text-cyan-200'
                                              : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                                          }`}
                                        >
                                          {isDiff ? 'Differs' : isUnique ? 'Only in 1' : 'Same'}
                                        </span>
                                      )}
                                    </div>

                                    {row.values.map((val, idx) => {
                                      const baseVal = (row.values[baselineIndex] || '').toLowerCase().trim();
                                      const myVal = val.toLowerCase().trim();
                                      const differsFromBase =
                                        entries.length >= 2 &&
                                        idx !== baselineIndex &&
                                        (isDiff || isUnique) &&
                                        myVal !== baseVal;
                                      return (
                                        <div
                                          key={entries[idx].ref.key}
                                          className={`text-xs leading-relaxed rounded-lg px-2 py-1 border ${
                                            differsFromBase
                                              ? isUnique
                                                ? 'border-cyan-300 dark:border-cyan-600/50 bg-white/90 dark:bg-slate-900/90 text-slate-950 dark:text-cyan-100 font-medium'
                                                : 'border-amber-300 dark:border-amber-500/50 bg-white/90 dark:bg-slate-900/90 text-slate-950 dark:text-amber-100 font-medium'
                                              : 'border-transparent text-slate-700 dark:text-slate-300'
                                          }`}
                                        >
                                          {val ? (
                                            val
                                          ) : (
                                            <span className="text-slate-400 dark:text-slate-600 italic">
                                              Not specified
                                            </span>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {/* TAB 2: Full Word-Level Description Diff */}
                  {activeTab === 'text-diff' && (
                    <div className="space-y-2.5">
                      {entries.length >= 2 && highlightDiff && (
                        <div className="flex flex-wrap items-center gap-3 text-[11px] px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                          <span className="font-semibold">Diff legend (vs {baselineEntry.displayCode}):</span>
                          <span className="inline-flex items-center gap-1">
                            <mark className="bg-sky-200/80 dark:bg-sky-500/25 text-sky-950 dark:text-sky-100 rounded px-1 font-semibold">
                              clause
                            </mark>
                            Only in baseline
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <mark className="bg-amber-200/90 dark:bg-amber-500/30 text-amber-950 dark:text-amber-100 rounded px-1 font-semibold">
                              clause
                            </mark>
                            Changed / added vs baseline
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <span className="text-slate-600 dark:text-slate-400">plain text</span>
                            = identical wording
                          </span>
                        </div>
                      )}

                      <div className="grid gap-2.5" style={colTemplate}>
                        <div className="px-3 py-3 text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Full CPWD DSR 2025 Specification
                          {entries.some((e) => e.variant) && (
                            <div className="text-[11px] font-normal text-slate-500 mt-1">
                              Includes selected variant title below description.
                            </div>
                          )}
                        </div>
                        {entries.map((entry, idx) => {
                          const isBase = idx === baselineIndex;
                          const tokens =
                            descriptionDiffs && highlightDiff
                              ? isBase
                                ? descriptionDiffs.baselineTokens
                                : descriptionDiffs.perEntry[idx]?.tokens
                              : null;

                          return (
                            <div
                              key={entry.ref.key}
                              className={`rounded-xl border p-3.5 text-xs leading-relaxed ${
                                isBase
                                  ? 'bg-emerald-50/40 dark:bg-emerald-950/15 border-emerald-300 dark:border-emerald-500/40'
                                  : 'bg-white dark:bg-slate-900/70 border-slate-300 dark:border-slate-700'
                              }`}
                            >
                              {tokens && tokens.length > 0
                                ? renderTokenStream(tokens, isBase ? 'baseline' : 'target')
                                : entry.item.d}
                              {entry.variant && (
                                <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-800">
                                  <span className="text-[10px] uppercase font-bold text-slate-500 block">
                                    Selected Variant
                                  </span>
                                  <span className="font-semibold text-emerald-800 dark:text-emerald-300">
                                    {entry.variant.code} — {entry.variant.name}
                                  </span>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* TAB 3: Variant Rate Matrix */}
                  {activeTab === 'variants' && (
                    <div className="rounded-xl border border-slate-300 dark:border-slate-800 overflow-hidden">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="bg-slate-100 dark:bg-slate-900 border-b border-slate-300 dark:border-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                            <th className="py-2.5 px-3 min-w-[200px]">Variant / Rating</th>
                            {entries.map((e) => (
                              <th key={e.ref.key} className="py-2.5 px-3 text-right min-w-[140px]">
                                <span className="font-mono text-emerald-700 dark:text-emerald-400">
                                  {e.displayCode}
                                </span>
                              </th>
                            ))}
                            {entries.length >= 2 && (
                              <th className="py-2.5 px-3 text-right min-w-[125px]">Spread (Δ)</th>
                            )}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                          {displayedVariantRows.length === 0 ? (
                            <tr>
                              <td
                                colSpan={entries.length + (entries.length >= 2 ? 2 : 1)}
                                className="py-6 text-center text-slate-500"
                              >
                                No differing variant rows found.
                              </td>
                            </tr>
                          ) : (
                            displayedVariantRows.map((row) => (
                              <tr
                                key={row.matchKey}
                                className={
                                  row.differs && entries.length >= 2
                                    ? 'bg-amber-50/50 dark:bg-amber-950/15'
                                    : 'bg-white dark:bg-slate-950/40'
                                }
                              >
                                <td className="py-2 px-3 font-medium text-slate-900 dark:text-slate-100">
                                  {row.label}
                                </td>
                                {row.cells.map((cell, ci) => {
                                  if (!cell) {
                                    return (
                                      <td
                                        key={entries[ci].ref.key}
                                        className="py-2 px-3 text-right text-slate-400 dark:text-slate-600 italic"
                                      >
                                        —
                                      </td>
                                    );
                                  }
                                  const isRowMin =
                                    entries.length >= 2 &&
                                    row.spread > 0.01 &&
                                    cell.rateNum === row.minRate;
                                  return (
                                    <td
                                      key={entries[ci].ref.key}
                                      className="py-2 px-3 text-right font-mono tabular-nums"
                                    >
                                      <div className="inline-flex items-center justify-end gap-1.5">
                                        <span
                                          className={
                                            isRowMin
                                              ? 'font-bold text-emerald-700 dark:text-emerald-400'
                                              : 'font-semibold text-slate-900 dark:text-slate-100'
                                          }
                                        >
                                          {formatRateINR(cell.variant.rate)}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onAddToEstimate(entries[ci].item, cell.variant)
                                          }
                                          className="p-0.5 rounded bg-emerald-100 hover:bg-emerald-200 dark:bg-emerald-500/20 dark:hover:bg-emerald-500/35 text-emerald-800 dark:text-emerald-300"
                                          title={`Add ${cell.variant.code} to BOQ`}
                                        >
                                          <Plus className="w-3 h-3" />
                                        </button>
                                      </div>
                                      <div className="text-[10px] text-slate-500">
                                        {cell.variant.code} · {cell.variant.unit}
                                      </div>
                                    </td>
                                  );
                                })}
                                {entries.length >= 2 && (
                                  <td className="py-2 px-3 text-right font-mono text-[11px] tabular-nums">
                                    {row.spread > 0.01 ? (
                                      <span className="font-semibold text-amber-800 dark:text-amber-300">
                                        ₹ {row.spread.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                                        {row.spreadPct !== null && (
                                          <span className="block text-[10px] opacity-80">
                                            +{row.spreadPct.toFixed(1)}%
                                          </span>
                                        )}
                                      </span>
                                    ) : (
                                      <span className="text-slate-400">—</span>
                                    )}
                                  </td>
                                )}
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* TAB 4: Tags & Footnotes */}
                  {activeTab === 'tags' && (
                    <div className="space-y-3">
                      {entries.length >= 2 && (
                        <div className="rounded-xl border border-slate-300 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-3.5">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-2">
                            Shared Spec Tags ({tagComparison.shared.length})
                          </div>
                          {tagComparison.shared.length === 0 ? (
                            <p className="text-xs text-slate-500 italic">No overlapping tags.</p>
                          ) : (
                            <div className="flex flex-wrap gap-1.5">
                              {tagComparison.shared.map((t) => (
                                <span
                                  key={t}
                                  className="text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700"
                                >
                                  {t}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="grid gap-2.5" style={colTemplate}>
                        <div className="px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Unique Tags &amp; Notes
                        </div>
                        {entries.map((entry, idx) => {
                          const uniqueTags =
                            entries.length >= 2
                              ? tagComparison.uniqueByEntry[idx]
                              : entry.item.tg || [];
                          return (
                            <div
                              key={entry.ref.key}
                              className="rounded-xl border border-slate-300 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-3 space-y-2.5"
                            >
                              <div>
                                <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-800 dark:text-cyan-400 mb-1.5">
                                  {entries.length >= 2 ? `Unique to ${entry.displayCode}` : 'Spec Tags'} ({uniqueTags.length})
                                </div>
                                {uniqueTags.length === 0 ? (
                                  <span className="text-[11px] text-slate-400 italic">None</span>
                                ) : (
                                  <div className="flex flex-wrap gap-1">
                                    {uniqueTags.map((t) => (
                                      <span
                                        key={t}
                                        className="text-[11px] px-2 py-0.5 rounded bg-cyan-50 dark:bg-cyan-500/20 text-cyan-900 dark:text-cyan-200 border border-cyan-300 dark:border-cyan-500/40 font-medium"
                                      >
                                        {t}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>

                              {entry.item.f && (
                                <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800/50 text-[11px] text-amber-900 dark:text-amber-300">
                                  <strong>Note:</strong> {entry.item.f}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
