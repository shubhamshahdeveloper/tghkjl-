import type {
  HabitatLayout,
  HabitatModule,
  HabitatZone,
  OptimizationCandidate,
  Vec3,
} from '../types/habitat';
import { checkZoneWithinModuleCylinder, zonesOverlap } from './geometry';
import { HABITAT_RULES, validateHabitatLayout } from './rulesEngine';

function cloneLayout(layout: HabitatLayout): HabitatLayout {
  return JSON.parse(JSON.stringify(layout)) as HabitatLayout;
}

function fitZoneInsideModule(zone: HabitatZone, mod: HabitatModule): HabitatZone {
  const updated = { ...zone, dimensions: [...zone.dimensions] as Vec3 };
  const wall = HABITAT_RULES.hullWallThicknessM;
  const maxHalfX = Math.max(0.5, mod.length / 2 - wall - 0.05);
  const maxR = Math.max(0.6, mod.radius - wall - 0.05);

  if (updated.dimensions[0] > maxHalfX * 2) {
    updated.dimensions[0] = Number((maxHalfX * 2).toFixed(2));
  }
  const maxSide = maxR * 1.15;
  if (updated.dimensions[1] > maxSide) {
    updated.dimensions[1] = Number(maxSide.toFixed(2));
  }
  if (updated.dimensions[2] > maxSide * 0.7) {
    updated.dimensions[2] = Number((maxSide * 0.7).toFixed(2));
  }
  updated.volume = Number(
    (updated.dimensions[0] * updated.dimensions[1] * updated.dimensions[2]).toFixed(2)
  );
  return updated;
}

function generateFreeSlotPositions(layout: HabitatLayout): { moduleId: string; pos: Vec3; rotY: number }[] {
  const slots: { moduleId: string; pos: Vec3; rotY: number }[] = [];
  for (const mod of layout.modules) {
    if (mod.shape === 'docking_port' || mod.shape === 'life_support') continue;
    const yaw = mod.rotation[1] || 0;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const xSteps =
      mod.shape === 'node'
        ? [-0.9, 0.9]
        : [-mod.length * 0.3, 0, mod.length * 0.3];
    const zSteps =
      mod.shape === 'node' ? [-1.05, 1.05] : [-mod.radius * 0.56, mod.radius * 0.56];

    for (const lx of xSteps) {
      for (const lz of zSteps) {
        const wx = Number((mod.position[0] + lx * cos - lz * sin).toFixed(2));
        const wz = Number((mod.position[2] + lx * sin + lz * cos).toFixed(2));
        slots.push({
          moduleId: mod.id,
          pos: [wx, mod.position[1], wz],
          rotY: yaw,
        });
      }
    }
  }
  return slots;
}

function isCandidateGeometricallyClean(layout: HabitatLayout): boolean {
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

/**
 * Deterministic greedy optimizer:
 * 1. Evaluates pairwise swaps between existing zones
 * 2. Evaluates relocating problematic/conflicting zones into unoccupied module bay slots
 * 3. Evaluates fixing corridor/hull breaches by snapping zones back inside module bays
 * Rejects any invalid candidate and returns the top 3 improvements with exact score gain.
 */
export function optimizeHabitatLayout(layout: HabitatLayout): OptimizationCandidate[] {
  const baseValidation = validateHabitatLayout(layout);
  const baseScore = baseValidation.totalScore;
  const modMap = new Map(layout.modules.map((m) => [m.id, m]));

  const candidates: OptimizationCandidate[] = [];
  const seenSignatures = new Set<string>();

  const tryCandidate = (
    proposed: HabitatLayout,
    title: string,
    reason: string,
    changedZoneIds: string[]
  ) => {
    if (!isCandidateGeometricallyClean(proposed)) return;
    const validation = validateHabitatLayout(proposed);
    const gain = validation.totalScore - baseScore;
    if (gain <= 0) return;

    const sig = proposed.zones
      .map((z) => `${z.id}:${z.moduleId}:${z.position.map((n) => n.toFixed(1)).join(',')}`)
      .sort()
      .join('|');
    if (seenSignatures.has(sig)) return;
    seenSignatures.add(sig);

    candidates.push({
      id: `opt-${candidates.length + 1}`,
      rank: 0,
      title,
      reason,
      scoreGain: gain,
      newScore: validation.totalScore,
      previousScore: baseScore,
      changedZoneIds,
      proposedLayout: {
        ...proposed,
        updatedAt: new Date().toISOString(),
      },
      validation,
    });
  };

  // Strategy A: Pairwise Zone Swaps
  for (let i = 0; i < layout.zones.length; i++) {
    for (let j = i + 1; j < layout.zones.length; j++) {
      const candidate = cloneLayout(layout);
      const za = candidate.zones[i];
      const zb = candidate.zones[j];

      const tempMod = za.moduleId;
      const tempPos: Vec3 = [...za.position];
      const tempRot: Vec3 = [...za.rotation];

      za.moduleId = zb.moduleId;
      za.position = [...zb.position];
      za.rotation = [...zb.rotation];

      zb.moduleId = tempMod;
      zb.position = tempPos;
      zb.rotation = tempRot;

      const modA = modMap.get(za.moduleId);
      const modB = modMap.get(zb.moduleId);
      if (modA) candidate.zones[i] = fitZoneInsideModule(za, modA);
      if (modB) candidate.zones[j] = fitZoneInsideModule(zb, modB);

      const newVal = validateHabitatLayout(candidate);
      const resolvedIssues = baseValidation.issues.filter(
        (bi) =>
          bi.severity !== 'pass' &&
          !newVal.issues.some((ni) => ni.ruleName === bi.ruleName && ni.severity === bi.severity)
      );

      const reason =
        resolvedIssues.length > 0
          ? `Resolves ${resolvedIssues.map((r) => r.ruleName).join(' & ')} by separating conflicting zones.`
          : `Improves functional adjacency and acoustic isolation between ${za.name} and ${zb.name}.`;

      tryCandidate(
        candidate,
        `Swap ${za.name.split(' ')[0]} & ${zb.name.split(' ')[0]}`,
        reason,
        [za.id, zb.id]
      );
    }
  }

  // Strategy B: Move each zone (especially those referenced in issues) to any unoccupied bay slot
  const freeSlots = generateFreeSlotPositions(layout);
  const issueZoneIds = new Set(
    baseValidation.issues
      .filter((i) => i.severity !== 'pass')
      .flatMap((i) => i.affectedIds)
  );

  for (let zi = 0; zi < layout.zones.length; zi++) {
    const zOrig = layout.zones[zi];
    for (const slot of freeSlots) {
      const mod = modMap.get(slot.moduleId);
      if (!mod) continue;
      const candidate = cloneLayout(layout);
      const target = candidate.zones[zi];
      target.moduleId = slot.moduleId;
      target.position = [...slot.pos];
      target.rotation = [0, slot.rotY, 0];
      candidate.zones[zi] = fitZoneInsideModule(target, mod);

      const newVal = validateHabitatLayout(candidate);
      const resolvedCount =
        baseValidation.criticalCount +
        baseValidation.warningCount -
        (newVal.criticalCount + newVal.warningCount);

      const reason =
        resolvedCount > 0
          ? `Relocating ${zOrig.name} into ${mod.name} clears ${resolvedCount} layout issue(s) and opens safe clearance.`
          : `Relocating ${zOrig.name} into ${mod.name} improves zone separation and egress access.`;

      tryCandidate(
        candidate,
        `Move ${zOrig.name.split(' ')[0]} to ${mod.name.split(' ')[0]} Bay`,
        reason,
        [zOrig.id]
      );
    }
  }

  // Strategy C: If there are still multiple issues (e.g. user moved multiple zones),
  // perform a 2-step greedy pass starting from the best single move
  if (candidates.length > 0 && issueZoneIds.size >= 2) {
    const bestFirst = [...candidates].sort((a, b) => b.scoreGain - a.scoreGain)[0];
    const secondBase = bestFirst.proposedLayout;
    for (let i = 0; i < secondBase.zones.length; i++) {
      for (let j = i + 1; j < secondBase.zones.length; j++) {
        const candidate = cloneLayout(secondBase);
        const za = candidate.zones[i];
        const zb = candidate.zones[j];
        const tempMod = za.moduleId;
        const tempPos: Vec3 = [...za.position];
        const tempRot: Vec3 = [...za.rotation];
        za.moduleId = zb.moduleId;
        za.position = [...zb.position];
        za.rotation = [...zb.rotation];
        zb.moduleId = tempMod;
        zb.position = tempPos;
        zb.rotation = tempRot;

        tryCandidate(
          candidate,
          `${bestFirst.title} + Swap ${za.name.split(' ')[0]} & ${zb.name.split(' ')[0]}`,
          `Two-step layout refinement resolving compound adjacency and corridor conflicts.`,
          Array.from(new Set([...bestFirst.changedZoneIds, za.id, zb.id]))
        );
      }
    }
  }

  // Sort by highest scoreGain, then fewer warnings, return top 3
  candidates.sort((a, b) => {
    if (b.scoreGain !== a.scoreGain) return b.scoreGain - a.scoreGain;
    return a.validation.warningCount - b.validation.warningCount;
  });

  return candidates.slice(0, 3).map((c, idx) => ({
    ...c,
    rank: idx + 1,
    title: `${c.title}: +${c.scoreGain} points`,
  }));
}
