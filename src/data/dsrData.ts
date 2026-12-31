import rawMasterItems from './dsrMasterItems.json';
import { DSRMasterItem } from '../types';

export {
  CATEGORIES,
  getItemTypesByCategory,
  getCategories,
  getItemMinRate,
  getItemMaxRate,
} from './dsrHelpers';

let cachedInitialItems: DSRMasterItem[] | null = null;

/**
 * Loads the pre-tagged DSR 2025 master catalog JSON with zero startup regex overhead.
 * Tags are pre-computed directly inside dsrMasterItems.json; live tag analysis runs
 * only when users edit or add custom catalog items.
 */
export function getInitialDsrMasterItems(): DSRMasterItem[] {
  if (cachedInitialItems) return cachedInitialItems;
  cachedInitialItems = (rawMasterItems as unknown as DSRMasterItem[]).map((item) => ({
    ...item,
    isDeleted: false,
    isModified: false,
    isCustomAdded: false,
    variants: (item.variants || []).map((v) => ({
      ...v,
      isDeleted: false,
      isModified: false,
    })),
  }));
  return cachedInitialItems;
}

export const INITIAL_DSR_MASTER_ITEMS: DSRMasterItem[] = getInitialDsrMasterItems();
