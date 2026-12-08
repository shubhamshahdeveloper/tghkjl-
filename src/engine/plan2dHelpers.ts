import { generateLayoutVariant } from './generator';
import {
  checkCorridorAndHatchBlockage,
  checkZoneWithinModuleCylinder,
  distance3D,
  getZoneWorldAABB,
  worldToModuleLocal,
  zonesOverlap,
} from './geometry';
import { HABITAT_RULES, ZONE_META } from './rulesEngine';
import type {
  HabitatLayout,
  HabitatModule,
  HabitatZone,
  MissionConfig,
  ValidationResult,
  Vec3,
} from '../types/habitat';

export interface Zone2DValidationResult {
  valid: boolean;
  reason: string;
  moduleId: string;
  overlappingZoneIds: string[];
}

export interface AlignmentGuide2D {
  axis: 'x' | 'z';
  coord: number;
  from: number;
  to: number;
  kind: 'wall' | 'corridor' | 'align';
}

export interface Plan2DConflict {
  id: string;
  severity: 'critical' | 'warning';
  ruleName: string;
  from: [number, number];
  to: [number, number];
  label: string;
}

export interface StarterTemplateMeta {
  id: 'balanced_outpost' | 'quiet_research' | 'compact_sortie' | 'dual_egress_hub';
  name: string;
  summary: string;
  crewSize: number;
  missionDays: number;
  habitatShape: MissionConfig['habitatShape'];
}

export const STARTER_TEMPLATES: StarterTemplateMeta[] = [
  {
    id: 'balanced_outpost',
    name: 'Balanced Orbital Outpost',
    summary: '4 crew · 180 days · Modular station with full facilities and wide acoustic buffer.',
    crewSize: 4,
    missionDays: 180,
    habitatShape: 'modular_station',
  },
  {
    id: 'quiet_research',
    name: 'Quiet Acoustic Lab',
    summary: '4 crew · 365 days · Long-duration layout separating NC-30 sleep from loud Exercise/Work.',
    crewSize: 4,
    missionDays: 365,
    habitatShape: 'modular_station',
  },
  {
    id: 'compact_sortie',
    name: 'Compact Single Cylinder',
    summary: '2 crew · 21 days · Single pressurized vessel utilizing Food + Work functional sharing.',
    crewSize: 2,
    missionDays: 21,
    habitatShape: 'single_cylinder',
  },
  {
    id: 'dual_egress_hub',
    name: 'Dual-Egress Safety Station',
    summary: '6 crew · 120 days · Redundant EVA exits with Medical docked directly at the hub.',
    crewSize: 6,
    missionDays: 120,
    habitatShape: 'modular_station',
  },
];

export function buildStarterTemplateLayout(templateId: StarterTemplateMeta['id']): HabitatLayout {
  if (templateId === 'compact_sortie') {
    const mission: MissionConfig = {
      id: 'tpl-compact-sortie',
      name: 'Compact Sortie Vessel',
      crewSize: 2,
      missionDays: 21,
      habitatShape: 'single_cylinder',
      moduleLength: 9.8,
      moduleRadius: 2.32,
      moduleCount: 1,
      requiredZones: ['sleep', 'hygiene', 'food', 'exercise', 'work', 'medical', 'storage'],
      notes: 'Compact single-cylinder short-duration mission.',
    };
    const l = generateLayoutVariant(mission, 'space_efficient');
    return { ...l, id: `layout-${Date.now().toString(36)}`, name: 'Compact Sortie Vessel', strategy: 'custom' };
  }
  if (templateId === 'quiet_research') {
    const mission: MissionConfig = {
      id: 'tpl-quiet-research',
      name: 'Quiet Acoustic Research Outpost',
      crewSize: 4,
      missionDays: 365,
      habitatShape: 'modular_station',
      moduleLength: 9.2,
      moduleRadius: 2.36,
      moduleCount: 3,
      requiredZones: ['sleep', 'hygiene', 'food', 'exercise', 'work', 'medical', 'storage'],
      notes: 'Long-duration habitat emphasizing acoustic quietness around crew sleep.',
    };
    const l = generateLayoutVariant(mission, 'crew_comfort');
    return { ...l, id: `layout-${Date.now().toString(36)}`, name: 'Quiet Acoustic Lab', strategy: 'custom' };
  }
  if (templateId === 'dual_egress_hub') {
    const mission: MissionConfig = {
      id: 'tpl-dual-egress',
      name: 'Dual-Egress Safety Station',
      crewSize: 6,
      missionDays: 120,
      habitatShape: 'modular_station',
      moduleLength: 9.6,
      moduleRadius: 2.38,
      moduleCount: 3,
      requiredZones: ['sleep', 'hygiene', 'food', 'exercise', 'work', 'medical', 'storage'],
      notes: 'High-safety station with Medical near hub and redundant exits.',
    };
    const l = generateLayoutVariant(mission, 'safety_focused');
    return { ...l, id: `layout-${Date.now().toString(36)}`, name: 'Dual-Egress Safety Station', strategy: 'custom' };
  }
  const mission: MissionConfig = {
    id: 'tpl-balanced',
    name: 'Orbital Research Outpost Alpha',
    crewSize: 4,
    missionDays: 180,
    habitatShape: 'modular_station',
    moduleLength: 8.2,
    moduleRadius: 2.18,
    moduleCount: 3,
    requiredZones: ['sleep', 'hygiene', 'food', 'exercise', 'work', 'medical', 'storage'],
    notes: 'Balanced 4-crew 180-day orbital habitat baseline.',
  };
  const l = generateLayoutVariant(mission, 'crew_comfort');
  return { ...l, id: `layout-${Date.now().toString(36)}`, name: 'Balanced Orbital Outpost', strategy: 'custom' };
}

/**
 * Picks the best habitable module containing or nearest to (wx, wz).
 */
export function findTargetModuleFor2DPoint(
  modules: HabitatModule[],
  wx: number,
  wz: number,
  fallbackId?: string
): HabitatModule | null {
  let insideBest: HabitatModule | null = null;
  let insideDist = Infinity;
  let nearest: HabitatModule | null = null;
  let nearestDist = Infinity;

  for (const mod of modules) {
    if (mod.shape === 'docking_port' || mod.shape === 'life_support') continue;
    const local = worldToModuleLocal([wx, mod.position[1], wz], mod);
    const halfLen = mod.length / 2;
    const halfW = mod.shape === 'node' ? mod.length / 2 : mod.radius;
    const d = Math.hypot(wx - mod.position[0], wz - mod.position[2]);

    if (Math.abs(local[0]) <= halfLen + 0.15 && Math.abs(local[2]) <= halfW + 0.15) {
      if (d < insideDist) {
        insideDist = d;
        insideBest = mod;
      }
    }
    if (d < nearestDist) {
      nearestDist = d;
      nearest = mod;
    }
  }

  if (insideBest) return insideBest;
  if (fallbackId) {
    const fb = modules.find((m) => m.id === fallbackId);
    if (fb && fb.shape !== 'docking_port' && fb.shape !== 'life_support') {
      return fb;
    }
  }
  return nearest;
}

/**
 * Validates a zone at a candidate 2D position/dimensions/rotation in real time,
 * returning green/red validity plus a clear reason and overlapping zone IDs.
 */
export function validateZoneCandidate2D(
  zone: HabitatZone,
  candidatePos: Vec3,
  candidateDims: Vec3,
  candidateRotY: number,
  layout: HabitatLayout,
  excludeIds: string[] = []
): Zone2DValidationResult {
  const targetMod = findTargetModuleFor2DPoint(layout.modules, candidatePos[0], candidatePos[2], zone.moduleId);
  if (!targetMod) {
    return {
      valid: false,
      reason: 'Outside habitable modules',
      moduleId: zone.moduleId,
      overlappingZoneIds: [],
    };
  }

  const probe: HabitatZone = {
    ...zone,
    moduleId: targetMod.id,
    position: candidatePos,
    dimensions: candidateDims,
    rotation: [0, candidateRotY, 0],
  };

  const cyl = checkZoneWithinModuleCylinder(probe, targetMod, HABITAT_RULES.hullWallThicknessM);
  if (!cyl.inside) {
    return {
      valid: false,
      reason:
        cyl.radialViolation > cyl.axialViolation
          ? `Outside ${targetMod.name} hull wall`
          : `Extends past ${targetMod.name} bulkhead`,
      moduleId: targetMod.id,
      overlappingZoneIds: [],
    };
  }

  const blk = checkCorridorAndHatchBlockage(
    probe,
    targetMod,
    layout.hatches,
    HABITAT_RULES.minCorridorWidthM
  );
  if (blk.blocksCorridor) {
    return {
      valid: false,
      reason: `Blocks ${HABITAT_RULES.minCorridorWidthM} m central corridor`,
      moduleId: targetMod.id,
      overlappingZoneIds: [],
    };
  }
  if (blk.blockedHatchIds.length > 0) {
    return {
      valid: false,
      reason: 'Blocks hatch doorway clearance',
      moduleId: targetMod.id,
      overlappingZoneIds: [],
    };
  }

  const ignore = new Set([zone.id, ...excludeIds]);
  const overlappingZoneIds: string[] = [];
  let firstOverlapName = '';

  for (const other of layout.zones) {
    if (ignore.has(other.id)) continue;
    if (zonesOverlap(probe, other).overlapping) {
      overlappingZoneIds.push(other.id);
      if (!firstOverlapName) firstOverlapName = other.name;
    }
  }

  if (overlappingZoneIds.length > 0) {
    return {
      valid: false,
      reason: `Overlaps ${firstOverlapName}`,
      moduleId: targetMod.id,
      overlappingZoneIds,
    };
  }

  return {
    valid: true,
    reason: 'Valid placement',
    moduleId: targetMod.id,
    overlappingZoneIds: [],
  };
}

/**
 * Snaps a candidate 2D center position to grid, module inner hull walls, corridor edges,
 * and neighboring zone edges/centers, producing live visual alignment guides.
 */
export function snapZonePosition2D(
  rawX: number,
  rawZ: number,
  dims: Vec3,
  rotY: number,
  layout: HabitatLayout,
  opts: {
    snapEnabled: boolean;
    gridStep?: number;
    excludeIds?: string[];
  }
): {
  x: number;
  z: number;
  guides: AlignmentGuide2D[];
} {
  const cos = Math.abs(Math.cos(rotY));
  const sin = Math.abs(Math.sin(rotY));
  const effHx = (dims[0] / 2) * cos + (dims[2] / 2) * sin;
  const effHz = (dims[0] / 2) * sin + (dims[2] / 2) * cos;

  const gridStep = opts.gridStep ?? 0.25;
  let x = opts.snapEnabled ? Math.round(rawX / gridStep) * gridStep : rawX;
  let z = opts.snapEnabled ? Math.round(rawZ / gridStep) * gridStep : rawZ;

  const guides: AlignmentGuide2D[] = [];
  if (!opts.snapEnabled) {
    return { x: Number(x.toFixed(2)), z: Number(z.toFixed(2)), guides };
  }

  const threshold = 0.22;
  let bestDx = threshold;
  let snappedX = x;
  let guideX: AlignmentGuide2D | null = null;

  let bestDz = threshold;
  let snappedZ = z;
  let guideZ: AlignmentGuide2D | null = null;

  const mod = findTargetModuleFor2DPoint(layout.modules, rawX, rawZ);
  if (mod && Math.abs(mod.rotation[1] || 0) < 0.05) {
    const wall = HABITAT_RULES.hullWallThicknessM;
    const minXWall = mod.position[0] - mod.length / 2 + wall;
    const maxXWall = mod.position[0] + mod.length / 2 - wall;

    // Snap outer X edges flush to bulkheads
    const xLeftTarget = minXWall + effHx;
    const dLeft = Math.abs(rawX - xLeftTarget);
    if (dLeft < bestDx) {
      bestDx = dLeft;
      snappedX = xLeftTarget;
      guideX = {
        axis: 'x',
        coord: minXWall,
        from: mod.position[2] - mod.radius,
        to: mod.position[2] + mod.radius,
        kind: 'wall',
      };
    }
    const xRightTarget = maxXWall - effHx;
    const dRight = Math.abs(rawX - xRightTarget);
    if (dRight < bestDx) {
      bestDx = dRight;
      snappedX = xRightTarget;
      guideX = {
        axis: 'x',
        coord: maxXWall,
        from: mod.position[2] - mod.radius,
        to: mod.position[2] + mod.radius,
        kind: 'wall',
      };
    }

    // Snap Z to inner hull walls (inscribed at zone height) & corridor edges
    const halfH = dims[1] / 2;
    const allowedR = Math.max(0.2, mod.radius - wall);
    const maxZCircle =
      mod.shape === 'node'
        ? mod.length / 2 - wall
        : Math.sqrt(Math.max(0.04, allowedR * allowedR - halfH * halfH));

    const zTopWall = mod.position[2] - maxZCircle + effHz;
    const dTop = Math.abs(rawZ - zTopWall);
    if (dTop < bestDz) {
      bestDz = dTop;
      snappedZ = zTopWall;
      guideZ = {
        axis: 'z',
        coord: mod.position[2] - maxZCircle,
        from: mod.position[0] - mod.length / 2,
        to: mod.position[0] + mod.length / 2,
        kind: 'wall',
      };
    }

    const zBotWall = mod.position[2] + maxZCircle - effHz;
    const dBot = Math.abs(rawZ - zBotWall);
    if (dBot < bestDz) {
      bestDz = dBot;
      snappedZ = zBotWall;
      guideZ = {
        axis: 'z',
        coord: mod.position[2] + maxZCircle,
        from: mod.position[0] - mod.length / 2,
        to: mod.position[0] + mod.length / 2,
        kind: 'wall',
      };
    }

    if (mod.shape === 'cylinder') {
      const corridorHalf = (HABITAT_RULES.minCorridorWidthM / 2) * 0.78;
      const zCorrNorth = mod.position[2] - corridorHalf - effHz;
      const dCN = Math.abs(rawZ - zCorrNorth);
      if (dCN < bestDz) {
        bestDz = dCN;
        snappedZ = zCorrNorth;
        guideZ = {
          axis: 'z',
          coord: mod.position[2] - corridorHalf,
          from: mod.position[0] - mod.length / 2,
          to: mod.position[0] + mod.length / 2,
          kind: 'corridor',
        };
      }

      const zCorrSouth = mod.position[2] + corridorHalf + effHz;
      const dCS = Math.abs(rawZ - zCorrSouth);
      if (dCS < bestDz) {
        bestDz = dCS;
        snappedZ = zCorrSouth;
        guideZ = {
          axis: 'z',
          coord: mod.position[2] + corridorHalf,
          from: mod.position[0] - mod.length / 2,
          to: mod.position[0] + mod.length / 2,
          kind: 'corridor',
        };
      }
    }
  }

  // Snap to neighboring zones' centers & flush adjacent edges
  const ignore = new Set(opts.excludeIds || []);
  for (const other of layout.zones) {
    if (ignore.has(other.id)) continue;
    const ob = getZoneWorldAABB(other);
    const minSpanZ = Math.min(ob.minZ, rawZ - effHz) - 0.5;
    const maxSpanZ = Math.max(ob.maxZ, rawZ + effHz) + 0.5;
    const minSpanX = Math.min(ob.minX, rawX - effHx) - 0.5;
    const maxSpanX = Math.max(ob.maxX, rawX + effHx) + 0.5;

    // X center alignment
    const dCx = Math.abs(rawX - other.position[0]);
    if (dCx < bestDx) {
      bestDx = dCx;
      snappedX = other.position[0];
      guideX = { axis: 'x', coord: other.position[0], from: minSpanZ, to: maxSpanZ, kind: 'align' };
    }
    // X flush edge alignment
    const dEdgeX1 = Math.abs(rawX - (ob.minX - effHx - 0.05));
    if (dEdgeX1 < bestDx) {
      bestDx = dEdgeX1;
      snappedX = ob.minX - effHx - 0.05;
      guideX = { axis: 'x', coord: ob.minX, from: minSpanZ, to: maxSpanZ, kind: 'align' };
    }
    const dEdgeX2 = Math.abs(rawX - (ob.maxX + effHx + 0.05));
    if (dEdgeX2 < bestDx) {
      bestDx = dEdgeX2;
      snappedX = ob.maxX + effHx + 0.05;
      guideX = { axis: 'x', coord: ob.maxX, from: minSpanZ, to: maxSpanZ, kind: 'align' };
    }

    // Z center alignment
    const dCz = Math.abs(rawZ - other.position[2]);
    if (dCz < bestDz) {
      bestDz = dCz;
      snappedZ = other.position[2];
      guideZ = { axis: 'z', coord: other.position[2], from: minSpanX, to: maxSpanX, kind: 'align' };
    }
  }

  x = snappedX;
  z = snappedZ;
  if (guideX) guides.push(guideX);
  if (guideZ) guides.push(guideZ);

  return {
    x: Number(x.toFixed(2)),
    z: Number(z.toFixed(2)),
    guides,
  };
}

/**
 * Extracts visible 2D pairwise conflict connector lines (overlaps, acoustic, hygiene)
 * directly from validation results so the 2D plan highlights issues clearly.
 */
export function compute2DConflicts(
  layout: HabitatLayout,
  validation: ValidationResult
): Plan2DConflict[] {
  const conflicts: Plan2DConflict[] = [];
  const zoneMap = new Map(layout.zones.map((z) => [z.id, z]));

  for (const issue of validation.issues) {
    if (issue.severity === 'pass') continue;
    if (issue.affectedIds.length >= 2) {
      const za = zoneMap.get(issue.affectedIds[0]);
      const zb = zoneMap.get(issue.affectedIds[1]);
      if (za && zb) {
        const d = distance3D(za.position, zb.position);
        conflicts.push({
          id: issue.id,
          severity: issue.severity,
          ruleName: issue.ruleName,
          from: [za.position[0], za.position[2]],
          to: [zb.position[0], zb.position[2]],
          label: `${ZONE_META[za.type].shortLabel} ↔ ${ZONE_META[zb.type].shortLabel} (${d.toFixed(1)} m)`,
        });
      }
    }
  }

  return conflicts;
}
