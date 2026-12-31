import React from 'react';
import { computeRoomBuildingLoad } from '../../data/wattageTable';

type RoomLoadResult = ReturnType<typeof computeRoomBuildingLoad>;

interface RoomWiseBreakdownTabProps {
  filteredRoomLoads: RoomLoadResult[];
  acFormulaLabel: string;
}

export const RoomWiseBreakdownTab: React.FC<RoomWiseBreakdownTabProps> = ({
  filteredRoomLoads,
  acFormulaLabel,
}) => (
  <div className="overflow-x-auto max-h-[62vh] overflow-y-auto">
    <table className="w-full text-left text-xs border-collapse">
      <thead className="bg-slate-100 dark:bg-slate-950 text-slate-800 dark:text-slate-300 border-b border-slate-300 dark:border-slate-800 sticky top-0 z-10">
        <tr>
          <th className="py-2.5 px-3 text-center w-12">Sl.</th>
          <th className="py-2.5 px-3 min-w-[120px]">Floor</th>
          <th className="py-2.5 px-3 min-w-[150px]">Room</th>
          <th className="py-2.5 px-3 text-right">Area (m²)</th>
          <th className="py-2.5 px-3 text-right text-cyan-800 dark:text-cyan-300">
            Conn. ×DF (W)
          </th>
          <th className="py-2.5 px-3 text-right text-sky-800 dark:text-sky-300">
            AC ({acFormulaLabel})
          </th>
          <th className="py-2.5 px-3 text-right text-amber-800 dark:text-amber-200">
            Emg ×DF (W)
          </th>
          <th
            className="py-2.5 px-3 text-right text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/20"
            title="Total Emergency Load = Connected*DF + Emergency*DF"
          >
            Total Emg Load (kW)
          </th>
          <th className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300">Raw (W)</th>
          <th
            className="py-2.5 px-3 text-right text-slate-950 dark:text-white bg-slate-200/70 dark:bg-slate-900"
            title="Total Raw Load = Raw Load * DF"
          >
            Total Raw Load (kW)
          </th>
          <th
            className="py-2.5 px-3 text-right text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/20"
            title="Total Load = Total Emergency Load + Total Raw Load"
          >
            Total Load (kW)
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 font-mono tabular-nums">
        {filteredRoomLoads.map((r, idx) => (
          <tr key={r.rowId} className="hover:bg-slate-50 dark:hover:bg-slate-800/35 transition-colors">
            <td className="py-2 px-3 text-center text-emerald-700 dark:text-emerald-400 font-semibold">
              {idx + 1}
            </td>
            <td className="py-2 px-3 font-sans text-slate-700 dark:text-slate-300">{r.floor}</td>
            <td className="py-2 px-3 font-sans">
              <div className="font-semibold text-slate-950 dark:text-white">{r.room}</div>
              {(r.luxCategoryLabel || r.targetLux > 0) && (
                <div className="text-[10px] text-amber-700 dark:text-amber-300/90 mt-0.5">
                  {r.luxCategoryLabel ? r.luxCategoryLabel : 'Custom Lux'}
                  {r.targetLux > 0 ? ` · ${r.targetLux} lx` : ''}
                </div>
              )}
            </td>
            <td className="py-2 px-3 text-right text-slate-700 dark:text-slate-300">
              {r.areaSqm > 0 ? r.areaSqm.toFixed(1) : '–'}
            </td>
            <td className="py-2 px-3 text-right text-cyan-700 dark:text-cyan-300">
              <div>{Math.round(r.connectedDemandWatts).toLocaleString()}</div>
              {r.lightingWatts > 0 && (
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  Lights: {Math.round(r.lightingWatts).toLocaleString()} W
                </div>
              )}
            </td>
            <td className="py-2 px-3 text-right text-sky-700 dark:text-sky-300">
              {r.acQty > 0 ? (
                <div>
                  <div>{Math.round(r.acWatts).toLocaleString()} W</div>
                  <div className="text-[10px] text-slate-600 dark:text-slate-400">
                    {r.acTonnagePerUnit}T × {r.acQty}
                  </div>
                </div>
              ) : (
                <span className="text-slate-400 dark:text-slate-500">–</span>
              )}
            </td>
            <td className="py-2 px-3 text-right text-amber-800 dark:text-amber-200">
              {Math.round(r.emergencyDemandWatts).toLocaleString()}
            </td>
            <td className="py-2 px-3 text-right font-bold text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/10">
              {(r.totalEmergencyDemandWatts / 1000).toFixed(2)}
            </td>
            <td className="py-2 px-3 text-right text-slate-700 dark:text-slate-300">
              {Math.round(r.rawWattsH17H21).toLocaleString()}
            </td>
            <td className="py-2 px-3 text-right font-bold text-slate-950 dark:text-white bg-slate-100/70 dark:bg-slate-900/50">
              {(r.totalRawDemandWatts / 1000).toFixed(2)}
            </td>
            <td className="py-2 px-3 text-right text-emerald-800 dark:text-emerald-300 font-bold bg-emerald-50/70 dark:bg-emerald-950/10">
              {(r.totalDemandWatts / 1000).toFixed(2)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);
