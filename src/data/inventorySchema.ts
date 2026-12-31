import {
  ColumnDefaultPowerSource,
  InventoryColumn,
  InventoryColumnGroup,
  InventoryLoadGroup,
  InventoryRow,
} from '../types';

export const STORAGE_KEY_INVENTORY = 'dsr_inventory_table_v1';
export const STORAGE_KEY_INVENTORY_SCHEMA = 'dsr_inventory_schema_v1';

export const BUILT_IN_ROW_KEYS = new Set<string>([
  'floor',
  'room',
  'sqmt',
  'sqft',
  'tube20w',
  'tube40w',
  'surfaceLight36w',
  'recessLight20w',
  'recessLight36w',
  'bulbPoint20w',
  'ceilingFan1200',
  'ceilingFan1400',
  'wallFan400',
  'exhaustFan225',
  'exhaustFan300',
  'socket5aOnBoard',
  'socket2x5a',
  'socket20a',
  'computerBoard',
  'socket3x20a',
  'noOfAc',
  'tonnage',
]);

export const LEGACY_BADGE_TO_KEY: Record<string, string> = {
  H05: 'tube20w',
  H06: 'tube40w',
  H07: 'surfaceLight36w',
  H08: 'recessLight20w',
  H09: 'recessLight36w',
  H10: 'ceilingFan1200',
  H11: 'ceilingFan1400',
  H12: 'wallFan400',
  H13: 'exhaustFan225',
  H14: 'exhaustFan300',
  H15: 'bulbPoint20w',
  H16: 'socket5aOnBoard',
  H17: 'socket2x5a',
  H18: 'socket20a',
  H19: 'computerBoard',
  H20: 'socket3x20a',
  H21: 'noOfAc',
  H22: 'tonnage',
};

export const LIGHT_MOUNTING_OPTIONS = [
  'Surface',
  'Recessed',
  'Suspended',
  'Wall',
  'Batten / Tube',
  'Pendant / Point',
] as const;

export const LOAD_GROUP_META: Record<
  InventoryLoadGroup,
  {
    prefix: string;
    label: string;
    shortLabel: string;
    description: string;
  }
> = {
  light: {
    prefix: 'L',
    label: 'Light Load',
    shortLabel: 'Light Load',
    description: 'Luminaires, battens, panels, downlights & bulb points',
  },
  fan: {
    prefix: 'F',
    label: 'Fan Load',
    shortLabel: 'Fan Load',
    description: 'Ceiling, wall & exhaust fans with air delivery specs',
  },
  socket: {
    prefix: 'S',
    label: 'Socket Load',
    shortLabel: 'Socket Load',
    description: 'Power sockets, computer boards & general outlets',
  },
  ac: {
    prefix: 'AC',
    label: 'AC',
    shortLabel: 'AC',
    description: 'Air conditioning units & tonnage ratings',
  },
};

export const GROUP_ORDER: InventoryColumnGroup[] = [
  'core',
  'lux',
  'hvac',
  'light',
  'fan',
  'socket',
  'ac',
];

export interface BaseColumnDef {
  id: string;
  key: string;
  label: string;
  type: 'serial' | 'text' | 'number';
  group: InventoryColumnGroup;
  minWidth: string;
  fixedBadgeId?: string;
  isBuiltIn: boolean;
  isComputed?: boolean;
  defaultWattage?: number;
  lumenPerWatt?: number;
  mountingType?: string;
  airDeliveryCfm?: number;
  diameterMm?: number;
  defaultPowerSource?: ColumnDefaultPowerSource;
  pdfReferenceNote?: string;
}

export const BUILT_IN_COLUMN_DEFS: BaseColumnDef[] = [
  // Core & Area
  { id: 'inv_hdr_sl_no', fixedBadgeId: 'H01', key: 'slNo', label: 'Sl.no.', type: 'serial', group: 'core', minWidth: 'w-16', isBuiltIn: true },
  { id: 'inv_hdr_floor', fixedBadgeId: 'FLR', key: 'floor', label: 'Floor No.', type: 'text', group: 'core', minWidth: 'min-w-[142px]', isBuiltIn: true },
  { id: 'inv_hdr_room', fixedBadgeId: 'H02', key: 'room', label: 'Room', type: 'text', group: 'core', minWidth: 'min-w-[150px]', isBuiltIn: true },
  { id: 'inv_hdr_sqmt', fixedBadgeId: 'H03', key: 'sqmt', label: 'SQMT', type: 'number', group: 'core', minWidth: 'min-w-[92px]', isBuiltIn: true },
  { id: 'inv_hdr_sqft', fixedBadgeId: 'H04', key: 'sqft', label: 'Sqft', type: 'number', group: 'core', minWidth: 'min-w-[96px]', isBuiltIn: true },

  // IS:3646 Lux Calc (auto-renumbered LX1..LX5)
  { id: 'inv_hdr_lux_category', key: 'lux_category', label: 'Lux Room Category (IS:3646)', type: 'text', group: 'lux', minWidth: 'min-w-[230px]', isBuiltIn: true, isComputed: true },
  { id: 'inv_hdr_target_lux', key: 'target_lux', label: 'Target Lux (lx)', type: 'number', group: 'lux', minWidth: 'min-w-[96px]', isBuiltIn: true, isComputed: true },
  { id: 'inv_hdr_req_lumens', key: 'req_lumens', label: 'Req. Lumens (Area)', type: 'number', group: 'lux', minWidth: 'min-w-[130px]', isBuiltIn: true, isComputed: true },
  { id: 'inv_hdr_installed_lux', key: 'installed_lux', label: 'Achieved Lux / lm', type: 'number', group: 'lux', minWidth: 'min-w-[130px]', isBuiltIn: true, isComputed: true },
  { id: 'inv_hdr_lux_status', key: 'lux_status', label: 'Lux Gap / Status', type: 'text', group: 'lux', minWidth: 'min-w-[140px]', isBuiltIn: true, isComputed: true },

  // CFM, Vent & Cooling Load (auto-renumbered HV1..HV3)
  { id: 'inv_hdr_ac_required', key: 'ac_required', label: 'AC Required?', type: 'text', group: 'hvac', minWidth: 'min-w-[110px]', isBuiltIn: true, isComputed: true },
  { id: 'inv_hdr_cfm_vent', key: 'cfm_vent', label: 'CFM & Vent Mode', type: 'text', group: 'hvac', minWidth: 'min-w-[165px]', isBuiltIn: true, isComputed: true },
  { id: 'inv_hdr_cooling_load', key: 'cooling_load', label: 'Cooling Load (TR)', type: 'text', group: 'hvac', minWidth: 'min-w-[135px]', isBuiltIn: true, isComputed: true },

  // Light Load (auto-renumbered L1..Ln — 20W Bulb point grouped here!)
  { id: 'inv_hdr_20w_tube', key: 'tube20w', label: '20W tube', type: 'number', group: 'light', minWidth: 'min-w-[84px]', isBuiltIn: true, defaultWattage: 20, lumenPerWatt: 100, mountingType: 'Batten / Tube', defaultPowerSource: 'connected' },
  { id: 'inv_hdr_40w_tube', key: 'tube40w', label: '40W tube', type: 'number', group: 'light', minWidth: 'min-w-[84px]', isBuiltIn: true, defaultWattage: 40, lumenPerWatt: 100, mountingType: 'Batten / Tube', defaultPowerSource: 'connected' },
  { id: 'inv_hdr_36w_surface_light', key: 'surfaceLight36w', label: '36W surface light', type: 'number', group: 'light', minWidth: 'min-w-[98px]', isBuiltIn: true, defaultWattage: 36, lumenPerWatt: 100, mountingType: 'Surface', defaultPowerSource: 'connected' },
  { id: 'inv_hdr_20w_recess_light', key: 'recessLight20w', label: '20W recess light', type: 'number', group: 'light', minWidth: 'min-w-[98px]', isBuiltIn: true, defaultWattage: 20, lumenPerWatt: 100, mountingType: 'Recessed', defaultPowerSource: 'connected' },
  { id: 'inv_hdr_36w_recess_light', key: 'recessLight36w', label: '36W recess light', type: 'number', group: 'light', minWidth: 'min-w-[98px]', isBuiltIn: true, defaultWattage: 36, lumenPerWatt: 100, mountingType: 'Recessed', defaultPowerSource: 'connected' },
  { id: 'inv_hdr_20w_bulb_point', key: 'bulbPoint20w', label: '20W Bulb point', type: 'number', group: 'light', minWidth: 'min-w-[92px]', isBuiltIn: true, defaultWattage: 10, lumenPerWatt: 100, mountingType: 'Pendant / Point', defaultPowerSource: 'connected', pdfReferenceNote: 'PDF lists 10W Bulb point (10W)' },

  // Fan Load (auto-renumbered F1..Fn)
  { id: 'inv_hdr_1200_ceiling_fan', key: 'ceilingFan1200', label: '1200 mm ceiling fan', type: 'number', group: 'fan', minWidth: 'min-w-[104px]', isBuiltIn: true, defaultWattage: 45, airDeliveryCfm: 7400, diameterMm: 1200, defaultPowerSource: 'connected' },
  { id: 'inv_hdr_1400_ceiling_fan', key: 'ceilingFan1400', label: '1400 mm Ceiling fan', type: 'number', group: 'fan', minWidth: 'min-w-[104px]', isBuiltIn: true, defaultWattage: 55, airDeliveryCfm: 9000, diameterMm: 1400, defaultPowerSource: 'connected' },
  { id: 'inv_hdr_400_wall_fan', key: 'wallFan400', label: '400mm Wall fan', type: 'number', group: 'fan', minWidth: 'min-w-[96px]', isBuiltIn: true, defaultWattage: 70, airDeliveryCfm: 2600, diameterMm: 400, defaultPowerSource: 'connected' },
  { id: 'inv_hdr_225_exhaust_fan', key: 'exhaustFan225', label: '225 mm Exhaust Fan', type: 'number', group: 'fan', minWidth: 'min-w-[104px]', isBuiltIn: true, defaultWattage: 80, airDeliveryCfm: 350, diameterMm: 225, defaultPowerSource: 'connected' },
  { id: 'inv_hdr_300_exhaust_fan', key: 'exhaustFan300', label: '300 mm Exhaust Fan', type: 'number', group: 'fan', minWidth: 'min-w-[104px]', isBuiltIn: true, defaultWattage: 110, airDeliveryCfm: 650, diameterMm: 300, defaultPowerSource: 'connected' },

  // Socket Load (auto-renumbered S1..Sn)
  { id: 'inv_hdr_5a_on_board', key: 'socket5aOnBoard', label: '5A on board', type: 'number', group: 'socket', minWidth: 'min-w-[88px]', isBuiltIn: true, defaultWattage: 100, defaultPowerSource: 'socket_5a' },
  { id: 'inv_hdr_2x5a', key: 'socket2x5a', label: '2x5a', type: 'number', group: 'socket', minWidth: 'min-w-[122px]', isBuiltIn: true, defaultWattage: 200, defaultPowerSource: 'raw' },
  { id: 'inv_hdr_20a', key: 'socket20a', label: '20A', type: 'number', group: 'socket', minWidth: 'min-w-[122px]', isBuiltIn: true, defaultWattage: 500, defaultPowerSource: 'raw' },
  { id: 'inv_hdr_computer_board', key: 'computerBoard', label: 'computer board', type: 'number', group: 'socket', minWidth: 'min-w-[126px]', isBuiltIn: true, defaultWattage: 500, defaultPowerSource: 'raw' },
  { id: 'inv_hdr_3x20a', key: 'socket3x20a', label: '3x20A', type: 'number', group: 'socket', minWidth: 'min-w-[122px]', isBuiltIn: true, defaultWattage: 1500, defaultPowerSource: 'raw' },

  // AC standalone (auto-renumbered AC1..ACn)
  { id: 'inv_hdr_no_of_ac', key: 'noOfAc', label: 'no of AC', type: 'number', group: 'ac', minWidth: 'min-w-[122px]', isBuiltIn: true, defaultWattage: 1500, defaultPowerSource: 'raw', pdfReferenceNote: 'Formula: Tonnage × 1500 W/ton × No. of AC' },
  { id: 'inv_hdr_tonnage', key: 'tonnage', label: 'Tonnage', type: 'number', group: 'ac', minWidth: 'min-w-[90px]', isBuiltIn: true },
];

export interface PersistedCustomColumn {
  id: string;
  key: string;
  label: string;
  group: InventoryLoadGroup;
  defaultWattage: number;
  lumenPerWatt?: number;
  mountingType?: string;
  airDeliveryCfm?: number;
  diameterMm?: number;
  defaultPowerSource?: ColumnDefaultPowerSource;
  createdAt: number;
}

export interface PersistedInventorySchema {
  deletedBuiltInKeys: string[];
  customColumns: PersistedCustomColumn[];
}

export const DEFAULT_PERSISTED_SCHEMA: PersistedInventorySchema = {
  deletedBuiltInKeys: [],
  customColumns: [],
};

export function loadPersistedInventorySchema(): PersistedInventorySchema {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_INVENTORY_SCHEMA);
    if (!raw) return DEFAULT_PERSISTED_SCHEMA;
    const parsed = JSON.parse(raw) as Partial<PersistedInventorySchema>;
    return {
      deletedBuiltInKeys: Array.isArray(parsed.deletedBuiltInKeys)
        ? parsed.deletedBuiltInKeys.filter((k) => typeof k === 'string')
        : [],
      customColumns: Array.isArray(parsed.customColumns)
        ? parsed.customColumns.filter(
            (c): c is PersistedCustomColumn =>
              Boolean(c && typeof c.key === 'string' && typeof c.label === 'string' && c.group)
          )
        : [],
    };
  } catch {
    return DEFAULT_PERSISTED_SCHEMA;
  }
}

export function savePersistedInventorySchema(schema: PersistedInventorySchema): void {
  try {
    localStorage.setItem(STORAGE_KEY_INVENTORY_SCHEMA, JSON.stringify(schema));
  } catch (e) {
    console.error('Failed to persist inventory schema:', e);
  }
}

export function formatBadgeRange(cols: InventoryColumn[], prefix = '#'): string {
  if (cols.length === 0) return 'None';
  if (cols.length === 1) return `${prefix}${cols[0].badgeId}`;
  return `${prefix}${cols[0].badgeId}–${prefix}${cols[cols.length - 1].badgeId}`;
}

export interface ResolvedInventorySchema {
  coreCols: InventoryColumn[];
  luxCols: InventoryColumn[];
  hvacCols: InventoryColumn[];
  lightCols: InventoryColumn[];
  fanCols: InventoryColumn[];
  socketCols: InventoryColumn[];
  acCols: InventoryColumn[];
  loadCols: InventoryColumn[];
  pointCols: InventoryColumn[]; // Light + Fan
  powerToggleCols: InventoryColumn[]; // Socket (excl. 5A on board) + AC (excl. tonnage)
  allCols: InventoryColumn[];
  byKey: Record<string, InventoryColumn>;
  byId: Record<string, InventoryColumn>;
  deletedBuiltInKeys: Set<string>;
  deletedBuiltInCount: number;
  getBadge: (key: string, fallback?: string) => string;
  getGroupCols: (group: InventoryColumnGroup) => InventoryColumn[];
  getNextBadgeId: (group: InventoryLoadGroup) => string;
  // Dynamic range strings for cross-app formulas, headers, and tooltips
  lightRange: string;
  fanRange: string;
  socketRange: string;
  acRange: string;
  connectedRangeLabel: string;
  rawEmgRangeLabel: string;
  socket5aBadge: string;
  acQtyBadge: string;
  acTonnageBadge: string;
  acFormulaLabel: string;
}

function getPrefixForGroup(group: InventoryColumnGroup): string {
  switch (group) {
    case 'lux':
      return 'LX';
    case 'hvac':
      return 'HV';
    case 'light':
      return 'L';
    case 'fan':
      return 'F';
    case 'socket':
      return 'S';
    case 'ac':
      return 'AC';
    default:
      return 'H';
  }
}

export function resolveInventorySchema(
  persisted: PersistedInventorySchema = DEFAULT_PERSISTED_SCHEMA
): ResolvedInventorySchema {
  const deletedSet = new Set(persisted.deletedBuiltInKeys);

  const grouped: Record<InventoryColumnGroup, InventoryColumn[]> = {
    core: [],
    lux: [],
    hvac: [],
    light: [],
    fan: [],
    socket: [],
    ac: [],
  };

  // Add active built-in columns
  for (const def of BUILT_IN_COLUMN_DEFS) {
    if (deletedSet.has(def.key) && (def.group === 'light' || def.group === 'fan' || def.group === 'socket' || def.group === 'ac')) {
      continue;
    }
    const col: InventoryColumn = {
      id: def.id,
      badgeId: def.fixedBadgeId || '',
      key: def.key,
      label: def.label,
      type: def.type,
      group: def.group,
      minWidth: def.minWidth,
      isBuiltIn: true,
      isCustom: false,
      isComputed: def.isComputed,
      defaultWattage: def.defaultWattage,
      lumenPerWatt: def.lumenPerWatt,
      mountingType: def.mountingType,
      airDeliveryCfm: def.airDeliveryCfm,
      diameterMm: def.diameterMm,
      defaultPowerSource: def.defaultPowerSource,
      pdfReferenceNote: def.pdfReferenceNote,
    };
    grouped[def.group].push(col);
  }

  // Append custom columns to their respective load groups
  for (const custom of persisted.customColumns) {
    if (!grouped[custom.group]) continue;
    const isPowerToggle =
      (custom.group === 'socket' && custom.defaultPowerSource !== 'connected' && custom.defaultPowerSource !== 'socket_5a') ||
      custom.group === 'ac';
    grouped[custom.group].push({
      id: custom.id,
      badgeId: '',
      key: custom.key,
      label: custom.label,
      type: 'number',
      group: custom.group,
      minWidth: isPowerToggle ? 'min-w-[122px]' : 'min-w-[100px]',
      isBuiltIn: false,
      isCustom: true,
      defaultWattage: custom.defaultWattage,
      lumenPerWatt: custom.lumenPerWatt,
      mountingType: custom.mountingType,
      airDeliveryCfm: custom.airDeliveryCfm,
      diameterMm: custom.diameterMm,
      defaultPowerSource:
        custom.defaultPowerSource ||
        (custom.group === 'light' || custom.group === 'fan' ? 'connected' : 'raw'),
    });
  }

  // Deterministically assign prefixed badge IDs inside every group except core
  for (const group of GROUP_ORDER) {
    if (group === 'core') continue;
    const prefix = getPrefixForGroup(group);
    grouped[group] = grouped[group].map((col, idx) => ({
      ...col,
      badgeId: `${prefix}${idx + 1}`,
    }));
  }

  const allCols: InventoryColumn[] = GROUP_ORDER.flatMap((g) => grouped[g]);
  const loadCols: InventoryColumn[] = [
    ...grouped.light,
    ...grouped.fan,
    ...grouped.socket,
    ...grouped.ac,
  ];
  const pointCols: InventoryColumn[] = [...grouped.light, ...grouped.fan];

  const powerToggleCols: InventoryColumn[] = [
    ...grouped.socket.filter(
      (c) =>
        c.key !== 'socket5aOnBoard' &&
        (c.defaultPowerSource === 'raw' || c.defaultPowerSource === 'emergency' || !c.defaultPowerSource)
    ),
    ...grouped.ac.filter((c) => c.key !== 'tonnage'),
  ];

  const byKey: Record<string, InventoryColumn> = {};
  const byId: Record<string, InventoryColumn> = {};
  for (const col of allCols) {
    byKey[col.key] = col;
    byId[col.id] = col;
  }

  const lightRange = formatBadgeRange(grouped.light, '');
  const fanRange = formatBadgeRange(grouped.fan, '');
  const socketRange = formatBadgeRange(grouped.socket, '');
  const acRange = formatBadgeRange(grouped.ac, '');

  const connectedParts: string[] = [];
  if (grouped.light.length > 0) connectedParts.push(lightRange);
  if (grouped.fan.length > 0) connectedParts.push(fanRange);
  const connectedRangeLabel = connectedParts.length > 0 ? connectedParts.join(', ') : 'None';

  const rawEmgParts: string[] = [];
  const socketPowerCols = powerToggleCols.filter((c) => c.group === 'socket');
  const acPowerCols = powerToggleCols.filter((c) => c.group === 'ac');
  if (socketPowerCols.length > 0) rawEmgParts.push(formatBadgeRange(socketPowerCols, ''));
  if (acPowerCols.length > 0) rawEmgParts.push(formatBadgeRange(acPowerCols, ''));
  const rawEmgRangeLabel = rawEmgParts.length > 0 ? rawEmgParts.join(', ') : 'None';

  const socket5aBadge = byKey.socket5aOnBoard?.badgeId || 'S1';
  const acQtyBadge = byKey.noOfAc?.badgeId || '';
  const acTonnageBadge = byKey.tonnage?.badgeId || '';
  const acFormulaLabel =
    acQtyBadge && acTonnageBadge
      ? `${acTonnageBadge} × W/ton × ${acQtyBadge}`
      : acRange !== 'None'
      ? acRange
      : 'AC';

  return {
    coreCols: grouped.core,
    luxCols: grouped.lux,
    hvacCols: grouped.hvac,
    lightCols: grouped.light,
    fanCols: grouped.fan,
    socketCols: grouped.socket,
    acCols: grouped.ac,
    loadCols,
    pointCols,
    powerToggleCols,
    allCols,
    byKey,
    byId,
    deletedBuiltInKeys: deletedSet,
    deletedBuiltInCount: deletedSet.size,
    getBadge: (key: string, fallback = '') => byKey[key]?.badgeId || fallback,
    getGroupCols: (group: InventoryColumnGroup) => grouped[group],
    getNextBadgeId: (group: InventoryLoadGroup) =>
      `${LOAD_GROUP_META[group].prefix}${grouped[group].length + 1}`,
    lightRange,
    fanRange,
    socketRange,
    acRange,
    connectedRangeLabel,
    rawEmgRangeLabel,
    socket5aBadge,
    acQtyBadge,
    acTonnageBadge,
    acFormulaLabel,
  };
}

let cachedDefaultSchema: ResolvedInventorySchema | null = null;
export function getDefaultResolvedSchema(): ResolvedInventorySchema {
  if (!cachedDefaultSchema) {
    cachedDefaultSchema = resolveInventorySchema(DEFAULT_PERSISTED_SCHEMA);
  }
  return cachedDefaultSchema;
}

// Legacy static export kept for compatibility with default-order lookups
export const INVENTORY_COLUMNS: InventoryColumn[] = getDefaultResolvedSchema().allCols.filter(
  (c) => !c.isComputed
);

export function getRowCellValue(row: InventoryRow, key: string): string {
  if (BUILT_IN_ROW_KEYS.has(key)) {
    const val = (row as unknown as Record<string, unknown>)[key];
    return typeof val === 'string' ? val : '';
  }
  return row.customValues?.[key] ?? '';
}

export function setRowCellValue(row: InventoryRow, key: string, value: string): InventoryRow {
  if (BUILT_IN_ROW_KEYS.has(key)) {
    return {
      ...row,
      [key]: value,
    };
  }
  return {
    ...row,
    customValues: {
      ...(row.customValues || {}),
      [key]: value,
    },
  };
}

export function getEffectiveColumnLumens(
  col: InventoryColumn,
  luxOverrides?: Partial<Record<string, number>>
): number {
  if (luxOverrides && typeof luxOverrides[col.key] === 'number' && !isNaN(luxOverrides[col.key]!) && luxOverrides[col.key]! >= 0) {
    return luxOverrides[col.key]!;
  }
  if (col.isBuiltIn) {
    // Preserve exact historical defaults for built-in light columns
    switch (col.key) {
      case 'tube20w':
        return 2000;
      case 'tube40w':
        return 4000;
      case 'surfaceLight36w':
        return 3600;
      case 'recessLight20w':
        return 2000;
      case 'recessLight36w':
        return 3600;
      case 'bulbPoint20w':
        return 2000;
    }
  }
  const watts = col.defaultWattage ?? 0;
  const lpw = col.lumenPerWatt ?? 100;
  return watts > 0 && lpw > 0 ? Math.round(watts * lpw) : 0;
}

export function createEmptyRow(defaultFloor = 'Ground Floor'): InventoryRow {
  return {
    id: `inv-row-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    floor: defaultFloor,
    room: '',
    luxCategoryId: '',
    targetLux: '',
    acRequired: 'yes',
    ventType: undefined,
    ceilingHeightFt: '',
    occupants: '',
    exposureType: 'normal',
    powerSources: {},
    customValues: {},
    sqmt: '',
    sqft: '',
    tube20w: '',
    tube40w: '',
    surfaceLight36w: '',
    recessLight20w: '',
    recessLight36w: '',
    ceilingFan1200: '',
    ceilingFan1400: '',
    wallFan400: '',
    exhaustFan225: '',
    exhaustFan300: '',
    bulbPoint20w: '',
    socket5aOnBoard: '',
    socket2x5a: '',
    socket20a: '',
    computerBoard: '',
    socket3x20a: '',
    noOfAc: '',
    tonnage: '',
  };
}
