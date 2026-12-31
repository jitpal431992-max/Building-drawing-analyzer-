export const STORAGE_KEY_SYNCED_ROOMS = 'dsr_plane_tracer_rooms_v1';

export type InventorySyncMode = 'smart' | 'replace' | 'append';

export interface SyncedFloorPlanRoom {
  floor: string;
  roomName: string;
  sqmt: number;
  sqft: number;
  hvac?: boolean;
}
