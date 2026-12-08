import React, { useEffect, useMemo, useState } from 'react';
import { Check, Pause, Play, RotateCcw, ShieldAlert, X } from 'lucide-react';
import {
  compareCrewDayLayouts,
  evaluateBreakTest,
  PRELIMINARY_DISCLAIMER,
  runBodyClearanceCheck,
  runCrewDaySimulation,
  runMissionStressTest,
} from '../../engine/simulations';
import { useHabiForgeStore } from '../../store/useHabiForgeStore';

export const SimulationChecksDrawer: React.FC = () => {
  const activeSimTool = useHabiForgeStore((s) => s.activeSimTool);
  const stopAllSimulations = useHabiForgeStore((s) => s.stopAllSimulations);
  const layout = useHabiForgeStore((s) => s.layout);
  const savedLayouts = useHabiForgeStore((s) => s.savedLayouts);
  const focusPosition = useHabiForgeStore((s) => s.focusPosition);

  // Break test state & actions
  const setSpofHighlightHatchIds = useHabiForgeStore((s) => s.setSpofHighlightHatchIds);
  const breakTestFocusHatchId = useHabiForgeStore((s) => s.breakTestFocusHatchId);
  const breakTestShowSweep = useHabiForgeStore((s) => s.breakTestShowSweep);
  const breakTestPreviewFix = useHabiForgeStore((s) => s.breakTestPreviewFix);
  const setBreakTestFocusHatchId = useHabiForgeStore((s) => s.setBreakTestFocusHatchId);
  const setBreakTestShowSweep = useHabiForgeStore((s) => s.setBreakTestShowSweep);
  const setBreakTestPreviewFix = useHabiForgeStore((s) => s.setBreakTestPreviewFix);
  const acceptBreakTestFix = useHabiForgeStore((s) => s.acceptBreakTestFix);
  const rejectBreakTestFix = useHabiForgeStore((s) => s.rejectBreakTestFix);
  const toggleHatchBlocked = useHabiForgeStore((s) => s.toggleHatchBlocked);
  const unblockAllHatches = useHabiForgeStore((s) => s.unblockAllHatches);

  // Crew day sim
  const crewDayHour = useHabiForgeStore((s) => s.crewDayHour);
  const crewDayPlaying = useHabiForgeStore((s) => s.crewDayPlaying);
  const setCrewDayHour = useHabiForgeStore((s) => s.setCrewDayHour);
  const setCrewDayPlaying = useHabiForgeStore((s) => s.setCrewDayPlaying);
  const [compareRecordId, setCompareRecordId] = useState<string>(
    () => savedLayouts.find((r) => r.layout.id !== layout.id)?.id || savedLayouts[0]?.id || ''
  );

  // Emergency drill
  const [drillModuleId, setDrillModuleId] = useState<string>(
    () => layout.modules[0]?.id || ''
  );
  const startEmergencyDrill = useHabiForgeStore((s) => s.startEmergencyDrill);

  // Mission stress test (local preview state only — never alters saved/active layout)
  const [stressCrew, setStressCrew] = useState<number>(layout.mission.crewSize);
  const [stressDays, setStressDays] = useState<number>(layout.mission.missionDays);

  // Body clearance check
  const bodyClearanceConfig = useHabiForgeStore((s) => s.bodyClearanceConfig);
  const setBodyClearanceConfig = useHabiForgeStore((s) => s.setBodyClearanceConfig);

  useEffect(() => {
    setStressCrew(layout.mission.crewSize);
    setStressDays(layout.mission.missionDays);
    if (!layout.modules.some((m) => m.id === drillModuleId)) {
      setDrillModuleId(layout.modules[0]?.id || '');
    }
  }, [layout, drillModuleId]);

  const breakEval = useMemo(
    () =>
      activeSimTool === 'break_test'
        ? evaluateBreakTest(layout, breakTestFocusHatchId)
        : null,
    [activeSimTool, layout, breakTestFocusHatchId]
  );

  useEffect(() => {
    if (activeSimTool === 'break_test' && breakEval) {
      setSpofHighlightHatchIds(
        breakEval.hatchTest.cases.filter((c) => c.isSpof).map((c) => c.hatchId)
      );
    }
  }, [activeSimTool, breakEval, setSpofHighlightHatchIds]);

  const crewDayRes = useMemo(
    () => (activeSimTool === 'crew_day' ? runCrewDaySimulation(layout) : null),
    [activeSimTool, layout]
  );

  const compareRecord = useMemo(
    () => savedLayouts.find((r) => r.id === compareRecordId) || savedLayouts[0],
    [savedLayouts, compareRecordId]
  );

  const crewComparison = useMemo(() => {
    if (activeSimTool !== 'crew_day' || !compareRecord) return null;
    return compareCrewDayLayouts(layout, compareRecord.layout);
  }, [activeSimTool, layout, compareRecord]);

  const stressRes = useMemo(
    () =>
      activeSimTool === 'stress_test'
        ? runMissionStressTest(layout, stressCrew, stressDays)
        : null,
    [activeSimTool, layout, stressCrew, stressDays]
  );

  const clearanceRes = useMemo(
    () =>
      activeSimTool === 'body_clearance'
        ? runBodyClearanceCheck(layout, {
            label: 'Envelope',
            widthM: bodyClearanceConfig.widthM,
            depthM: bodyClearanceConfig.depthM,
            heightM: bodyClearanceConfig.heightM,
          })
        : null,
    [activeSimTool, layout, bodyClearanceConfig]
  );

  if (!activeSimTool) return null;

  const titles = {
    break_test: 'Break Test · Hatch & Egress',
    crew_day: 'Crew Day 24h Simulation',
    emergency_drill: 'First-Person Emergency Drill',
    stress_test: 'Mission Stress Test',
    body_clearance: 'Body Clearance Check',
  };

  const hasManuallyBlocked = layout.hatches.some((h) => h.blocked);
  const afterStats = breakTestPreviewFix?.afterFixWhileBlockedStats || null;
  const afterSweep = breakTestPreviewFix?.hatchSweepAfterFix || null;

  return (
    <div
      className={`${
        activeSimTool === 'break_test' ? 'w-[340px]' : 'w-[296px]'
      } max-w-[calc(100%-16px)] bg-[var(--panel)] border border-[var(--line)] rounded-[3px] overflow-hidden flex flex-col max-h-[calc(100%-16px)]`}
    >
      {/* Header */}
      <div className="px-3.5 py-2 border-b border-[var(--line)] flex items-center justify-between gap-2 shrink-0">
        <h3 className="text-[13px] font-semibold text-[var(--text)] truncate">
          {titles[activeSimTool]}
        </h3>
        <button
          type="button"
          onClick={stopAllSimulations}
          title="Stop & close"
          className="p-1 text-[var(--muted)] hover:text-[var(--text)] shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Preliminary check notice */}
      <div className="px-3.5 py-1.5 bg-[var(--bg)] border-b border-[var(--line)] text-[11px] text-[var(--muted)]">
        Preliminary design check · live calculations
      </div>

      <div className="overflow-y-auto divide-y divide-[var(--line)] text-[12px]">
        {/* 1. BREAK TEST */}
        {activeSimTool === 'break_test' && breakEval && (
          <>
            {/* Instructions & Sweep / Restore controls */}
            <div className="p-3 space-y-2">
              <div className="text-[11px] text-[var(--muted)] leading-snug">
                Click any hatch in 2D/3D to block or unblock it. Red zones are cut off; green lines show reachable exits.
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setBreakTestShowSweep(!breakTestShowSweep)}
                  className={`flex-1 py-1.5 px-2 rounded-[3px] border text-[12px] font-medium transition-colors ${
                    breakTestShowSweep
                      ? 'bg-[var(--bg)] border-[var(--accent)] text-[var(--accent)]'
                      : 'bg-[var(--bg)] border-[var(--line)] text-[var(--text)] hover:border-[var(--muted)]'
                  }`}
                >
                  Test all hatches ({breakEval.hatchTest.spofCount} SPOF)
                </button>
                {hasManuallyBlocked && (
                  <button
                    type="button"
                    onClick={unblockAllHatches}
                    title="Unblock all hatches"
                    className="py-1.5 px-2 rounded-[3px] bg-[var(--bg)] border border-[var(--line)] hover:border-[var(--muted)] text-[11px] text-[var(--text)] inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Open all</span>
                  </button>
                )}
              </div>
            </div>

            {/* Live 3-Column Comparison: Normal | Hatch blocked | After fix */}
            <div className="p-3 space-y-2">
              <div className="flex items-center justify-between text-[11px] text-[var(--muted)]">
                <span>Live Impact Comparison</span>
                <span className="font-mono">
                  {hasManuallyBlocked
                    ? `${breakEval.activeBlockedHatchIds.length} blocked`
                    : breakEval.activeBlockedHatchIds.length > 0
                    ? 'Simulating worst SPOF'
                    : 'All hatches open'}
                </span>
              </div>

              <table className="w-full border-collapse text-[11px] border border-[var(--line)]">
                <thead className="bg-[var(--bg)] border-b border-[var(--line)] text-[var(--muted)]">
                  <tr>
                    <th className="py-1 px-2 text-left font-medium">Metric</th>
                    <th className="py-1 px-2 text-right font-medium">Normal</th>
                    <th className="py-1 px-2 text-right font-medium text-[var(--danger)]">
                      Hatch blocked
                    </th>
                    <th className="py-1 px-2 text-right font-medium text-[#48A878]">
                      After fix
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)] font-mono tabular-nums">
                  <tr>
                    <td className="py-1.5 px-2 text-[var(--muted)] font-sans">Score</td>
                    <td className="py-1.5 px-2 text-right text-[var(--text)]">
                      {breakEval.normal.score}
                    </td>
                    <td
                      className={`py-1.5 px-2 text-right font-semibold ${
                        breakEval.blocked.score < breakEval.normal.score
                          ? 'text-[var(--danger)]'
                          : 'text-[var(--text)]'
                      }`}
                    >
                      {breakEval.blocked.score}
                    </td>
                    <td className="py-1.5 px-2 text-right font-semibold text-[#48A878]">
                      {afterStats ? afterStats.score : '—'}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-2 text-[var(--muted)] font-sans">Exits ok</td>
                    <td className="py-1.5 px-2 text-right text-[var(--text)]">
                      {breakEval.normal.reachableZones}/{breakEval.normal.totalZones}
                    </td>
                    <td
                      className={`py-1.5 px-2 text-right font-semibold ${
                        breakEval.blocked.reachableZones < breakEval.blocked.totalZones
                          ? 'text-[var(--danger)]'
                          : 'text-[var(--text)]'
                      }`}
                    >
                      {breakEval.blocked.reachableZones}/{breakEval.blocked.totalZones}
                    </td>
                    <td className="py-1.5 px-2 text-right font-semibold text-[#48A878]">
                      {afterStats ? `${afterStats.reachableZones}/${afterStats.totalZones}` : '—'}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-2 text-[var(--muted)] font-sans">Critical</td>
                    <td className="py-1.5 px-2 text-right text-[var(--text)]">
                      {breakEval.normal.criticalIssues}
                    </td>
                    <td
                      className={`py-1.5 px-2 text-right font-semibold ${
                        breakEval.blocked.criticalIssues > breakEval.normal.criticalIssues
                          ? 'text-[var(--danger)]'
                          : 'text-[var(--text)]'
                      }`}
                    >
                      {breakEval.blocked.criticalIssues}
                    </td>
                    <td className="py-1.5 px-2 text-right font-semibold text-[#48A878]">
                      {afterStats ? afterStats.criticalIssues : '—'}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-1.5 px-2 text-[var(--muted)] font-sans">SPOFs</td>
                    <td className="py-1.5 px-2 text-right text-[var(--text)]">
                      {breakEval.normal.spofCount}
                    </td>
                    <td className="py-1.5 px-2 text-right text-[var(--text)]">
                      {breakEval.blocked.spofCount}
                    </td>
                    <td className="py-1.5 px-2 text-right font-semibold text-[#48A878]">
                      {afterSweep ? afterSweep.spofCount : '—'}
                    </td>
                  </tr>
                </tbody>
              </table>

              {/* What changed summary */}
              {(breakEval.whatChangedBlocked.length > 0 || breakTestPreviewFix) && (
                <div className="p-2 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] space-y-1 text-[11px]">
                  {breakEval.whatChangedBlocked.length > 0 && (
                    <div className="text-[var(--danger)]">
                      <span className="font-semibold">When blocked:</span>{' '}
                      {breakEval.whatChangedBlocked.join(' · ')}
                    </div>
                  )}
                  {breakTestPreviewFix && (
                    <div className="text-[#48A878]">
                      <span className="font-semibold">Fix preview:</span>{' '}
                      {breakTestPreviewFix.changesSummary.join(' · ') || 'Redundancy verified'}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Test All Hatches Sweep List */}
            {(breakTestShowSweep || breakEval.hatchTest.spofCount > 0) && (
              <div className="divide-y divide-[var(--line)]">
                <div className="px-3 py-2 flex items-center justify-between text-[11px] text-[var(--muted)] bg-[var(--bg)]">
                  <span>All Hatches ({breakEval.hatchTest.totalHatchesTested} tested)</span>
                  <span className="font-mono tabular-nums">
                    Max stranded: {breakEval.hatchTest.maxZonesStranded}
                  </span>
                </div>
                {(breakTestShowSweep
                  ? breakEval.hatchTest.cases
                  : breakEval.hatchTest.cases.filter((c) => c.isSpof)
                ).map((c) => {
                  const isBlockedLive = Boolean(
                    layout.hatches.find((h) => h.id === c.hatchId)?.blocked
                  );
                  const isFocused = breakEval.activeBlockedHatchIds.includes(c.hatchId);
                  return (
                    <div
                      key={c.hatchId}
                      className={`px-3 py-2 space-y-1 transition-colors ${
                        isFocused ? 'bg-[var(--bg)]' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setBreakTestFocusHatchId(c.hatchId);
                            focusPosition(c.position, [c.hatchId]);
                          }}
                          className="text-left min-w-0 flex-1 hover:text-[var(--accent)]"
                        >
                          <div className="font-medium text-[var(--text)] truncate flex items-center gap-1.5">
                            {c.isSpof && (
                              <ShieldAlert className="w-3 h-3 text-[var(--danger)] shrink-0" />
                            )}
                            <span className="truncate">{c.label}</span>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleHatchBlocked(c.hatchId)}
                          className={`px-2 py-0.5 rounded-[3px] border text-[11px] font-mono shrink-0 ${
                            isBlockedLive
                              ? 'border-[var(--danger)] text-[var(--danger)] bg-[var(--panel)]'
                              : 'border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
                          }`}
                        >
                          {isBlockedLive ? 'Unblock' : 'Block'}
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span
                          className={
                            c.isSpof ? 'text-[var(--danger)] truncate' : 'text-[var(--muted)]'
                          }
                        >
                          {c.isSpof
                            ? `Cuts off: ${c.strandedZones.map((z) => z.name).join(', ')}`
                            : 'Redundant path available'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Suggested Valid Fixes with Preview -> Accept / Reject */}
            <div className="p-3 space-y-2.5">
              <div className="text-[11px] font-medium text-[var(--muted)]">
                Suggested Geometry-Safe Fixes
              </div>

              {breakEval.suggestedFixes.length === 0 ? (
                <div className="p-2.5 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] text-[11px] text-[var(--muted)] leading-relaxed">
                  {breakEval.noFixReason ? (
                    <span className="text-[var(--danger)]">{breakEval.noFixReason}</span>
                  ) : (
                    'No hatch SPOFs detected — every hatch already has an alternate egress route.'
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  {breakEval.suggestedFixes.map((fix) => {
                    const isPreviewing = breakTestPreviewFix?.id === fix.id;
                    return (
                      <div
                        key={fix.id}
                        className={`p-2.5 rounded-[3px] border space-y-2 ${
                          isPreviewing
                            ? 'bg-[var(--bg)] border-[#48A878]'
                            : 'bg-[var(--bg)] border-[var(--line)]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-medium text-[var(--text)] leading-snug">
                            {fix.title}
                          </span>
                          <span className="font-mono tabular-nums text-[11px] text-[#48A878] shrink-0">
                            {fix.afterFixWhileBlockedStats.reachableZones}/
                            {fix.afterFixWhileBlockedStats.totalZones} exits
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--muted)] leading-snug">
                          {fix.description}
                        </p>
                        <div className="text-[11px] font-mono text-[var(--muted)]">
                          Rerun all hatches: {fix.hatchSweepAfterFix.spofCount} SPOF remaining
                        </div>

                        {isPreviewing ? (
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={acceptBreakTestFix}
                              className="flex-1 py-1.5 px-2 rounded-[3px] bg-[#48A878] text-[#141413] font-semibold text-[11px] hover:opacity-90 inline-flex items-center justify-center gap-1"
                            >
                              <Check className="w-3 h-3" />
                              <span>Accept Fix</span>
                            </button>
                            <button
                              type="button"
                              onClick={rejectBreakTestFix}
                              className="py-1.5 px-2.5 rounded-[3px] bg-[var(--panel)] border border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)] text-[11px]"
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setBreakTestPreviewFix(fix)}
                            className="w-full py-1.5 px-2 rounded-[3px] bg-[var(--panel)] border border-[var(--line)] hover:border-[var(--accent)] text-[var(--accent)] font-medium text-[11px] transition-colors"
                          >
                            Preview Fix &amp; Retest
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}

        {/* 2. CREW DAY SIMULATION */}
        {activeSimTool === 'crew_day' && crewDayRes && (
          <>
            <div className="p-3.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[var(--muted)]">Mission Clock (24h)</span>
                <span className="font-mono tabular-nums text-[var(--text)]">
                  {String(Math.floor(crewDayHour)).padStart(2, '0')}:
                  {String(Math.floor((crewDayHour % 1) * 60)).padStart(2, '0')} UTC
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCrewDayPlaying(!crewDayPlaying)}
                  className="px-2.5 py-1.5 rounded-[3px] bg-[var(--bg)] border border-[var(--line)] text-[var(--text)] hover:border-[var(--muted)] inline-flex items-center gap-1.5"
                >
                  {crewDayPlaying ? (
                    <>
                      <Pause className="w-3 h-3" /> Pause
                    </>
                  ) : (
                    <>
                      <Play className="w-3 h-3" /> Play
                    </>
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={23.9}
                  step={0.25}
                  value={crewDayHour}
                  onChange={(e) => setCrewDayHour(parseFloat(e.target.value))}
                  className="flex-1 accent-[var(--accent)]"
                />
              </div>
            </div>

            <div className="p-3.5 grid grid-cols-2 gap-2">
              <div>
                <div className="text-[11px] text-[var(--muted)]">Total Travel</div>
                <div className="font-mono tabular-nums text-[var(--text)] font-semibold">
                  {crewDayRes.totalTravelDistanceM} m/d
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--muted)]">Avg / Crew</div>
                <div className="font-mono tabular-nums text-[var(--text)]">
                  {crewDayRes.avgPerCrewDistanceM} m/d
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--muted)]">Peak Load</div>
                <div className="font-mono tabular-nums text-[var(--text)]">
                  {crewDayRes.maxHatchPeakTransits}/hr
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--muted)]">Sleep Noise</div>
                <div
                  className={`font-mono tabular-nums font-semibold ${
                    crewDayRes.estimatedSleepNoiseDba >= 55
                      ? 'text-[var(--warning)]'
                      : 'text-[var(--text)]'
                  }`}
                >
                  {crewDayRes.estimatedSleepNoiseDba} dBA
                </div>
              </div>
            </div>

            <div className="divide-y divide-[var(--line)]">
              <div className="px-3.5 py-2 text-[11px] text-[var(--muted)]">
                Hatch Crowding (Daily Transits)
              </div>
              {crewDayRes.hatchStats.slice(0, 5).map((hs) => (
                <div key={hs.hatchId} className="px-3.5 py-2 flex justify-between gap-2">
                  <span className="text-[var(--text)] truncate">{hs.label}</span>
                  <span className="font-mono tabular-nums text-[var(--muted)] shrink-0">
                    {hs.dailyTransits} ({hs.peakHourlyTransits}/h)
                  </span>
                </div>
              ))}
            </div>

            {savedLayouts.length > 0 && (
              <div className="p-3.5 space-y-2">
                <div className="text-[11px] text-[var(--muted)]">Compare Against Saved</div>
                <select
                  value={compareRecord?.id || ''}
                  onChange={(e) => setCompareRecordId(e.target.value)}
                  className="w-full px-2 py-1.5 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] text-[12px] text-[var(--text)]"
                >
                  {savedLayouts.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.validation.totalScore}/100)
                    </option>
                  ))}
                </select>
                {crewComparison && (
                  <div className="pt-1 space-y-1.5 text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-[var(--muted)]">Travel Delta</span>
                      <span className="font-mono tabular-nums text-[var(--text)]">
                        {crewComparison.travelDeltaM > 0 ? '+' : ''}
                        {crewComparison.travelDeltaM} m/d
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--muted)]">Max Crowding Delta</span>
                      <span className="font-mono tabular-nums text-[var(--text)]">
                        {crewComparison.crowdingDelta > 0 ? '+' : ''}
                        {crewComparison.crowdingDelta}/hr
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--muted)]">Sleep Noise Conflict</span>
                      <span className="font-mono tabular-nums text-[var(--text)]">
                        {crewComparison.simA.sleepNoiseConflictHours}h vs{' '}
                        {crewComparison.simB.sleepNoiseConflictHours}h
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* 3. FIRST-PERSON EMERGENCY DRILL */}
        {activeSimTool === 'emergency_drill' && (
          <div className="p-3.5 space-y-3">
            <div className="space-y-1.5">
              <label className="block text-[11px] text-[var(--muted)]">
                Select Isolated / Blocked Module
              </label>
              <select
                value={drillModuleId}
                onChange={(e) => setDrillModuleId(e.target.value)}
                className="w-full px-2 py-1.5 bg-[var(--bg)] border border-[var(--line)] rounded-[3px] text-[12px] text-[var(--text)]"
              >
                {layout.modules.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.shape})
                  </option>
                ))}
              </select>
            </div>
            <p className="text-[11px] text-[var(--muted)] leading-relaxed">
              Spawns inside the station with hatches leading to the hazard module sealed. Navigate to an unblocked exit hatch.
            </p>
            <button
              type="button"
              onClick={() => startEmergencyDrill(drillModuleId)}
              className="w-full py-2 rounded-[3px] bg-[var(--bg)] border border-[var(--danger)] hover:bg-[var(--danger)] hover:text-[var(--bg)] text-[var(--text)] font-medium transition-colors"
            >
              Launch First-Person Drill
            </button>
          </div>
        )}

        {/* 4. MISSION STRESS TEST */}
        {activeSimTool === 'stress_test' && stressRes && (
          <>
            <div className="p-3.5 space-y-3">
              <div className="flex items-center justify-between text-[11px] text-[var(--muted)]">
                <span>Read-only scenario preview</span>
                {(stressCrew !== layout.mission.crewSize ||
                  stressDays !== layout.mission.missionDays) && (
                  <button
                    type="button"
                    onClick={() => {
                      setStressCrew(layout.mission.crewSize);
                      setStressDays(layout.mission.missionDays);
                    }}
                    className="text-[var(--accent)] hover:underline font-mono"
                  >
                    Reset ({layout.mission.crewSize}c/{layout.mission.missionDays}d)
                  </button>
                )}
              </div>
              <div>
                <div className="flex justify-between text-[12px] mb-1">
                  <span className="text-[var(--muted)]">Crew Size</span>
                  <span className="font-mono tabular-nums text-[var(--text)]">
                    {stressCrew} crew
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={16}
                  step={1}
                  value={stressCrew}
                  onChange={(e) => setStressCrew(parseInt(e.target.value, 10))}
                  className="w-full accent-[var(--accent)]"
                />
              </div>
              <div>
                <div className="flex justify-between text-[12px] mb-1">
                  <span className="text-[var(--muted)]">Mission Days</span>
                  <span className="font-mono tabular-nums text-[var(--text)]">
                    {stressDays} days
                  </span>
                </div>
                <input
                  type="range"
                  min={7}
                  max={1000}
                  step={15}
                  value={stressDays}
                  onChange={(e) => setStressDays(parseInt(e.target.value, 10))}
                  className="w-full accent-[var(--accent)]"
                />
              </div>
            </div>

            <div className="p-3.5 grid grid-cols-2 gap-2">
              <div>
                <div className="text-[11px] text-[var(--muted)]">Stressed Score (Delta)</div>
                <div
                  className={`font-mono tabular-nums font-semibold ${
                    stressRes.scoreDelta < 0
                      ? 'text-[var(--danger)]'
                      : stressRes.scoreDelta > 0
                      ? 'text-[#48A878]'
                      : 'text-[var(--text)]'
                  }`}
                >
                  {stressRes.stressedScore}/100 ({stressRes.scoreDelta >= 0 ? '+' : ''}
                  {stressRes.scoreDelta})
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--muted)]">NHV / Crew</div>
                <div className="font-mono tabular-nums text-[var(--text)]">
                  {stressRes.volumePerCrew.toFixed(1)} / {stressRes.targetVolumePerCrew.toFixed(1)} m³
                </div>
              </div>
            </div>

            {/* Limits that changed under sliders */}
            <div className="divide-y divide-[var(--line)]">
              <div className="px-3.5 py-2 text-[11px] text-[var(--muted)] bg-[var(--bg)]">
                Limits Changed ({stressRes.limitChanges.filter((l) => l.changed).length})
              </div>
              {stressRes.limitChanges.filter((l) => l.changed).length === 0 ? (
                <div className="px-3.5 py-2 text-[11px] text-[var(--muted)]">
                  Move crew size or days slider to see adaptive rule limits change.
                </div>
              ) : (
                stressRes.limitChanges
                  .filter((l) => l.changed)
                  .map((lc) => (
                    <div key={lc.id} className="px-3.5 py-2 space-y-0.5">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-[var(--text)] font-medium">{lc.label}</span>
                        <span className="font-mono tabular-nums text-[var(--accent)]">
                          {lc.baselineLimit} → {lc.stressedLimit}
                        </span>
                      </div>
                      <div className="text-[10px] font-mono text-[var(--muted)]">
                        Source: {lc.source}
                      </div>
                    </div>
                  ))
              )}
            </div>

            {/* Failing & Newly Failing checks */}
            <div className="divide-y divide-[var(--line)]">
              <div className="px-3.5 py-2 text-[11px] text-[var(--muted)] bg-[var(--bg)]">
                Checks Failing ({stressRes.failingIssues.length}) · Newly failing (
                {stressRes.newlyFailingRules.length})
              </div>
              {stressRes.failingIssues.length === 0 ? (
                <div className="px-3.5 py-2 text-[11px] text-[var(--muted)]">
                  All checks pass at {stressCrew} crew / {stressDays} days.
                </div>
              ) : (
                stressRes.failingIssues.map((iss) => {
                  const isNew = stressRes.newlyFailingRules.some(
                    (n) => n.ruleName === iss.ruleName && n.reason === iss.reason
                  );
                  return (
                    <button
                      key={iss.id}
                      type="button"
                      onClick={() => {
                        const z = layout.zones.find((item) => iss.affectedIds.includes(item.id));
                        if (z) focusPosition(z.position, [z.id]);
                      }}
                      className="w-full px-3.5 py-2 text-left hover:bg-[var(--bg)] space-y-1 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`font-medium truncate ${
                            iss.severity === 'critical'
                              ? 'text-[var(--danger)]'
                              : 'text-[var(--warning)]'
                          }`}
                        >
                          {iss.ruleName}
                        </span>
                        <span
                          className={`font-mono tabular-nums text-[10px] px-1 py-0.5 rounded-[2px] border shrink-0 ${
                            isNew
                              ? 'border-[var(--danger)] text-[var(--danger)]'
                              : 'border-[var(--line)] text-[var(--muted)]'
                          }`}
                        >
                          {isNew ? 'NEW FAIL' : iss.severity.toUpperCase()}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-[var(--text)]">
                        {iss.measuredValue} · Limit: {iss.limit}
                      </div>
                      <div className="text-[10px] font-mono text-[var(--muted)]">
                        Source: {iss.source || 'team default'}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </>
        )}

        {/* 5. BODY CLEARANCE CHECK */}
        {activeSimTool === 'body_clearance' && clearanceRes && (
          <>
            <div className="p-3.5 space-y-3">
              <div className="flex gap-2">
                {[
                  { label: 'IVA Crew', w: 0.56, d: 0.44, h: 1.75 },
                  { label: 'EVA Suit', w: 0.88, d: 0.72, h: 1.88 },
                  { label: 'Cargo Bag', w: 1.02, d: 0.86, h: 1.8 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      setBodyClearanceConfig({
                        active: true,
                        widthM: preset.w,
                        depthM: preset.d,
                        heightM: preset.h,
                      })
                    }
                    className="flex-1 py-1.5 px-2 rounded-[3px] bg-[var(--bg)] border border-[var(--line)] hover:border-[var(--muted)] text-[11px] text-[var(--text)]"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="space-y-2">
                <div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--muted)]">Envelope Width</span>
                    <span className="font-mono tabular-nums text-[var(--text)]">
                      {bodyClearanceConfig.widthM.toFixed(2)} m
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.4}
                    max={1.4}
                    step={0.02}
                    value={bodyClearanceConfig.widthM}
                    onChange={(e) =>
                      setBodyClearanceConfig({
                        ...bodyClearanceConfig,
                        widthM: parseFloat(e.target.value),
                      })
                    }
                    className="w-full accent-[var(--accent)]"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-[var(--muted)]">Envelope Height</span>
                    <span className="font-mono tabular-nums text-[var(--text)]">
                      {bodyClearanceConfig.heightM.toFixed(2)} m
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1.4}
                    max={2.4}
                    step={0.02}
                    value={bodyClearanceConfig.heightM}
                    onChange={(e) =>
                      setBodyClearanceConfig({
                        ...bodyClearanceConfig,
                        heightM: parseFloat(e.target.value),
                      })
                    }
                    className="w-full accent-[var(--accent)]"
                  />
                </div>
              </div>
            </div>

            <div className="p-3.5 grid grid-cols-3 gap-2 text-center">
              <div>
                <div className="text-[11px] text-[var(--muted)]">Required</div>
                <div className="font-mono tabular-nums text-[var(--text)]">
                  {clearanceRes.requiredPassageM.toFixed(2)}m
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--muted)]">Min Clear</div>
                <div className="font-mono tabular-nums text-[var(--text)]">
                  {clearanceRes.minMeasuredPassageM.toFixed(2)}m
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--muted)]">Pinches</div>
                <div
                  className={`font-mono tabular-nums font-semibold ${
                    clearanceRes.pinchCount > 0 ? 'text-[var(--danger)]' : 'text-[var(--text)]'
                  }`}
                >
                  {clearanceRes.pinchCount}
                </div>
              </div>
            </div>

            {clearanceRes.pinchPoints.length === 0 ? (
              <div className="p-3.5 text-[11px] text-[var(--muted)]">
                All swept egress routes &amp; hatches clear the{' '}
                {clearanceRes.requiredPassageM.toFixed(2)} m envelope.
              </div>
            ) : (
              <div className="divide-y divide-[var(--line)]">
                {clearanceRes.pinchPoints.map((pt) => (
                  <button
                    key={pt.id}
                    type="button"
                    onClick={() => focusPosition(pt.position)}
                    className="w-full px-3.5 py-2 text-left hover:bg-[var(--bg)] space-y-1"
                  >
                    <div className="text-[var(--text)] font-medium truncate">
                      {pt.locationLabel}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-[var(--danger)]">
                      {pt.measuredWidthM.toFixed(2)} m &lt; {pt.requiredWidthM.toFixed(2)} m (−
                      {pt.deficitM.toFixed(2)} m)
                    </div>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        <div className="p-3 text-[11px] text-[var(--muted)] leading-relaxed">
          {PRELIMINARY_DISCLAIMER}
        </div>
      </div>
    </div>
  );
};
