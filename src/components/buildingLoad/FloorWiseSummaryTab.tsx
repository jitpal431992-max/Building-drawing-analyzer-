import React from 'react';
import { BuildingLoadSettings } from '../../data/wattageTable';

export interface FloorLoadSummaryRow {
  floorName: string;
  rooms: number;
  areaSqm: number;
  connectedDemandW: number;
  emergencyDemandW: number;
  totalEmergencyDemandW: number;
  rawW: number;
  totalRawDemandW: number;
  totalDemandW: number;
  kva: number;
}

export interface BuildingLoadTotalsSummary {
  areaSqm: number;
  connectedDemandW: number;
  emergencyDemandW: number;
  totalEmergencyDemandW: number;
  rawW: number;
  totalRawDemandW: number;
  totalDemandKw: number;
  totalKva: number;
}

interface FloorWiseSummaryTabProps {
  floorSummaries: FloorLoadSummaryRow[];
  buildingTotals: BuildingLoadTotalsSummary;
  roomCount: number;
  settings: BuildingLoadSettings;
  rawEmgRangeLabel: string;
  onJumpToFloor: (floorName: string) => void;
}

export const FloorWiseSummaryTab: React.FC<FloorWiseSummaryTabProps> = ({
  floorSummaries,
  buildingTotals,
  roomCount,
  settings,
  rawEmgRangeLabel,
  onJumpToFloor,
}) => (
  <div className="overflow-x-auto">
    <table className="w-full text-left text-xs border-collapse">
      <thead className="bg-slate-100 dark:bg-slate-950 text-slate-800 dark:text-slate-300 border-b border-slate-300 dark:border-slate-800">
        <tr>
          <th className="py-2.5 px-3 font-semibold">Floor</th>
          <th className="py-2.5 px-3 font-semibold text-right">Rooms</th>
          <th className="py-2.5 px-3 font-semibold text-right">Area (m²)</th>
          <th className="py-2.5 px-3 font-semibold text-right text-cyan-800 dark:text-cyan-300">
            Conn. ×{settings.connectedDiversityFactor} (kW)
          </th>
          <th className="py-2.5 px-3 font-semibold text-right text-amber-800 dark:text-amber-200">
            Emg ×{settings.emergencyDiversityFactor} (kW)
          </th>
          <th
            className="py-2.5 px-3 font-semibold text-right text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/20"
            title="Total Emergency Load = Connected Load × DF + Emergency Load × DF"
          >
            Total Emg Load (kW)
          </th>
          <th className="py-2.5 px-3 font-semibold text-right text-slate-700 dark:text-slate-300">
            Raw {rawEmgRangeLabel} (kW)
          </th>
          <th
            className="py-2.5 px-3 font-semibold text-right text-slate-950 dark:text-white bg-slate-200/70 dark:bg-slate-900"
            title="Total Raw Load = Raw Load × DF"
          >
            Total Raw Load (kW)
          </th>
          <th
            className="py-2.5 px-3 font-semibold text-right text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/20"
            title="Total Load = Total Emergency Load + Total Raw Load"
          >
            Total Load (kW)
          </th>
          <th className="py-2.5 px-3 font-semibold text-right text-emerald-700 dark:text-emerald-400">
            Est. kVA
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 font-mono tabular-nums">
        {floorSummaries.map((f) => (
          <tr key={f.floorName} className="hover:bg-slate-50 dark:hover:bg-slate-800/35 transition-colors">
            <td className="py-2.5 px-3 font-sans font-semibold text-slate-950 dark:text-white">
              <button
                type="button"
                onClick={() => onJumpToFloor(f.floorName)}
                className="text-left hover:text-emerald-700 dark:hover:text-emerald-300 underline decoration-slate-400 dark:decoration-slate-700 hover:decoration-emerald-500 dark:hover:decoration-emerald-400 underline-offset-4 transition-colors"
                title={`Jump to ${f.floorName} separated inventory table`}
              >
                {f.floorName}
              </button>
            </td>
            <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300">{f.rooms}</td>
            <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300">
              {f.areaSqm.toFixed(1)}
            </td>
            <td className="py-2.5 px-3 text-right text-cyan-700 dark:text-cyan-300">
              {(f.connectedDemandW / 1000).toFixed(2)}
            </td>
            <td className="py-2.5 px-3 text-right text-amber-800 dark:text-amber-200">
              {(f.emergencyDemandW / 1000).toFixed(2)}
            </td>
            <td className="py-2.5 px-3 text-right font-bold text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/10">
              {(f.totalEmergencyDemandW / 1000).toFixed(2)}
            </td>
            <td className="py-2.5 px-3 text-right text-slate-700 dark:text-slate-300">
              {(f.rawW / 1000).toFixed(2)}
            </td>
            <td className="py-2.5 px-3 text-right font-bold text-slate-950 dark:text-white bg-slate-100/70 dark:bg-slate-900/50">
              {(f.totalRawDemandW / 1000).toFixed(2)}
            </td>
            <td className="py-2.5 px-3 text-right font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/10">
              {(f.totalDemandW / 1000).toFixed(2)}
            </td>
            <td className="py-2.5 px-3 text-right font-bold text-emerald-700 dark:text-emerald-400">
              {f.kva.toFixed(2)}
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot className="bg-slate-100 dark:bg-slate-950 border-t-2 border-slate-300 dark:border-slate-700 font-mono tabular-nums font-bold">
        <tr>
          <td className="py-2.5 px-3 font-sans uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
            Building Total
          </td>
          <td className="py-2.5 px-3 text-right text-slate-950 dark:text-white">{roomCount}</td>
          <td className="py-2.5 px-3 text-right text-slate-950 dark:text-white">
            {buildingTotals.areaSqm.toFixed(1)}
          </td>
          <td className="py-2.5 px-3 text-right text-cyan-700 dark:text-cyan-300">
            {(buildingTotals.connectedDemandW / 1000).toFixed(2)}
          </td>
          <td className="py-2.5 px-3 text-right text-amber-800 dark:text-amber-200">
            {(buildingTotals.emergencyDemandW / 1000).toFixed(2)}
          </td>
          <td className="py-2.5 px-3 text-right text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/20">
            {(buildingTotals.totalEmergencyDemandW / 1000).toFixed(2)}
          </td>
          <td className="py-2.5 px-3 text-right text-slate-800 dark:text-slate-200">
            {(buildingTotals.rawW / 1000).toFixed(2)}
          </td>
          <td className="py-2.5 px-3 text-right text-slate-950 dark:text-white bg-slate-200/70 dark:bg-slate-900">
            {(buildingTotals.totalRawDemandW / 1000).toFixed(2)}
          </td>
          <td className="py-2.5 px-3 text-right text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/20">
            {buildingTotals.totalDemandKw.toFixed(2)}
          </td>
          <td className="py-2.5 px-3 text-right text-emerald-700 dark:text-emerald-400">
            {buildingTotals.totalKva.toFixed(2)}
          </td>
        </tr>
      </tfoot>
    </table>
  </div>
);
