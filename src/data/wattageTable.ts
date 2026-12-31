import { InventoryRow } from '../types';
import { getLuxReferenceById } from './luxLevels';
import {
  LEGACY_BADGE_TO_KEY,
  ResolvedInventorySchema,
  getDefaultResolvedSchema,
  getRowCellValue,
} from './inventorySchema';

export const FLOOR_OPTIONS: string[] = [
  'Basement-2',
  'Basement-1',
  'Stilt / Parking',
  'Ground Floor',
  '1st Floor',
  '2nd Floor',
  '3rd Floor',
  '4th Floor',
  '5th Floor',
  '6th Floor',
  '7th Floor',
  '8th Floor',
  '9th Floor',
  '10th Floor',
  'Terrace / Roof',
];

export type LoadCategoryGroup = 'connected' | 'socket_5a' | 'raw_emergency';

export interface WattageTableEntry {
  badgeId: string;
  fieldKey: string;
  itemLabel: string;
  sectionGroup: 'light' | 'fan' | 'socket' | 'ac';
  pdfReferenceNote?: string;
  defaultWattage: number;
  group: LoadCategoryGroup;
  isAcPaired?: boolean;
  isCustom?: boolean;
  specBadge?: string;
}

/**
 * Builds the live Wattage Table dynamically from the active InventorySchema.
 * - Light Load (L*) & Fan Load (F*) -> Connected Load * DF (unless overridden)
 * - 5A on board (socket5aOnBoard) -> optional Connected Load toggle
 * - Socket Load (S*) & AC (AC*) -> Raw / Emergency Load * DF (per-room toggle)
 */
export function buildWattageTable(
  schema: ResolvedInventorySchema = getDefaultResolvedSchema()
): WattageTableEntry[] {
  const entries: WattageTableEntry[] = [];

  for (const col of schema.loadCols) {
    if (col.key === 'tonnage') continue; // Paired multiplier for built-in noOfAc

    const isAcPaired = col.key === 'noOfAc';
    const acTonBadge = schema.acTonnageBadge;

    let group: LoadCategoryGroup = 'connected';
    if (col.key === 'socket5aOnBoard' || col.defaultPowerSource === 'socket_5a') {
      group = 'socket_5a';
    } else if (col.group === 'socket' || col.group === 'ac') {
      group =
        col.defaultPowerSource === 'connected' ? 'connected' : 'raw_emergency';
    } else if (col.defaultPowerSource === 'raw' || col.defaultPowerSource === 'emergency') {
      group = 'raw_emergency';
    }

    let specBadge: string | undefined;
    if (col.group === 'light' && (col.lumenPerWatt || col.mountingType)) {
      const parts: string[] = [];
      if (col.mountingType) parts.push(col.mountingType);
      if (col.lumenPerWatt) parts.push(`${col.lumenPerWatt} lm/W`);
      specBadge = parts.join(' · ');
    } else if (col.group === 'fan' && (col.diameterMm || col.airDeliveryCfm)) {
      const parts: string[] = [];
      if (col.diameterMm) parts.push(`${col.diameterMm} mm`);
      if (col.airDeliveryCfm) parts.push(`${Math.round(col.airDeliveryCfm).toLocaleString()} CFM`);
      specBadge = parts.join(' · ');
    }

    entries.push({
      badgeId: col.badgeId,
      fieldKey: col.key,
      itemLabel:
        isAcPaired && acTonBadge
          ? `AC (${acTonBadge} Tonnage × W/ton × ${col.badgeId})`
          : isAcPaired
          ? 'AC (Tonnage × W/ton × Qty)'
          : col.label,
      sectionGroup: col.group as 'light' | 'fan' | 'socket' | 'ac',
      pdfReferenceNote: isAcPaired
        ? acTonBadge
          ? `Formula: ${acTonBadge} (Tonnage) × W/ton × ${col.badgeId} (No. of AC)`
          : 'Formula: Tonnage × W/ton × No. of AC'
        : col.pdfReferenceNote,
      defaultWattage: col.defaultWattage ?? 0,
      group,
      isAcPaired,
      isCustom: col.isCustom,
      specBadge,
    });
  }

  return entries;
}

export const DEFAULT_WATTAGE_TABLE: WattageTableEntry[] = buildWattageTable(
  getDefaultResolvedSchema()
);

export interface BuildingLoadSettings {
  connectedDiversityFactor: number; // Connected Load DF (default 0.7)
  rawDiversityFactor: number; // Raw DF (range 0.5 - 0.7, default 0.5)
  emergencyDiversityFactor: number; // Emergency DF (range 0.5 - 0.7, default 0.7)
  includeH16InConnected: boolean; // Whether 5A on board joins Connected Load
  powerFactor: number; // Default 0.85 for kVA conversion
  wattageOverrides: Record<string, number>; // stable fieldKey (or legacy badgeId migrated on load) -> watts
}

export const DEFAULT_BUILDING_LOAD_SETTINGS: BuildingLoadSettings = {
  connectedDiversityFactor: 0.7,
  rawDiversityFactor: 0.5,
  emergencyDiversityFactor: 0.7,
  includeH16InConnected: false,
  powerFactor: 0.85,
  wattageOverrides: {},
};

/** One-time automatic migration of legacy badge-ID overrides (H05..H21) to stable internal keys. */
export function migrateWattageOverrides(
  overrides: Record<string, number> | undefined
): Record<string, number> {
  if (!overrides || typeof overrides !== 'object') return {};
  const next: Record<string, number> = {};
  for (const [k, v] of Object.entries(overrides)) {
    if (typeof v !== 'number' || isNaN(v) || v < 0) continue;
    const mapped = LEGACY_BADGE_TO_KEY[k] || k;
    next[mapped] = v;
  }
  return next;
}

export function getEntryWattage(entry: WattageTableEntry, settings: BuildingLoadSettings): number {
  const byKey = settings.wattageOverrides[entry.fieldKey];
  if (typeof byKey === 'number' && !isNaN(byKey) && byKey >= 0) {
    return byKey;
  }
  const byBadge = settings.wattageOverrides[entry.badgeId];
  if (typeof byBadge === 'number' && !isNaN(byBadge) && byBadge >= 0) {
    return byBadge;
  }
  return entry.defaultWattage;
}

function nQty(val?: string): number {
  if (!val) return 0;
  const parsed = parseFloat(val);
  return isNaN(parsed) || parsed < 0 ? 0 : parsed;
}

export interface RoomLoadCalc {
  rowId: string;
  floor: string;
  room: string;
  areaSqm: number;
  luxCategoryLabel: string;
  targetLux: number;
  lightingWatts: number;
  connectedWattsH05H15: number;
  connectedWattsH16: number;
  connectedWattsTotal: number;
  connectedDemandWatts: number;
  rawWattsH17H21: number;
  rawDemandWatts: number;
  emergencyWattsH17H21: number;
  emergencyDemandWatts: number;
  totalEmergencyDemandWatts: number;
  totalRawDemandWatts: number;
  totalConnectedWatts: number;
  totalDemandWatts: number;
  acQty: number;
  acTonnagePerUnit: number;
  acWatts: number;
  tonnageRaw: number;
  tonnageEmergency: number;
}

export function computeRoomBuildingLoad(
  row: InventoryRow,
  settings: BuildingLoadSettings,
  schema: ResolvedInventorySchema = getDefaultResolvedSchema()
): RoomLoadCalc {
  const sqmtRaw = nQty(row.sqmt);
  const sqftRaw = nQty(row.sqft);
  const areaSqm = sqmtRaw > 0 ? sqmtRaw : sqftRaw > 0 ? sqftRaw / 10.7639104 : 0;

  const luxRef = getLuxReferenceById(row.luxCategoryId);
  const targetLuxOverride = nQty(row.targetLux);
  const targetLux = targetLuxOverride > 0 ? targetLuxOverride : luxRef ? luxRef.recommendedLux : 0;
  const luxCategoryLabel = luxRef ? `${luxRef.slNo} ${luxRef.label}` : '';

  let lightingWatts = 0;
  let connectedWattsH05H15 = 0;
  let connectedWattsH16 = 0;
  let rawWattsH17H21 = 0;
  let emergencyWattsH17H21 = 0;
  let acWatts = 0;

  const hasAcQtyCol = Boolean(schema.byKey.noOfAc);
  const hasTonnageCol = Boolean(schema.byKey.tonnage);
  const acQty = hasAcQtyCol ? nQty(row.noOfAc) : 0;
  const acTonnagePerUnit = hasTonnageCol ? nQty(row.tonnage) : 0;

  const wattageTable = buildWattageTable(schema);

  for (const entry of wattageTable) {
    const qty = nQty(getRowCellValue(row, entry.fieldKey));
    if (qty <= 0) continue;

    const unitWattage = getEntryWattage(entry, settings);
    // Paired built-in AC formula when both AC qty & Tonnage columns are active
    const watts = entry.isAcPaired
      ? (hasTonnageCol ? acTonnagePerUnit : 1) * unitWattage * qty
      : qty * unitWattage;

    if (entry.sectionGroup === 'ac') {
      acWatts += watts;
    }
    if (entry.sectionGroup === 'light') {
      lightingWatts += watts;
    }

    if (entry.group === 'connected') {
      connectedWattsH05H15 += watts;
    } else if (entry.group === 'socket_5a') {
      connectedWattsH16 += watts;
    } else if (entry.group === 'raw_emergency') {
      const col = schema.byKey[entry.fieldKey];
      const defaultMode = col?.defaultPowerSource === 'emergency' ? 'emergency' : 'raw';
      const override = row.powerSources?.[entry.fieldKey];
      const mode = override === 'emergency' || override === 'raw' ? override : defaultMode;
      if (mode === 'emergency') {
        emergencyWattsH17H21 += watts;
      } else {
        rawWattsH17H21 += watts;
      }
    }
  }

  const connectedWattsTotal =
    connectedWattsH05H15 + (settings.includeH16InConnected ? connectedWattsH16 : 0);
  const connectedDemandWatts = connectedWattsTotal * settings.connectedDiversityFactor;
  const rawDemandWatts = rawWattsH17H21 * settings.rawDiversityFactor;
  const emergencyDemandWatts = emergencyWattsH17H21 * settings.emergencyDiversityFactor;

  const totalEmergencyDemandWatts = connectedDemandWatts + emergencyDemandWatts;
  const totalRawDemandWatts = rawDemandWatts;
  const totalConnectedWatts = connectedWattsTotal + rawWattsH17H21 + emergencyWattsH17H21;
  const totalDemandWatts = totalEmergencyDemandWatts + totalRawDemandWatts;

  const totalRoomTr = hasAcQtyCol && hasTonnageCol ? acTonnagePerUnit * acQty : 0;
  const isAcEmg = row.powerSources?.noOfAc === 'emergency';

  return {
    rowId: row.id,
    floor: row.floor || 'Ground Floor',
    room: row.room || 'Unnamed Room',
    areaSqm,
    luxCategoryLabel,
    targetLux,
    lightingWatts,
    connectedWattsH05H15,
    connectedWattsH16,
    connectedWattsTotal,
    connectedDemandWatts,
    rawWattsH17H21,
    rawDemandWatts,
    emergencyWattsH17H21,
    emergencyDemandWatts,
    totalEmergencyDemandWatts,
    totalRawDemandWatts,
    totalConnectedWatts,
    totalDemandWatts,
    acQty,
    acTonnagePerUnit,
    acWatts,
    tonnageRaw: isAcEmg ? 0 : totalRoomTr,
    tonnageEmergency: isAcEmg ? totalRoomTr : 0,
  };
}
