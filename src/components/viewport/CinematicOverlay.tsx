import React from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { useHabiForgeStore } from '../../store/useHabiForgeStore';

const ENTER_STAGES = [
  { maxT: 0.25, label: 'Orbital Approach · Wide Arc' },
  { maxT: 0.5, label: 'Final Translation · Docking Port' },
  { maxT: 0.69, label: 'Unlocking Hatch · Equalizing Pressure' },
  { maxT: 0.88, label: 'Clearing Pressurized Tunnel' },
  { maxT: 1.01, label: 'Powering Interior Sections' },
];

const EXIT_STAGES = [
  { maxT: 0.23, label: 'Turning Toward Exit Hatch' },
  { maxT: 0.43, label: 'Translating Outward · Airlock' },
  { maxT: 0.65, label: 'Securing & Locking Hatch' },
  { maxT: 1.01, label: 'Pulling Back · Orbital Overview' },
];

export const CinematicOverlay: React.FC = () => {
  const cinematicPhase = useHabiForgeStore((s) => s.cinematicPhase);
  const cinematicProgress = useHabiForgeStore((s) => s.cinematicProgress);
  const cinematicFadeOpacity = useHabiForgeStore((s) => s.cinematicFadeOpacity);
  const reduceMotion = useHabiForgeStore((s) => s.reduceMotion);
  const audioMuted = useHabiForgeStore((s) => s.audioMuted);
  const toggleAudioMuted = useHabiForgeStore((s) => s.toggleAudioMuted);
  const skipCinematic = useHabiForgeStore((s) => s.skipCinematic);

  const isActive = cinematicPhase !== 'idle';
  const stages = cinematicPhase === 'exiting' ? EXIT_STAGES : ENTER_STAGES;
  const activeStage =
    stages.find((st) => cinematicProgress <= st.maxT)?.label ||
    stages[stages.length - 1].label;

  return (
    <>
      {/* Reduce-Motion simple fade curtain */}
      {cinematicFadeOpacity > 0.005 && (
        <div
          className="pointer-events-none fixed inset-0 z-40 bg-[#050505]"
          style={{ opacity: cinematicFadeOpacity }}
        />
      )}

      {/* Thin top & bottom cinema bars + minimal Skip/Mute controls */}
      {isActive && !reduceMotion && (
        <div className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between select-none">
          {/* Thin top black cinema bar */}
          <div className="pointer-events-auto h-9 w-full bg-[#050505] border-b border-[#1E1E1B] px-5 flex items-center justify-between text-[11px] font-mono tracking-wider uppercase text-[var(--muted)]">
            <span>{cinematicPhase === 'entering' ? 'Docking Ingress' : 'Hatch Egress'}</span>
            <span className="text-[var(--text)]">{activeStage}</span>
          </div>

          {/* Thin bottom black cinema bar with progress rule, Mute, and Skip */}
          <div className="pointer-events-auto h-10 w-full bg-[#050505] border-t border-[#1E1E1B] px-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-36 h-[2px] bg-[#242421] overflow-hidden rounded-[1px]">
                <div
                  className="h-full bg-[var(--accent)] transition-none"
                  style={{ width: `${Math.round(cinematicProgress * 100)}%` }}
                />
              </div>
              <span className="text-[11px] font-mono tabular-nums text-[var(--muted)]">
                {(cinematicProgress * 8).toFixed(1)} s
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={toggleAudioMuted}
                title={audioMuted ? 'Unmute cinematic audio' : 'Mute cinematic audio'}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] bg-[var(--panel)] border border-[var(--line)] hover:border-[var(--muted)] text-[11px] font-medium text-[var(--text)] transition-colors"
              >
                {audioMuted ? (
                  <>
                    <VolumeX className="w-3.5 h-3.5 text-[var(--muted)]" />
                    <span>Muted</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>Audio</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={skipCinematic}
                className="px-3 py-1 rounded-[3px] bg-[var(--accent)] text-[var(--bg)] text-[11px] font-semibold hover:opacity-90 transition-opacity"
              >
                Skip
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
