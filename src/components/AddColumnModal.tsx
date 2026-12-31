import React, { useEffect, useMemo, useState } from 'react';
import { X, Plus, Lightbulb, Fan, Plug, Wind } from 'lucide-react';
import { ColumnDefaultPowerSource, InventoryLoadGroup } from '../types';
import { LIGHT_MOUNTING_OPTIONS, LOAD_GROUP_META } from '../data/inventorySchema';
import { AddInventoryColumnInput } from '../context/InventorySchemaContext';

interface AddColumnModalProps {
  isOpen: boolean;
  group: InventoryLoadGroup | null;
  nextBadgeId: string;
  existingLabels: string[];
  onClose: () => void;
  onAdd: (input: AddInventoryColumnInput) => void;
}

const CMM_TO_CFM = 35.3147;

const GROUP_ICON: Record<InventoryLoadGroup, React.ReactNode> = {
  light: <Lightbulb className="w-4 h-4 text-amber-600 dark:text-amber-400" />,
  fan: <Fan className="w-4 h-4 text-teal-600 dark:text-teal-400" />,
  socket: <Plug className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />,
  ac: <Wind className="w-4 h-4 text-sky-600 dark:text-sky-400" />,
};

const GROUP_ACCENT_BADGE: Record<InventoryLoadGroup, string> = {
  light:
    'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-500/40',
  fan:
    'bg-teal-100 dark:bg-teal-950/70 text-teal-800 dark:text-teal-300 border-teal-300 dark:border-teal-500/40',
  socket:
    'bg-indigo-100 dark:bg-indigo-950/70 text-indigo-800 dark:text-indigo-300 border-indigo-300 dark:border-indigo-500/40',
  ac:
    'bg-sky-100 dark:bg-sky-950/70 text-sky-800 dark:text-sky-300 border-sky-300 dark:border-sky-500/40',
};

export const AddColumnModal: React.FC<AddColumnModalProps> = ({
  isOpen,
  group,
  nextBadgeId,
  existingLabels,
  onClose,
  onAdd,
}) => {
  const [label, setLabel] = useState('');
  // Light Load fields
  const [lumenPerWatt, setLumenPerWatt] = useState('100');
  const [wattage, setWattage] = useState('');
  const [mountingChoice, setMountingChoice] = useState<string>(LIGHT_MOUNTING_OPTIONS[0]);
  const [customMounting, setCustomMounting] = useState('');
  // Fan Load fields
  const [airDelivery, setAirDelivery] = useState('');
  const [airUnit, setAirUnit] = useState<'CFM' | 'CMM'>('CFM');
  const [diameterMm, setDiameterMm] = useState('');
  // Socket / AC fields
  const [defaultPowerSource, setDefaultPowerSource] = useState<ColumnDefaultPowerSource>('raw');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !group) return;
    setLabel('');
    setLumenPerWatt('100');
    setWattage(group === 'light' ? '18' : group === 'fan' ? '50' : group === 'socket' ? '100' : '1500');
    setMountingChoice(LIGHT_MOUNTING_OPTIONS[0]);
    setCustomMounting('');
    setAirDelivery(group === 'fan' ? '7400' : '');
    setAirUnit('CFM');
    setDiameterMm(group === 'fan' ? '1200' : '');
    setDefaultPowerSource(group === 'light' || group === 'fan' ? 'connected' : 'raw');
    setError(null);
  }, [isOpen, group]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const computedLumens = useMemo(() => {
    const w = parseFloat(wattage);
    const lpw = parseFloat(lumenPerWatt);
    if (!Number.isFinite(w) || !Number.isFinite(lpw) || w < 0 || lpw < 0) return 0;
    return Math.round(w * lpw);
  }, [wattage, lumenPerWatt]);

  const normalizedAirCfm = useMemo(() => {
    const val = parseFloat(airDelivery);
    if (!Number.isFinite(val) || val < 0) return 0;
    return airUnit === 'CMM' ? Math.round(val * CMM_TO_CFM) : Math.round(val);
  }, [airDelivery, airUnit]);

  const normalizedAirCmm = useMemo(() => {
    const val = parseFloat(airDelivery);
    if (!Number.isFinite(val) || val < 0) return 0;
    return airUnit === 'CMM' ? Number(val.toFixed(1)) : Number((val / CMM_TO_CFM).toFixed(1));
  }, [airDelivery, airUnit]);

  if (!isOpen || !group) return null;

  const meta = LOAD_GROUP_META[group];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = label.trim();
    if (!trimmed) {
      setError('Please enter a column name.');
      return;
    }
    const lowerSet = new Set(existingLabels.map((l) => l.trim().toLowerCase()));
    if (lowerSet.has(trimmed.toLowerCase())) {
      setError(`A column named "${trimmed}" already exists.`);
      return;
    }

    if (group === 'light') {
      const lpw = parseFloat(lumenPerWatt);
      const w = parseFloat(wattage);
      if (!Number.isFinite(lpw) || lpw <= 0) {
        setError('Please enter a valid Lumen/Watt (lm/W) greater than 0.');
        return;
      }
      if (!Number.isFinite(w) || w <= 0) {
        setError('Please enter a valid Watt of Fittings (W) greater than 0.');
        return;
      }
      const mounting = mountingChoice === '__custom__' ? customMounting.trim() : mountingChoice;
      if (!mounting) {
        setError('Please specify a mounting type.');
        return;
      }
      onAdd({
        group: 'light',
        label: trimmed,
        defaultWattage: w,
        lumenPerWatt: lpw,
        mountingType: mounting,
        defaultPowerSource: 'connected',
      });
      onClose();
      return;
    }

    if (group === 'fan') {
      const air = parseFloat(airDelivery);
      const dia = parseFloat(diameterMm);
      const w = wattage.trim() === '' ? 0 : parseFloat(wattage);
      if (!Number.isFinite(air) || air <= 0) {
        setError(`Please enter a valid Air Delivery (${airUnit}) greater than 0.`);
        return;
      }
      if (!Number.isFinite(dia) || dia <= 0) {
        setError('Please enter a valid Diameter (mm) greater than 0.');
        return;
      }
      if (!Number.isFinite(w) || w < 0) {
        setError('Wattage must be 0 or greater.');
        return;
      }
      onAdd({
        group: 'fan',
        label: trimmed,
        airDeliveryCfm: normalizedAirCfm,
        diameterMm: Math.round(dia),
        defaultWattage: w,
        defaultPowerSource: 'connected',
      });
      onClose();
      return;
    }

    if (group === 'socket') {
      const w = parseFloat(wattage);
      if (!Number.isFinite(w) || w <= 0) {
        setError('Please enter a valid Wattage (W) greater than 0.');
        return;
      }
      onAdd({
        group: 'socket',
        label: trimmed,
        defaultWattage: w,
        defaultPowerSource,
      });
      onClose();
      return;
    }

    // AC group
    const w = parseFloat(wattage);
    if (!Number.isFinite(w) || w <= 0) {
      setError('Please enter a valid Wattage (W) greater than 0.');
      return;
    }
    onAdd({
      group: 'ac',
      label: trimmed,
      defaultWattage: w,
      defaultPowerSource: defaultPowerSource === 'emergency' ? 'emergency' : 'raw',
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-column-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
          <div className="flex items-center gap-2">
            {GROUP_ICON[group]}
            <div>
              <h3
                id="add-column-modal-title"
                className="text-sm font-bold text-slate-950 dark:text-white leading-tight"
              >
                Add {meta.label} Column
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                Will be created as{' '}
                <span
                  className={`inline-block font-mono font-bold text-[10px] px-1.5 py-0.25 rounded border ${GROUP_ACCENT_BADGE[group]}`}
                >
                  {nextBadgeId}
                </span>{' '}
                and propagated across all load &amp; BOQ views.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3.5 text-xs">
          {/* Column Name */}
          <div className="space-y-1">
            <label className="block font-semibold text-slate-800 dark:text-slate-200">
              Column Name <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              autoFocus
              value={label}
              onChange={(e) => {
                setLabel(e.target.value);
                if (error) setError(null);
              }}
              placeholder={
                group === 'light'
                  ? 'e.g. 12W LED Downlight'
                  : group === 'fan'
                  ? 'e.g. 900mm Ceiling Fan'
                  : group === 'socket'
                  ? 'e.g. 20A Metal Clad Socket'
                  : 'e.g. Cassette AC 2.0 TR'
              }
              className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-950 dark:text-white placeholder-slate-400 focus:outline-none focus:border-emerald-500"
            />
          </div>

          {/* Group-specific fields */}
          {group === 'light' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block font-semibold text-slate-800 dark:text-slate-200">
                    Lumen / Watt (lm/W) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={lumenPerWatt}
                    onChange={(e) => {
                      setLumenPerWatt(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="100"
                    className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-950 dark:text-white font-mono tabular-nums focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block font-semibold text-slate-800 dark:text-slate-200">
                    Watt of Fittings (W) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={wattage}
                    onChange={(e) => {
                      setWattage(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="18"
                    className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-950 dark:text-white font-mono tabular-nums focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div className="px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-500/30 flex items-center justify-between">
                <span className="text-[11px] text-amber-900 dark:text-amber-200 font-medium">
                  Computed Lumens / Fitting
                </span>
                <span className="font-mono font-bold text-amber-800 dark:text-amber-300 tabular-nums">
                  {computedLumens.toLocaleString()} lm
                </span>
              </div>

              <div className="space-y-1">
                <label className="block font-semibold text-slate-800 dark:text-slate-200">
                  Mounting Type <span className="text-rose-500">*</span>
                </label>
                <select
                  value={mountingChoice}
                  onChange={(e) => {
                    setMountingChoice(e.target.value);
                    if (error) setError(null);
                  }}
                  className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-950 dark:text-white focus:outline-none focus:border-amber-500"
                >
                  {LIGHT_MOUNTING_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                  <option value="__custom__">Custom mounting...</option>
                </select>
                {mountingChoice === '__custom__' && (
                  <input
                    type="text"
                    value={customMounting}
                    onChange={(e) => {
                      setCustomMounting(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="Enter mounting type (e.g. Track, Bollard)"
                    className="w-full mt-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-950 dark:text-white placeholder-slate-400 focus:outline-none focus:border-amber-500"
                  />
                )}
              </div>
            </>
          )}

          {group === 'fan' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="font-semibold text-slate-800 dark:text-slate-200">
                      Air Delivery <span className="text-rose-500">*</span>
                    </label>
                    <div className="inline-flex rounded border border-slate-300 dark:border-slate-700 overflow-hidden text-[10px]">
                      {(['CFM', 'CMM'] as const).map((unit) => (
                        <button
                          key={unit}
                          type="button"
                          onClick={() => setAirUnit(unit)}
                          className={`px-1.5 py-0.5 font-semibold transition-colors ${
                            airUnit === unit
                              ? 'bg-teal-600 text-white'
                              : 'bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {unit}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={airDelivery}
                    onChange={(e) => {
                      setAirDelivery(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder={airUnit === 'CFM' ? '7400' : '210'}
                    className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-950 dark:text-white font-mono tabular-nums focus:outline-none focus:border-teal-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block font-semibold text-slate-800 dark:text-slate-200">
                    Diameter (mm) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={diameterMm}
                    onChange={(e) => {
                      setDiameterMm(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="1200"
                    className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-950 dark:text-white font-mono tabular-nums focus:outline-none focus:border-teal-500"
                  />
                </div>
              </div>

              {airDelivery && Number(airDelivery) > 0 && (
                <div className="px-3 py-1.5 rounded-lg bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-500/30 flex items-center justify-between text-[11px]">
                  <span className="text-teal-900 dark:text-teal-200">Normalized Air Delivery</span>
                  <span className="font-mono font-semibold text-teal-800 dark:text-teal-300 tabular-nums">
                    {normalizedAirCfm.toLocaleString()} CFM · {normalizedAirCmm} CMM
                  </span>
                </div>
              )}

              <div className="space-y-1">
                <label className="block font-semibold text-slate-800 dark:text-slate-200">
                  Wattage (W){' '}
                  <span className="text-slate-500 font-normal">(optional, default 0W)</span>
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={wattage}
                  onChange={(e) => {
                    setWattage(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="50"
                  className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-950 dark:text-white font-mono tabular-nums focus:outline-none focus:border-teal-500"
                />
              </div>
            </>
          )}

          {group === 'socket' && (
            <>
              <div className="space-y-1">
                <label className="block font-semibold text-slate-800 dark:text-slate-200">
                  Wattage (W) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  value={wattage}
                  onChange={(e) => {
                    setWattage(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="1000"
                  className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-950 dark:text-white font-mono tabular-nums focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="space-y-1">
                <label className="block font-semibold text-slate-800 dark:text-slate-200">
                  Default Power Source{' '}
                  <span className="text-slate-500 font-normal">(optional)</span>
                </label>
                <select
                  value={defaultPowerSource}
                  onChange={(e) => setDefaultPowerSource(e.target.value as ColumnDefaultPowerSource)}
                  className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-950 dark:text-white focus:outline-none focus:border-indigo-500"
                >
                  <option value="raw">Raw Power (toggleable per room)</option>
                  <option value="emergency">Emergency / UPS / DG (toggleable per room)</option>
                  <option value="connected">Connected Load (always included)</option>
                </select>
              </div>
            </>
          )}

          {group === 'ac' && (
            <>
              <div className="space-y-1">
                <label className="block font-semibold text-slate-800 dark:text-slate-200">
                  Wattage (W) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  value={wattage}
                  onChange={(e) => {
                    setWattage(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="1500"
                  className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-950 dark:text-white font-mono tabular-nums focus:outline-none focus:border-sky-500"
                />
              </div>

              <div className="space-y-1">
                <label className="block font-semibold text-slate-800 dark:text-slate-200">
                  Default Power Source{' '}
                  <span className="text-slate-500 font-normal">(optional)</span>
                </label>
                <select
                  value={defaultPowerSource === 'emergency' ? 'emergency' : 'raw'}
                  onChange={(e) => setDefaultPowerSource(e.target.value as ColumnDefaultPowerSource)}
                  className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-950 dark:text-white focus:outline-none focus:border-sky-500"
                >
                  <option value="raw">Raw Power (toggleable per room)</option>
                  <option value="emergency">Emergency / DG Supply (toggleable per room)</option>
                </select>
              </div>
            </>
          )}

          {error && (
            <div className="px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-500/40 text-rose-700 dark:text-rose-300 text-[11px] font-medium">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 font-medium transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add {nextBadgeId}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
