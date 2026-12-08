import { generateLayoutVariant } from './generator';
import { HABITAT_RULES, ZONE_META, validateHabitatLayout } from './rulesEngine';
import type {
  HabitatHatch,
  HabitatLayout,
  HabitatModule,
  HabitatZone,
  MissionConfig,
  ModuleShape,
  Vec3,
  ZoneType,
} from '../types/habitat';

export interface DetectedRoom {
  id: string;
  name: string;
  /** Normalized 0..1 bounding box in source blueprint space */
  nx: number;
  ny: number;
  nw: number;
  nh: number;
  /** Calibrated center and size in meters */
  xM: number;
  zM: number;
  lengthM: number;
  widthM: number;
  areaSqM: number;
  assignedType: ZoneType;
  customColor?: string;
  shape: ModuleShape;
  included: boolean;
}

export interface DetectedConnection {
  id: string;
  roomAId: string;
  roomBId: string;
}

export interface BlueprintAnalysisResult {
  width: number;
  height: number;
  isDarkBlueprint: boolean;
  targetSpanMeters: number;
  rooms: DetectedRoom[];
  connections: DetectedConnection[];
}

const DEFAULT_ROLE_CYCLE: { type: ZoneType; name: string }[] = [
  { type: 'work', name: 'Command & Lab' },
  { type: 'sleep', name: 'Crew Quarters' },
  { type: 'food', name: 'Galley & Dining' },
  { type: 'hygiene', name: 'Hygiene & ECLSS' },
  { type: 'exercise', name: 'Exercise Bay' },
  { type: 'medical', name: 'Medical Bay' },
  { type: 'storage', name: 'Logistics Stowage' },
];

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function suggestRoleForRoom(areaRatio: number, index: number): { type: ZoneType; name: string } {
  if (index === 0 && areaRatio > 0.16) {
    return { type: 'work', name: 'Main Operations Bay' };
  }
  if (areaRatio < 0.05) {
    return index % 2 === 0
      ? { type: 'hygiene', name: 'Hygiene Compartment' }
      : { type: 'storage', name: 'Cargo Stowage' };
  }
  return DEFAULT_ROLE_CYCLE[index % DEFAULT_ROLE_CYCLE.length];
}

/**
 * Connected-component room & boundary detector over raw RGBA pixel buffers.
 * Works identically in browser canvas and headless Node tests.
 */
export function detectRoomsFromRgbaBuffer(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  targetSpanMeters = 18
): BlueprintAnalysisResult {
  const total = width * height;
  if (width < 8 || height < 8 || rgba.length < total * 4) {
    return {
      width,
      height,
      isDarkBlueprint: false,
      targetSpanMeters,
      rooms: [],
      connections: [],
    };
  }

  // 1. Compute grayscale luminance and sample background polarity
  const lum = new Uint8Array(total);
  let sumLum = 0;
  let edgeLumSum = 0;
  let edgeCount = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const p = idx * 4;
      const l = Math.round(0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]);
      lum[idx] = l;
      sumLum += l;
      if (x < 4 || x >= width - 4 || y < 4 || y >= height - 4) {
        edgeLumSum += l;
        edgeCount++;
      }
    }
  }

  const edgeAvg = edgeCount > 0 ? edgeLumSum / edgeCount : sumLum / total;
  const isDarkBlueprint = edgeAvg < 110;

  // Build binary wall mask (1 = wall/stroke, 0 = open space)
  const buildWallMask = (dilateRadius: number): Uint8Array => {
    const rawWall = new Uint8Array(total);
    if (isDarkBlueprint) {
      // Dark background CAD blueprint: bright lines are walls
      const thresh = Math.min(200, Math.max(95, edgeAvg + 42));
      for (let i = 0; i < total; i++) {
        if (lum[i] > thresh) rawWall[i] = 1;
      }
    } else {
      // Light background schematic: dark strokes are walls
      const thresh = Math.max(45, Math.min(195, edgeAvg - 42));
      for (let i = 0; i < total; i++) {
        if (lum[i] < thresh) rawWall[i] = 1;
      }
    }

    if (dilateRadius <= 0) return rawWall;
    const dilated = new Uint8Array(total);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (rawWall[y * width + x] === 0) continue;
        for (let dy = -dilateRadius; dy <= dilateRadius; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -dilateRadius; dx <= dilateRadius; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= width) continue;
            dilated[ny * width + nx] = 1;
          }
        }
      }
    }
    return dilated;
  };

  const extractEnclosedBoxes = (wallMask: Uint8Array) => {
    // Flood-fill open space touching the outer border -> exterior void = 1
    const exterior = new Uint8Array(total);
    const queue = new Int32Array(total);
    let qHead = 0;
    let qTail = 0;

    const pushIfOpen = (idx: number) => {
      if (wallMask[idx] === 0 && exterior[idx] === 0) {
        exterior[idx] = 1;
        queue[qTail++] = idx;
      }
    };

    for (let x = 0; x < width; x++) {
      pushIfOpen(x);
      pushIfOpen((height - 1) * width + x);
    }
    for (let y = 0; y < height; y++) {
      pushIfOpen(y * width);
      pushIfOpen(y * width + (width - 1));
    }

    while (qHead < qTail) {
      const curr = queue[qHead++];
      const cx = curr % width;
      const cy = (curr - cx) / width;
      if (cx > 0) pushIfOpen(curr - 1);
      if (cx < width - 1) pushIfOpen(curr + 1);
      if (cy > 0) pushIfOpen(curr - width);
      if (cy < height - 1) pushIfOpen(curr + width);
    }

    // Label remaining enclosed open components (rooms)
    const visited = new Uint8Array(total);
    const boxes: {
      minX: number;
      minY: number;
      maxX: number;
      maxY: number;
      area: number;
    }[] = [];

    const minArea = Math.max(20, Math.round(total * 0.008));
    const maxArea = Math.round(total * 0.88);

    for (let start = 0; start < total; start++) {
      if (wallMask[start] === 1 || exterior[start] === 1 || visited[start] === 1) continue;
      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      visited[start] = 1;

      let minX = width;
      let minY = height;
      let maxX = 0;
      let maxY = 0;
      let area = 0;

      while (head < tail) {
        const idx = queue[head++];
        const px = idx % width;
        const py = (idx - px) / width;
        area++;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;

        if (px > 0) {
          const n = idx - 1;
          if (wallMask[n] === 0 && exterior[n] === 0 && visited[n] === 0) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (px < width - 1) {
          const n = idx + 1;
          if (wallMask[n] === 0 && exterior[n] === 0 && visited[n] === 0) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (py > 0) {
          const n = idx - width;
          if (wallMask[n] === 0 && exterior[n] === 0 && visited[n] === 0) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
        if (py < height - 1) {
          const n = idx + width;
          if (wallMask[n] === 0 && exterior[n] === 0 && visited[n] === 0) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
      }

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      if (area >= minArea && area <= maxArea && bw >= 6 && bh >= 6) {
        boxes.push({ minX, minY, maxX, maxY, area });
      }
    }

    return boxes;
  };

  // Pass 1: crisp sealed walls; Pass 2: seal small doorway gaps (2px dilation) if needed
  let rawBoxes = extractEnclosedBoxes(buildWallMask(0));
  if (rawBoxes.length < 2) {
    const sealed = extractEnclosedBoxes(buildWallMask(2));
    if (sealed.length > rawBoxes.length) {
      rawBoxes = sealed;
    }
  }

  // Pass 3: if still empty (e.g., filled solid rectangles against flat canvas), detect filled blobs directly
  if (rawBoxes.length === 0) {
    const wallOnly = buildWallMask(0);
    const visited = new Uint8Array(total);
    const queue = new Int32Array(total);
    const minArea = Math.max(24, Math.round(total * 0.01));
    for (let start = 0; start < total; start++) {
      if (wallOnly[start] === 0 || visited[start] === 1) continue;
      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      visited[start] = 1;
      let minX = width;
      let minY = height;
      let maxX = 0;
      let maxY = 0;
      let area = 0;
      while (head < tail) {
        const idx = queue[head++];
        const px = idx % width;
        const py = (idx - px) / width;
        area++;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
        const neigh = [
          px > 0 ? idx - 1 : -1,
          px < width - 1 ? idx + 1 : -1,
          py > 0 ? idx - width : -1,
          py < height - 1 ? idx + width : -1,
        ];
        for (const n of neigh) {
          if (n >= 0 && wallOnly[n] === 1 && visited[n] === 0) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
      }
      if (area >= minArea && area < total * 0.75) {
        rawBoxes.push({ minX, minY, maxX, maxY, area });
      }
    }
  }

  // Sort left-to-right, top-to-bottom cleanly and cap to max 14 rooms
  rawBoxes.sort((a, b) => a.minX - b.minX || a.minY - b.minY);
  const limited = rawBoxes.slice(0, 14);

  const aspect = height / width;
  const spanX = targetSpanMeters;
  const spanZ = targetSpanMeters * aspect;

  // Center normalized bounding envelope around (0, 0) in meters
  let envMinX = 1;
  let envMaxX = 0;
  let envMinY = 1;
  let envMaxY = 0;
  for (const b of limited) {
    envMinX = Math.min(envMinX, b.minX / width);
    envMaxX = Math.max(envMaxX, b.maxX / width);
    envMinY = Math.min(envMinY, b.minY / height);
    envMaxY = Math.max(envMaxY, b.maxY / height);
  }
  const envCx = limited.length > 0 ? (envMinX + envMaxX) * 0.5 : 0.5;
  const envCz = limited.length > 0 ? (envMinY + envMaxY) * 0.5 : 0.5;

  const rooms: DetectedRoom[] = limited.map((b, idx) => {
    const nx = b.minX / width;
    const ny = b.minY / height;
    const nw = (b.maxX - b.minX + 1) / width;
    const nh = (b.maxY - b.minY + 1) / height;

    const lengthM = Number(clamp(nw * spanX, 2.4, 14.0).toFixed(2));
    const widthM = Number(clamp(nh * spanZ, 2.4, 8.5).toFixed(2));
    const xM = Number(((nx + nw * 0.5 - envCx) * spanX).toFixed(2));
    const zM = Number(((ny + nh * 0.5 - envCz) * spanZ).toFixed(2));

    const suggestion = suggestRoleForRoom(b.area / total, idx);
    const shape: ModuleShape =
      Math.abs(lengthM - widthM) < 0.7 && lengthM <= 5.0 ? 'node' : 'cylinder';

    return {
      id: `bp-room-${idx + 1}`,
      name: suggestion.name,
      nx,
      ny,
      nw,
      nh,
      xM,
      zM,
      lengthM,
      widthM,
      areaSqM: Number((lengthM * widthM).toFixed(1)),
      assignedType: suggestion.type,
      customColor: ZONE_META[suggestion.type].color,
      shape,
      included: true,
    };
  });

  const connections = inferRoomConnections(rooms);

  return {
    width,
    height,
    isDarkBlueprint,
    targetSpanMeters,
    rooms,
    connections,
  };
}

/**
 * Re-calibrates existing rooms in meters whenever user adjusts the blueprint span scale.
 */
export function recalibrateRoomsMeters(
  rooms: DetectedRoom[],
  aspectRatio: number,
  targetSpanMeters: number
): DetectedRoom[] {
  if (rooms.length === 0) return [];
  let minNx = 1;
  let maxNx = 0;
  let minNy = 1;
  let maxNy = 0;
  for (const r of rooms) {
    minNx = Math.min(minNx, r.nx);
    maxNx = Math.max(maxNx, r.nx + r.nw);
    minNy = Math.min(minNy, r.ny);
    maxNy = Math.max(maxNy, r.ny + r.nh);
  }
  const cx = (minNx + maxNx) * 0.5;
  const cy = (minNy + maxNy) * 0.5;
  const spanZ = targetSpanMeters * aspectRatio;

  return rooms.map((r) => {
    const lengthM = Number(clamp(r.nw * targetSpanMeters, 2.4, 14.0).toFixed(2));
    const widthM = Number(clamp(r.nh * spanZ, 2.4, 8.5).toFixed(2));
    const xM = Number(((r.nx + r.nw * 0.5 - cx) * targetSpanMeters).toFixed(2));
    const zM = Number(((r.ny + r.nh * 0.5 - cy) * spanZ).toFixed(2));
    return {
      ...r,
      xM,
      zM,
      lengthM,
      widthM,
      areaSqM: Number((lengthM * widthM).toFixed(1)),
    };
  });
}

/**
 * Finds neighboring room pairs whose boundaries nearly touch or share a corridor wall.
 */
export function inferRoomConnections(rooms: DetectedRoom[]): DetectedConnection[] {
  const active = rooms.filter((r) => r.included);
  const conns: DetectedConnection[] = [];
  const gapThresh = 0.1; // up to 10% normalized wall gap

  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i];
      const b = active[j];
      const gapX = Math.max(0, Math.max(a.nx - (b.nx + b.nw), b.nx - (a.nx + a.nw)));
      const gapY = Math.max(0, Math.max(a.ny - (b.ny + b.nh), b.ny - (a.ny + a.nh)));
      const dist = Math.hypot(gapX, gapY);
      if (dist <= gapThresh) {
        conns.push({
          id: `bp-conn-${a.id}-${b.id}`,
          roomAId: a.id,
          roomBId: b.id,
        });
      }
    }
  }

  // Ensure full station graph isn't fragmented if rooms were drawn with wider spacing
  if (active.length > 1 && conns.length === 0) {
    for (let i = 1; i < active.length; i++) {
      let bestPrev = active[0];
      let bestD = Infinity;
      for (let j = 0; j < i; j++) {
        const d = Math.hypot(active[i].xM - active[j].xM, active[i].zM - active[j].zM);
        if (d < bestD) {
          bestD = d;
          bestPrev = active[j];
        }
      }
      conns.push({
        id: `bp-conn-${bestPrev.id}-${active[i].id}`,
        roomAId: bestPrev.id,
        roomBId: active[i].id,
      });
    }
  }

  return conns;
}

/**
 * Browser helper: rasterizes an uploaded PNG, JPG, or PDF file onto an offscreen canvas.
 */
export async function rasterizeBlueprintFile(file: File): Promise<{
  previewDataUrl: string;
  imageData: ImageData;
  width: number;
  height: number;
}> {
  const maxDim = 560;
  const isPdf =
    file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

  if (isPdf) {
    const pdfjs = await import('pdfjs-dist');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.min.mjs',
      import.meta.url
    ).toString();
    const arrayBuffer = await file.arrayBuffer();
    const doc = await pdfjs.getDocument({ data: arrayBuffer }).promise;
    const page = await doc.getPage(1);
    const viewport1 = page.getViewport({ scale: 1 });
    const scale = Math.min(2.0, maxDim / Math.max(viewport1.width, viewport1.height));
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(32, Math.round(viewport.width));
    canvas.height = Math.max(32, Math.round(viewport.height));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport, canvas }).promise;

    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return {
      previewDataUrl: canvas.toDataURL('image/png'),
      imageData,
      width: canvas.width,
      height: canvas.height,
    };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode blueprint image.'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const width = Math.max(32, Math.round(img.width * scale));
    const height = Math.max(32, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const imageData = ctx.getImageData(0, 0, width, height);
    return {
      previewDataUrl: canvas.toDataURL('image/png'),
      imageData,
      width,
      height,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Converts detected or hand-drawn blueprint rooms & connections into a complete,
 * geometry-valid, fully editable 2D + 3D HabitatLayout with valid hatches and zones.
 */
export function convertBlueprintToHabitatLayout(
  rooms: DetectedRoom[],
  connections: DetectedConnection[],
  baseMission: MissionConfig,
  planTitle = 'Converted Blueprint Habitat'
): HabitatLayout {
  const activeRooms = rooms.filter((r) => r.included);
  if (activeRooms.length === 0) {
    return generateLayoutVariant(baseMission, 'crew_comfort');
  }

  const modules: HabitatModule[] = [];
  const zones: HabitatZone[] = [];
  const hatches: HabitatHatch[] = [];
  const roomToModId = new Map<string, string>();
  const wallMargin = HABITAT_RULES.hullWallThicknessM;

  activeRooms.forEach((room, idx) => {
    const modId = `mod-bp-${idx + 1}`;
    roomToModId.set(room.id, modId);

    // Cylinder axis aligns with longer dimension (0 = X-axis, PI/2 = Z-axis)
    const rotatedVertical = room.shape !== 'node' && room.widthM > room.lengthM * 1.15;
    const modLength = rotatedVertical ? room.widthM : room.lengthM;
    const modCross = rotatedVertical ? room.lengthM : room.widthM;
    const modRadius = Number(clamp(modCross * 0.5, 1.55, 3.6).toFixed(2));
    const yaw = rotatedVertical ? Number((Math.PI / 2).toFixed(3)) : 0;

    const mod: HabitatModule = {
      id: modId,
      name: room.name || `Module ${idx + 1}`,
      shape: room.shape,
      position: [Number(room.xM.toFixed(2)), 0, Number(room.zM.toFixed(2))],
      rotation: [0, yaw, 0],
      length: Number(clamp(modLength, 2.8, 15.0).toFixed(2)),
      radius: modRadius,
      connections: [],
    };
    modules.push(mod);

    // Place a cleanly fitted functional zone inside one side of the module's translation corridor
    const meta = ZONE_META[room.assignedType];
    const zLen = Number(clamp(mod.length - 0.9, 1.2, 6.0).toFixed(2));
    const zW = Number(clamp(mod.radius * 0.48, 0.75, 2.1).toFixed(2));
    const zH = Number(clamp(mod.radius * 0.85, 1.1, 2.2).toFixed(2));
    const offsetZ = Math.max(0.7, mod.radius - wallMargin - zW * 0.5 - 0.08);
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const zoneWorldX = mod.position[0] + offsetZ * sin;
    const zoneWorldZ = mod.position[2] + offsetZ * cos;

    const defaultLabel = meta.label;
    const isCustomName =
      Boolean(room.name.trim()) &&
      room.name.trim().toLowerCase() !== defaultLabel.toLowerCase();

    zones.push({
      id: `zone-bp-${idx + 1}`,
      name: room.name.trim() || defaultLabel,
      customLabel: isCustomName ? room.name.trim() : undefined,
      customColor: room.customColor || meta.color,
      isCustom: isCustomName,
      type: room.assignedType,
      moduleId: modId,
      position: [Number(zoneWorldX.toFixed(2)), 0, Number(zoneWorldZ.toFixed(2))],
      rotation: [0, yaw, 0],
      dimensions: [zLen, zH, zW],
      volume: Number((zLen * zH * zW).toFixed(2)),
      noiseClass: meta.noiseClass,
    });
  });

  // Create inter-module connections & hatches
  const modMap = new Map(modules.map((m) => [m.id, m]));
  const connSet = new Set<string>();

  for (const c of connections) {
    const mAId = roomToModId.get(c.roomAId);
    const mBId = roomToModId.get(c.roomBId);
    if (!mAId || !mBId || mAId === mBId) continue;
    const key = mAId < mBId ? `${mAId}::${mBId}` : `${mBId}::${mAId}`;
    if (connSet.has(key)) continue;
    connSet.add(key);

    const modA = modMap.get(mAId)!;
    const modB = modMap.get(mBId)!;
    modA.connections.push(mBId);
    modB.connections.push(mAId);

    hatches.push({
      id: `hatch-bp-${connSet.size}`,
      label: `${modA.name} ↔ ${modB.name}`,
      moduleAId: mAId,
      moduleBId: mBId,
      position: [
        Number(((modA.position[0] + modB.position[0]) * 0.5).toFixed(2)),
        0,
        Number(((modA.position[2] + modB.position[2]) * 0.5).toFixed(2)),
      ],
      isExit: false,
    });
  }

  // Ensure every connected component has at least one green EVA Exit (dual exits on multi-module)
  const sortedByX = [...modules].sort((a, b) => a.position[0] - b.position[0]);
  const exitCandidates =
    sortedByX.length >= 2
      ? [sortedByX[0], sortedByX[sortedByX.length - 1]]
      : [sortedByX[0]];

  exitCandidates.forEach((mod, i) => {
    const dirSign = i === 0 ? -1 : 1;
    const yaw = mod.rotation[1] || 0;
    const localEndX = dirSign * (mod.length * 0.5);
    const hx = mod.position[0] + localEndX * Math.cos(yaw);
    const hz = mod.position[2] - localEndX * Math.sin(yaw);
    hatches.push({
      id: `hatch-bp-exit-${i + 1}`,
      label: i === 0 ? 'Primary EVA Exit' : 'Redundant EVA Exit',
      moduleAId: mod.id,
      moduleBId: null,
      position: [Number(hx.toFixed(2)), 0, Number(hz.toFixed(2))],
      isExit: true,
    });
  });

  const requiredZones = Array.from(new Set(zones.map((z) => z.type)));
  const avgLen =
    modules.reduce((acc, m) => acc + m.length, 0) / Math.max(1, modules.length);
  const avgRad =
    modules.reduce((acc, m) => acc + m.radius, 0) / Math.max(1, modules.length);

  const layout: HabitatLayout = {
    id: `layout-bp-${Date.now().toString(36)}`,
    name: planTitle.trim() || 'Blueprint Habitat',
    strategy: 'custom',
    mission: {
      ...baseMission,
      habitatShape: modules.length > 1 ? 'modular_station' : 'single_cylinder',
      moduleCount: modules.length,
      moduleLength: Number(avgLen.toFixed(1)),
      moduleRadius: Number(avgRad.toFixed(2)),
      requiredZones:
        requiredZones.length > 0 ? requiredZones : baseMission.requiredZones,
    },
    modules,
    zones,
    hatches,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    version: 1,
  };

  // Run validation once to verify integrity before returning
  validateHabitatLayout(layout);
  return layout;
}
