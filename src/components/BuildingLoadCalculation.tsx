import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Fan,
  FileSpreadsheet,
  Layers,
  Lightbulb,
  Plug,
  RotateCcw,
  SlidersHorizontal,
  Table2,
  Wind,
  Zap,
} from 'lucide-react';
import { InventoryRow } from '../types';
import { getRowCellValue } from '../data/inventorySchema';
import { useInventorySchema } from '../context/InventorySchemaContext';
import {
  BuildingLoadSettings,
  DEFAULT_BUILDING_LOAD_SETTINGS,
  RoomLoadCalc,
  WattageTableEntry,
  buildWattageTable,
  computeRoomBuildingLoad,
  getEntryWattage,
  migrateWattageOverrides,
} from '../data/wattageTable';
import { getFloorColorTheme, sortFloorsByBuildingOrder } from '../utils/floorTheme';
import { scheduleJsonSave } from '../utils/projectJsonStore';
import { FloorWiseSummaryTab } from './buildingLoad/FloorWiseSummaryTab';
import { RoomWiseBreakdownTab } from './buildingLoad/RoomWiseBreakdownTab';

type LoadSectionKey = 'light' | 'fan' | 'socket' | 'ac';

const LOAD_SECTION_ORDER: LoadSectionKey[] = ['light', 'fan', 'socket', 'ac'];

const LOAD_SECTION_META: Record<
  LoadSectionKey,
  {
    label: string;
    bannerBg: string;
    bannerText: string;
    bannerBorder: string;
    subtotalBg: string;
    badgeCls: string;
  }
> = {
  light: {
    label: 'Light Load',
    bannerBg: 'bg-amber-100/80 dark:bg-amber-950/60',
    bannerText: 'text-amber-950 dark:text-amber-200',
    bannerBorder: 'border-amber-300 dark:border-amber-800/80',
    subtotalBg: 'bg-amber-50/80 dark:bg-amber-950/30',
    badgeCls: 'bg-amber-200/70 dark:bg-amber-900/60 text-amber-950 dark:text-amber-200 border-amber-300 dark:border-amber-700',
  },
  fan: {
    label: 'Fan Load',
    bannerBg: 'bg-sky-100/80 dark:bg-sky-950/60',
    bannerText: 'text-sky-950 dark:text-sky-200',
    bannerBorder: 'border-sky-300 dark:border-sky-800/80',
    subtotalBg: 'bg-sky-50/80 dark:bg-sky-950/30',
    badgeCls: 'bg-sky-200/70 dark:bg-sky-900/60 text-sky-950 dark:text-sky-200 border-sky-300 dark:border-sky-700',
  },
  socket: {
    label: 'Socket Load',
    bannerBg: 'bg-violet-100/80 dark:bg-violet-950/60',
    bannerText: 'text-violet-950 dark:text-violet-200',
    bannerBorder: 'border-violet-300 dark:border-violet-800/80',
    subtotalBg: 'bg-violet-50/80 dark:bg-violet-950/30',
    badgeCls: 'bg-violet-200/70 dark:bg-violet-900/60 text-violet-950 dark:text-violet-200 border-violet-300 dark:border-violet-700',
  },
  ac: {
    label: 'AC',
    bannerBg: 'bg-teal-100/80 dark:bg-teal-950/60',
    bannerText: 'text-teal-950 dark:text-teal-200',
    bannerBorder: 'border-teal-300 dark:border-teal-800/80',
    subtotalBg: 'bg-teal-50/80 dark:bg-teal-950/30',
    badgeCls: 'bg-teal-200/70 dark:bg-teal-900/60 text-teal-950 dark:text-teal-200 border-teal-300 dark:border-teal-700',
  },
};

function renderSectionIcon(group: LoadSectionKey) {
  switch (group) {
    case 'light':
      return <Lightbulb className="w-3.5 h-3.5 shrink-0" />;
    case 'fan':
      return <Fan className="w-3.5 h-3.5 shrink-0" />;
    case 'socket':
      return <Plug className="w-3.5 h-3.5 shrink-0" />;
    case 'ac':
      return <Wind className="w-3.5 h-3.5 shrink-0" />;
  }
}

interface ComputedItemLoad {
  slNo: number;
  entry: WattageTableEntry;
  isAcEntry: boolean;
  unitW: number;
  rawQty: number;
  emergencyQty: number;
  totalQty: number;
  rawTr: number;
  emergencyTr: number;
  totalTr: number;
  rawWatts: number;
  emergencyWatts: number;
  connectedWatts: number;
  demandWatts: number;
  dfDisplay: string;
}

interface GroupedItemLoadSummary {
  sectionKey: LoadSectionKey;
  label: string;
  items: ComputedItemLoad[];
  subtotalRawQty: number;
  subtotalEmergencyQty: number;
  subtotalTotalQty: number;
  subtotalTr: number;
  subtotalConnectedWatts: number;
  subtotalDemandWatts: number;
}

interface CompleteGroupedBreakdown {
  groups: GroupedItemLoadSummary[];
  flatItems: ComputedItemLoad[];
  grandConnectedWatts: number;
  grandDemandWatts: number;
  grandTotalTr: number;
}

const STORAGE_KEY_BUILDING_LOAD_SETTINGS = 'dsr_building_load_settings_v1';

function floorAnchorId(floorName: string): string {
  return `floor-inv-${floorName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
}

interface BuildingLoadCalculationProps {
  rows: InventoryRow[];
  onBackToInventory: () => void;
  onConfirmToMcbDb: () => void;
  onProceedToNext: () => void;
  onNotify?: (msg: string) => void;
}

function nQty(val?: string): number {
  if (!val) return 0;
  const parsed = parseFloat(val);
  return isNaN(parsed) || parsed < 0 ? 0 : parsed;
}

function clampDfRange(val: number, min: number, max: number): number {
  if (isNaN(val)) return min;
  return Math.min(max, Math.max(min, Number(val.toFixed(2))));
}

export const BuildingLoadCalculation: React.FC<BuildingLoadCalculationProps> = ({
  rows,
  onBackToInventory,
  onConfirmToMcbDb,
  onProceedToNext,
  onNotify,
}) => {
  const { schema } = useInventorySchema();
  const [settings, setSettings] = useState<BuildingLoadSettings>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_BUILDING_LOAD_SETTINGS);
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          ...DEFAULT_BUILDING_LOAD_SETTINGS,
          ...parsed,
          wattageOverrides: migrateWattageOverrides(parsed?.wattageOverrides),
        };
      }
    } catch (e) {
      console.error('Failed to load building load settings:', e);
    }
    return DEFAULT_BUILDING_LOAD_SETTINGS;
  });

  const [activeTab, setActiveTab] = useState<'floor-wise' | 'room-wise' | 'wattage-table'>(
    'floor-wise'
  );
  const [wattageViewMode, setWattageViewMode] = useState<'by-floor' | 'building'>('by-floor');
  const [floorFilter, setFloorFilter] = useState<string>('ALL');
  const [inventoryFloorFilter, setInventoryFloorFilter] = useState<string>('ALL');
  const [collapsedFloors, setCollapsedFloors] = useState<Set<string>>(new Set());
  const [showDfControls, setShowDfControls] = useState(false);

  const floorInvCols = useMemo(
    () => [...schema.coreCols.filter((c) => c.key !== 'floor'), ...schema.loadCols],
    [schema]
  );
  const rawEmgKeys = useMemo(
    () => new Set<string>(schema.powerToggleCols.map((c) => c.key)),
    [schema]
  );
  const wattageTable = useMemo(() => buildWattageTable(schema), [schema]);
  const socket5aEntry = useMemo(
    () => wattageTable.find((t) => t.fieldKey === 'socket5aOnBoard'),
    [wattageTable]
  );

  useEffect(() => {
    scheduleJsonSave(STORAGE_KEY_BUILDING_LOAD_SETTINGS, settings, 250);
  }, [settings]);

  const roomLoads = useMemo(
    () => rows.map((row) => computeRoomBuildingLoad(row, settings, schema)),
    [rows, settings, schema]
  );

  // Ordered unique floors appearing in inventory (shared building-order helper)
  const availableFloors = useMemo(
    () => sortFloorsByBuildingOrder(rows.map((r) => r.floor || 'Ground Floor')),
    [rows]
  );

  // Building-wide totals
  const buildingTotals = useMemo(() => {
    const acc = roomLoads.reduce(
      (sum, r) => ({
        areaSqm: sum.areaSqm + r.areaSqm,
        connectedH05H15W: sum.connectedH05H15W + r.connectedWattsH05H15,
        connectedH16W: sum.connectedH16W + r.connectedWattsH16,
        connectedTotalW: sum.connectedTotalW + r.connectedWattsTotal,
        connectedDemandW: sum.connectedDemandW + r.connectedDemandWatts,
        rawW: sum.rawW + r.rawWattsH17H21,
        rawDemandW: sum.rawDemandW + r.rawDemandWatts,
        emergencyW: sum.emergencyW + r.emergencyWattsH17H21,
        emergencyDemandW: sum.emergencyDemandW + r.emergencyDemandWatts,
        totalConnectedW: sum.totalConnectedW + r.totalConnectedWatts,
        totalDemandW: sum.totalDemandW + r.totalDemandWatts,
        tonnageRaw: sum.tonnageRaw + r.tonnageRaw,
        tonnageEmergency: sum.tonnageEmergency + r.tonnageEmergency,
      }),
      {
        areaSqm: 0,
        connectedH05H15W: 0,
        connectedH16W: 0,
        connectedTotalW: 0,
        connectedDemandW: 0,
        rawW: 0,
        rawDemandW: 0,
        emergencyW: 0,
        emergencyDemandW: 0,
        totalConnectedW: 0,
        totalDemandW: 0,
        tonnageRaw: 0,
        tonnageEmergency: 0,
      }
    );

    const pf = settings.powerFactor > 0 && settings.powerFactor <= 1 ? settings.powerFactor : 0.85;
    const totalEmergencyDemandW = acc.connectedDemandW + acc.emergencyDemandW;
    const totalRawDemandW = acc.rawDemandW;
    const totalDemandKw = (totalEmergencyDemandW + totalRawDemandW) / 1000;
    const totalKva = totalDemandKw / pf;
    const emergencyDemandKva = totalEmergencyDemandW / 1000 / pf;
    const rawTotalKva = totalRawDemandW / 1000 / pf;

    return {
      ...acc,
      pf,
      totalEmergencyDemandW,
      totalRawDemandW,
      totalDemandKw,
      totalKva,
      emergencyDemandKva,
      rawTotalKva,
    };
  }, [roomLoads, settings.powerFactor]);

  // Floor-wise aggregation
  const floorSummaries = useMemo(() => {
    const pf = buildingTotals.pf;
    return availableFloors.map((floorName) => {
      const floorRooms = roomLoads.filter((r) => r.floor === floorName);
      const totals = floorRooms.reduce(
        (s, r) => ({
          rooms: s.rooms + 1,
          areaSqm: s.areaSqm + r.areaSqm,
          connectedW: s.connectedW + r.connectedWattsTotal,
          connectedDemandW: s.connectedDemandW + r.connectedDemandWatts,
          rawW: s.rawW + r.rawWattsH17H21,
          rawDemandW: s.rawDemandW + r.rawDemandWatts,
          emergencyW: s.emergencyW + r.emergencyWattsH17H21,
          emergencyDemandW: s.emergencyDemandW + r.emergencyDemandWatts,
          totalEmergencyDemandW: s.totalEmergencyDemandW + r.totalEmergencyDemandWatts,
          totalRawDemandW: s.totalRawDemandW + r.totalRawDemandWatts,
          totalConnectedW: s.totalConnectedW + r.totalConnectedWatts,
          totalDemandW: s.totalDemandW + r.totalDemandWatts,
        }),
        {
          rooms: 0,
          areaSqm: 0,
          connectedW: 0,
          connectedDemandW: 0,
          rawW: 0,
          rawDemandW: 0,
          emergencyW: 0,
          emergencyDemandW: 0,
          totalEmergencyDemandW: 0,
          totalRawDemandW: 0,
          totalConnectedW: 0,
          totalDemandW: 0,
        }
      );
      return {
        floorName,
        ...totals,
        kva: totals.totalDemandW / 1000 / pf,
      };
    });
  }, [availableFloors, roomLoads, buildingTotals.pf]);

  // Floor-wise separated inventory rows & column totals
  const floorGroupedInventory = useMemo(() => {
    const pf = buildingTotals.pf;
    return availableFloors.map((floorName) => {
      const entries: { row: InventoryRow; calc: RoomLoadCalc; floorSlNo: number }[] = [];
      const colTotals: Record<string, number> = {};
      const splitTotals: Record<string, { raw: number; emergency: number }> = {
        tonnage: { raw: 0, emergency: 0 },
      };
      for (const col of schema.powerToggleCols) {
        splitTotals[col.key] = { raw: 0, emergency: 0 };
      }

      let areaSqm = 0;
      let connectedW = 0;
      let connectedDemandW = 0;
      let rawW = 0;
      let rawDemandW = 0;
      let emergencyW = 0;
      let emergencyDemandW = 0;
      let totalEmergencyDemandW = 0;
      let totalRawDemandW = 0;
      let totalConnectedW = 0;
      let totalDemandW = 0;

      rows.forEach((row, idx) => {
        if ((row.floor || 'Ground Floor') !== floorName) return;
        const calc = roomLoads[idx];
        entries.push({ row, calc, floorSlNo: entries.length + 1 });

        areaSqm += calc.areaSqm;
        connectedW += calc.connectedWattsTotal;
        connectedDemandW += calc.connectedDemandWatts;
        rawW += calc.rawWattsH17H21;
        rawDemandW += calc.rawDemandWatts;
        emergencyW += calc.emergencyWattsH17H21;
        emergencyDemandW += calc.emergencyDemandWatts;
        totalEmergencyDemandW += calc.totalEmergencyDemandWatts;
        totalRawDemandW += calc.totalRawDemandWatts;
        totalConnectedW += calc.totalConnectedWatts;
        totalDemandW += calc.totalDemandWatts;

        for (const col of floorInvCols) {
          if (col.type !== 'number' || col.key === 'slNo') continue;
          const v = nQty(getRowCellValue(row, col.key));
          colTotals[col.key] = (colTotals[col.key] || 0) + v;

          if (rawEmgKeys.has(col.key)) {
            const stored = row.powerSources?.[col.key];
            const isEmg =
              stored === 'emergency' ||
              (!stored && col.defaultPowerSource === 'emergency');
            if (isEmg) splitTotals[col.key].emergency += v;
            else splitTotals[col.key].raw += v;
          } else if (col.key === 'tonnage') {
            const isAcEmg = row.powerSources?.noOfAc === 'emergency';
            if (isAcEmg) splitTotals.tonnage.emergency += v;
            else splitTotals.tonnage.raw += v;
          }
        }
      });

      return {
        floorName,
        entries,
        colTotals,
        splitTotals,
        summary: {
          areaSqm,
          connectedW,
          connectedDemandW,
          rawW,
          rawDemandW,
          emergencyW,
          emergencyDemandW,
          totalEmergencyDemandW,
          totalRawDemandW,
          totalConnectedW,
          totalDemandW,
          kva: totalDemandW / 1000 / pf,
        },
      };
    });
  }, [availableFloors, rows, roomLoads, buildingTotals.pf, floorInvCols, rawEmgKeys, schema]);

  const toggleFloorCollapse = (floorName: string) => {
    setCollapsedFloors((prev) => {
      const next = new Set(prev);
      if (next.has(floorName)) next.delete(floorName);
      else next.add(floorName);
      return next;
    });
  };

  // Filtered rooms for Room-Wise tab
  const filteredRoomLoads = useMemo(() => {
    if (floorFilter === 'ALL') return roomLoads;
    return roomLoads.filter((r) => r.floor === floorFilter);
  }, [roomLoads, floorFilter]);

  // Reusable grouped item-load aggregator synced directly with active Inventory schema
  const computeGroupedBreakdown = (targetRows: InventoryRow[]): CompleteGroupedBreakdown => {
    const allItems: ComputedItemLoad[] = wattageTable.map((entry, idx) => {
      const unitW = getEntryWattage(entry, settings);
      const isAcEntry = Boolean(entry.isAcPaired);
      let rawQty = 0;
      let emergencyQty = 0;
      let rawWatts = 0;
      let emergencyWatts = 0;
      let rawTr = 0;
      let emergencyTr = 0;

      for (const row of targetRows) {
        const q = nQty(getRowCellValue(row, entry.fieldKey));
        if (q <= 0) continue;
        const rowTr = isAcEntry ? nQty(row.tonnage) * q : 0;
        const rowWatts = isAcEntry ? rowTr * unitW : q * unitW;

        if (entry.group === 'raw_emergency') {
          const colMeta = schema.byKey[entry.fieldKey];
          const stored = row.powerSources?.[entry.fieldKey];
          const mode =
            stored === 'emergency' ||
            (!stored && colMeta?.defaultPowerSource === 'emergency')
              ? 'emergency'
              : 'raw';
          if (mode === 'emergency') {
            emergencyQty += q;
            emergencyWatts += rowWatts;
            emergencyTr += rowTr;
          } else {
            rawQty += q;
            rawWatts += rowWatts;
            rawTr += rowTr;
          }
        } else {
          rawQty += q;
          rawWatts += rowWatts;
        }
      }

      const totalQty = rawQty + emergencyQty;
      const connectedWatts = rawWatts + emergencyWatts;

      let demandWatts = 0;
      let dfDisplay = '–';
      if (entry.group === 'connected') {
        demandWatts = connectedWatts * settings.connectedDiversityFactor;
        dfDisplay = settings.connectedDiversityFactor.toFixed(2);
      } else if (entry.group === 'socket_5a') {
        demandWatts = settings.includeH16InConnected
          ? connectedWatts * settings.connectedDiversityFactor
          : 0;
        dfDisplay = settings.includeH16InConnected
          ? settings.connectedDiversityFactor.toFixed(2)
          : 'Excluded';
      } else {
        demandWatts =
          rawWatts * settings.rawDiversityFactor +
          emergencyWatts * settings.emergencyDiversityFactor;
        dfDisplay = `${settings.rawDiversityFactor.toFixed(2)} / ${settings.emergencyDiversityFactor.toFixed(2)}`;
      }

      return {
        slNo: idx + 1,
        entry,
        isAcEntry,
        unitW,
        rawQty,
        emergencyQty,
        totalQty,
        rawTr,
        emergencyTr,
        totalTr: rawTr + emergencyTr,
        rawWatts,
        emergencyWatts,
        connectedWatts,
        demandWatts,
        dfDisplay,
      };
    });

    const groups: GroupedItemLoadSummary[] = LOAD_SECTION_ORDER.map((sectionKey) => {
      const items = allItems
        .filter((it) => it.entry.sectionGroup === sectionKey)
        .map((it, localIdx) => ({ ...it, slNo: localIdx + 1 }));
      return {
        sectionKey,
        label: LOAD_SECTION_META[sectionKey].label,
        items,
        subtotalRawQty: items.reduce((s, it) => s + it.rawQty, 0),
        subtotalEmergencyQty: items.reduce((s, it) => s + it.emergencyQty, 0),
        subtotalTotalQty: items.reduce((s, it) => s + it.totalQty, 0),
        subtotalTr: items.reduce((s, it) => s + it.totalTr, 0),
        subtotalConnectedWatts: items.reduce((s, it) => s + it.connectedWatts, 0),
        subtotalDemandWatts: items.reduce((s, it) => s + it.demandWatts, 0),
      };
    });

    return {
      groups,
      flatItems: allItems,
      grandConnectedWatts: groups.reduce((s, g) => s + g.subtotalConnectedWatts, 0),
      grandDemandWatts: groups.reduce((s, g) => s + g.subtotalDemandWatts, 0),
      grandTotalTr: groups.reduce((s, g) => s + g.subtotalTr, 0),
    };
  };

  // Building/filter-wide grouped breakdown
  const buildingGroupedItemLoad = useMemo(() => {
    const relevantRows =
      floorFilter === 'ALL'
        ? rows
        : rows.filter((r) => (r.floor || 'Ground Floor') === floorFilter);
    return computeGroupedBreakdown(relevantRows);
  }, [rows, floorFilter, settings, wattageTable, schema]);

  // Floor-wise grouped breakdowns in standard building order with color themes
  const floorWiseItemLoadBreakdowns = useMemo(() => {
    const targetFloors =
      floorFilter === 'ALL'
        ? availableFloors
        : availableFloors.filter((f) => f === floorFilter);
    return targetFloors.map((floorName) => {
      const fRows = rows.filter((r) => (r.floor || 'Ground Floor') === floorName);
      const areaSqm = fRows.reduce((s, r) => {
        const sqm = nQty(r.sqmt);
        const sft = nQty(r.sqft);
        return s + (sqm > 0 ? sqm : sft > 0 ? sft / 10.7639104 : 0);
      }, 0);
      return {
        floorName,
        roomCount: fRows.length,
        areaSqm,
        theme: getFloorColorTheme(floorName),
        breakdown: computeGroupedBreakdown(fRows),
      };
    });
  }, [rows, floorFilter, availableFloors, settings, wattageTable, schema]);

  const handleWattageOverride = (fieldKey: string, valStr: string) => {
    const parsed = parseFloat(valStr);
    setSettings((prev) => ({
      ...prev,
      wattageOverrides: {
        ...prev.wattageOverrides,
        [fieldKey]: isNaN(parsed) || parsed < 0 ? 0 : parsed,
      },
    }));
  };

  const handleResetDefaults = () => {
    setSettings(DEFAULT_BUILDING_LOAD_SETTINGS);
    onNotify?.('Reset diversity factors and wattage table to default values.');
  };

  const handleExportBuildingLoadExcel = async () => {
    const { exportBuildingLoadExcel } = await import('./buildingLoad/exportBuildingLoadExcel');
    await exportBuildingLoadExcel({
      schema,
      settings,
      buildingTotals,
      floorSummaries,
      roomLoads,
      buildingGroupedItemLoad,
      floorWiseItemLoadBreakdowns,
      floorGroupedInventory,
      floorInvCols,
    });
    onNotify?.('Exported Building Electrical Load & Floor-Wise Inventory to Excel (.xlsx).');
  };

  return (
    <div className="space-y-3">
      {/* Compact Page Header & Controls */}
      <div className="bg-white dark:bg-slate-900/95 border border-slate-300 dark:border-slate-800 rounded-xl px-3.5 py-2.5 shadow-xs dark:shadow-none space-y-2">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-500/30 shrink-0">
              <Zap className="w-3 h-3" />
              Step 3 · Building Load
            </span>
            <h2 className="text-sm sm:text-base font-bold text-slate-950 dark:text-white truncate">
              Building Electrical Load &amp; Demand
            </h2>
            <span className="hidden xl:inline text-[11px] text-slate-600 dark:text-slate-400">
              <code className="font-mono text-cyan-700 dark:text-cyan-300">{schema.connectedRangeLabel}</code> Conn ·{' '}
              <code className="font-mono text-amber-700 dark:text-amber-300">{schema.rawEmgRangeLabel}</code> Raw/Emg ·{' '}
              <code className="font-mono text-emerald-700 dark:text-emerald-300">{schema.acFormulaLabel}</code>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onBackToInventory}
              className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-[11px] font-medium border border-slate-300 dark:border-slate-700 transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Inventory</span>
            </button>

            <button
              type="button"
              onClick={handleExportBuildingLoadExcel}
              className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-[11px] font-medium border border-slate-300 dark:border-slate-700 transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Export Excel</span>
            </button>

            <button
              type="button"
              onClick={handleResetDefaults}
              className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800/70 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-medium border border-slate-300 dark:border-slate-700 transition-colors whitespace-nowrap"
              title="Reset diversity factors & wattages to PDF defaults"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>

            <button
              type="button"
              onClick={onConfirmToMcbDb}
              className="flex items-center gap-1.5 px-3 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold border border-emerald-500 shadow-sm transition-all whitespace-nowrap shrink-0"
              title="Confirm Building Load & Open MCBDB Calculation Page"
            >
              <span>Confirm · MCBDB Calculation</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Summary Metrics Strip (Unboxed Tabular Figures) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800/80 text-xs">
          <div>
            <span className="text-slate-600 dark:text-slate-400 block">Connected ({schema.connectedRangeLabel})</span>
            <span className="font-mono tabular-nums font-bold text-cyan-700 dark:text-cyan-300 text-sm">
              {(buildingTotals.connectedTotalW / 1000).toFixed(2)} kW
            </span>
            <span className="block text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
              × DF {settings.connectedDiversityFactor}: {(buildingTotals.connectedDemandW / 1000).toFixed(2)} kW
            </span>
          </div>

          <div>
            <span className="text-slate-600 dark:text-slate-400 block">Emergency ({schema.rawEmgRangeLabel})</span>
            <span className="font-mono tabular-nums font-bold text-amber-700 dark:text-amber-300 text-sm">
              {(buildingTotals.emergencyW / 1000).toFixed(2)} kW
            </span>
            <span className="block text-[11px] font-mono tabular-nums text-amber-800 dark:text-amber-200/80">
              × DF {settings.emergencyDiversityFactor}: {(buildingTotals.emergencyDemandW / 1000).toFixed(2)} kW
            </span>
          </div>

          <div>
            <span className="text-slate-600 dark:text-slate-400 block">RAW ({schema.rawEmgRangeLabel})</span>
            <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 text-sm">
              {(buildingTotals.rawW / 1000).toFixed(2)} kW
            </span>
            <span className="block text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
              {availableFloors.length} {availableFloors.length === 1 ? 'floor' : 'floors'} · {rows.length} rooms
            </span>
          </div>

          <div>
            <span className="text-amber-800 dark:text-amber-300/90 font-medium block">
              Total Emergency Load
            </span>
            <span className="font-mono tabular-nums font-bold text-amber-700 dark:text-amber-300 text-sm">
              {(buildingTotals.totalEmergencyDemandW / 1000).toFixed(2)} kW
            </span>
            <span className="block text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
              Conn×DF + Emg×DF · {buildingTotals.emergencyDemandKva.toFixed(2)} kVA
            </span>
          </div>

          <div>
            <span className="text-slate-700 dark:text-slate-300 font-medium block">
              Total Raw Load
            </span>
            <span className="font-mono tabular-nums font-bold text-slate-950 dark:text-white text-sm">
              {(buildingTotals.totalRawDemandW / 1000).toFixed(2)} kW
            </span>
            <span className="block text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
              Raw×DF ({settings.rawDiversityFactor}) · {buildingTotals.rawTotalKva.toFixed(2)} kVA
            </span>
          </div>

          <div>
            <span className="text-emerald-800 dark:text-emerald-300 font-medium block">
              Total Load (Emg + Raw)
            </span>
            <span className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 text-sm">
              {buildingTotals.totalDemandKw.toFixed(2)} kW
            </span>
            <span className="block text-[11px] font-mono tabular-nums text-emerald-800 dark:text-emerald-200/80">
              {buildingTotals.totalKva.toFixed(2)} kVA @ PF {buildingTotals.pf.toFixed(2)}
            </span>
          </div>
        </div>

        {/* Compact Inline Diversity Factor Summary + Collapsible Controls */}
        <div className="pt-2 border-t border-slate-200 dark:border-slate-800/80 text-[11px] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-700 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-200">
                <SlidersHorizontal className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                Parameters:
              </span>
              <span>
                Conn DF: <strong className="font-mono text-cyan-700 dark:text-cyan-300">{settings.connectedDiversityFactor.toFixed(2)}</strong>
              </span>
              <span>
                Raw DF: <strong className="font-mono text-slate-950 dark:text-white">{settings.rawDiversityFactor.toFixed(2)}</strong>
              </span>
              <span>
                Emg DF: <strong className="font-mono text-amber-700 dark:text-amber-300">{settings.emergencyDiversityFactor.toFixed(2)}</strong>
              </span>
              <span>
                PF: <strong className="font-mono text-emerald-700 dark:text-emerald-300">{buildingTotals.pf.toFixed(2)}</strong>
              </span>
              {socket5aEntry && (
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={settings.includeH16InConnected}
                    onChange={(e) =>
                      setSettings((prev) => ({ ...prev, includeH16InConnected: e.target.checked }))
                    }
                    className="rounded border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-500"
                  />
                  <span>
                    {schema.socket5aBadge} ({getEntryWattage(socket5aEntry, settings)}W)
                  </span>
                </label>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowDfControls((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-950 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-emerald-700 dark:text-emerald-300 font-medium transition-colors"
            >
              <span>{showDfControls ? 'Hide DF Controls' : 'Edit DF & PF'}</span>
              {showDfControls ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
          </div>

          {showDfControls && (
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* Connected Load DF */}
            <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900/70 border border-slate-300 dark:border-slate-800 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-cyan-800 dark:text-cyan-300 font-semibold">
                  Connected Load DF ({schema.connectedRangeLabel})
                </span>
                <span className="font-mono text-xs font-bold text-slate-950 dark:text-white">
                  {settings.connectedDiversityFactor.toFixed(2)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="0.1"
                  max="1"
                  step="0.05"
                  value={settings.connectedDiversityFactor}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      connectedDiversityFactor: clampDfRange(parseFloat(e.target.value), 0.1, 1),
                    }))
                  }
                  className="w-20 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 text-right font-mono tabular-nums text-slate-950 dark:text-white"
                />
                <div className="flex items-center gap-1">
                  {[0.7, 0.8, 1.0].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() =>
                        setSettings((prev) => ({ ...prev, connectedDiversityFactor: v }))
                      }
                      className={`px-2 py-1 rounded text-[11px] font-mono border transition-colors ${
                        Math.abs(settings.connectedDiversityFactor - v) < 0.001
                          ? 'bg-cyan-600 text-white border-cyan-600 dark:border-cyan-500'
                          : 'bg-slate-100 dark:bg-slate-950 text-slate-700 dark:text-slate-400 border-slate-300 dark:border-slate-800 hover:text-slate-950 dark:hover:text-white'
                      }`}
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* RAW Power DF (0.5 - 0.7) */}
            <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900/70 border border-slate-300 dark:border-slate-800 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-slate-800 dark:text-slate-200 font-semibold">
                  RAW Power DF ({schema.rawEmgRangeLabel})
                </span>
                <span className="font-mono text-xs font-bold text-slate-950 dark:text-white">
                  {settings.rawDiversityFactor.toFixed(2)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="0.5"
                  max="0.7"
                  step="0.05"
                  value={settings.rawDiversityFactor}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      rawDiversityFactor: clampDfRange(parseFloat(e.target.value), 0.5, 0.7),
                    }))
                  }
                  className="w-20 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 text-right font-mono tabular-nums text-slate-950 dark:text-white"
                />
                <div className="flex items-center gap-1">
                  {[0.5, 0.6, 0.7].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setSettings((prev) => ({ ...prev, rawDiversityFactor: v }))}
                      className={`px-2 py-1 rounded text-[11px] font-mono border transition-colors ${
                        Math.abs(settings.rawDiversityFactor - v) < 0.001
                          ? 'bg-emerald-600 text-white border-emerald-600 dark:border-emerald-500'
                          : 'bg-slate-100 dark:bg-slate-950 text-slate-700 dark:text-slate-400 border-slate-300 dark:border-slate-800 hover:text-slate-950 dark:hover:text-white'
                      }`}
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Emergency Power DF (0.5 - 0.7) */}
            <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900/70 border border-slate-300 dark:border-slate-800 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-amber-800 dark:text-amber-300 font-semibold">
                  Emergency DF ({schema.rawEmgRangeLabel})
                </span>
                <span className="font-mono text-xs font-bold text-amber-800 dark:text-amber-200">
                  {settings.emergencyDiversityFactor.toFixed(2)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="0.5"
                  max="0.7"
                  step="0.05"
                  value={settings.emergencyDiversityFactor}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      emergencyDiversityFactor: clampDfRange(parseFloat(e.target.value), 0.5, 0.7),
                    }))
                  }
                  className="w-20 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 text-right font-mono tabular-nums text-amber-800 dark:text-amber-200"
                />
                <div className="flex items-center gap-1">
                  {[0.5, 0.6, 0.7].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() =>
                        setSettings((prev) => ({ ...prev, emergencyDiversityFactor: v }))
                      }
                      className={`px-2 py-1 rounded text-[11px] font-mono border transition-colors ${
                        Math.abs(settings.emergencyDiversityFactor - v) < 0.001
                          ? 'bg-amber-600 text-white border-amber-600 dark:border-amber-500'
                          : 'bg-slate-100 dark:bg-slate-950 text-slate-700 dark:text-slate-400 border-slate-300 dark:border-slate-800 hover:text-slate-950 dark:hover:text-white'
                      }`}
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Power Factor */}
            <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900/70 border border-slate-300 dark:border-slate-800 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-emerald-800 dark:text-emerald-300 font-semibold">
                  Power Factor (cos φ → kVA)
                </span>
                <span className="font-mono text-xs font-bold text-slate-950 dark:text-white">
                  {buildingTotals.pf.toFixed(2)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="0.6"
                  max="1"
                  step="0.05"
                  value={settings.powerFactor}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      powerFactor: clampDfRange(parseFloat(e.target.value), 0.6, 1),
                    }))
                  }
                  className="w-20 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 text-right font-mono tabular-nums text-slate-950 dark:text-white"
                />
                <div className="flex items-center gap-1">
                  {[0.8, 0.85, 0.9].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setSettings((prev) => ({ ...prev, powerFactor: v }))}
                      className={`px-2 py-1 rounded text-[11px] font-mono border transition-colors ${
                        Math.abs(settings.powerFactor - v) < 0.001
                          ? 'bg-emerald-600 text-white border-emerald-600 dark:border-emerald-500'
                          : 'bg-slate-100 dark:bg-slate-950 text-slate-700 dark:text-slate-400 border-slate-300 dark:border-slate-800 hover:text-slate-950 dark:hover:text-white'
                      }`}
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
          )}
        </div>
      </div>

      {/* Main Content Card with Segmented Tabs + Floor Filter */}
      <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs dark:shadow-none">
        <div className="p-3.5 sm:px-5 border-b border-slate-300 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50 dark:bg-slate-950/60">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-lg overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveTab('floor-wise')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                activeTab === 'floor-wise'
                  ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs dark:shadow-none'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-slate-200'
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Floor-Wise Summary ({availableFloors.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('room-wise')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                activeTab === 'room-wise'
                  ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs dark:shadow-none'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-slate-200'
              }`}
            >
              <Building2 className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
              <span>Room-Wise Breakdown ({rows.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('wattage-table')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                activeTab === 'wattage-table'
                  ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs dark:shadow-none'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-slate-200'
              }`}
            >
              <Table2 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>Wattage Table &amp; Item Load</span>
            </button>
          </div>

          {activeTab !== 'floor-wise' && (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-600 dark:text-slate-400">Filter Floor:</span>
              <select
                value={floorFilter}
                onChange={(e) => setFloorFilter(e.target.value)}
                className="bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-950 dark:text-white focus:border-emerald-500 focus:outline-none"
              >
                <option value="ALL">All Floors ({rows.length} rooms)</option>
                {availableFloors.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Tab 1: Floor-Wise Summary */}
        {activeTab === 'floor-wise' && (
          <FloorWiseSummaryTab
            floorSummaries={floorSummaries}
            buildingTotals={buildingTotals}
            roomCount={rows.length}
            settings={settings}
            rawEmgRangeLabel={schema.rawEmgRangeLabel}
            onJumpToFloor={(floorName) => {
              setCollapsedFloors((prev) => {
                const next = new Set(prev);
                next.delete(floorName);
                return next;
              });
              setInventoryFloorFilter('ALL');
              document
                .getElementById(floorAnchorId(floorName))
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          />
        )}

        {/* Tab 2: Room-Wise Load Breakdown */}
        {activeTab === 'room-wise' && (
          <RoomWiseBreakdownTab
            filteredRoomLoads={filteredRoomLoads}
            acFormulaLabel={schema.acFormulaLabel}
          />
        )}

        {/* Tab 3: Grouped & Floor-Wise Editable Wattage Table & Item Load */}
        {activeTab === 'wattage-table' && (
          <div className="space-y-3 p-3 sm:p-4">
            {/* Toolbar: View Mode Toggle + Live Schema Summary */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 w-fit">
                <button
                  type="button"
                  onClick={() => setWattageViewMode('by-floor')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    wattageViewMode === 'by-floor'
                      ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  By Floor ({floorWiseItemLoadBreakdowns.length})
                </button>
                <button
                  type="button"
                  onClick={() => setWattageViewMode('building')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    wattageViewMode === 'building'
                      ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Building Total (Grouped)
                </button>
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                <span>Live from Inventory Table</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                  {wattageTable.length} active {wattageTable.length === 1 ? 'item' : 'items'}
                </span>
                <span aria-hidden="true">·</span>
                <span>Editing W/unit updates all floors</span>
              </div>
            </div>

            {(() => {
              const renderGroupedTable = (
                breakdown: CompleteGroupedBreakdown,
                keyPrefix: string,
                totalLabel: string
              ) => (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-100 dark:bg-slate-950 text-slate-800 dark:text-slate-300 border-b border-slate-300 dark:border-slate-800">
                      <tr>
                        <th className="py-2 px-3 text-center w-10">Sl.</th>
                        <th className="py-2 px-3">ID</th>
                        <th className="py-2 px-3 min-w-[180px]">Item Description</th>
                        <th className="py-2 px-3">Load Classification</th>
                        <th className="py-2 px-3 text-right min-w-[120px]">Unit Wattage</th>
                        <th className="py-2 px-3 text-right">Raw Qty</th>
                        <th className="py-2 px-3 text-right text-amber-800 dark:text-amber-300">Emg Qty</th>
                        <th className="py-2 px-3 text-right">Total Qty</th>
                        <th className="py-2 px-3 text-right">Connected (kW)</th>
                        <th className="py-2 px-3 text-right">DF</th>
                        <th className="py-2 px-3 text-right text-emerald-800 dark:text-emerald-300">Demand (kW)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {breakdown.groups.map((grp) => {
                        const sec = LOAD_SECTION_META[grp.sectionKey];
                        return (
                          <React.Fragment key={`${keyPrefix}-${grp.sectionKey}`}>
                            {/* Load Group Banner */}
                            <tr className={`${sec.bannerBg} border-t border-b ${sec.bannerBorder}`}>
                              <td colSpan={11} className="py-1.5 px-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className={`inline-flex items-center gap-1.5 text-[11px] font-bold ${sec.bannerText}`}>
                                    {renderSectionIcon(grp.sectionKey)}
                                    <span>{grp.label}</span>
                                    <span className="font-normal opacity-80">
                                      · {grp.items.length} {grp.items.length === 1 ? 'column' : 'columns'}
                                    </span>
                                  </div>
                                  <div className={`font-mono tabular-nums text-[11px] font-semibold ${sec.bannerText}`}>
                                    Qty {grp.subtotalTotalQty}
                                    {grp.subtotalTr > 0 ? ` · ${grp.subtotalTr.toFixed(1)} TR` : ''}
                                    {' · '}Conn {(grp.subtotalConnectedWatts / 1000).toFixed(3)} kW
                                    {' · '}Demand {(grp.subtotalDemandWatts / 1000).toFixed(3)} kW
                                  </div>
                                </div>
                              </td>
                            </tr>

                            {grp.items.length === 0 ? (
                              <tr className="border-b border-slate-200 dark:border-slate-800/80">
                                <td colSpan={11} className="py-2.5 px-4 text-center text-[11px] text-slate-500 dark:text-slate-400 italic">
                                  No active {grp.label} columns in Inventory Table (all columns deleted).
                                </td>
                              </tr>
                            ) : (
                              <>
                                {grp.items.map((item) => {
                                  const isConnected = item.entry.group === 'connected';
                                  const isSocket5a = item.entry.group === 'socket_5a';
                                  return (
                                    <tr
                                      key={`${keyPrefix}-${item.entry.fieldKey}`}
                                      className="border-b border-slate-200 dark:border-slate-800/70 hover:bg-slate-50 dark:hover:bg-slate-800/35 transition-colors"
                                    >
                                      <td className="py-2 px-3 text-center font-mono text-slate-500 dark:text-slate-400">
                                        {item.slNo}
                                      </td>
                                      <td className="py-2 px-3 whitespace-nowrap">
                                        <span className={`inline-flex items-center px-1.5 py-0.5 rounded border font-mono text-[10px] font-bold tabular-nums ${sec.badgeCls}`}>
                                          {item.isAcEntry
                                            ? `${schema.acQtyBadge} · ${schema.acTonnageBadge}`
                                            : item.entry.badgeId}
                                        </span>
                                      </td>
                                      <td className="py-2 px-3 font-medium text-slate-950 dark:text-white">
                                        <div>{item.entry.itemLabel}</div>
                                        {item.entry.specBadge && (
                                          <div className="text-[10px] font-mono text-slate-600 dark:text-slate-400">
                                            {item.entry.specBadge}
                                          </div>
                                        )}
                                        {item.entry.pdfReferenceNote && (
                                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                            {item.entry.pdfReferenceNote}
                                          </div>
                                        )}
                                      </td>
                                      <td className="py-2 px-3 text-[11px]">
                                        {isConnected ? (
                                          <span className="text-cyan-700 dark:text-cyan-300 font-medium">
                                            Connected (DF {settings.connectedDiversityFactor})
                                          </span>
                                        ) : isSocket5a ? (
                                          <span className="text-slate-600 dark:text-slate-400">
                                            5A Socket ({settings.includeH16InConnected ? 'Included' : 'Excluded'})
                                          </span>
                                        ) : (
                                          <span className="text-amber-800 dark:text-amber-300 font-medium">
                                            Raw ({settings.rawDiversityFactor}) / Emg ({settings.emergencyDiversityFactor})
                                          </span>
                                        )}
                                      </td>
                                      <td className="py-2 px-3 text-right">
                                        <div className="inline-flex items-center justify-end gap-1">
                                          <input
                                            type="number"
                                            min="0"
                                            step="any"
                                            value={item.unitW}
                                            onChange={(e) =>
                                              handleWattageOverride(item.entry.fieldKey, e.target.value)
                                            }
                                            className="w-20 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-amber-500 dark:focus:border-amber-400 rounded px-2 py-1 text-right font-mono tabular-nums text-xs text-slate-950 dark:text-white focus:outline-none"
                                          />
                                          <span className="text-[10px] font-mono text-slate-600 dark:text-slate-400 w-9 text-left">
                                            {item.isAcEntry ? 'W/ton' : 'W'}
                                          </span>
                                        </div>
                                      </td>
                                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                                        <div>{item.rawQty}</div>
                                        {item.isAcEntry && item.rawTr > 0 && (
                                          <div className="text-[10px] text-slate-500 dark:text-slate-400">{item.rawTr.toFixed(1)} TR</div>
                                        )}
                                      </td>
                                      <td className="py-2 px-3 text-right font-mono tabular-nums text-amber-800 dark:text-amber-300">
                                        <div>{item.emergencyQty}</div>
                                        {item.isAcEntry && item.emergencyTr > 0 && (
                                          <div className="text-[10px] text-amber-700 dark:text-amber-200/80">
                                            {item.emergencyTr.toFixed(1)} TR
                                          </div>
                                        )}
                                      </td>
                                      <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-950 dark:text-white">
                                        <div>{item.totalQty}</div>
                                        {item.isAcEntry && item.totalTr > 0 && (
                                          <div className="text-[10px] text-cyan-700 dark:text-cyan-300">{item.totalTr.toFixed(1)} TR</div>
                                        )}
                                      </td>
                                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                                        {(item.connectedWatts / 1000).toFixed(3)}
                                      </td>
                                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                                        {item.dfDisplay}
                                      </td>
                                      <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-300">
                                        {(item.demandWatts / 1000).toFixed(3)}
                                      </td>
                                    </tr>
                                  );
                                })}

                                {/* Group Subtotal Row */}
                                <tr className={`${sec.subtotalBg} border-b ${sec.bannerBorder} font-mono tabular-nums text-[11px]`}>
                                  <td colSpan={5} className={`py-1.5 px-3 font-sans font-bold ${sec.bannerText}`}>
                                    {grp.label} Subtotal
                                  </td>
                                  <td className="py-1.5 px-3 text-right font-semibold text-slate-800 dark:text-slate-200">
                                    {grp.subtotalRawQty}
                                  </td>
                                  <td className="py-1.5 px-3 text-right font-semibold text-amber-800 dark:text-amber-300">
                                    {grp.subtotalEmergencyQty}
                                  </td>
                                  <td className="py-1.5 px-3 text-right font-bold text-slate-950 dark:text-white">
                                    {grp.subtotalTotalQty}
                                    {grp.subtotalTr > 0 ? ` (${grp.subtotalTr.toFixed(1)} TR)` : ''}
                                  </td>
                                  <td className="py-1.5 px-3 text-right font-bold text-slate-900 dark:text-slate-100">
                                    {(grp.subtotalConnectedWatts / 1000).toFixed(3)}
                                  </td>
                                  <td className="py-1.5 px-3 text-right text-slate-500">–</td>
                                  <td className="py-1.5 px-3 text-right font-bold text-emerald-700 dark:text-emerald-300">
                                    {(grp.subtotalDemandWatts / 1000).toFixed(3)}
                                  </td>
                                </tr>
                              </>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-slate-100 dark:bg-slate-950 border-t-2 border-slate-300 dark:border-slate-700 font-mono tabular-nums">
                      <tr>
                        <td colSpan={8} className="py-2 px-3 font-sans font-bold text-xs text-slate-950 dark:text-white uppercase tracking-wider">
                          {totalLabel}
                          {breakdown.grandTotalTr > 0 && (
                            <span className="ml-2 font-mono text-[11px] text-cyan-700 dark:text-cyan-300 normal-case">
                              · {breakdown.grandTotalTr.toFixed(2)} TR AC
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right font-bold text-xs text-slate-950 dark:text-white">
                          {(breakdown.grandConnectedWatts / 1000).toFixed(3)}
                        </td>
                        <td className="py-2 px-3 text-right text-[10px] text-slate-500">kW</td>
                        <td className="py-2 px-3 text-right font-bold text-xs text-emerald-700 dark:text-emerald-300">
                          {(breakdown.grandDemandWatts / 1000).toFixed(3)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              );

              if (wattageViewMode === 'building') {
                return (
                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    {renderGroupedTable(
                      buildingGroupedItemLoad,
                      'bldg',
                      floorFilter === 'ALL'
                        ? 'Building Grand Total'
                        : `${floorFilter} Total`
                    )}
                  </div>
                );
              }

              if (floorWiseItemLoadBreakdowns.length === 0) {
                return (
                  <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    No rooms found in Inventory Table.
                  </div>
                );
              }

              return (
                <div className="space-y-4">
                  {floorWiseItemLoadBreakdowns.map(({ floorName, roomCount, areaSqm, theme, breakdown }) => (
                    <div
                      key={`wattage-floor-${floorName}`}
                      className={`border ${theme.bannerBorder} rounded-xl overflow-hidden`}
                    >
                      <div className={`${theme.bannerBg} px-3.5 py-2 border-b ${theme.bannerBorder} flex flex-wrap items-center justify-between gap-2`}>
                        <div className="inline-flex items-center gap-2">
                          <span className={`w-2.5 h-2.5 rounded-sm shrink-0 ${theme.swatch}`} aria-hidden="true" />
                          <span className={`text-sm font-bold ${theme.bannerText}`}>{floorName}</span>
                          <span className={`text-xs font-mono tabular-nums ${theme.bannerMetaText}`}>
                            {roomCount} {roomCount === 1 ? 'room' : 'rooms'} · {areaSqm.toFixed(2)} m²
                          </span>
                        </div>
                        <div className={`text-xs font-mono tabular-nums font-semibold ${theme.bannerText}`}>
                          Connected {(breakdown.grandConnectedWatts / 1000).toFixed(3)} kW · Demand {(breakdown.grandDemandWatts / 1000).toFixed(3)} kW
                        </div>
                      </div>
                      {renderGroupedTable(
                        breakdown,
                        `flr-${floorName}`,
                        `${floorName} Total`
                      )}
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {/* Floor-Wise Separated Inventory Tables Section */}
      <div className="space-y-4">
        <div className="bg-white dark:bg-slate-900/90 border border-slate-300 dark:border-slate-800 rounded-xl p-4 sm:px-5 flex flex-wrap items-center justify-between gap-3 shadow-xs dark:shadow-none">
          <div className="space-y-0.5">
            <h3 className="text-sm sm:text-base font-bold text-slate-950 dark:text-white flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Floor-Wise Separated Inventory Tables</span>
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Submitted inventory split by floor with live grouped IDs (<code className="font-mono text-emerald-700 dark:text-emerald-300">{schema.lightRange}</code>, <code className="font-mono text-emerald-700 dark:text-emerald-300">{schema.fanRange}</code>, <code className="font-mono text-emerald-700 dark:text-emerald-300">{schema.socketRange}</code>, <code className="font-mono text-emerald-700 dark:text-emerald-300">{schema.acRange}</code>) and per-room connected, RAW, emergency &amp; demand loads.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={inventoryFloorFilter}
              onChange={(e) => setInventoryFloorFilter(e.target.value)}
              className="bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-950 dark:text-white focus:border-emerald-500 focus:outline-none"
            >
              <option value="ALL">All Floors ({availableFloors.length})</option>
              {availableFloors.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setCollapsedFloors(new Set())}
              className="px-2.5 py-1.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 text-xs font-medium"
            >
              Expand All
            </button>
            <button
              type="button"
              onClick={() => setCollapsedFloors(new Set(availableFloors))}
              className="px-2.5 py-1.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 text-xs font-medium"
            >
              Collapse All
            </button>
          </div>
        </div>

        {floorGroupedInventory
          .filter((grp) => inventoryFloorFilter === 'ALL' || grp.floorName === inventoryFloorFilter)
          .map((grp) => {
            const isCollapsed = collapsedFloors.has(grp.floorName);
            return (
              <div
                key={grp.floorName}
                id={floorAnchorId(grp.floorName)}
                className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs dark:shadow-md scroll-mt-20"
              >
                {/* Floor Card Header */}
                <div className="px-4 py-3 bg-slate-50 dark:bg-slate-950/90 border-b border-slate-300 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => toggleFloorCollapse(grp.floorName)}
                      className="inline-flex items-center gap-2 text-left text-slate-950 dark:text-white hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors"
                    >
                      {isCollapsed ? (
                        <ChevronDown className="w-4 h-4 text-slate-600 dark:text-slate-400" />
                      ) : (
                        <ChevronUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      )}
                      <Layers className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span className="font-bold text-sm">{grp.floorName}</span>
                    </button>
                    <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {grp.entries.length} {grp.entries.length === 1 ? 'room' : 'rooms'} · {grp.summary.areaSqm.toFixed(1)} m²
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums">
                    <span className="text-amber-800 dark:text-amber-300">
                      Total Emergency: <strong>{(grp.summary.totalEmergencyDemandW / 1000).toFixed(2)} kW</strong>
                    </span>
                    <span className="text-slate-800 dark:text-slate-200">
                      Total Raw: <strong>{(grp.summary.totalRawDemandW / 1000).toFixed(2)} kW</strong>
                    </span>
                    <span className="text-emerald-700 dark:text-emerald-300 font-bold">
                      Total Load: {(grp.summary.totalDemandW / 1000).toFixed(2)} kW ({grp.summary.kva.toFixed(2)} kVA)
                    </span>
                  </div>
                </div>

                {/* Separated Inventory Table for this Floor */}
                {!isCollapsed && (
                  <div className="overflow-x-auto max-h-[55vh] overflow-y-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-slate-100 dark:bg-slate-950/95 text-slate-800 dark:text-slate-300 border-b border-slate-300 dark:border-slate-800 sticky top-0 z-10">
                        <tr>
                          {floorInvCols.map((col) => {
                            const isConn = col.group === 'light' || col.group === 'fan';
                            const isRawEmg = rawEmgKeys.has(col.key);
                            return (
                              <th
                                key={col.id}
                                className={`py-2 px-2.5 border-r border-slate-300 dark:border-slate-800 align-top ${
                                  col.key === 'slNo'
                                    ? 'text-center w-12'
                                    : col.type === 'number'
                                    ? 'text-right min-w-[78px]'
                                    : 'min-w-[140px]'
                                }`}
                              >
                                <span
                                  className={`inline-block font-mono text-[10px] px-1 rounded mb-0.5 border ${
                                    isRawEmg
                                      ? 'bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-500/30'
                                      : isConn
                                      ? 'bg-cyan-100 dark:bg-cyan-950/80 text-cyan-800 dark:text-cyan-300 border-cyan-300 dark:border-cyan-500/30'
                                      : 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-400 border-emerald-300 dark:border-emerald-500/30'
                                  }`}
                                >
                                  {col.badgeId}
                                </span>
                                <div className="font-semibold text-[11px] leading-tight text-slate-900 dark:text-slate-100">
                                  {col.label}
                                </div>
                              </th>
                            );
                          })}
                          <th
                            className="py-2 px-2.5 border-r border-slate-300 dark:border-slate-800 text-right min-w-[105px] bg-amber-50 dark:bg-amber-950/20 text-amber-800 dark:text-amber-300 font-semibold"
                            title="Total Emergency Load = Connected*DF + Emergency*DF"
                          >
                            Total Emg (kW)
                          </th>
                          <th
                            className="py-2 px-2.5 border-r border-slate-300 dark:border-slate-800 text-right min-w-[98px] bg-slate-200/70 dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold"
                            title="Total Raw Load = Raw Load * DF"
                          >
                            Total Raw (kW)
                          </th>
                          <th
                            className="py-2 px-2.5 text-right min-w-[108px] bg-emerald-50 dark:bg-emerald-950/25 text-emerald-800 dark:text-emerald-300 font-bold"
                            title="Total Load = Total Emergency Load + Total Raw Load"
                          >
                            Total Load (kW)
                          </th>
                        </tr>
                      </thead>

                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80 font-mono tabular-nums">
                        {grp.entries.map(({ row, calc, floorSlNo }) => (
                          <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/35 transition-colors">
                            {floorInvCols.map((col) => {
                              if (col.key === 'slNo') {
                                return (
                                  <td
                                    key={col.id}
                                    className="py-2 px-2.5 border-r border-slate-200 dark:border-slate-800/80 text-center text-emerald-700 dark:text-emerald-400 font-bold"
                                  >
                                    {floorSlNo}
                                  </td>
                                );
                              }
                              if (col.key === 'room') {
                                return (
                                  <td
                                    key={col.id}
                                    className="py-2 px-2.5 border-r border-slate-200 dark:border-slate-800/80 font-sans font-semibold text-slate-950 dark:text-white"
                                  >
                                    {row.room || `Room ${floorSlNo}`}
                                  </td>
                                );
                              }

                              const rawVal = getRowCellValue(row, col.key);
                              const num = nQty(rawVal);
                              const isRawEmg = rawEmgKeys.has(col.key);
                              const stored = row.powerSources?.[col.key];
                              const isEmg =
                                isRawEmg &&
                                (stored === 'emergency' ||
                                  (!stored && col.defaultPowerSource === 'emergency'));

                              return (
                                <td
                                  key={col.id}
                                  className={`py-2 px-2.5 border-r border-slate-200 dark:border-slate-800/80 text-right ${
                                    isEmg && num > 0
                                      ? 'bg-amber-50/70 dark:bg-amber-950/15 text-amber-800 dark:text-amber-200'
                                      : num > 0
                                      ? 'text-slate-900 dark:text-slate-100'
                                      : 'text-slate-400 dark:text-slate-600'
                                  }`}
                                >
                                  <div>{rawVal !== '' && num > 0 ? rawVal : '–'}</div>
                                  {isRawEmg && num > 0 && (
                                    <div
                                      className={`text-[9px] font-semibold ${
                                        isEmg ? 'text-amber-700 dark:text-amber-300' : 'text-slate-600 dark:text-slate-400'
                                      }`}
                                    >
                                      {isEmg ? 'EMG' : 'RAW'}
                                    </div>
                                  )}
                                </td>
                              );
                            })}
                            <td className="py-2 px-2.5 border-r border-slate-200 dark:border-slate-800/80 text-right font-semibold text-amber-800 dark:text-amber-300 bg-amber-50/60 dark:bg-amber-950/10">
                              {(calc.totalEmergencyDemandWatts / 1000).toFixed(2)}
                            </td>
                            <td className="py-2 px-2.5 border-r border-slate-200 dark:border-slate-800/80 text-right font-semibold text-slate-950 dark:text-white bg-slate-100/60 dark:bg-slate-900/40">
                              {(calc.totalRawDemandWatts / 1000).toFixed(2)}
                            </td>
                            <td className="py-2 px-2.5 text-right font-bold text-emerald-800 dark:text-emerald-300 bg-emerald-50/60 dark:bg-emerald-950/10">
                              {(calc.totalDemandWatts / 1000).toFixed(2)}
                            </td>
                          </tr>
                        ))}
                      </tbody>

                      <tfoot className="bg-slate-100 dark:bg-slate-950 border-t-2 border-slate-300 dark:border-slate-700 font-mono tabular-nums font-bold">
                        <tr>
                          {floorInvCols.map((col) => {
                            if (col.key === 'slNo') {
                              return (
                                <td
                                  key={col.id}
                                  className="py-2.5 px-2.5 border-r border-slate-300 dark:border-slate-800 text-center text-slate-600 dark:text-slate-400"
                                >
                                  Σ
                                </td>
                              );
                            }
                            if (col.key === 'room') {
                              return (
                                <td
                                  key={col.id}
                                  className="py-2.5 px-2.5 border-r border-slate-300 dark:border-slate-800 font-sans text-xs uppercase tracking-wider text-emerald-700 dark:text-emerald-400"
                                >
                                  {grp.floorName} Total
                                </td>
                              );
                            }
                            const tot = grp.colTotals[col.key] || 0;
                            const split = grp.splitTotals[col.key];
                            const isTonnage = col.key === 'tonnage';
                            const fmt = (n: number) =>
                              isTonnage
                                ? `${Number(n.toFixed(2))} TR`
                                : Number.isInteger(n)
                                ? n
                                : Number(n.toFixed(2));
                            return (
                              <td
                                key={col.id}
                                className="py-2 px-2.5 border-r border-slate-300 dark:border-slate-800 text-right align-top text-emerald-700 dark:text-emerald-300"
                              >
                                <div>{tot > 0 ? fmt(tot) : '0'}</div>
                                {split && tot > 0 && (
                                  <div className="text-[9px] font-medium leading-tight mt-0.5">
                                    <div className="text-slate-600 dark:text-slate-400">R:{fmt(split.raw)}</div>
                                    {split.emergency > 0 && (
                                      <div className="text-amber-700 dark:text-amber-300">E:{fmt(split.emergency)}</div>
                                    )}
                                  </div>
                                )}
                              </td>
                            );
                          })}
                          <td className="py-2.5 px-2.5 border-r border-slate-300 dark:border-slate-800 text-right text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/20">
                            {(grp.summary.totalEmergencyDemandW / 1000).toFixed(2)} kW
                          </td>
                          <td className="py-2.5 px-2.5 border-r border-slate-300 dark:border-slate-800 text-right text-slate-950 dark:text-white bg-slate-200/70 dark:bg-slate-900">
                            {(grp.summary.totalRawDemandW / 1000).toFixed(2)} kW
                          </td>
                          <td className="py-2.5 px-2.5 text-right text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/20">
                            {(grp.summary.totalDemandW / 1000).toFixed(2)} kW
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
      </div>
    </div>
  );
};
