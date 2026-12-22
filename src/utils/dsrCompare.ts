import { DSRMasterItem, DSRVariantItem } from '../types';

export interface CompareRef {
  key: string; // `${itemId}` or `${itemId}::${variantCode}`
  itemId: string;
  variantCode?: string;
}

export interface CompareEntry {
  ref: CompareRef;
  item: DSRMasterItem;
  variant?: DSRVariantItem;
  displayCode: string;
  displayTitle: string;
  unit: string;
  rateNum: number | null; // exact numeric rate (null if multi-variant master with no single rate)
  rateMin: number | null;
  rateMax: number | null;
  rateLabel: string;
  activeVariants: DSRVariantItem[];
  combinedText: string;
}

export type SpecRowStatus = 'same' | 'diff' | 'unique' | 'empty';

export interface SpecComparisonRow {
  id: string;
  label: string;
  group: string;
  values: string[]; // one per CompareEntry (empty string if not found)
  status: SpecRowStatus;
  importance: 'high' | 'medium' | 'low';
}

export interface KeyDiffHighlight {
  label: string;
  summary: string;
  tone: 'amber' | 'cyan' | 'emerald' | 'rose' | 'blue';
}

export interface DiffToken {
  text: string;
  kind: 'same' | 'changed' | 'missing';
}

export interface VariantMatchRow {
  matchKey: string;
  label: string;
  cells: Array<{
    variant: DSRVariantItem;
    rateNum: number;
  } | null>;
  minRate: number;
  maxRate: number;
  spread: number;
  spreadPct: number | null;
  differs: boolean;
}

export interface TagComparisonResult {
  shared: string[];
  uniqueByEntry: string[][];
  allDiffering: string[];
}

export function makeCompareKey(itemId: string, variantCode?: string): string {
  return variantCode ? `${itemId}::${variantCode}` : itemId;
}

function parseNumericRate(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const cleaned = String(raw).replace(/,/g, '').trim();
  const num = parseFloat(cleaned);
  return Number.isFinite(num) ? num : null;
}

export function buildCompareEntry(
  item: DSRMasterItem,
  variant?: DSRVariantItem,
  refOverride?: CompareRef
): CompareEntry {
  const activeVariants = (item.variants || []).filter((v) => !v.isDeleted);
  const key = refOverride?.key || makeCompareKey(item.id, variant?.code);

  if (variant) {
    const r = parseNumericRate(variant.rate);
    return {
      ref: { key, itemId: item.id, variantCode: variant.code },
      item,
      variant,
      displayCode: variant.code || item.c,
      displayTitle: variant.name || item.t || item.c,
      unit: variant.unit || item.u || '–',
      rateNum: r,
      rateMin: r,
      rateMax: r,
      rateLabel: r !== null ? `₹ ${r.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '–',
      activeVariants: [variant],
      combinedText: [item.d, variant.name, item.gr, item.f].filter(Boolean).join(' '),
    };
  }

  const standaloneRate = parseNumericRate(item.r);
  const variantRates = activeVariants
    .map((v) => parseNumericRate(v.rate))
    .filter((n): n is number => n !== null);

  let rateMin: number | null = standaloneRate;
  let rateMax: number | null = standaloneRate;
  let rateNum: number | null = standaloneRate;
  let rateLabel = '–';

  if (variantRates.length > 0) {
    rateMin = Math.min(...variantRates);
    rateMax = Math.max(...variantRates);
    rateNum = rateMin === rateMax ? rateMin : null;
    rateLabel =
      rateMin === rateMax
        ? `₹ ${rateMin.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
        : `₹ ${rateMin.toLocaleString('en-IN', { maximumFractionDigits: 2 })} – ₹ ${rateMax.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  } else if (standaloneRate !== null) {
    rateLabel = `₹ ${standaloneRate.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  }

  const uniqueUnits = Array.from(
    new Set(activeVariants.map((v) => v.unit).filter(Boolean))
  );
  const unit = item.u || (uniqueUnits.length === 1 ? uniqueUnits[0] : uniqueUnits.join(' / ')) || '–';

  return {
    ref: { key, itemId: item.id },
    item,
    displayCode: item.c || 'N/A',
    displayTitle: item.t || item.h || item.c,
    unit,
    rateNum,
    rateMin,
    rateMax,
    rateLabel,
    activeVariants,
    combinedText: [item.d, activeVariants.map((v) => v.name).join(' ; '), item.gr, item.f]
      .filter(Boolean)
      .join(' '),
  };
}

function collectMatches(text: string, regex: RegExp): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;
  const re = new RegExp(regex.source, flags);
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const raw = (m[1] ?? m[0]).replace(/\s+/g, ' ').trim();
    if (!raw) continue;
    const norm = raw.toLowerCase();
    if (!seen.has(norm)) {
      seen.add(norm);
      out.push(raw);
    }
    if (out.length >= 6) break;
  }
  return out;
}

function collectKeywordLabels(text: string, rules: Array<[string, RegExp]>): string[] {
  const found: string[] = [];
  for (const [label, pattern] of rules) {
    if (pattern.test(text)) {
      found.push(label);
    }
  }
  return found;
}

interface SpecExtractorDef {
  id: string;
  label: string;
  group: string;
  importance: 'high' | 'medium' | 'low';
  extract: (entry: CompareEntry) => string;
}

const SPEC_EXTRACTORS: SpecExtractorDef[] = [
  {
    id: 'chapter',
    label: 'Chapter / Head',
    group: 'Classification',
    importance: 'medium',
    extract: (e) => [e.item.g, e.item.h].filter(Boolean).join(' › '),
  },
  {
    id: 'itemType',
    label: 'Item Type',
    group: 'Classification',
    importance: 'medium',
    extract: (e) => e.item.t || '',
  },
  {
    id: 'groupHeading',
    label: 'Group / Sub-head',
    group: 'Classification',
    importance: 'low',
    extract: (e) => e.item.gr || '',
  },
  {
    id: 'unit',
    label: 'Unit of Measurement',
    group: 'Commercial & Pricing',
    importance: 'high',
    extract: (e) => (e.unit === '–' ? '' : e.unit),
  },
  {
    id: 'variantCount',
    label: 'Pricing Structure',
    group: 'Commercial & Pricing',
    importance: 'medium',
    extract: (e) => {
      if (e.variant) return `Single Variant (${e.variant.code})`;
      return e.activeVariants.length > 0
        ? `${e.activeVariants.length} active variant${e.activeVariants.length === 1 ? '' : 's'}`
        : 'Standalone rate';
    },
  },
  {
    id: 'scope',
    label: 'Scope of Work',
    group: 'Scope & Execution',
    importance: 'high',
    extract: (e) =>
      collectKeywordLabels(e.item.d || '', [
        ['SITC (Supply, Install, Test & Comm.)', /supplying\s*,?\s*install(?:ation|ing).*?test(?:ing)?.*?commiss/i],
        ['Supplying & Fixing', /supply(?:ing)?\s*(?:&|and)\s*(?:fixing|laying|providing)/i],
        ['Supplying Only', /supply(?:ing)?\s+of\b(?!.*(?:fixing|installation|erection))/i],
        ['Fixing / Erection Only', /\b(?:fixing|erection|laying)\s+of\b/i],
        ['Rewiring', /\brewiring\b/i],
        ['Dismantling', /\bdismantl(?:ing|ed)\b/i],
        ['Wiring (New)', /\bwiring\s+for\b/i],
        ['Testing & Commissioning', /testing\s*(?:&|and)\s*commissioning/i],
        ['Maintenance / Repair', /\b(?:maintenance|repairing|servicing|overhaul(?:ing)?)\b/i],
      ]).join(', '),
  },
  {
    id: 'switchControl',
    label: 'Switch / Control Type',
    group: 'Fittings & Accessories',
    importance: 'high',
    extract: (e) =>
      collectKeywordLabels(e.combinedText, [
        ['Modular switch', /\bmodular\s+switch/i],
        ['Modular plate', /\bmodular\s+plate/i],
        ['Piano type switch', /\bpiano\s+type\s+switch/i],
        ['2-way / Twin control', /\b(?:2\s*-?\s*way|two\s*-?\s*way|twin\s+control)\b/i],
        ['Group controlled (looped)', /\b(?:group\s+controlled|looped)\b/i],
        ['Without independent switch', /\bwithout\s+(?:independent\s+)?switch\b/i],
        ['Phenolic laminated sheet', /\bphenolic\s+laminated\s+sheet/i],
        ['Bell push', /\bbell\s+push/i],
        ['HRC Fuse', /\bHRC\s+fuse/i],
        ['Disconnector / Isolator', /\b(?:disconnector|isolator)\b/i],
      ]).join(', '),
  },
  {
    id: 'boxEnclosure',
    label: 'Box / Enclosure / Housing',
    group: 'Fittings & Accessories',
    importance: 'high',
    extract: (e) =>
      collectKeywordLabels(e.combinedText, [
        ['GI box', /\bG\.?\s*I\.?\s+box\b/i],
        ['MS box', /\bM\.?\s*S\.?\s+box\b/i],
        ['PVC box / casing', /\bPVC\s+(?:box|casing|batten)\b/i],
        ['Sheet steel enclosure', /\bsheet\s+steel\s+enclosure\b/i],
        ['Powder coated', /\bpowder\s+coat(?:ed|ing)\b/i],
        ['Die-cast aluminium', /\bdie[\s-]?cast\s+alumin/i],
        ['Polycarbonate / Acrylic', /\b(?:polycarbonate|acrylic)\b/i],
        ['SS enclosure', /\b(?:S\.?\s*S\.?|stainless\s+steel)\b/i],
        ['Masonry enclosure', /\bmasonry\s+enclosure\b/i],
        ['Existing panel / DB', /\bexisting\s+(?:panel|MCB\s*DB|DB)\b/i],
      ]).join(', '),
  },
  {
    id: 'conduit',
    label: 'Conduit / Raceway',
    group: 'Installation & Mounting',
    importance: 'high',
    extract: (e) =>
      collectKeywordLabels(e.combinedText, [
        ['Steel conduit', /\bsteel\s+conduit\b/i],
        ['PVC conduit', /\b(?:rigid\s+)?PVC\s+conduit\b/i],
        ['Steel / PVC conduit', /\bsteel\s*\/\s*PVC\s+conduit\b/i],
        ['Existing conduit', /\bexisting\s+(?:surface\s*\/\s*recessed\s+)?(?:steel|PVC|steel\/PVC)?\s*conduit\b/i],
        ['Cable tray / ladder', /\bcable\s+(?:tray|ladder)\b/i],
        ['Perforated tray', /\bperforated\b/i],
        ['GI / HDPE / PVC pipe', /\b(?:GI|HDPE|PVC)\s*\/?\s*(?:HDPE|PVC)?\s*pipe\b/i],
        ['Trunking / Raceways', /\b(?:trunking|raceway|rising\s+main)\b/i],
      ]).join(', '),
  },
  {
    id: 'mounting',
    label: 'Mounting / Laying',
    group: 'Installation & Mounting',
    importance: 'high',
    extract: (e) =>
      collectKeywordLabels(e.combinedText, [
        ['Surface', /\bsurface\b/i],
        ['Recessed / Concealed', /\b(?:recessed|concealed)\b/i],
        ['On wall', /\bon\s+wall\b/i],
        ['Ceiling suspended', /\bsuspended\s+from\s+(?:the\s+)?ceiling\b/i],
        ['Wall mounted', /\bwall\s+mount(?:ed|ing)\b/i],
        ['Ceiling mounted', /\bceiling\s+mount(?:ed|ing)\b/i],
        ['Floor / Pedestal', /\b(?:floor|pedestal)\s+mount(?:ed|ing)\b/i],
        ['Pole / Mast mounted', /\b(?:pole|mast)\s+mount(?:ed|ing)\b/i],
        ['Underground / Direct buried', /\b(?:underground|direct\s+buried|in\s+ground|trench)\b/i],
        ['In borewell / sump', /\b(?:bore\s*well|sump|submersible)\b/i],
      ]).join(', '),
  },
  {
    id: 'conductor',
    label: 'Conductor / Material',
    group: 'Materials & Construction',
    importance: 'high',
    extract: (e) =>
      collectKeywordLabels(e.combinedText, [
        ['Copper', /\bcopper\b/i],
        ['Aluminium', /\balumin(?:i)?um\b/i],
        ['GI (Galvanised Iron)', /\b(?:G\.?\s*I\.?|galvanis(?:ed|ed)\s+iron|galvanised)\b/i],
        ['MS (Mild Steel)', /\b(?:M\.?\s*S\.?|mild\s+steel)\b/i],
        ['Stainless Steel (SS)', /\b(?:S\.?\s*S\.?|stainless\s+steel)\b/i],
        ['RCC / PCC', /\b(?:RCC|PCC)\b/i],
        ['HDPE / DWC', /\b(?:HDPE|DWC)\b/i],
        ['Brass', /\bbrass\b/i],
      ]).join(', '),
  },
  {
    id: 'insulation',
    label: 'Insulation / Cable Type',
    group: 'Materials & Construction',
    importance: 'high',
    extract: (e) =>
      collectKeywordLabels(e.combinedText, [
        ['FRLS', /\bFRLS\b/i],
        ['HFFR', /\bHFFR\b/i],
        ['ZHFR / LSZH', /\b(?:ZHFR|LSZH)\b/i],
        ['XLPE insulated', /\bXLPE\b/i],
        ['PVC insulated', /\bPVC\s+insulated\b/i],
        ['PVC sheathed', /\bPVC\s+sheathed\b/i],
        ['Single core', /\bsingle\s+core\b/i],
        ['Multicore / Flat cable', /\b(?:multi[\s-]?core|flat\s+cable)\b/i],
        ['Armoured', /\barmou?red\b/i],
        ['Unarmoured', /\bunarmou?red\b/i],
        ['Submersible cable', /\bsubmersible\b/i],
      ]).join(', '),
  },
  {
    id: 'crossSection',
    label: 'Cable / Wire Sizes',
    group: 'Electrical Ratings',
    importance: 'high',
    extract: (e) =>
      collectMatches(
        e.combinedText,
        /(\d+(?:\.\d+)?\s*(?:sq\.?\s*mm|sq\.?\s*cm|mm2|mm²))/gi
      ).join(', '),
  },
  {
    id: 'coresPoles',
    label: 'Cores / Poles / Phase',
    group: 'Electrical Ratings',
    importance: 'high',
    extract: (e) =>
      collectKeywordLabels(e.combinedText, [
        ['Single Pole (SP)', /\b(?:single\s+pole|\bSP\b)\b/i],
        ['SP&N (SPN)', /\b(?:single\s+pole\s+and\s+neutral|SP\s*&\s*N|\bSPN\b)\b/i],
        ['Double Pole (DP)', /\b(?:double\s+pole|\bDP\b)\b/i],
        ['Triple Pole (TP)', /\b(?:triple\s+pole|\bTP\b)\b/i],
        ['TP&N (TPN)', /\b(?:triple\s+pole\s+and\s+neutral|TP\s*&\s*N|\bTPN\b)\b/i],
        ['Four Pole (FP / 4P)', /\b(?:four\s+pole|4[\s-]?pole|\bFP\b)\b/i],
        ['3-Phase', /\b(?:three\s+phase|3[\s-]?phase)\b/i],
        ['1-Phase', /\b(?:single\s+phase|1[\s-]?phase)\b/i],
        ['3 Core', /\b3\s*core\b/i],
        ['4 Core', /\b4\s*core\b/i],
        ['3.5 Core', /\b3\.5\s*core\b/i],
        ['2 Core', /\b2\s*core\b/i],
      ]).join(', '),
  },
  {
    id: 'currentRating',
    label: 'Current / Sensitivity Rating',
    group: 'Electrical Ratings',
    importance: 'high',
    extract: (e) =>
      collectMatches(
        e.combinedText,
        /(\d+(?:\.\d+)?\s*(?:to\s+\d+(?:\.\d+)?\s*)?(?:mA|Amp(?:s|ere)?|A)\b)/g
      )
        .filter((v) => !/^1\s*A\b/i.test(v))
        .join(', '),
  },
  {
    id: 'voltageRating',
    label: 'Voltage Rating',
    group: 'Electrical Ratings',
    importance: 'high',
    extract: (e) =>
      collectMatches(
        e.combinedText,
        /(\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?\s*(?:kV|KV|V)\b)/g
      ).join(', '),
  },
  {
    id: 'faultRating',
    label: 'Breaking / S.C. Capacity',
    group: 'Electrical Ratings',
    importance: 'high',
    extract: (e) =>
      collectMatches(e.combinedText, /(\d+(?:\.\d+)?\s*(?:kA|KA|MVA)\b)/g).join(', '),
  },
  {
    id: 'powerCapacity',
    label: 'Power / Capacity (W / kW / kVA / TR)',
    group: 'Electrical Ratings',
    importance: 'high',
    extract: (e) =>
      collectMatches(
        e.combinedText,
        /(\d+(?:\.\d+)?\s*(?:kVA|KVA|kW|KW|MW|TR|HP|BHP|Watts?|W)\b)/gi
      ).join(', '),
  },
  {
    id: 'curveProtection',
    label: 'Trip Curve / IP / Class',
    group: 'Protection & Standards',
    importance: 'high',
    extract: (e) => {
      const parts: string[] = [];
      const curves = collectMatches(e.combinedText, /(["']?[BCD]["']?\s*curve)/gi);
      const ips = collectMatches(e.combinedText, /(\bIP\s*-?\s*\d{2}\b)/gi);
      const iks = collectMatches(e.combinedText, /(\bIK\s*-?\s*\d{2}\b)/gi);
      const cct = collectMatches(e.combinedText, /(\b\d{4}\s*K\b)/g);
      const cri = collectMatches(e.combinedText, /(\bCRI\s*(?:>=|>|≥)?\s*\d{2}\b)/gi);
      parts.push(...curves, ...ips, ...iks, ...cct, ...cri);
      return Array.from(new Set(parts)).join(', ');
    },
  },
  {
    id: 'dimensions',
    label: 'Dimensions / Thickness / Length',
    group: 'Physical & Dimensions',
    importance: 'medium',
    extract: (e) =>
      collectMatches(
        e.combinedText,
        /(\d+(?:\.\d+)?\s*(?:mm\s+thick|mm\s+dia|mm\s+width|mm\s+depth|mm\s+high|cm\s*[xX×]\s*\d+(?:\.\d+)?\s*cm|Meter(?:s)?\s+long|metres?\s+long|m\s+long))/gi
      ).join(', '),
  },
  {
    id: 'earthing',
    label: 'Earthing / Grounding Provision',
    group: 'Protection & Standards',
    importance: 'high',
    extract: (e) => {
      const d = e.combinedText;
      const m = d.match(/earthing\s+(?:the\s+point\s+)?with\s+[^.,;]+/i);
      if (m) return m[0].trim();
      const labels = collectKeywordLabels(d, [
        ['Earth wire included', /\bearth\s+wire\b/i],
        ['GI earth pipe / plate', /\bG\.?\s*I\.?\s+earth\s+(?:pipe|plate)\b/i],
        ['Copper earth plate / strip', /\bcopper\s+earth\s+(?:plate|strip)\b/i],
        ['Without charcoal/coke/salt', /without\s+charcoal/i],
        ['With charcoal/coke/salt', /(?:with|including)\s+charcoal/i],
      ]);
      return labels.join(', ');
    },
  },
  {
    id: 'standards',
    label: 'Standards / Compliance',
    group: 'Protection & Standards',
    importance: 'medium',
    extract: (e) => {
      const labels = collectKeywordLabels(e.combinedText, [
        ['ISI / BIS Marked', /\b(?:ISI\s+mark(?:ed)?|BIS)\b/i],
        ['Fire Rated / Retardant', /\b(?:FRLS|HFFR|ZHFR|fire\s+rated|fire\s+retardant)\b/i],
        ['Inductive Load Suitable', /\binductive\s+load\b/i],
        ['LED / Energy Efficient', /\b(?:LED|BLDC|star\s+rated|BEE)\b/i],
        ['Weatherproof / Outdoor', /\b(?:weather\s*proof|outdoor|IP\s*6[5-8])\b/i],
      ]);
      const isCodes = collectMatches(e.combinedText, /(\bIS\s*:?\s*\d{3,5}(?:\s*\([^)]+\))?)/gi);
      const iecCodes = collectMatches(e.combinedText, /(\bIEC\s*:?\s*\d{3,5})/gi);
      return Array.from(new Set([...labels, ...isCodes, ...iecCodes])).join(', ');
    },
  },
  {
    id: 'footnote',
    label: 'Footnote / Notes',
    group: 'Classification',
    importance: 'low',
    extract: (e) => e.item.f || '',
  },
];

function normalizeValueForDiff(val: string): string {
  return val
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.,;:/-]+$/g, '')
    .trim();
}

export function buildSpecComparisonRows(entries: CompareEntry[]): SpecComparisonRow[] {
  return SPEC_EXTRACTORS.map((def) => {
    const values = entries.map((e) => def.extract(e).trim());
    const nonEmptyCount = values.filter(Boolean).length;
    let status: SpecRowStatus = 'empty';
    if (nonEmptyCount === 0) {
      status = 'empty';
    } else if (nonEmptyCount === 1 && entries.length > 1) {
      status = 'unique';
    } else {
      const distinct = new Set(values.map(normalizeValueForDiff));
      status = distinct.size <= 1 ? 'same' : 'diff';
    }
    return {
      id: def.id,
      label: def.label,
      group: def.group,
      values,
      status,
      importance: def.importance,
    };
  });
}

export function buildKeyDiffHighlights(
  entries: CompareEntry[],
  specRows: SpecComparisonRow[]
): KeyDiffHighlight[] {
  if (entries.length < 2) return [];
  const highlights: KeyDiffHighlight[] = [];

  // 1. Unit mismatch warning
  const distinctUnits = Array.from(
    new Set(entries.map((e) => (e.unit && e.unit !== '–' ? e.unit.toLowerCase() : '')).filter(Boolean))
  );
  if (distinctUnits.length > 1) {
    highlights.push({
      label: 'Unit Mismatch',
      summary: entries.map((e) => `${e.displayCode}: ${e.unit}`).join(' vs '),
      tone: 'rose',
    });
  }

  // 2. Rate spread highlight (when comparable numeric rates exist)
  const priced = entries.filter((e) => e.rateMin !== null && e.rateMax !== null);
  if (priced.length >= 2) {
    const lows = priced.map((e) => e.rateMin as number);
    const highs = priced.map((e) => e.rateMax as number);
    const minAll = Math.min(...lows);
    const maxAll = Math.max(...highs);
    if (maxAll > minAll) {
      const pct = minAll > 0 ? ((maxAll - minAll) / minAll) * 100 : null;
      const spreadStr = `₹ ${minAll.toLocaleString('en-IN', { maximumFractionDigits: 2 })} – ₹ ${maxAll.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
      const diffStr = `Δ ₹ ${(maxAll - minAll).toLocaleString('en-IN', { maximumFractionDigits: 2 })}${pct !== null ? ` (${pct.toFixed(1)}%)` : ''}`;
      highlights.push({
        label: 'Rate Spread',
        summary: `${spreadStr} · ${diffStr}`,
        tone: 'emerald',
      });
    }
  }

  // 3. Top differing technical spec rows
  const priorityOrder = [
    'switchControl',
    'boxEnclosure',
    'scope',
    'conductor',
    'insulation',
    'crossSection',
    'coresPoles',
    'currentRating',
    'voltageRating',
    'faultRating',
    'powerCapacity',
    'curveProtection',
    'conduit',
    'mounting',
    'earthing',
    'dimensions',
  ];

  for (const id of priorityOrder) {
    if (highlights.length >= 7) break;
    const row = specRows.find((r) => r.id === id);
    if (!row || (row.status !== 'diff' && row.status !== 'unique')) continue;
    const summary = row.values
      .map((v, i) => `${entries[i].displayCode}: ${v || 'Not specified'}`)
      .join('  |  ');
    highlights.push({
      label: row.label,
      summary,
      tone: row.status === 'unique' ? 'cyan' : 'amber',
    });
  }

  return highlights;
}

/**
 * Word-level LCS diff comparing `targetText` against `baselineText`.
 * Highlights tokens that differ from the baseline description.
 */
function tokenizeForDiff(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=\s)|(?=\s)|(?=[,.;:()/])|(?<=[,.;:()/])/)
    .filter((t) => t.length > 0 && !/^\s+$/.test(t));
}

function normTok(t: string): string {
  return t.toLowerCase().replace(/[^a-z0-9.]/g, '');
}

export function computeWordDiffAgainstBaseline(
  baselineText: string,
  targetText: string
): { baselineTokens: DiffToken[]; targetTokens: DiffToken[] } {
  const aRaw = tokenizeForDiff(baselineText || '');
  const bRaw = tokenizeForDiff(targetText || '');

  // Fallback for extremely long descriptions to keep UI instantaneous
  if (aRaw.length * bRaw.length > 140000) {
    const aSet = new Set(aRaw.map(normTok).filter(Boolean));
    const bSet = new Set(bRaw.map(normTok).filter(Boolean));
    return {
      baselineTokens: aRaw.map((t) => ({
        text: t,
        kind: normTok(t) && !bSet.has(normTok(t)) ? 'missing' : 'same',
      })),
      targetTokens: bRaw.map((t) => ({
        text: t,
        kind: normTok(t) && !aSet.has(normTok(t)) ? 'changed' : 'same',
      })),
    };
  }

  const m = aRaw.length;
  const n = bRaw.length;
  const aNorm = aRaw.map(normTok);
  const bNorm = bRaw.map(normTok);

  // Use Uint16Array rows for compact memory and fast execution
  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (aNorm[i] === bNorm[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const baselineTokens: DiffToken[] = [];
  const targetTokens: DiffToken[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (aNorm[i] === bNorm[j]) {
      baselineTokens.push({ text: aRaw[i], kind: 'same' });
      targetTokens.push({ text: bRaw[j], kind: 'same' });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      const isPunct = /^[.,;:()/]+$/.test(aRaw[i]);
      baselineTokens.push({ text: aRaw[i], kind: isPunct ? 'same' : 'missing' });
      i++;
    } else {
      const isPunct = /^[.,;:()/]+$/.test(bRaw[j]);
      targetTokens.push({ text: bRaw[j], kind: isPunct ? 'same' : 'changed' });
      j++;
    }
  }
  while (i < m) {
    const isPunct = /^[.,;:()/]+$/.test(aRaw[i]);
    baselineTokens.push({ text: aRaw[i], kind: isPunct ? 'same' : 'missing' });
    i++;
  }
  while (j < n) {
    const isPunct = /^[.,;:()/]+$/.test(bRaw[j]);
    targetTokens.push({ text: bRaw[j], kind: isPunct ? 'same' : 'changed' });
    j++;
  }

  return { baselineTokens, targetTokens };
}

export function buildVariantMatrix(entries: CompareEntry[]): VariantMatchRow[] {
  const anyHasVariants = entries.some((e) => e.activeVariants.length > 0);
  if (!anyHasVariants) return [];

  const rowOrder: string[] = [];
  const rowMap = new Map<
    string,
    { label: string; cells: Array<{ variant: DSRVariantItem; rateNum: number } | null> }
  >();

  entries.forEach((entry, colIdx) => {
    entry.activeVariants.forEach((v) => {
      const normName = v.name
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .replace(/[.,;:()]+/g, '')
        .trim();
      const key = normName || v.code.toLowerCase();
      if (!rowMap.has(key)) {
        rowOrder.push(key);
        rowMap.set(key, {
          label: v.name || v.code,
          cells: Array(entries.length).fill(null),
        });
      }
      const rateNum = parseNumericRate(v.rate) ?? 0;
      const bucket = rowMap.get(key)!;
      if (!bucket.cells[colIdx]) {
        bucket.cells[colIdx] = { variant: v, rateNum };
      }
    });
  });

  return rowOrder.map((matchKey) => {
    const bucket = rowMap.get(matchKey)!;
    const validRates = bucket.cells
      .filter((c): c is { variant: DSRVariantItem; rateNum: number } => c !== null)
      .map((c) => c.rateNum);
    const minRate = validRates.length > 0 ? Math.min(...validRates) : 0;
    const maxRate = validRates.length > 0 ? Math.max(...validRates) : 0;
    const spread = maxRate - minRate;
    const spreadPct = minRate > 0 ? (spread / minRate) * 100 : null;
    const presentCount = validRates.length;
    return {
      matchKey,
      label: bucket.label,
      cells: bucket.cells,
      minRate,
      maxRate,
      spread,
      spreadPct,
      differs: spread > 0.009 || presentCount < entries.length,
    };
  });
}

export function buildTagComparison(entries: CompareEntry[]): TagComparisonResult {
  const tagSets = entries.map((e) => new Set((e.item.tg || []).filter(Boolean)));
  const allTags = new Set<string>();
  tagSets.forEach((s) => s.forEach((t) => allTags.add(t)));

  const shared: string[] = [];
  const allDiffering: string[] = [];
  allTags.forEach((t) => {
    if (tagSets.every((s) => s.has(t))) {
      shared.push(t);
    } else {
      allDiffering.push(t);
    }
  });

  const uniqueByEntry = entries.map((_, idx) => {
    const mine = tagSets[idx];
    const unique: string[] = [];
    mine.forEach((t) => {
      if (!shared.includes(t)) unique.push(t);
    });
    return unique.sort((a, b) => a.localeCompare(b));
  });

  return {
    shared: shared.sort((a, b) => a.localeCompare(b)),
    uniqueByEntry,
    allDiffering: allDiffering.sort((a, b) => a.localeCompare(b)),
  };
}

export function buildComparisonCsv(
  entries: CompareEntry[],
  specRows: SpecComparisonRow[]
): string {
  const esc = (v: string) => `"${(v || '').replace(/"/g, '""')}"`;
  const lines: string[] = [];

  lines.push(
    ['Attribute', 'Status', ...entries.map((e) => `${e.displayCode} (${e.unit})`)].map(esc).join(',')
  );
  lines.push(
    ['Rate (INR)', 'diff', ...entries.map((e) => e.rateLabel)].map(esc).join(',')
  );

  for (const row of specRows) {
    if (row.status === 'empty') continue;
    lines.push([row.label, row.status, ...row.values].map(esc).join(','));
  }

  lines.push(
    ['Full Specification', 'diff', ...entries.map((e) => e.item.d || '')].map(esc).join(',')
  );

  return lines.join('\n');
}
