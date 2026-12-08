import rulesData from '../rules/habitatRules.json';
import type {
  CategoryScores,
  HabitatLayout,
  HabitatModule,
  HabitatZone,
  MissionConfig,
  NoiseClass,
  RuleCategory,
  ValidationIssue,
  ValidationResult,
  VolumeStats,
  ZoneType,
} from '../types/habitat';
import {
  checkCorridorAndHatchBlockage,
  checkZoneWithinModuleCylinder,
  computeExitPathsBFS,
  distance3D,
  getModuleHullVolume,
  zonesOverlap,
  zoneSurfaceDistance,
} from './geometry';

export interface ZoneMetaEntry {
  label: string;
  shortLabel: string;
  color: string;
  noiseClass: NoiseClass;
  ncRating: number;
  ncLabel: string;
  minVolumeBase: number;
  minVolumePerCrew: number;
  defaultDimensions: [number, number, number];
  description: string;
}

export const HABITAT_RULES = rulesData;

export const ZONE_META = rulesData.zones as Record<ZoneType, ZoneMetaEntry>;

export const ALL_ZONE_TYPES: ZoneType[] = [
  'sleep',
  'hygiene',
  'food',
  'exercise',
  'work',
  'medical',
  'storage',
];

export const EXIT_HATCH_COLOR = '#8A9A6B';

/**
 * Adapts the NASA 25 m^3/crew NHV baseline (6-crew Mars DRM) to the active mission's
 * crew size and duration using transparent scaling rules.
 */
export function computeAdaptedTargetPerCrew(mission: MissionConfig): number {
  if (mission.targetVolumePerCrew && mission.targetVolumePerCrew > 0) {
    return mission.targetVolumePerCrew;
  }
  const base = HABITAT_RULES.nhvTargetPerCrewBaseM3; // 25.0 m^3
  let durationFactor = 1.0;
  if (mission.missionDays <= 30) {
    durationFactor = 0.72; // Short sortie: ~18 m^3/crew
  } else if (mission.missionDays < 180) {
    durationFactor = 0.72 + ((mission.missionDays - 30) / 150) * 0.28;
  } else if (mission.missionDays > 180) {
    durationFactor = Math.min(1.3, 1.0 + ((mission.missionDays - 180) / 365) * 0.18);
  }
  // Small crews need slightly higher per-person shared overhead
  const crewFactor = mission.crewSize < 4 ? 1.08 : mission.crewSize > 6 ? 0.94 : 1.0;
  return Number((base * durationFactor * crewFactor).toFixed(1));
}

export function computeRequiredZoneVolume(zoneType: ZoneType, mission: MissionConfig): number {
  const meta = ZONE_META[zoneType];
  const durationScale =
    mission.missionDays <= 30 ? 0.8 : mission.missionDays >= 365 ? 1.2 : 1.0;
  return Number(
    ((meta.minVolumeBase + meta.minVolumePerCrew * mission.crewSize) * durationScale).toFixed(1)
  );
}

export function getSharingDiscount(zone: HabitatZone, allZones: HabitatZone[]): number {
  if (!zone.sharedWith || zone.sharedWith.length === 0) return 0;
  let bestDiscount = 0;
  for (const partnerType of zone.sharedWith) {
    const partnerPresent = allZones.some((z) => z.id !== zone.id && z.type === partnerType);
    if (!partnerPresent) continue;
    for (const rule of HABITAT_RULES.compatibleSharing) {
      const [a, b] = rule.pair;
      if (
        (a === zone.type && b === partnerType) ||
        (b === zone.type && a === partnerType)
      ) {
        bestDiscount = Math.max(bestDiscount, rule.volumeSavingRatio);
      }
    }
  }
  return bestDiscount;
}

export function getRuleSource(ruleName: string): string {
  if (
    ruleName === 'Net Habitable Volume Below Threshold' ||
    ruleName === 'Tight Net Habitable Volume Margin' ||
    ruleName === 'Net Habitable Volume Target Met'
  ) {
    return 'NTRS 20140016951 (NASA 25 m³/crew Mars DRM)';
  }
  if (
    ruleName === 'Sleep–Exercise Acoustic & Vibration Isolation' ||
    ruleName === 'Sleep–Workstation Acoustic Buffer' ||
    ruleName === 'Sleep Acoustic Separation (NC-30 vs NC-50/60)'
  ) {
    return 'NASA-STD-3001 Vol. 2 / NTRS 20190025346';
  }
  if (
    ruleName === 'Galley–Hygiene Contamination Separation' ||
    ruleName === 'Medical–Exercise Vibration Interference' ||
    ruleName === 'Galley–Medical Separation'
  ) {
    return 'SAE 871415 (FACILE)';
  }
  if (
    ruleName === 'Disconnected Zone (No BFS Exit Path)' ||
    ruleName === 'BFS Emergency Exit Connectivity'
  ) {
    return 'SAUCE 2024';
  }
  return 'team default';
}

export function validateHabitatLayout(layout: HabitatLayout): ValidationResult {
  // Always start from a clean slate so prior validation results never accumulate
  const rawIssues: Omit<ValidationIssue, 'source'>[] = [];
  const moduleMap = new Map<string, HabitatModule>(layout.modules.map((m) => [m.id, m]));
  const mission = layout.mission;

  // Guard against duplicate zone IDs in corrupted or imported layouts
  const uniqueZones: HabitatZone[] = [];
  const seenZoneIds = new Set<string>();
  const duplicateZoneIds: string[] = [];
  for (const z of layout.zones) {
    if (seenZoneIds.has(z.id)) {
      duplicateZoneIds.push(z.id);
      continue;
    }
    seenZoneIds.add(z.id);
    uniqueZones.push(z);
  }

  let safetyPenalty = 0;
  let spacePenalty = 0;
  let comfortPenalty = 0;
  let accessPenalty = 0;
  let funcPenalty = 0;

  let hasCriticalSafetyFailure = false;

  const addPenalty = (cat: RuleCategory, pts: number) => {
    switch (cat) {
      case 'Safety':
        safetyPenalty += pts;
        break;
      case 'Space Efficiency':
        spacePenalty += pts;
        break;
      case 'Crew Comfort':
        comfortPenalty += pts;
        break;
      case 'Accessibility':
        accessPenalty += pts;
        break;
      case 'Functional Arrangement':
        funcPenalty += pts;
        break;
    }
  };

  if (duplicateZoneIds.length > 0) {
    hasCriticalSafetyFailure = true;
    rawIssues.push({
      id: 'dup-zone-ids',
      severity: 'critical',
      category: 'Safety',
      ruleName: 'Duplicate Zone Identifier',
      affectedIds: Array.from(new Set(duplicateZoneIds)),
      measuredValue: `${duplicateZoneIds.length} duplicate entry`,
      limit: 'Unique zone IDs',
      reason: `Layout contains ${duplicateZoneIds.length} duplicate zone entry/entries sharing an existing ID.`,
      suggestedFix: 'Remove or re-save the layout to normalize duplicate zone entries.',
    });
    addPenalty('Safety', 10);
  }

  // 1. Dimension validity & Module containment (real cylinder geometry)
  let boundsOk = true;
  for (const z of uniqueZones) {
    const [dx, dy, dz] = z.dimensions;
    if (dx < 0.6 || dy < 0.6 || dz < 0.6 || dx > 12 || dy > 6 || dz > 6) {
      boundsOk = false;
      hasCriticalSafetyFailure = true;
      rawIssues.push({
        id: `dim-${z.id}`,
        severity: 'critical',
        category: 'Safety',
        ruleName: 'Invalid Zone Dimensions',
        affectedIds: [z.id],
        measuredValue: `${dx.toFixed(1)} × ${dy.toFixed(1)} × ${dz.toFixed(1)} m`,
        limit: '0.6 m – 6.0 m per axis',
        reason: `${z.name} has non-habitable or physically impossible dimensions.`,
        suggestedFix: `Resize ${z.name} to at least 1.0 m × 1.2 m × 1.0 m.`,
      });
      addPenalty('Safety', 12);
    }

    const mod = moduleMap.get(z.moduleId);
    if (!mod) {
      boundsOk = false;
      hasCriticalSafetyFailure = true;
      rawIssues.push({
        id: `orphan-${z.id}`,
        severity: 'critical',
        category: 'Safety',
        ruleName: 'Unassigned Zone Module',
        affectedIds: [z.id],
        measuredValue: 'No parent module',
        limit: 'Assigned inside valid module',
        reason: `${z.name} is floating outside any pressurized habitat module.`,
        suggestedFix: `Assign ${z.name} to an active cylinder or node module.`,
      });
      addPenalty('Safety', 15);
      continue;
    }

    const cylCheck = checkZoneWithinModuleCylinder(
      z,
      mod,
      HABITAT_RULES.hullWallThicknessM
    );
    if (!cylCheck.inside) {
      boundsOk = false;
      hasCriticalSafetyFailure = true;
      const violationMeters = Math.max(cylCheck.axialViolation, cylCheck.radialViolation);
      rawIssues.push({
        id: `bounds-${z.id}`,
        severity: 'critical',
        category: 'Safety',
        ruleName: 'Hull Pressure Shell Breach (Out of Bounds)',
        affectedIds: [z.id, mod.id],
        measuredValue:
          cylCheck.radialViolation > cylCheck.axialViolation
            ? `Corner r = ${cylCheck.maxCornerRadius.toFixed(2)} m`
            : `Axial overhang = ${cylCheck.axialViolation.toFixed(2)} m`,
        limit: `Inner hull r ≤ ${cylCheck.allowedRadius.toFixed(2)} m`,
        reason: `${z.name} protrudes ${violationMeters.toFixed(2)} m outside ${mod.name}'s cylindrical pressure shell.`,
        suggestedFix: `Nudge ${z.name} toward the module centerline or reduce its width/height to fit within radius ${cylCheck.allowedRadius.toFixed(2)} m.`,
      });
      addPenalty('Safety', 14);
    }
  }

  if (boundsOk && uniqueZones.length > 0) {
    rawIssues.push({
      id: 'pass-bounds',
      severity: 'pass',
      category: 'Safety',
      ruleName: 'Pressure Hull Envelope Check',
      affectedIds: [],
      measuredValue: `${uniqueZones.length} zones verified`,
      limit: 'Zero hull protrusions',
      reason: 'All zones sit cleanly inside cylindrical pressure hull boundaries.',
      suggestedFix: 'No action needed.',
    });
  }

  // 2. Pairwise Zone Overlaps (check each unordered pair strictly once)
  let overlapCount = 0;
  const checkedOverlapPairs = new Set<string>();
  for (let i = 0; i < uniqueZones.length; i++) {
    for (let j = i + 1; j < uniqueZones.length; j++) {
      const za = uniqueZones[i];
      const zb = uniqueZones[j];
      const pairKey = za.id < zb.id ? `${za.id}::${zb.id}` : `${zb.id}::${za.id}`;
      if (checkedOverlapPairs.has(pairKey)) continue;
      checkedOverlapPairs.add(pairKey);

      const ov = zonesOverlap(za, zb);
      if (ov.overlapping) {
        overlapCount++;
        hasCriticalSafetyFailure = true;
        rawIssues.push({
          id: `overlap-${pairKey}`,
          severity: 'critical',
          category: 'Safety',
          ruleName: 'Zone Spatial Overlap',
          affectedIds: [za.id, zb.id],
          measuredValue: `${ov.overlapVolume.toFixed(2)} m³ overlap`,
          limit: '0.00 m³ overlap',
          reason: `${za.name} and ${zb.name} physically intersect inside the module.`,
          suggestedFix: `Move ${za.name} or ${zb.name} along the module X-axis or to the opposite side (Z) of the corridor.`,
        });
        addPenalty('Safety', 12);
      }
    }
  }

  if (overlapCount === 0 && uniqueZones.length > 1) {
    rawIssues.push({
      id: 'pass-overlaps',
      severity: 'pass',
      category: 'Safety',
      ruleName: 'Collision-Free Placement',
      affectedIds: [],
      measuredValue: '0 overlaps',
      limit: '0 overlaps',
      reason: 'No functional zones intersect or collide in 3D space.',
      suggestedFix: 'No action needed.',
    });
  }

  // 3. Corridor & Hatch Blockage + BFS Exit Path Connectivity
  const exitPaths = computeExitPathsBFS(
    layout.modules,
    uniqueZones,
    layout.hatches,
    HABITAT_RULES.minCorridorWidthM
  );
  const exitCount = layout.hatches.filter((h) => h.isExit && !h.blocked).length;

  for (const z of uniqueZones) {
    const mod = moduleMap.get(z.moduleId);
    if (!mod) continue;
    const blockCheck = checkCorridorAndHatchBlockage(
      z,
      mod,
      layout.hatches,
      HABITAT_RULES.minCorridorWidthM
    );
    if (blockCheck.blocksCorridor) {
      hasCriticalSafetyFailure = true;
      rawIssues.push({
        id: `corridor-${z.id}`,
        severity: 'critical',
        category: 'Safety',
        ruleName: 'Translation Corridor Obstruction',
        affectedIds: [z.id, mod.id],
        measuredValue: 'Central aisle < 0.85 m',
        limit: `Clearance ≥ ${HABITAT_RULES.minCorridorWidthM} m`,
        reason: `${z.name} extends across the central translation aisle in ${mod.name}, obstructing crew passage and emergency egress.`,
        suggestedFix: `Offset ${z.name} away from Z = 0 toward the port or starboard hull rack bay.`,
      });
      addPenalty('Safety', 10);
    }
    if (blockCheck.blockedHatchIds.length > 0) {
      hasCriticalSafetyFailure = true;
      rawIssues.push({
        id: `hatchblock-${z.id}`,
        severity: 'critical',
        category: 'Safety',
        ruleName: 'Hatch / Egress Doorway Blocked',
        affectedIds: [z.id, ...blockCheck.blockedHatchIds],
        measuredValue: `${blockCheck.blockedHatchIds.length} hatch blocked`,
        limit: '0 hatches obstructed',
        reason: `${z.name} physically covers an inter-module or exit hatch opening.`,
        suggestedFix: `Shift ${z.name} at least 0.5 m clear of module end-cap and radial hatches.`,
      });
      addPenalty('Safety', 12);
    }
  }

  const unreachableZones = exitPaths.filter((ep) => !ep.reachable);
  if (unreachableZones.length > 0) {
    hasCriticalSafetyFailure = true;
    for (const uz of unreachableZones) {
      const z = uniqueZones.find((item) => item.id === uz.zoneId);
      rawIssues.push({
        id: `bfs-exit-${uz.zoneId}`,
        severity: 'critical',
        category: 'Safety',
        ruleName: 'Disconnected Zone (No BFS Exit Path)',
        affectedIds: [uz.zoneId],
        measuredValue: '0 reachable exits',
        limit: '≥ 1 unobstructed exit path',
        reason: `${z?.name || uz.zoneId} cannot reach any green emergency exit hatch via open hatches and corridors.`,
        suggestedFix: `Clear blocked corridors/hatches or add an unblocked exit hatch to the disconnected module.`,
      });
      addPenalty('Safety', 15);
    }
  } else if (uniqueZones.length > 0) {
    rawIssues.push({
      id: 'pass-bfs',
      severity: 'pass',
      category: 'Safety',
      ruleName: 'BFS Emergency Exit Connectivity',
      affectedIds: [],
      measuredValue: `${uniqueZones.length}/${uniqueZones.length} zones connected`,
      limit: '100% reachability',
      reason: 'Every crew zone has a verified unobstructed graph path to an active exit hatch.',
      suggestedFix: 'No action needed.',
    });
  }

  if (exitCount < 2 && layout.modules.length > 1) {
    rawIssues.push({
      id: 'warn-dual-exit',
      severity: 'warning',
      category: 'Safety',
      ruleName: 'Single-Point Egress Warning',
      affectedIds: layout.hatches.filter((h) => h.isExit).map((h) => h.id),
      measuredValue: `${exitCount} active exit`,
      limit: '≥ 2 redundant exits for multi-module stations',
      reason: 'Multi-module stations benefit from dual opposite-end emergency exits in case one module must be isolated.',
      suggestedFix: 'Add a secondary exit hatch on an opposite docking port or end bulkhead.',
    });
    addPenalty('Safety', 5);
  }

  // 4. Neighbor & Acoustic Adjacency Checks (check each unordered pair once per rule)
  let acousticIssues = 0;
  const checkedConflictPairs = new Set<string>();
  for (let i = 0; i < uniqueZones.length; i++) {
    for (let j = i + 1; j < uniqueZones.length; j++) {
      const za = uniqueZones[i];
      const zb = uniqueZones[j];
      const pairKey = za.id < zb.id ? `${za.id}::${zb.id}` : `${zb.id}::${za.id}`;

      for (const conflict of HABITAT_RULES.adjacencyConflicts) {
        const matches =
          (za.type === conflict.zoneA && zb.type === conflict.zoneB) ||
          (za.type === conflict.zoneB && zb.type === conflict.zoneA);
        if (!matches) continue;

        const rulePairKey = `${conflict.ruleName}::${pairKey}`;
        if (checkedConflictPairs.has(rulePairKey)) continue;
        checkedConflictPairs.add(rulePairKey);

        const centerDist = distance3D(za.position, zb.position);
        const surfDist = zoneSurfaceDistance(za, zb);
        // Same-module tight proximity or close cross-hatch proximity
        const effectiveDist =
          za.moduleId === zb.moduleId ? Math.min(centerDist, surfDist + 1.4) : centerDist;

        if (effectiveDist < conflict.minDistanceM) {
          if (conflict.zoneA === 'sleep' || conflict.zoneB === 'sleep') {
            acousticIssues++;
          }
          const cat = conflict.category as RuleCategory;
          if (conflict.severity === 'critical' && cat === 'Safety') {
            hasCriticalSafetyFailure = true;
          }

          const ncInfo =
            za.type === 'sleep' || zb.type === 'sleep'
              ? ` (${ZONE_META[za.type].ncLabel} adjacent to ${ZONE_META[zb.type].ncLabel})`
              : '';

          rawIssues.push({
            id: `adj-${conflict.zoneA}-${conflict.zoneB}-${pairKey}`,
            severity: conflict.severity as 'critical' | 'warning',
            category: cat,
            ruleName: conflict.ruleName,
            affectedIds: [za.id, zb.id],
            measuredValue: `${effectiveDist.toFixed(2)} m${ncInfo}`,
            limit: `≥ ${conflict.minDistanceM.toFixed(1)} m separation`,
            reason: conflict.reason,
            suggestedFix: conflict.suggestedFix,
          });

          if (conflict.severity === 'critical') {
            addPenalty(cat, cat === 'Safety' ? 14 : 13);
            addPenalty('Functional Arrangement', 4);
          } else {
            addPenalty(cat, 5);
          }
        }
      }
    }
  }

  if (acousticIssues === 0 && uniqueZones.some((z) => z.type === 'sleep')) {
    rawIssues.push({
      id: 'pass-acoustics',
      severity: 'pass',
      category: 'Crew Comfort',
      ruleName: 'Sleep Acoustic Separation (NC-30 vs NC-50/60)',
      affectedIds: [],
      measuredValue: 'All loud zones isolated',
      limit: 'Sleep ≥ 3.2 m from Exercise, ≥ 2.2 m from Work',
      reason: 'Preliminary adjacency check confirms Sleep quarters are buffered from loud operational zones.',
      suggestedFix: 'No action needed.',
    });
  }

  // 5. Volume Budget & 25 m^3/crew NHV Check
  const totalHullVolume = layout.modules.reduce((acc, m) => acc + getModuleHullVolume(m), 0);
  const netHabitableVolume = totalHullVolume * 0.72; // 28% pressure shell, racks, ECLSS ducts
  let usedZoneVolume = 0;
  let sharedVolumeSavings = 0;

  for (const z of uniqueZones) {
    const rawVol = z.dimensions[0] * z.dimensions[1] * z.dimensions[2];
    const discount = getSharingDiscount(z, uniqueZones);
    usedZoneVolume += rawVol;
    sharedVolumeSavings += rawVol * discount;
  }

  const corridorVolume = Math.max(0, netHabitableVolume - (usedZoneVolume - sharedVolumeSavings));
  const volumePerCrew = netHabitableVolume / Math.max(1, mission.crewSize);
  const targetVolumePerCrew = computeAdaptedTargetPerCrew(mission);
  const utilizationRatio = netHabitableVolume > 0 ? usedZoneVolume / netHabitableVolume : 0;

  const volumeStats: VolumeStats = {
    totalHullVolume: Number(totalHullVolume.toFixed(1)),
    netHabitableVolume: Number(netHabitableVolume.toFixed(1)),
    usedZoneVolume: Number(usedZoneVolume.toFixed(1)),
    volumePerCrew: Number(volumePerCrew.toFixed(1)),
    targetVolumePerCrew,
    corridorVolume: Number(corridorVolume.toFixed(1)),
    utilizationRatio: Number(utilizationRatio.toFixed(2)),
    sharedVolumeSavings: Number(sharedVolumeSavings.toFixed(1)),
  };

  if (volumePerCrew < targetVolumePerCrew * 0.78) {
    rawIssues.push({
      id: 'vol-nhv-crit',
      severity: 'critical',
      category: 'Space Efficiency',
      ruleName: 'Net Habitable Volume Below Threshold',
      affectedIds: layout.modules.map((m) => m.id),
      measuredValue: `${volumePerCrew.toFixed(1)} m³/crew`,
      limit: `Target ${targetVolumePerCrew.toFixed(1)} m³/crew (adapted from 25 m³ NASA Mars DRM)`,
      reason: `Available net habitable volume is ${(targetVolumePerCrew - volumePerCrew).toFixed(1)} m³/crew short of the mission target.`,
      suggestedFix: 'Add an extra habitation cylinder, increase module length/radius, or share compatible functions (e.g., Food + Work).',
    });
    addPenalty('Space Efficiency', 11);
    addPenalty('Crew Comfort', 4);
  } else if (volumePerCrew < targetVolumePerCrew) {
    rawIssues.push({
      id: 'vol-nhv-warn',
      severity: 'warning',
      category: 'Space Efficiency',
      ruleName: 'Tight Net Habitable Volume Margin',
      affectedIds: layout.modules.map((m) => m.id),
      measuredValue: `${volumePerCrew.toFixed(1)} m³/crew`,
      limit: `Target ${targetVolumePerCrew.toFixed(1)} m³/crew`,
      reason: 'Habitable volume meets minimum survival clearance but is below the recommended multi-month comfort target.',
      suggestedFix: 'Enable compatible function sharing (saving up to 24% functional volume) or expand module length by 1.0–1.5 m.',
    });
    addPenalty('Space Efficiency', 5);
  } else {
    rawIssues.push({
      id: 'pass-nhv',
      severity: 'pass',
      category: 'Space Efficiency',
      ruleName: 'Net Habitable Volume Target Met',
      affectedIds: [],
      measuredValue: `${volumePerCrew.toFixed(1)} m³/crew`,
      limit: `≥ ${targetVolumePerCrew.toFixed(1)} m³/crew`,
      reason: 'Habitable volume per crew member satisfies the mission-adapted NHV baseline.',
      suggestedFix: 'No action needed.',
    });
  }

  // Per-zone volume check against required zones
  for (const reqType of mission.requiredZones) {
    const matchingZones = uniqueZones.filter((z) => z.type === reqType);
    if (matchingZones.length === 0) {
      hasCriticalSafetyFailure = true;
      rawIssues.push({
        id: `missing-zone-${reqType}`,
        severity: 'critical',
        category: 'Accessibility',
        ruleName: `Missing Required Facility: ${ZONE_META[reqType].shortLabel}`,
        affectedIds: [],
        measuredValue: '0 zones',
        limit: '≥ 1 zone required by mission',
        reason: `Mission requires ${ZONE_META[reqType].label}, which is missing from the current layout.`,
        suggestedFix: `Drag or add ${ZONE_META[reqType].label} from the left library into an available module bay.`,
      });
      addPenalty('Accessibility', 5);
      addPenalty('Functional Arrangement', 4);
      continue;
    }

    const combinedVol = matchingZones.reduce((acc, z) => {
      const raw = z.dimensions[0] * z.dimensions[1] * z.dimensions[2];
      const discount = getSharingDiscount(z, uniqueZones);
      return acc + raw * (1 + discount);
    }, 0);
    const reqVol = computeRequiredZoneVolume(reqType, mission);

    if (combinedVol < reqVol * 0.72) {
      rawIssues.push({
        id: `zone-vol-${reqType}`,
        severity: 'warning',
        category: 'Space Efficiency',
        ruleName: `${ZONE_META[reqType].shortLabel} Volume Undersized`,
        affectedIds: matchingZones.map((z) => z.id),
        measuredValue: `${combinedVol.toFixed(1)} m³`,
        limit: `≥ ${reqVol.toFixed(1)} m³ for ${mission.crewSize} crew`,
        reason: `${ZONE_META[reqType].label} volume is below the crew-scaled functional allocation.`,
        suggestedFix: `Increase ${ZONE_META[reqType].shortLabel} dimensions in the Properties panel.`,
      });
      addPenalty('Space Efficiency', 3);
    }
  }

  // 6. Accessibility: Medical proximity to Central Node / Exit & Crew reachability
  const medicalZones = uniqueZones.filter((z) => z.type === 'medical');
  const exitHatches = layout.hatches.filter((h) => h.isExit && !h.blocked);
  if (medicalZones.length > 0 && exitHatches.length > 0) {
    const med = medicalZones[0];
    const minDistToExit = Math.min(
      ...exitHatches.map((h) => distance3D(med.position, h.position))
    );
    if (minDistToExit > 8.5) {
      rawIssues.push({
        id: `med-access-${med.id}`,
        severity: 'warning',
        category: 'Accessibility',
        ruleName: 'Medical Bay Far From Emergency Exit',
        affectedIds: [med.id],
        measuredValue: `${minDistToExit.toFixed(1)} m to nearest exit`,
        limit: '≤ 8.5 m rapid evacuation reach',
        reason: 'Medical stabilization bay should be close to a primary docking/evacuation hatch for rapid patient transfer.',
        suggestedFix: 'Move Medical closer to the central node or primary docking exit hatch.',
      });
      addPenalty('Accessibility', 4);
    } else {
      rawIssues.push({
        id: 'pass-med-access',
        severity: 'pass',
        category: 'Accessibility',
        ruleName: 'Medical Egress Proximity',
        affectedIds: [med.id],
        measuredValue: `${minDistToExit.toFixed(1)} m to exit`,
        limit: '≤ 8.5 m',
        reason: 'Medical Bay has direct, short-distance access to an active evacuation hatch.',
        suggestedFix: 'No action needed.',
      });
    }
  }

  // 7. Life support & Functional flow check
  const hasLifeSupport = layout.modules.some((m) => m.shape === 'life_support');
  if (layout.modules.length > 1 && !hasLifeSupport) {
    rawIssues.push({
      id: 'warn-eclss',
      severity: 'warning',
      category: 'Functional Arrangement',
      ruleName: 'Dedicated ECLSS Module Absent',
      affectedIds: [],
      measuredValue: '0 life-support units',
      limit: '1 ECLSS unit recommended',
      reason: 'Multi-module stations benefit from an isolated Life-Support (ECLSS) unit for CO₂ scrubbing and water recovery.',
      suggestedFix: 'Include a Life-Support module linked to the central node.',
    });
    addPenalty('Functional Arrangement', 2);
  }

  // Compute Category Scores
  const categoryScores: CategoryScores = {
    safety: Math.max(0, Math.round(HABITAT_RULES.scoreWeights.safety - safetyPenalty)),
    spaceEfficiency: Math.max(
      0,
      Math.round(HABITAT_RULES.scoreWeights.spaceEfficiency - spacePenalty)
    ),
    crewComfort: Math.max(
      0,
      Math.round(HABITAT_RULES.scoreWeights.crewComfort - comfortPenalty)
    ),
    accessibility: Math.max(
      0,
      Math.round(HABITAT_RULES.scoreWeights.accessibility - accessPenalty)
    ),
    functionalArrangement: Math.max(
      0,
      Math.round(HABITAT_RULES.scoreWeights.functionalArrangement - funcPenalty)
    ),
  };

  const uncappedScore =
    categoryScores.safety +
    categoryScores.spaceEfficiency +
    categoryScores.crewComfort +
    categoryScores.accessibility +
    categoryScores.functionalArrangement;

  const totalScore = hasCriticalSafetyFailure
    ? Math.min(HABITAT_RULES.criticalSafetyCap, uncappedScore)
    : uncappedScore;

  const issues: ValidationIssue[] = rawIssues.map((item) => ({
    ...item,
    source: getRuleSource(item.ruleName),
  }));

  const criticalCount = issues.filter((i) => i.severity === 'critical').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const passedCount = issues.filter((i) => i.severity === 'pass').length;

  return {
    totalScore,
    uncappedScore,
    cappedByCriticalSafety: hasCriticalSafetyFailure,
    categoryScores,
    issues,
    criticalCount,
    warningCount,
    passedCount,
    volumeStats,
    exitPaths,
    rulesDisclaimer: HABITAT_RULES.disclaimer,
  };
}
