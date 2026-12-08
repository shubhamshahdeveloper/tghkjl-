import React from 'react';
import { ArrowRight } from 'lucide-react';
import { useHabiForgeStore } from '../../store/useHabiForgeStore';
import { MiniHabitat3DCanvas } from '../viewport/MiniHabitat3DCanvas';

const STRATEGY_COPY = {
  space_efficient: {
    title: 'Space-Efficient',
    subtitle: 'Compact cylinder envelope utilizing 24% compatible function sharing (Food + Work).',
  },
  crew_comfort: {
    title: 'Crew-Comfort',
    subtitle: 'Expanded habitable volume maximizing distance between Sleep (NC-30) and Exercise (NC-60).',
  },
  safety_focused: {
    title: 'Safety-Focused',
    subtitle: 'Dual redundant EVA exits, wide central egress aisle, and Medical docked at the hub.',
  },
} as const;

export const GenerateVariantsScreen: React.FC = () => {
  const mission = useHabiForgeStore((s) => s.mission);
  const generatedVariants = useHabiForgeStore((s) => s.generatedVariants);
  const selectGeneratedLayout = useHabiForgeStore((s) => s.selectGeneratedLayout);
  const setScreen = useHabiForgeStore((s) => s.setScreen);

  const bestId = generatedVariants.reduce(
    (best, cur) => (cur.validation.totalScore > best.score ? { id: cur.layout.id, score: cur.validation.totalScore } : best),
    { id: '', score: -1 }
  ).id;

  return (
    <div className="max-w-[1320px] mx-auto px-6 py-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[var(--line)]">
        <div className="space-y-1">
          <div className="text-[12px] text-[var(--muted)]">Candidate Layouts</div>
          <h1 className="text-[28px] font-semibold leading-[1.15] tracking-[-0.015em] text-[var(--text)]">
            {mission.name}
          </h1>
          <p className="text-[13px] text-[var(--muted)] font-mono tabular-nums">
            {mission.crewSize} crew · {mission.missionDays} days ·{' '}
            <span className="font-sans">
              {mission.habitatShape === 'single_cylinder' ? 'Single Cylinder' : 'Modular Station'} ·
              Zero overlaps and verified exit connectivity
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => setScreen('mission')}
          className="px-3 py-1.5 text-[12px] text-[var(--text)] bg-[var(--panel)] border border-[var(--line)] rounded-[3px] hover:bg-[#242421] transition-colors whitespace-nowrap shrink-0"
        >
          Adjust Mission
        </button>
      </div>

      <div className="mt-6 grid grid-cols-1 lg:grid-cols-3 gap-4">
        {generatedVariants.map(({ layout, validation }) => {
          const strategy =
            layout.strategy && layout.strategy !== 'custom' ? layout.strategy : 'crew_comfort';
          const info = STRATEGY_COPY[strategy];
          const isTop = layout.id === bestId;

          return (
            <div
              key={layout.id}
              className="flex flex-col bg-[var(--panel)] border border-[var(--line)] rounded-[3px] divide-y divide-[var(--line)]"
            >
              {/* Header */}
              <div className="p-4 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-[16px] font-semibold text-[var(--text)]">{info.title}</h2>
                    {isTop && (
                      <span className="text-[12px] text-[var(--accent)]">Highest score</span>
                    )}
                  </div>
                  <p className="text-[12px] text-[var(--muted)] mt-1 leading-[1.45]">
                    {info.subtitle}
                  </p>
                </div>
                <div className="text-right shrink-0 font-mono tabular-nums">
                  <span className="text-[28px] leading-none font-semibold text-[var(--text)]">
                    {validation.totalScore}
                  </span>
                  <span className="text-[12px] text-[var(--muted)]">/100</span>
                </div>
              </div>

              {/* 3D Viewport */}
              <div className="p-3 bg-[var(--bg)]">
                <MiniHabitat3DCanvas
                  layout={layout}
                  validation={validation}
                  heightClass="h-56"
                />
              </div>

              {/* Metrics Table */}
              <div className="divide-y divide-[var(--line)] text-[12px]">
                <div className="px-4 py-2 flex justify-between">
                  <span className="text-[var(--muted)]">NHV / Crew</span>
                  <span className="font-mono text-[var(--text)] tabular-nums">
                    {validation.volumeStats.volumePerCrew.toFixed(1)} m³ (target{' '}
                    {validation.volumeStats.targetVolumePerCrew.toFixed(1)} m³)
                  </span>
                </div>
                <div className="px-4 py-2 flex justify-between">
                  <span className="text-[var(--muted)]">Safety / Space / Comfort</span>
                  <span className="font-mono text-[var(--text)] tabular-nums">
                    {validation.categoryScores.safety}/35 ·{' '}
                    {validation.categoryScores.spaceEfficiency}/25 ·{' '}
                    {validation.categoryScores.crewComfort}/20
                  </span>
                </div>
                <div className="px-4 py-2 flex justify-between">
                  <span className="text-[var(--muted)]">Checks</span>
                  <span
                    className={`font-mono tabular-nums ${
                      validation.criticalCount > 0
                        ? 'text-[var(--danger)]'
                        : validation.warningCount > 0
                        ? 'text-[var(--warning)]'
                        : 'text-[var(--text)]'
                    }`}
                  >
                    {validation.criticalCount} critical · {validation.warningCount} warning
                  </span>
                </div>
              </div>

              {/* Action */}
              <div className="p-4 mt-auto">
                <button
                  type="button"
                  onClick={() => selectGeneratedLayout(layout)}
                  className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2 font-medium text-[13px] rounded-[3px] transition-colors ${
                    isTop
                      ? 'bg-[var(--accent)] hover:bg-[#D4C598] text-[#141413]'
                      : 'bg-[var(--bg)] hover:bg-[#242421] border border-[var(--line)] text-[var(--text)]'
                  }`}
                >
                  Open in Editor
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
