import { BOQItem, DSRMasterItem, InventoryRow } from '../types';
import {
  DEFAULT_MCBDB_SETTINGS,
  McbDbSettings,
  calculateMcbDbSchedule,
} from './mcbDbCalculator';
import {
  ResolvedInventorySchema,
  getDefaultResolvedSchema,
  getRowCellValue,
} from './inventorySchema';

export type WiringSystemType = 'modular' | 'non-modular';
export type ConduitType = 'pvc' | 'steel';
export type PointGroupType = 'A' | 'B' | 'C';

export interface DsrMappingOptions {
  wiringType: WiringSystemType;
  conduitType: ConduitType;
  pointGroup: PointGroupType;
  includeFanRegulators: boolean;
  includeSwitchBoxes: boolean;
}

export const DEFAULT_DSR_MAPPING_OPTIONS: DsrMappingOptions = {
  wiringType: 'modular',
  conduitType: 'pvc',
  pointGroup: 'A',
  includeFanRegulators: true,
  includeSwitchBoxes: false,
};

export type SuggestionGroup = 'points' | 'inventory' | 'db';

export interface SuggestedDsrRow {
  id: string;
  group: SuggestionGroup;
  badgeCode: string;
  sourceLabel: string;
  sourceDetail: string;
  calculatedQty: number;
  defaultDsrCode: string;
  isSubItemDefault: boolean;
  resolvedDsrCode: string;
  parentCode: string;
  parentDescription: string;
  subItemName?: string;
  category: string;
  chapter: string;
  itemType: string;
  unit: string;
  rate: number;
  isSubItem: boolean;
  foundInCatalog: boolean;
  notes?: string;
}

export interface DsrMappingSummary {
  totalPoints: number;
  pointsBreakdown: {
    badgeId: string;
    label: string;
    qty: number;
  }[];
  totalInventoryUnits: number;
  totalDbBoards: number;
  totalSwitchBoards: number;
  mcbDbResult: ReturnType<typeof calculateMcbDbSchedule>;
  suggestions: SuggestedDsrRow[];
}

export function getPointColumns(
  schema: ResolvedInventorySchema = getDefaultResolvedSchema()
): { key: string; badgeId: string; label: string }[] {
  return schema.pointCols.map((col) => ({
    key: col.key,
    badgeId: col.badgeId,
    label: col.label,
  }));
}

export const POINT_COLUMNS: {
  key: string;
  badgeId: string;
  label: string;
}[] = getPointColumns(getDefaultResolvedSchema());

function num(v?: string): number {
  const n = parseFloat(v || '0');
  return isNaN(n) || n < 0 ? 0 : n;
}

export interface ResolvedCatalogEntry {
  resolvedCode: string;
  parentCode: string;
  parentDescription: string;
  subItemName?: string;
  category: string;
  chapter: string;
  itemType: string;
  unit: string;
  rate: number;
  isSubItem: boolean;
  foundInCatalog: boolean;
}

export function resolveDsrCode(
  code: string,
  catalog: DSRMasterItem[]
): ResolvedCatalogEntry {
  for (const item of catalog) {
    if (item.isDeleted) continue;
    if (item.variants && item.variants.length > 0) {
      const matchedVariant = item.variants.find(
        (v) => !v.isDeleted && v.code === code
      );
      if (matchedVariant) {
        const rateNum = parseFloat(matchedVariant.rate);
        return {
          resolvedCode: matchedVariant.code,
          parentCode: item.c,
          parentDescription: item.d,
          subItemName: matchedVariant.name,
          category: item.g,
          chapter: item.h,
          itemType: item.t,
          unit: matchedVariant.unit || 'Each',
          rate: isNaN(rateNum) ? 0 : rateNum,
          isSubItem: true,
          foundInCatalog: true,
        };
      }
    }
    if (item.c === code) {
      const rateNum = item.r ? parseFloat(item.r) : 0;
      return {
        resolvedCode: item.c,
        parentCode: item.c,
        parentDescription: item.d,
        subItemName: undefined,
        category: item.g,
        chapter: item.h,
        itemType: item.t,
        unit: item.u || 'Each',
        rate: isNaN(rateNum) ? 0 : rateNum,
        isSubItem: false,
        foundInCatalog: true,
      };
    }
  }

  return {
    resolvedCode: code,
    parentCode: code,
    parentDescription: `DSR Item ${code} (Not found in active catalog — pick replacement)`,
    subItemName: undefined,
    category: 'Unmatched',
    chapter: '',
    itemType: '',
    unit: 'Each',
    rate: 0,
    isSubItem: false,
    foundInCatalog: false,
  };
}

export function getPointWiringDsrCode(options: DsrMappingOptions): string {
  const baseCode =
    options.wiringType === 'modular'
      ? options.conduitType === 'steel'
        ? '1.3'
        : '1.10'
      : options.conduitType === 'steel'
      ? '1.1'
      : '1.8';
  const groupIdx = options.pointGroup === 'A' ? '1' : options.pointGroup === 'B' ? '2' : '3';
  return `${baseCode}.${groupIdx}`;
}

function getAcDsrCodeForTonnage(tonnage: number): { code: string; bucketLabel: string } {
  if (tonnage <= 0.85) {
    return { code: '32.2.1', bucketLabel: '0.75 TR Split AC' };
  }
  if (tonnage <= 1.25) {
    return { code: '32.2.2', bucketLabel: '1.0 TR Split AC' };
  }
  if (tonnage <= 1.75) {
    return { code: '32.2.3', bucketLabel: '1.5 TR Split AC' };
  }
  return { code: '32.2.4', bucketLabel: '2.0 TR Split AC' };
}

function getDbDsrCode(category: string, sizeCode: string): string {
  if (category === 'LDB') {
    if (sizeCode.includes('2+4')) return '2.3.1';
    if (sizeCode.includes('2+6')) return '2.3.2';
    if (sizeCode.includes('2+10')) return '2.3.3';
    return '2.3.4';
  }
  if (category === 'Emergency PDB' || category === 'Raw PDB') {
    if (sizeCode.includes('4+12')) return '2.4.1';
    if (sizeCode.includes('4+18')) return '2.4.2';
    return '2.4.3';
  }
  if (category === 'Emergency VTPNDB' || category === 'Raw VTPNDB') {
    if (sizeCode.includes('4+12')) return '2.5.1';
    if (sizeCode.includes('4+24')) return '2.5.2';
    return '2.5.3';
  }
  return '2.3.1';
}

export function buildDsrSuggestions(
  rows: InventoryRow[],
  catalog: DSRMasterItem[],
  options: DsrMappingOptions,
  mcbSettings: McbDbSettings = DEFAULT_MCBDB_SETTINGS,
  overrides: Record<string, string> = {},
  schema: ResolvedInventorySchema = getDefaultResolvedSchema()
): DsrMappingSummary {
  const mcbDbResult = calculateMcbDbSchedule(rows, mcbSettings, schema);
  const activePointCols = getPointColumns(schema);

  // 1. Sum all active inventory columns
  const columnSums: Record<string, number> = {};
  for (const r of rows) {
    for (const col of schema.loadCols) {
      if (col.key === 'tonnage') continue;
      columnSums[col.key] = (columnSums[col.key] || 0) + num(getRowCellValue(r, col.key));
    }
  }

  const pointsBreakdown = activePointCols.map((c) => ({
    badgeId: c.badgeId,
    label: c.label,
    qty: columnSums[c.key] || 0,
  }));
  const totalPoints = pointsBreakdown.reduce((s, p) => s + p.qty, 0);

  const suggestions: SuggestedDsrRow[] = [];

  const pushSuggestion = (params: {
    id: string;
    group: SuggestionGroup;
    badgeCode: string;
    sourceLabel: string;
    sourceDetail: string;
    calculatedQty: number;
    defaultDsrCode: string;
    notes?: string;
  }) => {
    const activeCode = overrides[params.id] || params.defaultDsrCode;
    const resolved = resolveDsrCode(activeCode, catalog);
    suggestions.push({
      id: params.id,
      group: params.group,
      badgeCode: params.badgeCode,
      sourceLabel: params.sourceLabel,
      sourceDetail: params.sourceDetail,
      calculatedQty: params.calculatedQty,
      defaultDsrCode: params.defaultDsrCode,
      isSubItemDefault: params.defaultDsrCode.split('.').length >= 3,
      resolvedDsrCode: resolved.resolvedCode,
      parentCode: resolved.parentCode,
      parentDescription: resolved.parentDescription,
      subItemName: resolved.subItemName,
      category: resolved.category,
      chapter: resolved.chapter,
      itemType: resolved.itemType,
      unit: resolved.unit,
      rate: resolved.rate,
      isSubItem: resolved.isSubItem,
      foundInCatalog: resolved.foundInCatalog,
      notes: params.notes,
    });
  };

  // A. Total Points (Light + Fan) -> Modular vs Non-Modular Point Wiring
  const pointsBadgeCode = schema.connectedRangeLabel !== 'None' ? schema.connectedRangeLabel : 'L/F';
  const pointWiringCode = getPointWiringDsrCode(options);
  pushSuggestion({
    id: 'total-points',
    group: 'points',
    badgeCode: pointsBadgeCode,
    sourceLabel: `Total Point Wiring (${options.wiringType === 'modular' ? 'Modular' : 'Non-Modular / Piano'})`,
    sourceDetail: `${options.conduitType === 'pvc' ? 'PVC' : 'Steel'} Conduit · Group ${options.pointGroup} · Sum of ${pointsBadgeCode}`,
    calculatedQty: totalPoints,
    defaultDsrCode: pointWiringCode,
    notes: `${options.wiringType === 'modular' ? 'Modular' : 'Non-Modular'} point wiring (${totalPoints} points across ${pointsBadgeCode})`,
  });

  // Optional Modular Electronic Fan Regulators when Modular + Ceiling Fans > 0
  const totalCeilingFans = (columnSums.ceilingFan1200 || 0) + (columnSums.ceilingFan1400 || 0);
  const fanRegBadgeParts = [
    schema.byKey.ceilingFan1200?.badgeId,
    schema.byKey.ceilingFan1400?.badgeId,
  ].filter(Boolean);
  if (options.includeFanRegulators && options.wiringType === 'modular' && totalCeilingFans > 0) {
    pushSuggestion({
      id: 'fan-regulators',
      group: 'points',
      badgeCode: fanRegBadgeParts.length > 0 ? fanRegBadgeParts.join('+') : 'F',
      sourceLabel: 'Modular Electronic Fan Regulators',
      sourceDetail: 'For 1200mm + 1400mm Ceiling Fans (2-module stepped regulator)',
      calculatedQty: totalCeilingFans,
      defaultDsrCode: '1.25',
      notes: 'Stepped electronic regulator for ceiling fans',
    });
  }

  // B. Active Inventory Load Items (built-in + custom across L, F, S, AC)
  const builtInMetaMap: Record<
    string,
    { id: string; label: string; detail: string; defaultCode: string }
  > = {
    tube20w: {
      id: 'inv-tube20w',
      label: '20W Tube Light Fitting (4ft)',
      detail: 'Supplying, Installation, Testing & Commissioning of 18–22W LED Batten',
      defaultCode: '8.9.1',
    },
    tube40w: {
      id: 'inv-tube40w',
      label: '40W Tube Light Fitting',
      detail: 'Supplying, Installation, Testing & Commissioning of 40W LED Batten',
      defaultCode: '8.9.4',
    },
    surfaceLight36w: {
      id: 'inv-surface36w',
      label: '36W Surface LED Light',
      detail: 'Supplying, Installation, Testing & Commissioning of 2x2 ft 36W LED Panel',
      defaultCode: '8.6.4',
    },
    recessLight20w: {
      id: 'inv-recess20w',
      label: '20W Recess LED Light',
      detail: 'Supplying, Installation, Testing & Commissioning of 22W LED SMD Downlighter',
      defaultCode: '8.1.5',
    },
    recessLight36w: {
      id: 'inv-recess36w',
      label: '36W Recess LED Light',
      detail: 'Supplying, Installation, Testing & Commissioning of 36W Recess LED Panel',
      defaultCode: '8.6.10',
    },
    bulbPoint20w: {
      id: 'inv-bulb20w',
      label: '20W Bulb Point Fitting',
      detail: 'Installation & Commissioning of wall/ceiling lamp holder/fitting',
      defaultCode: '1.35',
    },
    ceilingFan1200: {
      id: 'inv-fan1200',
      label: '1200mm Ceiling Fan',
      detail: 'SITC of 1200mm BLDC Ceiling Fan (or swap to 1.44 ITC only)',
      defaultCode: '9.2.3',
    },
    ceilingFan1400: {
      id: 'inv-fan1400',
      label: '1400mm Ceiling Fan',
      detail: 'SITC of 1400mm BLDC Ceiling Fan (or swap to 1.44 ITC only)',
      defaultCode: '9.2.4',
    },
    wallFan400: {
      id: 'inv-wallfan400',
      label: '400mm Wall Fan (ITC)',
      detail: 'Installation, Testing & Commissioning of wall bracket / fan fitting',
      defaultCode: '1.35',
    },
    exhaustFan225: {
      id: 'inv-exhaust225',
      label: '225mm Exhaust Fan (ITC)',
      detail: 'Installation, Testing & Commissioning of Exhaust Fan up to 450mm sweep',
      defaultCode: '1.50.1',
    },
    exhaustFan300: {
      id: 'inv-exhaust300',
      label: '300mm Exhaust Fan (ITC)',
      detail: 'Installation, Testing & Commissioning of Exhaust Fan up to 450mm sweep',
      defaultCode: '1.50.1',
    },
    socket5aOnBoard: {
      id: 'inv-socket5a',
      label: `5A Socket on Switch Board (${options.wiringType === 'modular' ? 'Modular' : 'Piano'})`,
      detail: options.wiringType === 'modular' ? 'Modular 3-pin 5/6A socket outlet' : 'Piano 3-pin 5/6A socket outlet',
      defaultCode: options.wiringType === 'modular' ? '1.24.4' : '1.23.4',
    },
    socket2x5a: {
      id: 'inv-socket2x5a',
      label: `2×5A Socket Point (${options.wiringType === 'modular' ? 'Modular' : 'Piano'})`,
      detail:
        options.wiringType === 'modular'
          ? 'GI box + modular plate with 2 nos. 3-pin 5/6A socket & switch'
          : 'Metal box + 2 nos. 5/6A piano switch & socket',
      defaultCode: options.wiringType === 'modular' ? '1.56' : '1.29',
    },
    socket20a: {
      id: 'inv-socket20a',
      label: `20A Power Socket (${options.wiringType === 'modular' ? 'Modular' : 'Piano'})`,
      detail:
        options.wiringType === 'modular'
          ? 'GI box + modular plate with 25A modular socket & SP MCB'
          : 'Metal box + 15/16A piano switch & 6-pin socket',
      defaultCode: options.wiringType === 'modular' ? '1.57' : '1.30',
    },
    computerBoard: {
      id: 'inv-compboard',
      label: `Computer Board (${options.wiringType === 'modular' ? 'Modular' : 'Piano'})`,
      detail:
        options.wiringType === 'modular'
          ? 'GI box + modular plate with dual 5/6A sockets & switch'
          : 'Metal box + piano sockets for workstation',
      defaultCode: options.wiringType === 'modular' ? '1.56' : '1.29',
    },
    socket3x20a: {
      id: 'inv-socket3x20a',
      label: `3×20A Power Socket (${options.wiringType === 'modular' ? 'Modular' : 'Piano'})`,
      detail:
        options.wiringType === 'modular'
          ? '20A 240V SPN industrial socket outlet with MCB (or modular 25A)'
          : '15/16A 6-pin heavy power outlet box',
      defaultCode: options.wiringType === 'modular' ? '2.18' : '1.30',
    },
  };

  for (const col of schema.loadCols) {
    if (col.key === 'noOfAc' || col.key === 'tonnage') continue;
    const builtIn = builtInMetaMap[col.key];
    if (builtIn) {
      pushSuggestion({
        id: builtIn.id,
        group: 'inventory',
        badgeCode: col.badgeId,
        sourceLabel: builtIn.label,
        sourceDetail: builtIn.detail,
        calculatedQty: columnSums[col.key] || 0,
        defaultDsrCode: builtIn.defaultCode,
      });
    } else if (col.isCustom) {
      // Custom added column mapped intelligently by group & mounting type
      let defaultCode = '1.35';
      let detail = `Custom ${col.group} item (${col.defaultWattage ?? 0}W)`;
      if (col.group === 'light') {
        const m = (col.mountingType || '').toLowerCase();
        if (m.includes('recess')) defaultCode = '8.1.5';
        else if (m.includes('surface')) defaultCode = '8.6.4';
        else if (m.includes('batten') || m.includes('tube')) defaultCode = '8.9.1';
        else defaultCode = '1.35';
        detail = `${col.mountingType || 'Light'} · ${col.defaultWattage ?? 0}W · ${col.lumenPerWatt ?? 100} lm/W (${Math.round((col.defaultWattage ?? 0) * (col.lumenPerWatt ?? 100))} lm)`;
      } else if (col.group === 'fan') {
        defaultCode = (col.label || '').toLowerCase().includes('exhaust') ? '1.50.1' : '9.2.3';
        detail = `${col.diameterMm ? `${col.diameterMm}mm dia · ` : ''}${col.airDeliveryCfm ? `${Math.round(col.airDeliveryCfm).toLocaleString()} CFM · ` : ''}${col.defaultWattage ?? 0}W`;
      } else if (col.group === 'socket') {
        defaultCode = options.wiringType === 'modular' ? '1.57' : '1.30';
        detail = `Custom socket · ${col.defaultWattage ?? 0}W`;
      } else if (col.group === 'ac') {
        defaultCode = '32.2.3';
        detail = `Custom AC unit · ${col.defaultWattage ?? 0}W`;
      }
      pushSuggestion({
        id: `inv-${col.key}`,
        group: 'inventory',
        badgeCode: col.badgeId,
        sourceLabel: col.label,
        sourceDetail: detail,
        calculatedQty: columnSums[col.key] || 0,
        defaultDsrCode: defaultCode,
      });
    }
  }

  // AC Units grouped by Tonnage (built-in noOfAc & tonnage)
  const acBadgePair =
    schema.acQtyBadge && schema.acTonnageBadge
      ? `${schema.acQtyBadge}/${schema.acTonnageBadge}`
      : schema.acQtyBadge || 'AC';
  if (schema.byKey.noOfAc) {
    const acBuckets = new Map<string, { code: string; bucketLabel: string; count: number; tonDetails: string[] }>();
    for (const r of rows) {
      const acQty = num(r.noOfAc);
      if (acQty <= 0) continue;
      const ton = schema.byKey.tonnage && num(r.tonnage) > 0 ? num(r.tonnage) : 1.5;
      const { code, bucketLabel } = getAcDsrCodeForTonnage(ton);
      const existing = acBuckets.get(code);
      if (existing) {
        existing.count += acQty;
        existing.tonDetails.push(`${acQty}×${ton}TR`);
      } else {
        acBuckets.set(code, {
          code,
          bucketLabel,
          count: acQty,
          tonDetails: [`${acQty}×${ton}TR`],
        });
      }
    }

    if (acBuckets.size === 0) {
      pushSuggestion({
        id: 'inv-ac-none',
        group: 'inventory',
        badgeCode: acBadgePair,
        sourceLabel: 'Air Conditioner Units (1.5 TR Split AC)',
        sourceDetail: 'No AC units entered in Inventory yet',
        calculatedQty: 0,
        defaultDsrCode: '32.2.3',
      });
    } else {
      Array.from(acBuckets.values()).forEach((bucket) => {
        pushSuggestion({
          id: `inv-ac-${bucket.code}`,
          group: 'inventory',
          badgeCode: acBadgePair,
          sourceLabel: `Air Conditioner · ${bucket.bucketLabel}`,
          sourceDetail: `Grouped from ${acBadgePair} (${bucket.tonDetails.join(', ')})`,
          calculatedQty: bucket.count,
          defaultDsrCode: bucket.code,
          notes: `${bucket.bucketLabel} (${bucket.tonDetails.join(', ')})`,
        });
      });
    }
  }

  // C. Distribution Boards & Switch Boards from MCBDB Schedule
  if (mcbDbResult.grandTotals.switchBoards > 0 || options.includeSwitchBoxes) {
    pushSuggestion({
      id: 'db-switchboards',
      group: 'db',
      badgeCode: 'SB',
      sourceLabel: `Room Switch Boards (${options.wiringType === 'modular' ? 'Modular GI Box' : 'Metal Box'})`,
      sourceDetail: `Calculated from Rule 1: ${mcbDbResult.grandTotals.switchBoards} switch boards across rooms`,
      calculatedQty: mcbDbResult.grandTotals.switchBoards,
      defaultDsrCode: options.wiringType === 'modular' ? '1.31' : '1.29',
      notes: 'Switch board enclosure / plate (verify if separate from point wiring)',
    });
  }

  for (const db of mcbDbResult.boqTotals) {
    const dbCode = getDbDsrCode(db.category, db.sizeCode);
    const idSlug = `db-${db.category.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${db.sizeCode
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')}`;
    pushSuggestion({
      id: idSlug,
      group: 'db',
      badgeCode: db.category.includes('VTPNDB')
        ? 'VTPNDB'
        : db.category.includes('PDB')
        ? 'PDB'
        : 'LDB',
      sourceLabel: `${db.category} · ${db.sizeCode}`,
      sourceDetail: `Incoming: ${db.incomingType} · MCBDB Floor Schedule Total`,
      calculatedQty: db.totalQty,
      defaultDsrCode: dbCode,
      notes: `${db.category} (${db.sizeCode}, ${db.incomingType})`,
    });
  }

  const totalInventoryUnits = suggestions
    .filter((s) => s.group === 'inventory')
    .reduce((sum, s) => sum + s.calculatedQty, 0);

  const totalDbBoards = mcbDbResult.boqTotals.reduce((sum, b) => sum + b.totalQty, 0);

  return {
    totalPoints,
    pointsBreakdown,
    totalInventoryUnits,
    totalDbBoards,
    totalSwitchBoards: mcbDbResult.grandTotals.switchBoards,
    mcbDbResult,
    suggestions,
  };
}

export interface ApprovedSuggestionInput {
  row: SuggestedDsrRow;
  qty: number;
}

/**
 * Merges / upserts approved DSR suggestion rows into BOQItem[].
 * Aggregates quantities if multiple approved rows resolve to the same DSR itemCode (e.g., Emg PDB 4+12 + Raw PDB 4+12 -> 2.4.1).
 */
export function buildBoqItemsFromApproved(
  approvedRows: ApprovedSuggestionInput[],
  catalog: DSRMasterItem[]
): BOQItem[] {
  const aggregated = new Map<
    string,
    {
      itemCode: string;
      qty: number;
      sources: string[];
    }
  >();

  for (const { row, qty } of approvedRows) {
    if (qty <= 0 || !row.foundInCatalog) continue;
    const code = row.resolvedDsrCode;
    const existing = aggregated.get(code);
    const labelWithQty = `${row.sourceLabel} (${qty})`;
    if (existing) {
      existing.qty += qty;
      existing.sources.push(labelWithQty);
    } else {
      aggregated.set(code, {
        itemCode: code,
        qty,
        sources: [labelWithQty],
      });
    }
  }

  const result: BOQItem[] = [];
  for (const entry of aggregated.values()) {
    const resolved = resolveDsrCode(entry.itemCode, catalog);
    if (!resolved.foundInCatalog) continue;
    const desc = resolved.isSubItem && resolved.subItemName
      ? `${resolved.parentDescription} — Sub-item: ${resolved.subItemName}`
      : resolved.parentDescription;

    result.push({
      id: `boq-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      itemCode: resolved.resolvedCode,
      parentCode: resolved.parentCode,
      parentDescription: resolved.parentDescription,
      subItemName: resolved.subItemName,
      description: desc,
      fullSpecification: resolved.parentDescription,
      category: resolved.category,
      chapter: resolved.chapter,
      itemType: resolved.itemType,
      unit: resolved.unit,
      rate: resolved.rate,
      quantity: entry.qty,
      lineTotal: entry.qty * resolved.rate,
      isSubItem: resolved.isSubItem,
      notes: `From Inventory/MCBDB: ${entry.sources.join(' + ')}`,
    });
  }

  return result;
}

export interface SearchableCatalogChoice {
  code: string;
  parentCode: string;
  label: string;
  subName?: string;
  unit: string;
  rate: number;
  category: string;
  searchBlob: string;
}

export function flattenCatalogForPicker(catalog: DSRMasterItem[]): SearchableCatalogChoice[] {
  const out: SearchableCatalogChoice[] = [];
  for (const item of catalog) {
    if (item.isDeleted) continue;
    if (item.variants && item.variants.length > 0) {
      for (const v of item.variants) {
        if (v.isDeleted) continue;
        const rateNum = parseFloat(v.rate);
        out.push({
          code: v.code,
          parentCode: item.c,
          label: item.d,
          subName: v.name,
          unit: v.unit || 'Each',
          rate: isNaN(rateNum) ? 0 : rateNum,
          category: item.g,
          searchBlob: `${v.code} ${item.c} ${v.name} ${item.d} ${item.g} ${item.h} ${item.t}`.toLowerCase(),
        });
      }
    } else if (item.r) {
      const rateNum = parseFloat(item.r);
      out.push({
        code: item.c,
        parentCode: item.c,
        label: item.d,
        subName: undefined,
        unit: item.u || 'Each',
        rate: isNaN(rateNum) ? 0 : rateNum,
        category: item.g,
        searchBlob: `${item.c} ${item.d} ${item.g} ${item.h} ${item.t}`.toLowerCase(),
      });
    }
  }
  return out;
}
