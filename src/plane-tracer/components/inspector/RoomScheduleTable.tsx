import React, { useEffect, useRef, useState } from 'react';
import { Anchor, ChevronDown, ChevronRight, Crosshair } from 'lucide-react';
import { getLightFloorAccent } from '../../../utils/floorTheme';
import type { RoomScheduleRow, UnitType } from '../../types/floorplan';
import { COMPASS_DIRECTIONS, formatArea } from '../../utils/geometry';
import type { FloorRoomScheduleGroup } from '../InspectorPanel';

interface RoomScheduleTableProps {
  effectiveFloorGroups: FloorRoomScheduleGroup[];
  activeFloorName: string;
  unit: UnitType;
  hoveredRoomId: string | null;
  selectedRoomId: string | null;
  onHoverRoom: (roomId: string | null) => void;
  onSelectRoomRow: (row: RoomScheduleRow) => void;
  onJumpToRoomOnFloor: (floorId: string, roomId: string) => void;
  onSetRoomHvac: (roomId: string, hvac: boolean | undefined) => void;
  onSetRoomHvacOnFloor?: (
    floorId: string,
    roomId: string,
    hvac: boolean | undefined
  ) => void;
}

export const RoomScheduleTable: React.FC<RoomScheduleTableProps> = ({
  effectiveFloorGroups,
  activeFloorName,
  unit,
  hoveredRoomId,
  selectedRoomId,
  onHoverRoom,
  onSelectRoomRow,
  onJumpToRoomOnFloor,
  onSetRoomHvac,
  onSetRoomHvacOnFloor,
}) => {
  const [expandedOtherFloorIds, setExpandedOtherFloorIds] = useState<Set<string>>(
    () => new Set()
  );
  const [activeFloorCollapsed, setActiveFloorCollapsed] = useState(false);
  const rowRefs = useRef<Record<string, HTMLTableRowElement | null>>({});

  useEffect(() => {
    setActiveFloorCollapsed(false);
    setExpandedOtherFloorIds(new Set());
  }, [activeFloorName]);

  useEffect(() => {
    if (!selectedRoomId) return;
    const el = rowRefs.current[selectedRoomId];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [selectedRoomId]);

  const allFloorsTotalRooms = effectiveFloorGroups.reduce(
    (sum, g) => sum + g.rows.length,
    0
  );
  const allFloorsTotalAreaSqM = effectiveFloorGroups.reduce(
    (sum, g) => sum + g.totalAreaSqM,
    0
  );
  const allFloorsOuterWallAreaSqM = effectiveFloorGroups.reduce(
    (sum, g) => sum + g.summary.outerWallAreaSqM,
    0
  );
  const allFloorsWindowCount = effectiveFloorGroups.reduce(
    (sum, g) => sum + g.summary.windowCount,
    0
  );
  const allFloorsWindowAreaSqM = effectiveFloorGroups.reduce(
    (sum, g) => sum + g.summary.windowAreaSqM,
    0
  );
  const allFloorsDoorCount = effectiveFloorGroups.reduce(
    (sum, g) => sum + g.summary.doorCount,
    0
  );
  const allFloorsDoorAreaSqM = effectiveFloorGroups.reduce(
    (sum, g) => sum + g.summary.doorAreaSqM,
    0
  );
  const allFloorsHvacYes = effectiveFloorGroups.reduce(
    (sum, g) => sum + g.rows.filter((r) => r.hvac === true).length,
    0
  );
  const allFloorsHvacNo = effectiveFloorGroups.reduce(
    (sum, g) => sum + g.rows.filter((r) => r.hvac === false).length,
    0
  );
  const allFloorsHvacUntagged = effectiveFloorGroups.reduce(
    (sum, g) => sum + g.rows.filter((r) => r.hvac === undefined).length,
    0
  );

  const toggleFloorGroup = (group: FloorRoomScheduleGroup) => {
    if (group.isActive) {
      setActiveFloorCollapsed((prev) => !prev);
      return;
    }
    setExpandedOtherFloorIds((prev) => {
      const next = new Set(prev);
      if (next.has(group.floorId)) {
        next.delete(group.floorId);
      } else {
        next.add(group.floorId);
      }
      return next;
    });
  };

  return (
    <div
      data-testid="room-schedule-table"
      className="border border-slate-200 rounded-md overflow-hidden"
    >
      <table className="w-full text-[11px] border-collapse">
        <thead>
          <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
            <th scope="col" className="text-left font-medium px-2 py-1.5">
              Room
            </th>
            <th
              scope="col"
              className="text-right font-medium px-1.5 py-1.5 whitespace-nowrap"
            >
              Carpet
            </th>
            <th
              scope="col"
              className="text-right font-medium px-1.5 py-1.5 whitespace-nowrap"
            >
              Outer Wall
            </th>
            <th
              scope="col"
              className="text-right font-medium px-1.5 py-1.5 whitespace-nowrap"
            >
              Windows
            </th>
            <th
              scope="col"
              className="text-right font-medium px-1.5 py-1.5 whitespace-nowrap"
            >
              Doors
            </th>
            <th
              scope="col"
              className="text-center font-medium px-1.5 py-1.5 whitespace-nowrap"
            >
              HVAC
            </th>
          </tr>
        </thead>
        {effectiveFloorGroups.map((group) => {
          const accent = getLightFloorAccent(group.floorName);
          const isExpanded = group.isActive
            ? !activeFloorCollapsed
            : expandedOtherFloorIds.has(group.floorId);
          const grpHvacYes = group.rows.filter((r) => r.hvac === true).length;
          const grpHvacNo = group.rows.filter((r) => r.hvac === false).length;
          const grpHvacUntagged = group.rows.filter(
            (r) => r.hvac === undefined
          ).length;

          return (
            <tbody
              key={group.floorId}
              data-testid={`room-schedule-floor-group-${group.floorId}`}
              className="divide-y divide-slate-100"
            >
              {/* Floor-Wise Colored Group Header */}
              <tr
                className={`border-t border-b transition-colors ${accent.banner}`}
              >
                <td colSpan={6} className="p-0">
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    data-testid={`room-schedule-floor-toggle-${group.floorId}`}
                    onClick={() => toggleFloorGroup(group)}
                    className="w-full px-2 py-1.5 flex items-center justify-between gap-2 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      {isExpanded ? (
                        <ChevronDown
                          className={`w-3.5 h-3.5 shrink-0 ${accent.bannerMeta}`}
                        />
                      ) : (
                        <ChevronRight
                          className={`w-3.5 h-3.5 shrink-0 ${accent.bannerMeta}`}
                        />
                      )}
                      <span
                        aria-hidden="true"
                        className={`w-2.5 h-2.5 rounded-full shrink-0 ${accent.swatch}`}
                      />
                      <span
                        className={`text-[11px] font-semibold truncate ${accent.bannerText}`}
                      >
                        {group.floorName}
                      </span>
                      {group.isReference && (
                        <Anchor
                          className="w-3 h-3 text-blue-700 shrink-0"
                          aria-label="Reference floor"
                        />
                      )}
                      {group.isActive && (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase tracking-wide shrink-0 ${accent.activeBadge}`}
                        >
                          Active
                        </span>
                      )}
                    </div>
                    <div
                      className={`flex items-center gap-2 text-[10px] font-mono tabular-nums shrink-0 whitespace-nowrap ${accent.bannerMeta}`}
                    >
                      <span>
                        {group.rows.length}{' '}
                        {group.rows.length === 1 ? 'rm' : 'rms'}
                      </span>
                      <span className={`font-semibold ${accent.bannerText}`}>
                        {formatArea(group.totalAreaSqM, group.unit)}
                      </span>
                    </div>
                  </button>
                </td>
              </tr>

              {isExpanded && group.rows.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="px-2.5 py-3 text-center text-slate-500 leading-relaxed"
                  >
                    {group.isActive
                      ? 'Connect walls into closed rooms or use Measure Area (A) to populate this floor.'
                      : `No rooms detected on ${group.floorName} yet.`}
                  </td>
                </tr>
              )}

              {isExpanded &&
                group.rows.map((row) => {
                  const isHovered =
                    group.isActive && hoveredRoomId === row.room.id;
                  const isSelected =
                    group.isActive && selectedRoomId === row.room.id;
                  const outerDirs = COMPASS_DIRECTIONS.filter(
                    (d) => (row.outerWallAreaByDir?.[d] ?? 0) > 0
                  );
                  const winDirs = COMPASS_DIRECTIONS.filter(
                    (d) => (row.windowSummary?.countByDir?.[d] ?? 0) > 0
                  );
                  return (
                    <tr
                      key={`${group.floorId}-${row.room.id}`}
                      ref={(node) => {
                        if (group.isActive) {
                          rowRefs.current[row.room.id] = node;
                        }
                      }}
                      data-testid={`room-schedule-row-${row.room.id}`}
                      data-measured={row.isMeasuredOverride ? 'true' : 'false'}
                      data-hovered={isHovered ? 'true' : 'false'}
                      data-selected={isSelected ? 'true' : 'false'}
                      data-hvac={
                        row.hvac === true
                          ? 'yes'
                          : row.hvac === false
                          ? 'no'
                          : 'untagged'
                      }
                      onMouseEnter={() => {
                        if (group.isActive) onHoverRoom(row.room.id);
                      }}
                      onMouseLeave={() => {
                        if (group.isActive) onHoverRoom(null);
                      }}
                      onClick={() => {
                        if (group.isActive) {
                          onSelectRoomRow(row);
                        } else {
                          onJumpToRoomOnFloor(group.floorId, row.room.id);
                        }
                      }}
                      title={
                        group.isActive
                          ? undefined
                          : `Switch to ${group.floorName} and focus ${row.label}`
                      }
                      className={`transition-colors cursor-pointer align-top ${
                        isSelected
                          ? 'bg-blue-100/95 text-blue-950 shadow-[inset_3px_0_0_#2563EB]'
                          : isHovered
                          ? 'bg-blue-50/80 text-blue-950'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <td
                        className={`px-2 py-2 font-medium min-w-[100px] ${
                          isSelected || isHovered
                            ? 'text-blue-900'
                            : 'text-slate-900'
                        }`}
                      >
                        <span className="flex items-center gap-1 min-w-0">
                          {isSelected && (
                            <Crosshair className="w-3 h-3 text-blue-600 shrink-0" />
                          )}
                          <span className="block truncate">{row.label}</span>
                        </span>
                        <span className="block text-[10px] font-mono tabular-nums font-normal text-slate-500 whitespace-nowrap">
                          {row.dimensionsFormatted}
                        </span>
                        {row.gridAddress && (
                          <span
                            data-testid={`room-grid-address-${row.room.id}`}
                            className="block text-[10px] font-mono tabular-nums font-semibold text-blue-700 whitespace-nowrap"
                          >
                            Grid {row.gridAddress}
                          </span>
                        )}
                        {row.innerWallAreaSqM && row.innerWallAreaSqM > 0 ? (
                          <span className="block text-[10px] font-mono tabular-nums font-normal text-slate-400 whitespace-nowrap">
                            Inner {formatArea(row.innerWallAreaSqM, group.unit)}
                          </span>
                        ) : null}
                        {((row.aboveRooms && row.aboveRooms.length > 0) ||
                          (row.belowRooms && row.belowRooms.length > 0)) && (
                          <div
                            data-testid={`room-cross-floor-links-${row.room.id}`}
                            className="mt-1 space-y-0.5"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {row.aboveRooms?.map((link) => {
                              const hvacText =
                                link.hvac === true
                                  ? 'HVAC Yes'
                                  : link.hvac === false
                                  ? 'No HVAC'
                                  : 'Untagged';
                              const meta = [
                                link.gridAddress
                                  ? `Grid ${link.gridAddress}`
                                  : '',
                                hvacText,
                              ]
                                .filter(Boolean)
                                .join(' · ');
                              return (
                                <button
                                  key={`above-${link.floorId}-${link.roomId}`}
                                  type="button"
                                  data-testid={`room-link-above-${row.room.id}-${link.roomId}`}
                                  onClick={() =>
                                    onJumpToRoomOnFloor(
                                      link.floorId,
                                      link.roomId
                                    )
                                  }
                                  data-tooltip={`Jump to ${link.roomLabel} on ${link.floorName} above (${meta})`}
                                  className="block w-full text-left text-[10px] font-mono text-indigo-700 hover:text-indigo-950 hover:underline leading-tight cursor-pointer"
                                >
                                  <span className="flex items-center gap-1 min-w-0">
                                    <span className="shrink-0">↑</span>
                                    <span className="truncate font-medium">
                                      {link.roomLabel} ({link.floorName})
                                    </span>
                                  </span>
                                  <span className="block pl-3 text-[9.5px] text-slate-600 truncate tabular-nums">
                                    {meta}
                                  </span>
                                </button>
                              );
                            })}
                            {row.belowRooms?.map((link) => {
                              const hvacText =
                                link.hvac === true
                                  ? 'HVAC Yes'
                                  : link.hvac === false
                                  ? 'No HVAC'
                                  : 'Untagged';
                              const meta = [
                                link.gridAddress
                                  ? `Grid ${link.gridAddress}`
                                  : '',
                                hvacText,
                              ]
                                .filter(Boolean)
                                .join(' · ');
                              return (
                                <button
                                  key={`below-${link.floorId}-${link.roomId}`}
                                  type="button"
                                  data-testid={`room-link-below-${row.room.id}-${link.roomId}`}
                                  onClick={() =>
                                    onJumpToRoomOnFloor(
                                      link.floorId,
                                      link.roomId
                                    )
                                  }
                                  data-tooltip={`Jump to ${link.roomLabel} on ${link.floorName} below (${meta})`}
                                  className="block w-full text-left text-[10px] font-mono text-teal-700 hover:text-teal-950 hover:underline leading-tight cursor-pointer"
                                >
                                  <span className="flex items-center gap-1 min-w-0">
                                    <span className="shrink-0">↓</span>
                                    <span className="truncate font-medium">
                                      {link.roomLabel} ({link.floorName})
                                    </span>
                                  </span>
                                  <span className="block pl-3 text-[9.5px] text-slate-600 truncate tabular-nums">
                                    {meta}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                        {row.hvac !== undefined &&
                          row.hvacNeighbors &&
                          row.hvacNeighbors.length > 0 && (
                            <div
                              data-testid={`room-hvac-neighbors-${row.room.id}`}
                              className="mt-1 space-y-0.5"
                            >
                              {row.hvacNeighbors.map((n, idx) => {
                                const colorClass =
                                  n.neighborHvac === true
                                    ? 'text-emerald-700'
                                    : n.neighborHvac === false
                                    ? 'text-amber-700'
                                    : n.neighborRoomId
                                    ? 'text-rose-700'
                                    : 'text-slate-500';
                                const statusLabel = n.neighborRoomId
                                  ? n.neighborHvac === true
                                    ? 'HVAC Yes'
                                    : n.neighborHvac === false
                                    ? 'No HVAC'
                                    : 'Untagged'
                                  : 'Open';
                                return (
                                  <span
                                    key={`${n.wallId}-${n.neighborRoomId ?? idx}`}
                                    className={`block text-[10px] font-mono font-medium leading-tight ${colorClass}`}
                                  >
                                    ⇄ {n.neighborLabel}:{' '}
                                    <span className="whitespace-nowrap">
                                      {statusLabel}
                                    </span>
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        {row.isMeasuredOverride && (
                          <span className="block text-[10px] font-normal text-violet-700">
                            Measured
                          </span>
                        )}
                      </td>
                      <td
                        className={`px-1.5 py-2 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                          isHovered ? 'text-blue-950' : 'text-slate-900'
                        }`}
                      >
                        {row.areaFormatted}
                      </td>
                      <td className="px-1.5 py-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {outerDirs.length > 0 ? (
                          <div className="space-y-0.5">
                            {outerDirs.map((d) => (
                              <div key={d}>
                                <span className="font-semibold text-slate-900">
                                  {d}
                                </span>{' '}
                                <span>
                                  {formatArea(
                                    row.outerWallAreaByDir![d]!,
                                    group.unit
                                  )}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-1.5 py-2 text-right font-mono tabular-nums text-sky-800 whitespace-nowrap">
                        {winDirs.length > 0 ? (
                          <div className="space-y-0.5">
                            {winDirs.map((d) => (
                              <div key={d}>
                                <span className="font-semibold">{d}</span>{' '}
                                <span>
                                  {row.windowSummary!.countByDir![d]}·
                                  {formatArea(
                                    row.windowSummary!.areaByDir?.[d] ?? 0,
                                    group.unit
                                  )}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-1.5 py-2 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {row.doorSummary && row.doorSummary.count > 0 ? (
                          <div>
                            <span className="font-semibold text-slate-900">
                              {row.doorSummary.count}
                            </span>
                            <span className="block text-[10px] text-slate-500">
                              {formatArea(
                                row.doorSummary.areaMetersSq,
                                group.unit
                              )}
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td
                        className="px-1.5 py-2 text-center whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex rounded border border-slate-200 overflow-hidden bg-white">
                          <button
                            type="button"
                            data-testid={`room-hvac-yes-${row.room.id}`}
                            aria-pressed={row.hvac === true}
                            onClick={() => {
                              const next = row.hvac === true ? undefined : true;
                              if (onSetRoomHvacOnFloor) {
                                onSetRoomHvacOnFloor(
                                  group.floorId,
                                  row.room.id,
                                  next
                                );
                              } else {
                                onSetRoomHvac(row.room.id, next);
                              }
                            }}
                            data-tooltip={`Mark ${row.label} as HVAC conditioned (Yes)`}
                            className={`px-1.5 py-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                              row.hvac === true
                                ? 'bg-emerald-600 text-white'
                                : 'text-slate-600 hover:bg-emerald-50 hover:text-emerald-800'
                            }`}
                          >
                            Yes
                          </button>
                          <button
                            type="button"
                            data-testid={`room-hvac-no-${row.room.id}`}
                            aria-pressed={row.hvac === false}
                            onClick={() => {
                              const next =
                                row.hvac === false ? undefined : false;
                              if (onSetRoomHvacOnFloor) {
                                onSetRoomHvacOnFloor(
                                  group.floorId,
                                  row.room.id,
                                  next
                                );
                              } else {
                                onSetRoomHvac(row.room.id, next);
                              }
                            }}
                            data-tooltip={`Mark ${row.label} as non-HVAC (No)`}
                            className={`px-1.5 py-0.5 text-[10px] font-semibold border-l border-slate-200 transition-colors cursor-pointer ${
                              row.hvac === false
                                ? 'bg-amber-600 text-white'
                                : 'text-slate-600 hover:bg-amber-50 hover:text-amber-800'
                            }`}
                          >
                            No
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}

              {/* Floor Subtotal Row (when expanded & multi-floor) */}
              {isExpanded &&
                effectiveFloorGroups.length > 1 &&
                group.rows.length > 0 && (
                  <tr className={`border-t font-semibold ${accent.subtotal}`}>
                    <td className="px-2 py-1 text-[10px]">
                      Subtotal ({group.rows.length})
                    </td>
                    <td className="px-1.5 py-1 text-right font-mono tabular-nums text-[10px] whitespace-nowrap">
                      {formatArea(group.totalAreaSqM, group.unit)}
                    </td>
                    <td className="px-1.5 py-1 text-right font-mono tabular-nums text-[10px] whitespace-nowrap opacity-85">
                      {formatArea(group.summary.outerWallAreaSqM, group.unit)}
                    </td>
                    <td className="px-1.5 py-1 text-right font-mono tabular-nums text-[10px] whitespace-nowrap opacity-85">
                      {group.summary.windowCount > 0
                        ? `${group.summary.windowCount}·${formatArea(
                            group.summary.windowAreaSqM,
                            group.unit
                          )}`
                        : '—'}
                    </td>
                    <td className="px-1.5 py-1 text-right font-mono tabular-nums text-[10px] whitespace-nowrap opacity-85">
                      {group.summary.doorCount > 0
                        ? `${group.summary.doorCount}·${formatArea(
                            group.summary.doorAreaSqM,
                            group.unit
                          )}`
                        : '—'}
                    </td>
                    <td className="px-1.5 py-1 text-center font-mono tabular-nums text-[10px] whitespace-nowrap opacity-85">
                      {grpHvacYes > 0 || grpHvacNo > 0
                        ? `${grpHvacYes}Y · ${grpHvacNo}N`
                        : grpHvacUntagged > 0
                        ? 'Untagged'
                        : '—'}
                    </td>
                  </tr>
                )}
            </tbody>
          );
        })}
        <tfoot>
          <tr className="bg-slate-50 border-t border-slate-300 font-semibold text-slate-900">
            <td className="px-2 py-1.5">
              {effectiveFloorGroups.length > 1 ? 'All Floors' : 'Rooms'} (
              {allFloorsTotalRooms})
            </td>
            <td className="px-1.5 py-1.5 text-right font-mono tabular-nums whitespace-nowrap">
              {formatArea(allFloorsTotalAreaSqM, unit)}
            </td>
            <td className="px-1.5 py-1.5 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
              {formatArea(allFloorsOuterWallAreaSqM, unit)}
            </td>
            <td className="px-1.5 py-1.5 text-right font-mono tabular-nums text-sky-800 whitespace-nowrap">
              {allFloorsWindowCount > 0
                ? `${allFloorsWindowCount}·${formatArea(
                    allFloorsWindowAreaSqM,
                    unit
                  )}`
                : '—'}
            </td>
            <td className="px-1.5 py-1.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
              {allFloorsDoorCount > 0
                ? `${allFloorsDoorCount}·${formatArea(
                    allFloorsDoorAreaSqM,
                    unit
                  )}`
                : '—'}
            </td>
            <td
              data-testid="room-schedule-hvac-summary"
              className="px-1.5 py-1.5 text-center font-mono tabular-nums text-[10px] text-slate-600 whitespace-nowrap"
            >
              {allFloorsHvacYes > 0 || allFloorsHvacNo > 0
                ? `${allFloorsHvacYes}Y · ${allFloorsHvacNo}N`
                : allFloorsHvacUntagged > 0
                ? 'Untagged'
                : '—'}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
};
