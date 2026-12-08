import type { HabitatLayout, HabitatModule, Vec3 } from '../types/habitat';

export interface RectXZ {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface StationBounds3D {
  min: Vec3;
  max: Vec3;
  center: Vec3;
  radius: number;
}

export function getModuleFootprintXZ(mod: HabitatModule, margin = 0): RectXZ {
  const yaw = mod.rotation[1] || 0;
  const cos = Math.abs(Math.cos(yaw));
  const sin = Math.abs(Math.sin(yaw));
  const localHalfX = mod.length / 2;
  const localHalfZ = mod.shape === 'node' ? mod.length / 2 : mod.radius;
  const halfX = localHalfX * cos + localHalfZ * sin + margin;
  const halfZ = localHalfX * sin + localHalfZ * cos + margin;
  return {
    minX: mod.position[0] - halfX,
    maxX: mod.position[0] + halfX,
    minZ: mod.position[2] - halfZ,
    maxZ: mod.position[2] + halfZ,
  };
}

export function rectsOverlapXZ(a: RectXZ, b: RectXZ): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
}

export function computeSolarWingWorldRectXZ(
  mod: HabitatModule,
  side: -1 | 1,
  localStartZ: number,
  wingLength: number,
  wingHalfWidthX: number
): RectXZ {
  const yaw = mod.rotation[1] || 0;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const zA = side * localStartZ;
  const zB = side * (localStartZ + wingLength);
  const cornersLocal: [number, number][] = [
    [-wingHalfWidthX, zA],
    [wingHalfWidthX, zA],
    [-wingHalfWidthX, zB],
    [wingHalfWidthX, zB],
  ];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [lx, lz] of cornersLocal) {
    const wx = mod.position[0] + lx * cos + lz * sin;
    const wz = mod.position[2] - lx * sin + lz * cos;
    minX = Math.min(minX, wx);
    maxX = Math.max(maxX, wx);
    minZ = Math.min(minZ, wz);
    maxZ = Math.max(maxZ, wz);
  }
  return { minX, maxX, minZ, maxZ };
}

/**
 * Determines which lateral truss sides (-1 = port/-Z, +1 = starboard/+Z) can extend
 * solar arrays outward without crossing or clipping any module footprint in the station.
 */
export function getClearedSolarWingSides(
  mod: HabitatModule,
  allModules: HabitatModule[],
  localStartZ: number,
  wingLength: number,
  wingHalfWidthX: number,
  clearanceMargin = 0.4
): Array<-1 | 1> {
  const effectiveStartZ = Math.max(localStartZ, mod.radius + 0.45);
  const sides: Array<-1 | 1> = [];
  for (const side of [-1, 1] as const) {
    const wingRect = computeSolarWingWorldRectXZ(
      mod,
      side,
      effectiveStartZ,
      wingLength,
      wingHalfWidthX
    );
    // Also verify the outward truss boom segment doesn't cross any sibling module
    const boomRect = computeSolarWingWorldRectXZ(
      mod,
      side,
      mod.radius + 0.1,
      Math.max(0.2, effectiveStartZ - mod.radius),
      0.32
    );

    const blocked = allModules.some((other) => {
      const modRect = getModuleFootprintXZ(other, clearanceMargin);
      if (other.id === mod.id) {
        return rectsOverlapXZ(wingRect, getModuleFootprintXZ(other, 0.05));
      }
      return rectsOverlapXZ(wingRect, modRect) || rectsOverlapXZ(boomRect, modRect);
    });

    if (!blocked) {
      sides.push(side);
    }
  }
  return sides;
}

export function computeStationBounds3D(layout: HabitatLayout): StationBounds3D {
  if (layout.modules.length === 0) {
    return { min: [-4, -2, -4], max: [4, 2, 4], center: [0, 0, 0], radius: 6 };
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  const heroCylinderMod =
    layout.modules.find((m) => m.id === 'mod-hab') ||
    layout.modules.find((m) => m.shape === 'cylinder') ||
    null;

  for (const m of layout.modules) {
    const fp = getModuleFootprintXZ(m, 0.15);
    const halfY = m.shape === 'node' ? m.radius * 0.95 : m.radius + 0.25;
    minX = Math.min(minX, fp.minX);
    maxX = Math.max(maxX, fp.maxX);
    minY = Math.min(minY, m.position[1] - halfY);
    maxY = Math.max(maxY, m.position[1] + halfY);
    minZ = Math.min(minZ, fp.minZ);
    maxZ = Math.max(maxZ, fp.maxZ);

    if (heroCylinderMod && m.id === heroCylinderMod.id) {
      const startZ = m.radius + 0.72;
      const sides = getClearedSolarWingSides(m, layout.modules, startZ, 5.4, 1.05);
      for (const s of sides) {
        const wRect = computeSolarWingWorldRectXZ(m, s, startZ, 5.4, 1.05);
        minX = Math.min(minX, wRect.minX);
        maxX = Math.max(maxX, wRect.maxX);
        minZ = Math.min(minZ, wRect.minZ);
        maxZ = Math.max(maxZ, wRect.maxZ);
      }
      maxY = Math.max(maxY, m.position[1] + m.radius + 3.15);
    } else if (m.shape === 'life_support') {
      const startZ = m.radius + 0.65;
      const sides = getClearedSolarWingSides(m, layout.modules, startZ, 4.2, 0.85);
      for (const s of sides) {
        const wRect = computeSolarWingWorldRectXZ(m, s, startZ, 4.2, 0.85);
        minX = Math.min(minX, wRect.minX);
        maxX = Math.max(maxX, wRect.maxX);
        minZ = Math.min(minZ, wRect.minZ);
        maxZ = Math.max(maxZ, wRect.maxZ);
      }
      maxY = Math.max(maxY, m.position[1] + m.radius + 1.05);
    }
  }

  for (const h of layout.hatches) {
    minX = Math.min(minX, h.position[0] - 0.5);
    maxX = Math.max(maxX, h.position[0] + 0.5);
    minZ = Math.min(minZ, h.position[2] - 0.5);
    maxZ = Math.max(maxZ, h.position[2] + 0.5);
  }

  const center: Vec3 = [
    (minX + maxX) / 2,
    (minY + maxY) / 2,
    (minZ + maxZ) / 2,
  ];
  const radius =
    Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) * 0.5 || 6;

  return {
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
    center,
    radius,
  };
}

/**
 * Computes a perspective/orthographic camera pose that fits every corner of the
 * full station bounding box (including outward solar trusses) inside the viewport.
 */
export function computeFittedCameraPose(
  layout: HabitatLayout,
  fovDeg: number,
  aspect: number,
  viewDir: Vec3 = [0.56, 0.36, 0.74],
  padding = 1.18
): { position: Vec3; target: Vec3; orthoHeight: number } {
  const bounds = computeStationBounds3D(layout);
  const safeAspect = Math.max(0.35, aspect || 1.5);
  const vFovRad = (Math.max(25, Math.min(100, fovDeg)) * Math.PI) / 180;
  const tanHalfV = Math.tan(vFovRad / 2);
  const tanHalfH = tanHalfV * safeAspect;

  // Direction from target -> camera (unit vector)
  const dirLen = Math.hypot(viewDir[0], viewDir[1], viewDir[2]) || 1;
  const dx = viewDir[0] / dirLen;
  const dy = viewDir[1] / dirLen;
  const dz = viewDir[2] / dirLen;

  // Orthonormal camera basis: forward = (-dx, -dy, -dz), worldUp = (0, 1, 0)
  // right = normalize(cross(worldUp, dir)) where dir points toward camera
  let rx = dz;
  let ry = 0;
  let rz = -dx;
  const rLen = Math.hypot(rx, ry, rz);
  if (rLen < 1e-4) {
    rx = 1;
    ry = 0;
    rz = 0;
  } else {
    rx /= rLen;
    rz /= rLen;
  }
  // up = cross(dir, right)
  const ux = dy * rz - dz * ry;
  const uy = dz * rx - dx * rz;
  const uz = dx * ry - dy * rx;

  const corners: Vec3[] = [
    [bounds.min[0], bounds.min[1], bounds.min[2]],
    [bounds.max[0], bounds.min[1], bounds.min[2]],
    [bounds.min[0], bounds.max[1], bounds.min[2]],
    [bounds.max[0], bounds.max[1], bounds.min[2]],
    [bounds.min[0], bounds.min[1], bounds.max[2]],
    [bounds.max[0], bounds.min[1], bounds.max[2]],
    [bounds.min[0], bounds.max[1], bounds.max[2]],
    [bounds.max[0], bounds.max[1], bounds.max[2]],
  ];

  let requiredDist = 6;
  let maxHalfOrthoH = 4;

  for (const c of corners) {
    const px = c[0] - bounds.center[0];
    const py = c[1] - bounds.center[1];
    const pz = c[2] - bounds.center[2];

    const alongRight = Math.abs(px * rx + py * ry + pz * rz);
    const alongUp = Math.abs(px * ux + py * uy + pz * uz);
    const towardCam = px * dx + py * dy + pz * dz;

    const dV = (alongUp * padding) / tanHalfV + towardCam;
    const dH = (alongRight * padding) / tanHalfH + towardCam;
    requiredDist = Math.max(requiredDist, dV, dH);

    maxHalfOrthoH = Math.max(
      maxHalfOrthoH,
      alongUp * padding,
      (alongRight * padding) / safeAspect
    );
  }

  return {
    position: [
      Number((bounds.center[0] + dx * requiredDist).toFixed(2)),
      Number((bounds.center[1] + dy * requiredDist).toFixed(2)),
      Number((bounds.center[2] + dz * requiredDist).toFixed(2)),
    ],
    target: [
      Number(bounds.center[0].toFixed(2)),
      Number(bounds.center[1].toFixed(2)),
      Number(bounds.center[2].toFixed(2)),
    ],
    orthoHeight: Number((maxHalfOrthoH * 2).toFixed(2)),
  };
}
