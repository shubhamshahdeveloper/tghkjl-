import React, { useEffect, useState } from 'react';
import { PencilRuler, Plus, X } from 'lucide-react';
import { ALL_ZONE_TYPES, ZONE_META } from '../../engine/rulesEngine';
import { useHabiForgeStore } from '../../store/useHabiForgeStore';
import type { NoiseClass, ZoneType } from '../../types/habitat';

interface CustomZoneModalProps {
  open: boolean;
  onClose: () => void;
}

const SWATCH_COLORS = [
  '#6BB89C',
  '#C8B88A',
  '#5D9CEC',
  '#E07A5F',
  '#A589C1',
  '#8A9A6B',
  '#D9A05B',
  '#68B0AB',
];

export const CustomZoneModal: React.FC<CustomZoneModalProps> = ({ open, onClose }) => {
  const addCustomZone = useHabiForgeStore((s) => s.addCustomZone);
  const customZoneDraft = useHabiForgeStore((s) => s.customZoneDraft);
  const setCustomZoneDraft = useHabiForgeStore((s) => s.setCustomZoneDraft);
  const setEditorTool = useHabiForgeStore((s) => s.setEditorTool);
  const viewMode = useHabiForgeStore((s) => s.viewMode);
  const setViewMode = useHabiForgeStore((s) => s.setViewMode);

  const [name, setName] = useState(customZoneDraft.name);
  const [baseType, setBaseType] = useState<ZoneType>(customZoneDraft.type);
  const [color, setColor] = useState(customZoneDraft.color);
  const [noiseClass, setNoiseClass] = useState<NoiseClass>(customZoneDraft.noiseClass);
  const [len, setLen] = useState(customZoneDraft.dimensions[0]);
  const [height, setHeight] = useState(customZoneDraft.dimensions[1]);
  const [width, setWidth] = useState(customZoneDraft.dimensions[2]);

  useEffect(() => {
    if (!open) return;
    setName(customZoneDraft.name);
    setBaseType(customZoneDraft.type);
    setColor(customZoneDraft.color);
    setNoiseClass(customZoneDraft.noiseClass);
    setLen(customZoneDraft.dimensions[0]);
    setHeight(customZoneDraft.dimensions[1]);
    setWidth(customZoneDraft.dimensions[2]);
  }, [open, customZoneDraft]);

  if (!open) return null;

  const commitDraft = () => {
    const clean = name.trim() || 'Custom Zone';
    setCustomZoneDraft({
      name: clean,
      type: baseType,
      color,
      noiseClass,
      dimensions: [len, height, width],
    });
    return clean;
  };

  const handlePlaceNow = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = commitDraft();
    addCustomZone({
      name: clean,
      type: baseType,
      color,
      noiseClass,
      dimensions: [len, height, width],
    });
    onClose();
  };

  const handleDrawIn2D = () => {
    commitDraft();
    if (viewMode === '3d') {
      setViewMode('split');
    }
    setEditorTool('draw_zone');
    onClose();
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
    >
      <form
        onSubmit={handlePlaceNow}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-[var(--panel)] border border-[var(--line)] rounded-[3px] overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-[var(--line)] flex items-center justify-between">
          <div>
            <h3 className="text-[15px] font-semibold text-[var(--text)]">
              Create Custom Zone
            </h3>
            <p className="text-[11px] text-[var(--muted)]">
              Give your zone any name, size, color, and habitat role.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[var(--muted)] hover:text-[var(--text)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 text-[12px]">
          <div>
            <label className="block text-[11px] text-[var(--muted)] mb-1">
              Custom Zone Name
            </label>
            <input
              type="text"
              autoFocus
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Hydroponics Bay, Robotics Lab, Crew Lounge..."
              className="w-full px-2.5 py-1.5 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] text-[13px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block">
              <span className="block text-[11px] text-[var(--muted)] mb-1">
                3D Equipment &amp; Rule Type
              </span>
              <select
                value={baseType}
                onChange={(e) => {
                  const next = e.target.value as ZoneType;
                  setBaseType(next);
                  setNoiseClass(ZONE_META[next].noiseClass);
                }}
                className="w-full px-2 py-1.5 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] text-[12px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
              >
                {ALL_ZONE_TYPES.map((zt) => (
                  <option key={zt} value={zt}>
                    {ZONE_META[zt].shortLabel} ({ZONE_META[zt].ncLabel})
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="block text-[11px] text-[var(--muted)] mb-1">
                Acoustic Class
              </span>
              <select
                value={noiseClass}
                onChange={(e) => setNoiseClass(e.target.value as NoiseClass)}
                className="w-full px-2 py-1.5 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] text-[12px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
              >
                <option value="quiet">Quiet (NC-30)</option>
                <option value="moderate">Moderate (NC-50)</option>
                <option value="loud">Loud (NC-60)</option>
              </select>
            </label>
          </div>

          <div>
            <div className="text-[11px] text-[var(--muted)] mb-1">Color Marker</div>
            <div className="flex items-center gap-2">
              {SWATCH_COLORS.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  onClick={() => setColor(swatch)}
                  style={{ backgroundColor: swatch }}
                  className={`w-6 h-6 rounded-[3px] border transition-transform ${
                    color === swatch
                      ? 'border-[#ECEAE4] scale-110'
                      : 'border-transparent opacity-75 hover:opacity-100'
                  }`}
                  aria-label={`Color ${swatch}`}
                />
              ))}
            </div>
          </div>

          <div>
            <div className="text-[11px] text-[var(--muted)] mb-1">
              Dimensions L × H × W (meters)
            </div>
            <div className="grid grid-cols-3 gap-2">
              <label className="block">
                <span className="text-[10px] text-[var(--muted)]">Length (m)</span>
                <input
                  type="number"
                  min={0.6}
                  max={8}
                  step={0.1}
                  value={len}
                  onChange={(e) => setLen(parseFloat(e.target.value || '2.0'))}
                  className="w-full mt-0.5 px-2 py-1 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] font-mono tabular-nums text-[12px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-[var(--muted)]">Height (m)</span>
                <input
                  type="number"
                  min={0.6}
                  max={4.5}
                  step={0.1}
                  value={height}
                  onChange={(e) => setHeight(parseFloat(e.target.value || '1.8'))}
                  className="w-full mt-0.5 px-2 py-1 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] font-mono tabular-nums text-[12px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                />
              </label>
              <label className="block">
                <span className="text-[10px] text-[var(--muted)]">Width (m)</span>
                <input
                  type="number"
                  min={0.6}
                  max={6}
                  step={0.1}
                  value={width}
                  onChange={(e) => setWidth(parseFloat(e.target.value || '1.3'))}
                  className="w-full mt-0.5 px-2 py-1 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] font-mono tabular-nums text-[12px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                />
              </label>
            </div>
          </div>
        </div>

        <div className="px-4 py-3 bg-[var(--bg)] border-t border-[var(--line)] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleDrawIn2D}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] border border-[var(--line)] hover:border-[var(--accent)] text-[12px] text-[var(--text)]"
          >
            <PencilRuler className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>Draw on 2D Plan</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-[3px] text-[12px] text-[var(--muted)] hover:text-[var(--text)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[3px] bg-[var(--accent)] text-[var(--bg)] text-[12px] font-semibold hover:opacity-90"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add to Station</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
