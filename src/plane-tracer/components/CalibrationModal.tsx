import React, { useState } from 'react';
import { X } from 'lucide-react';
import type { Point, UnitType } from '../types/floorplan';
import { distance } from '../utils/geometry';

interface CalibrationModalProps {
  pointA: Point;
  pointB: Point;
  currentUnit: UnitType;
  isAlreadyCalibrated: boolean;
  existingWallCount: number;
  existingDimensionCount?: number;
  defaultPreserveDimensions: boolean;
  onConfirm: (realDistance: number, unit: UnitType, preserveExistingDimensions: boolean) => void;
  onCancel: () => void;
}

export const CalibrationModal: React.FC<CalibrationModalProps> = ({
  pointA,
  pointB,
  currentUnit,
  isAlreadyCalibrated,
  existingWallCount,
  existingDimensionCount = 0,
  defaultPreserveDimensions,
  onConfirm,
  onCancel,
}) => {
  const pixelSpan = distance(pointA, pointB);
  const [distanceInput, setDistanceInput] = useState('10');
  const [unit, setUnit] = useState<UnitType>(currentUnit);
  const [preserveDimensions, setPreserveDimensions] = useState(
    isAlreadyCalibrated && existingWallCount > 0 ? defaultPreserveDimensions : false
  );
  const [error, setError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseFloat(distanceInput);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError('Enter a valid positive distance greater than zero.');
      return;
    }
    onConfirm(parsed, unit, preserveDimensions);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="calibration-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg shadow-lg w-full max-w-md overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 id="calibration-modal-title" className="font-display text-base font-semibold text-slate-900">
            Calibrate Floor Plan Scale
          </h2>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close calibration dialog"
            data-tooltip="Close calibration dialog without applying scale changes"
            className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="bg-slate-50 border border-slate-200 rounded-md px-3.5 py-2.5 flex items-center justify-between text-xs">
            <span className="text-slate-600">Measured Reference Span</span>
            <span className="font-mono tabular-nums font-semibold text-slate-900">
              {pixelSpan.toFixed(1)} px
            </span>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label htmlFor="cal-distance" className="block text-xs font-medium text-slate-700 mb-1.5">
                Real-World Distance
              </label>
              <input
                id="cal-distance"
                type="number"
                step="any"
                min="0.001"
                autoFocus
                value={distanceInput}
                onChange={(e) => {
                  setDistanceInput(e.target.value);
                  setError('');
                }}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                placeholder="e.g. 10.0"
              />
            </div>

            <div>
              <label htmlFor="cal-unit" className="block text-xs font-medium text-slate-700 mb-1.5">
                Unit
              </label>
              <select
                id="cal-unit"
                value={unit}
                onChange={(e) => setUnit(e.target.value as UnitType)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              >
                <option value="m">Meters (m)</option>
                <option value="cm">Centimeters (cm)</option>
                <option value="mm">Millimeters (mm)</option>
                <option value="ft">Feet (ft)</option>
              </select>
            </div>
          </div>

          {(existingWallCount > 0 || existingDimensionCount > 0) && (
            <fieldset className="border-t border-slate-200 pt-3 space-y-2">
              <legend className="text-xs font-medium text-slate-700 pb-1">
                Existing Drawing ({existingWallCount} wall{existingWallCount === 1 ? '' : 's'}
                {existingDimensionCount > 0
                  ? `, ${existingDimensionCount} measure line${existingDimensionCount === 1 ? '' : 's'}`
                  : ''}
                )
              </legend>
              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="radio"
                  name="preserve-mode"
                  checked={!preserveDimensions}
                  onChange={() => setPreserveDimensions(false)}
                  className="mt-0.5 accent-blue-600"
                />
                <span>
                  <strong className="font-medium text-slate-900">Apply scale to traced & measure lines</strong>
                  <span className="block text-slate-500">
                    Keeps lines aligned to the floor plan and updates all lengths to the new calibration scale.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="radio"
                  name="preserve-mode"
                  checked={preserveDimensions}
                  onChange={() => setPreserveDimensions(true)}
                  className="mt-0.5 accent-blue-600"
                />
                <span>
                  <strong className="font-medium text-slate-900">Keep existing wall dimensions locked</strong>
                  <span className="block text-slate-500">
                    Scales the drawn walls proportionally so every wall keeps its exact current dimension.
                  </span>
                </span>
              </label>
            </fieldset>
          )}

          {error && (
            <p className="text-xs text-red-600 font-medium" role="alert">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onCancel}
              data-tooltip="Discard this calibration span and return to the canvas"
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              data-tooltip="Apply this real-world scale to walls, rooms, and measurements"
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md cursor-pointer"
            >
              Apply Calibration
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
