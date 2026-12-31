import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Plus,
  Trash2,
  GripVertical,
  ArrowUp,
  ArrowDown,
  ArrowRight,
  FileSpreadsheet,
  RotateCcw,
  CheckSquare,
  Square,
  ClipboardList,
  Hash,
  Sun,
  SlidersHorizontal,
  AlertTriangle,
  CheckCircle2,
  Columns3,
  ThermometerSnowflake,
  Layers,
  Zap,
  Compass,
  Undo2,
  X,
  Lightbulb,
  Fan,
  Plug,
  Wind,
} from 'lucide-react';
import {
  InventoryColumn,
  InventoryColumnGroup,
  InventoryLoadGroup,
  InventoryRow,
  PowerSourceType,
  RawEmergencyColumnKey,
  VentilationRoomType,
} from '../types';
import {
  DEFAULT_LUX_SETTINGS,
  IS_3646_LUX_REFERENCES,
  LightingFixtureKey,
  LuxCalculationSettings,
  applyLuxLightsToRow,
  computeRowLux,
  getFixtureLumens,
  getLightingFixtureOptions,
  getLuxReferenceById,
  resolveLuxReferenceId,
} from '../data/luxLevels';
import {
  COOLING_LOAD_REFERENCE_CHART,
  DEFAULT_HVAC_SETTINGS,
  HvacDesignSettings,
  computeRowHvac,
  inferDefaultAcRequired,
  inferDefaultExposureType,
  inferVentTypeFromRoom,
} from '../data/hvacStandards';
import { FLOOR_OPTIONS } from '../data/wattageTable';
import {
  GROUP_ORDER,
  INVENTORY_COLUMNS,
  LOAD_GROUP_META,
  STORAGE_KEY_INVENTORY,
  createEmptyRow,
  formatBadgeRange,
  getEffectiveColumnLumens,
  getRowCellValue,
  setRowCellValue,
} from '../data/inventorySchema';
import {
  AddInventoryColumnInput,
  DeleteColumnResult,
  useInventorySchema,
} from '../context/InventorySchemaContext';
import { LuxReferenceModal } from './LuxReferenceModal';
import { LuxCategoryDropdown } from './LuxCategoryDropdown';
import { CoolingLoadChartSection } from './CoolingLoadChartSection';
import { AddColumnModal } from './AddColumnModal';
import {
  STORAGE_KEY_SYNCED_ROOMS,
  type SyncedFloorPlanRoom,
} from '../plane-tracer/syncTypes';
import { getFloorColorTheme, sortFloorsByBuildingOrder } from '../utils/floorTheme';

const SEL_COL_PX = 44;
const ORDER_COL_PX = 68;
const CORE_COL_WIDTH_PX: Record<string, number> = {
  slNo: 56,
  floor: 148,
  room: 164,
  sqmt: 88,
  sqft: 92,
};
const FROZEN_EDGE_SHADOW =
  'shadow-[4px_0_10px_-4px_rgba(15,23,42,0.18)] dark:shadow-[4px_0_12px_-4px_rgba(0,0,0,0.6)]';

export { STORAGE_KEY_INVENTORY, INVENTORY_COLUMNS, createEmptyRow };

const STORAGE_KEY_LUX_SETTINGS = 'dsr_inventory_lux_settings_v1';
const STORAGE_KEY_HVAC_SETTINGS = 'dsr_inventory_hvac_settings_v1';
const STORAGE_KEY_VISIBLE_COLS = 'dsr_inventory_visible_cols_v4';

const GROUP_DISPLAY_LABEL: Record<InventoryColumnGroup, string> = {
  core: 'Core & Area',
  lux: 'Lux Calc (IS:3646)',
  hvac: 'CFM & Cooling Load',
  light: 'Light Load',
  fan: 'Fan Load',
  socket: 'Socket Load',
  ac: 'AC',
};

const GROUP_HEADER_SURFACE: Record<InventoryColumnGroup, string> = {
  core: 'bg-slate-200/80 dark:bg-slate-900 text-slate-900 dark:text-slate-100',
  lux: 'bg-amber-100/90 dark:bg-amber-950/60 text-amber-950 dark:text-amber-200',
  hvac: 'bg-cyan-100/90 dark:bg-cyan-950/60 text-cyan-950 dark:text-cyan-200',
  light: 'bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-200',
  fan: 'bg-teal-100/85 dark:bg-teal-950/50 text-teal-950 dark:text-teal-200',
  socket: 'bg-indigo-100/85 dark:bg-indigo-950/50 text-indigo-950 dark:text-indigo-200',
  ac: 'bg-sky-100/85 dark:bg-sky-950/50 text-sky-950 dark:text-sky-200',
};

const GROUP_COL_SUB_BG: Record<InventoryColumnGroup, string> = {
  core: 'bg-slate-100 dark:bg-slate-950',
  lux: 'bg-amber-50 dark:bg-amber-950/25',
  hvac: 'bg-cyan-50 dark:bg-cyan-950/25',
  light: 'bg-amber-50/40 dark:bg-amber-950/15',
  fan: 'bg-teal-50/50 dark:bg-teal-950/15',
  socket: 'bg-indigo-50/45 dark:bg-indigo-950/15',
  ac: 'bg-sky-50/50 dark:bg-sky-950/15',
};

const GROUP_BADGE_STYLE: Record<InventoryColumnGroup, string> = {
  core:
    'bg-emerald-100 dark:bg-emerald-950/90 text-emerald-800 dark:text-emerald-400 border-emerald-300 dark:border-emerald-500/30',
  lux:
    'bg-amber-100 dark:bg-amber-950/90 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-500/40',
  hvac:
    'bg-cyan-100 dark:bg-cyan-950/90 text-cyan-800 dark:text-cyan-300 border-cyan-300 dark:border-cyan-500/40',
  light:
    'bg-amber-100 dark:bg-amber-950/90 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-500/40',
  fan:
    'bg-teal-100 dark:bg-teal-950/90 text-teal-800 dark:text-teal-300 border-teal-300 dark:border-teal-500/40',
  socket:
    'bg-indigo-100 dark:bg-indigo-950/90 text-indigo-800 dark:text-indigo-300 border-indigo-300 dark:border-indigo-500/40',
  ac:
    'bg-sky-100 dark:bg-sky-950/90 text-sky-800 dark:text-sky-300 border-sky-300 dark:border-sky-500/40',
};

const GROUP_ADD_BTN_STYLE: Record<InventoryLoadGroup, string> = {
  light:
    'bg-white/90 hover:bg-amber-100 dark:bg-slate-900/90 dark:hover:bg-amber-900/50 text-amber-900 dark:text-amber-200 border-amber-300 dark:border-amber-500/40',
  fan:
    'bg-white/90 hover:bg-teal-100 dark:bg-slate-900/90 dark:hover:bg-teal-900/50 text-teal-900 dark:text-teal-200 border-teal-300 dark:border-teal-500/40',
  socket:
    'bg-white/90 hover:bg-indigo-100 dark:bg-slate-900/90 dark:hover:bg-indigo-900/50 text-indigo-900 dark:text-indigo-200 border-indigo-300 dark:border-indigo-500/40',
  ac:
    'bg-white/90 hover:bg-sky-100 dark:bg-slate-900/90 dark:hover:bg-sky-900/50 text-sky-900 dark:text-sky-200 border-sky-300 dark:border-sky-500/40',
};

const LOAD_GROUP_ICON: Record<InventoryLoadGroup, React.ReactNode> = {
  light: <Lightbulb className="w-3 h-3 shrink-0" />,
  fan: <Fan className="w-3 h-3 shrink-0" />,
  socket: <Plug className="w-3 h-3 shrink-0" />,
  ac: <Wind className="w-3 h-3 shrink-0" />,
};

const LOAD_GROUPS: InventoryLoadGroup[] = ['light', 'fan', 'socket', 'ac'];

function getColumnSpecSubLabel(col: InventoryColumn): string | null {
  if (col.group === 'light') {
    const parts: string[] = [];
    if (col.mountingType) parts.push(col.mountingType);
    if (col.isCustom && col.defaultWattage) parts.push(`${col.defaultWattage}W`);
    if (col.lumenPerWatt) parts.push(`${col.lumenPerWatt} lm/W`);
    return parts.join(' · ') || null;
  }
  if (col.group === 'fan') {
    const parts: string[] = [];
    if (col.diameterMm) parts.push(`${col.diameterMm}mm`);
    if (col.airDeliveryCfm) parts.push(`${Math.round(col.airDeliveryCfm).toLocaleString()} CFM`);
    return parts.join(' · ') || null;
  }
  if (col.group === 'socket') {
    if (col.defaultWattage) return `${col.defaultWattage}W`;
    return null;
  }
  if (col.group === 'ac') {
    if (col.key === 'noOfAc') return 'Qty (W/ton)';
    if (col.key === 'tonnage') return 'TR Rating';
    if (col.defaultWattage) return `${col.defaultWattage}W`;
    return null;
  }
  return null;
}

function getRowPowerSource(
  row: InventoryRow,
  key: string,
  col?: InventoryColumn
): PowerSourceType {
  const stored = row.powerSources?.[key];
  if (stored === 'emergency' || stored === 'raw') return stored;
  return col?.defaultPowerSource === 'emergency' ? 'emergency' : 'raw';
}

const MANUAL_ONLY_FIELDS = new Set<string>([
  'ceilingFan1200',
  'ceilingFan1400',
  'wallFan400',
  'exhaustFan225',
  'exhaustFan300',
  'noOfAc',
  'tonnage',
]);

const INITIAL_ROWS: InventoryRow[] = [
  createEmptyRow('Ground Floor'),
  createEmptyRow('Ground Floor'),
  createEmptyRow('Ground Floor'),
];

interface InventoryTableProps {
  rows?: InventoryRow[];
  onRowsChange?: React.Dispatch<React.SetStateAction<InventoryRow[]>>;
  onSubmitInventory?: () => void;
  onProceedToNext: () => void;
  onSyncFromFloorPlan?: (
    rooms: SyncedFloorPlanRoom[],
    mode: 'smart' | 'replace' | 'append'
  ) => void;
  onNotify?: (msg: string) => void;
}

export const InventoryTable: React.FC<InventoryTableProps> = ({
  rows: propRows,
  onRowsChange,
  onSubmitInventory,
  onProceedToNext,
  onSyncFromFloorPlan,
  onNotify,
}) => {
  const {
    persisted,
    schema,
    addColumn,
    deleteColumn,
    undoLastDelete,
    restoreDefaults,
  } = useInventorySchema();

  const floorPlanRooms = useMemo<SyncedFloorPlanRoom[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SYNCED_ROOMS);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return [];
  }, []);

  const [internalRows, setInternalRows] = useState<InventoryRow[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_INVENTORY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((r: InventoryRow) => ({
            ...r,
            floor: r.floor || 'Ground Floor',
            customValues: r.customValues || {},
          }));
        }
      }
    } catch (e) {
      console.error('Failed to load inventory rows:', e);
    }
    return INITIAL_ROWS;
  });

  const rows = propRows ?? internalRows;
  const setRows = onRowsChange ?? setInternalRows;

  const [luxSettings, setLuxSettings] = useState<LuxCalculationSettings>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_LUX_SETTINGS);
      if (saved) {
        return { ...DEFAULT_LUX_SETTINGS, ...JSON.parse(saved) };
      }
    } catch (e) {
      console.error('Failed to load lux settings:', e);
    }
    return DEFAULT_LUX_SETTINGS;
  });

  const [hvacSettings, setHvacSettings] = useState<HvacDesignSettings>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_HVAC_SETTINGS);
      if (saved) {
        return { ...DEFAULT_HVAC_SETTINGS, ...JSON.parse(saved) };
      }
    } catch (e) {
      console.error('Failed to load hvac settings:', e);
    }
    return DEFAULT_HVAC_SETTINGS;
  });

  const [autoSyncHvac, setAutoSyncHvac] = useState(true);
  const [defaultFloor, setDefaultFloor] = useState<string>('Ground Floor');
  const [floorFilter, setFloorFilter] = useState<string>('ALL');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [projectTitle, setProjectTitle] = useState('Electrical & AC Room-wise Survey Inventory');
  const [showLuxSettings, setShowLuxSettings] = useState(false);
  const [showColumnSelector, setShowColumnSelector] = useState(false);
  const [exportVisibleOnly, setExportVisibleOnly] = useState(true);
  const [isLuxRefModalOpen, setIsLuxRefModalOpen] = useState(false);

  // Add Column Modal & Delete Undo Toast state
  const [addModalGroup, setAddModalGroup] = useState<InventoryLoadGroup | null>(null);
  const [showRestorePrompt, setShowRestorePrompt] = useState(false);
  const [undoToast, setUndoToast] = useState<DeleteColumnResult | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  const allSchemaColumnIds = useMemo(() => schema.allCols.map((c) => c.id), [schema]);
  const powerToggleKeySet = useMemo(
    () => new Set(schema.powerToggleCols.map((c) => c.key)),
    [schema]
  );
  const lightKeySet = useMemo(
    () => new Set(schema.lightCols.map((c) => c.key)),
    [schema]
  );
  const lightingFixtureOptions = useMemo(
    () => getLightingFixtureOptions(schema),
    [schema]
  );

  const [visibleColumnIds, setVisibleColumnIds] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_VISIBLE_COLS);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const validSet = new Set(schema.allCols.map((c) => c.id));
          const valid = parsed.filter((id) => typeof id === 'string' && validSet.has(id));
          if (valid.length > 0) return new Set(valid);
        }
      }
    } catch (e) {
      console.error('Failed to load visible columns:', e);
    }
    return new Set(schema.allCols.map((c) => c.id));
  });

  // Track previous column IDs so newly added or restored columns automatically become visible
  const prevSchemaIdsRef = useRef<Set<string>>(new Set(allSchemaColumnIds));
  useEffect(() => {
    const prev = prevSchemaIdsRef.current;
    const addedIds = allSchemaColumnIds.filter((id) => !prev.has(id));
    const currentSet = new Set(allSchemaColumnIds);
    const removedAny = Array.from(prev).some((id) => !currentSet.has(id));
    prevSchemaIdsRef.current = currentSet;

    if (addedIds.length > 0 || removedAny) {
      setVisibleColumnIds((visPrev) => {
        const next = new Set<string>();
        visPrev.forEach((id) => {
          if (currentSet.has(id)) next.add(id);
        });
        addedIds.forEach((id) => next.add(id));
        if (next.size === 0 && allSchemaColumnIds.length > 0) {
          next.add(allSchemaColumnIds[0]);
        }
        return next;
      });
    }
  }, [allSchemaColumnIds]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (propRows !== undefined) return;
    try {
      localStorage.setItem(STORAGE_KEY_INVENTORY, JSON.stringify(internalRows));
    } catch (e) {
      console.error('Failed to persist inventory rows:', e);
    }
  }, [internalRows, propRows]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_LUX_SETTINGS, JSON.stringify(luxSettings));
    } catch (e) {
      console.error('Failed to persist lux settings:', e);
    }
  }, [luxSettings]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_HVAC_SETTINGS, JSON.stringify(hvacSettings));
    } catch (e) {
      console.error('Failed to persist hvac settings:', e);
    }
  }, [hvacSettings]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_VISIBLE_COLS, JSON.stringify(Array.from(visibleColumnIds)));
    } catch (e) {
      console.error('Failed to persist visible columns:', e);
    }
  }, [visibleColumnIds]);

  const applyHvacSyncToRow = (row: InventoryRow, settings: HvacDesignSettings): InventoryRow => {
    const calc = computeRowHvac(row, settings, schema);
    if (calc.areaSqm <= 0) {
      return {
        ...row,
        noOfAc: calc.acEnabled ? row.noOfAc : '0',
        tonnage: calc.acEnabled ? row.tonnage : '0',
      };
    }
    return {
      ...row,
      ceilingFan1200: String(calc.recH10),
      ceilingFan1400: String(calc.recH11),
      wallFan400: String(calc.recH12),
      exhaustFan225: String(calc.recH13),
      exhaustFan300: String(calc.recH14),
      noOfAc: String(calc.recNoOfAc),
      tonnage: calc.acEnabled ? String(calc.recTonnage) : '0',
    };
  };

  // Column add / delete / undo / restore handlers
  const handleAddColumnConfirm = (input: AddInventoryColumnInput) => {
    const created = addColumn(input);
    setVisibleColumnIds((prev) => new Set([...prev, `inv_hdr_${created.key}`]));
    onNotify?.(
      `Added ${created.badgeId} (${input.label}) in ${LOAD_GROUP_META[input.group].label}. IDs updated across all views.`
    );
  };

  const handleDeleteColumn = (col: InventoryColumn) => {
    const result = deleteColumn(col.key);
    if (!result) return;
    if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
    setUndoToast(result);
    undoTimerRef.current = window.setTimeout(() => {
      setUndoToast(null);
    }, 7000);
    onNotify?.(
      `Removed ${result.badgeId} (${result.label}). Remaining ${LOAD_GROUP_META[result.group].label} columns renumbered.`
    );
  };

  const handleUndoDelete = () => {
    const restored = undoLastDelete();
    if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
    setUndoToast(null);
    if (restored) {
      onNotify?.(`Restored ${restored.label} in ${LOAD_GROUP_META[restored.group].label}.`);
    }
  };

  const handleRestoreDefaultsTrigger = () => {
    if (persisted.customColumns.length > 0) {
      setShowRestorePrompt(true);
      return;
    }
    restoreDefaults({ keepCustom: false });
    setShowRestorePrompt(false);
    setUndoToast(null);
    onNotify?.('Restored all default inventory columns.');
  };

  const handleRestoreDefaultsConfirm = (keepCustom: boolean) => {
    restoreDefaults({ keepCustom });
    setShowRestorePrompt(false);
    setUndoToast(null);
    onNotify?.(
      keepCustom
        ? 'Restored default columns and kept your custom columns.'
        : 'Restored default columns and cleared custom columns.'
    );
  };

  const toggleColumnVisibility = (colId: string) => {
    setVisibleColumnIds((prev) => {
      const next = new Set(prev);
      if (next.has(colId)) {
        if (next.size <= 1) {
          onNotify?.('At least one column must remain visible.');
          return prev;
        }
        next.delete(colId);
      } else {
        next.add(colId);
      }
      return next;
    });
  };

  const applyColumnPreset = (ids: string[], label: string) => {
    const valid = ids.filter((id) => schema.byId[id]);
    if (valid.length === 0) return;
    setVisibleColumnIds(new Set(valid));
    onNotify?.(`Column preset applied: ${label} (${valid.length} columns)`);
  };

  const toggleColumnGroup = (group: InventoryColumnGroup) => {
    const groupIds = schema.getGroupCols(group).map((c) => c.id);
    if (groupIds.length === 0) return;
    const allInGroupVisible = groupIds.every((id) => visibleColumnIds.has(id));
    setVisibleColumnIds((prev) => {
      const next = new Set(prev);
      if (allInGroupVisible) {
        groupIds.forEach((id) => next.delete(id));
        if (next.size === 0) {
          if (schema.byId['inv_hdr_sl_no']) next.add('inv_hdr_sl_no');
          if (schema.byId['inv_hdr_room']) next.add('inv_hdr_room');
        }
      } else {
        groupIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const visibleCoreCols = useMemo(
    () => schema.coreCols.filter((c) => visibleColumnIds.has(c.id)),
    [schema, visibleColumnIds]
  );
  const visibleLuxCols = useMemo(
    () => schema.luxCols.filter((c) => visibleColumnIds.has(c.id)),
    [schema, visibleColumnIds]
  );
  const visibleHvacCols = useMemo(
    () => schema.hvacCols.filter((c) => visibleColumnIds.has(c.id)),
    [schema, visibleColumnIds]
  );
  const visibleLightCols = useMemo(
    () => schema.lightCols.filter((c) => visibleColumnIds.has(c.id)),
    [schema, visibleColumnIds]
  );
  const visibleFanCols = useMemo(
    () => schema.fanCols.filter((c) => visibleColumnIds.has(c.id)),
    [schema, visibleColumnIds]
  );
  const visibleSocketCols = useMemo(
    () => schema.socketCols.filter((c) => visibleColumnIds.has(c.id)),
    [schema, visibleColumnIds]
  );
  const visibleAcCols = useMemo(
    () => schema.acCols.filter((c) => visibleColumnIds.has(c.id)),
    [schema, visibleColumnIds]
  );

  const visibleLoadCols = useMemo(
    () => [...visibleLightCols, ...visibleFanCols, ...visibleSocketCols, ...visibleAcCols],
    [visibleLightCols, visibleFanCols, visibleSocketCols, visibleAcCols]
  );

  const getVisibleColsForGroup = (group: InventoryColumnGroup): InventoryColumn[] => {
    switch (group) {
      case 'core':
        return visibleCoreCols;
      case 'lux':
        return visibleLuxCols;
      case 'hvac':
        return visibleHvacCols;
      case 'light':
        return visibleLightCols;
      case 'fan':
        return visibleFanCols;
      case 'socket':
        return visibleSocketCols;
      case 'ac':
        return visibleAcCols;
    }
  };

  // For deleted (0-column) load groups, render a 1-col empty placeholder so users can add/restore directly in place
  const emptyLoadGroupCount = LOAD_GROUPS.filter((g) => schema.getGroupCols(g).length === 0).length;
  const totalRenderedDataCols =
    visibleCoreCols.length +
    visibleLuxCols.length +
    visibleHvacCols.length +
    visibleLoadCols.length +
    emptyLoadGroupCount;

  const presentFloors = useMemo(
    () => sortFloorsByBuildingOrder(rows.map((r) => r.floor || 'Ground Floor')),
    [rows]
  );

  // Exact cumulative pixel left-offsets for pinned left columns (Selection, Order, visible Core & Area)
  const coreStickyLayout = useMemo(() => {
    const leftMap: Record<string, number> = {};
    const widthMap: Record<string, number> = {};
    let cursor = SEL_COL_PX + ORDER_COL_PX;
    for (const col of visibleCoreCols) {
      const w = CORE_COL_WIDTH_PX[col.key] ?? 110;
      leftMap[col.key] = cursor;
      widthMap[col.key] = w;
      cursor += w;
    }
    const lastKey =
      visibleCoreCols.length > 0 ? visibleCoreCols[visibleCoreCols.length - 1].key : null;
    return {
      leftMap,
      widthMap,
      lastKey,
      totalWidth: cursor,
      totalPinnedCols: 2 + visibleCoreCols.length,
    };
  }, [visibleCoreCols]);

  // Floor-grouped rows in standard building order with sequential display serial numbers
  const floorGroups = useMemo(() => {
    const filteredFloors =
      floorFilter === 'ALL'
        ? presentFloors
        : presentFloors.includes(floorFilter)
        ? [floorFilter]
        : [];
    let displaySl = 0;
    return filteredFloors
      .map((floorName) => {
        const entries = rows
          .map((row, origIdx) => ({ row, origIdx }))
          .filter(({ row }) => (row.floor || 'Ground Floor') === floorName)
          .map((entry) => {
            displaySl += 1;
            return { ...entry, displaySl };
          });
        const theme = getFloorColorTheme(floorName);
        return { floorName, entries, theme };
      })
      .filter((g) => g.entries.length > 0);
  }, [rows, floorFilter, presentFloors]);

  const displayedRowEntries = useMemo(() => {
    return floorGroups.flatMap((g) => g.entries);
  }, [floorGroups]);

  const handleAddRowToFloor = (targetFloor: string) => {
    const newRow = createEmptyRow(targetFloor);
    setRows((prev) => [...prev, newRow]);
    onNotify?.(`Added room to ${targetFloor}`);
  };

  const handleAddRow = () => {
    const targetFloor = floorFilter !== 'ALL' ? floorFilter : defaultFloor;
    handleAddRowToFloor(targetFloor);
  };

  const handleApplyFloorToSelected = (targetFloor: string) => {
    if (!targetFloor || selectedIds.size === 0) return;
    const count = selectedIds.size;
    setRows((prev) =>
      prev.map((r) => (selectedIds.has(r.id) ? { ...r, floor: targetFloor } : r))
    );
    onNotify?.(`Assigned "${targetFloor}" to ${count} selected ${count === 1 ? 'row' : 'rows'}.`);
  };

  const handleSubmit = () => {
    try {
      localStorage.setItem(STORAGE_KEY_INVENTORY, JSON.stringify(rows));
    } catch (e) {
      console.error('Failed to persist inventory on submit:', e);
    }
    if (onSubmitInventory) {
      onSubmitInventory();
    } else {
      onProceedToNext();
    }
  };

  const toggleRowSelection = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allSelected = rows.length > 0 && selectedIds.size === rows.length;
  const toggleSelectAll = () => {
    if (allSelected) setSelectedIds(new Set());
    else setSelectedIds(new Set(rows.map((r) => r.id)));
  };

  const handleDeleteSelected = () => {
    if (selectedIds.size === 0) return;
    const count = selectedIds.size;
    setRows((prev) => prev.filter((r) => !selectedIds.has(r.id)));
    setSelectedIds(new Set());
    onNotify?.(`Deleted ${count} selected ${count === 1 ? 'row' : 'rows'}. Serial numbers updated.`);
  };

  const handleCellChange = (rowId: string, key: string, value: string) => {
    const SQFT_PER_SQMT = 10.7639104;
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        let nextRow: InventoryRow = setRowCellValue(row, key, value);

        if (key === 'sqmt') {
          if (value.trim() === '') {
            nextRow.sqft = '';
          } else {
            const parsed = parseFloat(value);
            if (!isNaN(parsed) && parsed >= 0) {
              nextRow.sqft = Number((parsed * SQFT_PER_SQMT).toFixed(2)).toString();
            }
          }
        } else if (key === 'sqft') {
          if (value.trim() === '') {
            nextRow.sqmt = '';
          } else {
            const parsed = parseFloat(value);
            if (!isNaN(parsed) && parsed >= 0) {
              nextRow.sqmt = Number((parsed / SQFT_PER_SQMT).toFixed(2)).toString();
            }
          }
        }

        if (lightKeySet.has(key)) {
          nextRow.luxAutoSynced = false;
        }

        if (key === 'room' && !row.ventType) {
          const inferredVent = inferVentTypeFromRoom(value, row.luxCategoryId);
          if (inferredVent === 'toilet') {
            nextRow.acRequired = 'no';
          }
        }

        if (key === 'sqmt' || key === 'sqft' || key === 'targetLux') {
          nextRow = applyLuxLightsToRow(nextRow, luxSettings, undefined, schema);
        }

        if (autoSyncHvac && !MANUAL_ONLY_FIELDS.has(key) && schema.byKey[key]?.group !== 'fan' && schema.byKey[key]?.group !== 'ac') {
          nextRow = applyHvacSyncToRow(nextRow, hvacSettings);
        }
        return nextRow;
      })
    );
  };

  const handlePatchRow = (
    rowId: string,
    patch: Partial<InventoryRow>,
    skipAutoSync?: boolean
  ) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        const nextRow: InventoryRow = { ...row, ...patch };
        return autoSyncHvac && !skipAutoSync
          ? applyHvacSyncToRow(nextRow, hvacSettings)
          : nextRow;
      })
    );
  };

  const handlePowerSourceChange = (
    rowId: string,
    colKey: RawEmergencyColumnKey,
    mode: PowerSourceType
  ) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        return {
          ...row,
          powerSources: {
            ...(row.powerSources || {}),
            [colKey]: mode,
          },
        };
      })
    );
  };

  const handleColumnPowerSourceAll = (
    colKey: RawEmergencyColumnKey,
    colLabel: string,
    mode: PowerSourceType
  ) => {
    setRows((prev) =>
      prev.map((row) => ({
        ...row,
        powerSources: {
          ...(row.powerSources || {}),
          [colKey]: mode,
        },
      }))
    );
    onNotify?.(
      `Set ${colLabel} supply to ${mode === 'emergency' ? 'Emergency' : 'Raw'} for all ${rows.length} rooms.`
    );
  };

  const handleLuxCategoryChange = (rowId: string, categoryId: string) => {
    const resolvedId = resolveLuxReferenceId(categoryId);
    const ref = getLuxReferenceById(resolvedId);
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== rowId) return row;
        const inferredVent = inferVentTypeFromRoom(row.room, resolvedId);
        const defaultAc = inferDefaultAcRequired(row.room, resolvedId);
        const inferredExposure = inferDefaultExposureType(resolvedId);

        let nextRow: InventoryRow = {
          ...row,
          luxCategoryId: ref ? ref.id : '',
          targetLux: ref ? String(ref.recommendedLux) : '',
          ventType: inferredVent,
          acRequired: defaultAc ? 'yes' : 'no',
          exposureType: inferredExposure,
        };

        nextRow = applyLuxLightsToRow(nextRow, luxSettings, undefined, schema);
        return autoSyncHvac ? applyHvacSyncToRow(nextRow, hvacSettings) : nextRow;
      })
    );
  };

  const handleUpdateLuxSettings = (nextSettings: LuxCalculationSettings) => {
    setLuxSettings(nextSettings);
    if (nextSettings.autoFillLightsFromLux) {
      setRows((prev) =>
        prev.map((r) => {
          const withLights = applyLuxLightsToRow(r, nextSettings, undefined, schema);
          return autoSyncHvac ? applyHvacSyncToRow(withLights, hvacSettings) : withLights;
        })
      );
    }
  };

  const handleSyncAllLuxLights = () => {
    setRows((prev) =>
      prev.map((r) => {
        const withLights = applyLuxLightsToRow(r, luxSettings, { force: true }, schema);
        return autoSyncHvac ? applyHvacSyncToRow(withLights, hvacSettings) : withLights;
      })
    );
    onNotify?.(
      `Synced ${schema.lightRange} fixture quantities & building load from IS:3646 Lux targets.`
    );
  };

  const handleUpdateHvacSettings = (nextSettings: HvacDesignSettings) => {
    setHvacSettings(nextSettings);
    if (autoSyncHvac) {
      setRows((prev) => prev.map((r) => applyHvacSyncToRow(r, nextSettings)));
    }
  };

  const handleSyncAllHvacToInventory = () => {
    setRows((prev) => prev.map((r) => applyHvacSyncToRow(r, hvacSettings)));
    onNotify?.(
      `Updated Fan Load (${schema.fanRange}) & AC (${schema.acRange}) for all rooms.`
    );
  };

  const handleSyncSingleHvacRow = (rowId: string) => {
    setRows((prev) =>
      prev.map((r) => (r.id === rowId ? applyHvacSyncToRow(r, hvacSettings) : r))
    );
    onNotify?.(`Updated Fan Load (${schema.fanRange}) & AC (${schema.acRange}) for selected room.`);
  };

  const handleDragStart = (index: number, e: React.DragEvent<HTMLElement>) => {
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(index));
    const tr = e.currentTarget.closest('tr');
    if (tr && e.dataTransfer.setDragImage) {
      e.dataTransfer.setDragImage(tr, 24, 18);
    }
  };

  const handleDragOver = (index: number, e: React.DragEvent<HTMLTableRowElement>) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverIndex !== index) setDragOverIndex(index);
  };

  const handleDrop = (dropIndex: number, e: React.DragEvent<HTMLTableRowElement>) => {
    e.preventDefault();
    const fromIndex =
      draggedIndex !== null ? draggedIndex : parseInt(e.dataTransfer.getData('text/plain'), 10);
    if (!isNaN(fromIndex) && fromIndex !== dropIndex && fromIndex >= 0 && fromIndex < rows.length) {
      const fromFloor = rows[fromIndex]?.floor || 'Ground Floor';
      const toFloor = rows[dropIndex]?.floor || 'Ground Floor';
      if (fromFloor !== toFloor) {
        onNotify?.(`Reorder within "${fromFloor}", or change the Floor No. dropdown to move between floors.`);
      } else {
        setRows((prev) => {
          const updated = [...prev];
          const [moved] = updated.splice(fromIndex, 1);
          updated.splice(dropIndex, 0, moved);
          return updated;
        });
        onNotify?.(`Reordered room inside ${fromFloor}`);
      }
    }
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  const handleDragEnd = () => {
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  const moveRow = (index: number, direction: -1 | 1) => {
    const floorName = rows[index]?.floor || 'Ground Floor';
    const sameFloorIndices = rows
      .map((r, i) => ({ i, f: r.floor || 'Ground Floor' }))
      .filter((x) => x.f === floorName)
      .map((x) => x.i);
    const pos = sameFloorIndices.indexOf(index);
    const targetPos = pos + direction;
    if (pos === -1 || targetPos < 0 || targetPos >= sameFloorIndices.length) return;
    const swapIndex = sameFloorIndices[targetPos];
    setRows((prev) => {
      const updated = [...prev];
      const temp = updated[index];
      updated[index] = updated[swapIndex];
      updated[swapIndex] = temp;
      return updated;
    });
  };

  const handleResetRows = () => {
    if (window.confirm('Clear all entries and reset the inventory table to 3 blank rows?')) {
      setRows([
        createEmptyRow(defaultFloor),
        createEmptyRow(defaultFloor),
        createEmptyRow(defaultFloor),
      ]);
      setSelectedIds(new Set());
      setFloorFilter('ALL');
      onNotify?.('Inventory table reset.');
    }
  };

  const rowLuxCalcs = useMemo(
    () => rows.map((row) => computeRowLux(row, luxSettings, schema)),
    [rows, luxSettings, schema]
  );

  const rowHvacCalcs = useMemo(
    () => rows.map((row) => computeRowHvac(row, hvacSettings, schema)),
    [rows, hvacSettings, schema]
  );

  const columnTotals = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const col of schema.allCols) {
      if (col.isComputed || col.type !== 'number' || col.key === 'slNo') continue;
      totals[col.key] = rows.reduce((sum, row) => {
        const val = parseFloat(getRowCellValue(row, col.key));
        return sum + (isNaN(val) ? 0 : val);
      }, 0);
    }
    return totals;
  }, [rows, schema]);

  const rawEmergencyTotals = useMemo(() => {
    const breakdown: Record<
      string,
      { raw: number; emergency: number; rawRooms: number; emergencyRooms: number }
    > = {};
    for (const col of schema.powerToggleCols) {
      breakdown[col.key] = { raw: 0, emergency: 0, rawRooms: 0, emergencyRooms: 0 };
    }
    for (const row of rows) {
      for (const col of schema.powerToggleCols) {
        const mode = getRowPowerSource(row, col.key, col);
        const val = parseFloat(getRowCellValue(row, col.key));
        const numeric = isNaN(val) ? 0 : val;
        if (mode === 'emergency') {
          breakdown[col.key].emergency += numeric;
          breakdown[col.key].emergencyRooms += 1;
        } else {
          breakdown[col.key].raw += numeric;
          breakdown[col.key].rawRooms += 1;
        }
      }
    }
    return breakdown;
  }, [rows, schema]);

  const tonnageSplit = useMemo(() => {
    let raw = 0;
    let emergency = 0;
    const acQtyCol = schema.byKey.noOfAc;
    for (const row of rows) {
      const trVal = parseFloat(row.tonnage || '');
      const numericTr = isNaN(trVal) ? 0 : trVal;
      if (getRowPowerSource(row, 'noOfAc', acQtyCol) === 'emergency') {
        emergency += numericTr;
      } else {
        raw += numericTr;
      }
    }
    return { raw, emergency };
  }, [rows, schema]);

  const luxTotals = useMemo(() => {
    return rowLuxCalcs.reduce(
      (acc, c) => ({
        totalAreaSqm: acc.totalAreaSqm + c.areaSqm,
        totalRequiredDesignLumens: acc.totalRequiredDesignLumens + c.requiredDesignLumens,
        totalInstalledLumens: acc.totalInstalledLumens + c.installedLumens,
      }),
      { totalAreaSqm: 0, totalRequiredDesignLumens: 0, totalInstalledLumens: 0 }
    );
  }, [rowLuxCalcs]);

  const totalEmergencyPts = useMemo(() => {
    return schema.powerToggleCols.reduce(
      (sum, c) => sum + (rawEmergencyTotals[c.key]?.emergency || 0),
      0
    );
  }, [schema, rawEmergencyTotals]);

  // Dynamic two-tier grouped Excel Export (.xlsx)
  const handleExportExcel = async () => {
    const XLSX = await import('xlsx');
    const activeByGroup: Record<InventoryColumnGroup, InventoryColumn[]> = {
      core: exportVisibleOnly ? visibleCoreCols : schema.coreCols,
      lux: exportVisibleOnly ? visibleLuxCols : schema.luxCols,
      hvac: exportVisibleOnly ? visibleHvacCols : schema.hvacCols,
      light: exportVisibleOnly ? visibleLightCols : schema.lightCols,
      fan: exportVisibleOnly ? visibleFanCols : schema.fanCols,
      socket: exportVisibleOnly ? visibleSocketCols : schema.socketCols,
      ac: exportVisibleOnly ? visibleAcCols : schema.acCols,
    };

    const flatCols = GROUP_ORDER.flatMap((g) => activeByGroup[g]);
    const groupRow: string[] = [];
    for (const g of GROUP_ORDER) {
      const cols = activeByGroup[g];
      if (cols.length === 0) continue;
      groupRow.push(GROUP_DISPLAY_LABEL[g], ...Array(Math.max(0, cols.length - 1)).fill(''));
    }

    const headerIdsRow = flatCols.map((c) => c.badgeId);
    const headersRow = flatCols.map((c) => {
      const spec = getColumnSpecSubLabel(c);
      return c.isCustom && spec ? `${c.label} (${spec})` : c.label;
    });

    const getCellExportVal = (
      row: InventoryRow,
      idx: number,
      col: InventoryColumn
    ): string | number => {
      const calc = rowLuxCalcs[idx];
      const hCalc = rowHvacCalcs[idx];
      if (col.key === 'slNo') return idx + 1;
      if (col.key === 'floor') return row.floor || 'Ground Floor';
      if (col.key === 'lux_category') return calc.luxRefLabel;
      if (col.key === 'target_lux') return calc.targetLux || '';
      if (col.key === 'req_lumens') {
        return calc.requiredDesignLumens > 0 ? Math.round(calc.requiredDesignLumens) : '';
      }
      if (col.key === 'installed_lux') {
        return calc.installedLumens > 0
          ? `${Math.round(calc.installedLumens)} lm (${Math.round(calc.achievedLux)} lx)`
          : 0;
      }
      if (col.key === 'lux_status') {
        return calc.areaSqm <= 0 || calc.targetLux <= 0
          ? 'Enter Area & Lux Category'
          : calc.luxGap >= 0
          ? `OK (+${Math.round(calc.luxGap)} lx)`
          : `Deficit ${Math.round(calc.luxGap)} lx (Need +${Math.round(calc.lumenGap).toLocaleString()} lm)`;
      }
      if (col.key === 'ac_required') return hCalc.acEnabled ? 'Yes' : 'No';
      if (col.key === 'cfm_vent') {
        return hCalc.areaSqm > 0
          ? `${Math.round(hCalc.requiredCfm)} CFM (${
              hCalc.effectiveVentType === 'toilet'
                ? `Toilet ${hvacSettings.toiletAch} ACH`
                : hCalc.effectiveVentType === 'kitchen_lab'
                ? 'Kitchen/Lab'
                : 'General'
            })`
          : hCalc.effectiveVentType;
      }
      if (col.key === 'cooling_load') {
        return hCalc.acEnabled && hCalc.areaSqm > 0
          ? `${hCalc.calculatedTr.toFixed(2)} TR (${Math.round(hCalc.totalBtuHr).toLocaleString()} BTU/hr)`
          : hCalc.acEnabled
          ? 'Enter Area'
          : 'No AC';
      }
      const raw = getRowCellValue(row, col.key);
      if (col.type === 'number' && raw !== '') {
        const parsed = parseFloat(raw);
        return isNaN(parsed) ? raw : parsed;
      }
      return raw;
    };

    const bodyRows = rows.map((row, idx) =>
      flatCols.map((col) => getCellExportVal(row, idx, col))
    );

    const totalCfmSum = rowHvacCalcs.reduce((s, c) => s + c.requiredCfm, 0);
    const totalTrSum = rowHvacCalcs.reduce((s, c) => s + c.calculatedTr, 0);
    const totalAcRooms = rowHvacCalcs.filter((c) => c.acEnabled).length;

    const totalRow = flatCols.map((col): string | number => {
      if (col.key === 'slNo' || col.key === 'floor') return '';
      if (col.key === 'room') return 'TOTAL';
      if (col.key === 'lux_category') {
        return `UF=${luxSettings.utilizationFactor}, MF=${luxSettings.maintenanceFactor}`;
      }
      if (col.key === 'target_lux') return '';
      if (col.key === 'req_lumens') return Math.round(luxTotals.totalRequiredDesignLumens);
      if (col.key === 'installed_lux') return Math.round(luxTotals.totalInstalledLumens);
      if (col.key === 'lux_status') {
        return luxTotals.totalRequiredDesignLumens > 0
          ? `Gap: ${Math.round(
              luxTotals.totalInstalledLumens - luxTotals.totalRequiredDesignLumens
            ).toLocaleString()} lm`
          : '';
      }
      if (col.key === 'ac_required') return `${totalAcRooms}/${rows.length} AC`;
      if (col.key === 'cfm_vent') return `${Math.round(totalCfmSum).toLocaleString()} CFM`;
      if (col.key === 'cooling_load') return `${totalTrSum.toFixed(2)} TR`;
      const totalVal = columnTotals[col.key] || 0;
      return Number(totalVal.toFixed(2));
    });

    const mapPowerSplitCell = (col: InventoryColumn, mode: PowerSourceType): string | number => {
      if (col.key === 'slNo' || col.key === 'floor') return '';
      if (col.key === 'room') {
        return mode === 'raw'
          ? `RAW POWER TOTAL (${schema.rawEmgRangeLabel})`
          : `EMERGENCY POWER TOTAL (${schema.rawEmgRangeLabel})`;
      }
      if (powerToggleKeySet.has(col.key)) {
        return Number((rawEmergencyTotals[col.key]?.[mode] || 0).toFixed(2));
      }
      if (col.key === 'tonnage') {
        return Number(tonnageSplit[mode].toFixed(2));
      }
      return '';
    };

    const rawPowerTotalRow = flatCols.map((col) => mapPowerSplitCell(col, 'raw'));
    const emergencyPowerTotalRow = flatCols.map((col) => mapPowerSplitCell(col, 'emergency'));

    const sheetData = [
      [projectTitle],
      [
        `Generated on ${new Date().toLocaleDateString('en-IN')} | Light: ${schema.lightRange} | Fan: ${schema.fanRange} | Socket: ${schema.socketRange} | AC: ${schema.acRange} | ${flatCols.length} columns`,
      ],
      [],
      groupRow,
      headerIdsRow,
      headersRow,
      ...bodyRows,
      totalRow,
      rawPowerTotalRow,
      emergencyPowerTotalRow,
    ];

    const ws1 = XLSX.utils.aoa_to_sheet(sheetData);
    ws1['!cols'] = flatCols.map((col) => {
      if (col.key === 'slNo') return { wch: 8 };
      if (col.key === 'floor') return { wch: 16 };
      if (col.key === 'room') return { wch: 24 };
      if (col.key === 'lux_category') return { wch: 36 };
      if (col.key === 'installed_lux' || col.key === 'cooling_load' || col.key === 'cfm_vent') {
        return { wch: 26 };
      }
      if (col.key === 'lux_status') return { wch: 28 };
      if (col.key === 'req_lumens') return { wch: 20 };
      return { wch: 16 };
    });

    // Second sheet: IS 3646 Lux Reference Table
    const refData = [
      ['Recommended Service Illuminance Values (As per IS : 3646 Part 1 : 1992 & Part II)'],
      [],
      ['Building Group', 'Sl. No.', 'Classification of Building / Room', 'IS:3646 Lux', 'Default Target Lux'],
      ...IS_3646_LUX_REFERENCES.map((r) => [
        r.buildingGroup,
        r.slNo,
        r.label,
        r.luxDisplay,
        r.recommendedLux,
      ]),
    ];
    const ws2 = XLSX.utils.aoa_to_sheet(refData);
    ws2['!cols'] = [{ wch: 24 }, { wch: 10 }, { wch: 46 }, { wch: 18 }, { wch: 18 }];

    // Third sheet: Room-wise Cooling Load & CFM Chart + Reference Table
    const f1200 = schema.getBadge('ceilingFan1200', 'F1');
    const f1400 = schema.getBadge('ceilingFan1400', 'F2');
    const fWall = schema.getBadge('wallFan400', 'F3');
    const fEx225 = schema.getBadge('exhaustFan225', 'F4');
    const fEx300 = schema.getBadge('exhaustFan300', 'F5');
    const acQtyB = schema.acQtyBadge || 'AC1';
    const acTrB = schema.acTonnageBadge || 'AC2';

    const coolingSheetData = [
      ['Room-Wise Cooling Load, CFM & Toilet Ventilation Chart'],
      [
        `Default Ceiling Ht: ${hvacSettings.defaultHeightFt} ft | Room ACH: ${hvacSettings.generalAch} | Toilet ACH: ${hvacSettings.toiletAch} | Safety Margin: ${hvacSettings.safetyFactorPct}%`,
      ],
      [],
      [
        'Sl.no.',
        'Room',
        'Area (m²)',
        'Area (sq.ft)',
        'Vent Mode',
        'AC Required?',
        'Height (ft)',
        'People',
        'Required CFM',
        `${f1200} (1200mm)`,
        `${f1400} (1400mm)`,
        `${fWall} (Wall Fan)`,
        `${fEx225} (225mm Exh)`,
        `${fEx300} (300mm Exh)`,
        'Envelope BTU/hr',
        'Occupant BTU/hr',
        'Lighting BTU/hr',
        'Equipment BTU/hr',
        'Total BTU/hr',
        'Calculated TR',
        `${acQtyB} (No. of AC)`,
        `${acTrB} (Total Tonnage TR)`,
      ],
      ...rows.map((row, idx) => {
        const c = rowHvacCalcs[idx];
        return [
          idx + 1,
          row.room || `Room ${idx + 1}`,
          Number(c.areaSqm.toFixed(2)),
          Number(c.areaSqft.toFixed(1)),
          c.effectiveVentType,
          c.acEnabled ? 'Yes' : 'No',
          c.heightFt,
          c.effectiveOccupants,
          Math.round(c.requiredCfm),
          c.recH10,
          c.recH11,
          c.recH12,
          c.recH13,
          c.recH14,
          Math.round(c.envelopeBtu),
          Math.round(c.occupantBtu),
          Math.round(c.lightingBtu),
          Math.round(c.equipmentBtu),
          Math.round(c.totalBtuHr),
          Number(c.calculatedTr.toFixed(2)),
          c.recNoOfAc,
          c.recTonnage,
        ];
      }),
      [],
      ['Standard Area-Wise Cooling Load Reference Chart (10 ft Ceiling Height)'],
      ['Area (sq.ft)', 'Area (m²)', 'Standard BTU/hr', 'Mid-Floor TR', 'Top/Sunny TR', 'Dense/Conf TR', 'Suggested AC'],
      ...COOLING_LOAD_REFERENCE_CHART.map((r) => [
        r.areaSqft,
        r.areaSqm,
        r.normalBtu,
        r.normalTr,
        r.sunnyTr,
        r.denseTr,
        r.suggestedAc,
      ]),
    ];
    const ws3 = XLSX.utils.aoa_to_sheet(coolingSheetData);
    ws3['!cols'] = Array(22).fill({ wch: 15 });
    ws3['!cols'][0] = { wch: 8 };
    ws3['!cols'][1] = { wch: 22 };

    // Fourth sheet: Raw vs Emergency Supply Breakdown
    const rawEmgCols = schema.powerToggleCols;
    const hasTonnage = Boolean(schema.byKey.tonnage);
    const powerModeSheetData = [
      [`Room-Wise Raw vs Emergency Supply Schedule (${schema.rawEmgRangeLabel})`],
      [`Generated on ${new Date().toLocaleDateString('en-IN')}`],
      [],
      [
        'Sl.no.',
        'Room',
        ...rawEmgCols.flatMap((c) => [`${c.badgeId} ${c.label} (Qty)`, `${c.badgeId} Supply Mode`]),
        ...(hasTonnage
          ? [`${acTrB} Tonnage (TR)`, `${acTrB} AC Supply Mode (from ${acQtyB})`]
          : []),
      ],
      ...rows.map((row, idx) => {
        const trParsed = row.tonnage ? parseFloat(row.tonnage) : 0;
        const trVal = isNaN(trParsed) ? 0 : trParsed;
        const acMode =
          getRowPowerSource(row, 'noOfAc', schema.byKey.noOfAc) === 'emergency'
            ? 'EMERGENCY'
            : 'RAW';
        return [
          idx + 1,
          row.room || `Room ${idx + 1}`,
          ...rawEmgCols.flatMap((c) => {
            const rawVal = getRowCellValue(row, c.key);
            const parsed = rawVal !== '' ? parseFloat(rawVal) : 0;
            const qty = isNaN(parsed) ? 0 : parsed;
            const mode = getRowPowerSource(row, c.key, c) === 'emergency' ? 'EMERGENCY' : 'RAW';
            return [qty, mode];
          }),
          ...(hasTonnage ? [trVal, acMode] : []),
        ];
      }),
      [],
      [
        '',
        'RAW POWER TOTAL',
        ...rawEmgCols.flatMap((c) => [
          Number((rawEmergencyTotals[c.key]?.raw || 0).toFixed(2)),
          'RAW',
        ]),
        ...(hasTonnage ? [Number(tonnageSplit.raw.toFixed(2)), 'RAW'] : []),
      ],
      [
        '',
        'EMERGENCY SUPPLY TOTAL',
        ...rawEmgCols.flatMap((c) => [
          Number((rawEmergencyTotals[c.key]?.emergency || 0).toFixed(2)),
          'EMERGENCY',
        ]),
        ...(hasTonnage ? [Number(tonnageSplit.emergency.toFixed(2)), 'EMERGENCY'] : []),
      ],
    ];
    const ws4 = XLSX.utils.aoa_to_sheet(powerModeSheetData);
    ws4['!cols'] = [
      { wch: 8 },
      { wch: 24 },
      ...rawEmgCols.flatMap(() => [{ wch: 16 }, { wch: 16 }]),
      ...(hasTonnage ? [{ wch: 16 }, { wch: 24 }] : []),
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws1, 'Inventory Lux & HVAC');
    XLSX.utils.book_append_sheet(wb, ws2, 'IS 3646 Lux Reference');
    XLSX.utils.book_append_sheet(wb, ws3, 'Cooling Load & CFM Chart');
    XLSX.utils.book_append_sheet(wb, ws4, 'Raw vs Emergency');
    XLSX.writeFile(wb, `Site_Inventory_Lux_CoolingLoad_${Date.now()}.xlsx`);
    onNotify?.(
      `Exported ${flatCols.length} columns + Raw/Emergency & Cooling Load Charts to Excel.`
    );
  };

  // Render an individual load-group column header (with live ID, spec sub-label, Raw/Emg toggle & delete button)
  const renderLoadColumnHeader = (col: InventoryColumn) => {
    const hasPowerToggle = powerToggleKeySet.has(col.key);
    const emgRoomCount = hasPowerToggle ? rawEmergencyTotals[col.key]?.emergencyRooms || 0 : 0;
    const specSub = getColumnSpecSubLabel(col);

    return (
      <th
        key={col.id}
        id={col.id}
        data-header-id={col.badgeId}
        className={`group/col py-2 px-2 border-b border-r border-slate-300 dark:border-slate-800 align-top ${col.minWidth} ${GROUP_COL_SUB_BG[col.group]}`}
        title={`ID: ${col.badgeId} — ${col.label}${specSub ? ` (${specSub})` : ''}${
          col.pdfReferenceNote ? ` · ${col.pdfReferenceNote}` : ''
        }`}
      >
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-1">
            <span
              className={`inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded border font-mono text-[10px] font-bold tabular-nums ${GROUP_BADGE_STYLE[col.group]}`}
            >
              <Hash className="w-2.5 h-2.5" />
              {col.badgeId}
            </span>

            <button
              type="button"
              onClick={() => handleDeleteColumn(col)}
              className="p-0.5 rounded text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60 opacity-75 sm:opacity-0 sm:group-hover/col:opacity-100 focus:opacity-100 transition-all"
              title={`Delete ${col.badgeId} (${col.label})`}
              aria-label={`Delete column ${col.badgeId} ${col.label}`}
            >
              <X className="w-3 h-3" />
            </button>
          </div>

          <span className="font-semibold text-[11px] leading-tight text-slate-950 dark:text-white">
            {col.label}
          </span>

          {specSub && (
            <span className="text-[9px] font-mono text-slate-600 dark:text-slate-400 leading-tight">
              {specSub}
            </span>
          )}

          {hasPowerToggle && (
            <div className="inline-flex items-center self-start p-0.5 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700/90 mt-0.5">
              <button
                type="button"
                onClick={() =>
                  handleColumnPowerSourceAll(col.key as RawEmergencyColumnKey, col.label, 'raw')
                }
                className={`px-1.5 py-0.5 rounded text-[9px] font-semibold transition-colors ${
                  emgRoomCount === 0
                    ? 'bg-slate-700 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
                }`}
                title={`Set all rooms' ${col.label} to Raw supply`}
              >
                All Raw
              </button>
              <button
                type="button"
                onClick={() =>
                  handleColumnPowerSourceAll(
                    col.key as RawEmergencyColumnKey,
                    col.label,
                    'emergency'
                  )
                }
                className={`px-1.5 py-0.5 rounded text-[9px] font-semibold transition-colors ${
                  emgRoomCount === rows.length && rows.length > 0
                    ? 'bg-amber-600 text-white'
                    : 'text-amber-800 dark:text-amber-300/80 hover:text-amber-950 dark:hover:text-amber-200'
                }`}
                title={`Set all rooms' ${col.label} to Emergency supply`}
              >
                All Emergency
              </button>
            </div>
          )}
        </div>
      </th>
    );
  };

  // Render an empty-group placeholder header when all columns in a load group are deleted
  const renderEmptyGroupSubHeader = (group: InventoryLoadGroup) => (
    <th
      key={`empty-hdr-${group}`}
      className={`py-2 px-2.5 border-b border-r border-slate-300 dark:border-slate-800 align-middle min-w-[140px] text-center ${GROUP_COL_SUB_BG[group]}`}
    >
      <div className="flex flex-col items-center gap-1.5">
        <span className="text-[10px] italic text-slate-500 dark:text-slate-400">No columns</span>
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            onClick={() => setAddModalGroup(group)}
            className="px-1.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-semibold whitespace-nowrap"
          >
            + Add
          </button>
          <button
            type="button"
            onClick={handleRestoreDefaultsTrigger}
            className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 text-[10px] font-medium whitespace-nowrap"
          >
            Restore
          </button>
        </div>
      </div>
    </th>
  );

  // Render an individual load-group body cell
  const renderLoadBodyCell = (row: InventoryRow, idx: number, col: InventoryColumn) => {
    const hasPowerToggle = powerToggleKeySet.has(col.key);
    const acQtyCol = schema.byKey.noOfAc;
    const powerMode: PowerSourceType = hasPowerToggle
      ? getRowPowerSource(row, col.key, col)
      : col.key === 'tonnage'
      ? getRowPowerSource(row, 'noOfAc', acQtyCol)
      : 'raw';
    const isEmergency = hasPowerToggle && powerMode === 'emergency';

    return (
      <td
        key={col.id}
        headers={col.id}
        className={`p-1 border-r border-slate-200 dark:border-slate-800/80 align-top ${
          isEmergency ? 'bg-amber-50/70 dark:bg-amber-950/15' : ''
        }`}
      >
        <div className="flex flex-col gap-1">
          <input
            type="number"
            min="0"
            step="any"
            value={getRowCellValue(row, col.key)}
            onChange={(e) => handleCellChange(row.id, col.key, e.target.value)}
            placeholder="0"
            className={`w-full bg-white dark:bg-slate-950/70 hover:bg-slate-50 dark:hover:bg-slate-950 focus:bg-white dark:focus:bg-slate-950 border rounded px-2 py-1.5 text-xs placeholder-slate-400 dark:placeholder-slate-600 focus:outline-none transition-colors text-right font-mono tabular-nums ${
              isEmergency
                ? 'border-amber-400 dark:border-amber-500/50 focus:border-amber-600 dark:focus:border-amber-400 text-amber-800 dark:text-amber-200'
                : 'border-slate-300 dark:border-slate-800 focus:border-emerald-600 dark:focus:border-emerald-500 text-slate-900 dark:text-white'
            }`}
          />
          {hasPowerToggle && (
            <div
              className="flex items-center p-0.5 rounded bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 gap-0.5"
              role="group"
              aria-label={`${col.label} power supply mode for ${row.room || `Room ${idx + 1}`}`}
            >
              <button
                type="button"
                aria-pressed={!isEmergency}
                onClick={() =>
                  handlePowerSourceChange(row.id, col.key as RawEmergencyColumnKey, 'raw')
                }
                className={`px-2 py-0.5 rounded text-[10px] font-semibold transition-colors shrink-0 ${
                  !isEmergency
                    ? 'bg-slate-700 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
                title="Raw Power Supply"
              >
                Raw
              </button>
              <button
                type="button"
                aria-pressed={isEmergency}
                onClick={() =>
                  handlePowerSourceChange(row.id, col.key as RawEmergencyColumnKey, 'emergency')
                }
                className={`flex-1 px-1.5 py-0.5 rounded text-[10px] font-semibold transition-colors whitespace-nowrap ${
                  isEmergency
                    ? 'bg-amber-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-amber-700 dark:hover:text-amber-300'
                }`}
                title="Emergency / UPS / DG Supply"
              >
                Emergency
              </button>
            </div>
          )}
        </div>
      </td>
    );
  };

  // Render an individual load-group footer total cell
  const renderLoadFooterCell = (col: InventoryColumn) => {
    const total = columnTotals[col.key] || 0;
    const split = powerToggleKeySet.has(col.key)
      ? rawEmergencyTotals[col.key]
      : col.key === 'tonnage'
      ? tonnageSplit
      : null;
    const isTonnageCol = col.key === 'tonnage';
    const fmt = (n: number) =>
      isTonnageCol
        ? `${Number(n.toFixed(2))} TR`
        : Number.isInteger(n)
        ? n
        : Number(n.toFixed(2));
    return (
      <td
        key={col.id}
        className="py-2 px-2 border-r border-slate-300 dark:border-slate-800 text-right font-mono tabular-nums align-top"
      >
        <div className="font-bold text-emerald-700 dark:text-emerald-300 text-xs">{fmt(total)}</div>
        {split && (
          <div className="mt-0.5 space-y-0.5 text-[10px] leading-tight font-medium">
            <div className="text-slate-700 dark:text-slate-300">Raw: {fmt(split.raw)}</div>
            <div
              className={
                split.emergency > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-slate-500'
              }
            >
              Emg: {fmt(split.emergency)}
            </div>
          </div>
        )}
      </td>
    );
  };

  // Compute Lux group-header range text
  const luxRangeLabel = formatBadgeRange(schema.luxCols, '');
  const hvacRangeLabel = formatBadgeRange(schema.hvacCols, '');
  const hasSchemaCustomizations =
    schema.deletedBuiltInCount > 0 || persisted.customColumns.length > 0;

  return (
    <div className="space-y-2.5">
      {/* Compact Top Page Header & Consolidated Actions */}
      <div className="bg-white dark:bg-slate-900/95 border border-slate-300 dark:border-slate-800 rounded-xl px-3 py-2 shadow-xs dark:shadow-md space-y-1.5">
        {/* Row 1: Compact Title & Workflow / Export Buttons */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-500/30 shrink-0">
              <ClipboardList className="w-3 h-3" />
              Step 2 · Inventory
            </span>

            <input
              type="text"
              value={projectTitle}
              onChange={(e) => setProjectTitle(e.target.value)}
              className="text-sm font-bold text-slate-950 dark:text-white bg-transparent border-b border-transparent hover:border-slate-400 dark:hover:border-slate-700 focus:border-emerald-500 focus:outline-none px-1 py-0.5 min-w-[200px] flex-1 max-w-xl truncate"
              title="Click to edit inventory title"
            />

            <span className="hidden xl:inline text-[11px] text-slate-600 dark:text-slate-400 shrink-0 font-mono">
              L:{schema.lightCols.length} · F:{schema.fanCols.length} · S:{schema.socketCols.length}{' '}
              · AC:{schema.acCols.length}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              onClick={handleExportExcel}
              className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-[11px] font-medium border border-slate-300 dark:border-slate-700 transition-colors whitespace-nowrap shrink-0"
              title="Download Inventory, Lux & Cooling Load Chart as Excel (.xlsx)"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Export Excel</span>
            </button>

            <button
              onClick={handleResetRows}
              className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800/70 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white text-[11px] font-medium border border-slate-300 dark:border-slate-700/80 transition-colors whitespace-nowrap shrink-0"
              title="Reset inventory table rows"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>

            <button
              onClick={handleSubmit}
              className="flex items-center gap-1.5 px-3 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold border border-emerald-500 shadow-sm transition-all whitespace-nowrap shrink-0"
              title="Submit Inventory & Open Building Load Calculation (Wattage Table)"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Submit · Building Load</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Row 2: Table Action Buttons & Floor Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200 dark:border-slate-800/80">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={handleAddRow}
              className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold border border-emerald-500 dark:border-emerald-400/40 shadow-xs transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Row</span>
            </button>

            {onSyncFromFloorPlan && floorPlanRooms.length > 0 && (
              <button
                type="button"
                onClick={() => onSyncFromFloorPlan(floorPlanRooms, 'smart')}
                className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-50 hover:bg-blue-100 dark:bg-blue-600/20 dark:hover:bg-blue-600/30 text-blue-800 dark:text-blue-300 text-[11px] font-semibold border border-blue-300 dark:border-blue-500/40 transition-colors whitespace-nowrap shrink-0"
                title="Update Inventory room labels and calculated areas from the Floor Plan Tracer"
              >
                <Compass className="w-3.5 h-3.5" />
                <span>Sync Floor Plan ({floorPlanRooms.length})</span>
              </button>
            )}

            <button
              onClick={handleDeleteSelected}
              disabled={selectedIds.size === 0}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                selectedIds.size > 0
                  ? 'bg-rose-600 hover:bg-rose-500 text-white border-rose-500 dark:border-rose-400/40 shadow-xs'
                  : 'bg-slate-100 dark:bg-slate-800/60 text-slate-400 dark:text-slate-500 border-slate-200 dark:border-slate-800 cursor-not-allowed'
              }`}
              title={
                selectedIds.size > 0 ? 'Delete selected rows' : 'Select rows using checkboxes to delete'
              }
            >
              <Trash2 className="w-3 h-3" />
              <span>Delete{selectedIds.size > 0 ? ` (${selectedIds.size})` : ''}</span>
            </button>

            <span className="h-4 w-px bg-slate-300 dark:bg-slate-800 mx-0.5 hidden sm:inline-block" />

            <button
              onClick={() => setShowColumnSelector(!showColumnSelector)}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors whitespace-nowrap shrink-0 ${
                showColumnSelector
                  ? 'bg-emerald-50 dark:bg-emerald-600/20 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/40'
                  : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border-slate-300 dark:border-slate-700'
              }`}
              title="Show/hide columns, add columns in load groups, or restore defaults"
            >
              <Columns3 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
              <span>
                Columns ({visibleColumnIds.size}/{allSchemaColumnIds.length})
              </span>
            </button>

            {schema.deletedBuiltInCount > 0 && (
              <button
                type="button"
                onClick={handleRestoreDefaultsTrigger}
                className="flex items-center gap-1 px-2 py-1 rounded-md bg-amber-50 hover:bg-amber-100 dark:bg-amber-500/15 dark:hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 text-[11px] font-semibold border border-amber-300 dark:border-amber-500/40 transition-colors whitespace-nowrap shrink-0"
                title="Restore deleted default columns"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Restore ({schema.deletedBuiltInCount})</span>
              </button>
            )}

            <button
              onClick={() => setIsLuxRefModalOpen(true)}
              className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 dark:hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 text-[11px] font-semibold border border-amber-300 dark:border-amber-500/30 transition-colors whitespace-nowrap shrink-0"
              title="Open IS:3646 Recommended Service Illuminance Reference Chart"
            >
              <Sun className="w-3 h-3" />
              <span>IS:3646 Lux</span>
            </button>

            <button
              type="button"
              onClick={() => {
                document
                  .getElementById('cooling-load-chart-section')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
              className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-cyan-50 dark:bg-cyan-500/15 hover:bg-cyan-100 dark:hover:bg-cyan-500/25 text-cyan-800 dark:text-cyan-300 text-[11px] font-semibold border border-cyan-300 dark:border-cyan-500/30 transition-colors whitespace-nowrap shrink-0"
              title="Jump to Cooling Load Chart & CFM Sizing section"
            >
              <ThermometerSnowflake className="w-3 h-3" />
              <span>Cooling Chart</span>
            </button>

            <button
              onClick={() => setShowLuxSettings(!showLuxSettings)}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors whitespace-nowrap shrink-0 ${
                showLuxSettings
                  ? 'bg-slate-200 dark:bg-slate-700 text-slate-950 dark:text-white border-slate-400 dark:border-slate-600'
                  : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
              }`}
              title="Configure Utilization Factor, Maintenance Factor, and Fixture Lumens"
            >
              <SlidersHorizontal className="w-3 h-3 text-amber-600 dark:text-amber-400" />
              <span>Lux Factors</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 font-semibold">
                <Layers className="w-3 h-3" />
                Default:
              </span>
              <select
                value={defaultFloor}
                onChange={(e) => setDefaultFloor(e.target.value)}
                className="bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-emerald-500 rounded px-2 py-1 text-[11px] text-slate-950 dark:text-white focus:outline-none"
                title="Default floor assigned to newly added rows"
              >
                {FLOOR_OPTIONS.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-slate-600 dark:text-slate-400 font-medium">View:</span>
              <select
                value={floorFilter}
                onChange={(e) => setFloorFilter(e.target.value)}
                className="bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-cyan-500 rounded px-2 py-1 text-[11px] text-slate-950 dark:text-white focus:outline-none"
                title="Filter visible inventory rows by floor"
              >
                <option value="ALL">All Floors ({rows.length})</option>
                {presentFloors.map((f) => (
                  <option key={f} value={f}>
                    {f} ({rows.filter((r) => (r.floor || 'Ground Floor') === f).length})
                  </option>
                ))}
              </select>
              {floorFilter !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setFloorFilter('ALL')}
                  className="text-[11px] text-cyan-700 dark:text-cyan-300 hover:text-cyan-900 dark:hover:text-cyan-200 underline"
                >
                  All
                </button>
              )}
            </div>

            {selectedIds.size > 0 && (
              <div className="flex items-center gap-1.5">
                <span className="text-amber-700 dark:text-amber-300 font-medium">
                  Assign ({selectedIds.size}):
                </span>
                <select
                  defaultValue=""
                  onChange={(e) => {
                    if (e.target.value) {
                      handleApplyFloorToSelected(e.target.value);
                      e.target.value = '';
                    }
                  }}
                  className="bg-amber-50 dark:bg-amber-950/40 border border-amber-400 dark:border-amber-500/40 rounded px-2 py-1 text-[11px] text-amber-900 dark:text-amber-200 focus:outline-none"
                >
                  <option value="" disabled>
                    Select floor...
                  </option>
                  {FLOOR_OPTIONS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        {/* Inline Restore Defaults choice bar (avoids window.confirm) */}
        {showRestorePrompt && (
          <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-500/40 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-amber-950 dark:text-amber-200 font-medium">
              Restore all built-in default columns? You also have{' '}
              <strong>{persisted.customColumns.length}</strong> custom{' '}
              {persisted.customColumns.length === 1 ? 'column' : 'columns'}.
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleRestoreDefaultsConfirm(true)}
                className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold"
              >
                Keep Custom Columns
              </button>
              <button
                type="button"
                onClick={() => handleRestoreDefaultsConfirm(false)}
                className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-semibold"
              >
                Reset All Defaults
              </button>
              <button
                type="button"
                onClick={() => setShowRestorePrompt(false)}
                className="px-2 py-1 rounded bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 text-[11px] font-medium"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Collapsible Column Selection & Group Manager Panel */}
        {showColumnSelector && (
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/90 border border-emerald-300 dark:border-emerald-500/30 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
              <div className="flex items-center gap-2">
                <Columns3 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span className="font-semibold text-slate-950 dark:text-white">
                  Columns &amp; Load Groups ({visibleColumnIds.size} of {allSchemaColumnIds.length}{' '}
                  visible)
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => applyColumnPreset(allSchemaColumnIds, 'All Columns')}
                  className="px-2.5 py-1 rounded bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-500/30 text-[11px] font-medium"
                >
                  Select All ({allSchemaColumnIds.length})
                </button>
                <button
                  type="button"
                  onClick={() =>
                    applyColumnPreset(
                      [
                        ...schema.coreCols.map((c) => c.id),
                        ...schema.hvacCols.map((c) => c.id),
                        ...schema.fanCols.map((c) => c.id),
                        ...schema.acCols.map((c) => c.id),
                      ],
                      'HVAC, Fan & AC'
                    )
                  }
                  className="px-2.5 py-1 rounded bg-cyan-50 dark:bg-cyan-500/15 hover:bg-cyan-100 dark:hover:bg-cyan-500/25 text-cyan-800 dark:text-cyan-300 border border-cyan-300 dark:border-cyan-500/30 text-[11px] font-medium"
                >
                  HVAC, Fan &amp; AC
                </button>
                <button
                  type="button"
                  onClick={() =>
                    applyColumnPreset(
                      [...schema.coreCols.map((c) => c.id), ...schema.luxCols.map((c) => c.id)],
                      'Area & Lux Only'
                    )
                  }
                  className="px-2.5 py-1 rounded bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 dark:hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-500/30 text-[11px] font-medium"
                >
                  Area &amp; Lux Only
                </button>
                <button
                  type="button"
                  onClick={() =>
                    applyColumnPreset(
                      [
                        ...schema.coreCols.map((c) => c.id),
                        ...schema.luxCols.map((c) => c.id),
                        ...schema.lightCols.map((c) => c.id),
                      ],
                      'Light Load & Lux'
                    )
                  }
                  className="px-2.5 py-1 rounded bg-white dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 text-[11px] font-medium"
                >
                  Light Load &amp; Lux
                </button>
                <button
                  type="button"
                  onClick={() =>
                    applyColumnPreset(
                      [
                        ...schema.coreCols.map((c) => c.id),
                        ...schema.loadCols.map((c) => c.id),
                      ],
                      'All Load Groups'
                    )
                  }
                  className="px-2.5 py-1 rounded bg-white dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 text-[11px] font-medium"
                >
                  Load Groups Only
                </button>
                {hasSchemaCustomizations && (
                  <button
                    type="button"
                    onClick={handleRestoreDefaultsTrigger}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-100 hover:bg-amber-200 dark:bg-amber-500/20 dark:hover:bg-amber-500/30 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-500/40 text-[11px] font-semibold"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Restore Defaults
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
              {GROUP_ORDER.map((group) => {
                const groupCols = schema.getGroupCols(group);
                const checkedCount = groupCols.filter((c) => visibleColumnIds.has(c.id)).length;
                const isLoadGroup =
                  group === 'light' || group === 'fan' || group === 'socket' || group === 'ac';
                return (
                  <div
                    key={group}
                    className="bg-white dark:bg-slate-900/80 border border-slate-300 dark:border-slate-800 rounded-lg p-2.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-1 border-b border-slate-200 dark:border-slate-800/80 pb-1.5">
                      <span className="font-semibold text-[11px] uppercase tracking-wider text-slate-700 dark:text-slate-300 truncate">
                        {GROUP_DISPLAY_LABEL[group]}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isLoadGroup && (
                          <button
                            type="button"
                            onClick={() => setAddModalGroup(group)}
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-semibold"
                            title={`Add column to ${GROUP_DISPLAY_LABEL[group]}`}
                          >
                            <Plus className="w-2.5 h-2.5" />
                            Add
                          </button>
                        )}
                        {groupCols.length > 0 && (
                          <button
                            type="button"
                            onClick={() => toggleColumnGroup(group)}
                            className="text-[10px] text-emerald-700 dark:text-emerald-400 hover:text-emerald-900 dark:hover:text-emerald-300 font-medium"
                          >
                            {checkedCount === groupCols.length ? 'Hide' : 'All'} ({checkedCount}/
                            {groupCols.length})
                          </button>
                        )}
                      </div>
                    </div>

                    {groupCols.length === 0 ? (
                      <div className="py-2 text-center text-[11px] text-slate-500 dark:text-slate-400 space-y-1.5">
                        <p className="italic">All columns removed</p>
                        <button
                          type="button"
                          onClick={handleRestoreDefaultsTrigger}
                          className="text-[10px] text-amber-700 dark:text-amber-300 underline font-medium"
                        >
                          Restore Defaults
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-1.5">
                        {groupCols.map((col) => {
                          const isChecked = visibleColumnIds.has(col.id);
                          const spec = getColumnSpecSubLabel(col);
                          return (
                            <div
                              key={col.id}
                              className={`flex items-center justify-between gap-1.5 px-2 py-1 rounded border text-[11px] transition-colors ${
                                isChecked
                                  ? 'bg-slate-50 dark:bg-slate-950/90 border-slate-300 dark:border-slate-700 text-slate-950 dark:text-white'
                                  : 'bg-transparent dark:bg-slate-950/30 border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-300'
                              }`}
                            >
                              <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => toggleColumnVisibility(col.id)}
                                  className="rounded border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-500 focus:ring-emerald-500/40 shrink-0"
                                />
                                <span
                                  className={`font-mono text-[10px] px-1 rounded border shrink-0 tabular-nums ${GROUP_BADGE_STYLE[col.group]}`}
                                >
                                  {col.badgeId}
                                </span>
                                <span
                                  className="truncate"
                                  title={spec ? `${col.label} (${spec})` : col.label}
                                >
                                  {col.label}
                                </span>
                              </label>
                              {isLoadGroup && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteColumn(col)}
                                  className="p-0.5 rounded text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 shrink-0"
                                  title={`Delete ${col.badgeId} (${col.label})`}
                                  aria-label={`Delete ${col.label}`}
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200 dark:border-slate-800/80 text-[11px] text-slate-600 dark:text-slate-400">
              <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={exportVisibleOnly}
                  onChange={(e) => setExportVisibleOnly(e.target.checked)}
                  className="rounded border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-500 focus:ring-emerald-500/40"
                />
                <span>Excel export includes only selected columns</span>
              </label>
              <span>
                Deleting a built-in column keeps saved room values safely in case you restore it.
              </span>
            </div>
          </div>
        )}

        {/* Collapsible Lux Design Parameters (UF, MF, Dynamic Light Fixtures) */}
        {showLuxSettings && (
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/90 border border-amber-300 dark:border-amber-500/30 space-y-3 text-xs animate-in fade-in duration-150">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
              <span className="font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                <Sun className="w-3.5 h-3.5" />
                Lumen Method Parameters: Required Lumens = (Target Lux × Area m²) ÷ (UF × MF)
              </span>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={luxSettings.autoFillLightsFromLux}
                    onChange={(e) =>
                      handleUpdateLuxSettings({
                        ...luxSettings,
                        autoFillLightsFromLux: e.target.checked,
                      })
                    }
                    className="rounded border-slate-400 dark:border-slate-600 bg-white dark:bg-slate-900 text-amber-600 dark:text-amber-500"
                  />
                  <span>Auto-fill fixture qty from Lux</span>
                </label>
                <div className="inline-flex items-center gap-1.5">
                  <span className="text-[11px] text-slate-600 dark:text-slate-400">
                    Default Fixture:
                  </span>
                  <select
                    value={
                      lightingFixtureOptions.some((o) => o.key === luxSettings.preferredFixtureKey)
                        ? luxSettings.preferredFixtureKey
                        : lightingFixtureOptions[0]?.key || ''
                    }
                    onChange={(e) =>
                      handleUpdateLuxSettings({
                        ...luxSettings,
                        preferredFixtureKey: e.target.value as LightingFixtureKey,
                      })
                    }
                    className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 text-[11px] text-slate-950 dark:text-white"
                  >
                    {lightingFixtureOptions.map((opt) => (
                      <option key={opt.key} value={opt.key}>
                        #{opt.badgeId} {opt.label} ({getFixtureLumens(opt.key, luxSettings, schema).toLocaleString()} lm)
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={handleSyncAllLuxLights}
                  className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-semibold whitespace-nowrap shrink-0"
                >
                  Sync All Lights to Lux
                </button>
                <button
                  type="button"
                  onClick={() => handleUpdateLuxSettings(DEFAULT_LUX_SETTINGS)}
                  className="text-[11px] text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white underline whitespace-nowrap shrink-0"
                >
                  Reset Defaults
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
              <div>
                <label className="block text-[10px] text-slate-600 dark:text-slate-400 mb-1">
                  Utilization Factor (UF)
                </label>
                <input
                  type="number"
                  step="0.05"
                  min="0.1"
                  max="1"
                  value={luxSettings.utilizationFactor}
                  onChange={(e) =>
                    handleUpdateLuxSettings({
                      ...luxSettings,
                      utilizationFactor: parseFloat(e.target.value) || 0.8,
                    })
                  }
                  className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 font-mono text-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-600 dark:text-slate-400 mb-1">
                  Maintenance Factor (MF)
                </label>
                <input
                  type="number"
                  step="0.05"
                  min="0.1"
                  max="1"
                  value={luxSettings.maintenanceFactor}
                  onChange={(e) =>
                    handleUpdateLuxSettings({
                      ...luxSettings,
                      maintenanceFactor: parseFloat(e.target.value) || 0.8,
                    })
                  }
                  className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 font-mono text-slate-950 dark:text-white"
                />
              </div>
              {schema.byKey.tube20w && (
                <div>
                  <label className="block text-[10px] text-slate-600 dark:text-slate-400 mb-1">
                    {schema.getBadge('tube20w')} 20W Tube (lm)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={luxSettings.lumenPer20wTube}
                    onChange={(e) =>
                      handleUpdateLuxSettings({
                        ...luxSettings,
                        lumenPer20wTube: parseFloat(e.target.value) || 0,
                      })
                    }
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 font-mono text-slate-950 dark:text-white"
                  />
                </div>
              )}
              {schema.byKey.tube40w && (
                <div>
                  <label className="block text-[10px] text-slate-600 dark:text-slate-400 mb-1">
                    {schema.getBadge('tube40w')} 40W Tube (lm)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={luxSettings.lumenPer40wTube}
                    onChange={(e) =>
                      handleUpdateLuxSettings({
                        ...luxSettings,
                        lumenPer40wTube: parseFloat(e.target.value) || 0,
                      })
                    }
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 font-mono text-slate-950 dark:text-white"
                  />
                </div>
              )}
              {schema.byKey.surfaceLight36w && (
                <div>
                  <label className="block text-[10px] text-slate-600 dark:text-slate-400 mb-1">
                    {schema.getBadge('surfaceLight36w')} 36W Surface (lm)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={luxSettings.lumenPer36wSurface}
                    onChange={(e) =>
                      handleUpdateLuxSettings({
                        ...luxSettings,
                        lumenPer36wSurface: parseFloat(e.target.value) || 0,
                      })
                    }
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 font-mono text-slate-950 dark:text-white"
                  />
                </div>
              )}
              {schema.byKey.recessLight20w && (
                <div>
                  <label className="block text-[10px] text-slate-600 dark:text-slate-400 mb-1">
                    {schema.getBadge('recessLight20w')} 20W Recess (lm)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={luxSettings.lumenPer20wRecess}
                    onChange={(e) =>
                      handleUpdateLuxSettings({
                        ...luxSettings,
                        lumenPer20wRecess: parseFloat(e.target.value) || 0,
                      })
                    }
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 font-mono text-slate-950 dark:text-white"
                  />
                </div>
              )}
              {schema.byKey.recessLight36w && (
                <div>
                  <label className="block text-[10px] text-slate-600 dark:text-slate-400 mb-1">
                    {schema.getBadge('recessLight36w')} 36W Recess (lm)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={luxSettings.lumenPer36wRecess}
                    onChange={(e) =>
                      handleUpdateLuxSettings({
                        ...luxSettings,
                        lumenPer36wRecess: parseFloat(e.target.value) || 0,
                      })
                    }
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 font-mono text-slate-950 dark:text-white"
                  />
                </div>
              )}
              {schema.byKey.bulbPoint20w && (
                <div>
                  <label className="block text-[10px] text-slate-600 dark:text-slate-400 mb-1">
                    {schema.getBadge('bulbPoint20w')} 20W Bulb (lm)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={luxSettings.lumenPer20wBulb}
                    onChange={(e) =>
                      handleUpdateLuxSettings({
                        ...luxSettings,
                        lumenPer20wBulb: parseFloat(e.target.value) || 0,
                      })
                    }
                    className="w-full bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-2 py-1 font-mono text-slate-950 dark:text-white"
                  />
                </div>
              )}
              {schema.lightCols
                .filter((c) => c.isCustom)
                .map((col) => (
                  <div key={col.key}>
                    <label className="block text-[10px] text-slate-600 dark:text-slate-400 mb-1 truncate">
                      {col.badgeId} {col.label} (lm)
                    </label>
                    <div className="px-2 py-1 rounded bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-500/30 font-mono text-amber-800 dark:text-amber-300 tabular-nums">
                      {getEffectiveColumnLumens(col).toLocaleString()}
                    </div>
                  </div>
                ))}
            </div>
          </div>
        )}

        {/* Compact Status & Summary strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200 dark:border-slate-800/70 text-[11px] text-slate-600 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
            <span>
              Rows: <strong className="text-slate-950 dark:text-white font-mono">{rows.length}</strong>
            </span>
            <span>
              Selected:{' '}
              <strong className="text-rose-700 dark:text-rose-400 font-mono">
                {selectedIds.size}
              </strong>
            </span>
            <span>
              Area:{' '}
              <strong className="text-emerald-700 dark:text-emerald-300 font-mono">
                {luxTotals.totalAreaSqm.toFixed(2)} m²
              </strong>
            </span>
            <span>
              Req. Lumens:{' '}
              <strong className="text-amber-700 dark:text-amber-300 font-mono">
                {Math.round(luxTotals.totalRequiredDesignLumens).toLocaleString()} lm
              </strong>
            </span>
            <span>
              Installed:{' '}
              <strong className="text-cyan-700 dark:text-cyan-300 font-mono">
                {Math.round(luxTotals.totalInstalledLumens).toLocaleString()} lm
              </strong>
            </span>
            {schema.powerToggleCols.length > 0 && (
              <span>
                {schema.rawEmgRangeLabel} Emg:{' '}
                <strong className="text-amber-700 dark:text-amber-300 font-mono tabular-nums">
                  {totalEmergencyPts} pts
                </strong>
              </span>
            )}
            {schema.byKey.tonnage && (
              <span>
                AC:{' '}
                <strong className="text-slate-800 dark:text-slate-200 font-mono tabular-nums">
                  Raw {tonnageSplit.raw.toFixed(1)} TR
                </strong>{' '}
                ·{' '}
                <strong className="text-amber-700 dark:text-amber-300 font-mono tabular-nums">
                  Emg {tonnageSplit.emergency.toFixed(1)} TR
                </strong>
              </span>
            )}
          </div>
          <span className="text-[11px] text-slate-500 hidden md:flex items-center gap-1">
            <GripVertical className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
            Drag or ↑↓ to reorder Sl.no.
          </span>
        </div>
      </div>

      {/* Scrollable Two-Tier Grouped Inventory Data Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl shadow-xs dark:shadow-md overflow-hidden">
        <div className="overflow-x-auto max-h-[calc(100vh-245px)] min-h-[380px] overflow-y-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-100 dark:bg-slate-950 text-slate-800 dark:text-slate-200 sticky top-0 z-20 shadow-xs">
              {/* Row 1: Group Banner Headers */}
              <tr>
                <th
                  id="inv_hdr_select"
                  rowSpan={2}
                  style={{ left: 0, width: SEL_COL_PX, minWidth: SEL_COL_PX, maxWidth: SEL_COL_PX }}
                  className="py-2.5 px-1.5 border-b border-r border-slate-300 dark:border-slate-800 text-center bg-slate-100 dark:bg-slate-950 sticky z-40"
                  title="Select rows to delete"
                >
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    className="text-slate-700 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-400 inline-flex items-center justify-center p-0.5"
                    title={allSelected ? 'Deselect all rows' : 'Select all rows'}
                  >
                    {allSelected ? (
                      <CheckSquare className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Square className="w-4 h-4" />
                    )}
                  </button>
                  <span className="block text-[9px] font-mono text-slate-500 mt-0.5">SEL</span>
                </th>

                <th
                  id="inv_hdr_reorder"
                  rowSpan={2}
                  style={{
                    left: SEL_COL_PX,
                    width: ORDER_COL_PX,
                    minWidth: ORDER_COL_PX,
                    maxWidth: ORDER_COL_PX,
                  }}
                  className={`py-2.5 px-1.5 border-b border-r border-slate-300 dark:border-slate-800 text-center bg-slate-100 dark:bg-slate-950 sticky z-40 ${
                    coreStickyLayout.lastKey === null ? FROZEN_EDGE_SHADOW : ''
                  }`}
                  title="Drag up or down to change serial no within a floor"
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block">
                    Order
                  </span>
                  <span className="block text-[9px] font-mono text-slate-500 mt-0.5">DRAG</span>
                </th>

                {GROUP_ORDER.map((group) => {
                  const visCols = getVisibleColsForGroup(group);
                  const allGroupCols = schema.getGroupCols(group);
                  const isLoadGroup =
                    group === 'light' || group === 'fan' || group === 'socket' || group === 'ac';

                  const colSpan =
                    visCols.length > 0 ? visCols.length : isLoadGroup && allGroupCols.length === 0 ? 1 : 0;
                  if (colSpan === 0) return null;

                  const rangeText =
                    group === 'core'
                      ? 'H01–H04'
                      : group === 'lux'
                      ? luxRangeLabel
                      : group === 'hvac'
                      ? hvacRangeLabel
                      : formatBadgeRange(allGroupCols, '');

                  const isCorePinned = group === 'core';

                  return (
                    <th
                      key={`grp-${group}`}
                      colSpan={colSpan}
                      style={
                        isCorePinned
                          ? { left: SEL_COL_PX + ORDER_COL_PX }
                          : undefined
                      }
                      className={`py-1.5 px-2 border-b border-r border-slate-300 dark:border-slate-700/90 text-left ${GROUP_HEADER_SURFACE[group]} ${
                        isCorePinned
                          ? `sticky z-40 bg-emerald-100 dark:bg-emerald-950 ${FROZEN_EDGE_SHADOW}`
                          : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 min-w-0">
                          {isLoadGroup && LOAD_GROUP_ICON[group]}
                          <span className="text-[10px] font-extrabold uppercase tracking-wider">
                            {GROUP_DISPLAY_LABEL[group]}
                          </span>
                          <span className="font-mono text-[9px] font-bold px-1.5 py-0.2 rounded bg-white/70 dark:bg-slate-950/60 border border-black/10 dark:border-white/15 tabular-nums">
                            {allGroupCols.length > 0 ? rangeText : '0'}
                          </span>
                          {isCorePinned && (
                            <span className="text-[9px] font-medium opacity-75">Pinned</span>
                          )}
                        </div>

                        {isLoadGroup && (
                          <button
                            type="button"
                            onClick={() => setAddModalGroup(group)}
                            className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border text-[10px] font-semibold transition-colors shrink-0 ${GROUP_ADD_BTN_STYLE[group]}`}
                            title={`Add column to ${GROUP_DISPLAY_LABEL[group]}`}
                          >
                            <Plus className="w-2.5 h-2.5" />
                            <span>Add</span>
                          </button>
                        )}
                      </div>
                    </th>
                  );
                })}
              </tr>

              {/* Row 2: Individual Column Headers */}
              <tr>
                {/* Core & Area (Sticky Left Pinned) */}
                {visibleCoreCols.map((col) => {
                  const leftPx = coreStickyLayout.leftMap[col.key] ?? 0;
                  const widthPx = coreStickyLayout.widthMap[col.key] ?? 100;
                  const isEdge = col.key === coreStickyLayout.lastKey;
                  return (
                    <th
                      key={col.id}
                      id={col.id}
                      data-header-id={col.badgeId}
                      style={{
                        left: leftPx,
                        width: widthPx,
                        minWidth: widthPx,
                        maxWidth: widthPx,
                      }}
                      className={`py-2 px-2 border-b border-r border-slate-300 dark:border-slate-800 align-top sticky z-40 bg-emerald-50 dark:bg-slate-950 ${
                        col.key === 'slNo' ? 'text-center' : ''
                      } ${isEdge ? FROZEN_EDGE_SHADOW : ''}`}
                      title={`Pinned Header ID: ${col.badgeId} (${col.id}) — ${col.label}`}
                    >
                      <div className={`flex flex-col gap-1 ${col.key === 'slNo' ? 'items-center' : ''}`}>
                        <span
                          className={`inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded border font-mono text-[10px] font-bold tabular-nums ${GROUP_BADGE_STYLE.core}`}
                        >
                          <Hash className="w-2.5 h-2.5" />
                          {col.badgeId}
                        </span>
                        <span className="font-semibold text-[11px] leading-tight text-slate-950 dark:text-white truncate max-w-full">
                          {col.label}
                        </span>
                      </div>
                    </th>
                  );
                })}

                {/* Lux Calc (LX1..LX5) */}
                {visibleLuxCols.map((col) => {
                  const isRight = col.key === 'req_lumens' || col.key === 'installed_lux';
                  return (
                    <th
                      key={col.id}
                      id={col.id}
                      data-header-id={col.badgeId}
                      className={`py-2 px-2.5 border-b border-r border-slate-300 dark:border-slate-800 align-top ${col.minWidth} ${
                        isRight ? 'text-right' : ''
                      } ${GROUP_COL_SUB_BG.lux}`}
                      title={`Header ID: ${col.badgeId} — ${col.label}`}
                    >
                      <div className={`flex flex-col gap-1 ${isRight ? 'items-end' : ''}`}>
                        <span
                          className={`inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded border font-mono text-[10px] font-bold tabular-nums ${GROUP_BADGE_STYLE.lux}`}
                        >
                          <Hash className="w-2.5 h-2.5" />
                          {col.badgeId}
                        </span>
                        <span className="font-semibold text-[11px] leading-tight text-amber-900 dark:text-amber-200">
                          {col.label}
                        </span>
                      </div>
                    </th>
                  );
                })}

                {/* HVAC / CFM & Cooling Load (HV1..HV3) */}
                {visibleHvacCols.map((col) => {
                  const isRight = col.key === 'cooling_load';
                  const tooltip =
                    col.key === 'ac_required'
                      ? `ID: ${col.badgeId} — Select whether room requires AC (updates ${schema.acRange})`
                      : col.key === 'cfm_vent'
                      ? `ID: ${col.badgeId} — Room CFM & Toilet Ventilation mode (updates ${schema.fanRange})`
                      : `ID: ${col.badgeId} — Calculated Room Cooling Load TR & BTU/hr (updates ${schema.acRange})`;
                  return (
                    <th
                      key={col.id}
                      id={col.id}
                      data-header-id={col.badgeId}
                      className={`py-2 px-2.5 border-b border-r border-slate-300 dark:border-slate-800 align-top ${col.minWidth} ${
                        isRight ? 'text-right' : ''
                      } ${GROUP_COL_SUB_BG.hvac}`}
                      title={tooltip}
                    >
                      <div className={`flex flex-col gap-1 ${isRight ? 'items-end' : ''}`}>
                        <span
                          className={`inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded border font-mono text-[10px] font-bold tabular-nums ${GROUP_BADGE_STYLE.hvac}`}
                        >
                          <Hash className="w-2.5 h-2.5" />
                          {col.badgeId}
                        </span>
                        <span className="font-semibold text-[11px] leading-tight text-cyan-900 dark:text-cyan-200">
                          {col.label}
                        </span>
                      </div>
                    </th>
                  );
                })}

                {/* Grouped Load Headers (Light / Fan / Socket / AC) */}
                {LOAD_GROUPS.map((group) => {
                  const allGroupCols = schema.getGroupCols(group);
                  const visCols = getVisibleColsForGroup(group);
                  if (allGroupCols.length === 0) return renderEmptyGroupSubHeader(group);
                  return visCols.map((col) => renderLoadColumnHeader(col));
                })}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
              {displayedRowEntries.length === 0 ? (
                <tr>
                  <td
                    colSpan={totalRenderedDataCols + 2}
                    className="py-12 px-4 text-center text-slate-600 dark:text-slate-400"
                  >
                    <p className="mb-3">
                      {floorFilter !== 'ALL'
                        ? `No rooms assigned to "${floorFilter}".`
                        : 'No rows in inventory table.'}
                    </p>
                    <button
                      onClick={handleAddRow}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                    >
                      <Plus className="w-4 h-4" />
                      <span>
                        {floorFilter !== 'ALL' ? `Add Room to ${floorFilter}` : 'Add First Row'}
                      </span>
                    </button>
                  </td>
                </tr>
              ) : (
                floorGroups.map(({ floorName, entries, theme }) => {
                  const floorSqm = entries.reduce((s, { origIdx }) => s + (rowLuxCalcs[origIdx]?.areaSqm || 0), 0);
                  const floorSqft = floorSqm * 10.7639104;
                  const floorReqLumens = entries.reduce((s, { origIdx }) => s + (rowLuxCalcs[origIdx]?.requiredDesignLumens || 0), 0);
                  const floorInstLumens = entries.reduce((s, { origIdx }) => s + (rowLuxCalcs[origIdx]?.installedLumens || 0), 0);
                  const floorAcRooms = entries.filter(({ origIdx }) => rowHvacCalcs[origIdx]?.acEnabled).length;
                  const floorCfm = entries.reduce((s, { origIdx }) => s + (rowHvacCalcs[origIdx]?.requiredCfm || 0), 0);
                  const floorTr = entries.reduce((s, { origIdx }) => s + (rowHvacCalcs[origIdx]?.calculatedTr || 0), 0);
                  const nonPinnedSpan = Math.max(
                    0,
                    totalRenderedDataCols + 2 - coreStickyLayout.totalPinnedCols
                  );

                  const getFloorColTotal = (key: string) =>
                    entries.reduce((sum, { row }) => {
                      const v = parseFloat(getRowCellValue(row, key));
                      return sum + (isNaN(v) ? 0 : v);
                    }, 0);

                  const getFloorColSplit = (key: string) => {
                    const colDef = schema.byKey[key];
                    let raw = 0;
                    let emergency = 0;
                    for (const { row } of entries) {
                      const v = parseFloat(
                        key === 'tonnage' ? row.tonnage || '' : getRowCellValue(row, key)
                      );
                      const numeric = isNaN(v) ? 0 : v;
                      const mode = getRowPowerSource(
                        row,
                        key === 'tonnage' ? 'noOfAc' : key,
                        key === 'tonnage' ? schema.byKey.noOfAc : colDef
                      );
                      if (mode === 'emergency') emergency += numeric;
                      else raw += numeric;
                    }
                    return { raw, emergency };
                  };

                  return (
                    <React.Fragment key={`floor-group-${floorName}`}>
                      {/* Color-coded Floor Group Header Banner */}
                      <tr className={`${theme.bannerBg} border-t border-b ${theme.bannerBorder}`}>
                        <td
                          colSpan={coreStickyLayout.totalPinnedCols}
                          style={{
                            left: 0,
                            width: coreStickyLayout.totalWidth,
                            minWidth: coreStickyLayout.totalWidth,
                          }}
                          className={`py-1.5 px-3 sticky z-20 border-r ${theme.bannerBorder} ${theme.bannerBg} ${FROZEN_EDGE_SHADOW}`}
                        >
                          <div className="flex items-center justify-between gap-2 whitespace-nowrap">
                            <div className="inline-flex items-center gap-2 min-w-0">
                              <span
                                className={`w-2.5 h-2.5 rounded-sm shrink-0 ${theme.swatch}`}
                                aria-hidden="true"
                              />
                              <span className={`text-xs font-bold ${theme.bannerText}`}>
                                {floorName}
                              </span>
                              <span className={`text-[11px] font-mono tabular-nums ${theme.bannerMetaText}`}>
                                {entries.length} {entries.length === 1 ? 'room' : 'rooms'} · {floorSqm.toFixed(2)} m² ({floorSqft.toFixed(0)} sq.ft)
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleAddRowToFloor(floorName)}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-semibold transition-colors whitespace-nowrap shrink-0 ${theme.addBtn}`}
                              title={`Add a new room directly to ${floorName}`}
                            >
                              <Plus className="w-2.5 h-2.5" />
                              <span>Add Room</span>
                            </button>
                          </div>
                        </td>
                        {nonPinnedSpan > 0 && (
                          <td
                            colSpan={nonPinnedSpan}
                            className={`py-1.5 px-3 ${theme.bannerBg} text-[11px] font-mono tabular-nums ${theme.bannerMetaText}`}
                          >
                            <span>
                              Req {Math.round(floorReqLumens).toLocaleString()} lm · Achieved {Math.round(floorInstLumens).toLocaleString()} lm · {Math.round(floorCfm).toLocaleString()} CFM · {floorTr.toFixed(2)} TR ({floorAcRooms} AC)
                            </span>
                          </td>
                        )}
                      </tr>

                      {/* Floor Rooms */}
                      {entries.map(({ row, origIdx, displaySl }, posInFloor) => {
                        const idx = origIdx;
                        const isSelected = selectedIds.has(row.id);
                        const isDragging = draggedIndex === idx;
                        const isDragOver = dragOverIndex === idx && draggedIndex !== idx;
                        const calc = rowLuxCalcs[idx];
                        const hCalc = rowHvacCalcs[idx];
                        const luxRef = getLuxReferenceById(row.luxCategoryId);
                        const resolvedLuxId = luxRef?.id || '';
                        const currentFloor = row.floor || 'Ground Floor';
                        const stickyRowBg = isDragging
                          ? 'bg-slate-200 dark:bg-slate-800'
                          : isDragOver
                          ? 'bg-emerald-50 dark:bg-emerald-950'
                          : isSelected
                          ? 'bg-rose-50 dark:bg-rose-950'
                          : 'bg-white dark:bg-slate-900 group-hover/row:bg-slate-50 dark:group-hover/row:bg-slate-800';

                        return (
                          <tr
                            key={row.id}
                            onDragOver={(e) => handleDragOver(idx, e)}
                            onDrop={(e) => handleDrop(idx, e)}
                            onDragEnd={handleDragEnd}
                            className={`group/row transition-colors ${
                              isDragging
                                ? 'opacity-40 bg-slate-200 dark:bg-slate-800'
                                : isDragOver
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 ring-2 ring-inset ring-emerald-500/70'
                                : isSelected
                                ? 'bg-rose-50 dark:bg-rose-950/25 hover:bg-rose-100/70 dark:hover:bg-rose-950/35'
                                : `${theme.rowBg} ${theme.rowHoverBg}`
                            }`}
                          >
                            {/* Selection Checkbox (Sticky Left 0) */}
                            <td
                              style={{
                                left: 0,
                                width: SEL_COL_PX,
                                minWidth: SEL_COL_PX,
                                maxWidth: SEL_COL_PX,
                              }}
                              className={`py-1.5 px-1.5 border-r border-slate-200 dark:border-slate-800/80 text-center sticky z-10 ${stickyRowBg}`}
                            >
                              <button
                                type="button"
                                onClick={() => toggleRowSelection(row.id)}
                                className="text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 inline-flex items-center justify-center p-1"
                                title={isSelected ? 'Unselect row' : 'Select row for deletion'}
                              >
                                {isSelected ? (
                                  <CheckSquare className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                                ) : (
                                  <Square className="w-4 h-4" />
                                )}
                              </button>
                            </td>

                            {/* Drag Handle + Up/Down Arrows (Sticky Left 44) */}
                            <td
                              style={{
                                left: SEL_COL_PX,
                                width: ORDER_COL_PX,
                                minWidth: ORDER_COL_PX,
                                maxWidth: ORDER_COL_PX,
                              }}
                              className={`py-1.5 px-1 border-r border-slate-200 dark:border-slate-800/80 sticky z-10 ${stickyRowBg} ${
                                coreStickyLayout.lastKey === null ? FROZEN_EDGE_SHADOW : ''
                              }`}
                            >
                              <div className="flex items-center justify-center gap-0.5">
                                <span
                                  draggable
                                  onDragStart={(e) => handleDragStart(idx, e)}
                                  className="p-1 rounded cursor-grab active:cursor-grabbing text-slate-500 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                                  title={`Drag to reorder within ${floorName}`}
                                >
                                  <GripVertical className="w-4 h-4" />
                                </span>
                                <div className="flex flex-col">
                                  <button
                                    type="button"
                                    onClick={() => moveRow(idx, -1)}
                                    disabled={posInFloor === 0}
                                    className="text-slate-500 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white disabled:opacity-25 p-0.5"
                                    title="Move up in floor"
                                  >
                                    <ArrowUp className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => moveRow(idx, 1)}
                                    disabled={posInFloor === entries.length - 1}
                                    className="text-slate-500 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white disabled:opacity-25 p-0.5"
                                    title="Move down in floor"
                                  >
                                    <ArrowDown className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                            </td>

                            {/* Core & Area (Sticky Left Pinned) */}
                            {visibleCoreCols.map((col) => {
                              const leftPx = coreStickyLayout.leftMap[col.key] ?? 0;
                              const widthPx = coreStickyLayout.widthMap[col.key] ?? 100;
                              const isEdge = col.key === coreStickyLayout.lastKey;
                              const cellStyle = {
                                left: leftPx,
                                width: widthPx,
                                minWidth: widthPx,
                                maxWidth: widthPx,
                              };

                              if (col.key === 'slNo') {
                                return (
                                  <td
                                    key={col.id}
                                    headers={col.id}
                                    style={cellStyle}
                                    className={`py-1.5 px-2 border-r border-slate-200 dark:border-slate-800/80 text-center font-mono font-bold tabular-nums sticky z-10 ${stickyRowBg} ${theme.badgeText} ${
                                      isEdge ? FROZEN_EDGE_SHADOW : ''
                                    }`}
                                  >
                                    {displaySl}
                                  </td>
                                );
                              }
                              if (col.key === 'floor') {
                                return (
                                  <td
                                    key={col.id}
                                    headers={col.id}
                                    style={cellStyle}
                                    className={`p-1 border-r border-slate-200 dark:border-slate-800/80 sticky z-10 ${stickyRowBg} ${
                                      isEdge ? FROZEN_EDGE_SHADOW : ''
                                    }`}
                                  >
                                    <select
                                      value={currentFloor}
                                      onChange={(e) => handleCellChange(row.id, 'floor', e.target.value)}
                                      className={`w-full border rounded px-2 py-1.5 text-[11px] font-medium focus:outline-none transition-colors ${theme.selectBg} ${theme.selectText} ${theme.selectBorder}`}
                                    >
                                      {!FLOOR_OPTIONS.includes(currentFloor) && (
                                        <option value={currentFloor}>{currentFloor}</option>
                                      )}
                                      {FLOOR_OPTIONS.map((f) => (
                                        <option key={f} value={f}>
                                          {f}
                                        </option>
                                      ))}
                                    </select>
                                  </td>
                                );
                              }
                              return (
                                <td
                                  key={col.id}
                                  headers={col.id}
                                  style={cellStyle}
                                  className={`p-1 border-r border-slate-200 dark:border-slate-800/80 sticky z-10 ${stickyRowBg} ${
                                    isEdge ? FROZEN_EDGE_SHADOW : ''
                                  }`}
                                >
                                  <input
                                    type={col.type === 'number' ? 'number' : 'text'}
                                    min={col.type === 'number' ? '0' : undefined}
                                    step={col.type === 'number' ? 'any' : undefined}
                                    value={getRowCellValue(row, col.key)}
                                    onChange={(e) => handleCellChange(row.id, col.key, e.target.value)}
                                    placeholder={col.key === 'room' ? `Room ${displaySl}` : '0'}
                                    className={`w-full bg-white dark:bg-slate-950/80 hover:bg-slate-50 dark:hover:bg-slate-950 focus:bg-white dark:focus:bg-slate-950 border border-slate-300 dark:border-slate-800 focus:border-emerald-500 rounded px-2 py-1.5 text-xs text-slate-950 dark:text-white placeholder-slate-400 dark:placeholder-slate-600 focus:outline-none transition-colors ${
                                      col.type === 'number' ? 'text-right font-mono tabular-nums' : 'text-left'
                                    }`}
                                  />
                                </td>
                              );
                            })}

                      {/* Lux Calc (LX1..LX5) */}
                      {visibleColumnIds.has('inv_hdr_lux_category') && (
                        <td
                          headers="inv_hdr_lux_category"
                          className="p-1 border-r border-slate-200 dark:border-slate-800/80 bg-amber-50/50 dark:bg-amber-950/10 max-w-[260px]"
                        >
                          <LuxCategoryDropdown
                            value={resolvedLuxId}
                            onChange={(val) => handleLuxCategoryChange(row.id, val)}
                          />
                        </td>
                      )}

                      {visibleColumnIds.has('inv_hdr_target_lux') && (
                        <td
                          headers="inv_hdr_target_lux"
                          className="p-1 border-r border-slate-200 dark:border-slate-800/80 bg-amber-50/50 dark:bg-amber-950/10"
                        >
                          <div className="flex flex-col gap-0.5">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={
                                row.targetLux === undefined
                                  ? luxRef
                                    ? String(luxRef.recommendedLux)
                                    : ''
                                  : row.targetLux
                              }
                              onChange={(e) => handleCellChange(row.id, 'targetLux', e.target.value)}
                              placeholder={luxRef ? String(luxRef.recommendedLux) : 'Lux'}
                              className="w-full bg-white dark:bg-slate-950/80 border border-slate-300 dark:border-slate-800 focus:border-amber-500 rounded px-2 py-1 text-xs text-right font-mono tabular-nums text-amber-800 dark:text-amber-300 focus:outline-none"
                            />
                            {luxRef && (
                              <span className="text-[9px] text-slate-600 dark:text-slate-400 text-right font-mono px-0.5">
                                IS: {luxRef.luxDisplay}
                              </span>
                            )}
                          </div>
                        </td>
                      )}

                      {visibleColumnIds.has('inv_hdr_req_lumens') && (
                        <td
                          headers="inv_hdr_req_lumens"
                          className="py-1.5 px-2.5 border-r border-slate-200 dark:border-slate-800/80 bg-amber-50/50 dark:bg-amber-950/10 text-right font-mono tabular-nums"
                          title={
                            calc.areaSqm > 0 && calc.targetLux > 0
                              ? `Effective Area: ${calc.areaSqm.toFixed(2)} m² | Raw (Lux×Area): ${Math.round(calc.rawLuxAreaLumens).toLocaleString()} lm | Design (÷ UF×MF): ${Math.round(calc.requiredDesignLumens).toLocaleString()} lm`
                              : 'Enter Area (SQMT or Sqft) and Lux Category'
                          }
                        >
                          {calc.areaSqm > 0 && calc.targetLux > 0 ? (
                            <div>
                              <div className="font-bold text-amber-800 dark:text-amber-300 text-xs">
                                {Math.round(calc.requiredDesignLumens).toLocaleString()} lm
                              </div>
                              <div className="text-[9px] text-slate-600 dark:text-slate-400">
                                {calc.areaSqm.toFixed(1)} m² · raw{' '}
                                {Math.round(calc.rawLuxAreaLumens).toLocaleString()}
                              </div>
                            </div>
                          ) : (
                            <span className="text-[10px] text-slate-400 dark:text-slate-500">–</span>
                          )}
                        </td>
                      )}

                      {visibleColumnIds.has('inv_hdr_installed_lux') && (
                        <td
                          headers="inv_hdr_installed_lux"
                          className="py-1.5 px-2.5 border-r border-slate-200 dark:border-slate-800/80 bg-amber-50/50 dark:bg-amber-950/10 text-right font-mono tabular-nums"
                        >
                          {calc.installedLumens > 0 ? (
                            <div>
                              <div className="font-semibold text-cyan-700 dark:text-cyan-300 text-xs">
                                {calc.areaSqm > 0
                                  ? `${Math.round(calc.achievedLux)} lx`
                                  : `${Math.round(calc.installedLumens).toLocaleString()} lm`}
                              </div>
                              <div className="text-[9px] text-slate-600 dark:text-slate-400">
                                {Math.round(calc.installedLumens).toLocaleString()} lm
                              </div>
                            </div>
                          ) : (
                            <span className="text-[10px] text-slate-400 dark:text-slate-500">
                              0 lm
                            </span>
                          )}
                        </td>
                      )}

                      {visibleColumnIds.has('inv_hdr_lux_status') && (
                        <td
                          headers="inv_hdr_lux_status"
                          className="py-1.5 px-2.5 border-r border-slate-200 dark:border-slate-800/80 bg-amber-50/50 dark:bg-amber-950/10 text-xs"
                        >
                          {calc.areaSqm <= 0 || calc.targetLux <= 0 ? (
                            <span className="text-[10px] text-slate-500 italic">
                              {calc.areaSqm <= 0 ? 'Enter area' : 'Select lux'}
                            </span>
                          ) : calc.luxGap >= 0 ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>OK (+{Math.round(calc.luxGap)} lx)</span>
                            </span>
                          ) : (
                            <div className="text-[11px] text-rose-700 dark:text-rose-300 font-medium leading-tight">
                              <span className="inline-flex items-center gap-1 font-semibold">
                                <AlertTriangle className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
                                {Math.round(calc.luxGap)} lx
                              </span>
                              <span className="block text-[9px] text-slate-600 dark:text-slate-400 font-mono">
                                Need +{Math.round(calc.lumenGap).toLocaleString()} lm
                              </span>
                            </div>
                          )}
                        </td>
                      )}

                      {/* HVAC / CFM & Cooling Load (HV1..HV3) */}
                      {visibleColumnIds.has('inv_hdr_ac_required') && (
                        <td
                          headers="inv_hdr_ac_required"
                          className="p-1.5 border-r border-slate-200 dark:border-slate-800/80 bg-cyan-50/50 dark:bg-cyan-950/10 text-center"
                        >
                          <div className="inline-flex items-center p-0.5 rounded bg-slate-100 dark:bg-slate-950 border border-slate-300 dark:border-slate-800">
                            <button
                              type="button"
                              onClick={() => handlePatchRow(row.id, { acRequired: 'yes' })}
                              className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors ${
                                hCalc.acEnabled
                                  ? 'bg-cyan-600 text-white'
                                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                              }`}
                            >
                              Yes
                            </button>
                            <button
                              type="button"
                              onClick={() => handlePatchRow(row.id, { acRequired: 'no' })}
                              className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors ${
                                !hCalc.acEnabled
                                  ? 'bg-slate-700 text-white'
                                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                              }`}
                            >
                              No
                            </button>
                          </div>
                        </td>
                      )}

                      {visibleColumnIds.has('inv_hdr_cfm_vent') && (
                        <td
                          headers="inv_hdr_cfm_vent"
                          className="p-1.5 border-r border-slate-200 dark:border-slate-800/80 bg-cyan-50/50 dark:bg-cyan-950/10"
                        >
                          <div className="space-y-1">
                            <select
                              value={hCalc.effectiveVentType}
                              onChange={(e) => {
                                const nextVent = e.target.value as VentilationRoomType;
                                handlePatchRow(row.id, {
                                  ventType: nextVent,
                                  acRequired: nextVent === 'toilet' ? 'no' : row.acRequired,
                                });
                              }}
                              className="w-full bg-white dark:bg-slate-950/90 border border-slate-300 dark:border-slate-800 focus:border-cyan-600 dark:focus:border-cyan-500 rounded px-1.5 py-1 text-[11px] text-slate-900 dark:text-slate-100 focus:outline-none"
                            >
                              <option value="general">General ({hvacSettings.generalAch} ACH)</option>
                              <option value="toilet">
                                Toilet Vent ({hvacSettings.toiletAch} ACH)
                              </option>
                              <option value="kitchen_lab">
                                Kitchen / Lab ({hvacSettings.kitchenLabAch} ACH)
                              </option>
                            </select>
                            <div className="flex items-center justify-between text-[10px] font-mono tabular-nums px-0.5">
                              <span className="text-sky-700 dark:text-sky-300 font-semibold">
                                {hCalc.areaSqm > 0
                                  ? `${Math.round(hCalc.requiredCfm)} CFM`
                                  : '– CFM'}
                              </span>
                              <span
                                className="text-slate-600 dark:text-slate-400 truncate max-w-[95px]"
                                title={hCalc.ventSummary}
                              >
                                {hCalc.effectiveVentType === 'toilet'
                                  ? `Exh: ${
                                      hCalc.recH13 > 0
                                        ? `${hCalc.recH13}×225`
                                        : `${hCalc.recH14}×300`
                                    }`
                                  : hCalc.ventSummary}
                              </span>
                            </div>
                          </div>
                        </td>
                      )}

                      {visibleColumnIds.has('inv_hdr_cooling_load') && (
                        <td
                          headers="inv_hdr_cooling_load"
                          className="py-1.5 px-2.5 border-r border-slate-200 dark:border-slate-800/80 bg-cyan-50/50 dark:bg-cyan-950/10 text-right font-mono tabular-nums"
                        >
                          {!hCalc.acEnabled ? (
                            <span className="text-[11px] text-slate-500">No AC</span>
                          ) : hCalc.areaSqm > 0 ? (
                            <div>
                              <div className="font-bold text-cyan-800 dark:text-cyan-300 text-xs">
                                {hCalc.calculatedTr.toFixed(2)} TR
                              </div>
                              <div className="text-[9px] text-slate-600 dark:text-slate-400">
                                {Math.round(hCalc.totalBtuHr).toLocaleString()} BTU/h ·{' '}
                                {hCalc.acSizingLabel}
                              </div>
                            </div>
                          ) : (
                            <span className="text-[10px] text-slate-500">Enter area</span>
                          )}
                        </td>
                      )}

                      {/* Grouped Load Cells */}
                      {LOAD_GROUPS.map((group) => {
                        const allGroupCols = schema.getGroupCols(group);
                        const visCols = getVisibleColsForGroup(group);
                        if (allGroupCols.length === 0) {
                          return (
                            <td
                              key={`empty-cell-${group}-${row.id}`}
                              className="p-1.5 border-r border-slate-200 dark:border-slate-800/80 text-center text-slate-400 dark:text-slate-600 text-[10px]"
                            >
                              —
                            </td>
                          );
                        }
                        return visCols.map((col) => renderLoadBodyCell(row, idx, col));
                      })}
                    </tr>
                  );
                })}

                      {/* Color-coded Floor Subtotal Row */}
                      <tr className={`${theme.subtotalBg} border-b-2 ${theme.subtotalBorder}`}>
                        <td
                          style={{
                            left: 0,
                            width: SEL_COL_PX,
                            minWidth: SEL_COL_PX,
                            maxWidth: SEL_COL_PX,
                          }}
                          className={`py-2 px-1 border-r ${theme.subtotalBorder} sticky z-10 ${theme.subtotalStickyBg}`}
                        />
                        <td
                          style={{
                            left: SEL_COL_PX,
                            width: ORDER_COL_PX,
                            minWidth: ORDER_COL_PX,
                            maxWidth: ORDER_COL_PX,
                          }}
                          className={`py-2 px-1 border-r ${theme.subtotalBorder} text-center font-mono text-[9px] font-bold uppercase ${theme.subtotalText} sticky z-10 ${theme.subtotalStickyBg} ${
                            coreStickyLayout.lastKey === null ? FROZEN_EDGE_SHADOW : ''
                          }`}
                        >
                          Sub
                        </td>
                        {visibleCoreCols.map((col) => {
                          const leftPx = coreStickyLayout.leftMap[col.key] ?? 0;
                          const widthPx = coreStickyLayout.widthMap[col.key] ?? 100;
                          const isEdge = col.key === coreStickyLayout.lastKey;
                          const cellStyle = {
                            left: leftPx,
                            width: widthPx,
                            minWidth: widthPx,
                            maxWidth: widthPx,
                          };
                          if (col.key === 'slNo') {
                            return (
                              <td
                                key={`sub-${floorName}-${col.id}`}
                                style={cellStyle}
                                className={`py-2 px-2 border-r ${theme.subtotalBorder} text-center font-mono text-[10px] font-bold ${theme.subtotalText} sticky z-10 ${theme.subtotalStickyBg} ${
                                  isEdge ? FROZEN_EDGE_SHADOW : ''
                                }`}
                              >
                                Σ
                              </td>
                            );
                          }
                          if (col.key === 'floor') {
                            return (
                              <td
                                key={`sub-${floorName}-${col.id}`}
                                style={cellStyle}
                                className={`py-2 px-2 border-r ${theme.subtotalBorder} text-[11px] font-bold truncate ${theme.subtotalText} sticky z-10 ${theme.subtotalStickyBg} ${
                                  isEdge ? FROZEN_EDGE_SHADOW : ''
                                }`}
                              >
                                {floorName}
                              </td>
                            );
                          }
                          if (col.key === 'room') {
                            return (
                              <td
                                key={`sub-${floorName}-${col.id}`}
                                style={cellStyle}
                                className={`py-2 px-2 border-r ${theme.subtotalBorder} text-[11px] font-semibold ${theme.subtotalText} sticky z-10 ${theme.subtotalStickyBg} ${
                                  isEdge ? FROZEN_EDGE_SHADOW : ''
                                }`}
                              >
                                Subtotal ({entries.length} {entries.length === 1 ? 'room' : 'rooms'})
                              </td>
                            );
                          }
                          const val = getFloorColTotal(col.key);
                          return (
                            <td
                              key={`sub-${floorName}-${col.id}`}
                              style={cellStyle}
                              className={`py-2 px-2 border-r ${theme.subtotalBorder} text-right font-mono tabular-nums font-bold text-[11px] ${theme.subtotalText} sticky z-10 ${theme.subtotalStickyBg} ${
                                isEdge ? FROZEN_EDGE_SHADOW : ''
                              }`}
                            >
                              {Number.isInteger(val) ? val : val.toFixed(2)}
                            </td>
                          );
                        })}

                        {/* Lux Subtotals */}
                        {visibleColumnIds.has('inv_hdr_lux_category') && (
                          <td className={`py-2 px-2 border-r ${theme.subtotalBorder} text-[10px] font-mono ${theme.bannerMetaText}`}>
                            Floor Lux
                          </td>
                        )}
                        {visibleColumnIds.has('inv_hdr_target_lux') && (
                          <td className={`py-2 px-2 border-r ${theme.subtotalBorder} text-right text-[10px] text-slate-500`}>
                            –
                          </td>
                        )}
                        {visibleColumnIds.has('inv_hdr_req_lumens') && (
                          <td className={`py-2 px-2 border-r ${theme.subtotalBorder} text-right font-mono tabular-nums font-semibold text-[11px] text-amber-800 dark:text-amber-300`}>
                            {Math.round(floorReqLumens).toLocaleString()} lm
                          </td>
                        )}
                        {visibleColumnIds.has('inv_hdr_installed_lux') && (
                          <td className={`py-2 px-2 border-r ${theme.subtotalBorder} text-right font-mono tabular-nums font-semibold text-[11px] text-cyan-800 dark:text-cyan-300`}>
                            {Math.round(floorInstLumens).toLocaleString()} lm
                          </td>
                        )}
                        {visibleColumnIds.has('inv_hdr_lux_status') && (
                          <td className={`py-2 px-2 border-r ${theme.subtotalBorder} text-[11px] font-mono tabular-nums font-semibold`}>
                            {floorReqLumens > 0 ? (
                              <span
                                className={
                                  floorInstLumens >= floorReqLumens
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-rose-700 dark:text-rose-300'
                                }
                              >
                                {floorInstLumens >= floorReqLumens ? '+' : ''}
                                {Math.round(floorInstLumens - floorReqLumens).toLocaleString()} lm
                              </span>
                            ) : (
                              <span className="text-slate-500">–</span>
                            )}
                          </td>
                        )}

                        {/* HVAC Subtotals */}
                        {visibleColumnIds.has('inv_hdr_ac_required') && (
                          <td className={`py-2 px-2 border-r ${theme.subtotalBorder} text-center text-[10px] font-mono tabular-nums font-semibold text-cyan-800 dark:text-cyan-300`}>
                            {floorAcRooms}/{entries.length} AC
                          </td>
                        )}
                        {visibleColumnIds.has('inv_hdr_cfm_vent') && (
                          <td className={`py-2 px-2 border-r ${theme.subtotalBorder} text-right font-mono tabular-nums font-semibold text-[11px] text-sky-800 dark:text-sky-300`}>
                            {Math.round(floorCfm).toLocaleString()} CFM
                          </td>
                        )}
                        {visibleColumnIds.has('inv_hdr_cooling_load') && (
                          <td className={`py-2 px-2 border-r ${theme.subtotalBorder} text-right font-mono tabular-nums font-semibold text-[11px] text-cyan-800 dark:text-cyan-300`}>
                            {floorTr.toFixed(2)} TR
                          </td>
                        )}

                        {/* Load Group Subtotals */}
                        {LOAD_GROUPS.map((group) => {
                          const allGroupCols = schema.getGroupCols(group);
                          const visCols = getVisibleColsForGroup(group);
                          if (allGroupCols.length === 0) {
                            return (
                              <td
                                key={`sub-empty-${floorName}-${group}`}
                                className={`py-2 px-2 border-r ${theme.subtotalBorder} text-center text-slate-400 text-[10px]`}
                              >
                                —
                              </td>
                            );
                          }
                          return visCols.map((col) => {
                            const total = getFloorColTotal(col.key);
                            const isTonnageCol = col.key === 'tonnage';
                            const hasSplit = powerToggleKeySet.has(col.key) || isTonnageCol;
                            const split = hasSplit ? getFloorColSplit(col.key) : null;
                            const fmt = (n: number) =>
                              isTonnageCol
                                ? `${Number(n.toFixed(2))} TR`
                                : Number.isInteger(n)
                                ? n
                                : Number(n.toFixed(2));
                            return (
                              <td
                                key={`sub-${floorName}-${col.id}`}
                                className={`py-2 px-2 border-r ${theme.subtotalBorder} text-right font-mono tabular-nums align-top`}
                              >
                                <div className={`font-bold text-[11px] ${theme.subtotalText}`}>
                                  {fmt(total)}
                                </div>
                                {split && (split.raw > 0 || split.emergency > 0) && (
                                  <div className="text-[9px] leading-tight opacity-80">
                                    R:{fmt(split.raw)} · E:{fmt(split.emergency)}
                                  </div>
                                )}
                              </td>
                            );
                          });
                        })}
                      </tr>
                    </React.Fragment>
                  );
                })
              )}
            </tbody>

            {/* Totals Footer (Frozen Bottom + Frozen Left Core & Area) */}
            {rows.length > 0 && (
              <tfoot className="bg-slate-100 dark:bg-slate-950 border-t-2 border-slate-300 dark:border-slate-700 sticky bottom-0 z-20">
                <tr>
                  <td
                    style={{
                      left: 0,
                      width: SEL_COL_PX,
                      minWidth: SEL_COL_PX,
                      maxWidth: SEL_COL_PX,
                    }}
                    className="py-2.5 px-1.5 border-r border-slate-300 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 sticky z-30"
                  />
                  <td
                    style={{
                      left: SEL_COL_PX,
                      width: ORDER_COL_PX,
                      minWidth: ORDER_COL_PX,
                      maxWidth: ORDER_COL_PX,
                    }}
                    className={`py-2.5 px-1.5 border-r border-slate-300 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 sticky z-30 ${
                      coreStickyLayout.lastKey === null ? FROZEN_EDGE_SHADOW : ''
                    }`}
                  />

                  {/* Core Totals (Sticky Left Pinned) */}
                  {visibleCoreCols.map((col) => {
                    const leftPx = coreStickyLayout.leftMap[col.key] ?? 0;
                    const widthPx = coreStickyLayout.widthMap[col.key] ?? 100;
                    const isEdge = col.key === coreStickyLayout.lastKey;
                    const cellStyle = {
                      left: leftPx,
                      width: widthPx,
                      minWidth: widthPx,
                      maxWidth: widthPx,
                    };
                    if (col.key === 'slNo') {
                      return (
                        <td
                          key={col.id}
                          style={cellStyle}
                          className={`py-2.5 px-2 border-r border-slate-300 dark:border-slate-800 text-center font-mono text-[11px] text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-950 sticky z-30 ${
                            isEdge ? FROZEN_EDGE_SHADOW : ''
                          }`}
                        >
                          Σ
                        </td>
                      );
                    }
                    if (col.key === 'floor') {
                      return (
                        <td
                          key={col.id}
                          style={cellStyle}
                          className={`py-2.5 px-2.5 border-r border-slate-300 dark:border-slate-800 font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 bg-slate-100 dark:bg-slate-950 sticky z-30 ${
                            isEdge ? FROZEN_EDGE_SHADOW : ''
                          }`}
                        >
                          {presentFloors.length} {presentFloors.length === 1 ? 'floor' : 'floors'}
                        </td>
                      );
                    }
                    if (col.key === 'room') {
                      return (
                        <td
                          key={col.id}
                          style={cellStyle}
                          className={`py-2.5 px-2.5 border-r border-slate-300 dark:border-slate-800 font-bold text-xs uppercase tracking-wider text-emerald-700 dark:text-emerald-400 bg-slate-100 dark:bg-slate-950 sticky z-30 ${
                            isEdge ? FROZEN_EDGE_SHADOW : ''
                          }`}
                        >
                          Total ({rows.length} {rows.length === 1 ? 'room' : 'rooms'})
                        </td>
                      );
                    }
                    const total = columnTotals[col.key] || 0;
                    return (
                      <td
                        key={col.id}
                        style={cellStyle}
                        className={`py-2.5 px-2 border-r border-slate-300 dark:border-slate-800 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-300 text-xs bg-slate-100 dark:bg-slate-950 sticky z-30 ${
                          isEdge ? FROZEN_EDGE_SHADOW : ''
                        }`}
                      >
                        {Number.isInteger(total) ? total : total.toFixed(2)}
                      </td>
                    );
                  })}

                  {/* Lux Totals */}
                  {visibleColumnIds.has('inv_hdr_lux_category') && (
                    <td className="py-2.5 px-2.5 border-r border-slate-300 dark:border-slate-800 text-[10px] text-amber-800 dark:text-amber-300/90 font-mono bg-amber-50 dark:bg-amber-950/20">
                      UF {luxSettings.utilizationFactor} · MF {luxSettings.maintenanceFactor}
                    </td>
                  )}
                  {visibleColumnIds.has('inv_hdr_target_lux') && (
                    <td className="py-2.5 px-2.5 border-r border-slate-300 dark:border-slate-800 text-right text-[10px] text-slate-500 dark:text-slate-400 bg-amber-50 dark:bg-amber-950/20">
                      –
                    </td>
                  )}
                  {visibleColumnIds.has('inv_hdr_req_lumens') && (
                    <td className="py-2.5 px-2.5 border-r border-slate-300 dark:border-slate-800 text-right font-mono tabular-nums font-bold text-amber-800 dark:text-amber-300 text-xs bg-amber-50 dark:bg-amber-950/20">
                      {Math.round(luxTotals.totalRequiredDesignLumens).toLocaleString()} lm
                    </td>
                  )}
                  {visibleColumnIds.has('inv_hdr_installed_lux') && (
                    <td className="py-2.5 px-2.5 border-r border-slate-300 dark:border-slate-800 text-right font-mono tabular-nums font-bold text-cyan-800 dark:text-cyan-300 text-xs bg-amber-50 dark:bg-amber-950/20">
                      {Math.round(luxTotals.totalInstalledLumens).toLocaleString()} lm
                    </td>
                  )}
                  {visibleColumnIds.has('inv_hdr_lux_status') && (
                    <td className="py-2.5 px-2.5 border-r border-slate-300 dark:border-slate-800 text-xs font-mono tabular-nums font-semibold bg-amber-50 dark:bg-amber-950/20">
                      {luxTotals.totalRequiredDesignLumens > 0 ? (
                        luxTotals.totalInstalledLumens >= luxTotals.totalRequiredDesignLumens ? (
                          <span className="text-emerald-700 dark:text-emerald-400">
                            +
                            {Math.round(
                              luxTotals.totalInstalledLumens - luxTotals.totalRequiredDesignLumens
                            ).toLocaleString()}{' '}
                            lm
                          </span>
                        ) : (
                          <span className="text-rose-700 dark:text-rose-300">
                            {Math.round(
                              luxTotals.totalInstalledLumens - luxTotals.totalRequiredDesignLumens
                            ).toLocaleString()}{' '}
                            lm
                          </span>
                        )
                      ) : (
                        <span className="text-slate-500">–</span>
                      )}
                    </td>
                  )}

                  {/* HVAC Totals */}
                  {visibleColumnIds.has('inv_hdr_ac_required') && (
                    <td className="py-2.5 px-2.5 border-r border-slate-300 dark:border-slate-800 text-center text-[11px] font-mono tabular-nums font-semibold text-cyan-800 dark:text-cyan-300 bg-cyan-50 dark:bg-cyan-950/20">
                      {rowHvacCalcs.filter((c) => c.acEnabled).length}/{rows.length} AC
                    </td>
                  )}
                  {visibleColumnIds.has('inv_hdr_cfm_vent') && (
                    <td className="py-2.5 px-2.5 border-r border-slate-300 dark:border-slate-800 text-right font-mono tabular-nums font-bold text-sky-800 dark:text-sky-300 text-xs bg-cyan-50 dark:bg-cyan-950/20">
                      {Math.round(
                        rowHvacCalcs.reduce((s, c) => s + c.requiredCfm, 0)
                      ).toLocaleString()}{' '}
                      CFM
                    </td>
                  )}
                  {visibleColumnIds.has('inv_hdr_cooling_load') && (
                    <td className="py-2.5 px-2.5 border-r border-slate-300 dark:border-slate-800 text-right font-mono tabular-nums font-bold text-cyan-800 dark:text-cyan-300 text-xs bg-cyan-50 dark:bg-cyan-950/20">
                      {rowHvacCalcs.reduce((s, c) => s + c.calculatedTr, 0).toFixed(2)} TR
                    </td>
                  )}

                  {/* Grouped Load Totals */}
                  {LOAD_GROUPS.map((group) => {
                    const allGroupCols = schema.getGroupCols(group);
                    const visCols = getVisibleColsForGroup(group);
                    if (allGroupCols.length === 0) {
                      return (
                        <td
                          key={`empty-ftr-${group}`}
                          className="py-2 px-2 border-r border-slate-300 dark:border-slate-800 text-center text-slate-400 text-[10px]"
                        >
                          —
                        </td>
                      );
                    }
                    return visCols.map((col) => renderLoadFooterCell(col));
                  })}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Room-wise Lux Requirement Breakdown Cards */}
      {rows.some((_, i) => rowLuxCalcs[i].areaSqm > 0 && rowLuxCalcs[i].targetLux > 0) && (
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
              if (calc.areaSqm <= 0 || calc.targetLux <= 0) return null;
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
      )}

      {/* Dedicated Cooling Load Chart, CFM & Toilet Ventilation Section */}
      <CoolingLoadChartSection
        rows={rows}
        rowHvacCalcs={rowHvacCalcs}
        hvacSettings={hvacSettings}
        onUpdateHvacSettings={handleUpdateHvacSettings}
        autoSyncEnabled={autoSyncHvac}
        onToggleAutoSync={setAutoSyncHvac}
        onUpdateRowField={handlePatchRow}
        onSyncAllToInventory={handleSyncAllHvacToInventory}
        onSyncSingleRowToInventory={handleSyncSingleHvacRow}
      />

      {/* Add Column Modal */}
      <AddColumnModal
        isOpen={addModalGroup !== null}
        group={addModalGroup}
        nextBadgeId={addModalGroup ? schema.getNextBadgeId(addModalGroup) : ''}
        existingLabels={schema.allCols.map((c) => c.label)}
        onClose={() => setAddModalGroup(null)}
        onAdd={handleAddColumnConfirm}
      />

      {/* IS:3646 Lux Reference Chart Modal */}
      <LuxReferenceModal isOpen={isLuxRefModalOpen} onClose={() => setIsLuxRefModalOpen(false)} />

      {/* Non-blocking Undo Toast for Column Deletion */}
      {undoToast && (
        <div
          className="fixed bottom-4 right-4 z-50 flex items-center gap-3 px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-950 text-white border border-slate-700 shadow-2xl text-xs"
          role="status"
        >
          <span>
            Removed <strong className="font-mono text-amber-300">{undoToast.badgeId}</strong> (
            {undoToast.label}). IDs renumbered.
          </span>
          <button
            type="button"
            onClick={handleUndoDelete}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition-colors"
          >
            <Undo2 className="w-3 h-3" />
            Undo
          </button>
          <button
            type="button"
            onClick={() => setUndoToast(null)}
            className="p-0.5 rounded text-slate-400 hover:text-white"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
