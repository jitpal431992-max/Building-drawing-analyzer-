/**
 * Fast debounced browser JSON persistence & full-project Export/Import utility.
 *
 * - Coalesces rapid state changes (typing, sliders, CAD dragging) so JSON.stringify
 *   and localStorage.setItem run off the hot interaction path.
 * - Automatically flushes pending writes on pagehide / visibilitychange / beforeunload.
 * - Exports and imports a single validated `.json` project snapshot covering all workflow modules.
 */

export const PROJECT_STORAGE_KEYS = {
  floorPlanState: 'plane_tracer_studio_state_v1',
  syncedFloorPlanRooms: 'dsr_plane_tracer_rooms_v1',
  inventoryRows: 'dsr_inventory_table_v1',
  inventorySchema: 'dsr_inventory_schema_v1',
  luxSettings: 'dsr_inventory_lux_settings_v1',
  hvacSettings: 'dsr_inventory_hvac_settings_v1',
  inventoryVisibleCols: 'dsr_inventory_visible_cols_v4',
  buildingLoadSettings: 'dsr_building_load_settings_v1',
  mcbDbSettings: 'dsr_mcbdb_settings_v1',
  mcbDbSld: 'dsr_mcbdb_sld_v1',
  mappingOpts: 'dsr_mapping_options_v1',
  mappingOverrides: 'dsr_mapping_code_overrides_v1',
  estimateItems: 'dsr_master_estimate_items_v4',
  compareRefs: 'dsr_compare_refs_v1',
  theme: 'cpwd_dsr_theme',
} as const;

export type ProjectStorageKey =
  (typeof PROJECT_STORAGE_KEYS)[keyof typeof PROJECT_STORAGE_KEYS];

const ALLOWED_IMPORT_KEYS = new Set<string>(Object.values(PROJECT_STORAGE_KEYS));

interface PendingWrite {
  timer: number;
  serialize: () => string;
}

const pendingWrites = new Map<string, PendingWrite>();
let lifecycleListenersInstalled = false;

function commitWrite(key: string, entry: PendingWrite): void {
  window.clearTimeout(entry.timer);
  pendingWrites.delete(key);
  try {
    localStorage.setItem(key, entry.serialize());
  } catch (err) {
    // Storage quota exceeded or unavailable; fail softly so UI stays responsive.
    console.warn(`[projectJsonStore] Could not save key "${key}":`, err);
  }
}

export function flushPendingJsonSaves(): void {
  if (typeof window === 'undefined' || pendingWrites.size === 0) return;
  const entries = Array.from(pendingWrites.entries());
  for (const [key, entry] of entries) {
    commitWrite(key, entry);
  }
}

function ensureLifecycleListeners(): void {
  if (lifecycleListenersInstalled || typeof window === 'undefined') return;
  lifecycleListenersInstalled = true;
  window.addEventListener('beforeunload', flushPendingJsonSaves);
  window.addEventListener('pagehide', flushPendingJsonSaves);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushPendingJsonSaves();
    }
  });
}

/**
 * Schedules a debounced JSON write to localStorage. Repeated calls for the same key
 * within `delayMs` cancel the previous timer so only the latest snapshot is serialized.
 */
export function scheduleJsonSave(
  key: string,
  value: unknown,
  delayMs = 250
): void {
  if (typeof window === 'undefined') return;
  ensureLifecycleListeners();
  const prev = pendingWrites.get(key);
  if (prev) {
    window.clearTimeout(prev.timer);
  }
  const entry: PendingWrite = {
    serialize: () => JSON.stringify(value),
    timer: 0,
  };
  entry.timer = window.setTimeout(() => commitWrite(key, entry), delayMs);
  pendingWrites.set(key, entry);
}

/**
 * Cancels a pending debounced save for a key (e.g., before removing or resetting it).
 */
export function cancelPendingJsonSave(key: string): void {
  const prev = pendingWrites.get(key);
  if (prev) {
    window.clearTimeout(prev.timer);
    pendingWrites.delete(key);
  }
}

/**
 * Reads and parses a JSON value from localStorage safely.
 */
export function readJsonKey<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export interface ProjectJsonBackup {
  format: 'cpwd-dsr-project-backup';
  version: 1;
  exportedAt: string;
  data: Record<string, unknown>;
}

/**
 * Builds a complete compact JSON snapshot of all user project data (excluding static DSR catalog baseline).
 */
export function buildProjectJsonBackup(): ProjectJsonBackup {
  flushPendingJsonSaves();
  const data: Record<string, unknown> = {};
  for (const key of ALLOWED_IMPORT_KEYS) {
    try {
      const raw = localStorage.getItem(key);
      if (raw !== null) {
        data[key] = key === PROJECT_STORAGE_KEYS.theme ? raw : JSON.parse(raw);
      }
    } catch {
      // Skip malformed entry gracefully
    }
  }
  return {
    format: 'cpwd-dsr-project-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    data,
  };
}

/**
 * Downloads the full project snapshot as a compact `.json` file.
 */
export function downloadProjectJsonBackup(filenamePrefix = 'DSR_Project_Backup'): number {
  const backup = buildProjectJsonBackup();
  const keyCount = Object.keys(backup.data).length;
  const blob = new Blob([JSON.stringify(backup)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `${filenamePrefix}_${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return keyCount;
}

/**
 * Validates and restores a previously exported project `.json` backup file into localStorage.
 * Returns the number of restored storage sections.
 */
export async function importProjectJsonBackup(file: File): Promise<number> {
  flushPendingJsonSaves();
  const text = await file.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('The selected file is not valid JSON.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid project backup format.');
  }

  const candidate = parsed as Partial<ProjectJsonBackup> & Record<string, unknown>;
  const sourceData =
    candidate.format === 'cpwd-dsr-project-backup' &&
    candidate.data &&
    typeof candidate.data === 'object'
      ? candidate.data
      : candidate;

  let restoredCount = 0;
  for (const [key, value] of Object.entries(sourceData)) {
    if (!ALLOWED_IMPORT_KEYS.has(key)) continue;
    cancelPendingJsonSave(key);
    try {
      if (key === PROJECT_STORAGE_KEYS.theme && typeof value === 'string') {
        localStorage.setItem(key, value);
      } else {
        localStorage.setItem(key, JSON.stringify(value));
      }
      restoredCount++;
    } catch {
      throw new Error('Browser storage quota exceeded while importing backup.');
    }
  }

  if (restoredCount === 0) {
    throw new Error('No recognized project data found inside this JSON file.');
  }
  return restoredCount;
}
