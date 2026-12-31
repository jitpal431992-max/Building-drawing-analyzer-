import React from 'react';
import { formatINR, numberToIndianWords } from '../../utils/formatters';

interface EstimateCostSummaryProps {
  totalBeforeContingency: number;
  contingencyPercent: number;
  contingencyAmount: number;
  grandTotal: number;
  onChangeContingencyPercent: (val: number) => void;
}

export const EstimateCostSummary: React.FC<EstimateCostSummaryProps> = ({
  totalBeforeContingency,
  contingencyPercent,
  contingencyAmount,
  grandTotal,
  onChangeContingencyPercent,
}) => (
  <div className="mt-6 flex flex-col md:flex-row justify-between gap-6 pt-5 border-t border-slate-300 dark:border-slate-800 print:border-gray-400 print-single-column">
    {/* Left: Notes & In-words amount */}
    <div className="flex-1 space-y-3">
      <div className="bg-slate-50 dark:bg-slate-950/60 print:bg-gray-100 p-4 rounded-xl border border-slate-300 dark:border-slate-800 print:border-gray-300">
        <span className="text-xs uppercase font-bold text-slate-600 dark:text-slate-400 print:text-gray-600 block mb-1">
          Total Estimated Amount in Words (After Contingency):
        </span>
        <p className="text-sm font-semibold text-amber-800 dark:text-amber-300 print:text-black italic">
          {numberToIndianWords(Math.round(grandTotal))}
        </p>
      </div>

      {/* CPWD Standard Clauses */}
      <div className="text-[11px] text-slate-600 dark:text-slate-400 print:text-gray-700 space-y-1">
        <p>1. Rates are as per CPWD Delhi Schedule of Rates (E&amp;M) 2025.</p>
        <p>2. Quantities are tentative and subject to site measurement.</p>
        <p>3. Execution to be in accordance with CPWD General Specifications for Electrical Works.</p>
        <p>4. Contingency ({contingencyPercent}%) applied over Total Estimated Cost as per CPWD estimate norms.</p>
      </div>
    </div>

    {/* Right: Calculations summary card */}
    <div className="w-full md:w-96 bg-slate-50 dark:bg-slate-950/80 print:bg-gray-50 border border-slate-300 dark:border-slate-800 print:border-gray-400 rounded-xl p-4 space-y-2.5 text-xs">
      <div className="flex items-center justify-between text-sm font-bold text-slate-900 dark:text-slate-200 print:text-black">
        <span>Total:</span>
        <span className="font-mono tabular-nums">{formatINR(totalBeforeContingency)}</span>
      </div>

      <div className="flex items-center justify-between text-amber-800 dark:text-amber-300 print:text-gray-800">
        <div className="flex items-center gap-1">
          <span>Add Contingency:</span>
          <input
            type="number"
            min="0"
            max="50"
            step="any"
            value={contingencyPercent}
            onChange={(e) => onChangeContingencyPercent(parseFloat(e.target.value) || 0)}
            className="w-14 bg-white dark:bg-slate-900 print:bg-white border border-amber-400 dark:border-amber-500/40 print:border-gray-400 rounded px-1 text-center font-mono text-[11px] text-amber-900 dark:text-amber-200 print:text-black"
          />
          <span>%</span>
        </div>
        <span className="font-mono font-semibold tabular-nums">{formatINR(contingencyAmount)}</span>
      </div>

      <div className="pt-2.5 border-t-2 border-slate-300 dark:border-slate-700 print:border-black flex items-center justify-between text-sm sm:text-base font-bold text-emerald-700 dark:text-emerald-400 print:text-black">
        <span>Grand Total:</span>
        <span className="font-mono text-base sm:text-lg tabular-nums">{formatINR(grandTotal)}</span>
      </div>
    </div>
  </div>
);
