import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ColumnDefaultPowerSource, InventoryLoadGroup } from '../types';
import {
  PersistedCustomColumn,
  PersistedInventorySchema,
  ResolvedInventorySchema,
  loadPersistedInventorySchema,
  resolveInventorySchema,
  savePersistedInventorySchema,
} from '../data/inventorySchema';

export interface AddInventoryColumnInput {
  group: InventoryLoadGroup;
  label: string;
  defaultWattage: number;
  // Light Load
  lumenPerWatt?: number;
  mountingType?: string;
  // Fan Load
  airDeliveryCfm?: number;
  diameterMm?: number;
  // Socket / AC
  defaultPowerSource?: ColumnDefaultPowerSource;
}

export interface DeleteColumnResult {
  key: string;
  label: string;
  badgeId: string;
  group: InventoryLoadGroup;
  isBuiltIn: boolean;
}

interface InventorySchemaContextValue {
  persisted: PersistedInventorySchema;
  schema: ResolvedInventorySchema;
  addColumn: (input: AddInventoryColumnInput) => { key: string; badgeId: string };
  deleteColumn: (key: string) => DeleteColumnResult | null;
  undoLastDelete: () => DeleteColumnResult | null;
  restoreDefaults: (options?: { keepCustom?: boolean }) => void;
  canUndo: boolean;
}

const InventorySchemaContext = createContext<InventorySchemaContextValue | null>(null);

export const InventorySchemaProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [persisted, setPersisted] = useState<PersistedInventorySchema>(() =>
    loadPersistedInventorySchema()
  );
  const undoStackRef = useRef<PersistedInventorySchema[]>([]);
  const [canUndo, setCanUndo] = useState(false);

  useEffect(() => {
    savePersistedInventorySchema(persisted);
  }, [persisted]);

  const schema = useMemo(() => resolveInventorySchema(persisted), [persisted]);

  const addColumn = useCallback(
    (input: AddInventoryColumnInput) => {
      const slug = input.label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 20);
      const uniqueSuffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
      const key = `custom_${input.group}_${slug || 'item'}_${uniqueSuffix}`;
      const id = `inv_hdr_${key}`;
      const badgeId = schema.getNextBadgeId(input.group);

      const newCol: PersistedCustomColumn = {
        id,
        key,
        label: input.label.trim(),
        group: input.group,
        defaultWattage: Math.max(0, Number(input.defaultWattage) || 0),
        lumenPerWatt:
          input.group === 'light' && input.lumenPerWatt !== undefined
            ? Math.max(0, Number(input.lumenPerWatt))
            : undefined,
        mountingType:
          input.group === 'light' && input.mountingType ? input.mountingType.trim() : undefined,
        airDeliveryCfm:
          input.group === 'fan' && input.airDeliveryCfm !== undefined
            ? Math.max(0, Number(input.airDeliveryCfm))
            : undefined,
        diameterMm:
          input.group === 'fan' && input.diameterMm !== undefined
            ? Math.max(0, Number(input.diameterMm))
            : undefined,
        defaultPowerSource:
          input.defaultPowerSource ||
          (input.group === 'light' || input.group === 'fan' ? 'connected' : 'raw'),
        createdAt: Date.now(),
      };

      setPersisted((prev) => ({
        ...prev,
        customColumns: [...prev.customColumns, newCol],
      }));

      return { key, badgeId };
    },
    [schema]
  );

  const lastDeletedMetaRef = useRef<DeleteColumnResult | null>(null);

  const deleteColumn = useCallback(
    (key: string): DeleteColumnResult | null => {
      const col = schema.byKey[key];
      if (!col || col.group === 'core' || col.group === 'lux' || col.group === 'hvac') {
        return null;
      }

      const meta: DeleteColumnResult = {
        key: col.key,
        label: col.label,
        badgeId: col.badgeId,
        group: col.group,
        isBuiltIn: Boolean(col.isBuiltIn),
      };

      undoStackRef.current.push({
        deletedBuiltInKeys: [...persisted.deletedBuiltInKeys],
        customColumns: [...persisted.customColumns],
      });
      lastDeletedMetaRef.current = meta;
      setCanUndo(true);

      setPersisted((prev) => {
        if (col.isBuiltIn) {
          if (prev.deletedBuiltInKeys.includes(key)) return prev;
          return {
            ...prev,
            deletedBuiltInKeys: [...prev.deletedBuiltInKeys, key],
          };
        }
        return {
          ...prev,
          customColumns: prev.customColumns.filter((c) => c.key !== key),
        };
      });

      return meta;
    },
    [schema, persisted]
  );

  const undoLastDelete = useCallback((): DeleteColumnResult | null => {
    const previous = undoStackRef.current.pop();
    if (!previous) return null;
    setPersisted(previous);
    setCanUndo(undoStackRef.current.length > 0);
    const meta = lastDeletedMetaRef.current;
    lastDeletedMetaRef.current = null;
    return meta;
  }, []);

  const restoreDefaults = useCallback((options?: { keepCustom?: boolean }) => {
    const keepCustom = options?.keepCustom !== false;
    undoStackRef.current = [];
    lastDeletedMetaRef.current = null;
    setCanUndo(false);
    setPersisted((prev) => ({
      deletedBuiltInKeys: [],
      customColumns: keepCustom ? prev.customColumns : [],
    }));
  }, []);

  const value = useMemo<InventorySchemaContextValue>(
    () => ({
      persisted,
      schema,
      addColumn,
      deleteColumn,
      undoLastDelete,
      restoreDefaults,
      canUndo,
    }),
    [persisted, schema, addColumn, deleteColumn, undoLastDelete, restoreDefaults, canUndo]
  );

  return (
    <InventorySchemaContext.Provider value={value}>{children}</InventorySchemaContext.Provider>
  );
};

export function useInventorySchema(): InventorySchemaContextValue {
  const ctx = useContext(InventorySchemaContext);
  if (!ctx) {
    throw new Error('useInventorySchema must be used inside InventorySchemaProvider');
  }
  return ctx;
}
