import React from 'react';
import type { ScheduleSummaryMetrics, UnitType } from '../../types/floorplan';
import { formatArea } from '../../utils/geometry';

interface EnvelopeSummaryTablesProps {
  scheduleSummary: ScheduleSummaryMetrics;
  unit: UnitType;
}

export const EnvelopeSummaryTables: React.FC<EnvelopeSummaryTablesProps> = ({
  scheduleSummary,
  unit,
}) => (
  <>
    {/* Separated Direction-Wise Window & Outer Wall Breakdown */}
    <div
      data-testid="direction-schedule-table"
      className="border border-slate-200 rounded-md overflow-hidden bg-slate-50/60"
    >
      <table className="w-full text-[11px] border-collapse">
        <thead>
          <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-600">
            <th scope="col" className="text-left font-medium px-2.5 py-1.5">
              Direction
            </th>
            <th
              scope="col"
              className="text-right font-medium px-2 py-1.5 whitespace-nowrap"
            >
              Outer Wall Area
            </th>
            <th
              scope="col"
              className="text-right font-medium px-2 py-1.5 whitespace-nowrap"
            >
              Windows
            </th>
            <th
              scope="col"
              className="text-right font-medium px-2.5 py-1.5 whitespace-nowrap"
            >
              Window Area
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200/70 bg-white">
          {scheduleSummary.directionBreakdown.length === 0 ? (
            <tr>
              <td
                colSpan={4}
                className="px-2.5 py-2.5 text-center text-slate-500"
              >
                No outer walls or windows placed yet.
              </td>
            </tr>
          ) : (
            scheduleSummary.directionBreakdown.map((entry) => (
              <tr
                key={entry.direction}
                data-testid={`direction-row-${entry.direction}`}
              >
                <td className="px-2.5 py-1.5 font-mono font-semibold text-slate-900">
                  {entry.direction}
                </td>
                <td
                  data-testid={`direction-outer-area-${entry.direction}`}
                  className="px-2 py-1.5 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap"
                >
                  {entry.outerWallCount > 0
                    ? `${entry.outerWallCount} · ${formatArea(
                        entry.outerWallAreaSqM,
                        unit
                      )}`
                    : '—'}
                </td>
                <td
                  data-testid={`direction-win-count-${entry.direction}`}
                  className="px-2 py-1.5 text-right font-mono tabular-nums text-sky-700 whitespace-nowrap"
                >
                  {entry.windowCount > 0 ? entry.windowCount : '—'}
                </td>
                <td
                  data-testid={`direction-win-area-${entry.direction}`}
                  className="px-2.5 py-1.5 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap"
                >
                  {entry.windowCount > 0
                    ? formatArea(entry.windowAreaSqM, unit)
                    : '—'}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>

    {/* Wall & Opening Schedule Summary Totals */}
    <div
      data-testid="room-schedule-summary"
      className="border border-slate-200 rounded-md overflow-hidden bg-slate-50/70"
    >
      <table className="w-full text-[11px] border-collapse">
        <thead>
          <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-600">
            <th scope="col" className="text-left font-medium px-2.5 py-1.5">
              Envelope &amp; Opening Totals
            </th>
            <th scope="col" className="text-right font-medium px-2 py-1.5">
              Qty / Dir
            </th>
            <th scope="col" className="text-right font-medium px-2.5 py-1.5">
              Total Area
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200/70 bg-white">
          <tr>
            <td className="px-2.5 py-1.5 font-medium text-slate-800">
              Outer Walls
            </td>
            <td
              data-testid="schedule-outer-wall-dir"
              className="px-2 py-1.5 text-right font-mono tabular-nums text-slate-600"
            >
              {scheduleSummary.outerWallCount}
              {scheduleSummary.outerWallDirections.length > 0
                ? ` · ${scheduleSummary.outerWallDirections.join(', ')}`
                : ''}
            </td>
            <td
              data-testid="schedule-outer-wall-area"
              className="px-2.5 py-1.5 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap"
            >
              {formatArea(scheduleSummary.outerWallAreaSqM, unit)}
            </td>
          </tr>
          <tr>
            <td className="px-2.5 py-1.5 font-medium text-slate-800">
              Inner Walls
            </td>
            <td
              data-testid="schedule-inner-wall-count"
              className="px-2 py-1.5 text-right font-mono tabular-nums text-slate-600"
            >
              {scheduleSummary.innerWallCount}
            </td>
            <td
              data-testid="schedule-inner-wall-area"
              className="px-2.5 py-1.5 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap"
            >
              {formatArea(scheduleSummary.innerWallAreaSqM, unit)}
            </td>
          </tr>
          <tr>
            <td className="px-2.5 py-1.5 font-medium text-slate-800">
              Windows
            </td>
            <td
              data-testid="schedule-windows-meta"
              className="px-2 py-1.5 text-right font-mono tabular-nums text-sky-700"
            >
              {scheduleSummary.windowCount}
              {scheduleSummary.windowDirections.length > 0
                ? ` · ${scheduleSummary.windowDirections.join(', ')}`
                : ''}
            </td>
            <td
              data-testid="schedule-windows-area"
              className="px-2.5 py-1.5 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap"
            >
              {formatArea(scheduleSummary.windowAreaSqM, unit)}
            </td>
          </tr>
          <tr>
            <td className="px-2.5 py-1.5 font-medium text-slate-800">Doors</td>
            <td
              data-testid="schedule-doors-count"
              className="px-2 py-1.5 text-right font-mono tabular-nums text-slate-600"
            >
              {scheduleSummary.doorCount}
            </td>
            <td
              data-testid="schedule-doors-area"
              className="px-2.5 py-1.5 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap"
            >
              {formatArea(scheduleSummary.doorAreaSqM, unit)}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </>
);
