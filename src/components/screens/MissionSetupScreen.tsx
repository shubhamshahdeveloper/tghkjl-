import React, { useMemo, useState } from 'react';
import { ArrowRight, RotateCcw } from 'lucide-react';
import { DEFAULT_SAMPLE_MISSION } from '../../engine/generator';
import {
  ALL_ZONE_TYPES,
  computeAdaptedTargetPerCrew,
  HABITAT_RULES,
  ZONE_META,
} from '../../engine/rulesEngine';
import { useHabiForgeStore } from '../../store/useHabiForgeStore';
import type { HabitatTopology, MissionConfig, ZoneType } from '../../types/habitat';

export const MissionSetupScreen: React.FC = () => {
  const mission = useHabiForgeStore((s) => s.mission);
  const generateVariants = useHabiForgeStore((s) => s.generateVariants);

  const [form, setForm] = useState<MissionConfig>({ ...mission });
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const adaptedTarget = computeAdaptedTargetPerCrew(form);

  const hullEstimate = useMemo(() => {
    const count = form.habitatShape === 'single_cylinder' ? 1 : Math.max(1, form.moduleCount);
    const cylVol = Math.PI * form.moduleRadius * form.moduleRadius * form.moduleLength;
    return cylVol * count;
  }, [form.habitatShape, form.moduleCount, form.moduleLength, form.moduleRadius]);

  const toggleZone = (z: ZoneType) => {
    const exists = form.requiredZones.includes(z);
    const next = exists
      ? form.requiredZones.filter((item) => item !== z)
      : [...form.requiredZones, z];
    setForm({ ...form, requiredZones: next });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      setError('Please enter a mission name.');
      return;
    }
    if (form.crewSize < 1 || form.crewSize > 16 || !Number.isInteger(form.crewSize)) {
      setError('Crew size must be a whole number between 1 and 16.');
      return;
    }
    if (form.missionDays < 1 || form.missionDays > 1500) {
      setError('Mission duration must be between 1 and 1500 days.');
      return;
    }
    if (form.moduleLength < 4 || form.moduleLength > 16) {
      setError('Module length must be between 4.0 m and 16.0 m.');
      return;
    }
    if (form.moduleRadius < 1.5 || form.moduleRadius > 4.5) {
      setError('Module radius must be between 1.5 m and 4.5 m.');
      return;
    }
    if (form.requiredZones.length === 0) {
      setError('Select at least one required functional zone.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await generateVariants(form);
    } finally {
      setSubmitting(false);
    }
  };

  const resetDefaults = () => {
    setForm({ ...DEFAULT_SAMPLE_MISSION });
    setError(null);
  };

  return (
    <div className="max-w-[1160px] mx-auto px-6 py-8">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[var(--line)]">
        <div className="space-y-1">
          <div className="text-[12px] text-[var(--muted)]">Mission Parameters</div>
          <h1 className="text-[28px] font-semibold leading-[1.15] tracking-[-0.015em] text-[var(--text)]">
            Define Orbital Habitat Mission
          </h1>
          <p className="text-[13px] text-[var(--muted)] max-w-2xl leading-[1.5]">
            Set crew count, mission duration, and pressure-hull dimensions. Volume budgets and
            acoustic rules adapt automatically before generating three candidate layouts.
          </p>
        </div>

        <button
          type="button"
          onClick={resetDefaults}
          className="inline-flex items-center gap-2 px-3 py-1.5 text-[12px] text-[var(--text)] bg-[var(--panel)] border border-[var(--line)] rounded-[3px] hover:bg-[#242421] transition-colors whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5 text-[var(--muted)]" />
          Reset Sample
        </button>
      </div>

      {/* Main Split Grid */}
      <form onSubmit={handleSubmit} className="mt-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Parameter Form */}
        <div className="lg:col-span-8 bg-[var(--panel)] border border-[var(--line)] rounded-[3px] divide-y divide-[var(--line)]">
          {/* Identity & Crew */}
          <div className="p-5 space-y-4">
            <div>
              <label className="block text-[12px] text-[var(--muted)] mb-1.5">
                Mission Name
              </label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g., Orbital Research Outpost Alpha"
                className="w-full px-3 py-2 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] text-[13px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[12px] text-[var(--muted)] mb-1.5">
                  Crew Size (persons)
                </label>
                <input
                  type="number"
                  min={1}
                  max={16}
                  step={1}
                  value={form.crewSize}
                  onChange={(e) =>
                    setForm({ ...form, crewSize: Math.max(1, parseInt(e.target.value || '1', 10)) })
                  }
                  className="w-full px-3 py-2 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] text-[13px] font-mono tabular-nums text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label className="block text-[12px] text-[var(--muted)] mb-1.5">
                  Mission Duration (days)
                </label>
                <input
                  type="number"
                  min={1}
                  max={1500}
                  step={1}
                  value={form.missionDays}
                  onChange={(e) =>
                    setForm({ ...form, missionDays: Math.max(1, parseInt(e.target.value || '1', 10)) })
                  }
                  className="w-full px-3 py-2 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] text-[13px] font-mono tabular-nums text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>
          </div>

          {/* Topology & Hull Envelope */}
          <div className="p-5 space-y-4">
            <div>
              <div className="text-[12px] text-[var(--muted)] mb-2">Habitat Topology</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(
                  [
                    {
                      id: 'modular_station',
                      title: 'Modular Station',
                      desc: 'Central hub node with docked habitation, lab, and logistics cylinders.',
                    },
                    {
                      id: 'single_cylinder',
                      title: 'Single Cylinder',
                      desc: 'Monolithic pressure vessel with forward airlock and aft life-support unit.',
                    },
                  ] as { id: HabitatTopology; title: string; desc: string }[]
                ).map((opt) => {
                  const active = form.habitatShape === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setForm({
                          ...form,
                          habitatShape: opt.id,
                          moduleCount: opt.id === 'single_cylinder' ? 1 : Math.max(2, form.moduleCount),
                        })
                      }
                      className={`text-left p-3 rounded-[3px] border transition-colors ${
                        active
                          ? 'bg-[#242421] border-[var(--accent)] text-[var(--text)]'
                          : 'bg-[var(--bg)] border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      <div className="text-[13px] font-medium text-[var(--text)]">{opt.title}</div>
                      <div className="text-[12px] text-[var(--muted)] mt-1 leading-[1.45]">
                        {opt.desc}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-[12px] text-[var(--muted)] mb-1.5">
                  Module Length (m)
                </label>
                <input
                  type="number"
                  min={4}
                  max={16}
                  step={0.2}
                  value={form.moduleLength}
                  onChange={(e) =>
                    setForm({ ...form, moduleLength: parseFloat(e.target.value || '8.2') })
                  }
                  className="w-full px-3 py-2 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] text-[13px] font-mono tabular-nums text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label className="block text-[12px] text-[var(--muted)] mb-1.5">
                  Inner Width (m)
                </label>
                <input
                  type="number"
                  min={2.8}
                  max={8.8}
                  step={0.1}
                  value={Number(
                    Math.max(
                      0.5,
                      (form.moduleRadius - HABITAT_RULES.hullWallThicknessM) * 2
                    ).toFixed(2)
                  )}
                  onChange={(e) => {
                    const innerWidth = parseFloat(e.target.value || '4.2');
                    setForm({
                      ...form,
                      moduleRadius: Number(
                        (innerWidth / 2 + HABITAT_RULES.hullWallThicknessM).toFixed(3)
                      ),
                    });
                  }}
                  className="w-full px-3 py-2 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] text-[13px] font-mono tabular-nums text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
                />
                <div className="text-[11px] font-mono tabular-nums text-[var(--muted)] mt-1">
                  Outer R {form.moduleRadius.toFixed(2)} m
                </div>
              </div>
              <div>
                <label className="block text-[12px] text-[var(--muted)] mb-1.5">
                  Primary Modules
                </label>
                <input
                  type="number"
                  min={1}
                  max={6}
                  step={1}
                  disabled={form.habitatShape === 'single_cylinder'}
                  value={form.habitatShape === 'single_cylinder' ? 1 : form.moduleCount}
                  onChange={(e) =>
                    setForm({ ...form, moduleCount: Math.max(1, parseInt(e.target.value || '3', 10)) })
                  }
                  className="w-full px-3 py-2 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] text-[13px] font-mono tabular-nums text-[var(--text)] focus:outline-none focus:border-[var(--accent)] disabled:opacity-45"
                />
              </div>
            </div>
          </div>

          {/* Required Functional Zones */}
          <div className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-[var(--muted)]">Required Functional Zones</span>
              <span className="text-[12px] font-mono tabular-nums text-[var(--muted)]">
                {form.requiredZones.length} / {ALL_ZONE_TYPES.length} selected
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {ALL_ZONE_TYPES.map((zt) => {
                const meta = ZONE_META[zt];
                const checked = form.requiredZones.includes(zt);
                return (
                  <button
                    key={zt}
                    type="button"
                    onClick={() => toggleZone(zt)}
                    className={`flex items-center gap-2 px-3 py-2 rounded-[3px] border text-[12px] transition-colors ${
                      checked
                        ? 'bg-[#242421] border-[var(--line)] text-[var(--text)]'
                        : 'bg-[var(--bg)] border-[var(--line)] text-[var(--muted)] opacity-60 hover:opacity-100'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 shrink-0 rounded-[2px]"
                      style={{ backgroundColor: checked ? meta.color : 'var(--line)' }}
                    />
                    <span className="truncate">{meta.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Notes */}
          <div className="p-5">
            <label className="block text-[12px] text-[var(--muted)] mb-1.5">
              Mission Engineering Notes
            </label>
            <textarea
              rows={3}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full px-3 py-2 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] text-[13px] text-[var(--text)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
        </div>

        {/* Right: Adapted Mission Targets */}
        <div className="lg:col-span-4 space-y-4">
          <div className="bg-[var(--panel)] border border-[var(--line)] rounded-[3px] divide-y divide-[var(--line)]">
            <div className="px-4 py-3">
              <h2 className="text-[13px] font-semibold text-[var(--text)]">
                Adapted Mission Targets
              </h2>
            </div>

            <div className="divide-y divide-[var(--line)] text-[13px]">
              <div className="px-4 py-2.5 flex items-baseline justify-between">
                <span className="text-[var(--muted)]">Adapted NHV / Crew</span>
                <span className="font-mono font-medium text-[var(--accent)] tabular-nums">
                  {adaptedTarget.toFixed(1)} m³
                </span>
              </div>
              <div className="px-4 py-2.5 flex items-baseline justify-between">
                <span className="text-[var(--muted)]">Total Target NHV</span>
                <span className="font-mono font-medium text-[var(--text)] tabular-nums">
                  {(adaptedTarget * form.crewSize).toFixed(1)} m³
                </span>
              </div>
              <div className="px-4 py-2.5 flex items-baseline justify-between">
                <span className="text-[var(--muted)]">Est. Pressure Hull</span>
                <span className="font-mono text-[var(--text)] tabular-nums">
                  {hullEstimate.toFixed(1)} m³
                </span>
              </div>
              <div className="px-4 py-2.5 flex items-baseline justify-between">
                <span className="text-[var(--muted)]">Sleep Acoustic Limit</span>
                <span className="font-mono text-[var(--text)]">NC-30</span>
              </div>
              <div className="px-4 py-2.5 flex items-baseline justify-between">
                <span className="text-[var(--muted)]">Work Reference</span>
                <span className="font-mono text-[var(--text)]">NC-50</span>
              </div>
            </div>

            <div className="px-4 py-3 text-[12px] text-[var(--muted)] leading-[1.5]">
              The 25 m³ per crew baseline originates from a NASA 6-crew Mars Design Reference
              Mission (NTRS 20140016951) and scales with mission duration and crew size.
            </div>
          </div>

          {error && (
            <div className="px-3 py-2 rounded-[3px] bg-[var(--panel)] border border-[var(--danger)] text-[12px] text-[var(--danger)]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[var(--accent)] hover:bg-[#D4C598] text-[#141413] font-medium text-[13px] rounded-[3px] transition-colors disabled:opacity-50"
          >
            {submitting ? 'Generating Layouts...' : 'Generate 3 Layouts'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </form>
    </div>
  );
};
