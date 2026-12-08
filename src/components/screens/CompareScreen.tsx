import React, { useRef, useState } from 'react';
import { ArrowRight, CheckSquare, Download, Square, Trash2, Upload } from 'lucide-react';
import { useHabiForgeStore } from '../../store/useHabiForgeStore';
import { CameraSyncState, MiniHabitat3DCanvas } from '../viewport/MiniHabitat3DCanvas';

export const CompareScreen: React.FC = () => {
  const savedLayouts = useHabiForgeStore((s) => s.savedLayouts);
  const compareIds = useHabiForgeStore((s) => s.compareIds);
  const storageStatus = useHabiForgeStore((s) => s.storageStatus);
  const toggleCompareId = useHabiForgeStore((s) => s.toggleCompareId);
  const loadSavedIntoEditor = useHabiForgeStore((s) => s.loadSavedIntoEditor);
  const deleteSavedLayout = useHabiForgeStore((s) => s.deleteSavedLayout);
  const importLayoutJson = useHabiForgeStore((s) => s.importLayoutJson);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [syncedCamera, setSyncedCamera] = useState<CameraSyncState | null>(null);

  const comparedRecords = savedLayouts.filter((r) => compareIds.includes(r.id)).slice(0, 3);
  const baseline = comparedRecords[0];

  const getChangedZones = (targetIdx: number): string[] => {
    if (!baseline || targetIdx === 0) return [];
    const target = comparedRecords[targetIdx];
    const changed: string[] = [];
    for (const tz of target.layout.zones) {
      const bz = baseline.layout.zones.find((z) => z.id === tz.id || z.type === tz.type);
      if (!bz) {
        changed.push(tz.id);
        continue;
      }
      const moved =
        Math.abs(bz.position[0] - tz.position[0]) > 0.1 ||
        Math.abs(bz.position[2] - tz.position[2]) > 0.1 ||
        bz.moduleId !== tz.moduleId;
      if (moved) changed.push(tz.id);
    }
    return changed;
  };

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = importLayoutJson(String(reader.result || ''));
      if (!res.ok) setImportError(res.error || 'Import failed');
      else setImportError(null);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleExportRecord = (id: string) => {
    const rec = savedLayouts.find((r) => r.id === id);
    if (!rec) return;
    const blob = new Blob([JSON.stringify(rec, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${rec.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-[1320px] mx-auto px-6 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[var(--line)]">
        <div className="space-y-1">
          <div className="text-[12px] text-[var(--muted)]">
            Snapshots · Side-by-Side 3D Comparison
          </div>
          <h1 className="text-[28px] font-semibold leading-[1.15] tracking-[-0.015em] text-[var(--text)]">
            Save, Import &amp; Compare Layouts
          </h1>
          <p className="text-[13px] text-[var(--muted)]">
            Select 2 or 3 saved revisions below to compare scores, volume, and shifted zones with
            synchronized 3D cameras. Storage:{' '}
            <span className="text-[var(--text)]">
              {storageStatus === 'mongodb'
                ? 'MongoDB Atlas'
                : storageStatus === 'server_local'
                ? 'Local JSON Persistence'
                : 'Browser Storage'}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleFileImport}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-3 py-1.5 bg-[var(--panel)] hover:bg-[#242421] border border-[var(--line)] text-[12px] font-medium text-[var(--text)] rounded-[3px] transition-colors whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5 text-[var(--muted)]" />
            Import JSON
          </button>
        </div>
      </div>

      {importError && (
        <div className="px-3 py-2 rounded-[3px] bg-[var(--panel)] border border-[var(--danger)] text-[12px] text-[var(--danger)]">
          {importError}
        </div>
      )}

      {/* Side-by-Side Synced 3D Comparison */}
      {comparedRecords.length >= 2 ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between text-[12px]">
            <h2 className="text-[13px] font-semibold text-[var(--text)]">
              Synchronized 3D Comparison ({comparedRecords.length} layouts)
            </h2>
            <span className="text-[var(--muted)]">
              Orbit or zoom any viewport to sync cameras
            </span>
          </div>

          <div
            className={`grid grid-cols-1 ${
              comparedRecords.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-2'
            } gap-4`}
          >
            {comparedRecords.map((rec, idx) => {
              const delta = baseline
                ? rec.validation.totalScore - baseline.validation.totalScore
                : 0;
              const changedIds = getChangedZones(idx);
              const changedNames = rec.layout.zones
                .filter((z) => changedIds.includes(z.id))
                .map((z) => z.name.split(' ')[0]);

              return (
                <div
                  key={rec.id}
                  className="bg-[var(--panel)] border border-[var(--line)] rounded-[3px] divide-y divide-[var(--line)]"
                >
                  <div className="p-4 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[12px] text-[var(--muted)]">
                        {idx === 0 ? 'Baseline' : `Candidate ${idx}`}
                      </div>
                      <h3 className="text-[13px] font-semibold text-[var(--text)] truncate mt-0.5">
                        {rec.name}
                      </h3>
                    </div>
                    <div className="text-right font-mono shrink-0 tabular-nums">
                      <span className="text-[20px] font-semibold text-[var(--text)]">
                        {rec.validation.totalScore}
                      </span>
                      <span className="text-[12px] text-[var(--muted)]">/100</span>
                      {idx > 0 && (
                        <div
                          className={`text-[12px] font-medium ${
                            delta > 0
                              ? 'text-[#8A9A6B]'
                              : delta < 0
                              ? 'text-[var(--danger)]'
                              : 'text-[var(--muted)]'
                          }`}
                        >
                          {delta > 0 ? `+${delta}` : delta} pts vs baseline
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="p-3 bg-[var(--bg)]">
                    <MiniHabitat3DCanvas
                      layout={rec.layout}
                      validation={rec.validation}
                      heightClass="h-56"
                      syncedCamera={syncedCamera}
                      onCameraChange={setSyncedCamera}
                      changedZoneIds={changedIds}
                    />
                  </div>

                  <div className="divide-y divide-[var(--line)] text-[12px]">
                    <div className="px-4 py-2 flex justify-between">
                      <span className="text-[var(--muted)]">Safety / Space / Comfort</span>
                      <span className="font-mono tabular-nums text-[var(--text)]">
                        {rec.validation.categoryScores.safety}/35 ·{' '}
                        {rec.validation.categoryScores.spaceEfficiency}/25 ·{' '}
                        {rec.validation.categoryScores.crewComfort}/20
                      </span>
                    </div>
                    <div className="px-4 py-2 flex justify-between">
                      <span className="text-[var(--muted)]">NHV per Crew</span>
                      <span className="font-mono tabular-nums text-[var(--accent)]">
                        {rec.validation.volumeStats.volumePerCrew.toFixed(1)} m³
                      </span>
                    </div>
                    <div className="px-4 py-2 flex justify-between">
                      <span className="text-[var(--muted)]">Issues</span>
                      <span className="font-mono tabular-nums text-[var(--text)]">
                        {rec.validation.criticalCount} crit · {rec.validation.warningCount} warn
                      </span>
                    </div>
                    {idx > 0 && (
                      <div className="px-4 py-2 text-[var(--text)]">
                        <span className="text-[var(--muted)]">Changed zones: </span>
                        {changedNames.length > 0 ? changedNames.join(', ') : 'Identical placement'}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        <div className="px-4 py-3 bg-[var(--panel)] border border-[var(--line)] rounded-[3px] text-[13px] text-[var(--muted)]">
          Select at least 2 saved snapshots from the table below to launch synchronized 3D
          comparison.
        </div>
      )}

      {/* Saved Versions Table */}
      <section className="bg-[var(--panel)] border border-[var(--line)] rounded-[3px] overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--line)] flex items-center justify-between">
          <h2 className="text-[13px] font-semibold text-[var(--text)]">
            Saved Layout Versions
          </h2>
          <span className="text-[12px] font-mono tabular-nums text-[var(--muted)]">
            {savedLayouts.length} saved
          </span>
        </div>

        <div className="divide-y divide-[var(--line)]">
          {savedLayouts.map((rec) => {
            const selectedForCompare = compareIds.includes(rec.id);
            return (
              <div
                key={rec.id}
                className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#242421] transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => toggleCompareId(rec.id)}
                    className="text-[var(--accent)] hover:opacity-80 shrink-0"
                    title="Include in Compare"
                  >
                    {selectedForCompare ? (
                      <CheckSquare className="w-4 h-4" />
                    ) : (
                      <Square className="w-4 h-4 text-[var(--muted)]" />
                    )}
                  </button>
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[var(--text)] truncate">
                      {rec.name}
                    </div>
                    <div className="text-[12px] text-[var(--muted)] font-mono tabular-nums">
                      Score {rec.validation.totalScore}/100 · {rec.layout.mission.crewSize} crew ·{' '}
                      {rec.validation.volumeStats.volumePerCrew.toFixed(1)} m³/crew ·{' '}
                      {new Date(rec.savedAt).toLocaleString()}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => loadSavedIntoEditor(rec)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[var(--bg)] hover:bg-[#2E2E2B] border border-[var(--line)] text-[12px] font-medium text-[var(--text)] rounded-[3px] whitespace-nowrap"
                  >
                    Open in Editor
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportRecord(rec.id)}
                    title="Export JSON"
                    className="p-1.5 bg-[var(--bg)] hover:bg-[#2E2E2B] border border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)] rounded-[3px]"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteSavedLayout(rec.id)}
                    title="Delete Snapshot"
                    className="p-1.5 bg-[var(--bg)] hover:bg-[#2E2E2B] border border-[var(--line)] text-[var(--danger)] rounded-[3px]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
