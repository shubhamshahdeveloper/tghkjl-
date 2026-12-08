import type {
  HabitatHatch,
  HabitatLayout,
  HabitatModule,
  HabitatZone,
  Vec3,
} from '../types/habitat';
import {
  checkCorridorAndHatchBlockage,
  checkZoneWithinModuleCylinder,
  distance3D,
  worldToModuleLocal,
  zonesOverlap,
} from './geometry';
import { HABITAT_RULES, ZONE_META } from './rulesEngine';

export interface PlayerTelemetry {
  moduleId: string | null;
  moduleName: string;
  zoneId: string | null;
  zoneName: string;
  freeVolumeM3: number;
  noiseClassLabel: string;
  nearestExitLabel: string;
  nearestExitDistanceM: number | null;
}

/**
 * Checks whether a 3D sphere of radius `playerRadius` at `pos` fits inside a module's
 * walkable/floatable interior pressure shell.
 */
export function isPointInsideModuleInterior(
  pos: Vec3,
  mod: HabitatModule,
  playerRadius = 0.26
): boolean {
  const local = worldToModuleLocal(pos, mod);
  const wall = HABITAT_RULES.hullWallThicknessM;
  const halfLen = Math.max(0.2, mod.length / 2 - playerRadius);

  if (mod.shape === 'node') {
    const halfZ = Math.max(0.2, mod.length / 2 - playerRadius);
    const maxY = Math.max(0.2, mod.radius * 0.85 - playerRadius);
    return (
      Math.abs(local[0]) <= halfLen &&
      Math.abs(local[2]) <= halfZ &&
      Math.abs(local[1]) <= maxY
    );
  }

  const maxR = Math.max(0.22, mod.radius - wall - playerRadius);
  const rYZ = Math.hypot(local[1], local[2]);
  return Math.abs(local[0]) <= halfLen && rYZ <= maxR;
}

/**
 * Checks whether `pos` is passing cleanly through an open (unblocked) inter-module hatch doorway.
 */
export function isPointInOpenHatchTunnel(
  pos: Vec3,
  hatches: HabitatHatch[],
  playerRadius = 0.26
): HabitatHatch | null {
  for (const h of hatches) {
    if (h.blocked || !h.moduleBId) continue;
    const dx = pos[0] - h.position[0];
    const dy = pos[1] - h.position[1];
    const dz = pos[2] - h.position[2];
    const dist = Math.hypot(dx, dy, dz);
    // Hatch aperture radius ~0.48 m + longitudinal pass-through reach
    if (dist <= 0.62 && Math.abs(dy) <= Math.max(0.2, 0.48 - playerRadius * 0.4)) {
      return h;
    }
  }
  return null;
}

/**
 * Checks whether `pos` lies inside any valid interior volume of the station
 * (either inside a module or transitioning through an unblocked hatch).
 */
export function isPositionInsideHabitat(
  pos: Vec3,
  layout: HabitatLayout,
  playerRadius = 0.26
): boolean {
  if (isPointInOpenHatchTunnel(pos, layout.hatches, playerRadius)) {
    return true;
  }
  for (const mod of layout.modules) {
    if (isPointInsideModuleInterior(pos, mod, playerRadius)) {
      return true;
    }
  }
  return false;
}

/**
 * Checks sphere-vs-OBB collision against a zone equipment envelope and pushes the
 * player position out if colliding.
 */
function pushOutOfZone(pos: Vec3, zone: HabitatZone, playerRadius: number): Vec3 {
  const dx = pos[0] - zone.position[0];
  const dy = pos[1] - zone.position[1];
  const dz = pos[2] - zone.position[2];
  const yaw = zone.rotation[1] || 0;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);

  // Transform to zone local space
  const lx = dx * cos - dz * sin;
  const ly = dy;
  const lz = dx * sin + dz * cos;

  const hx = zone.dimensions[0] / 2;
  const hy = zone.dimensions[1] / 2;
  const hz = zone.dimensions[2] / 2;

  const cx = Math.max(-hx, Math.min(hx, lx));
  const cy = Math.max(-hy, Math.min(hy, ly));
  const cz = Math.max(-hz, Math.min(hz, lz));

  const rx = lx - cx;
  const ry = ly - cy;
  const rz = lz - cz;
  const distSq = rx * rx + ry * ry + rz * rz;

  if (distSq >= playerRadius * playerRadius) {
    return pos;
  }

  let pushLx = lx;
  let pushLy = ly;
  let pushLz = lz;

  if (distSq > 1e-6) {
    const dist = Math.sqrt(distSq);
    const push = playerRadius - dist;
    pushLx += (rx / dist) * push;
    pushLy += (ry / dist) * push;
    pushLz += (rz / dist) * push;
  } else {
    // Inside box: push out along nearest face
    const ox = hx - Math.abs(lx);
    const oy = hy - Math.abs(ly);
    const oz = hz - Math.abs(lz);
    if (ox <= oy && ox <= oz) {
      pushLx = (lx >= 0 ? 1 : -1) * (hx + playerRadius);
    } else if (oz <= oy) {
      pushLz = (lz >= 0 ? 1 : -1) * (hz + playerRadius);
    } else {
      pushLy = (ly >= 0 ? 1 : -1) * (hy + playerRadius);
    }
  }

  // Transform back to world space
  return [
    zone.position[0] + pushLx * cos + pushLz * sin,
    zone.position[1] + pushLy,
    zone.position[2] - pushLx * sin + pushLz * cos,
  ];
}

/**
 * Resolves a single small step (<= 0.25 m) of first-person microgravity movement
 * with axis-separated wall sliding, open hatch traversal, and zone equipment collision.
 */
function resolveSingleStep(
  currentPos: Vec3,
  proposedPos: Vec3,
  layout: HabitatLayout,
  playerRadius: number,
  excludeZoneId?: string | null
): Vec3 {
  let candidate: Vec3 = [...proposedPos];

  // 1. Axis-separated wall sliding against hull & blocked hatches
  if (!isPositionInsideHabitat(candidate, layout, playerRadius)) {
    const tryX: Vec3 = [proposedPos[0], currentPos[1], currentPos[2]];
    const tryZ: Vec3 = [currentPos[0], currentPos[1], proposedPos[2]];
    const tryY: Vec3 = [currentPos[0], proposedPos[1], currentPos[2]];
    const tryXZ: Vec3 = [proposedPos[0], currentPos[1], proposedPos[2]];

    if (isPositionInsideHabitat(tryXZ, layout, playerRadius)) {
      candidate = tryXZ;
    } else if (isPositionInsideHabitat(tryX, layout, playerRadius)) {
      candidate = tryX;
    } else if (isPositionInsideHabitat(tryZ, layout, playerRadius)) {
      candidate = tryZ;
    } else if (isPositionInsideHabitat(tryY, layout, playerRadius)) {
      candidate = tryY;
    } else {
      candidate = [...currentPos];
    }
  }

  // 2. Push out of zone racks/equipment
  for (const z of layout.zones) {
    if (z.id === excludeZoneId) continue;
    candidate = pushOutOfZone(candidate, z, playerRadius);
  }

  // 3. Re-verify hull containment after equipment push-out
  if (!isPositionInsideHabitat(candidate, layout, playerRadius)) {
    return currentPos;
  }

  return candidate;
}

/**
 * Resolves first-person microgravity movement from `currentPos` to `proposedPos`
 * with sub-stepping, wall sliding, open hatch traversal, and zone equipment collision.
 */
export function resolveFirstPersonMove(
  currentPos: Vec3,
  proposedPos: Vec3,
  layout: HabitatLayout,
  playerRadius = 0.26,
  excludeZoneId?: string | null
): Vec3 {
  const dist = distance3D(currentPos, proposedPos);
  if (dist < 1e-6) return currentPos;
  const steps = Math.max(1, Math.min(32, Math.ceil(dist / 0.22)));
  let pos: Vec3 = [...currentPos];
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const target: Vec3 = [
      currentPos[0] + (proposedPos[0] - currentPos[0]) * t,
      currentPos[1] + (proposedPos[1] - currentPos[1]) * t,
      currentPos[2] + (proposedPos[2] - currentPos[2]) * t,
    ];
    const stepDelta: Vec3 = [
      pos[0] + (target[0] - pos[0]),
      pos[1] + (target[1] - pos[1]),
      pos[2] + (target[2] - pos[2]),
    ];
    const next = resolveSingleStep(pos, stepDelta, layout, playerRadius, excludeZoneId);
    if (distance3D(next, pos) < 1e-5 && i < steps) {
      // Blocked along motion direction; keep sliding from current position
      pos = next;
    } else {
      pos = next;
    }
  }
  return pos;
}

/**
 * Computes live HUD telemetry for the astronaut's current position inside the habitat.
 */
export function computePlayerTelemetry(pos: Vec3, layout: HabitatLayout): PlayerTelemetry {
  let activeMod: HabitatModule | null = null;
  let bestModDist = Infinity;

  for (const mod of layout.modules) {
    if (isPointInsideModuleInterior(pos, mod, 0.05)) {
      activeMod = mod;
      break;
    }
    const d = distance3D(pos, mod.position);
    if (d < bestModDist) {
      bestModDist = d;
      activeMod = mod;
    }
  }

  // Determine current or closest zone in module
  let currentZone: HabitatZone | null = null;
  let nearestZoneInMod: HabitatZone | null = null;
  let nearestZoneDist = Infinity;

  for (const z of layout.zones) {
    const dx = pos[0] - z.position[0];
    const dy = pos[1] - z.position[1];
    const dz = pos[2] - z.position[2];
    const yaw = z.rotation[1] || 0;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    const inside =
      Math.abs(lx) <= z.dimensions[0] / 2 + 0.35 &&
      Math.abs(dy) <= z.dimensions[1] / 2 + 0.35 &&
      Math.abs(lz) <= z.dimensions[2] / 2 + 0.35;
    if (inside) {
      currentZone = z;
      break;
    }
    if (activeMod && z.moduleId === activeMod.id) {
      const dist = distance3D(pos, z.position);
      if (dist < nearestZoneDist) {
        nearestZoneDist = dist;
        nearestZoneInMod = z;
      }
    }
  }

  const refZone = currentZone || nearestZoneInMod;
  const noiseClassLabel = refZone
    ? `${ZONE_META[refZone.type].ncLabel} (${ZONE_META[refZone.type].noiseClass})`
    : 'NC-40 (corridor)';

  // Compute module free volume
  let freeVolumeM3 = 0;
  if (activeMod) {
    const hullVol =
      activeMod.shape === 'node'
        ? activeMod.length * activeMod.length * activeMod.radius * 1.7
        : Math.PI * activeMod.radius * activeMod.radius * activeMod.length;
    const nhv = hullVol * 0.72;
    const usedInMod = layout.zones
      .filter((z) => z.moduleId === activeMod!.id)
      .reduce((sum, z) => sum + z.volume, 0);
    freeVolumeM3 = Number(Math.max(0, nhv - usedInMod).toFixed(1));
  }

  // Nearest active green exit hatch
  let nearestExitLabel = 'No active exit';
  let nearestExitDistanceM: number | null = null;
  for (const h of layout.hatches) {
    if (!h.isExit || h.blocked) continue;
    const d = distance3D(pos, h.position);
    if (nearestExitDistanceM === null || d < nearestExitDistanceM) {
      nearestExitDistanceM = Number(d.toFixed(1));
      nearestExitLabel = h.label;
    }
  }

  return {
    moduleId: activeMod?.id || null,
    moduleName: activeMod?.name || 'Exterior / Transition',
    zoneId: currentZone?.id || null,
    zoneName: currentZone ? ZONE_META[currentZone.type].shortLabel : 'Translation Corridor',
    freeVolumeM3,
    noiseClassLabel,
    nearestExitLabel,
    nearestExitDistanceM,
  };
}

/**
 * Validates whether a grabbed zone placed at `candidatePos` and `candidateRotY` is valid
 * (inside a habitable module, no overlap with other zones, doesn't block corridor/hatch).
 */
export function checkGhostPlacementValidity(
  zone: HabitatZone,
  candidatePos: Vec3,
  candidateRotY: number,
  layout: HabitatLayout
): { valid: boolean; moduleId: string; reason?: string } {
  // Find containing or nearest habitable module
  let targetMod: HabitatModule | null = null;
  let bestDist = Infinity;
  for (const m of layout.modules) {
    if (m.shape === 'docking_port' || m.shape === 'life_support') continue;
    const d = distance3D(candidatePos, m.position);
    if (d < bestDist) {
      bestDist = d;
      targetMod = m;
    }
  }
  if (!targetMod) {
    return { valid: false, moduleId: zone.moduleId, reason: 'Outside habitat modules' };
  }

  const probe: HabitatZone = {
    ...zone,
    moduleId: targetMod.id,
    position: candidatePos,
    rotation: [0, candidateRotY, 0],
  };

  const cyl = checkZoneWithinModuleCylinder(probe, targetMod, HABITAT_RULES.hullWallThicknessM);
  if (!cyl.inside) {
    return { valid: false, moduleId: targetMod.id, reason: 'Protrudes through pressure hull' };
  }

  const blk = checkCorridorAndHatchBlockage(
    probe,
    targetMod,
    layout.hatches,
    HABITAT_RULES.minCorridorWidthM
  );
  if (blk.blocksCorridor) {
    return { valid: false, moduleId: targetMod.id, reason: 'Blocks central corridor' };
  }
  if (blk.blockedHatchIds.length > 0) {
    return { valid: false, moduleId: targetMod.id, reason: 'Blocks hatch doorway' };
  }

  for (const other of layout.zones) {
    if (other.id === zone.id) continue;
    if (zonesOverlap(probe, other).overlapping) {
      return { valid: false, moduleId: targetMod.id, reason: `Overlaps ${other.name}` };
    }
  }

  return { valid: true, moduleId: targetMod.id };
}
