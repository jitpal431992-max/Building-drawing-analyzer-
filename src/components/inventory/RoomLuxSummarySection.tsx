import React from 'react';
import { Sun } from 'lucide-react';
import { InventoryRow } from '../../types';
import { LuxCalculationSettings, computeRowLux } from '../../data/luxLevels';
import { getEffectiveColumnLumens } from '../../data/inventorySchema';
import { useInventorySchema } from '../../context/InventorySchemaContext';

type RowLuxCalc = ReturnType<typeof computeRowLux>;

interface RoomLuxSummarySectionProps {
  rows: InventoryRow[];
  rowLuxCalcs: RowLuxCalc[];
  luxSettings: LuxCalculationSettings;
}

export const RoomLuxSummarySection: React.FC<RoomLuxSummarySectionProps> = ({
  rows,
  rowLuxCalcs,
  luxSettings,
}) => {
  const { schema } = useInventorySchema();

  if (!rows.some((_, i) => rowLuxCalcs[i]?.areaSqm > 0 && rowLuxCalcs[i]?.targetLux > 0)) {
    return null;
  }

  return (
    <div className="bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-3 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Sun className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          <span>Room-Wise Illumination &amp; Lux Requirement Summary (IS:3646)</span>
        </h3>
        <span className="text-xs text-slate-600 dark:text-slate-400 font-mono">
          Design Formula: Lumens = (Lux × Area m²) ÷ (UF {luxSettings.utilizationFactor} × MF{' '}
          {luxSettings.maintenanceFactor})
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {rows.map((row, idx) => {
          const calc = rowLuxCalcs[idx];
          if (!calc || calc.areaSqm <= 0 || calc.targetLux <= 0) return null;
          const isCompliant = calc.luxGap >= 0;
          const needed20wTubes =
            calc.lumenGap > 0 && luxSettings.lumenPer20wTube > 0
              ? Math.ceil(calc.lumenGap / luxSettings.lumenPer20wTube)
              : 0;
          const needed36wPanels =
            calc.lumenGap > 0 && luxSettings.lumenPer36wSurface > 0
              ? Math.ceil(calc.lumenGap / luxSettings.lumenPer36wSurface)
              : 0;
          const fallbackCol = schema.lightCols[0];
          const fallbackLumens = fallbackCol ? getEffectiveColumnLumens(fallbackCol) : 0;
          const neededFallback =
            !schema.byKey.tube20w &&
            !schema.byKey.surfaceLight36w &&
            calc.lumenGap > 0 &&
            fallbackLumens > 0
              ? Math.ceil(calc.lumenGap / fallbackLumens)
              : 0;

          return (
            <div
              key={row.id}
              className={`p-3.5 rounded-xl border text-xs space-y-2 ${
                isCompliant
                  ? 'bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-500/30'
                  : 'bg-amber-50/50 dark:bg-slate-950/80 border-amber-300 dark:border-amber-500/30'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[10px] font-mono text-slate-600 dark:text-slate-400">
                    Sl.no. {idx + 1}
                  </span>
                  <h4 className="font-bold text-slate-900 dark:text-white text-sm">
                    {row.room || `Room ${idx + 1}`}
                  </h4>
                  <span className="text-[11px] text-amber-800 dark:text-amber-300/90 block">
                    {calc.luxRefLabel}
                  </span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                    isCompliant
                      ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-500/30'
                      : 'bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-500/30'
                  }`}
                >
                  {isCompliant ? 'Lux Met' : 'Additional Light Req.'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-200 dark:border-slate-800/80 text-[11px]">
                <div>
                  <span className="text-slate-600 dark:text-slate-400 block">Effective Area</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-white">
                    {calc.areaSqm.toFixed(2)} m²
                  </span>
                </div>
                <div>
                  <span className="text-slate-600 dark:text-slate-400 block">
                    Target / Achieved Lux
                  </span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-white">
                    {calc.targetLux} /{' '}
                    <span
                      className={
                        isCompliant
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-300'
                      }
                    >
                      {Math.round(calc.achievedLux)} lx
                    </span>
                  </span>
                </div>
                <div>
                  <span className="text-slate-600 dark:text-slate-400 block">
                    Required Lumens
                  </span>
                  <span className="font-mono font-bold text-amber-800 dark:text-amber-300">
                    {Math.round(calc.requiredDesignLumens).toLocaleString()} lm
                  </span>
                </div>
                <div>
                  <span className="text-slate-600 dark:text-slate-400 block">
                    Installed Lumens
                  </span>
                  <span className="font-mono font-semibold text-cyan-800 dark:text-cyan-300">
                    {Math.round(calc.installedLumens).toLocaleString()} lm
                  </span>
                </div>
              </div>

              {!isCompliant && calc.lumenGap > 0 && (
                <div className="pt-1.5 border-t border-slate-200 dark:border-slate-800/80 text-[11px] text-slate-700 dark:text-slate-300">
                  <span className="text-amber-800 dark:text-amber-300 font-semibold">
                    Deficit: {Math.round(calc.lumenGap).toLocaleString()} lm
                  </span>
                  <span className="text-slate-600 dark:text-slate-400 block">
                    {neededFallback > 0 && fallbackCol
                      ? `Suggested: +${neededFallback} nos. ${fallbackCol.badgeId} ${fallbackCol.label}`
                      : [
                          needed20wTubes > 0
                            ? `+${needed20wTubes} nos. ${schema.getBadge('tube20w')} 20W Tube`
                            : '',
                          needed36wPanels > 0
                            ? `+${needed36wPanels} nos. ${schema.getBadge('surfaceLight36w')} 36W Surface`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' OR ')
                          .replace(/^/, 'Suggested: ')}
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
