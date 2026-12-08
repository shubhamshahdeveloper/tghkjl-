import React, { useMemo } from 'react';
import { AlertTriangle, ShieldAlert } from 'lucide-react';
import { computePlayerTelemetry } from '../../engine/firstPersonPhysics';
import { EXIT_HATCH_COLOR, ZONE_META } from '../../engine/rulesEngine';
import { useHabiForgeStore } from '../../store/useHabiForgeStore';
import type { Vec3 } from '../../types/habitat';

interface FirstPersonHUDProps {
  heldInvalidReason: string | null;
  routeOverlayPoints?: Vec3[];
  drillStatus?: {
    active: boolean;
    elapsedSec: number;
    blockedModuleName: string;
    showRoute: boolean;
    completedSec: number | null;
    onToggleRoute: () => void;
    onStopDrill: () => void;
  } | null;
}

const MINI_SCALE = 10;

export const FirstPersonHUD: React.FC<FirstPersonHUDProps> = ({
  heldInvalidReason,
  routeOverlayPoints,
  drillStatus,
}) => {
  const layout = useHabiForgeStore((s) => s.layout);
  const validation = useHabiForgeStore((s) => s.validation);
  const fpPlayerPose = useHabiForgeStore((s) => s.fpPlayerPose);
  const fpWalkMode = useHabiForgeStore((s) => s.fpWalkMode);
  const fpCrosshairTarget = useHabiForgeStore((s) => s.fpCrosshairTarget);
  const fpHeldZoneId = useHabiForgeStore((s) => s.fpHeldZoneId);
  const toggleFpWalkMode = useHabiForgeStore((s) => s.toggleFpWalkMode);
  const startCinematicExit = useHabiForgeStore((s) => s.startCinematicExit);

  const telemetry = useMemo(
    () => computePlayerTelemetry(fpPlayerPose.position, layout),
    [fpPlayerPose.position, layout]
  );

  const heldZone = fpHeldZoneId
    ? layout.zones.find((z) => z.id === fpHeldZoneId)
    : undefined;

  // Center mini-map around habitat bounding center
  const mapBounds = useMemo(() => {
    if (layout.modules.length === 0) return { cx: 0, cz: 0 };
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const m of layout.modules) {
      minX = Math.min(minX, m.position[0] - m.length);
      maxX = Math.max(maxX, m.position[0] + m.length);
      minZ = Math.min(minZ, m.position[2] - m.length);
      maxZ = Math.max(maxZ, m.position[2] + m.length);
    }
    return { cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2 };
  }, [layout.modules]);

  const emergencyDrill = useHabiForgeStore((s) => s.emergencyDrill);

  const px = (fpPlayerPose.position[0] - mapBounds.cx) * MINI_SCALE + 100;
  const pz = (fpPlayerPose.position[2] - mapBounds.cz) * MINI_SCALE + 65;
  const headingDeg = (-fpPlayerPose.yaw * 180) / Math.PI;

  return (
    <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between p-4 select-none">
      {/* Top Row: Telemetry (Left) & Mode/Exit Controls (Right) */}
      <div className="flex items-start justify-between gap-4">
        <div className="pointer-events-auto bg-[var(--panel)] border border-[var(--line)] rounded-[3px] px-4 py-2 text-[12px] space-y-2 max-w-xs">
          <div className="flex items-center justify-between gap-4">
            <span className="text-[var(--muted)]">Module</span>
            <span className="font-medium text-[var(--text)] truncate">{telemetry.moduleName}</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-[var(--muted)]">Zone</span>
            <span className="font-medium text-[var(--text)]">{telemetry.zoneName}</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-[var(--muted)]">Free Vol</span>
            <span className="font-mono tabular-nums text-[var(--text)]">
              {telemetry.freeVolumeM3.toFixed(1)} m³
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-[var(--muted)]">Noise</span>
            <span className="text-[var(--text)]">{telemetry.noiseClassLabel}</span>
          </div>
          <div className="flex items-center justify-between gap-4 pt-2 border-t border-[var(--line)]">
            <span className="text-[var(--muted)]">Nearest Exit</span>
            <span className="text-[var(--text)] truncate">
              {telemetry.nearestExitLabel}
              {telemetry.nearestExitDistanceM !== null && (
                <span className="font-mono tabular-nums text-[var(--accent)] ml-2">
                  {telemetry.nearestExitDistanceM.toFixed(1)} m
                </span>
              )}
            </span>
          </div>
        </div>

        <div className="pointer-events-auto flex flex-col items-end gap-2">
          <div className="bg-[var(--panel)] border border-[var(--line)] rounded-[3px] px-4 py-2 flex items-center gap-4 text-[12px]">
            <span className="text-[var(--muted)]">
              Score{' '}
              <span className="font-mono tabular-nums font-semibold text-[var(--text)]">
                {validation.totalScore}/100
              </span>
            </span>
            {validation.criticalCount > 0 && (
              <span className="inline-flex items-center gap-2 text-[var(--danger)]">
                <ShieldAlert className="w-3.5 h-3.5" />
                <span className="font-mono tabular-nums">{validation.criticalCount}</span>
              </span>
            )}
            {validation.warningCount > 0 && (
              <span className="inline-flex items-center gap-2 text-[var(--warning)]">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span className="font-mono tabular-nums">{validation.warningCount}</span>
              </span>
            )}
            <button
              type="button"
              onClick={toggleFpWalkMode}
              title="Toggle between 6-DOF Microgravity Float and Walk Mode"
              className={`px-2 py-2 rounded-[3px] border text-[12px] font-medium transition-colors ${
                fpWalkMode
                  ? 'bg-[var(--bg)] border-[var(--accent)] text-[var(--accent)]'
                  : 'bg-[var(--bg)] border-[var(--line)] text-[var(--text)] hover:border-[var(--muted)]'
              }`}
            >
              {fpWalkMode ? 'Mode: Walk' : 'Mode: Float 6-DOF'}
            </button>
            <button
              type="button"
              onClick={drillStatus?.active ? drillStatus.onStopDrill : () => startCinematicExit()}
              className="px-2 py-2 rounded-[3px] bg-[var(--bg)] border border-[var(--line)] hover:border-[var(--muted)] text-[12px] text-[var(--text)]"
            >
              {drillStatus?.active ? 'End Drill' : 'Exit Habitat (Esc)'}
            </button>
          </div>

          {drillStatus?.active && (
            <div className="bg-[var(--panel)] border border-[var(--danger)] rounded-[3px] px-4 py-2 text-[12px] space-y-2 max-w-xs">
              <div className="flex items-center justify-between gap-4">
                <span className="font-semibold text-[var(--danger)]">Emergency Drill</span>
                <span className="font-mono tabular-nums text-[var(--text)]">
                  {(drillStatus.completedSec ?? drillStatus.elapsedSec).toFixed(1)} s
                </span>
              </div>
              <div className="text-[12px] text-[var(--muted)]">
                {drillStatus.completedSec !== null
                  ? 'Reached active emergency exit hatch.'
                  : `Isolated: ${drillStatus.blockedModuleName}. Navigate to an active exit hatch.`}
              </div>
              <button
                type="button"
                onClick={drillStatus.onToggleRoute}
                className="w-full py-2 rounded-[3px] bg-[var(--bg)] border border-[var(--line)] hover:border-[var(--accent)] text-[12px] text-[var(--text)]"
              >
                {drillStatus.showRoute ? 'Hide Escape Route' : 'Show Computed Route'}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Center Crosshair (Crisp CAD Reticle) */}
      <div className="fixed inset-0 pointer-events-none flex flex-col items-center justify-center">
        <div
          className={`relative w-5 h-5 flex items-center justify-center ${
            heldZone
              ? heldInvalidReason
                ? 'text-[var(--danger)]'
                : 'text-[var(--accent)]'
              : fpCrosshairTarget
              ? 'text-[var(--accent)]'
              : 'text-[var(--muted)]'
          }`}
        >
          <span className="absolute left-0 top-1/2 -translate-y-1/2 w-1.5 h-[1px] bg-current" />
          <span className="absolute right-0 top-1/2 -translate-y-1/2 w-1.5 h-[1px] bg-current" />
          <span className="absolute top-0 left-1/2 -translate-x-1/2 h-1.5 w-[1px] bg-current" />
          <span className="absolute bottom-0 left-1/2 -translate-x-1/2 h-1.5 w-[1px] bg-current" />
          <span className="w-[2px] h-[2px] bg-[var(--text)]" />
        </div>
        {heldZone ? (
          <div
            className={`mt-4 px-2 py-2 rounded-[3px] border text-[12px] ${
              heldInvalidReason
                ? 'bg-[var(--panel)] border-[var(--danger)] text-[var(--danger)]'
                : 'bg-[var(--panel)] border-[var(--accent)] text-[var(--text)]'
            }`}
          >
            Holding {heldZone.name} · {heldInvalidReason || 'Valid placement (Press F to place)'}
          </div>
        ) : fpCrosshairTarget ? (
          <div className="mt-4 px-2 py-2 rounded-[3px] bg-[var(--panel)] border border-[var(--line)] text-[12px] text-[var(--text)]">
            {fpCrosshairTarget.label}
            {fpCrosshairTarget.kind === 'zone' && ' · [F] Grab  [R] Rotate  [Del] Remove'}
          </div>
        ) : null}
      </div>

      {/* Bottom Row: Mini-Map (Left) & Keybinds (Right) */}
      <div className="flex items-end justify-between gap-4">
        {/* Live 2D Mini-Map */}
        <div className="bg-[var(--panel)] border border-[var(--line)] rounded-[3px] p-2">
          <div className="text-[12px] text-[var(--muted)] mb-2 flex items-center justify-between gap-4">
            <span>Mini-Map</span>
            <span className="font-mono tabular-nums text-[12px] text-[var(--muted)]">
              {fpPlayerPose.position[0].toFixed(1)}, {fpPlayerPose.position[2].toFixed(1)} m
            </span>
          </div>
          <svg width="200" height="130" viewBox="0 0 200 130" className="bg-[var(--bg)] rounded-[3px]">
            {layout.modules.map((mod) => {
              const mx = (mod.position[0] - mapBounds.cx) * MINI_SCALE + 100;
              const mz = (mod.position[2] - mapBounds.cz) * MINI_SCALE + 65;
              const rotDeg = (-(mod.rotation[1] || 0) * 180) / Math.PI;
              const w = mod.length * MINI_SCALE;
              const h = (mod.shape === 'node' ? mod.length : mod.radius * 2) * MINI_SCALE;
              const isDrillBlocked =
                emergencyDrill.active && emergencyDrill.blockedModuleId === mod.id;
              return (
                <rect
                  key={mod.id}
                  x={-w / 2}
                  y={-h / 2}
                  width={w}
                  height={h}
                  rx={2}
                  transform={`translate(${mx}, ${mz}) rotate(${rotDeg})`}
                  fill={isDrillBlocked ? '#2A1D1B' : '#1C1C1A'}
                  stroke={isDrillBlocked ? '#D0675A' : '#2E2E2B'}
                  strokeWidth={1}
                />
              );
            })}

            {layout.zones.map((z) => {
              const zx = (z.position[0] - mapBounds.cx) * MINI_SCALE + 100;
              const zz = (z.position[2] - mapBounds.cz) * MINI_SCALE + 65;
              const rotDeg = (-(z.rotation[1] || 0) * 180) / Math.PI;
              const w = z.dimensions[0] * MINI_SCALE;
              const h = z.dimensions[2] * MINI_SCALE;
              return (
                <rect
                  key={z.id}
                  x={-w / 2}
                  y={-h / 2}
                  width={w}
                  height={h}
                  rx={1}
                  transform={`translate(${zx}, ${zz}) rotate(${rotDeg})`}
                  fill="#262624"
                  stroke={ZONE_META[z.type].color}
                  strokeWidth={1}
                />
              );
            })}

            {routeOverlayPoints && routeOverlayPoints.length >= 2 && (
              <polyline
                fill="none"
                stroke={EXIT_HATCH_COLOR}
                strokeWidth={2}
                strokeDasharray="3 2"
                points={routeOverlayPoints
                  .map(
                    (p) =>
                      `${(p[0] - mapBounds.cx) * MINI_SCALE + 100},${
                        (p[2] - mapBounds.cz) * MINI_SCALE + 65
                      }`
                  )
                  .join(' ')}
              />
            )}

            {layout.hatches.map((h) => {
              const hx = (h.position[0] - mapBounds.cx) * MINI_SCALE + 100;
              const hz = (h.position[2] - mapBounds.cz) * MINI_SCALE + 65;
              const isBlocked =
                h.blocked ||
                (emergencyDrill.active && emergencyDrill.blockedHatchIds.includes(h.id));
              return (
                <rect
                  key={h.id}
                  x={hx - 2}
                  y={hz - 2}
                  width={4}
                  height={4}
                  fill={isBlocked ? '#D0675A' : h.isExit ? EXIT_HATCH_COLOR : '#7C7A74'}
                />
              );
            })}

            {/* Player marker & heading indicator */}
            <g transform={`translate(${px}, ${pz}) rotate(${headingDeg})`}>
              <polygon points="0,-7 4,4 -4,4" fill="#C8B88A" />
              <rect x={-1.5} y={-1.5} width={3} height={3} fill="#ECEAE4" />
            </g>
          </svg>
        </div>

        <div className="bg-[var(--panel)] border border-[var(--line)] rounded-[3px] px-4 py-2 text-[12px] text-[var(--muted)]">
          Drag or click to look · WASD move · Space/C up/down · Q/E roll · F grab/place · R rotate ·
          Del remove · Esc exit
        </div>
      </div>
    </div>
  );
};
