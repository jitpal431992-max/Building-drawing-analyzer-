import { InventoryColumn, InventoryRow } from '../../types';
import { getRowCellValue } from '../../data/inventorySchema';
import { BuildingLoadSettings, RoomLoadCalc, WattageTableEntry } from '../../data/wattageTable';

interface ExportSchemaLabels {
  connectedRangeLabel: string;
  rawEmgRangeLabel: string;
  lightRange: string;
  acFormulaLabel: string;
  socket5aBadge: string;
  acQtyBadge: string;
  acTonnageBadge: string;
  byKey: Record<string, unknown>;
}

interface ExportComputedItemLoad {
  slNo: number;
  entry: WattageTableEntry;
  isAcEntry: boolean;
  unitW: number;
  rawQty: number;
  emergencyQty: number;
  totalQty: number;
  totalTr: number;
  connectedWatts: number;
  demandWatts: number;
  dfDisplay: string;
}

interface ExportGroupedSummary {
  label: string;
  items: ExportComputedItemLoad[];
  subtotalRawQty: number;
  subtotalEmergencyQty: number;
  subtotalTotalQty: number;
  subtotalTr: number;
  subtotalConnectedWatts: number;
  subtotalDemandWatts: number;
}

interface ExportGroupedBreakdown {
  groups: ExportGroupedSummary[];
  grandConnectedWatts: number;
  grandDemandWatts: number;
  grandTotalTr: number;
}

interface ExportFloorSummary {
  floorName?: string;
  rooms?: number;
  areaSqm: number;
  connectedW: number;
  connectedDemandW: number;
  emergencyW: number;
  emergencyDemandW: number;
  totalEmergencyDemandW: number;
  rawW: number;
  totalRawDemandW: number;
  totalDemandW: number;
  kva: number;
}

export interface ExportBuildingLoadExcelInput {
  schema: ExportSchemaLabels;
  settings: BuildingLoadSettings;
  buildingTotals: {
    pf: number;
    connectedTotalW: number;
    connectedDemandW: number;
    emergencyW: number;
    emergencyDemandW: number;
    totalEmergencyDemandW: number;
    emergencyDemandKva: number;
    rawW: number;
    totalRawDemandW: number;
    rawTotalKva: number;
    totalConnectedW: number;
    totalKva: number;
  };
  floorSummaries: ExportFloorSummary[];
  roomLoads: RoomLoadCalc[];
  buildingGroupedItemLoad: ExportGroupedBreakdown;
  floorWiseItemLoadBreakdowns: Array<{
    floorName: string;
    roomCount: number;
    areaSqm: number;
    breakdown: ExportGroupedBreakdown;
  }>;
  floorGroupedInventory: Array<{
    floorName: string;
    entries: Array<{ row: InventoryRow; calc: RoomLoadCalc; floorSlNo: number }>;
    summary: ExportFloorSummary;
    colTotals: Record<string, number>;
  }>;
  floorInvCols: InventoryColumn[];
}

export async function exportBuildingLoadExcel(
  input: ExportBuildingLoadExcelInput
): Promise<void> {
  const {
    schema,
    settings,
    buildingTotals,
    floorSummaries,
    roomLoads,
    buildingGroupedItemLoad,
    floorWiseItemLoadBreakdowns,
    floorGroupedInventory,
    floorInvCols,
  } = input;

  const XLSX = await import('xlsx');
  const fmtKw = (w: number) => Number((w / 1000).toFixed(3));

  const summarySheet = [
    ['Building Electrical Load Calculation Summary'],
    [`Generated on ${new Date().toLocaleDateString('en-IN')} | Based on Site Inventory & Wattage Table`],
    [],
    ['Load Group', 'Diversity Factor', 'Connected Load (kW)', 'Demand Load (kW)', 'Estimated kVA (PF ' + buildingTotals.pf + ')'],
    [
      `Connected Load (${schema.connectedRangeLabel}${settings.includeH16InConnected && schema.byKey.socket5aOnBoard ? ` + ${schema.socket5aBadge}` : ''})`,
      settings.connectedDiversityFactor,
      fmtKw(buildingTotals.connectedTotalW),
      fmtKw(buildingTotals.connectedDemandW),
      Number((buildingTotals.connectedDemandW / 1000 / buildingTotals.pf).toFixed(2)),
    ],
    [
      `Emergency Component (${schema.rawEmgRangeLabel} Emergency)`,
      settings.emergencyDiversityFactor,
      fmtKw(buildingTotals.emergencyW),
      fmtKw(buildingTotals.emergencyDemandW),
      Number((buildingTotals.emergencyDemandW / 1000 / buildingTotals.pf).toFixed(2)),
    ],
    [
      'TOTAL EMERGENCY LOAD = (Connected × DF) + (Emergency × DF)',
      '',
      fmtKw(buildingTotals.connectedTotalW + buildingTotals.emergencyW),
      fmtKw(buildingTotals.totalEmergencyDemandW),
      Number(buildingTotals.emergencyDemandKva.toFixed(2)),
    ],
    [],
    [
      `TOTAL RAW LOAD = Raw Load (${schema.rawEmgRangeLabel} Raw) × DF`,
      settings.rawDiversityFactor,
      fmtKw(buildingTotals.rawW),
      fmtKw(buildingTotals.totalRawDemandW),
      Number(buildingTotals.rawTotalKva.toFixed(2)),
    ],
    [],
    [
      'TOTAL LOAD = Total Emergency Load + Total Raw Load',
      '',
      fmtKw(buildingTotals.totalConnectedW),
      fmtKw(buildingTotals.totalEmergencyDemandW + buildingTotals.totalRawDemandW),
      Number(buildingTotals.totalKva.toFixed(2)),
    ],
  ];
  const ws1 = XLSX.utils.aoa_to_sheet(summarySheet);
  ws1['!cols'] = [{ wch: 56 }, { wch: 16 }, { wch: 20 }, { wch: 18 }, { wch: 22 }];

  const floorSheet = [
    ['Floor-Wise Electrical Load Summary'],
    [],
    [
      'Floor',
      'Rooms',
      'Area (m²)',
      `Connected ${schema.connectedRangeLabel} (kW)`,
      `Connected ×${settings.connectedDiversityFactor} (kW)`,
      `Emergency ${schema.rawEmgRangeLabel} (kW)`,
      `Emergency ×${settings.emergencyDiversityFactor} (kW)`,
      'Total Emergency Load (kW)',
      `Raw ${schema.rawEmgRangeLabel} (kW)`,
      `Total Raw Load ×${settings.rawDiversityFactor} (kW)`,
      'Total Load (kW)',
      `Est. kVA (PF ${buildingTotals.pf})`,
    ],
    ...floorSummaries.map((f) => [
      f.floorName,
      f.rooms,
      Number(f.areaSqm.toFixed(2)),
      fmtKw(f.connectedW),
      fmtKw(f.connectedDemandW),
      fmtKw(f.emergencyW),
      fmtKw(f.emergencyDemandW),
      fmtKw(f.totalEmergencyDemandW),
      fmtKw(f.rawW),
      fmtKw(f.totalRawDemandW),
      fmtKw(f.totalDemandW),
      Number(f.kva.toFixed(2)),
    ]),
  ];
  const ws2 = XLSX.utils.aoa_to_sheet(floorSheet);
  ws2['!cols'] = Array(12).fill({ wch: 20 });

  const roomSheet = [
    ['Room-Wise Electrical Load Schedule'],
    [],
    [
      'Sl.no.',
      'Floor',
      'Room',
      'IS:3646 Lux Category',
      'Target Lux (lx)',
      'Area (m²)',
      `Lighting ${schema.lightRange} (W)`,
      `Connected ${schema.connectedRangeLabel} (W)`,
      `Connected ×${settings.connectedDiversityFactor} (W)`,
      `AC (${schema.acFormulaLabel})`,
      'AC Load (W)',
      `Emg ${schema.rawEmgRangeLabel} (W)`,
      `Emg ×${settings.emergencyDiversityFactor} (W)`,
      'Total Emergency Load (kW)',
      `Raw ${schema.rawEmgRangeLabel} (W)`,
      `Total Raw Load ×${settings.rawDiversityFactor} (kW)`,
      'Total Load (kW)',
    ],
    ...roomLoads.map((r, i) => [
      i + 1,
      r.floor,
      r.room,
      r.luxCategoryLabel || '–',
      r.targetLux > 0 ? r.targetLux : '–',
      Number(r.areaSqm.toFixed(2)),
      Math.round(r.lightingWatts),
      Math.round(r.connectedWattsTotal),
      Math.round(r.connectedDemandWatts),
      r.acQty > 0 && r.acTonnagePerUnit > 0 ? `${r.acQty} × ${r.acTonnagePerUnit} TR` : '–',
      Math.round(r.acWatts),
      Math.round(r.emergencyWattsH17H21),
      Math.round(r.emergencyDemandWatts),
      fmtKw(r.totalEmergencyDemandWatts),
      Math.round(r.rawWattsH17H21),
      fmtKw(r.totalRawDemandWatts),
      fmtKw(r.totalDemandWatts),
    ]),
  ];
  const ws3 = XLSX.utils.aoa_to_sheet(roomSheet);
  ws3['!cols'] = [{ wch: 8 }, { wch: 16 }, { wch: 24 }, { wch: 30 }, { wch: 14 }, ...Array(12).fill({ wch: 19 })];

  const buildGroupedSheetRows = (breakdown: ExportGroupedBreakdown, sectionPrefix?: string) => {
    const out: (string | number)[][] = [];
    for (const grp of breakdown.groups) {
      out.push([
        sectionPrefix ? `${sectionPrefix} — ${grp.label.toUpperCase()}` : grp.label.toUpperCase(),
        '',
        `${grp.items.length} ${grp.items.length === 1 ? 'item' : 'items'}`,
      ]);
      if (grp.items.length === 0) {
        out.push(['', '—', 'No active columns in Inventory Table for this group', '', '', '', '', '', '', '', '', '']);
      } else {
        for (const item of grp.items) {
          out.push([
            item.slNo,
            item.isAcEntry ? `${schema.acQtyBadge} / ${schema.acTonnageBadge}` : item.entry.badgeId,
            item.entry.itemLabel,
            item.entry.group === 'connected'
              ? `Connected (${schema.connectedRangeLabel})`
              : item.entry.group === 'socket_5a'
              ? `5A on board (${schema.socket5aBadge})`
              : `Raw / Emergency (${schema.rawEmgRangeLabel})`,
            item.unitW,
            item.rawQty,
            item.emergencyQty,
            item.totalQty,
            item.isAcEntry ? Number(item.totalTr.toFixed(2)) : '',
            fmtKw(item.connectedWatts),
            item.dfDisplay,
            fmtKw(item.demandWatts),
          ]);
        }
        out.push([
          '',
          '',
          `${grp.label} Subtotal`,
          '',
          '',
          grp.subtotalRawQty,
          grp.subtotalEmergencyQty,
          grp.subtotalTotalQty,
          grp.subtotalTr > 0 ? Number(grp.subtotalTr.toFixed(2)) : '',
          fmtKw(grp.subtotalConnectedWatts),
          '',
          fmtKw(grp.subtotalDemandWatts),
        ]);
      }
    }
    return out;
  };

  const wattageColHeaders = [
    'Sl.no.',
    'Header ID',
    'Item',
    'Load Group',
    'Unit Wattage (W or W/ton)',
    'Raw Qty',
    'Emergency Qty',
    'Total Qty',
    `Effective TR (${schema.acFormulaLabel})`,
    'Connected Load (kW)',
    'Diversity Factor',
    'Demand Load (kW)',
  ];

  const wattageSheet: (string | number)[][] = [
    ['Grouped & Floor-Wise Wattage Table & Building Load Calculation'],
    ['Synced live with Inventory Table schema (added & deleted items reflected)'],
    [],
    ['BUILDING TOTAL — GROUPED BY LOAD TYPE'],
    wattageColHeaders,
    ...buildGroupedSheetRows(buildingGroupedItemLoad),
    [
      '',
      '',
      'BUILDING GRAND TOTAL',
      '',
      '',
      '',
      '',
      '',
      buildingGroupedItemLoad.grandTotalTr > 0
        ? Number(buildingGroupedItemLoad.grandTotalTr.toFixed(2))
        : '',
      fmtKw(buildingGroupedItemLoad.grandConnectedWatts),
      '',
      fmtKw(buildingGroupedItemLoad.grandDemandWatts),
    ],
  ];

  for (const fItem of floorWiseItemLoadBreakdowns) {
    wattageSheet.push([]);
    wattageSheet.push([
      `FLOOR: ${fItem.floorName} (${fItem.roomCount} ${fItem.roomCount === 1 ? 'room' : 'rooms'} · ${fItem.areaSqm.toFixed(2)} m²)`,
    ]);
    wattageSheet.push(wattageColHeaders);
    wattageSheet.push(...buildGroupedSheetRows(fItem.breakdown, fItem.floorName));
    wattageSheet.push([
      '',
      '',
      `${fItem.floorName} TOTAL`,
      '',
      '',
      '',
      '',
      '',
      fItem.breakdown.grandTotalTr > 0
        ? Number(fItem.breakdown.grandTotalTr.toFixed(2))
        : '',
      fmtKw(fItem.breakdown.grandConnectedWatts),
      '',
      fmtKw(fItem.breakdown.grandDemandWatts),
    ]);
  }

  const ws4 = XLSX.utils.aoa_to_sheet(wattageSheet);
  ws4['!cols'] = [
    { wch: 8 },
    { wch: 13 },
    { wch: 34 },
    { wch: 26 },
    { wch: 22 },
    { wch: 12 },
    { wch: 14 },
    { wch: 12 },
    { wch: 22 },
    { wch: 18 },
    { wch: 16 },
    { wch: 18 },
  ];

  const floorInvSheetData: (string | number)[][] = [
    ['Floor-Wise Separated Inventory & Electrical Load Schedule'],
    [`Generated on ${new Date().toLocaleDateString('en-IN')}`],
  ];

  for (const grp of floorGroupedInventory) {
    floorInvSheetData.push([]);
    floorInvSheetData.push([
      `FLOOR: ${grp.floorName}`,
      `${grp.entries.length} Rooms`,
      `Area: ${grp.summary.areaSqm.toFixed(2)} m²`,
      `Total Emergency Load: ${fmtKw(grp.summary.totalEmergencyDemandW)} kW`,
      `Total Raw Load: ${fmtKw(grp.summary.totalRawDemandW)} kW`,
      `Total Load: ${fmtKw(grp.summary.totalDemandW)} kW (${grp.summary.kva.toFixed(2)} kVA)`,
    ]);
    floorInvSheetData.push([
      ...floorInvCols.map((c) => `${c.badgeId} ${c.label}`),
      'Total Emergency (kW)',
      'Total Raw (kW)',
      'Total Load (kW)',
    ]);
    for (const { row, calc, floorSlNo } of grp.entries) {
      floorInvSheetData.push([
        ...floorInvCols.map((col) => {
          if (col.key === 'slNo') return floorSlNo;
          if (col.type === 'number') {
            const raw = getRowCellValue(row, col.key);
            const parsed = parseFloat(raw);
            return raw !== '' && !isNaN(parsed) ? parsed : 0;
          }
          return getRowCellValue(row, col.key);
        }),
        fmtKw(calc.totalEmergencyDemandWatts),
        fmtKw(calc.totalRawDemandWatts),
        fmtKw(calc.totalDemandWatts),
      ]);
    }
    floorInvSheetData.push([
      ...floorInvCols.map((col) => {
        if (col.key === 'slNo') return '';
        if (col.key === 'room') return `${grp.floorName} TOTAL`;
        return Number((grp.colTotals[col.key] || 0).toFixed(2));
      }),
      fmtKw(grp.summary.totalEmergencyDemandW),
      fmtKw(grp.summary.totalRawDemandW),
      fmtKw(grp.summary.totalDemandW),
    ]);
  }

  const ws5 = XLSX.utils.aoa_to_sheet(floorInvSheetData);
  ws5['!cols'] = [
    ...floorInvCols.map((c) => ({
      wch: c.key === 'slNo' ? 8 : c.key === 'room' ? 24 : 15,
    })),
    { wch: 20 },
    { wch: 16 },
    { wch: 18 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws1, 'Building Load Summary');
  XLSX.utils.book_append_sheet(wb, ws2, 'Floor-Wise Load');
  XLSX.utils.book_append_sheet(wb, ws3, 'Room-Wise Load');
  XLSX.utils.book_append_sheet(wb, ws4, 'Wattage & Item Load');
  XLSX.utils.book_append_sheet(wb, ws5, 'Floor-Wise Inventory');
  XLSX.writeFile(wb, `Building_Load_Calculation_${Date.now()}.xlsx`);
}
