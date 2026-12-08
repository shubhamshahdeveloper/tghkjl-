import type {
  HabitatHatch,
  HabitatLayout,
  HabitatModule,
  HabitatZone,
  ValidationIssue,
  ValidationResult,
  Vec3,
  ZoneType,
} from '../types/habitat';
import {
  checkCorridorAndHatchBlockage,
  checkZoneWithinModuleCylinder,
  computeExitPathsBFS,
  distance3D,
  moduleLocalToWorld,
  worldToModuleLocal,
  zonesOverlap,
} from './geometry';
import {
  computeAdaptedTargetPerCrew,
  computeRequiredZoneVolume,
  HABITAT_RULES,
  validateHabitatLayout,
  ZONE_META,
} from './rulesEngine';

export const PRELIMINARY_DISCLAIMER =
  'Preliminary design check only — derived from simplified layout geometry and nominal rule thresholds; not flight certification.';

/* -------------------------------------------------------------------------- */
/* 1. HATCH FAILURE TEST (SINGLE POINTS OF FAILURE)                           */
/* -------------------------------------------------------------------------- */

export interface HatchFailureCase {
  hatchId: string;
  label: string;
  isExit: boolean;
  position: Vec3;
  strandedZones: { id: string; name: string; moduleId: string }[];
  strandedCount: number;
  isSpof: boolean;
}

export interface HatchFailureTestResult {
  totalHatchesTested: number;
  baselineReachableCount: number;
  spofCount: number;
  maxZonesStranded: number;
  cases: HatchFailureCase[];
}

export function runHatchFailureTest(layout: HabitatLayout): HatchFailureTestResult {
  const baseline = computeExitPathsBFS(layout.modules, layout.zones, layout.hatches);
  const baselineReachableIds = new Set(
    baseline.filter((ep) => ep.reachable).map((ep) => ep.zoneId)
  );
  const zoneMap = new Map(layout.zones.map((z) => [z.id, z]));

  const cases: HatchFailureCase[] = layout.hatches.map((h) => {
    const simulatedHatches: HabitatHatch[] = layout.hatches.map((item) =>
      item.id === h.id ? { ...item, blocked: true } : item
    );
    const paths = computeExitPathsBFS(layout.modules, layout.zones, simulatedHatches);
    const strandedZones = paths
      .filter((p) => baselineReachableIds.has(p.zoneId) && !p.reachable)
      .map((p) => {
        const z = zoneMap.get(p.zoneId);
        return {
          id: p.zoneId,
          name: z ? z.name : p.zoneId,
          moduleId: z ? z.moduleId : '',
        };
      });

    return {
      hatchId: h.id,
      label: h.label,
      isExit: h.isExit,
      position: [...h.position] as Vec3,
      strandedZones,
      strandedCount: strandedZones.length,
      isSpof: strandedZones.length > 0,
    };
  });

  cases.sort((a, b) => b.strandedCount - a.strandedCount);

  return {
    totalHatchesTested: cases.length,
    baselineReachableCount: baselineReachableIds.size,
    spofCount: cases.filter((c) => c.isSpof).length,
    maxZonesStranded: cases.reduce((m, c) => Math.max(m, c.strandedCount), 0),
    cases,
  };
}

/* -------------------------------------------------------------------------- */
/* 2. CREW DAY 24-HOUR SIMULATION & LAYOUT COMPARISON                         */
/* -------------------------------------------------------------------------- */

interface ScheduleSlot {
  startHour: number;
  endHour: number;
  activity: string;
  targetType: ZoneType;
}

export interface CrewAvatarSample {
  crewIndex: number;
  label: string;
  activity: string;
  position: Vec3;
  moduleId: string;
  inSleep: boolean;
}

export interface HatchCrowdingStat {
  hatchId: string;
  label: string;
  dailyTransits: number;
  peakHourlyTransits: number;
  peakHour: number;
}

export interface CrewDaySimResult {
  crewCount: number;
  totalTravelDistanceM: number;
  avgPerCrewDistanceM: number;
  maxHatchPeakTransits: number;
  busiestHatchLabel: string;
  sleepNoiseConflictHours: number;
  estimatedSleepNoiseDba: number;
  hatchStats: HatchCrowdingStat[];
  hourlyActivities: { hour: number; activeCrew: number; sleepingCrew: number; transits: number }[];
}

export interface CrewDayComparisonResult {
  layoutAName: string;
  layoutBName: string;
  simA: CrewDaySimResult;
  simB: CrewDaySimResult;
  scoreA: number;
  scoreB: number;
  travelDeltaM: number;
  crowdingDelta: number;
  sleepNoiseDeltaHrs: number;
}

function buildCrewSchedule(crewIdx: number): ScheduleSlot[] {
  // Stagger hygiene/meal/exercise offsets slightly across crew to reflect realistic shifts
  const shiftOffset = (crewIdx % 2) * 0.5;
  return [
    { startHour: 0, endHour: 6.5, activity: 'Sleep', targetType: 'sleep' },
    { startHour: 6.5, endHour: 7.0 + shiftOffset * 0.5, activity: 'Hygiene', targetType: 'hygiene' },
    { startHour: 7.0 + shiftOffset * 0.5, endHour: 8.0, activity: 'Breakfast', targetType: 'food' },
    { startHour: 8.0, endHour: 11.5, activity: 'Payload Ops', targetType: 'work' },
    { startHour: 11.5, endHour: 13.0, activity: 'Exercise', targetType: 'exercise' },
    { startHour: 13.0, endHour: 14.0, activity: 'Lunch', targetType: 'food' },
    { startHour: 14.0, endHour: 18.0, activity: 'Systems Ops', targetType: 'work' },
    { startHour: 18.0, endHour: 18.5, activity: 'Stowage', targetType: 'storage' },
    { startHour: 18.5, endHour: 20.0, activity: 'Dinner', targetType: 'food' },
    { startHour: 20.0, endHour: 21.5, activity: 'Comm / Quiet', targetType: 'work' },
    { startHour: 21.5, endHour: 22.0, activity: 'Hygiene', targetType: 'hygiene' },
    { startHour: 22.0, endHour: 24.0, activity: 'Sleep', targetType: 'sleep' },
  ];
}

function findZoneForType(
  layout: HabitatLayout,
  type: ZoneType,
  crewIdx: number
): HabitatZone | null {
  const matches = layout.zones.filter((z) => z.type === type);
  if (matches.length > 0) return matches[crewIdx % matches.length];
  if (layout.zones.length > 0) return layout.zones[crewIdx % layout.zones.length];
  return null;
}

/**
 * Shortest module-to-module path via unblocked hatches, returning waypoints & traversed hatch IDs.
 */
function findShortestZonePath(
  layout: HabitatLayout,
  fromZone: HabitatZone | null,
  toZone: HabitatZone | null
): { distanceM: number; waypoints: Vec3[]; hatchIds: string[] } {
  if (!fromZone || !toZone) {
    return { distanceM: 0, waypoints: [], hatchIds: [] };
  }
  if (fromZone.moduleId === toZone.moduleId) {
    const d = distance3D(fromZone.position, toZone.position);
    return {
      distanceM: d,
      waypoints: [fromZone.position, toZone.position],
      hatchIds: [],
    };
  }

  const adj = new Map<string, { nextMod: string; hatch: HabitatHatch }[]>();
  for (const m of layout.modules) adj.set(m.id, []);
  for (const h of layout.hatches) {
    if (h.blocked || !h.moduleBId) continue;
    adj.get(h.moduleAId)?.push({ nextMod: h.moduleBId, hatch: h });
    adj.get(h.moduleBId)?.push({ nextMod: h.moduleAId, hatch: h });
  }

  const queue: string[] = [fromZone.moduleId];
  const parent = new Map<string, { prevMod: string; hatch: HabitatHatch }>();
  const visited = new Set<string>([fromZone.moduleId]);

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur === toZone.moduleId) break;
    for (const edge of adj.get(cur) || []) {
      if (!visited.has(edge.nextMod)) {
        visited.add(edge.nextMod);
        parent.set(edge.nextMod, { prevMod: cur, hatch: edge.hatch });
        queue.push(edge.nextMod);
      }
    }
  }

  if (!visited.has(toZone.moduleId)) {
    const fallback = distance3D(fromZone.position, toZone.position);
    return { distanceM: fallback, waypoints: [fromZone.position, toZone.position], hatchIds: [] };
  }

  const modPoints: Vec3[] = [];
  const hatchIds: string[] = [];
  let cursor = toZone.moduleId;
  while (cursor !== fromZone.moduleId) {
    const link = parent.get(cursor);
    if (!link) break;
    modPoints.unshift(link.hatch.position);
    hatchIds.unshift(link.hatch.id);
    cursor = link.prevMod;
  }

  const waypoints: Vec3[] = [fromZone.position, ...modPoints, toZone.position];
  let distanceM = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    distanceM += distance3D(waypoints[i], waypoints[i + 1]);
  }
  return { distanceM, waypoints, hatchIds };
}

export function runCrewDaySimulation(layout: HabitatLayout): CrewDaySimResult {
  const crewCount = Math.max(1, layout.mission.crewSize);
  let totalTravelDistanceM = 0;

  const hatchDaily = new Map<string, number>();
  const hatchHourly = new Map<string, number[]>();
  for (const h of layout.hatches) {
    hatchDaily.set(h.id, 0);
    hatchHourly.set(h.id, new Array(24).fill(0));
  }

  const hourlyTransits = new Array(24).fill(0);

  for (let c = 0; c < crewCount; c++) {
    const sched = buildCrewSchedule(c);
    for (let s = 0; s < sched.length; s++) {
      const prev = sched[(s - 1 + sched.length) % sched.length];
      const curr = sched[s];
      const fromZ = findZoneForType(layout, prev.targetType, c);
      const toZ = findZoneForType(layout, curr.targetType, c);
      const leg = findShortestZonePath(layout, fromZ, toZ);
      totalTravelDistanceM += leg.distanceM;

      const hr = Math.min(23, Math.max(0, Math.floor(curr.startHour)));
      for (const hid of leg.hatchIds) {
        hatchDaily.set(hid, (hatchDaily.get(hid) || 0) + 1);
        const arr = hatchHourly.get(hid);
        if (arr) arr[hr] += 1;
        hourlyTransits[hr] += 1;
      }
    }
  }

  const hatchStats: HatchCrowdingStat[] = layout.hatches.map((h) => {
    const hourly = hatchHourly.get(h.id) || [];
    let peak = 0;
    let peakHour = 0;
    for (let hr = 0; hr < hourly.length; hr++) {
      if (hourly[hr] > peak) {
        peak = hourly[hr];
        peakHour = hr;
      }
    }
    return {
      hatchId: h.id,
      label: h.label,
      dailyTransits: hatchDaily.get(h.id) || 0,
      peakHourlyTransits: peak,
      peakHour,
    };
  });
  hatchStats.sort((a, b) => b.dailyTransits - a.dailyTransits);

  // Evaluate sleep-hour acoustic disturbance (22:00 - 06:30) based on layout proximity
  const sleepZones = layout.zones.filter((z) => z.type === 'sleep');
  const noisyZones = layout.zones.filter(
    (z) => z.noiseClass === 'loud' || z.noiseClass === 'moderate'
  );

  let worstNoiseDba = 42; // Quiet baseline NC-40
  let sleepNoiseConflictHours = 0;

  for (const sz of sleepZones) {
    for (const nz of noisyZones) {
      const d = distance3D(sz.position, nz.position);
      const sameMod = sz.moduleId === nz.moduleId;
      // Source acoustic power estimate minus bulkhead / distance attenuation
      const sourceDba = nz.type === 'exercise' ? 74 : nz.noiseClass === 'loud' ? 66 : 58;
      const bulkheadAtten = sameMod ? 0 : 11;
      const distAtten = 8 * Math.log10(Math.max(1, d));
      const rxDba = sourceDba - bulkheadAtten - distAtten;
      if (rxDba > worstNoiseDba) worstNoiseDba = rxDba;
      if (rxDba >= 52) {
        sleepNoiseConflictHours += sameMod ? 4 : 2;
      }
    }
  }

  const hourlyActivities = Array.from({ length: 24 }, (_, hr) => {
    let sleepingCrew = 0;
    for (let c = 0; c < crewCount; c++) {
      const slot = buildCrewSchedule(c).find((sl) => hr >= sl.startHour && hr < sl.endHour);
      if (slot?.targetType === 'sleep') sleepingCrew++;
    }
    return {
      hour: hr,
      activeCrew: crewCount - sleepingCrew,
      sleepingCrew,
      transits: hourlyTransits[hr],
    };
  });

  const busiest = hatchStats[0];
  return {
    crewCount,
    totalTravelDistanceM: Number(totalTravelDistanceM.toFixed(1)),
    avgPerCrewDistanceM: Number((totalTravelDistanceM / crewCount).toFixed(1)),
    maxHatchPeakTransits: busiest ? busiest.peakHourlyTransits : 0,
    busiestHatchLabel: busiest ? busiest.label : 'None',
    sleepNoiseConflictHours,
    estimatedSleepNoiseDba: Number(worstNoiseDba.toFixed(1)),
    hatchStats,
    hourlyActivities,
  };
}

export function sampleCrewAvatarsAtHour(
  layout: HabitatLayout,
  hour: number
): CrewAvatarSample[] {
  const crewCount = Math.max(1, layout.mission.crewSize);
  const h = ((hour % 24) + 24) % 24;
  const samples: CrewAvatarSample[] = [];

  for (let c = 0; c < crewCount; c++) {
    const sched = buildCrewSchedule(c);
    const idx = sched.findIndex((sl) => h >= sl.startHour && h < sl.endHour);
    const slot = idx >= 0 ? sched[idx] : sched[0];
    const prevSlot = sched[(idx - 1 + sched.length) % sched.length];
    const fromZ = findZoneForType(layout, prevSlot.targetType, c);
    const toZ = findZoneForType(layout, slot.targetType, c);

    const transitDuration = 0.22; // ~13 min transition window
    const elapsedInSlot = h - slot.startHour;
    let pos: Vec3 = toZ ? [...toZ.position] : [0, 0, 0];

    if (elapsedInSlot < transitDuration && fromZ && toZ) {
      const leg = findShortestZonePath(layout, fromZ, toZ);
      if (leg.waypoints.length >= 2) {
        const t = Math.max(0, Math.min(1, elapsedInSlot / transitDuration));
        const segFloat = t * (leg.waypoints.length - 1);
        const segIdx = Math.min(leg.waypoints.length - 2, Math.floor(segFloat));
        const alpha = segFloat - segIdx;
        const a = leg.waypoints[segIdx];
        const b = leg.waypoints[segIdx + 1];
        pos = [
          a[0] + (b[0] - a[0]) * alpha,
          a[1] + (b[1] - a[1]) * alpha,
          a[2] + (b[2] - a[2]) * alpha,
        ];
      }
    } else if (toZ) {
      // Slight lateral offset inside corridor edge of target zone so avatars don't stack
      const off = ((c % 3) - 1) * 0.22;
      pos = [toZ.position[0] + off, toZ.position[1] - 0.15, toZ.position[2] * 0.45];
    }

    samples.push({
      crewIndex: c,
      label: `Crew ${c + 1}`,
      activity: slot.activity,
      position: pos,
      moduleId: toZ?.moduleId || layout.modules[0]?.id || '',
      inSleep: slot.targetType === 'sleep',
    });
  }

  return samples;
}

export function compareCrewDayLayouts(
  layoutA: HabitatLayout,
  layoutB: HabitatLayout
): CrewDayComparisonResult {
  const simA = runCrewDaySimulation(layoutA);
  const simB = runCrewDaySimulation(layoutB);
  const valA = validateHabitatLayout(layoutA);
  const valB = validateHabitatLayout(layoutB);

  return {
    layoutAName: layoutA.name,
    layoutBName: layoutB.name,
    simA,
    simB,
    scoreA: valA.totalScore,
    scoreB: valB.totalScore,
    travelDeltaM: Number((simA.totalTravelDistanceM - simB.totalTravelDistanceM).toFixed(1)),
    crowdingDelta: simA.maxHatchPeakTransits - simB.maxHatchPeakTransits,
    sleepNoiseDeltaHrs: simA.sleepNoiseConflictHours - simB.sleepNoiseConflictHours,
  };
}

/* -------------------------------------------------------------------------- */
/* 3. FIRST-PERSON EMERGENCY DRILL                                            */
/* -------------------------------------------------------------------------- */

export interface EmergencyDrillSetup {
  blockedModuleId: string;
  blockedModuleName: string;
  blockedHatchIds: string[];
  spawnPos: Vec3;
  spawnModuleId: string;
  targetExitHatchId: string | null;
  targetExitLabel: string;
  routePoints: Vec3[];
  reachable: boolean;
}

export function prepareEmergencyDrill(
  layout: HabitatLayout,
  blockedModuleId: string
): EmergencyDrillSetup {
  const blockedMod =
    layout.modules.find((m) => m.id === blockedModuleId) || layout.modules[0];

  // Pick spawn module furthest from or distinct from the hazard module
  const safeMods = layout.modules.filter(
    (m) => m.id !== blockedMod.id && m.shape !== 'docking_port' && m.shape !== 'life_support'
  );
  const spawnMod =
    safeMods.find((m) => m.shape === 'cylinder') || safeMods[0] || blockedMod;

  // Block all hatches touching the blocked module (unless station is single-module, then block first exit)
  const blockedHatchIds: string[] = [];
  const simHatches: HabitatHatch[] = layout.hatches.map((h) => {
    if (layout.modules.length > 1) {
      if (h.moduleAId === blockedMod.id || h.moduleBId === blockedMod.id) {
        blockedHatchIds.push(h.id);
        return { ...h, blocked: true };
      }
      return h;
    } else {
      if (h.isExit && blockedHatchIds.length === 0) {
        blockedHatchIds.push(h.id);
        return { ...h, blocked: true };
      }
      return h;
    }
  });

  // BFS from spawnMod to any remaining active green exit hatch
  const adj = new Map<string, { nextMod: string; hatch: HabitatHatch }[]>();
  for (const m of layout.modules) adj.set(m.id, []);
  for (const h of simHatches) {
    if (h.blocked || !h.moduleBId) continue;
    adj.get(h.moduleAId)?.push({ nextMod: h.moduleBId, hatch: h });
    adj.get(h.moduleBId)?.push({ nextMod: h.moduleAId, hatch: h });
  }

  const queue: string[] = [spawnMod.id];
  const visited = new Set<string>([spawnMod.id]);
  const parent = new Map<string, { prevMod: string; hatch: HabitatHatch }>();
  let foundExitMod: string | null = null;
  let foundExitHatch: HabitatHatch | null = null;

  while (queue.length > 0 && !foundExitHatch) {
    const cur = queue.shift()!;
    const exitHere = simHatches.find((h) => h.isExit && !h.blocked && h.moduleAId === cur);
    if (exitHere) {
      foundExitMod = cur;
      foundExitHatch = exitHere;
      break;
    }
    for (const edge of adj.get(cur) || []) {
      if (!visited.has(edge.nextMod)) {
        visited.add(edge.nextMod);
        parent.set(edge.nextMod, { prevMod: cur, hatch: edge.hatch });
        queue.push(edge.nextMod);
      }
    }
  }

  const routePoints: Vec3[] = [[...spawnMod.position]];
  if (foundExitHatch && foundExitMod) {
    const mid: Vec3[] = [];
    let cursor = foundExitMod;
    while (cursor !== spawnMod.id) {
      const link = parent.get(cursor);
      if (!link) break;
      mid.unshift(link.hatch.position);
      cursor = link.prevMod;
    }
    routePoints.push(...mid, foundExitHatch.position);
  }

  return {
    blockedModuleId: blockedMod.id,
    blockedModuleName: blockedMod.name,
    blockedHatchIds,
    spawnPos: [...spawnMod.position],
    spawnModuleId: spawnMod.id,
    targetExitHatchId: foundExitHatch?.id || null,
    targetExitLabel: foundExitHatch?.label || 'No active unblocked exit',
    routePoints,
    reachable: Boolean(foundExitHatch),
  };
}

/* -------------------------------------------------------------------------- */
/* 4. MISSION STRESS TEST                                                     */
/* -------------------------------------------------------------------------- */

export interface StressLimitChange {
  id: string;
  label: string;
  baselineLimit: string;
  stressedLimit: string;
  changed: boolean;
  source: string;
}

export interface MissionStressResult {
  crewSize: number;
  durationDays: number;
  baselineCrewSize: number;
  baselineDurationDays: number;
  baselineScore: number;
  stressedScore: number;
  scoreDelta: number;
  volumePerCrew: number;
  baselineVolumePerCrew: number;
  targetVolumePerCrew: number;
  baselineTargetVolumePerCrew: number;
  criticalCount: number;
  baselineCriticalCount: number;
  warningCount: number;
  baselineWarningCount: number;
  limitChanges: StressLimitChange[];
  newlyFailingRules: ValidationIssue[];
  failingIssues: ValidationIssue[];
}

export function runMissionStressTest(
  layout: HabitatLayout,
  testCrewSize: number,
  testDurationDays: number
): MissionStressResult {
  const baseline = validateHabitatLayout(layout);
  const stressedLayout: HabitatLayout = {
    ...layout,
    mission: {
      ...layout.mission,
      crewSize: Math.max(1, Math.round(testCrewSize)),
      missionDays: Math.max(1, Math.round(testDurationDays)),
    },
  };
  const stressed = validateHabitatLayout(stressedLayout);

  const baselineFailedMap = new Map<string, string>();
  for (const iss of baseline.issues) {
    if (iss.severity !== 'pass') {
      baselineFailedMap.set(iss.ruleName, iss.severity);
    }
  }

  const failingIssues = stressed.issues.filter((i) => i.severity !== 'pass');
  const newlyFailingRules = failingIssues.filter((i) => {
    const prevSev = baselineFailedMap.get(i.ruleName);
    if (!prevSev) return true;
    return prevSev === 'warning' && i.severity === 'critical';
  });

  const baseTarget = computeAdaptedTargetPerCrew(layout.mission);
  const stressTarget = computeAdaptedTargetPerCrew(stressedLayout.mission);

  const limitChanges: StressLimitChange[] = [
    {
      id: 'limit-nhv-target',
      label: 'NHV Target / Crew',
      baselineLimit: `${baseTarget.toFixed(1)} m³/crew`,
      stressedLimit: `${stressTarget.toFixed(1)} m³/crew`,
      changed: Math.abs(stressTarget - baseTarget) >= 0.05,
      source: 'NTRS 20140016951 (NASA 25 m³/crew Mars DRM)',
    },
    {
      id: 'limit-nhv-available',
      label: 'Available NHV / Crew',
      baselineLimit: `${baseline.volumeStats.volumePerCrew.toFixed(1)} m³/crew`,
      stressedLimit: `${stressed.volumeStats.volumePerCrew.toFixed(1)} m³/crew`,
      changed:
        Math.abs(stressed.volumeStats.volumePerCrew - baseline.volumeStats.volumePerCrew) >= 0.05,
      source: 'NTRS 20140016951 (NASA 25 m³/crew Mars DRM)',
    },
  ];

  for (const reqType of layout.mission.requiredZones) {
    const baseReq = computeRequiredZoneVolume(reqType, layout.mission);
    const stressReq = computeRequiredZoneVolume(reqType, stressedLayout.mission);
    limitChanges.push({
      id: `limit-zone-${reqType}`,
      label: `${ZONE_META[reqType].shortLabel} Min Volume`,
      baselineLimit: `${baseReq.toFixed(1)} m³`,
      stressedLimit: `${stressReq.toFixed(1)} m³`,
      changed: Math.abs(stressReq - baseReq) >= 0.05,
      source: 'team default',
    });
  }

  return {
    crewSize: stressedLayout.mission.crewSize,
    durationDays: stressedLayout.mission.missionDays,
    baselineCrewSize: layout.mission.crewSize,
    baselineDurationDays: layout.mission.missionDays,
    baselineScore: baseline.totalScore,
    stressedScore: stressed.totalScore,
    scoreDelta: stressed.totalScore - baseline.totalScore,
    volumePerCrew: stressed.volumeStats.volumePerCrew,
    baselineVolumePerCrew: baseline.volumeStats.volumePerCrew,
    targetVolumePerCrew: stressed.volumeStats.targetVolumePerCrew,
    baselineTargetVolumePerCrew: baseline.volumeStats.targetVolumePerCrew,
    criticalCount: stressed.criticalCount,
    baselineCriticalCount: baseline.criticalCount,
    warningCount: stressed.warningCount,
    baselineWarningCount: baseline.warningCount,
    limitChanges,
    newlyFailingRules,
    failingIssues,
  };
}

/* -------------------------------------------------------------------------- */
/* 5. BODY CLEARANCE CHECK                                                    */
/* -------------------------------------------------------------------------- */

export interface BodyEnvelopeConfig {
  label: string;
  widthM: number;
  depthM: number;
  heightM: number;
}

export interface ClearancePinchPoint {
  id: string;
  locationLabel: string;
  position: Vec3;
  measuredWidthM: number;
  requiredWidthM: number;
  deficitM: number;
}

export interface BodyClearanceResult {
  envelope: BodyEnvelopeConfig;
  requiredPassageM: number;
  minMeasuredPassageM: number;
  routesSwept: number;
  pinchCount: number;
  pinchPoints: ClearancePinchPoint[];
  sweptRouteSegments: Vec3[][];
}

function measureCorridorClearWidthAtPoint(
  pos: Vec3,
  mod: HabitatModule,
  zonesInMod: HabitatZone[]
): number {
  const local = worldToModuleLocal(pos, mod);
  const wall = HABITAT_RULES.hullWallThicknessM;
  const maxSpan =
    mod.shape === 'node'
      ? Math.max(0.8, mod.length - wall * 2)
      : Math.max(0.8, 2 * Math.sqrt(Math.max(0.09, (mod.radius - wall) ** 2 - local[1] ** 2)));

  let posSideZ = maxSpan / 2;
  let negSideZ = -maxSpan / 2;

  for (const z of zonesInMod) {
    const zLocal = worldToModuleLocal(z.position, mod);
    const hx = z.dimensions[0] / 2;
    const hz = z.dimensions[2] / 2;
    // Check longitudinal overlap along module X
    if (Math.abs(local[0] - zLocal[0]) <= hx + 0.12) {
      if (zLocal[2] >= 0) {
        posSideZ = Math.min(posSideZ, zLocal[2] - hz);
      } else {
        negSideZ = Math.max(negSideZ, zLocal[2] + hz);
      }
    }
  }

  return Number(Math.max(0, posSideZ - negSideZ).toFixed(3));
}

export function runBodyClearanceCheck(
  layout: HabitatLayout,
  envelope: BodyEnvelopeConfig
): BodyClearanceResult {
  const requiredPassageM = Number(Math.max(envelope.widthM, envelope.depthM).toFixed(2));
  const hatchApertureM = 0.96; // 0.48 m radius circular hatch bulkhead opening
  const pinchPoints: ClearancePinchPoint[] = [];
  const sweptRouteSegments: Vec3[][] = [];
  let minMeasured = Infinity;

  // 1. Sweep all unblocked hatches
  for (const h of layout.hatches) {
    if (h.blocked) continue;
    minMeasured = Math.min(minMeasured, hatchApertureM);
    if (hatchApertureM < requiredPassageM) {
      pinchPoints.push({
        id: `pinch-hatch-${h.id}`,
        locationLabel: `Hatch ${h.label} (${hatchApertureM.toFixed(2)} m bore)`,
        position: [...h.position],
        measuredWidthM: hatchApertureM,
        requiredWidthM: requiredPassageM,
        deficitM: Number((requiredPassageM - hatchApertureM).toFixed(2)),
      });
    }
  }

  // 2. Sweep every zone egress route through its parent & transit modules
  const exitPaths = computeExitPathsBFS(layout.modules, layout.zones, layout.hatches);
  for (const ep of exitPaths) {
    if (ep.pathPoints.length < 2) continue;
    sweptRouteSegments.push(ep.pathPoints);

    for (let i = 0; i < ep.pathPoints.length - 1; i++) {
      const a = ep.pathPoints[i];
      const b = ep.pathPoints[i + 1];
      const segLen = distance3D(a, b);
      const steps = Math.max(2, Math.ceil(segLen / 0.45));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const p: Vec3 = [
          a[0] + (b[0] - a[0]) * t,
          a[1] + (b[1] - a[1]) * t,
          a[2] + (b[2] - a[2]) * t,
        ];

        // Find containing module
        const mod = layout.modules.find((m) => {
          const loc = worldToModuleLocal(p, m);
          return Math.abs(loc[0]) <= m.length / 2 + 0.1 && Math.hypot(loc[1], loc[2]) <= m.radius;
        });
        if (!mod) continue;

        const zonesInMod = layout.zones.filter((z) => z.moduleId === mod.id);
        const clearW = measureCorridorClearWidthAtPoint(p, mod, zonesInMod);
        minMeasured = Math.min(minMeasured, clearW);

        // Check vertical envelope clearance against module interior height
        const vertClear = Number(((mod.radius - HABITAT_RULES.hullWallThicknessM) * 1.52).toFixed(2));
        const effectiveMin = Math.min(clearW, vertClear);
        minMeasured = Math.min(minMeasured, effectiveMin);

        if (clearW < requiredPassageM) {
          const nearExisting = pinchPoints.some((pt) => distance3D(pt.position, p) < 0.85);
          if (!nearExisting) {
            const zName = layout.zones.find((z) => z.id === ep.zoneId)?.name || ep.zoneId;
            pinchPoints.push({
              id: `pinch-${mod.id}-${pinchPoints.length + 1}`,
              locationLabel: `${mod.name} corridor (${zName} route)`,
              position: p,
              measuredWidthM: clearW,
              requiredWidthM: requiredPassageM,
              deficitM: Number((requiredPassageM - clearW).toFixed(2)),
            });
          }
        }
        if (vertClear < envelope.heightM) {
          const nearExisting = pinchPoints.some(
            (pt) => distance3D(pt.position, p) < 1.2 && pt.locationLabel.includes('headroom')
          );
          if (!nearExisting) {
            pinchPoints.push({
              id: `pinch-head-${mod.id}-${pinchPoints.length + 1}`,
              locationLabel: `${mod.name} headroom (${vertClear.toFixed(2)} m)`,
              position: p,
              measuredWidthM: vertClear,
              requiredWidthM: envelope.heightM,
              deficitM: Number((envelope.heightM - vertClear).toFixed(2)),
            });
          }
        }
      }
    }
  }

  return {
    envelope,
    requiredPassageM,
    minMeasuredPassageM: minMeasured === Infinity ? 0 : Number(minMeasured.toFixed(2)),
    routesSwept: sweptRouteSegments.length,
    pinchCount: pinchPoints.length,
    pinchPoints,
    sweptRouteSegments,
  };
}

export { ZONE_META };

/* -------------------------------------------------------------------------- */
/* 6. BREAK TEST ENGINE (INTERACTIVE BLOCKAGE, SPOF SWEEP & VALID FIXES)      */
/* -------------------------------------------------------------------------- */

export interface BreakTestColumnStats {
  label: string;
  score: number;
  reachableZones: number;
  totalZones: number;
  criticalIssues: number;
  spofCount: number;
  cutoffZoneIds: string[];
  cutoffZoneNames: string[];
  validation: ValidationResult;
}

export interface BreakTestFixCandidate {
  id: string;
  kind: 'add_exit_hatch' | 'add_bypass_hatch' | 'move_blocking_zone' | 'enable_exit_hatch';
  title: string;
  description: string;
  addedHatches: HabitatHatch[];
  proposedLayout: HabitatLayout;
  /** Re-evaluated layout keeping the tested blocked hatch(es) blocked so egress rescue is visible */
  afterFixWhileBlockedStats: BreakTestColumnStats;
  /** Full hatch-test sweep on the fixed layout (after all hatches open) */
  hatchSweepAfterFix: HatchFailureTestResult;
  changesSummary: string[];
}

export interface BreakTestEvaluation {
  activeBlockedHatchIds: string[];
  isSimulatedBlock: boolean;
  normal: BreakTestColumnStats;
  blocked: BreakTestColumnStats;
  hatchTest: HatchFailureTestResult;
  suggestedFixes: BreakTestFixCandidate[];
  noFixReason: string | null;
  whatChangedBlocked: string[];
}

function cloneHabitatLayout(layout: HabitatLayout): HabitatLayout {
  return JSON.parse(JSON.stringify(layout)) as HabitatLayout;
}

function summarizeColumn(
  label: string,
  layout: HabitatLayout,
  spofCount: number
): BreakTestColumnStats {
  const validation = validateHabitatLayout(layout);
  const zoneNameMap = new Map(layout.zones.map((z) => [z.id, z.name]));
  const cutoffPaths = validation.exitPaths.filter((ep) => !ep.reachable);
  return {
    label,
    score: validation.totalScore,
    reachableZones: validation.exitPaths.filter((ep) => ep.reachable).length,
    totalZones: layout.zones.length,
    criticalIssues: validation.criticalCount,
    spofCount,
    cutoffZoneIds: cutoffPaths.map((ep) => ep.zoneId),
    cutoffZoneNames: cutoffPaths.map((ep) => zoneNameMap.get(ep.zoneId) || ep.zoneId),
    validation,
  };
}

function isPointInsideOtherModule(
  point: Vec3,
  otherMod: HabitatModule,
  margin = 0.25
): boolean {
  const loc = worldToModuleLocal(point, otherMod);
  if (Math.abs(loc[0]) > otherMod.length / 2 - margin) return false;
  if (otherMod.shape === 'node') {
    return Math.abs(loc[2]) < otherMod.length / 2 - margin && Math.abs(loc[1]) < otherMod.radius;
  }
  return Math.hypot(loc[1], loc[2]) < otherMod.radius - margin;
}

function isCandidateHatchGeomValid(
  candidate: HabitatHatch,
  hostMod: HabitatModule,
  layout: HabitatLayout
): boolean {
  // 1. Do not overlap any existing hatch within 0.85 m
  for (const existing of layout.hatches) {
    if (distance3D(existing.position, candidate.position) < 0.85) {
      return false;
    }
  }
  // 2. If external EVA exit, bulkhead face must not pierce another pressurized module
  if (candidate.moduleBId === null) {
    for (const other of layout.modules) {
      if (other.id === hostMod.id) continue;
      if (isPointInsideOtherModule(candidate.position, other, 0.12)) {
        return false;
      }
      // Also reject if position sits closer than 0.45 m to another module's centerline end-face where docking already exists
      const locOther = worldToModuleLocal(candidate.position, other);
      const halfZOther = other.shape === 'node' ? other.length / 2 : other.radius;
      if (
        Math.abs(locOther[0]) <= other.length / 2 + 0.35 &&
        Math.abs(locOther[2]) <= halfZOther + 0.35 &&
        Math.abs(locOther[1]) <= other.radius
      ) {
        return false;
      }
    }
  }
  // 3. No zone in host or partner module may physically obstruct this hatch or sit directly inboard of a radial EVA exit
  const localCand = worldToModuleLocal(candidate.position, hostMod);
  for (const z of layout.zones) {
    if (z.moduleId !== candidate.moduleAId && z.moduleId !== candidate.moduleBId) continue;
    const mod = layout.modules.find((m) => m.id === z.moduleId);
    if (!mod) continue;
    const blk = checkCorridorAndHatchBlockage(
      z,
      mod,
      [candidate],
      HABITAT_RULES.minCorridorWidthM
    );
    if (blk.blockedHatchIds.length > 0) return false;
    if (
      candidate.moduleBId === null &&
      hostMod.shape === 'cylinder' &&
      z.moduleId === hostMod.id &&
      Math.abs(localCand[2]) > hostMod.radius * 0.65
    ) {
      const zLoc = worldToModuleLocal(z.position, hostMod);
      if (
        Math.abs(zLoc[0] - localCand[0]) < z.dimensions[0] / 2 + 0.5 &&
        Math.sign(zLoc[2]) === Math.sign(localCand[2])
      ) {
        return false;
      }
    }
  }
  return true;
}

function hasZeroNewZoneViolations(layout: HabitatLayout): boolean {
  const modMap = new Map(layout.modules.map((m) => [m.id, m]));
  for (let i = 0; i < layout.zones.length; i++) {
    const za = layout.zones[i];
    const mod = modMap.get(za.moduleId);
    if (!mod) return false;
    const cyl = checkZoneWithinModuleCylinder(za, mod, HABITAT_RULES.hullWallThicknessM);
    if (!cyl.inside) return false;
    for (let j = i + 1; j < layout.zones.length; j++) {
      if (zonesOverlap(za, layout.zones[j]).overlapping) return false;
    }
  }
  return true;
}

export function generateBreakTestFixes(
  baseLayout: HabitatLayout,
  targetBlockedHatchIds: string[]
): BreakTestFixCandidate[] {
  // Normal baseline (hatches unblocked unless user left non-target blocks)
  const blockedSet = new Set(targetBlockedHatchIds);
  const blockedScenarioLayout: HabitatLayout = {
    ...cloneHabitatLayout(baseLayout),
    hatches: baseLayout.hatches.map((h) => ({
      ...h,
      blocked: blockedSet.has(h.id) ? true : Boolean(h.blocked),
    })),
  };

  const baselineOpenLayout: HabitatLayout = {
    ...cloneHabitatLayout(baseLayout),
    hatches: baseLayout.hatches.map((h) => ({ ...h, blocked: false })),
  };

  const baselineSweep = runHatchFailureTest(baselineOpenLayout);
  const blockedVal = validateHabitatLayout(blockedScenarioLayout);
  const blockedReachableCount = blockedVal.exitPaths.filter((ep) => ep.reachable).length;
  const cutoffZoneIds = new Set(
    blockedVal.exitPaths.filter((ep) => !ep.reachable).map((ep) => ep.zoneId)
  );

  // If target hatch block causes 0 stranded zones AND station already has 0 SPOFs, no fix needed
  if (cutoffZoneIds.size === 0 && baselineSweep.spofCount === 0) {
    return [];
  }

  const cutoffModules = new Set(
    baseLayout.zones.filter((z) => cutoffZoneIds.has(z.id)).map((z) => z.moduleId)
  );
  // If user ran Test all hatches with no current block selected, target SPOF modules too
  if (cutoffModules.size === 0 && baselineSweep.spofCount > 0) {
    for (const c of baselineSweep.cases) {
      if (!c.isSpof) continue;
      for (const sz of c.strandedZones) {
        cutoffModules.add(sz.moduleId);
      }
    }
  }

  const candidates: BreakTestFixCandidate[] = [];
  const seenKeys = new Set<string>();

  const registerCandidate = (
    id: string,
    kind: BreakTestFixCandidate['kind'],
    title: string,
    description: string,
    proposedOpenLayout: HabitatLayout,
    addedHatches: HabitatHatch[]
  ) => {
    if (!hasZeroNewZoneViolations(proposedOpenLayout)) return;

    const candidateWhileBlocked: HabitatLayout = {
      ...cloneHabitatLayout(proposedOpenLayout),
      hatches: proposedOpenLayout.hatches.map((h) =>
        blockedSet.has(h.id) ? { ...h, blocked: true } : h
      ),
    };

    const sweepAfter = runHatchFailureTest(proposedOpenLayout);
    const afterStats = summarizeColumn(
      'After fix',
      candidateWhileBlocked,
      sweepAfter.spofCount
    );

    const improvesReachability = afterStats.reachableZones > blockedReachableCount;
    const reducesSpofs = sweepAfter.spofCount < baselineSweep.spofCount;
    const reducesCrit = afterStats.criticalIssues < blockedVal.criticalCount;

    if (!improvesReachability && !reducesSpofs && !reducesCrit) {
      return;
    }

    const dedupKey = `${kind}:${title}`;
    if (seenKeys.has(dedupKey)) return;
    seenKeys.add(dedupKey);

    const changesSummary: string[] = [];
    const zoneGain = afterStats.reachableZones - blockedReachableCount;
    if (zoneGain > 0) {
      changesSummary.push(`+${zoneGain} zone${zoneGain > 1 ? 's' : ''} reach an exit`);
    }
    const scoreGain = afterStats.score - blockedVal.totalScore;
    if (scoreGain !== 0) {
      changesSummary.push(`Score ${scoreGain > 0 ? '+' : ''}${scoreGain}`);
    }
    const spofDelta = sweepAfter.spofCount - baselineSweep.spofCount;
    if (spofDelta < 0) {
      changesSummary.push(`SPOFs ${baselineSweep.spofCount} → ${sweepAfter.spofCount}`);
    }
    if (afterStats.criticalIssues < blockedVal.criticalCount) {
      changesSummary.push(
        `Critical issues ${blockedVal.criticalCount} → ${afterStats.criticalIssues}`
      );
    }

    candidates.push({
      id,
      kind,
      title,
      description,
      addedHatches,
      proposedLayout: proposedOpenLayout,
      afterFixWhileBlockedStats: afterStats,
      hatchSweepAfterFix: sweepAfter,
      changesSummary,
    });
  };

  // Strategy 1: Convert an existing non-exit terminal hatch (moduleBId === null) to an active EVA exit
  for (const h of baselineOpenLayout.hatches) {
    if (h.moduleBId === null && !h.isExit && !blockedSet.has(h.id)) {
      const mod = baselineOpenLayout.modules.find((m) => m.id === h.moduleAId);
      if (!mod) continue;
      const proposed = cloneHabitatLayout(baselineOpenLayout);
      const target = proposed.hatches.find((item) => item.id === h.id)!;
      target.isExit = true;
      target.blocked = false;
      registerCandidate(
        `fix-enable-exit-${h.id}`,
        'enable_exit_hatch',
        `Activate Exit on ${h.label}`,
        `Enable emergency EVA egress through existing bulkhead collar on ${mod.name}.`,
        proposed,
        [target]
      );
    }
  }

  // Strategy 2: Add redundant external EVA exit hatch on an isolated / vulnerable module's clear bulkhead
  const priorityModules = [
    ...baselineOpenLayout.modules.filter((m) => cutoffModules.has(m.id)),
    ...baselineOpenLayout.modules.filter(
      (m) => !cutoffModules.has(m.id) && (m.shape === 'cylinder' || m.shape === 'node')
    ),
  ];

  for (const mod of priorityModules) {
    const faceCandidates: { local: Vec3; labelSuffix: string }[] =
      mod.shape === 'node'
        ? [
            { local: [0, 0, mod.length / 2], labelSuffix: 'Starboard EVA Exit' },
            { local: [0, 0, -mod.length / 2], labelSuffix: 'Port EVA Exit' },
            { local: [mod.length / 2, 0, 0], labelSuffix: 'Aft EVA Exit' },
            { local: [-mod.length / 2, 0, 0], labelSuffix: 'Forward EVA Exit' },
          ]
        : [
            { local: [-mod.length / 2, 0, 0], labelSuffix: 'Forward Bulkhead Exit' },
            { local: [mod.length / 2, 0, 0], labelSuffix: 'Aft Bulkhead Exit' },
            { local: [0, 0, mod.radius], labelSuffix: 'Side EVA Exit (+Z)' },
            { local: [0, 0, -mod.radius], labelSuffix: 'Side EVA Exit (-Z)' },
          ];

    for (const face of faceCandidates) {
      const worldPos = moduleLocalToWorld(face.local, mod).map((n) =>
        Number(n.toFixed(2))
      ) as Vec3;
      const newHatch: HabitatHatch = {
        id: `hatch-fix-exit-${mod.id}-${face.labelSuffix.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        label: `${mod.name} ${face.labelSuffix}`,
        moduleAId: mod.id,
        moduleBId: null,
        position: worldPos,
        isExit: true,
        blocked: false,
      };
      if (!isCandidateHatchGeomValid(newHatch, mod, baselineOpenLayout)) continue;

      const proposed = cloneHabitatLayout(baselineOpenLayout);
      proposed.hatches.push(newHatch);
      registerCandidate(
        `fix-add-exit-${mod.id}-${face.labelSuffix}`,
        'add_exit_hatch',
        `Add EVA Exit on ${mod.name}`,
        `Install a secondary external emergency exit hatch (${face.labelSuffix}) on a clear hull bulkhead with zero zone overlap.`,
        proposed,
        [newHatch]
      );
      break; // Keep the cleanest first clear bulkhead per module
    }
  }

  // Strategy 3: Add redundant inter-module bypass hatch between adjacent touching modules not yet linked
  for (let i = 0; i < baselineOpenLayout.modules.length; i++) {
    for (let j = i + 1; j < baselineOpenLayout.modules.length; j++) {
      const mA = baselineOpenLayout.modules[i];
      const mB = baselineOpenLayout.modules[j];
      const alreadyLinked = baselineOpenLayout.hatches.some(
        (h) =>
          !blockedSet.has(h.id) &&
          ((h.moduleAId === mA.id && h.moduleBId === mB.id) ||
            (h.moduleBId === mA.id && h.moduleAId === mB.id))
      );
      if (alreadyLinked) continue;

      const dist = distance3D(mA.position, mB.position);
      const reachA = mA.shape === 'node' ? mA.length / 2 : Math.max(mA.length / 2, mA.radius);
      const reachB = mB.shape === 'node' ? mB.length / 2 : Math.max(mB.length / 2, mB.radius);
      if (dist > reachA + reachB + 0.5) continue;

      const midPos: Vec3 = [
        Number(((mA.position[0] + mB.position[0]) / 2).toFixed(2)),
        Number(((mA.position[1] + mB.position[1]) / 2).toFixed(2)),
        Number(((mA.position[2] + mB.position[2]) / 2).toFixed(2)),
      ];
      const bypassHatch: HabitatHatch = {
        id: `hatch-fix-bypass-${mA.id}-${mB.id}`,
        label: `Bypass Hatch (${mA.name} ↔ ${mB.name})`,
        moduleAId: mA.id,
        moduleBId: mB.id,
        position: midPos,
        isExit: false,
        blocked: false,
      };
      if (!isCandidateHatchGeomValid(bypassHatch, mA, baselineOpenLayout)) continue;

      const proposed = cloneHabitatLayout(baselineOpenLayout);
      proposed.hatches.push(bypassHatch);
      registerCandidate(
        `fix-bypass-${mA.id}-${mB.id}`,
        'add_bypass_hatch',
        `Add Bypass Hatch (${mA.name} ↔ ${mB.name})`,
        `Connect adjacent bulkheads with a redundant transfer hatch so either corridor keeps egress open.`,
        proposed,
        [bypassHatch]
      );
    }
  }

  // Strategy 4: Relocate unlocked zone obstructing a corridor or alternate hatch opening
  const blockingZones = baselineOpenLayout.zones.filter((z) => {
    if (z.locked) return false;
    const mod = baselineOpenLayout.modules.find((m) => m.id === z.moduleId);
    if (!mod) return false;
    const chk = checkCorridorAndHatchBlockage(
      z,
      mod,
      baselineOpenLayout.hatches,
      HABITAT_RULES.minCorridorWidthM
    );
    return chk.blocksCorridor || chk.blockedHatchIds.length > 0;
  });

  for (const bz of blockingZones) {
    const mod = baselineOpenLayout.modules.find((m) => m.id === bz.moduleId);
    if (!mod) continue;
    const stepX = mod.shape === 'node' ? [-1.0, 1.0] : [-mod.length * 0.28, 0, mod.length * 0.28];
    const zOff = mod.shape === 'node' ? 1.0 : mod.radius * 0.56;
    const stepZ = mod.shape === 'node' ? [-zOff, zOff] : [-zOff, zOff];

    let relocated = false;
    for (const lx of stepX) {
      if (relocated) break;
      for (const lz of stepZ) {
        const candidatePos = moduleLocalToWorld([lx, 0, lz], mod).map((n) =>
          Number(n.toFixed(2))
        ) as Vec3;
        const movedProbe: HabitatZone = { ...bz, position: candidatePos };
        if (!checkZoneWithinModuleCylinder(movedProbe, mod, HABITAT_RULES.hullWallThicknessM).inside) {
          continue;
        }
        const blk = checkCorridorAndHatchBlockage(
          movedProbe,
          mod,
          baselineOpenLayout.hatches,
          HABITAT_RULES.minCorridorWidthM
        );
        if (blk.blocksCorridor || blk.blockedHatchIds.length > 0) continue;
        const overlaps = baselineOpenLayout.zones.some(
          (other) => other.id !== bz.id && zonesOverlap(movedProbe, other).overlapping
        );
        if (overlaps) continue;

        const proposed = cloneHabitatLayout(baselineOpenLayout);
        const idx = proposed.zones.findIndex((z) => z.id === bz.id);
        proposed.zones[idx] = movedProbe;
        registerCandidate(
          `fix-unblock-${bz.id}`,
          'move_blocking_zone',
          `Clear ${bz.name} from Egress Path`,
          `Relocate ${bz.name} to an unobstructed rack bay (${candidatePos[0]}m, ${candidatePos[2]}m) to restore corridor & hatch access.`,
          proposed,
          []
        );
        relocated = true;
        break;
      }
    }
  }

  candidates.sort((a, b) => {
    const reachDiff = b.afterFixWhileBlockedStats.reachableZones - a.afterFixWhileBlockedStats.reachableZones;
    if (reachDiff !== 0) return reachDiff;
    const spofDiff = a.hatchSweepAfterFix.spofCount - b.hatchSweepAfterFix.spofCount;
    if (spofDiff !== 0) return spofDiff;
    return b.afterFixWhileBlockedStats.score - a.afterFixWhileBlockedStats.score;
  });

  return candidates.slice(0, 5);
}

export function evaluateBreakTest(
  layout: HabitatLayout,
  inspectedHatchId: string | null = null
): BreakTestEvaluation {
  const normalLayout: HabitatLayout = {
    ...cloneHabitatLayout(layout),
    hatches: layout.hatches.map((h) => ({ ...h, blocked: false })),
  };
  const hatchTest = runHatchFailureTest(normalLayout);
  const normal = summarizeColumn('Normal', normalLayout, hatchTest.spofCount);

  const liveBlockedIds = layout.hatches.filter((h) => h.blocked).map((h) => h.id);
  let activeBlockedHatchIds = liveBlockedIds;
  let isSimulatedBlock = false;

  if (activeBlockedHatchIds.length === 0) {
    if (inspectedHatchId && layout.hatches.some((h) => h.id === inspectedHatchId)) {
      activeBlockedHatchIds = [inspectedHatchId];
      isSimulatedBlock = true;
    } else {
      const worstSpof = hatchTest.cases.find((c) => c.isSpof);
      if (worstSpof) {
        activeBlockedHatchIds = [worstSpof.hatchId];
        isSimulatedBlock = true;
      }
    }
  }

  const activeBlockedSet = new Set(activeBlockedHatchIds);
  const blockedLayout: HabitatLayout = {
    ...cloneHabitatLayout(layout),
    hatches: layout.hatches.map((h) =>
      activeBlockedSet.has(h.id) ? { ...h, blocked: true } : h
    ),
  };

  const blocked = summarizeColumn(
    'Hatch blocked',
    blockedLayout,
    hatchTest.spofCount
  );

  const suggestedFixes = generateBreakTestFixes(normalLayout, activeBlockedHatchIds);

  const whatChangedBlocked: string[] = [];
  const scoreDiff = blocked.score - normal.score;
  if (scoreDiff !== 0) {
    whatChangedBlocked.push(`Score ${scoreDiff > 0 ? '+' : ''}${scoreDiff} pts`);
  }
  const exitDiff = blocked.reachableZones - normal.reachableZones;
  if (exitDiff !== 0) {
    whatChangedBlocked.push(`Exits ${normal.reachableZones}/${normal.totalZones} → ${blocked.reachableZones}/${blocked.totalZones}`);
  }
  const critDiff = blocked.criticalIssues - normal.criticalIssues;
  if (critDiff !== 0) {
    whatChangedBlocked.push(`Critical ${critDiff > 0 ? '+' : ''}${critDiff}`);
  }
  if (blocked.cutoffZoneNames.length > 0) {
    whatChangedBlocked.push(`Cut off: ${blocked.cutoffZoneNames.join(', ')}`);
  }

  let noFixReason: string | null = null;
  if (suggestedFixes.length === 0 && (blocked.cutoffZoneIds.length > 0 || hatchTest.spofCount > 0)) {
    noFixReason =
      'No valid fix found: every clear module bulkhead is already occupied or blocked by interior zones without creating overlaps.';
  }

  return {
    activeBlockedHatchIds,
    isSimulatedBlock,
    normal,
    blocked,
    hatchTest,
    suggestedFixes,
    noFixReason,
    whatChangedBlocked,
  };
}
