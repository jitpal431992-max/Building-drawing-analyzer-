import { InventoryColumn, InventoryRow } from '../types';
import luxLevelsData from './luxLevelsData.json';
import {
  ResolvedInventorySchema,
  getDefaultResolvedSchema,
  getEffectiveColumnLumens,
  getRowCellValue,
  setRowCellValue,
} from './inventorySchema';

export interface LuxLevelReference {
  id: string;
  buildingGroup: string;
  slNo: string;
  label: string;
  luxDisplay: string;
  minLux: number;
  maxLux: number;
  recommendedLux: number;
  isSpecialLighting?: boolean;
}

export const LUX_BUILDING_GROUPS: readonly string[] = luxLevelsData.buildingGroups;

export const IS_3646_LUX_REFERENCES: LuxLevelReference[] =
  luxLevelsData.references as LuxLevelReference[];

// Backward-compatibility mapping for legacy IS:3646 (1966) IDs persisted in localStorage
const LEGACY_LUX_ID_MAP: Record<string, string> = luxLevelsData.legacyIdMap;

// O(1) lookup index built once on module load
const LUX_REFERENCE_BY_ID = new Map<string, LuxLevelReference>(
  IS_3646_LUX_REFERENCES.map((ref) => [ref.id, ref])
);

export function resolveLuxReferenceId(id?: string): string {
  if (!id) return '';
  return LEGACY_LUX_ID_MAP[id] || id;
}

export function getLuxReferenceById(id?: string): LuxLevelReference | undefined {
  if (!id) return undefined;
  const resolved = resolveLuxReferenceId(id);
  return LUX_REFERENCE_BY_ID.get(resolved);
}

export type LightingFixtureKey = string;

export const LIGHTING_FIXTURE_KEYS: string[] = [
  'tube20w',
  'tube40w',
  'surfaceLight36w',
  'recessLight20w',
  'recessLight36w',
  'bulbPoint20w',
];

export function getLightingFixtureOptions(
  schema: ResolvedInventorySchema = getDefaultResolvedSchema()
): { key: string; badgeId: string; label: string }[] {
  return schema.lightCols.map((col) => ({
    key: col.key,
    badgeId: col.badgeId,
    label: col.label,
  }));
}

export const LIGHTING_FIXTURE_OPTIONS: { key: LightingFixtureKey; badgeId: string; label: string }[] =
  getLightingFixtureOptions(getDefaultResolvedSchema());

export interface LuxCalculationSettings {
  utilizationFactor: number;
  maintenanceFactor: number;
  lumenPer20wTube: number;
  lumenPer40wTube: number;
  lumenPer36wSurface: number;
  lumenPer20wRecess: number;
  lumenPer36wRecess: number;
  lumenPer20wBulb: number;
  autoFillLightsFromLux: boolean;
  preferredFixtureKey: LightingFixtureKey;
}

export const DEFAULT_LUX_SETTINGS: LuxCalculationSettings = {
  utilizationFactor: 0.8,
  maintenanceFactor: 0.8,
  lumenPer20wTube: 2000,
  lumenPer40wTube: 4000,
  lumenPer36wSurface: 3600,
  lumenPer20wRecess: 2000,
  lumenPer36wRecess: 3600,
  lumenPer20wBulb: 2000,
  autoFillLightsFromLux: true,
  preferredFixtureKey: 'surfaceLight36w',
};

export interface RowLuxCalc {
  areaSqm: number;
  targetLux: number;
  rawLuxAreaLumens: number;
  requiredDesignLumens: number;
  installedLumens: number;
  achievedLux: number;
  luxGap: number;
  lumenGap: number;
  luxRefLabel: string;
}

function nLuxVal(v?: string): number {
  if (!v) return 0;
  const n = parseFloat(v);
  return isNaN(n) || n < 0 ? 0 : n;
}

function buildBuiltInLumenOverrides(settings: LuxCalculationSettings): Record<string, number> {
  return {
    tube20w: settings.lumenPer20wTube,
    tube40w: settings.lumenPer40wTube,
    surfaceLight36w: settings.lumenPer36wSurface,
    recessLight20w: settings.lumenPer20wRecess,
    recessLight36w: settings.lumenPer36wRecess,
    bulbPoint20w: settings.lumenPer20wBulb,
  };
}

export function getFixtureLumens(
  key: LightingFixtureKey,
  settings: LuxCalculationSettings,
  schema: ResolvedInventorySchema = getDefaultResolvedSchema()
): number {
  const overrides = buildBuiltInLumenOverrides(settings);
  const col: InventoryColumn | undefined = schema.byKey[key];
  if (col) {
    const val = getEffectiveColumnLumens(col, overrides);
    return val > 0 ? val : 2000;
  }
  switch (key) {
    case 'tube20w':
      return settings.lumenPer20wTube > 0 ? settings.lumenPer20wTube : 2000;
    case 'tube40w':
      return settings.lumenPer40wTube > 0 ? settings.lumenPer40wTube : 4000;
    case 'surfaceLight36w':
      return settings.lumenPer36wSurface > 0 ? settings.lumenPer36wSurface : 3600;
    case 'recessLight20w':
      return settings.lumenPer20wRecess > 0 ? settings.lumenPer20wRecess : 2000;
    case 'recessLight36w':
      return settings.lumenPer36wRecess > 0 ? settings.lumenPer36wRecess : 3600;
    case 'bulbPoint20w':
      return settings.lumenPer20wBulb > 0 ? settings.lumenPer20wBulb : 2000;
    default:
      return 2000;
  }
}

export function computeRowLux(
  row: InventoryRow,
  settings: LuxCalculationSettings,
  schema: ResolvedInventorySchema = getDefaultResolvedSchema()
): RowLuxCalc {
  const sqmtVal = nLuxVal(row.sqmt);
  const sqftVal = nLuxVal(row.sqft);
  const areaSqm = sqmtVal > 0 ? sqmtVal : sqftVal > 0 ? sqftVal / 10.7639104 : 0;

  const ref = getLuxReferenceById(row.luxCategoryId);
  const overrideLux = nLuxVal(row.targetLux);
  const targetLux = overrideLux > 0 ? overrideLux : ref ? ref.recommendedLux : 0;

  const uf = settings.utilizationFactor > 0 ? settings.utilizationFactor : 0.8;
  const mf = settings.maintenanceFactor > 0 ? settings.maintenanceFactor : 0.8;

  const rawLuxAreaLumens = areaSqm * targetLux;
  const requiredDesignLumens = rawLuxAreaLumens > 0 ? rawLuxAreaLumens / (uf * mf) : 0;

  const overrides = buildBuiltInLumenOverrides(settings);
  let installedLumens = 0;
  for (const col of schema.lightCols) {
    const qty = nLuxVal(getRowCellValue(row, col.key));
    if (qty <= 0) continue;
    installedLumens += qty * getEffectiveColumnLumens(col, overrides);
  }

  const achievedLux = areaSqm > 0 ? (installedLumens * uf * mf) / areaSqm : 0;
  const luxGap = achievedLux - targetLux;
  const lumenGap = requiredDesignLumens - installedLumens;

  return {
    areaSqm,
    targetLux,
    rawLuxAreaLumens,
    requiredDesignLumens,
    installedLumens,
    achievedLux,
    luxGap,
    lumenGap,
    luxRefLabel: ref ? `${ref.slNo} ${ref.label} (${ref.luxDisplay} lx)` : 'Not selected',
  };
}

export function hasManualLightingValues(
  row: InventoryRow,
  schema: ResolvedInventorySchema = getDefaultResolvedSchema()
): boolean {
  if (row.luxAutoSynced) return false;
  return schema.lightCols.some((col) => nLuxVal(getRowCellValue(row, col.key)) > 0);
}

export function applyLuxLightsToRow(
  row: InventoryRow,
  settings: LuxCalculationSettings,
  options?: { force?: boolean },
  schema: ResolvedInventorySchema = getDefaultResolvedSchema()
): InventoryRow {
  const force = Boolean(options?.force);
  if (!force && !settings.autoFillLightsFromLux) return row;
  if (!force && hasManualLightingValues(row, schema)) return row;
  if (schema.lightCols.length === 0) return row;

  const sqmtVal = nLuxVal(row.sqmt);
  const sqftVal = nLuxVal(row.sqft);
  const areaSqm = sqmtVal > 0 ? sqmtVal : sqftVal > 0 ? sqftVal / 10.7639104 : 0;

  const ref = getLuxReferenceById(row.luxCategoryId);
  const overrideLux = nLuxVal(row.targetLux);
  const targetLux = overrideLux > 0 ? overrideLux : ref ? ref.recommendedLux : 0;

  let nextRow: InventoryRow = row;
  for (const col of schema.lightCols) {
    nextRow = setRowCellValue(nextRow, col.key, '');
  }

  if (areaSqm <= 0 || targetLux <= 0) {
    if (row.luxAutoSynced || force) {
      return {
        ...nextRow,
        luxAutoSynced: Boolean(ref),
      };
    }
    return row;
  }

  const uf = settings.utilizationFactor > 0 ? settings.utilizationFactor : 0.8;
  const mf = settings.maintenanceFactor > 0 ? settings.maintenanceFactor : 0.8;
  const requiredDesignLumens = (areaSqm * targetLux) / (uf * mf);
  const fixtureKey =
    schema.byKey[settings.preferredFixtureKey]?.group === 'light'
      ? settings.preferredFixtureKey
      : schema.lightCols[0].key;
  const fixtureLumens = getFixtureLumens(fixtureKey, settings, schema);
  const qty = Math.max(1, Math.ceil(requiredDesignLumens / fixtureLumens));

  nextRow = setRowCellValue(nextRow, fixtureKey, String(qty));
  return {
    ...nextRow,
    luxAutoSynced: true,
  };
}
