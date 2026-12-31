import type { Range as XlsxRange } from 'xlsx';
import { BOQItem, InventoryColumn, InventoryRow } from '../../types';
import { numberToIndianWords } from '../../utils/formatters';
import {
  BuildingLoadSettings,
  DEFAULT_BUILDING_LOAD_SETTINGS,
  FLOOR_OPTIONS,
  RoomLoadCalc,
  computeRoomBuildingLoad,
} from '../../data/wattageTable';
import {
  DEFAULT_HVAC_SETTINGS,
  HvacDesignSettings,
  RowHvacCalc,
  computeRowHvac,
} from '../../data/hvacStandards';
import { getRowCellValue, type ResolvedInventorySchema } from '../../data/inventorySchema';

const STORAGE_KEY_BUILDING_LOAD_SETTINGS = 'dsr_building_load_settings_v1';
const STORAGE_KEY_HVAC_SETTINGS = 'dsr_inventory_hvac_settings_v1';

interface ExportInventoryCol {
  key: string;
  label: string;
  isNumeric: boolean;
  decimals?: number;
  width: number;
}

export interface ExportBoqGroup {
  parentCode: string;
  parentDescription: string;
  category?: string;
  isStandalone?: boolean;
  subItems: BOQItem[];
}

export interface ExportEstimateExcelInput {
  projectName: string;
  department: string;
  location: string;
  groupedBOQ: ExportBoqGroup[];
  inventoryRows: InventoryRow[];
  schema: ResolvedInventorySchema;
  totalBeforeContingency: number;
  contingencyPercent: number;
  contingencyAmount: number;
  grandTotal: number;
}

function nNum(v?: string): number {
  if (!v) return 0;
  const n = parseFloat(v);
  return isNaN(n) || n < 0 ? 0 : n;
}

function roundNum(val: number, decimals = 2): number {
  const factor = Math.pow(10, decimals);
  return Math.round((val + Number.EPSILON) * factor) / factor;
}

function getOrderedFloors(rows: InventoryRow[]): string[] {
  const present = new Set<string>(rows.map((r) => r.floor || 'Ground Floor'));
  const ordered: string[] = [];
  for (const f of FLOOR_OPTIONS) {
    if (present.has(f)) {
      ordered.push(f);
      present.delete(f);
    }
  }
  for (const extra of present) {
    ordered.push(extra);
  }
  return ordered;
}

function loadBuildingSettings(): BuildingLoadSettings {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_BUILDING_LOAD_SETTINGS);
    if (saved) {
      return { ...DEFAULT_BUILDING_LOAD_SETTINGS, ...JSON.parse(saved) };
    }
  } catch {
    // fallback to defaults
  }
  return DEFAULT_BUILDING_LOAD_SETTINGS;
}

function loadHvacSettings(): HvacDesignSettings {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_HVAC_SETTINGS);
    if (saved) {
      return { ...DEFAULT_HVAC_SETTINGS, ...JSON.parse(saved) };
    }
  } catch {
    // fallback to defaults
  }
  return DEFAULT_HVAC_SETTINGS;
}

export async function exportEstimateExcel(input: ExportEstimateExcelInput): Promise<void> {
  const {
    projectName,
    department,
    location,
    groupedBOQ,
    inventoryRows,
    schema,
    totalBeforeContingency,
    contingencyPercent,
    contingencyAmount,
    grandTotal,
  } = input;

  const XLSX = await import('xlsx');
  const dateStr = new Date().toLocaleDateString('en-IN');
  const sheetData: (string | number)[][] = [
    ['GOVERNMENT OF INDIA - CENTRAL PUBLIC WORKS DEPARTMENT'],
    ['BILL OF QUANTITIES (BOQ) / DETAILED ESTIMATE'],
    ['Based on Delhi Schedule of Rates (E&M) 2025'],
    [],
    ['Name of Work:', projectName, '', '', 'Date:', dateStr],
    ['Department / Authority:', department, '', '', 'Location:', location],
    [],
    [
      'S.No',
      'DSR Item No.',
      'Description of Items & Specification',
      'Unit',
      'Rate (₹)',
      'Quantity',
      'Amount (₹)',
    ],
  ];

  const currencyRowIndices: number[] = [];

  let sNo = 1;
  for (const group of groupedBOQ) {
    const hasSubItems = !group.isStandalone || group.subItems.some((i) => i.isSubItem || i.subItemName);

    if (!hasSubItems && group.subItems.length === 1) {
      const item = group.subItems[0];
      const rowIdx = sheetData.length;
      sheetData.push([
        sNo++,
        group.parentCode,
        group.parentDescription,
        item.unit || 'Each',
        Number(item.rate.toFixed(2)),
        item.quantity,
        Number(item.lineTotal.toFixed(2)),
      ]);
      currencyRowIndices.push(rowIdx);
    } else {
      sheetData.push([
        sNo,
        group.parentCode,
        `${group.parentDescription}${group.category ? ` [${group.category}]` : ''}`,
        '',
        '',
        '',
        '',
      ]);

      for (let subIdx = 0; subIdx < group.subItems.length; subIdx++) {
        const sub = group.subItems[subIdx];
        const subRowIdx = sheetData.length;
        const rawSubDesc = sub.subItemName || sub.description || '';
        const cleanSubDesc = rawSubDesc
          .replace(/^↳\s*Sub-item:\s*/i, '')
          .replace(/\s*—\s*Sub-item:\s*/gi, ' — ');
        sheetData.push([
          `${sNo}.${subIdx + 1}`,
          sub.itemCode,
          cleanSubDesc,
          sub.unit || 'Each',
          Number(sub.rate.toFixed(2)),
          sub.quantity,
          Number(sub.lineTotal.toFixed(2)),
        ]);
        currencyRowIndices.push(subRowIdx);
      }

      sNo++;
    }
  }

  sheetData.push([]);

  const addSummaryRow = (label: string, amount: number) => {
    const idx = sheetData.length;
    sheetData.push(['', '', label, '', '', '', Number(amount.toFixed(2))]);
    currencyRowIndices.push(idx);
  };

  addSummaryRow('Total', totalBeforeContingency);
  addSummaryRow(`Contingency (${contingencyPercent}%)`, contingencyAmount);
  addSummaryRow('Grand Total (Including Contingency)', grandTotal);

  sheetData.push([]);
  sheetData.push(['', '', `Total Estimated Amount in Words: ${numberToIndianWords(Math.round(grandTotal))}`, '', '', '', '']);

  const ws = XLSX.utils.aoa_to_sheet(sheetData);

  for (const rIdx of currencyRowIndices) {
    const rateRef = XLSX.utils.encode_cell({ r: rIdx, c: 4 });
    const amtRef = XLSX.utils.encode_cell({ r: rIdx, c: 6 });
    if (ws[rateRef] && typeof ws[rateRef].v === 'number') {
      ws[rateRef].z = '#,##0.00';
    }
    if (ws[amtRef] && typeof ws[amtRef].v === 'number') {
      ws[amtRef].z = '#,##0.00';
    }
  }

  ws['!cols'] = [
    { wch: 8 },
    { wch: 15 },
    { wch: 75 },
    { wch: 12 },
    { wch: 15 },
    { wch: 12 },
    { wch: 18 },
  ];

  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 6 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 6 } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: 6 } },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'BOQ Estimate');

  // SHEET 2: FLOOR-WISE INVENTORY (Strictly NO Column IDs)
  const exportInvCols: ExportInventoryCol[] = [
    ...schema.coreCols.filter((c) => c.key !== 'slNo' && c.key !== 'floor'),
    ...schema.loadCols,
  ].map((c: InventoryColumn) => {
    const decimals = c.key === 'sqmt' || c.key === 'tonnage' ? 2 : c.key === 'sqft' ? 1 : 0;
    const label = c.key === 'tonnage' ? 'Tonnage (TR)' : c.label;
    return {
      key: c.key,
      label,
      isNumeric: c.type === 'number',
      decimals,
      width: Math.max(12, Math.min(24, label.length + 4)),
    };
  });
  const powerSplitKeys = new Set<string>(schema.powerToggleCols.map((c) => c.key));
  const initSplitMap = (): Record<string, { raw: number; emergency: number }> => {
    const map: Record<string, { raw: number; emergency: number }> = {
      tonnage: { raw: 0, emergency: 0 },
    };
    for (const key of powerSplitKeys) {
      map[key] = { raw: 0, emergency: 0 };
    }
    return map;
  };
  const isRowColEmergency = (row: InventoryRow, key: string): boolean => {
    const override = row.powerSources?.[key];
    if (override) return override === 'emergency';
    return schema.byKey[key]?.defaultPowerSource === 'emergency';
  };

  const orderedFloors = getOrderedFloors(inventoryRows);
  const invTotalCols = 1 + exportInvCols.length;
  const invMerges: XlsxRange[] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: invTotalCols - 1 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: invTotalCols - 1 } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: invTotalCols - 1 } },
  ];

  const totalBuildingSqm = inventoryRows.reduce((s, r) => {
    const sqm = nNum(r.sqmt);
    const sft = nNum(r.sqft);
    return s + (sqm > 0 ? sqm : sft > 0 ? sft / 10.7639104 : 0);
  }, 0);

  const invSheetData: (string | number)[][] = [
    ['FLOOR-WISE ELECTRICAL & HVAC INVENTORY SCHEDULE'],
    [`Name of Work: ${projectName}  |  Department: ${department}`],
    [
      `Location: ${location}  |  Date: ${dateStr}  |  Floors: ${orderedFloors.length}  |  Total Rooms: ${inventoryRows.length}  |  Total Area: ${roundNum(totalBuildingSqm, 2)} m²`,
    ],
    [],
  ];

  if (inventoryRows.length === 0) {
    invSheetData.push(['No rooms available in inventory. Add rooms on the Inventory page to populate this schedule.']);
  } else {
    const grandTotals: Record<string, number> = {};
    const grandSplit = initSplitMap();

    for (const floorName of orderedFloors) {
      const floorRows = inventoryRows.filter((r) => (r.floor || 'Ground Floor') === floorName);
      if (floorRows.length === 0) continue;

      const floorSqm = floorRows.reduce((s, r) => {
        const sqm = nNum(r.sqmt);
        const sft = nNum(r.sqft);
        return s + (sqm > 0 ? sqm : sft > 0 ? sft / 10.7639104 : 0);
      }, 0);
      const floorSqft = floorRows.reduce((s, r) => {
        const sqm = nNum(r.sqmt);
        const sft = nNum(r.sqft);
        return s + (sft > 0 ? sft : sqm > 0 ? sqm * 10.7639104 : 0);
      }, 0);

      const bannerIdx = invSheetData.length;
      invSheetData.push([
        `FLOOR: ${floorName} — ${floorRows.length} ${floorRows.length === 1 ? 'Room' : 'Rooms'} | Area: ${roundNum(floorSqm, 2)} m² (${roundNum(floorSqft, 1)} sq.ft)`,
      ]);
      invMerges.push({ s: { r: bannerIdx, c: 0 }, e: { r: bannerIdx, c: invTotalCols - 1 } });

      invSheetData.push(['Sl.no.', ...exportInvCols.map((c) => c.label)]);

      const floorTotals: Record<string, number> = {};
      const floorSplit = initSplitMap();

      floorRows.forEach((row, idx) => {
        const sqmRaw = nNum(row.sqmt);
        const sftRaw = nNum(row.sqft);
        const effSqm = sqmRaw > 0 ? sqmRaw : sftRaw > 0 ? sftRaw / 10.7639104 : 0;
        const effSqft = sftRaw > 0 ? sftRaw : sqmRaw > 0 ? sqmRaw * 10.7639104 : 0;

        const cells: (string | number)[] = [idx + 1];
        for (const col of exportInvCols) {
          if (!col.isNumeric) {
            cells.push(getRowCellValue(row, col.key) || 'Unnamed Room');
          } else {
            let numVal = nNum(getRowCellValue(row, col.key));
            if (col.key === 'sqmt') numVal = effSqm;
            if (col.key === 'sqft') numVal = effSqft;
            const rounded = roundNum(numVal, col.decimals ?? 0);
            cells.push(rounded);

            floorTotals[col.key] = (floorTotals[col.key] || 0) + numVal;
            grandTotals[col.key] = (grandTotals[col.key] || 0) + numVal;

            if (powerSplitKeys.has(col.key)) {
              const isEmg = isRowColEmergency(row, col.key);
              if (isEmg) {
                floorSplit[col.key].emergency += numVal;
                grandSplit[col.key].emergency += numVal;
              } else {
                floorSplit[col.key].raw += numVal;
                grandSplit[col.key].raw += numVal;
              }
            } else if (col.key === 'tonnage') {
              const isAcEmg = isRowColEmergency(row, 'noOfAc');
              if (isAcEmg) {
                floorSplit.tonnage.emergency += numVal;
                grandSplit.tonnage.emergency += numVal;
              } else {
                floorSplit.tonnage.raw += numVal;
                grandSplit.tonnage.raw += numVal;
              }
            }
          }
        }
        invSheetData.push(cells);
      });

      invSheetData.push([
        '',
        `${floorName} — Total (${floorRows.length} rooms)`,
        ...exportInvCols.slice(1).map((col) => roundNum(floorTotals[col.key] || 0, col.decimals ?? 0)),
      ]);
      invSheetData.push([
        '',
        `${floorName} — Emergency Marked`,
        ...exportInvCols.slice(1).map((col) => {
          if (powerSplitKeys.has(col.key)) return roundNum(floorSplit[col.key].emergency, 0);
          if (col.key === 'tonnage') return roundNum(floorSplit.tonnage.emergency, 2);
          return '';
        }),
      ]);
      invSheetData.push([
        '',
        `${floorName} — Raw Marked`,
        ...exportInvCols.slice(1).map((col) => {
          if (powerSplitKeys.has(col.key)) return roundNum(floorSplit[col.key].raw, 0);
          if (col.key === 'tonnage') return roundNum(floorSplit.tonnage.raw, 2);
          return '';
        }),
      ]);

      invSheetData.push([]);
    }

    invSheetData.push([
      '',
      `BUILDING GRAND TOTAL (${inventoryRows.length} rooms)`,
      ...exportInvCols.slice(1).map((col) => roundNum(grandTotals[col.key] || 0, col.decimals ?? 0)),
    ]);
    invSheetData.push([
      '',
      'Building Power Split — Emergency Total',
      ...exportInvCols.slice(1).map((col) => {
        if (powerSplitKeys.has(col.key)) return roundNum(grandSplit[col.key].emergency, 0);
        if (col.key === 'tonnage') return roundNum(grandSplit.tonnage.emergency, 2);
        return '';
      }),
    ]);
    invSheetData.push([
      '',
      'Building Power Split — Raw Total',
      ...exportInvCols.slice(1).map((col) => {
        if (powerSplitKeys.has(col.key)) return roundNum(grandSplit[col.key].raw, 0);
        if (col.key === 'tonnage') return roundNum(grandSplit.tonnage.raw, 2);
        return '';
      }),
    ]);
  }

  const wsInv = XLSX.utils.aoa_to_sheet(invSheetData);
  wsInv['!cols'] = [{ wch: 8 }, ...exportInvCols.map((c) => ({ wch: c.width }))];
  wsInv['!merges'] = invMerges;
  XLSX.utils.book_append_sheet(wb, wsInv, 'Floor-Wise Inventory');

  // SHEET 3: LOAD CALCULATIONS
  const loadSettings = loadBuildingSettings();
  const roomLoads: RoomLoadCalc[] = inventoryRows.map((row) =>
    computeRoomBuildingLoad(row, loadSettings, schema)
  );
  const pf =
    loadSettings.powerFactor > 0 && loadSettings.powerFactor <= 1 ? loadSettings.powerFactor : 0.85;

  const bAcc = roomLoads.reduce(
    (s, r) => ({
      areaSqm: s.areaSqm + r.areaSqm,
      connectedTotalW: s.connectedTotalW + r.connectedWattsTotal,
      connectedDemandW: s.connectedDemandW + r.connectedDemandWatts,
      emergencyW: s.emergencyW + r.emergencyWattsH17H21,
      emergencyDemandW: s.emergencyDemandW + r.emergencyDemandWatts,
      rawW: s.rawW + r.rawWattsH17H21,
      rawDemandW: s.rawDemandW + r.rawDemandWatts,
      totalEmergencyDemandW: s.totalEmergencyDemandW + r.totalEmergencyDemandWatts,
      totalRawDemandW: s.totalRawDemandW + r.totalRawDemandWatts,
      totalConnectedW: s.totalConnectedW + r.totalConnectedWatts,
      totalDemandW: s.totalDemandW + r.totalDemandWatts,
      acWatts: s.acWatts + r.acWatts,
    }),
    {
      areaSqm: 0,
      connectedTotalW: 0,
      connectedDemandW: 0,
      emergencyW: 0,
      emergencyDemandW: 0,
      rawW: 0,
      rawDemandW: 0,
      totalEmergencyDemandW: 0,
      totalRawDemandW: 0,
      totalConnectedW: 0,
      totalDemandW: 0,
      acWatts: 0,
    }
  );

  const loadSheetData: (string | number)[][] = [
    ['BUILDING ELECTRICAL LOAD CALCULATION SCHEDULE'],
    [`Name of Work: ${projectName}  |  Location: ${location}  |  Date: ${dateStr}`],
    [
      `Diversity Factors — Connected Load DF: ${loadSettings.connectedDiversityFactor} | Emergency DF: ${loadSettings.emergencyDiversityFactor} | Raw DF: ${loadSettings.rawDiversityFactor} | Power Factor: ${pf} | 5A on Board in Connected: ${loadSettings.includeH16InConnected ? 'Yes' : 'No'}`,
    ],
    [],
    ['1. BUILDING LOAD SUMMARY (FORMULA BASIS)'],
    ['Load Component', 'Formula / Basis', 'Connected / Rated (kW)', 'Diversity Factor', 'Demand Load (kW)', 'Est. kVA (@ PF)'],
    [
      'Connected Load',
      'Lighting, Ceiling/Wall/Exhaust Fans & Bulb Points',
      roundNum(bAcc.connectedTotalW / 1000, 3),
      loadSettings.connectedDiversityFactor,
      roundNum(bAcc.connectedDemandW / 1000, 3),
      roundNum(bAcc.connectedDemandW / 1000 / pf, 2),
    ],
    [
      'Emergency Load',
      'Power Sockets, Computer Boards & AC marked Emergency (AC = Tonnage × 1500 W/ton × No. of AC)',
      roundNum(bAcc.emergencyW / 1000, 3),
      loadSettings.emergencyDiversityFactor,
      roundNum(bAcc.emergencyDemandW / 1000, 3),
      roundNum(bAcc.emergencyDemandW / 1000 / pf, 2),
    ],
    [
      'Total Emergency Load',
      'Connected Load × DF + Emergency Load × DF',
      roundNum((bAcc.connectedTotalW + bAcc.emergencyW) / 1000, 3),
      '-',
      roundNum(bAcc.totalEmergencyDemandW / 1000, 3),
      roundNum(bAcc.totalEmergencyDemandW / 1000 / pf, 2),
    ],
    [
      'Total Raw Load',
      'Raw Load (Sockets, Computer Boards & AC marked Raw) × DF',
      roundNum(bAcc.rawW / 1000, 3),
      loadSettings.rawDiversityFactor,
      roundNum(bAcc.totalRawDemandW / 1000, 3),
      roundNum(bAcc.totalRawDemandW / 1000 / pf, 2),
    ],
    [
      'Total Building Load',
      'Total Emergency Load + Total Raw Load',
      roundNum(bAcc.totalConnectedW / 1000, 3),
      '-',
      roundNum(bAcc.totalDemandW / 1000, 3),
      roundNum(bAcc.totalDemandW / 1000 / pf, 2),
    ],
    [],
    ['2. FLOOR-WISE ELECTRICAL LOAD SUMMARY'],
    [
      'S.No',
      'Floor',
      'Rooms',
      'Area (m²)',
      'Connected Load (kW)',
      'Conn × DF (kW)',
      'Emergency Load (kW)',
      'Emg × DF (kW)',
      'Total Emergency Load (kW)',
      'Raw Load (kW)',
      'Total Raw Load (kW)',
      'Total Load (kW)',
      'Est. kVA',
    ],
  ];

  const loadMerges: XlsxRange[] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 12 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 12 } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: 12 } },
    { s: { r: 4, c: 0 }, e: { r: 4, c: 5 } },
    { s: { r: 12, c: 0 }, e: { r: 12, c: 12 } },
  ];

  orderedFloors.forEach((floorName, fIdx) => {
    const fRooms = roomLoads.filter((r) => r.floor === floorName);
    const fSum = fRooms.reduce(
      (s, r) => ({
        areaSqm: s.areaSqm + r.areaSqm,
        connW: s.connW + r.connectedWattsTotal,
        connDemW: s.connDemW + r.connectedDemandWatts,
        emgW: s.emgW + r.emergencyWattsH17H21,
        emgDemW: s.emgDemW + r.emergencyDemandWatts,
        totEmgW: s.totEmgW + r.totalEmergencyDemandWatts,
        rawW: s.rawW + r.rawWattsH17H21,
        totRawW: s.totRawW + r.totalRawDemandWatts,
        totDemW: s.totDemW + r.totalDemandWatts,
      }),
      {
        areaSqm: 0,
        connW: 0,
        connDemW: 0,
        emgW: 0,
        emgDemW: 0,
        totEmgW: 0,
        rawW: 0,
        totRawW: 0,
        totDemW: 0,
      }
    );

    loadSheetData.push([
      fIdx + 1,
      floorName,
      fRooms.length,
      roundNum(fSum.areaSqm, 2),
      roundNum(fSum.connW / 1000, 3),
      roundNum(fSum.connDemW / 1000, 3),
      roundNum(fSum.emgW / 1000, 3),
      roundNum(fSum.emgDemW / 1000, 3),
      roundNum(fSum.totEmgW / 1000, 3),
      roundNum(fSum.rawW / 1000, 3),
      roundNum(fSum.totRawW / 1000, 3),
      roundNum(fSum.totDemW / 1000, 3),
      roundNum(fSum.totDemW / 1000 / pf, 2),
    ]);
  });

  loadSheetData.push([
    '',
    'BUILDING TOTAL',
    roomLoads.length,
    roundNum(bAcc.areaSqm, 2),
    roundNum(bAcc.connectedTotalW / 1000, 3),
    roundNum(bAcc.connectedDemandW / 1000, 3),
    roundNum(bAcc.emergencyW / 1000, 3),
    roundNum(bAcc.emergencyDemandW / 1000, 3),
    roundNum(bAcc.totalEmergencyDemandW / 1000, 3),
    roundNum(bAcc.rawW / 1000, 3),
    roundNum(bAcc.totalRawDemandW / 1000, 3),
    roundNum(bAcc.totalDemandW / 1000, 3),
    roundNum(bAcc.totalDemandW / 1000 / pf, 2),
  ]);

  loadSheetData.push([]);
  const roomLoadHdrTitleIdx = loadSheetData.length;
  loadSheetData.push(['3. ROOM-WISE ELECTRICAL LOAD CALCULATION SCHEDULE']);
  loadMerges.push({ s: { r: roomLoadHdrTitleIdx, c: 0 }, e: { r: roomLoadHdrTitleIdx, c: 13 } });

  loadSheetData.push([
    'S.No',
    'Floor',
    'Room',
    'Area (m²)',
    'Connected (W)',
    'Conn × DF (W)',
    'AC Units × Tonnage',
    'AC Load (W)',
    'Emergency (W)',
    'Emg × DF (W)',
    'Total Emergency (kW)',
    'Raw (W)',
    'Total Raw (kW)',
    'Total Load (kW)',
  ]);

  roomLoads.forEach((r, idx) => {
    const acLabel =
      r.acQty > 0 && r.acTonnagePerUnit > 0 ? `${r.acQty} × ${r.acTonnagePerUnit} TR` : '-';
    loadSheetData.push([
      idx + 1,
      r.floor,
      r.room,
      roundNum(r.areaSqm, 2),
      roundNum(r.connectedWattsTotal, 0),
      roundNum(r.connectedDemandWatts, 0),
      acLabel,
      roundNum(r.acWatts, 0),
      roundNum(r.emergencyWattsH17H21, 0),
      roundNum(r.emergencyDemandWatts, 0),
      roundNum(r.totalEmergencyDemandWatts / 1000, 3),
      roundNum(r.rawWattsH17H21, 0),
      roundNum(r.totalRawDemandWatts / 1000, 3),
      roundNum(r.totalDemandWatts / 1000, 3),
    ]);
  });

  const wsLoad = XLSX.utils.aoa_to_sheet(loadSheetData);
  wsLoad['!cols'] = [
    { wch: 8 },
    { wch: 24 },
    { wch: 24 },
    { wch: 12 },
    { wch: 16 },
    { wch: 16 },
    { wch: 18 },
    { wch: 14 },
    { wch: 16 },
    { wch: 15 },
    { wch: 18 },
    { wch: 14 },
    { wch: 16 },
    { wch: 16 },
  ];
  wsLoad['!merges'] = loadMerges;
  XLSX.utils.book_append_sheet(wb, wsLoad, 'Load Calculations');

  // SHEET 4: COOLING LOAD & CFM CALCULATIONS
  const hvacSettings = loadHvacSettings();
  const roomHvacs: { row: InventoryRow; hvac: RowHvacCalc }[] = inventoryRows.map((row) => ({
    row,
    hvac: computeRowHvac(row, hvacSettings, schema),
  }));

  const hvacTotals = roomHvacs.reduce(
    (s, { hvac }) => ({
      areaSqm: s.areaSqm + hvac.areaSqm,
      areaSqft: s.areaSqft + hvac.areaSqft,
      occupants: s.occupants + hvac.effectiveOccupants,
      reqCfm: s.reqCfm + hvac.requiredCfm,
      acRooms: s.acRooms + (hvac.acEnabled ? 1 : 0),
      envelopeBtu: s.envelopeBtu + hvac.envelopeBtu,
      occupantBtu: s.occupantBtu + hvac.occupantBtu,
      lightingBtu: s.lightingBtu + hvac.lightingBtu,
      equipmentBtu: s.equipmentBtu + hvac.equipmentBtu,
      safetyBtu: s.safetyBtu + hvac.safetyBtu,
      totalBtuHr: s.totalBtuHr + hvac.totalBtuHr,
      calculatedTr: s.calculatedTr + hvac.calculatedTr,
      recNoOfAc: s.recNoOfAc + hvac.recNoOfAc,
      recTonnage: s.recTonnage + hvac.recTonnage,
    }),
    {
      areaSqm: 0,
      areaSqft: 0,
      occupants: 0,
      reqCfm: 0,
      acRooms: 0,
      envelopeBtu: 0,
      occupantBtu: 0,
      lightingBtu: 0,
      equipmentBtu: 0,
      safetyBtu: 0,
      totalBtuHr: 0,
      calculatedTr: 0,
      recNoOfAc: 0,
      recTonnage: 0,
    }
  );

  const coolingSheetData: (string | number)[][] = [
    ['COOLING LOAD (TR / BTU/hr) & VENTILATION (CFM) CALCULATION SCHEDULE'],
    [`Name of Work: ${projectName}  |  Location: ${location}  |  Date: ${dateStr}`],
    [
      `Design Parameters — Default Height: ${hvacSettings.defaultHeightFt} ft | ACH (General/Toilet/Kitchen): ${hvacSettings.generalAch}/${hvacSettings.toiletAch}/${hvacSettings.kitchenLabAch} | Occupant Gain: ${hvacSettings.btuPerPerson} BTU/person | Safety Factor: ${hvacSettings.safetyFactorPct}%`,
    ],
    [],
    ['1. FLOOR-WISE COOLING LOAD & CFM SUMMARY'],
    [
      'S.No',
      'Floor',
      'Rooms',
      'AC Rooms',
      'Area (m²)',
      'Area (sq.ft)',
      'Occupants',
      'Required CFM',
      'Envelope + Internal Heat (BTU/hr)',
      'Safety Factor (BTU/hr)',
      'Total Cooling Load (BTU/hr)',
      'Calculated TR',
      'Suggested AC Units',
      'Provided AC Tonnage (TR)',
    ],
  ];

  const coolingMerges: XlsxRange[] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 13 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 13 } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: 13 } },
    { s: { r: 4, c: 0 }, e: { r: 4, c: 13 } },
  ];

  orderedFloors.forEach((floorName, fIdx) => {
    const fItems = roomHvacs.filter((x) => (x.row.floor || 'Ground Floor') === floorName);
    const fAcc = fItems.reduce(
      (s, { hvac }) => ({
        acRooms: s.acRooms + (hvac.acEnabled ? 1 : 0),
        areaSqm: s.areaSqm + hvac.areaSqm,
        areaSqft: s.areaSqft + hvac.areaSqft,
        occupants: s.occupants + hvac.effectiveOccupants,
        reqCfm: s.reqCfm + hvac.requiredCfm,
        baseBtu:
          s.baseBtu + hvac.envelopeBtu + hvac.occupantBtu + hvac.lightingBtu + hvac.equipmentBtu,
        safetyBtu: s.safetyBtu + hvac.safetyBtu,
        totalBtuHr: s.totalBtuHr + hvac.totalBtuHr,
        calculatedTr: s.calculatedTr + hvac.calculatedTr,
        recNoOfAc: s.recNoOfAc + hvac.recNoOfAc,
        recTonnage: s.recTonnage + hvac.recTonnage,
      }),
      {
        acRooms: 0,
        areaSqm: 0,
        areaSqft: 0,
        occupants: 0,
        reqCfm: 0,
        baseBtu: 0,
        safetyBtu: 0,
        totalBtuHr: 0,
        calculatedTr: 0,
        recNoOfAc: 0,
        recTonnage: 0,
      }
    );

    coolingSheetData.push([
      fIdx + 1,
      floorName,
      fItems.length,
      fAcc.acRooms,
      roundNum(fAcc.areaSqm, 2),
      roundNum(fAcc.areaSqft, 1),
      fAcc.occupants,
      roundNum(fAcc.reqCfm, 0),
      roundNum(fAcc.baseBtu, 0),
      roundNum(fAcc.safetyBtu, 0),
      roundNum(fAcc.totalBtuHr, 0),
      roundNum(fAcc.calculatedTr, 2),
      fAcc.recNoOfAc,
      roundNum(fAcc.recTonnage, 1),
    ]);
  });

  const totalBaseBtu =
    hvacTotals.envelopeBtu + hvacTotals.occupantBtu + hvacTotals.lightingBtu + hvacTotals.equipmentBtu;
  coolingSheetData.push([
    '',
    'BUILDING TOTAL',
    roomHvacs.length,
    hvacTotals.acRooms,
    roundNum(hvacTotals.areaSqm, 2),
    roundNum(hvacTotals.areaSqft, 1),
    hvacTotals.occupants,
    roundNum(hvacTotals.reqCfm, 0),
    roundNum(totalBaseBtu, 0),
    roundNum(hvacTotals.safetyBtu, 0),
    roundNum(hvacTotals.totalBtuHr, 0),
    roundNum(hvacTotals.calculatedTr, 2),
    hvacTotals.recNoOfAc,
    roundNum(hvacTotals.recTonnage, 1),
  ]);

  coolingSheetData.push([]);
  const roomCoolingTitleIdx = coolingSheetData.length;
  coolingSheetData.push(['2. ROOM-WISE COOLING LOAD & VENTILATION (CFM) SCHEDULE']);
  coolingMerges.push({ s: { r: roomCoolingTitleIdx, c: 0 }, e: { r: roomCoolingTitleIdx, c: 26 } });

  coolingSheetData.push([
    'S.No',
    'Floor',
    'Room',
    'Area (m²)',
    'Area (sq.ft)',
    'Ceiling Ht (ft)',
    'Vent Mode',
    'ACH',
    'AC Required?',
    'Exposure',
    'Occupants',
    'Required CFM',
    '1200mm Fan (Rec)',
    '1400mm Fan (Rec)',
    '400mm Wall Fan (Rec)',
    '225mm Exhaust (Rec)',
    '300mm Exhaust (Rec)',
    'Envelope BTU/hr',
    'Occupant BTU/hr',
    'Lighting BTU/hr',
    'Equipment BTU/hr',
    'Safety BTU/hr',
    'Total BTU/hr',
    'Calculated TR',
    'Suggested AC Sizing',
    'Suggested AC Units',
    'Provided Tonnage (TR)',
  ]);

  roomHvacs.forEach(({ row, hvac }, idx) => {
    const ventLabel =
      hvac.effectiveVentType === 'toilet'
        ? 'Toilet / Washroom'
        : hvac.effectiveVentType === 'kitchen_lab'
        ? 'Kitchen / Lab'
        : 'General Room';
    coolingSheetData.push([
      idx + 1,
      row.floor || 'Ground Floor',
      row.room || 'Unnamed Room',
      roundNum(hvac.areaSqm, 2),
      roundNum(hvac.areaSqft, 1),
      roundNum(hvac.heightFt, 1),
      ventLabel,
      hvac.achUsed,
      hvac.acEnabled ? 'Yes' : 'No',
      hvac.exposure.shortLabel,
      hvac.effectiveOccupants,
      roundNum(hvac.requiredCfm, 0),
      hvac.recH10,
      hvac.recH11,
      hvac.recH12,
      hvac.recH13,
      hvac.recH14,
      roundNum(hvac.envelopeBtu, 0),
      roundNum(hvac.occupantBtu, 0),
      roundNum(hvac.lightingBtu, 0),
      roundNum(hvac.equipmentBtu, 0),
      roundNum(hvac.safetyBtu, 0),
      roundNum(hvac.totalBtuHr, 0),
      roundNum(hvac.calculatedTr, 2),
      hvac.acSizingLabel,
      hvac.recNoOfAc,
      roundNum(hvac.recTonnage, 1),
    ]);
  });

  const wsCooling = XLSX.utils.aoa_to_sheet(coolingSheetData);
  wsCooling['!cols'] = [
    { wch: 7 },
    { wch: 16 },
    { wch: 22 },
    { wch: 11 },
    { wch: 12 },
    { wch: 14 },
    { wch: 18 },
    { wch: 8 },
    { wch: 13 },
    { wch: 20 },
    { wch: 11 },
    { wch: 14 },
    { wch: 16 },
    { wch: 16 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 17 },
    { wch: 15 },
    { wch: 15 },
    { wch: 14 },
    { wch: 24 },
    { wch: 17 },
    { wch: 19 },
  ];
  wsCooling['!merges'] = coolingMerges;
  XLSX.utils.book_append_sheet(wb, wsCooling, 'Cooling Load & CFM');

  const safeName = projectName.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40) || 'CPWD_DSR_2025';
  XLSX.writeFile(wb, `${safeName}_BOQ_Estimate.xlsx`);
}
