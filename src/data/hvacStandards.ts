import { CoolingExposureType, InventoryRow, VentilationRoomType } from '../types';
import { getLuxReferenceById, resolveLuxReferenceId } from './luxLevels';
import hvacStandardsData from './hvacStandardsData.json';
import {
  ResolvedInventorySchema,
  getDefaultResolvedSchema,
  getRowCellValue,
} from './inventorySchema';

export interface HvacDesignSettings {
  defaultHeightFt: number;
  generalAch: number;
  toiletAch: number;
  kitchenLabAch: number;
  maxAreaPer1200FanSqm: number;
  maxAreaPer1400FanSqm: number;
  cfm225Exhaust: number;
  cfm300Exhaust: number;
  keepFansInAcRoom: boolean;
  btuPerPerson: number;
  wattsPerComputerBoard: number;
  safetyFactorPct: number;
  preferredAcUnitTr: number; // 0 = Auto optimal split/cassette sizing
}

export const DEFAULT_HVAC_SETTINGS: HvacDesignSettings =
  hvacStandardsData.defaultSettings as HvacDesignSettings;

export interface ExposurePreset {
  id: CoolingExposureType;
  label: string;
  shortLabel: string;
  btuPerSqft: number;
  notes: string;
}

export const EXPOSURE_PRESETS: ExposurePreset[] =
  hvacStandardsData.exposurePresets as ExposurePreset[];

const EXPOSURE_PRESET_BY_ID = new Map<string, ExposurePreset>(
  EXPOSURE_PRESETS.map((preset) => [preset.id, preset])
);

export interface CoolingChartRefRow {
  areaSqft: number;
  areaSqm: number;
  normalBtu: number;
  normalTr: number;
  sunnyTr: number;
  denseTr: number;
  suggestedAc: string;
}

export const COOLING_LOAD_REFERENCE_CHART: CoolingChartRefRow[] =
  hvacStandardsData.coolingLoadReferenceChart as CoolingChartRefRow[];

export interface FanExhaustSpecRow {
  badge: string;
  key: string;
  item: string;
  airDeliveryCfm: string;
  diameterMm?: number;
  coverage: string;
  application: string;
}

const BUILT_IN_FAN_SPECS: Record<string, { coverage: string; application: string }> =
  hvacStandardsData.builtInFanSpecs;

export function getFanExhaustSpecs(
  schema: ResolvedInventorySchema = getDefaultResolvedSchema()
): FanExhaustSpecRow[] {
  return schema.fanCols.map((col) => {
    const builtInMeta = BUILT_IN_FAN_SPECS[col.key];
    const cfm = col.airDeliveryCfm ?? 0;
    const cmm = cfm > 0 ? Math.round(cfm / 35.3147) : 0;
    const cfmText =
      cfm > 0 ? `${Math.round(cfm).toLocaleString()} CFM (${cmm.toLocaleString()} CMM)` : 'Custom';
    const diaText = col.diameterMm ? `${col.diameterMm} mm dia` : 'Custom fan';
    return {
      badge: col.badgeId,
      key: col.key,
      item: col.label,
      airDeliveryCfm: cfmText,
      diameterMm: col.diameterMm,
      coverage: builtInMeta ? builtInMeta.coverage : diaText,
      application: builtInMeta
        ? builtInMeta.application
        : `Custom fan (${diaText}${col.defaultWattage ? `, ${col.defaultWattage}W` : ''})`,
    };
  });
}

export const FAN_EXHAUST_SPECS: FanExhaustSpecRow[] = getFanExhaustSpecs(
  getDefaultResolvedSchema()
);

export function inferVentTypeFromRoom(roomName?: string, luxCategoryId?: string): VentilationRoomType {
  const name = (roomName || '').toLowerCase();
  const ref = getLuxReferenceById(luxCategoryId);
  const resolvedId = resolveLuxReferenceId(luxCategoryId);
  const combinedText = `${name} ${ref?.label || ''} ${ref?.buildingGroup || ''}`.toLowerCase();

  if (
    resolvedId === 'home-bathroom' ||
    resolvedId === 'hotel-bathroom' ||
    resolvedId === 'gen-staff-changing-lavatory' ||
    /\b(toilet|toilets|wc|w\.c|washroom|bath|bathroom|restroom|lavatory|lavatories|urinal|powder room)\b/.test(
      combinedText
    )
  ) {
    return 'toilet';
  }

  if (
    resolvedId === 'home-kitchen' ||
    resolvedId === 'school-laboratory' ||
    resolvedId === 'hospital-laboratories' ||
    resolvedId === 'hospital-lab-examination' ||
    resolvedId === 'hospital-dental-lab' ||
    resolvedId === 'hospital-pathology-general' ||
    resolvedId === 'hospital-pathology-exam' ||
    resolvedId === 'gen-restaurant-kitchen' ||
    resolvedId === 'gen-restaurant-servery' ||
    resolvedId === 'hotel-food-prep-corridors' ||
    resolvedId === 'garage-spray-booths' ||
    /\b(kitchen|pantry|food preparation|cooking|servery|washing-up|lab|laboratory|laboratories|pathology|spray booths|boiler)\b/.test(
      combinedText
    )
  ) {
    return 'kitchen_lab';
  }

  return 'general';
}

const NON_AC_LUX_IDS = new Set([
  'home-bathroom',
  'home-stairs',
  'home-garage',
  'hotel-bathroom',
  'hotel-cloak-baggage',
  'substation-switchroom',
  'dist-work-stores-general',
  'dist-work-stores-unpacking',
  'dist-work-stores-large',
  'dist-work-stores-small-rack',
  'dist-warehouse-limited',
  'dist-warehouse-detail',
  'dist-highbay-gangway',
  'dist-highbay-packing',
  'dist-highbay-loading',
  'dist-coldstore-general',
  'dist-coldstore-breakdown',
  'dist-coldstore-loading',
  'garage-interior-parking',
  'garage-repairs',
  'garage-workbench',
  'garage-spray-booths',
  'hospital-corridors-general',
  'hospital-ward-corr-day-screened',
  'hospital-ward-corr-day-natural',
  'hospital-ward-corr-morning-evening',
  'hospital-ward-corr-night',
  'hospital-ward-circ-night',
  'hospital-xray-darkroom',
  'lib-workroom-remote-store',
  'gen-entrance-gatehouses',
  'gen-circ-lifts',
  'gen-circ-corridors',
  'gen-circ-escalators',
  'gen-staff-changing-lavatory',
  'gen-restaurant-stores',
  'gen-services-boiler-general',
  'gen-services-boiler-front',
  'gen-services-mechanical-plant',
  'gen-services-electrical-dist',
  'gen-services-store-rooms',
  'gen-carpark-covered-floors',
  'gen-carpark-covered-ramps',
  'gen-carpark-covered-entrances',
  'gen-carpark-outdoor',
]);

export function inferDefaultAcRequired(roomName?: string, luxCategoryId?: string): boolean {
  const vent = inferVentTypeFromRoom(roomName, luxCategoryId);
  if (vent === 'toilet') return false;

  const resolvedId = resolveLuxReferenceId(luxCategoryId);
  if (resolvedId && NON_AC_LUX_IDS.has(resolvedId)) return false;

  const ref = getLuxReferenceById(luxCategoryId);
  const label = (ref?.label || '').toLowerCase();
  if (
    /\b(corridor|corridors|stair|stairs|car park|parking|gangway|loading bay|cold store|boiler|garage|lift|lifts|escalator|cellar|store room|gatehouse)\b/.test(
      label
    )
  ) {
    return false;
  }

  const name = (roomName || '').toLowerCase();
  if (
    /\b(corridor|stair|stairs|staircase|passage|lobby|garage|store|parking|balcony|verandah|shaft)\b/.test(
      name
    )
  ) {
    return false;
  }
  return true;
}

export function inferDefaultExposureType(luxCategoryId?: string): CoolingExposureType {
  const resolvedId = resolveLuxReferenceId(luxCategoryId);
  if (!resolvedId) return 'normal';
  if (
    resolvedId.includes('ot-') ||
    resolvedId.includes('icu-') ||
    resolvedId.includes('lab') ||
    resolvedId.includes('pathology') ||
    resolvedId.includes('anaesthetic') ||
    resolvedId.includes('surgeries') ||
    resolvedId.includes('computer') ||
    resolvedId.includes('control') ||
    resolvedId.includes('switchboard')
  ) {
    return 'server-ot';
  }
  if (
    resolvedId.includes('conference') ||
    resolvedId.includes('assembly') ||
    resolvedId.includes('lecture') ||
    resolvedId.includes('seminar') ||
    resolvedId.includes('teaching') ||
    resolvedId.includes('auditorium') ||
    resolvedId.includes('sports') ||
    resolvedId.includes('canteen') ||
    resolvedId.includes('bars-dining')
  ) {
    return 'high-load';
  }
  return 'normal';
}

export interface RowHvacCalc {
  areaSqm: number;
  areaSqft: number;
  heightFt: number;
  volumeCuFt: number;
  effectiveVentType: VentilationRoomType;
  achUsed: number;
  requiredCfm: number;
  // Recommended #H10 - #H14 counts
  recH10: number; // 1200 mm ceiling fan
  recH11: number; // 1400 mm ceiling fan
  recH12: number; // 400 mm wall fan
  recH13: number; // 225 mm exhaust fan
  recH14: number; // 300 mm exhaust fan
  deliveredExhaustCfm: number;
  ventSummary: string;
  // Cooling Load & AC (#H21 - #H22)
  acEnabled: boolean;
  exposure: ExposurePreset;
  effectiveOccupants: number;
  lightingWatts: number;
  equipmentWatts: number;
  envelopeBtu: number;
  occupantBtu: number;
  lightingBtu: number;
  equipmentBtu: number;
  safetyBtu: number;
  totalBtuHr: number;
  calculatedTr: number;
  recNoOfAc: number; // #H21
  recTonnage: number; // #H22 (total tonnage for room)
  unitSizeTr: number; // unit rating e.g. 1.5 TR
  acSizingLabel: string;
}

function nVal(v?: string): number {
  if (!v) return 0;
  const n = parseFloat(v);
  return isNaN(n) || n < 0 ? 0 : n;
}

export function computeRowHvac(
  row: InventoryRow,
  settings: HvacDesignSettings,
  schema: ResolvedInventorySchema = getDefaultResolvedSchema()
): RowHvacCalc {
  const sqmtRaw = nVal(row.sqmt);
  const sqftRaw = nVal(row.sqft);
  const areaSqm = sqmtRaw > 0 ? sqmtRaw : sqftRaw > 0 ? sqftRaw / 10.7639 : 0;
  const areaSqft = sqftRaw > 0 ? sqftRaw : areaSqm > 0 ? areaSqm * 10.7639 : 0;

  const heightOverride = nVal(row.ceilingHeightFt);
  const heightFt = heightOverride > 0 ? heightOverride : settings.defaultHeightFt || 10;
  const volumeCuFt = areaSqft * heightFt;

  const effectiveVentType: VentilationRoomType =
    row.ventType || inferVentTypeFromRoom(row.room, row.luxCategoryId);

  const acEnabled: boolean =
    row.acRequired === 'yes'
      ? true
      : row.acRequired === 'no'
      ? false
      : inferDefaultAcRequired(row.room, row.luxCategoryId);

  const achUsed =
    effectiveVentType === 'toilet'
      ? settings.toiletAch
      : effectiveVentType === 'kitchen_lab'
      ? settings.kitchenLabAch
      : settings.generalAch;

  const requiredCfm = volumeCuFt > 0 ? (volumeCuFt * achUsed) / 60 : 0;

  // Compute recommended #H10 - #H14 counts
  let recH10 = 0;
  let recH11 = 0;
  let recH12 = 0;
  let recH13 = 0;
  let recH14 = 0;
  let ventSummary = 'Enter Area';

  if (areaSqm > 0) {
    if (effectiveVentType === 'toilet') {
      // Toilet ventilation uses exhaust fans sized at Toilet ACH (default 12 ACH)
      if (requiredCfm <= settings.cfm225Exhaust) {
        recH13 = Math.max(1, Math.ceil(requiredCfm / settings.cfm225Exhaust));
        ventSummary = `${recH13}×225mm Exhaust (${recH13 * settings.cfm225Exhaust} CFM)`;
      } else {
        recH14 = Math.max(1, Math.ceil(requiredCfm / settings.cfm300Exhaust));
        ventSummary = `${recH14}×300mm Exhaust (${recH14 * settings.cfm300Exhaust} CFM)`;
      }
    } else if (effectiveVentType === 'kitchen_lab') {
      if (requiredCfm <= settings.cfm225Exhaust) {
        recH13 = 1;
      } else {
        recH14 = Math.max(1, Math.ceil(requiredCfm / settings.cfm300Exhaust));
      }
      if (!acEnabled || settings.keepFansInAcRoom) {
        if (areaSqm <= 16) {
          recH12 = 1; // Wall fan in kitchen/pantry
        } else {
          recH10 = Math.max(1, Math.ceil(areaSqm / settings.maxAreaPer1200FanSqm));
        }
      }
      ventSummary = `Exhaust + Circ (${Math.round(requiredCfm)} CFM)`;
    } else {
      // General room
      if (!acEnabled || settings.keepFansInAcRoom) {
        if (areaSqm <= 6.5) {
          recH12 = 1; // Narrow/small space -> 400mm Wall Fan
          ventSummary = `1×400mm Wall Fan`;
        } else if (areaSqm <= 30) {
          recH10 = Math.max(1, Math.ceil(areaSqm / (settings.maxAreaPer1200FanSqm || 14)));
          ventSummary = `${recH10}×1200mm Fan`;
        } else {
          recH11 = Math.max(1, Math.ceil(areaSqm / (settings.maxAreaPer1400FanSqm || 20)));
          ventSummary = `${recH11}×1400mm Fan`;
        }
      } else {
        ventSummary = `AC Only (${Math.round(requiredCfm)} CFM fresh air)`;
      }
    }
  }

  const deliveredExhaustCfm =
    recH13 * settings.cfm225Exhaust + recH14 * settings.cfm300Exhaust;

  // Lighting & Equipment heat gains tied dynamically to active Inventory columns
  let lightingWatts = 0;
  for (const col of schema.lightCols) {
    const qty = nVal(getRowCellValue(row, col.key));
    if (qty <= 0) continue;
    const nominalW = col.key === 'bulbPoint20w' ? 20 : col.defaultWattage ?? 20;
    lightingWatts += qty * nominalW;
  }

  let equipmentWatts =
    nVal(row.computerBoard) * settings.wattsPerComputerBoard +
    nVal(row.socket20a) * 150 +
    nVal(row.socket3x20a) * 300;
  for (const col of schema.socketCols) {
    if (col.isCustom) {
      const q = nVal(getRowCellValue(row, col.key));
      if (q > 0) equipmentWatts += q * (col.defaultWattage ?? 0) * 0.3;
    }
  }

  const exposureId: CoolingExposureType = row.exposureType || 'normal';
  const exposure = EXPOSURE_PRESET_BY_ID.get(exposureId) || EXPOSURE_PRESETS[0];

  const occOverride = nVal(row.occupants);
  const effectiveOccupants =
    areaSqft <= 0
      ? 0
      : occOverride > 0
      ? occOverride
      : exposureId === 'high-load'
      ? Math.max(2, Math.round(areaSqft / 40))
      : Math.max(1, Math.round(areaSqft / 100));

  let envelopeBtu = 0;
  let occupantBtu = 0;
  let lightingBtu = 0;
  let equipmentBtu = 0;
  let safetyBtu = 0;
  let totalBtuHr = 0;
  let calculatedTr = 0;
  let recNoOfAc = 0;
  let recTonnage = 0;
  let unitSizeTr = 0;
  let acSizingLabel = acEnabled ? 'Enter Area' : 'No AC Required';

  if (acEnabled && areaSqft > 0) {
    const heightMultiplier = Math.max(0.85, heightFt / 10);
    envelopeBtu = areaSqft * exposure.btuPerSqft * heightMultiplier;
    occupantBtu = effectiveOccupants * settings.btuPerPerson;
    lightingBtu = lightingWatts * 3.412 * 1.15;
    equipmentBtu = equipmentWatts * 3.412;

    const baseBtu = envelopeBtu + occupantBtu + lightingBtu + equipmentBtu;
    safetyBtu = baseBtu * (settings.safetyFactorPct / 100);
    totalBtuHr = baseBtu + safetyBtu;
    calculatedTr = totalBtuHr / 12000;

    if (settings.preferredAcUnitTr > 0) {
      unitSizeTr = settings.preferredAcUnitTr;
      recNoOfAc = Math.max(1, Math.ceil(calculatedTr / unitSizeTr));
      recTonnage = Number((recNoOfAc * unitSizeTr).toFixed(1));
    } else {
      if (calculatedTr <= 1.05) {
        recNoOfAc = 1;
        unitSizeTr = 1.0;
      } else if (calculatedTr <= 1.6) {
        recNoOfAc = 1;
        unitSizeTr = 1.5;
      } else if (calculatedTr <= 2.15) {
        recNoOfAc = 1;
        unitSizeTr = 2.0;
      } else if (calculatedTr <= 3.1) {
        recNoOfAc = 2;
        unitSizeTr = 1.5;
      } else if (calculatedTr <= 4.15) {
        recNoOfAc = 2;
        unitSizeTr = 2.0;
      } else if (calculatedTr <= 6.2) {
        unitSizeTr = 2.0;
        recNoOfAc = Math.ceil(calculatedTr / 2.0);
      } else {
        unitSizeTr = 3.0;
        recNoOfAc = Math.ceil(calculatedTr / 3.0);
      }
      recTonnage = Number((recNoOfAc * unitSizeTr).toFixed(1));
    }

    acSizingLabel = `${recNoOfAc} × ${unitSizeTr.toFixed(1)} TR (${recTonnage.toFixed(1)} TR)`;
  }

  return {
    areaSqm,
    areaSqft,
    heightFt,
    volumeCuFt,
    effectiveVentType,
    achUsed,
    requiredCfm,
    recH10,
    recH11,
    recH12,
    recH13,
    recH14,
    deliveredExhaustCfm,
    ventSummary,
    acEnabled,
    exposure,
    effectiveOccupants,
    lightingWatts,
    equipmentWatts,
    envelopeBtu,
    occupantBtu,
    lightingBtu,
    equipmentBtu,
    safetyBtu,
    totalBtuHr,
    calculatedTr,
    recNoOfAc,
    recTonnage,
    unitSizeTr,
    acSizingLabel,
  };
}
