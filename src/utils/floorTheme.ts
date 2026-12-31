import { FLOOR_OPTIONS } from '../data/wattageTable';

export interface FloorColorTheme {
  name: string;
  // Floor group header banner surface (opaque/strong enough for sticky scrolling clarity)
  bannerBg: string;
  bannerBorder: string;
  bannerText: string;
  bannerMetaText: string;
  // Subtle left-tinted surface for Floor No. dropdown cell and floor badges
  badgeBg: string;
  badgeText: string;
  badgeBorder: string;
  // Floor dropdown select surface inside table rows
  selectBg: string;
  selectText: string;
  selectBorder: string;
  // Subtle row tint on hover / floor identification
  rowBg: string;
  rowHoverBg: string;
  // Floor subtotal row surface (opaque for sticky left cells)
  subtotalBg: string;
  subtotalStickyBg: string;
  subtotalText: string;
  subtotalBorder: string;
  // Quick add button inside floor header banner
  addBtn: string;
  // Small color swatch dot/indicator (used solely as floor key legend/selector)
  swatch: string;
}

const FLOOR_PALETTE: FloorColorTheme[] = [
  // 0: Basement-2 (Slate / Stone)
  {
    name: 'slate',
    bannerBg: 'bg-slate-200 dark:bg-slate-800',
    bannerBorder: 'border-slate-300 dark:border-slate-700',
    bannerText: 'text-slate-900 dark:text-slate-100',
    bannerMetaText: 'text-slate-700 dark:text-slate-300',
    badgeBg: 'bg-slate-200/80 dark:bg-slate-800',
    badgeText: 'text-slate-800 dark:text-slate-200',
    badgeBorder: 'border-slate-300 dark:border-slate-600',
    selectBg: 'bg-slate-100 dark:bg-slate-900',
    selectText: 'text-slate-800 dark:text-slate-200',
    selectBorder: 'border-slate-300 dark:border-slate-700 focus:border-slate-500',
    rowBg: 'bg-white dark:bg-slate-900',
    rowHoverBg: 'hover:bg-slate-100/80 dark:hover:bg-slate-800/50',
    subtotalBg: 'bg-slate-100 dark:bg-slate-800/90',
    subtotalStickyBg: 'bg-slate-100 dark:bg-slate-800',
    subtotalText: 'text-slate-900 dark:text-slate-100',
    subtotalBorder: 'border-slate-300 dark:border-slate-700',
    addBtn: 'bg-white dark:bg-slate-900 border-slate-400/60 dark:border-slate-600 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800',
    swatch: 'bg-slate-500',
  },
  // 1: Basement-1 (Zinc / Cool Steel)
  {
    name: 'stone',
    bannerBg: 'bg-stone-200 dark:bg-stone-800',
    bannerBorder: 'border-stone-300 dark:border-stone-700',
    bannerText: 'text-stone-900 dark:text-stone-100',
    bannerMetaText: 'text-stone-700 dark:text-stone-300',
    badgeBg: 'bg-stone-200/80 dark:bg-stone-800',
    badgeText: 'text-stone-800 dark:text-stone-200',
    badgeBorder: 'border-stone-300 dark:border-stone-600',
    selectBg: 'bg-stone-100 dark:bg-stone-900',
    selectText: 'text-stone-800 dark:text-stone-200',
    selectBorder: 'border-stone-300 dark:border-stone-700 focus:border-stone-500',
    rowBg: 'bg-white dark:bg-slate-900',
    rowHoverBg: 'hover:bg-stone-100/70 dark:hover:bg-stone-800/40',
    subtotalBg: 'bg-stone-100 dark:bg-stone-800/80',
    subtotalStickyBg: 'bg-stone-100 dark:bg-stone-800',
    subtotalText: 'text-stone-900 dark:text-stone-100',
    subtotalBorder: 'border-stone-300 dark:border-stone-700',
    addBtn: 'bg-white dark:bg-stone-900 border-stone-400/60 dark:border-stone-600 text-stone-800 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800',
    swatch: 'bg-stone-500',
  },
  // 2: Stilt / Parking (Steel Blue / Zinc)
  {
    name: 'zinc',
    bannerBg: 'bg-blue-100/70 dark:bg-slate-800',
    bannerBorder: 'border-blue-300/80 dark:border-blue-800/70',
    bannerText: 'text-blue-950 dark:text-blue-200',
    bannerMetaText: 'text-blue-800 dark:text-blue-300',
    badgeBg: 'bg-blue-100 dark:bg-blue-950/60',
    badgeText: 'text-blue-800 dark:text-blue-300',
    badgeBorder: 'border-blue-300 dark:border-blue-800',
    selectBg: 'bg-blue-50/90 dark:bg-blue-950/50',
    selectText: 'text-blue-900 dark:text-blue-200',
    selectBorder: 'border-blue-300/80 dark:border-blue-800/80 focus:border-blue-500',
    rowBg: 'bg-white dark:bg-slate-900',
    rowHoverBg: 'hover:bg-blue-50/60 dark:hover:bg-blue-950/30',
    subtotalBg: 'bg-blue-50 dark:bg-blue-950/40',
    subtotalStickyBg: 'bg-blue-50 dark:bg-slate-900',
    subtotalText: 'text-blue-900 dark:text-blue-200',
    subtotalBorder: 'border-blue-200 dark:border-blue-800/80',
    addBtn: 'bg-white dark:bg-slate-900 border-blue-300 dark:border-blue-700 text-blue-800 dark:text-blue-200 hover:bg-blue-50 dark:hover:bg-blue-950',
    swatch: 'bg-blue-500',
  },
  // 3: Ground Floor (Emerald)
  {
    name: 'emerald',
    bannerBg: 'bg-emerald-100 dark:bg-emerald-950/80',
    bannerBorder: 'border-emerald-300 dark:border-emerald-800',
    bannerText: 'text-emerald-950 dark:text-emerald-100',
    bannerMetaText: 'text-emerald-800 dark:text-emerald-300',
    badgeBg: 'bg-emerald-100 dark:bg-emerald-950/70',
    badgeText: 'text-emerald-800 dark:text-emerald-300',
    badgeBorder: 'border-emerald-300 dark:border-emerald-700',
    selectBg: 'bg-emerald-50/90 dark:bg-emerald-950/50',
    selectText: 'text-emerald-900 dark:text-emerald-200',
    selectBorder: 'border-emerald-300/80 dark:border-emerald-800 focus:border-emerald-500',
    rowBg: 'bg-white dark:bg-slate-900',
    rowHoverBg: 'hover:bg-emerald-50/60 dark:hover:bg-emerald-950/30',
    subtotalBg: 'bg-emerald-50 dark:bg-emerald-950/45',
    subtotalStickyBg: 'bg-emerald-50 dark:bg-emerald-950',
    subtotalText: 'text-emerald-900 dark:text-emerald-200',
    subtotalBorder: 'border-emerald-200 dark:border-emerald-800/80',
    addBtn: 'bg-white dark:bg-emerald-950 border-emerald-400/70 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-50 dark:hover:bg-emerald-900',
    swatch: 'bg-emerald-500',
  },
  // 4: 1st Floor (Sky)
  {
    name: 'sky',
    bannerBg: 'bg-sky-100 dark:bg-sky-950/80',
    bannerBorder: 'border-sky-300 dark:border-sky-800',
    bannerText: 'text-sky-950 dark:text-sky-100',
    bannerMetaText: 'text-sky-800 dark:text-sky-300',
    badgeBg: 'bg-sky-100 dark:bg-sky-950/70',
    badgeText: 'text-sky-800 dark:text-sky-300',
    badgeBorder: 'border-sky-300 dark:border-sky-700',
    selectBg: 'bg-sky-50/90 dark:bg-sky-950/50',
    selectText: 'text-sky-900 dark:text-sky-200',
    selectBorder: 'border-sky-300/80 dark:border-sky-800 focus:border-sky-500',
    rowBg: 'bg-white dark:bg-slate-900',
    rowHoverBg: 'hover:bg-sky-50/60 dark:hover:bg-sky-950/30',
    subtotalBg: 'bg-sky-50 dark:bg-sky-950/45',
    subtotalStickyBg: 'bg-sky-50 dark:bg-sky-950',
    subtotalText: 'text-sky-900 dark:text-sky-200',
    subtotalBorder: 'border-sky-200 dark:border-sky-800/80',
    addBtn: 'bg-white dark:bg-sky-950 border-sky-400/70 dark:border-sky-700 text-sky-800 dark:text-sky-200 hover:bg-sky-50 dark:hover:bg-sky-900',
    swatch: 'bg-sky-500',
  },
  // 5: 2nd Floor (Indigo)
  {
    name: 'indigo',
    bannerBg: 'bg-indigo-100 dark:bg-indigo-950/80',
    bannerBorder: 'border-indigo-300 dark:border-indigo-800',
    bannerText: 'text-indigo-950 dark:text-indigo-100',
    bannerMetaText: 'text-indigo-800 dark:text-indigo-300',
    badgeBg: 'bg-indigo-100 dark:bg-indigo-950/70',
    badgeText: 'text-indigo-800 dark:text-indigo-300',
    badgeBorder: 'border-indigo-300 dark:border-indigo-700',
    selectBg: 'bg-indigo-50/90 dark:bg-indigo-950/50',
    selectText: 'text-indigo-900 dark:text-indigo-200',
    selectBorder: 'border-indigo-300/80 dark:border-indigo-800 focus:border-indigo-500',
    rowBg: 'bg-white dark:bg-slate-900',
    rowHoverBg: 'hover:bg-indigo-50/60 dark:hover:bg-indigo-950/30',
    subtotalBg: 'bg-indigo-50 dark:bg-indigo-950/45',
    subtotalStickyBg: 'bg-indigo-50 dark:bg-indigo-950',
    subtotalText: 'text-indigo-900 dark:text-indigo-200',
    subtotalBorder: 'border-indigo-200 dark:border-indigo-800/80',
    addBtn: 'bg-white dark:bg-indigo-950 border-indigo-400/70 dark:border-indigo-700 text-indigo-800 dark:text-indigo-200 hover:bg-indigo-50 dark:hover:bg-indigo-900',
    swatch: 'bg-indigo-500',
  },
  // 6: 3rd Floor (Violet)
  {
    name: 'violet',
    bannerBg: 'bg-violet-100 dark:bg-violet-950/80',
    bannerBorder: 'border-violet-300 dark:border-violet-800',
    bannerText: 'text-violet-950 dark:text-violet-100',
    bannerMetaText: 'text-violet-800 dark:text-violet-300',
    badgeBg: 'bg-violet-100 dark:bg-violet-950/70',
    badgeText: 'text-violet-800 dark:text-violet-300',
    badgeBorder: 'border-violet-300 dark:border-violet-700',
    selectBg: 'bg-violet-50/90 dark:bg-violet-950/50',
    selectText: 'text-violet-900 dark:text-violet-200',
    selectBorder: 'border-violet-300/80 dark:border-violet-800 focus:border-violet-500',
    rowBg: 'bg-white dark:bg-slate-900',
    rowHoverBg: 'hover:bg-violet-50/60 dark:hover:bg-violet-950/30',
    subtotalBg: 'bg-violet-50 dark:bg-violet-950/45',
    subtotalStickyBg: 'bg-violet-50 dark:bg-violet-950',
    subtotalText: 'text-violet-900 dark:text-violet-200',
    subtotalBorder: 'border-violet-200 dark:border-violet-800/80',
    addBtn: 'bg-white dark:bg-violet-950 border-violet-400/70 dark:border-violet-700 text-violet-800 dark:text-violet-200 hover:bg-violet-50 dark:hover:bg-violet-900',
    swatch: 'bg-violet-500',
  },
  // 7: 4th Floor (Amber)
  {
    name: 'amber',
    bannerBg: 'bg-amber-100 dark:bg-amber-950/80',
    bannerBorder: 'border-amber-300 dark:border-amber-800',
    bannerText: 'text-amber-950 dark:text-amber-100',
    bannerMetaText: 'text-amber-800 dark:text-amber-300',
    badgeBg: 'bg-amber-100 dark:bg-amber-950/70',
    badgeText: 'text-amber-900 dark:text-amber-300',
    badgeBorder: 'border-amber-300 dark:border-amber-700',
    selectBg: 'bg-amber-50/90 dark:bg-amber-950/50',
    selectText: 'text-amber-950 dark:text-amber-200',
    selectBorder: 'border-amber-300/80 dark:border-amber-800 focus:border-amber-500',
    rowBg: 'bg-white dark:bg-slate-900',
    rowHoverBg: 'hover:bg-amber-50/60 dark:hover:bg-amber-950/30',
    subtotalBg: 'bg-amber-50 dark:bg-amber-950/45',
    subtotalStickyBg: 'bg-amber-50 dark:bg-amber-950',
    subtotalText: 'text-amber-950 dark:text-amber-200',
    subtotalBorder: 'border-amber-200 dark:border-amber-800/80',
    addBtn: 'bg-white dark:bg-amber-950 border-amber-400/70 dark:border-amber-700 text-amber-900 dark:text-amber-200 hover:bg-amber-50 dark:hover:bg-amber-900',
    swatch: 'bg-amber-500',
  },
  // 8: 5th Floor (Teal)
  {
    name: 'teal',
    bannerBg: 'bg-teal-100 dark:bg-teal-950/80',
    bannerBorder: 'border-teal-300 dark:border-teal-800',
    bannerText: 'text-teal-950 dark:text-teal-100',
    bannerMetaText: 'text-teal-800 dark:text-teal-300',
    badgeBg: 'bg-teal-100 dark:bg-teal-950/70',
    badgeText: 'text-teal-800 dark:text-teal-300',
    badgeBorder: 'border-teal-300 dark:border-teal-700',
    selectBg: 'bg-teal-50/90 dark:bg-teal-950/50',
    selectText: 'text-teal-900 dark:text-teal-200',
    selectBorder: 'border-teal-300/80 dark:border-teal-800 focus:border-teal-500',
    rowBg: 'bg-white dark:bg-slate-900',
    rowHoverBg: 'hover:bg-teal-50/60 dark:hover:bg-teal-950/30',
    subtotalBg: 'bg-teal-50 dark:bg-teal-950/45',
    subtotalStickyBg: 'bg-teal-50 dark:bg-teal-950',
    subtotalText: 'text-teal-900 dark:text-teal-200',
    subtotalBorder: 'border-teal-200 dark:border-teal-800/80',
    addBtn: 'bg-white dark:bg-teal-950 border-teal-400/70 dark:border-teal-700 text-teal-800 dark:text-teal-200 hover:bg-teal-50 dark:hover:bg-teal-900',
    swatch: 'bg-teal-500',
  },
  // 9: 6th Floor (Rose)
  {
    name: 'rose',
    bannerBg: 'bg-rose-100 dark:bg-rose-950/80',
    bannerBorder: 'border-rose-300 dark:border-rose-800',
    bannerText: 'text-rose-950 dark:text-rose-100',
    bannerMetaText: 'text-rose-800 dark:text-rose-300',
    badgeBg: 'bg-rose-100 dark:bg-rose-950/70',
    badgeText: 'text-rose-800 dark:text-rose-300',
    badgeBorder: 'border-rose-300 dark:border-rose-700',
    selectBg: 'bg-rose-50/90 dark:bg-rose-950/50',
    selectText: 'text-rose-900 dark:text-rose-200',
    selectBorder: 'border-rose-300/80 dark:border-rose-800 focus:border-rose-500',
    rowBg: 'bg-white dark:bg-slate-900',
    rowHoverBg: 'hover:bg-rose-50/60 dark:hover:bg-rose-950/30',
    subtotalBg: 'bg-rose-50 dark:bg-rose-950/45',
    subtotalStickyBg: 'bg-rose-50 dark:bg-rose-950',
    subtotalText: 'text-rose-900 dark:text-rose-200',
    subtotalBorder: 'border-rose-200 dark:border-rose-800/80',
    addBtn: 'bg-white dark:bg-rose-950 border-rose-400/70 dark:border-rose-700 text-rose-800 dark:text-rose-200 hover:bg-rose-50 dark:hover:bg-rose-900',
    swatch: 'bg-rose-500',
  },
  // 10: 7th Floor (Cyan)
  {
    name: 'cyan',
    bannerBg: 'bg-cyan-100 dark:bg-cyan-950/80',
    bannerBorder: 'border-cyan-300 dark:border-cyan-800',
    bannerText: 'text-cyan-950 dark:text-cyan-100',
    bannerMetaText: 'text-cyan-800 dark:text-cyan-300',
    badgeBg: 'bg-cyan-100 dark:bg-cyan-950/70',
    badgeText: 'text-cyan-800 dark:text-cyan-300',
    badgeBorder: 'border-cyan-300 dark:border-cyan-700',
    selectBg: 'bg-cyan-50/90 dark:bg-cyan-950/50',
    selectText: 'text-cyan-900 dark:text-cyan-200',
    selectBorder: 'border-cyan-300/80 dark:border-cyan-800 focus:border-cyan-500',
    rowBg: 'bg-white dark:bg-slate-900',
    rowHoverBg: 'hover:bg-cyan-50/60 dark:hover:bg-cyan-950/30',
    subtotalBg: 'bg-cyan-50 dark:bg-cyan-950/45',
    subtotalStickyBg: 'bg-cyan-50 dark:bg-cyan-950',
    subtotalText: 'text-cyan-900 dark:text-cyan-200',
    subtotalBorder: 'border-cyan-200 dark:border-cyan-800/80',
    addBtn: 'bg-white dark:bg-cyan-950 border-cyan-400/70 dark:border-cyan-700 text-cyan-800 dark:text-cyan-200 hover:bg-cyan-50 dark:hover:bg-cyan-900',
    swatch: 'bg-cyan-500',
  },
  // 11: 8th Floor (Orange)
  {
    name: 'orange',
    bannerBg: 'bg-orange-100 dark:bg-orange-950/80',
    bannerBorder: 'border-orange-300 dark:border-orange-800',
    bannerText: 'text-orange-950 dark:text-orange-100',
    bannerMetaText: 'text-orange-800 dark:text-orange-300',
    badgeBg: 'bg-orange-100 dark:bg-orange-950/70',
    badgeText: 'text-orange-800 dark:text-orange-300',
    badgeBorder: 'border-orange-300 dark:border-orange-700',
    selectBg: 'bg-orange-50/90 dark:bg-orange-950/50',
    selectText: 'text-orange-900 dark:text-orange-200',
    selectBorder: 'border-orange-300/80 dark:border-orange-800 focus:border-orange-500',
    rowBg: 'bg-white dark:bg-slate-900',
    rowHoverBg: 'hover:bg-orange-50/60 dark:hover:bg-orange-950/30',
    subtotalBg: 'bg-orange-50 dark:bg-orange-950/45',
    subtotalStickyBg: 'bg-orange-50 dark:bg-orange-950',
    subtotalText: 'text-orange-900 dark:text-orange-200',
    subtotalBorder: 'border-orange-200 dark:border-orange-800/80',
    addBtn: 'bg-white dark:bg-orange-950 border-orange-400/70 dark:border-orange-700 text-orange-800 dark:text-orange-200 hover:bg-orange-50 dark:hover:bg-orange-900',
    swatch: 'bg-orange-500',
  },
  // 12: 9th Floor (Fuchsia)
  {
    name: 'fuchsia',
    bannerBg: 'bg-fuchsia-100 dark:bg-fuchsia-950/80',
    bannerBorder: 'border-fuchsia-300 dark:border-fuchsia-800',
    bannerText: 'text-fuchsia-950 dark:text-fuchsia-100',
    bannerMetaText: 'text-fuchsia-800 dark:text-fuchsia-300',
    badgeBg: 'bg-fuchsia-100 dark:bg-fuchsia-950/70',
    badgeText: 'text-fuchsia-800 dark:text-fuchsia-300',
    badgeBorder: 'border-fuchsia-300 dark:border-fuchsia-700',
    selectBg: 'bg-fuchsia-50/90 dark:bg-fuchsia-950/50',
    selectText: 'text-fuchsia-900 dark:text-fuchsia-200',
    selectBorder: 'border-fuchsia-300/80 dark:border-fuchsia-800 focus:border-fuchsia-500',
    rowBg: 'bg-white dark:bg-slate-900',
    rowHoverBg: 'hover:bg-fuchsia-50/60 dark:hover:bg-fuchsia-950/30',
    subtotalBg: 'bg-fuchsia-50 dark:bg-fuchsia-950/45',
    subtotalStickyBg: 'bg-fuchsia-50 dark:bg-fuchsia-950',
    subtotalText: 'text-fuchsia-900 dark:text-fuchsia-200',
    subtotalBorder: 'border-fuchsia-200 dark:border-fuchsia-800/80',
    addBtn: 'bg-white dark:bg-fuchsia-950 border-fuchsia-400/70 dark:border-fuchsia-700 text-fuchsia-800 dark:text-fuchsia-200 hover:bg-fuchsia-50 dark:hover:bg-fuchsia-900',
    swatch: 'bg-fuchsia-500',
  },
  // 13: 10th Floor (Lime)
  {
    name: 'lime',
    bannerBg: 'bg-lime-100 dark:bg-lime-950/80',
    bannerBorder: 'border-lime-300 dark:border-lime-800',
    bannerText: 'text-lime-950 dark:text-lime-100',
    bannerMetaText: 'text-lime-800 dark:text-lime-300',
    badgeBg: 'bg-lime-100 dark:bg-lime-950/70',
    badgeText: 'text-lime-800 dark:text-lime-300',
    badgeBorder: 'border-lime-300 dark:border-lime-700',
    selectBg: 'bg-lime-50/90 dark:bg-lime-950/50',
    selectText: 'text-lime-900 dark:text-lime-200',
    selectBorder: 'border-lime-300/80 dark:border-lime-800 focus:border-lime-500',
    rowBg: 'bg-white dark:bg-slate-900',
    rowHoverBg: 'hover:bg-lime-50/60 dark:hover:bg-lime-950/30',
    subtotalBg: 'bg-lime-50 dark:bg-lime-950/45',
    subtotalStickyBg: 'bg-lime-50 dark:bg-lime-950',
    subtotalText: 'text-lime-900 dark:text-lime-200',
    subtotalBorder: 'border-lime-200 dark:border-lime-800/80',
    addBtn: 'bg-white dark:bg-lime-950 border-lime-400/70 dark:border-lime-700 text-lime-800 dark:text-lime-200 hover:bg-lime-50 dark:hover:bg-lime-900',
    swatch: 'bg-lime-500',
  },
  // 14: Terrace / Roof (Warm Amber / Copper)
  {
    name: 'yellow',
    bannerBg: 'bg-yellow-100 dark:bg-yellow-950/80',
    bannerBorder: 'border-yellow-300 dark:border-yellow-800',
    bannerText: 'text-yellow-950 dark:text-yellow-100',
    bannerMetaText: 'text-yellow-800 dark:text-yellow-300',
    badgeBg: 'bg-yellow-100 dark:bg-yellow-950/70',
    badgeText: 'text-yellow-900 dark:text-yellow-300',
    badgeBorder: 'border-yellow-300 dark:border-yellow-700',
    selectBg: 'bg-yellow-50/90 dark:bg-yellow-950/50',
    selectText: 'text-yellow-950 dark:text-yellow-200',
    selectBorder: 'border-yellow-300/80 dark:border-yellow-800 focus:border-yellow-500',
    rowBg: 'bg-white dark:bg-slate-900',
    rowHoverBg: 'hover:bg-yellow-50/60 dark:hover:bg-yellow-950/30',
    subtotalBg: 'bg-yellow-50 dark:bg-yellow-950/45',
    subtotalStickyBg: 'bg-yellow-50 dark:bg-yellow-950',
    subtotalText: 'text-yellow-950 dark:text-yellow-200',
    subtotalBorder: 'border-yellow-200 dark:border-yellow-800/80',
    addBtn: 'bg-white dark:bg-yellow-950 border-yellow-400/70 dark:border-yellow-700 text-yellow-900 dark:text-yellow-200 hover:bg-yellow-50 dark:hover:bg-yellow-900',
    swatch: 'bg-yellow-500',
  },
];

const FLOOR_INDEX_MAP = new Map<string, number>(
  FLOOR_OPTIONS.map((f, idx) => [f.toLowerCase(), idx])
);

function hashString(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

/**
 * Returns a consistent, accessible Light/Dark color theme for any building floor.
 */
export function getFloorColorTheme(floorName?: string): FloorColorTheme {
  const normalized = (floorName || 'Ground Floor').trim().toLowerCase();
  const knownIdx = FLOOR_INDEX_MAP.get(normalized);
  if (knownIdx !== undefined) {
    return FLOOR_PALETTE[knownIdx % FLOOR_PALETTE.length];
  }
  return FLOOR_PALETTE[hashString(normalized) % FLOOR_PALETTE.length];
}

/**
 * Orders floor names in standard building sequence (Basement → Stilt → Ground → Upper → Roof),
 * appending any custom floors alphabetically afterwards.
 */
export function sortFloorsByBuildingOrder(floorNames: Iterable<string>): string[] {
  const present = new Set<string>();
  for (const f of floorNames) {
    present.add((f || 'Ground Floor').trim() || 'Ground Floor');
  }
  const ordered: string[] = [];
  for (const standard of FLOOR_OPTIONS) {
    if (present.has(standard)) {
      ordered.push(standard);
      present.delete(standard);
    }
  }
  const extras = Array.from(present).sort((a, b) => a.localeCompare(b));
  return [...ordered, ...extras];
}
