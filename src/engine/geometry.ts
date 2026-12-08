import type {
  ExitPathResult,
  HabitatHatch,
  HabitatModule,
  HabitatZone,
  Vec3,
} from '../types/habitat';

export interface LocalBoxBounds {
  cx: number;
  cy: number;
  cz: number;
  hx: number;
  hy: number;
  hz: number;
}

export interface WorldAABB {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export function distance3D(a: Vec3, b: Vec3): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * Transform a world point into a module's local frame (Three.js right-handed Y-rotation around module center).
 */
export function worldToModuleLocal(point: Vec3, mod: HabitatModule): Vec3 {
  const dx = point[0] - mod.position[0];
  const dy = point[1] - mod.position[1];
  const dz = point[2] - mod.position[2];
  const yaw = mod.rotation[1] || 0;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return [
    dx * cos - dz * sin,
    dy,
    dx * sin + dz * cos,
  ];
}

export function moduleLocalToWorld(local: Vec3, mod: HabitatModule): Vec3 {
  const yaw = mod.rotation[1] || 0;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return [
    mod.position[0] + local[0] * cos + local[2] * sin,
    mod.position[1] + local[1],
    mod.position[2] - local[0] * sin + local[2] * cos,
  ];
}

/**
 * Computes world-space axis-aligned bounding box of a zone, taking Y-rotation into account.
 */
export function getZoneWorldAABB(zone: HabitatZone): WorldAABB {
  const yaw = zone.rotation[1] || 0;
  const hx = zone.dimensions[0] / 2;
  const hy = zone.dimensions[1] / 2;
  const hz = zone.dimensions[2] / 2;

  const cos = Math.abs(Math.cos(yaw));
  const sin = Math.abs(Math.sin(yaw));
  const effHx = hx * cos + hz * sin;
  const effHz = hx * sin + hz * cos;

  return {
    minX: zone.position[0] - effHx,
    maxX: zone.position[0] + effHx,
    minY: zone.position[1] - hy,
    maxY: zone.position[1] + hy,
    minZ: zone.position[2] - effHz,
    maxZ: zone.position[2] + effHz,
  };
}

/**
 * Checks whether two zones overlap in 3D space (with tiny tolerance epsilon).
 */
export function zonesOverlap(a: HabitatZone, b: HabitatZone, epsilon = 0.03): {
  overlapping: boolean;
  overlapVolume: number;
} {
  const ba = getZoneWorldAABB(a);
  const bb = getZoneWorldAABB(b);

  const ox = Math.min(ba.maxX, bb.maxX) - Math.max(ba.minX, bb.minX);
  const oy = Math.min(ba.maxY, bb.maxY) - Math.max(ba.minY, bb.minY);
  const oz = Math.min(ba.maxZ, bb.maxZ) - Math.max(ba.minZ, bb.minZ);

  if (ox > epsilon && oy > epsilon && oz > epsilon) {
    return {
      overlapping: true,
      overlapVolume: Number((ox * oy * oz).toFixed(3)),
    };
  }

  return { overlapping: false, overlapVolume: 0 };
}

/**
 * Surface-to-surface edge gap between two zones (0 if touching or overlapping).
 */
export function zoneSurfaceDistance(a: HabitatZone, b: HabitatZone): number {
  const ba = getZoneWorldAABB(a);
  const bb = getZoneWorldAABB(b);

  const dx = Math.max(0, Math.max(ba.minX - bb.maxX, bb.minX - ba.maxX));
  const dy = Math.max(0, Math.max(ba.minY - bb.maxY, bb.minY - ba.maxY));
  const dz = Math.max(0, Math.max(ba.minZ - bb.maxZ, bb.minZ - ba.maxZ));

  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * Real cylinder boundary containment check in module's local space.
 * Cylinder axis runs along local X; cross-section is circle of radius R in YZ plane.
 * Nodes allow a square-chamfered envelope inscribed in radius R across X and Z.
 */
export function checkZoneWithinModuleCylinder(
  zone: HabitatZone,
  mod: HabitatModule,
  wallMargin = 0.08
): {
  inside: boolean;
  axialViolation: number;
  radialViolation: number;
  maxCornerRadius: number;
  allowedRadius: number;
} {
  const localCenter = worldToModuleLocal(zone.position, mod);
  const relYaw = (zone.rotation[1] || 0) - (mod.rotation[1] || 0);
  const cos = Math.abs(Math.cos(relYaw));
  const sin = Math.abs(Math.sin(relYaw));

  const hx = (zone.dimensions[0] / 2) * cos + (zone.dimensions[2] / 2) * sin;
  const hy = zone.dimensions[1] / 2;
  const hz = (zone.dimensions[0] / 2) * sin + (zone.dimensions[2] / 2) * cos;

  const halfLen = mod.length / 2 - wallMargin;
  const allowedRadius = Math.max(0.2, mod.radius - wallMargin);

  const minX = localCenter[0] - hx;
  const maxX = localCenter[0] + hx;
  const axialViolation = Math.max(0, -halfLen - minX, maxX - halfLen);

  if (mod.shape === 'node') {
    // Central hub allows symmetric X/Z envelope up to length/2 and height up to radius
    const halfZ = mod.length / 2 - wallMargin;
    const radialViolationZ = Math.max(0, Math.abs(localCenter[2]) + hz - halfZ);
    const radialViolationY = Math.max(0, Math.abs(localCenter[1]) + hy - allowedRadius);
    const radialViolation = Math.max(radialViolationZ, radialViolationY);
    return {
      inside: axialViolation <= 0.02 && radialViolation <= 0.02,
      axialViolation,
      radialViolation,
      maxCornerRadius: Math.max(Math.abs(localCenter[1]) + hy, Math.abs(localCenter[2]) + hz),
      allowedRadius,
    };
  }

  // Real cylinder cross-section check on all 4 corners in YZ plane
  const yCorners = [localCenter[1] - hy, localCenter[1] + hy];
  const zCorners = [localCenter[2] - hz, localCenter[2] + hz];
  let maxCornerRadius = 0;

  for (const yc of yCorners) {
    for (const zc of zCorners) {
      const r = Math.sqrt(yc * yc + zc * zc);
      if (r > maxCornerRadius) {
        maxCornerRadius = r;
      }
    }
  }

  const radialViolation = Math.max(0, maxCornerRadius - allowedRadius);

  return {
    inside: axialViolation <= 0.02 && radialViolation <= 0.02,
    axialViolation,
    radialViolation,
    maxCornerRadius,
    allowedRadius,
  };
}

/**
 * Checks whether a zone encroaches on the central longitudinal translation corridor
 * inside a cylindrical module, or blocks a hatch opening.
 */
export function checkCorridorAndHatchBlockage(
  zone: HabitatZone,
  mod: HabitatModule,
  hatches: HabitatHatch[],
  minCorridorWidth = 0.85
): { blocksCorridor: boolean; blockedHatchIds: string[] } {
  const localCenter = worldToModuleLocal(zone.position, mod);
  const relYaw = (zone.rotation[1] || 0) - (mod.rotation[1] || 0);
  const cos = Math.abs(Math.cos(relYaw));
  const sin = Math.abs(Math.sin(relYaw));
  const hx = (zone.dimensions[0] / 2) * cos + (zone.dimensions[2] / 2) * sin;
  const hy = zone.dimensions[1] / 2;
  const hz = (zone.dimensions[0] / 2) * sin + (zone.dimensions[2] / 2) * cos;

  // Corridor occupies center YZ aisle (|z| < minCorridorWidth/2, |y| < 0.7) along X
  const halfCorridorZ = minCorridorWidth / 2;
  const blocksCorridor =
    mod.shape === 'cylinder' &&
    Math.abs(localCenter[2]) - hz < halfCorridorZ * 0.72 &&
    Math.abs(localCenter[1]) - hy < 0.55 &&
    hx > 0.4;

  // Hatch blockage: if zone bounding box intrudes into hatch doorway aperture
  const blockedHatchIds: string[] = [];
  for (const h of hatches) {
    if (h.moduleAId !== mod.id && h.moduleBId !== mod.id) continue;
    const ba = getZoneWorldAABB(zone);
    const pad = 0.14;
    if (
      h.position[0] >= ba.minX - pad &&
      h.position[0] <= ba.maxX + pad &&
      h.position[1] >= ba.minY - pad &&
      h.position[1] <= ba.maxY + pad &&
      h.position[2] >= ba.minZ - pad &&
      h.position[2] <= ba.maxZ + pad
    ) {
      blockedHatchIds.push(h.id);
    }
  }

  return { blocksCorridor, blockedHatchIds };
}

/**
 * Computes cylinder internal hull volume (m^3).
 */
export function getModuleHullVolume(mod: HabitatModule): number {
  if (mod.shape === 'node') {
    return mod.length * mod.length * (mod.radius * 2) * 0.85;
  }
  return Math.PI * mod.radius * mod.radius * mod.length;
}

/**
 * Builds a spatial navigation graph of zones -> module corridor nodes -> hatches -> exits,
 * then runs BFS from every zone to confirm it can reach at least one unblocked exit hatch.
 */
export function computeExitPathsBFS(
  modules: HabitatModule[],
  zones: HabitatZone[],
  hatches: HabitatHatch[],
  minCorridorWidth = 0.85
): ExitPathResult[] {
  const moduleMap = new Map(modules.map((m) => [m.id, m]));

  // Determine which modules have blocked corridors or blocked hatches
  const moduleCorridorBlocked = new Set<string>();
  const blockedHatches = new Set<string>();

  for (const h of hatches) {
    if (h.blocked) blockedHatches.add(h.id);
  }

  for (const z of zones) {
    const mod = moduleMap.get(z.moduleId);
    if (!mod) continue;
    const check = checkCorridorAndHatchBlockage(z, mod, hatches, minCorridorWidth);
    if (check.blocksCorridor) {
      moduleCorridorBlocked.add(mod.id);
    }
    for (const hid of check.blockedHatchIds) {
      blockedHatches.add(hid);
    }
  }

  // Adjacency graph nodes:
  // "mod:<id>" -> center of module
  // "hatch:<id>" -> hatch position
  const adj = new Map<string, { id: string; pos: Vec3; cost: number }[]>();
  const nodePos = new Map<string, Vec3>();

  for (const m of modules) {
    const key = `mod:${m.id}`;
    nodePos.set(key, m.position);
    adj.set(key, []);
  }

  for (const h of hatches) {
    if (blockedHatches.has(h.id)) continue;
    const hKey = `hatch:${h.id}`;
    nodePos.set(hKey, h.position);
    adj.set(hKey, []);

    const modA = moduleMap.get(h.moduleAId);
    if (modA && !moduleCorridorBlocked.has(modA.id)) {
      const mAKey = `mod:${modA.id}`;
      const dA = distance3D(modA.position, h.position);
      adj.get(mAKey)?.push({ id: hKey, pos: h.position, cost: dA });
      adj.get(hKey)?.push({ id: mAKey, pos: modA.position, cost: dA });
    }

    if (h.moduleBId) {
      const modB = moduleMap.get(h.moduleBId);
      if (modB && !moduleCorridorBlocked.has(modB.id)) {
        const mBKey = `mod:${modB.id}`;
        const dB = distance3D(modB.position, h.position);
        adj.get(mBKey)?.push({ id: hKey, pos: h.position, cost: dB });
        adj.get(hKey)?.push({ id: mBKey, pos: modB.position, cost: dB });
      }
    }
  }

  // Also link connected modules even if hatch wasn't explicitly duplicated when connections[] exist
  for (const m of modules) {
    if (moduleCorridorBlocked.has(m.id)) continue;
    for (const targetId of m.connections) {
      if (moduleCorridorBlocked.has(targetId)) continue;
      const target = moduleMap.get(targetId);
      if (!target) continue;
      // Only direct-link if there is an unblocked hatch connecting them
      const connectingHatch = hatches.find(
        (h) =>
          !blockedHatches.has(h.id) &&
          ((h.moduleAId === m.id && h.moduleBId === targetId) ||
            (h.moduleBId === m.id && h.moduleAId === targetId))
      );
      if (!connectingHatch) continue;
    }
  }

  const exitHatchKeys = new Map<string, HabitatHatch>();
  for (const h of hatches) {
    if (h.isExit && !blockedHatches.has(h.id)) {
      exitHatchKeys.set(`hatch:${h.id}`, h);
    }
  }

  const results: ExitPathResult[] = [];

  for (const z of zones) {
    const mod = moduleMap.get(z.moduleId);
    if (!mod) {
      results.push({
        zoneId: z.id,
        reachable: false,
        pathPoints: [z.position],
        exitHatchId: null,
        hops: 0,
        distanceMeters: 0,
      });
      continue;
    }

    // Check if zone's module has any unobstructed path to an exit hatch
    // First, if the zone itself sits directly inside a module whose corridor is blocked,
    // check if it has a direct unblocked exit hatch in the same module without crossing blocked center.
    const startKey = `mod:${mod.id}`;
    const startEdges: { id: string; pos: Vec3; cost: number }[] = [];

    if (!moduleCorridorBlocked.has(mod.id)) {
      startEdges.push({
        id: startKey,
        pos: mod.position,
        cost: distance3D(z.position, mod.position),
      });
    } else {
      // Even if corridor center is blocked, check unblocked exits on the same half of the module
      for (const h of hatches) {
        if (
          !blockedHatches.has(h.id) &&
          (h.moduleAId === mod.id || h.moduleBId === mod.id)
        ) {
          const check = checkCorridorAndHatchBlockage(z, mod, [h], minCorridorWidth);
          if (check.blockedHatchIds.length === 0 && h.isExit) {
            startEdges.push({
              id: `hatch:${h.id}`,
              pos: h.position,
              cost: distance3D(z.position, h.position),
            });
          }
        }
      }
    }

    // Standard BFS across graph nodes
    const queue: string[] = [];
    const parent = new Map<string, string | null>();
    const visited = new Set<string>();

    for (const edge of startEdges) {
      if (!visited.has(edge.id)) {
        visited.add(edge.id);
        parent.set(edge.id, null);
        queue.push(edge.id);
      }
    }

    let foundExitKey: string | null = null;
    while (queue.length > 0) {
      const curr = queue.shift()!;
      if (exitHatchKeys.has(curr)) {
        foundExitKey = curr;
        break;
      }
      const neighbors = adj.get(curr) || [];
      for (const nb of neighbors) {
        if (!visited.has(nb.id)) {
          visited.add(nb.id);
          parent.set(nb.id, curr);
          queue.push(nb.id);
        }
      }
    }

    if (!foundExitKey) {
      results.push({
        zoneId: z.id,
        reachable: false,
        pathPoints: [z.position],
        exitHatchId: null,
        hops: 0,
        distanceMeters: 0,
      });
      continue;
    }

    // Reconstruct path
    const chain: string[] = [];
    let cursor: string | null = foundExitKey;
    while (cursor) {
      chain.unshift(cursor);
      cursor = parent.get(cursor) ?? null;
    }

    const pathPoints: Vec3[] = [z.position];
    for (const k of chain) {
      const p = nodePos.get(k);
      if (p) pathPoints.push(p);
    }

    let totalDist = 0;
    for (let i = 1; i < pathPoints.length; i++) {
      totalDist += distance3D(pathPoints[i - 1], pathPoints[i]);
    }

    const exitHatch = exitHatchKeys.get(foundExitKey)!;

    results.push({
      zoneId: z.id,
      reachable: true,
      pathPoints,
      exitHatchId: exitHatch.id,
      hops: chain.length,
      distanceMeters: Number(totalDist.toFixed(2)),
    });
  }

  return results;
}
