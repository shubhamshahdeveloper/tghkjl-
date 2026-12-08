import type {
  HabitatHatch,
  HabitatLayout,
  HabitatModule,
  HabitatZone,
  LayoutStrategy,
  MissionConfig,
  Vec3,
  ZoneType,
} from '../types/habitat';
import { ZONE_META } from './rulesEngine';

export const DEFAULT_SAMPLE_MISSION: MissionConfig = {
  id: 'mission-alpha-4',
  name: 'Orbital Research Outpost Alpha',
  crewSize: 4,
  missionDays: 180,
  habitatShape: 'modular_station',
  moduleLength: 8.2,
  moduleRadius: 2.18,
  moduleCount: 3,
  requiredZones: [
    'sleep',
    'hygiene',
    'food',
    'exercise',
    'work',
    'medical',
    'storage',
  ],
  notes:
    'Microgravity LEO/Cis-Lunar orbital laboratory for 4 crew over a 180-day increment. Prioritizes acoustic sleep isolation and dual-hatch evacuation.',
};

interface BaySlot {
  moduleId: string;
  localPos: Vec3;
  maxDims: Vec3;
  quietScore: number; // higher = quieter end of station
  exitProximity: number; // higher = closer to exit
}

function buildStationArchitecture(
  mission: MissionConfig,
  strategy: LayoutStrategy
): {
  modules: HabitatModule[];
  hatches: HabitatHatch[];
  baySlots: BaySlot[];
} {
  const len = Math.max(5.5, Math.min(12, mission.moduleLength));
  const rad =
    strategy === 'crew_comfort'
      ? Math.max(2.18, mission.moduleRadius)
      : strategy === 'space_efficient'
      ? Math.max(1.95, mission.moduleRadius - 0.12)
      : Math.max(2.1, mission.moduleRadius);

  const modules: HabitatModule[] = [];
  const hatches: HabitatHatch[] = [];
  const baySlots: BaySlot[] = [];

  if (mission.habitatShape === 'single_cylinder' || mission.moduleCount <= 1) {
    const singleLen = Math.max(len, 9.6);
    const singleRad = Math.max(rad, 2.3);
    const modId = 'mod-core';

    modules.push({
      id: modId,
      name: 'Core Habitation Cylinder',
      shape: 'cylinder',
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      length: singleLen,
      radius: singleRad,
      connections: ['mod-dock-fwd', 'mod-eclss-aft'],
    });

    modules.push({
      id: 'mod-dock-fwd',
      name: 'Forward Docking Airlock',
      shape: 'docking_port',
      position: [-(singleLen / 2 + 1.1), 0, 0],
      rotation: [0, 0, 0],
      length: 2.2,
      radius: 1.35,
      connections: [modId],
    });

    modules.push({
      id: 'mod-eclss-aft',
      name: 'Aft ECLSS Life-Support Unit',
      shape: 'life_support',
      position: [singleLen / 2 + 1.2, 0, 0],
      rotation: [0, 0, 0],
      length: 2.4,
      radius: 1.55,
      connections: [modId],
    });

    hatches.push({
      id: 'hatch-fwd-core',
      label: 'Forward Airlock Hatch',
      moduleAId: 'mod-dock-fwd',
      moduleBId: modId,
      position: [-singleLen / 2, 0, 0],
      isExit: false,
    });

    hatches.push({
      id: 'hatch-exit-fwd',
      label: 'Primary Docking Exit',
      moduleAId: 'mod-dock-fwd',
      moduleBId: null,
      position: [-(singleLen / 2 + 2.2), 0, 0],
      isExit: true,
    });

    hatches.push({
      id: 'hatch-aft-eclss',
      label: 'Aft ECLSS Hatch',
      moduleAId: modId,
      moduleBId: 'mod-eclss-aft',
      position: [singleLen / 2, 0, 0],
      isExit: false,
    });

    hatches.push({
      id: 'hatch-exit-aft',
      label: 'Aft EVA Hatch',
      moduleAId: 'mod-eclss-aft',
      moduleBId: null,
      position: [singleLen / 2 + 2.4, 0, 0],
      isExit: true,
    });

    // 8 rack bays along left (-Z) and right (+Z) sides of single cylinder
    const xPositions = [
      -singleLen * 0.34,
      -singleLen * 0.11,
      singleLen * 0.11,
      singleLen * 0.34,
    ];
    const zOffset = singleRad * 0.56;
    const bayLen = Math.min(2.2, singleLen / 4.4);
    const bayW = Math.min(1.35, singleRad * 0.55);
    const bayH = Math.min(1.65, singleRad * 0.72);

    xPositions.forEach((xp, idx) => {
      baySlots.push({
        moduleId: modId,
        localPos: [xp, 0, -zOffset],
        maxDims: [bayLen, bayH, bayW],
        quietScore: idx === 0 ? 10 : idx === 1 ? 6 : idx === 2 ? 3 : 1,
        exitProximity: idx === 0 || idx === 3 ? 9 : 4,
      });
      baySlots.push({
        moduleId: modId,
        localPos: [xp, 0, zOffset],
        maxDims: [bayLen, bayH, bayW],
        quietScore: idx === 0 ? 9 : idx === 1 ? 5 : idx === 2 ? 2 : 0,
        exitProximity: idx === 0 || idx === 3 ? 8 : 3,
      });
    });

    return { modules, hatches, baySlots };
  }

  // Modular station architecture:
  // Central Hub Node at (0,0,0)
  // Quiet Habitation Module at (-X)
  // Lab & Exercise Module at (+X)
  // Optional Science / Logistics Module at (+Z) if moduleCount >= 3
  // Docking Port at (-Z) and Life-Support Unit at far (+X)
  const nodeHalf = 1.9;
  const nodeId = 'mod-node';
  const habId = 'mod-hab';
  const labId = 'mod-lab';
  const dockId = 'mod-dock';
  const eclssId = 'mod-eclss';

  const habX = -(nodeHalf + len / 2);
  const labX = nodeHalf + len / 2;

  const nodeConns = [habId, labId, dockId];
  if (mission.moduleCount >= 3) {
    nodeConns.push('mod-radial');
  }

  modules.push({
    id: nodeId,
    name: 'Central Hub Node',
    shape: 'node',
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    length: nodeHalf * 2,
    radius: rad * 0.96,
    connections: nodeConns,
  });

  modules.push({
    id: habId,
    name: 'Forward Crew Quarters Module',
    shape: 'cylinder',
    position: [habX, 0, 0],
    rotation: [0, 0, 0],
    length: len,
    radius: rad,
    connections: [nodeId, 'mod-dock-fwd'],
  });

  modules.push({
    id: labId,
    name: 'Aft Science & Countermeasures Module',
    shape: 'cylinder',
    position: [labX, 0, 0],
    rotation: [0, 0, 0],
    length: len,
    radius: rad,
    connections: [nodeId, eclssId],
  });

  modules.push({
    id: dockId,
    name: 'Port Docking Airlock',
    shape: 'docking_port',
    position: [0, 0, -(nodeHalf + 1.15)],
    rotation: [0, Math.PI / 2, 0],
    length: 2.3,
    radius: 1.35,
    connections: [nodeId],
  });

  modules.push({
    id: 'mod-dock-fwd',
    name: 'Forward Emergency Airlock',
    shape: 'docking_port',
    position: [habX - len / 2 - 1.1, 0, 0],
    rotation: [0, 0, 0],
    length: 2.2,
    radius: 1.35,
    connections: [habId],
  });

  modules.push({
    id: eclssId,
    name: 'Aft ECLSS Life-Support Unit',
    shape: 'life_support',
    position: [labX + len / 2 + 1.25, 0, 0],
    rotation: [0, 0, 0],
    length: 2.5,
    radius: 1.55,
    connections: [labId],
  });

  if (mission.moduleCount >= 3) {
    const radialLen = Math.max(5.8, len * 0.78);
    modules.push({
      id: 'mod-radial',
      name: 'Starboard Logistics & Galley Node',
      shape: 'cylinder',
      position: [0, 0, nodeHalf + radialLen / 2],
      rotation: [0, Math.PI / 2, 0],
      length: radialLen,
      radius: rad * 0.95,
      connections: [nodeId],
    });

    hatches.push({
      id: 'hatch-node-radial',
      label: 'Starboard Module Hatch',
      moduleAId: nodeId,
      moduleBId: 'mod-radial',
      position: [0, 0, nodeHalf],
      isExit: false,
    });
  }

  // Inter-module & Exit hatches
  hatches.push(
    {
      id: 'hatch-node-hab',
      label: 'Forward Habitation Hatch',
      moduleAId: nodeId,
      moduleBId: habId,
      position: [-nodeHalf, 0, 0],
      isExit: false,
    },
    {
      id: 'hatch-node-lab',
      label: 'Aft Lab Hatch',
      moduleAId: nodeId,
      moduleBId: labId,
      position: [nodeHalf, 0, 0],
      isExit: false,
    },
    {
      id: 'hatch-node-dock',
      label: 'Port Airlock Hatch',
      moduleAId: nodeId,
      moduleBId: dockId,
      position: [0, 0, -nodeHalf],
      isExit: false,
    },
    {
      id: 'hatch-exit-port',
      label: 'Primary Docking Exit',
      moduleAId: dockId,
      moduleBId: null,
      position: [0, 0, -(nodeHalf + 2.3)],
      isExit: true,
    },
    {
      id: 'hatch-hab-fwd-dock',
      label: 'Forward Airlock Hatch',
      moduleAId: habId,
      moduleBId: 'mod-dock-fwd',
      position: [habX - len / 2, 0, 0],
      isExit: false,
    },
    {
      id: 'hatch-exit-fwd',
      label: 'Forward Emergency EVA Exit',
      moduleAId: 'mod-dock-fwd',
      moduleBId: null,
      position: [habX - len / 2 - 2.2, 0, 0],
      isExit: true,
    },
    {
      id: 'hatch-lab-eclss',
      label: 'Aft ECLSS Hatch',
      moduleAId: labId,
      moduleBId: eclssId,
      position: [labX + len / 2, 0, 0],
      isExit: false,
    }
  );

  if (strategy === 'safety_focused') {
    hatches.push({
      id: 'hatch-exit-aft',
      label: 'Aft Contingency EVA Exit',
      moduleAId: eclssId,
      moduleBId: null,
      position: [labX + len / 2 + 2.5, 0, 0],
      isExit: true,
    });
  }

  if (mission.moduleCount >= 4) {
    const branchLen = Math.max(5.5, len * 0.72);
    const branchRad = rad * 0.94;
    modules.push({
      id: 'mod-branch-hab',
      name: 'Forward Port Research Branch',
      shape: 'cylinder',
      position: [habX, 0, -(rad + branchLen / 2)],
      rotation: [0, Math.PI / 2, 0],
      length: branchLen,
      radius: branchRad,
      connections: [habId],
    });
    hatches.push({
      id: 'hatch-hab-branch',
      label: 'Forward Research Branch Hatch',
      moduleAId: habId,
      moduleBId: 'mod-branch-hab',
      position: [habX, 0, -rad],
      isExit: false,
    });
  }

  if (mission.moduleCount >= 5) {
    const branchLen = Math.max(5.5, len * 0.72);
    const branchRad = rad * 0.94;
    modules.push({
      id: 'mod-branch-lab',
      name: 'Aft Starboard Payload Bay',
      shape: 'cylinder',
      position: [labX, 0, rad + branchLen / 2],
      rotation: [0, Math.PI / 2, 0],
      length: branchLen,
      radius: branchRad,
      connections: [labId],
    });
    hatches.push({
      id: 'hatch-lab-branch',
      label: 'Aft Payload Bay Hatch',
      moduleAId: labId,
      moduleBId: 'mod-branch-lab',
      position: [labX, 0, rad],
      isExit: false,
    });
  }

  if (mission.moduleCount >= 6) {
    const branchLen = Math.max(5.5, len * 0.72);
    const branchRad = rad * 0.94;
    modules.push({
      id: 'mod-branch-lab-port',
      name: 'Aft Port Logistics Bay',
      shape: 'cylinder',
      position: [labX, 0, -(rad + branchLen / 2)],
      rotation: [0, Math.PI / 2, 0],
      length: branchLen,
      radius: branchRad,
      connections: [labId],
    });
    hatches.push({
      id: 'hatch-lab-branch-port',
      label: 'Aft Logistics Bay Hatch',
      moduleAId: labId,
      moduleBId: 'mod-branch-lab-port',
      position: [labX, 0, -rad],
      isExit: false,
    });
  }

  // Generate clean rack bay slots along each cylinder's port (-Z) & starboard (+Z) walls
  const zOff = rad * 0.56;
  const bayW = Math.min(1.4, rad * 0.5);
  const bayH = Math.min(1.65, rad * 0.68);
  const xStep = len * 0.24;

  // Hab module slots (quiet zone)
  [-xStep, xStep].forEach((lx, i) => {
    baySlots.push({
      moduleId: habId,
      localPos: [lx, 0, -zOff],
      maxDims: [Math.min(2.6, len * 0.34), bayH, bayW],
      quietScore: i === 0 ? 10 : 8,
      exitProximity: i === 0 ? 8 : 5,
    });
    baySlots.push({
      moduleId: habId,
      localPos: [lx, 0, zOff],
      maxDims: [Math.min(2.6, len * 0.34), bayH, bayW],
      quietScore: i === 0 ? 9 : 7,
      exitProximity: i === 0 ? 7 : 5,
    });
  });

  // Lab module slots (loud zone)
  [-xStep, xStep].forEach((lx, i) => {
    baySlots.push({
      moduleId: labId,
      localPos: [lx, 0, -zOff],
      maxDims: [Math.min(2.6, len * 0.34), bayH, bayW],
      quietScore: i === 0 ? 3 : 1,
      exitProximity: i === 0 ? 5 : 3,
    });
    baySlots.push({
      moduleId: labId,
      localPos: [lx, 0, zOff],
      maxDims: [Math.min(2.6, len * 0.34), bayH, bayW],
      quietScore: i === 0 ? 2 : 0,
      exitProximity: i === 0 ? 4 : 2,
    });
  });

  // Node corner slots (high exit proximity, moderate quiet, clear of Z=±1.9 hatches)
  baySlots.push({
    moduleId: nodeId,
    localPos: [-1.05, 0, 1.0],
    maxDims: [1.3, Math.min(1.45, rad * 0.68), 1.1],
    quietScore: 6,
    exitProximity: 10,
  });
  baySlots.push({
    moduleId: nodeId,
    localPos: [1.05, 0, 1.0],
    maxDims: [1.3, Math.min(1.45, rad * 0.68), 1.1],
    quietScore: 5,
    exitProximity: 10,
  });

  // Radial module slots if present
  if (mission.moduleCount >= 3) {
    const radialMod = modules.find((m) => m.id === 'mod-radial')!;
    const rStep = radialMod.length * 0.24;
    const rZ = radialMod.radius * 0.55;
    [-rStep, rStep].forEach((lx) => {
      baySlots.push({
        moduleId: 'mod-radial',
        localPos: [lx, 0, -rZ],
        maxDims: [Math.min(2.2, radialMod.length * 0.34), bayH * 0.92, bayW * 0.92],
        quietScore: 5,
        exitProximity: 6,
      });
      baySlots.push({
        moduleId: 'mod-radial',
        localPos: [lx, 0, rZ],
        maxDims: [Math.min(2.2, radialMod.length * 0.34), bayH * 0.92, bayW * 0.92],
        quietScore: 5,
        exitProximity: 6,
      });
    });
  }

  return { modules, hatches, baySlots };
}

function slotToWorld(slot: BaySlot, mod: HabitatModule): Vec3 {
  const yaw = mod.rotation[1] || 0;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return [
    Number((mod.position[0] + slot.localPos[0] * cos + slot.localPos[2] * sin).toFixed(2)),
    Number((mod.position[1] + slot.localPos[1]).toFixed(2)),
    Number((mod.position[2] - slot.localPos[0] * sin + slot.localPos[2] * cos).toFixed(2)),
  ];
}

function createZoneInSlot(
  type: ZoneType,
  slot: BaySlot,
  mod: HabitatModule,
  strategy: LayoutStrategy,
  mission: MissionConfig,
  index: number
): HabitatZone {
  const meta = ZONE_META[type];
  const [defX, defY, defZ] = meta.defaultDimensions;
  const crewScale = Math.min(1.22, Math.max(0.88, 0.86 + mission.crewSize * 0.04));

  const lx = Number(Math.max(0.65, Math.min(slot.maxDims[0], defX * crewScale)).toFixed(2));
  const ly = Number(Math.max(0.65, Math.min(slot.maxDims[1], defY)).toFixed(2));
  const lz = Number(Math.max(0.65, Math.min(slot.maxDims[2], defZ)).toFixed(2));
  const worldPos = slotToWorld(slot, mod);

  const sharedWith: ZoneType[] | undefined =
    strategy === 'space_efficient' && type === 'food'
      ? ['work']
      : strategy === 'space_efficient' && type === 'storage'
      ? ['work']
      : undefined;

  return {
    id: `zone-${type}-${index + 1}`,
    name: meta.label,
    type,
    moduleId: mod.id,
    position: worldPos,
    rotation: [0, mod.rotation[1] || 0, 0],
    dimensions: [lx, ly, lz],
    volume: Number((lx * ly * lz).toFixed(2)),
    noiseClass: meta.noiseClass,
    sharedWith,
  };
}

export function generateLayoutVariant(
  mission: MissionConfig,
  strategy: LayoutStrategy
): HabitatLayout {
  const { modules, hatches, baySlots } = buildStationArchitecture(mission, strategy);
  const modMap = new Map(modules.map((m) => [m.id, m]));

  // Order slots carefully by strategy so every generated layout is valid,
  // distinct, and reflects its optimization priority.
  const required =
    mission.requiredZones.length > 0
      ? mission.requiredZones
      : (['sleep', 'hygiene', 'food', 'exercise', 'work', 'medical', 'storage'] as ZoneType[]);

  const usedSlots = new Set<number>();
  const zones: HabitatZone[] = [];

  const pickBestSlot = (scorer: (slot: BaySlot, idx: number) => number): number => {
    let bestIdx = -1;
    let bestScore = -Infinity;
    baySlots.forEach((slot, idx) => {
      if (usedSlots.has(idx)) return;
      const s = scorer(slot, idx);
      if (s > bestScore) {
        bestScore = s;
        bestIdx = idx;
      }
    });
    if (bestIdx >= 0) usedSlots.add(bestIdx);
    return bestIdx;
  };

  // Priority placement order:
  // 1. Sleep (highest quietScore)
  // 2. Exercise (lowest quietScore -> farthest from Sleep!)
  // 3. Medical (highest exitProximity, away from Exercise)
  // 4. Hygiene (isolated from Food, moderate quiet)
  // 5. Food (separate from Hygiene & Medical)
  // 6. Work (aft lab / near Food in space_efficient)
  // 7. Storage (buffer between Sleep and Work/Exercise)
  const order: ZoneType[] = ['sleep', 'exercise', 'medical', 'hygiene', 'food', 'work', 'storage'].filter(
    (z) => required.includes(z as ZoneType)
  ) as ZoneType[];

  order.forEach((zType, idx) => {
    let slotIdx = -1;
    if (zType === 'sleep') {
      slotIdx = pickBestSlot((s) => s.quietScore * 10 + (s.moduleId === 'mod-hab' ? 20 : 0));
    } else if (zType === 'exercise') {
      slotIdx = pickBestSlot(
        (s) => (10 - s.quietScore) * 10 + (s.moduleId === 'mod-lab' ? 25 : 0)
      );
    } else if (zType === 'medical') {
      slotIdx = pickBestSlot((s) => {
        const modBoost =
          strategy === 'safety_focused' && s.moduleId === 'mod-node'
            ? 30
            : s.moduleId === 'mod-hab'
            ? 12
            : 0;
        return s.exitProximity * 8 + s.quietScore * 3 + modBoost;
      });
    } else if (zType === 'hygiene') {
      slotIdx = pickBestSlot((s) => {
        const modBoost = s.moduleId === 'mod-hab' ? 15 : s.moduleId === 'mod-lab' ? 8 : 0;
        return s.quietScore * 4 + modBoost;
      });
    } else if (zType === 'food') {
      slotIdx = pickBestSlot((s) => {
        const radialBoost = s.moduleId === 'mod-radial' ? 35 : 0;
        const labBoost =
          strategy === 'space_efficient' && s.moduleId === 'mod-lab' ? 15 : 0;
        return radialBoost + labBoost + (10 - Math.abs(s.quietScore - 5)) * 4;
      });
    } else if (zType === 'work') {
      slotIdx = pickBestSlot((s) => {
        const labBoost = s.moduleId === 'mod-lab' ? 25 : 0;
        const radialBoost =
          strategy === 'space_efficient' && s.moduleId === 'mod-radial' ? 20 : 0;
        return labBoost + radialBoost + (10 - s.quietScore) * 3;
      });
    } else {
      // storage acts as buffer
      slotIdx = pickBestSlot((s) => s.quietScore * 3 + s.exitProximity);
    }

    if (slotIdx >= 0) {
      const slot = baySlots[slotIdx];
      const mod = modMap.get(slot.moduleId)!;
      zones.push(createZoneInSlot(zType, slot, mod, strategy, mission, idx));
    }
  });

  const strategyLabels: Record<LayoutStrategy, string> = {
    space_efficient: 'Space-Efficient Layout',
    crew_comfort: 'Crew-Comfort Layout',
    safety_focused: 'Safety-Focused Layout',
  };

  const now = new Date().toISOString();
  return {
    id: `layout-${strategy}-${Date.now().toString(36)}`,
    name: `${mission.name} — ${strategyLabels[strategy]}`,
    strategy,
    mission,
    modules,
    zones,
    hatches,
    createdAt: now,
    updatedAt: now,
    version: 1,
  };
}

export function generateThreeLayouts(mission: MissionConfig): HabitatLayout[] {
  return [
    generateLayoutVariant(mission, 'space_efficient'),
    generateLayoutVariant(mission, 'crew_comfort'),
    generateLayoutVariant(mission, 'safety_focused'),
  ];
}
