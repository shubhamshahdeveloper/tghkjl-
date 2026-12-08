import React from 'react';
import { Download, Printer } from 'lucide-react';
import { ZONE_META } from '../../engine/rulesEngine';
import { useHabiForgeStore } from '../../store/useHabiForgeStore';

export const ReportScreen: React.FC = () => {
  const layout = useHabiForgeStore((s) => s.layout);
  const validation = useHabiForgeStore((s) => s.validation);
  const setScreen = useHabiForgeStore((s) => s.setScreen);

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify({ layout, validation }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${layout.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-report.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-[1040px] mx-auto px-6 py-8 space-y-6">
      <div className="no-print flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-[var(--line)]">
        <div className="space-y-1">
          <div className="text-[12px] text-[var(--muted)]">Engineering Assessment Report</div>
          <h1 className="text-[28px] font-semibold leading-[1.15] tracking-[-0.015em] text-[var(--text)]">
            {layout.name}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setScreen('editor')}
            className="px-3 py-1.5 bg-[var(--panel)] hover:bg-[#242421] border border-[var(--line)] text-[12px] font-medium text-[var(--text)] rounded-[3px] whitespace-nowrap"
          >
            Back to Editor
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[var(--panel)] hover:bg-[#242421] border border-[var(--line)] text-[12px] font-medium text-[var(--text)] rounded-[3px] whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[var(--muted)]" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[var(--accent)] hover:bg-[#D4C598] text-[#141413] font-medium text-[12px] rounded-[3px] whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / Save PDF
          </button>
        </div>
      </div>

      {/* Printable Report Body */}
      <div className="bg-[var(--panel)] print:bg-white border border-[var(--line)] print:border-[#d4d2cc] rounded-[3px] divide-y divide-[var(--line)] print:divide-[#d4d2cc] text-[var(--text)] print:text-[#141413]">
        {/* Report Header */}
        <div className="p-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="text-[12px] text-[var(--muted)] print:text-[#555550]">
              HabiForge Orbital Habitat Assessment · STARFORGE 2026
            </div>
            <h2 className="text-[22px] font-semibold mt-1">{layout.name}</h2>
            <p className="text-[12px] text-[var(--muted)] print:text-[#555550] mt-1 font-mono tabular-nums">
              Updated {new Date(layout.updatedAt).toLocaleString()} · Rev {layout.version}
            </p>
          </div>
          <div className="text-right font-mono tabular-nums">
            <div className="text-[12px] text-[var(--muted)] print:text-[#555550]">Overall Score</div>
            <div className="text-[28px] font-semibold leading-tight">
              {validation.totalScore}
              <span className="text-[13px] text-[var(--muted)] print:text-[#555550]">/100</span>
            </div>
            {validation.cappedByCriticalSafety && (
              <div className="text-[12px] text-[var(--danger)] font-medium mt-0.5">
                Capped at 50 (critical safety failure)
              </div>
            )}
          </div>
        </div>

        {/* Mission & Volume Summary */}
        <section className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6 print-break-inside-avoid">
          <div className="space-y-2 text-[13px]">
            <h3 className="text-[13px] font-semibold border-b border-[var(--line)] print:border-[#d4d2cc] pb-1.5">
              Mission Profile
            </h3>
            <div className="flex justify-between py-0.5">
              <span className="text-[var(--muted)] print:text-[#555550]">Mission Name</span>
              <span className="font-medium">{layout.mission.name}</span>
            </div>
            <div className="flex justify-between py-0.5">
              <span className="text-[var(--muted)] print:text-[#555550]">Crew &amp; Duration</span>
              <span className="font-mono tabular-nums">
                {layout.mission.crewSize} crew · {layout.mission.missionDays} days
              </span>
            </div>
            <div className="flex justify-between py-0.5">
              <span className="text-[var(--muted)] print:text-[#555550]">Topology</span>
              <span>
                {layout.mission.habitatShape === 'single_cylinder'
                  ? 'Single Cylinder'
                  : 'Modular Station'}
              </span>
            </div>
            <div className="flex justify-between py-0.5">
              <span className="text-[var(--muted)] print:text-[#555550]">Modules / Zones</span>
              <span className="font-mono tabular-nums">
                {layout.modules.length} modules · {layout.zones.length} zones
              </span>
            </div>
          </div>

          <div className="space-y-2 text-[13px]">
            <h3 className="text-[13px] font-semibold border-b border-[var(--line)] print:border-[#d4d2cc] pb-1.5">
              Volume &amp; Score Breakdown
            </h3>
            <div className="flex justify-between py-0.5">
              <span className="text-[var(--muted)] print:text-[#555550]">Pressure Hull Vol</span>
              <span className="font-mono tabular-nums">
                {validation.volumeStats.totalHullVolume} m³
              </span>
            </div>
            <div className="flex justify-between py-0.5">
              <span className="text-[var(--muted)] print:text-[#555550]">Net Habitable Vol</span>
              <span className="font-mono tabular-nums">
                {validation.volumeStats.netHabitableVolume} m³ (
                {validation.volumeStats.volumePerCrew} m³/crew)
              </span>
            </div>
            <div className="flex justify-between py-0.5">
              <span className="text-[var(--muted)] print:text-[#555550]">Adapted Target</span>
              <span className="font-mono tabular-nums">
                {validation.volumeStats.targetVolumePerCrew} m³/crew
              </span>
            </div>
            <div className="flex justify-between py-0.5">
              <span className="text-[var(--muted)] print:text-[#555550]">Category Scores</span>
              <span className="font-mono tabular-nums text-[12px]">
                S:{validation.categoryScores.safety}/35 · E:
                {validation.categoryScores.spaceEfficiency}/25 · C:
                {validation.categoryScores.crewComfort}/20 · A:
                {validation.categoryScores.accessibility}/10 · F:
                {validation.categoryScores.functionalArrangement}/10
              </span>
            </div>
          </div>
        </section>

        {/* Zones Table */}
        <section className="p-6 space-y-3 print-break-inside-avoid">
          <h3 className="text-[13px] font-semibold">Functional Zone Inventory</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-[12px] text-left">
              <thead>
                <tr className="border-b border-[var(--line)] print:border-[#d4d2cc] text-[var(--muted)] print:text-[#555550]">
                  <th className="py-2 pr-3 font-medium">Zone</th>
                  <th className="py-2 pr-3 font-medium">Module</th>
                  <th className="py-2 pr-3 font-medium">Position (m)</th>
                  <th className="py-2 pr-3 font-medium">Dimensions (m)</th>
                  <th className="py-2 pr-3 font-medium">Volume</th>
                  <th className="py-2 font-medium">Acoustic Ref</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)] print:divide-[#e5e3dd] font-mono tabular-nums">
                {layout.zones.map((z) => {
                  const mod = layout.modules.find((m) => m.id === z.moduleId);
                  return (
                    <tr key={z.id}>
                      <td className="py-2 pr-3 font-sans font-medium">
                        <span className="inline-flex items-center gap-2">
                          <span
                            className="w-2 h-2 rounded-[2px] shrink-0"
                            style={{ backgroundColor: ZONE_META[z.type].color }}
                          />
                          {z.name}
                        </span>
                      </td>
                      <td className="py-2 pr-3 font-sans text-[var(--muted)] print:text-[#555550]">
                        {mod?.name || z.moduleId}
                      </td>
                      <td className="py-2 pr-3">
                        [{z.position.map((n) => n.toFixed(1)).join(', ')}]
                      </td>
                      <td className="py-2 pr-3">
                        {z.dimensions.map((n) => n.toFixed(1)).join(' × ')}
                      </td>
                      <td className="py-2 pr-3">{z.volume.toFixed(1)} m³</td>
                      <td className="py-2">{ZONE_META[z.type].ncLabel}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Validation Findings */}
        <section className="p-6 space-y-3">
          <h3 className="text-[13px] font-semibold">Validation Checks &amp; Recommended Fixes</h3>
          <div className="divide-y divide-[var(--line)] print:divide-[#e5e3dd] border border-[var(--line)] print:border-[#d4d2cc] rounded-[3px]">
            {validation.issues.map((issue) => (
              <div key={issue.id} className="p-3 text-[12px] print-break-inside-avoid space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">
                    <span
                      className={`font-mono mr-2 ${
                        issue.severity === 'critical'
                          ? 'text-[var(--danger)]'
                          : issue.severity === 'warning'
                          ? 'text-[var(--warning)]'
                          : 'text-[var(--muted)]'
                      }`}
                    >
                      [{issue.severity.toUpperCase()}]
                    </span>
                    {issue.ruleName}
                  </span>
                  <span className="font-mono tabular-nums text-[var(--muted)] print:text-[#555550] shrink-0">
                    {issue.measuredValue} / limit {issue.limit}
                  </span>
                </div>
                <p className="text-[var(--muted)] print:text-[#333330]">{issue.reason}</p>
                {issue.severity !== 'pass' && (
                  <p className="text-[var(--accent)] print:text-[#141413]">
                    Fix: {issue.suggestedFix}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Limitations & References */}
        <section className="p-6 space-y-3 text-[12px] print-break-inside-avoid">
          <h3 className="text-[13px] font-semibold">Engineering Limitations &amp; Methodology</h3>
          <p className="text-[var(--muted)] print:text-[#555550] leading-[1.5]">
            {validation.rulesDisclaimer}
          </p>
          <h3 className="text-[13px] font-semibold pt-2">References</h3>
          <ol className="list-decimal list-inside space-y-1 text-[var(--muted)] print:text-[#555550]">
            <li>
              NASA, Minimum Acceptable Net Habitable Volume for Long-Duration Exploration Missions,
              NTRS 20140016951
            </li>
            <li>NASA habitat functional-volume analysis, NTRS 20120009534</li>
            <li>NASA OCHMO-TB-035 Rev C, Acoustics (NASA-STD-3001 Vol. 2)</li>
            <li>NASA NTRS 20190025346, noise and crew sleep quality</li>
            <li>
              Simon and Wilhite, automated habitat interior layout tool, AIAA SPACE 2013,
              doi:10.2514/6.2013-5305
            </li>
            <li>Tullis, FACILE, SAE 871415, 1987</li>
            <li>SAUCE: SpAcevehicle-bUilding Connectivity Evaluation, 2024</li>
          </ol>
        </section>
      </div>
    </div>
  );
};
