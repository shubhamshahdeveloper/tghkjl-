import React, { useMemo, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronUp, RotateCw } from 'lucide-react';
import { useHabiForgeStore } from '../../store/useHabiForgeStore';
import {
  Welcome3DStage,
  type WelcomeCameraPreset,
  type WelcomeHoverInfo,
  type WelcomeShellMode,
} from '../viewport/Welcome3DStage';

const VARIANT_LABELS: Record<string, string> = {
  crew_comfort: 'Comfort',
  space_efficient: 'Compact',
  safety_focused: 'Safety',
};

export const LandingScreen: React.FC = () => {
  const setScreen = useHabiForgeStore((s) => s.setScreen);
  const loadSampleDemo = useHabiForgeStore((s) => s.loadSampleDemo);
  const selectGeneratedLayout = useHabiForgeStore((s) => s.selectGeneratedLayout);
  const selectItem = useHabiForgeStore((s) => s.selectItem);
  const generatedVariants = useHabiForgeStore((s) => s.generatedVariants);
  const fallbackLayout = useHabiForgeStore((s) => s.layout);
  const fallbackValidation = useHabiForgeStore((s) => s.validation);
  const reduceMotion = useHabiForgeStore((s) => s.reduceMotion);

  const [variantIndex, setVariantIndex] = useState(0);
  const [shellMode, setShellMode] = useState<WelcomeShellMode>('cutaway');
  const [cameraPreset, setCameraPreset] = useState<WelcomeCameraPreset>('orbit');
  const [cameraNonce, setCameraNonce] = useState(0);
  const [autoRotate, setAutoRotate] = useState(true);
  const [dockOpen, setDockOpen] = useState(true);
  const [hoverInfo, setHoverInfo] = useState<WelcomeHoverInfo | null>(null);

  const activeEntry = useMemo(() => {
    if (generatedVariants.length > 0) {
      return generatedVariants[variantIndex] || generatedVariants[0];
    }
    return { layout: fallbackLayout, validation: fallbackValidation };
  }, [generatedVariants, variantIndex, fallbackLayout, fallbackValidation]);

  const handleOpenInEditor = (focusId?: string, focusKind?: 'module' | 'zone') => {
    selectGeneratedLayout(activeEntry.layout);
    if (focusId && focusKind) {
      selectItem(focusId, focusKind);
    }
  };

  const triggerCamera = (preset: WelcomeCameraPreset) => {
    setCameraPreset(preset);
    setCameraNonce((n) => n + 1);
  };

  return (
    <div className="relative w-full h-[calc(100vh-44px)] min-h-[560px] overflow-hidden bg-[var(--bg)] text-[var(--text)] select-none">
      {/* Full-Viewport 3D Orbital Habitat Canvas */}
      <div className="absolute inset-0">
        <Welcome3DStage
          layout={activeEntry.layout}
          validation={activeEntry.validation}
          shellMode={shellMode}
          cameraPreset={cameraPreset}
          cameraNonce={cameraNonce}
          autoRotate={autoRotate}
          reduceMotion={reduceMotion}
          onHoverChange={setHoverInfo}
          onOpenItemInEditor={(id, kind) => handleOpenInEditor(id, kind)}
        />
      </div>

      {/* Top-Left Compact CAD Briefing Panel */}
      <aside className="relative z-10 pointer-events-auto m-4 sm:m-6 w-[328px] max-w-[calc(100vw-32px)] bg-[var(--panel)] border border-[var(--line)] rounded-[3px]">
        <div className="p-4 space-y-2">
          <div className="text-[12px] text-[var(--muted)]">
            Orbital Habitat Layout Studio
          </div>
          <h1 className="text-[28px] font-semibold leading-[1.15] tracking-[-0.015em] text-[var(--text)] [text-wrap:balance]">
            Design crewed orbital habitats in 3D.
          </h1>
          <p className="text-[13px] leading-[1.5] text-[var(--muted)]">
            Configure microgravity crew parameters, inspect pressurized modules and interior
            zones, verify NASA acoustic and egress rules, and compare revisions.
          </p>
        </div>

        {/* Live 3D Configuration Metrics */}
        <div className="grid grid-cols-3 border-t border-[var(--line)] divide-x divide-[var(--line)]">
          <div className="px-3 py-2">
            <div className="text-[12px] text-[var(--muted)]">Score</div>
            <div className="text-[16px] font-mono font-medium text-[var(--text)] tabular-nums">
              {activeEntry.validation.totalScore}
              <span className="text-[12px] text-[var(--muted)]">/100</span>
            </div>
          </div>
          <div className="px-3 py-2">
            <div className="text-[12px] text-[var(--muted)]">Vol / Crew</div>
            <div className="text-[16px] font-mono font-medium text-[var(--text)] tabular-nums">
              {activeEntry.validation.volumeStats.volumePerCrew}
              <span className="text-[12px] text-[var(--muted)]"> m³</span>
            </div>
          </div>
          <div className="px-3 py-2">
            <div className="text-[12px] text-[var(--muted)]">Zones</div>
            <div className="text-[16px] font-mono font-medium text-[var(--text)] tabular-nums">
              {activeEntry.layout.zones.length}
            </div>
          </div>
        </div>

        {/* Primary & Secondary Actions */}
        <div className="p-4 border-t border-[var(--line)] space-y-2">
          <button
            type="button"
            onClick={() => setScreen('mission')}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 bg-[var(--accent)] hover:bg-[#D4C598] text-[#141413] font-medium text-[13px] rounded-[3px] transition-colors whitespace-nowrap"
          >
            Start Mission Setup
            <ArrowRight className="w-3.5 h-3.5" />
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleOpenInEditor()}
              className="px-3 py-1.5 bg-[var(--bg)] hover:bg-[#242421] border border-[var(--line)] text-[var(--text)] text-[12px] rounded-[3px] transition-colors whitespace-nowrap"
            >
              Open in Editor
            </button>
            <button
              type="button"
              onClick={loadSampleDemo}
              className="px-3 py-1.5 bg-[var(--bg)] hover:bg-[#242421] border border-[var(--line)] text-[var(--text)] text-[12px] rounded-[3px] transition-colors whitespace-nowrap"
            >
              Sample Outpost
            </button>
          </div>

          <div className="pt-1 flex items-center justify-between text-[12px] text-[var(--muted)]">
            <span>{activeEntry.layout.name}</span>
            <button
              type="button"
              onClick={() => setScreen('references')}
              className="hover:text-[var(--text)] underline underline-offset-2 whitespace-nowrap"
            >
              NASA References
            </button>
          </div>
        </div>
      </aside>

      {/* Collapsible Unified Bottom CAD Dock */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 max-w-[calc(100vw-24px)] flex flex-col items-center pointer-events-auto">
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-1 bg-[var(--panel)] border border-[var(--line)] border-b-0 rounded-t-[3px] text-[12px] text-[var(--muted)] hover:text-[var(--text)] transition-colors whitespace-nowrap"
        >
          {dockOpen ? (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              Hide controls
            </>
          ) : (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              Show controls
            </>
          )}
        </button>

        {dockOpen && (
          <div className="bg-[var(--panel)] border border-[var(--line)] rounded-[3px] flex flex-wrap items-center divide-x divide-[var(--line)]">
            {/* Configuration Selector */}
            {generatedVariants.length > 0 && (
              <div className="flex items-center gap-1 px-2 py-1.5">
                <span className="text-[12px] text-[var(--muted)] px-1 whitespace-nowrap">
                  Layout
                </span>
                {generatedVariants.map((entry, idx) => {
                  const active = idx === variantIndex;
                  const strat = entry.layout.strategy;
                  const label = (strat && VARIANT_LABELS[strat]) || `Variant ${idx + 1}`;
                  return (
                    <button
                      key={entry.layout.id}
                      type="button"
                      onClick={() => setVariantIndex(idx)}
                      className={`px-2 py-1 text-[12px] rounded-[3px] transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#2E2E2B] text-[var(--text)]'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Shell Mode */}
            <div className="flex items-center gap-1 px-2 py-1.5">
              <span className="text-[12px] text-[var(--muted)] px-1 whitespace-nowrap">
                Shell
              </span>
              {(['cutaway', 'solid', 'exploded'] as WelcomeShellMode[]).map((mode) => {
                const active = shellMode === mode;
                const label =
                  mode === 'cutaway' ? 'Cutaway' : mode === 'solid' ? 'Solid' : 'Exploded';
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setShellMode(mode)}
                    className={`px-2 py-1 text-[12px] rounded-[3px] transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#2E2E2B] text-[var(--text)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {/* Camera Angle & Orbit Spin */}
            <div className="flex items-center gap-1 px-2 py-1.5">
              {(['orbit', 'side', 'top'] as WelcomeCameraPreset[]).map((preset) => {
                const active = cameraPreset === preset;
                const label = preset === 'orbit' ? 'Orbit' : preset === 'side' ? 'Side' : 'Top';
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => triggerCamera(preset)}
                    className={`px-2 py-1 text-[12px] rounded-[3px] transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#2E2E2B] text-[var(--text)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setAutoRotate((v) => !v)}
                title="Toggle automatic station orbit"
                className={`inline-flex items-center gap-1 px-2 py-1 text-[12px] rounded-[3px] transition-colors whitespace-nowrap ${
                  autoRotate
                    ? 'text-[var(--accent)]'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                <RotateCw className="w-3 h-3" />
                Spin
              </button>
            </div>

            {/* Live Hover / Control Readout */}
            <div className="hidden md:flex items-center px-3 py-1.5 text-[12px] font-mono tabular-nums whitespace-nowrap min-w-[210px]">
              {hoverInfo ? (
                <span className="text-[var(--text)]">
                  {hoverInfo.title} · <span className="text-[var(--muted)]">{hoverInfo.detail}</span>
                </span>
              ) : (
                <span className="text-[var(--muted)]">Drag to orbit · Scroll to zoom</span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
