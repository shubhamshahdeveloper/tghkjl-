import * as THREE from 'three';
import { moduleLocalToWorld } from '../../engine/geometry';
import type { HabitatLayout, HabitatModule, Vec3 } from '../../types/habitat';

export const ASTRONAUT_HEIGHT_M = 1.7;

/**
 * Computes the world position and Y rotation to place the 1.70 m astronaut scale figure
 * floating cleanly inside the primary habitat module corridor, avoiding all equipment zones and walls.
 */
export function getAstronautPlacement(layout: HabitatLayout): {
  position: Vec3;
  rotationY: number;
  module: HabitatModule | null;
} {
  const targetMod =
    layout.modules.find((m) => m.id === 'mod-hab') ||
    layout.modules.find((m) => m.shape === 'cylinder') ||
    layout.modules.find((m) => m.shape === 'node') ||
    layout.modules[0] ||
    null;

  if (!targetMod) {
    return { position: [0, 0, 0], rotationY: 0, module: null };
  }

  const floorTopY =
    targetMod.shape === 'node'
      ? -targetMod.radius * 0.75 + 0.04
      : -targetMod.radius * 0.52 + 0.03;

  // Float slightly above deck so full 1.70 m height stays centered inside the ~4.20 m inner diameter
  const floatY = floorTopY + 0.14;
  const maxSafeX = Math.max(0.2, targetMod.length * 0.5 - 1.15);
  const modZones = layout.zones.filter((z) => z.moduleId === targetMod.id);

  const candidates = [0, 1.1, -1.1, 1.85, -1.85, 0.55, -0.55].filter(
    (x) => Math.abs(x) <= maxSafeX
  );
  if (candidates.length === 0) candidates.push(0);

  let bestX = candidates[0];
  let bestClearance = -Infinity;

  for (const cx of candidates) {
    const worldCandidate = moduleLocalToWorld([cx, floatY, 0], targetMod);
    let minMargin = Infinity;

    for (const z of modZones) {
      const dx = Math.max(0, Math.abs(worldCandidate[0] - z.position[0]) - z.dimensions[0] * 0.5);
      const dz = Math.max(0, Math.abs(worldCandidate[2] - z.position[2]) - z.dimensions[2] * 0.5);
      const dist2D = Math.hypot(dx, dz);
      if (dist2D < minMargin) minMargin = dist2D;
    }

    if (modZones.length === 0) {
      minMargin = 1.0;
    }

    if (minMargin > bestClearance) {
      bestClearance = minMargin;
      bestX = cx;
    }
  }

  const worldPos = moduleLocalToWorld([bestX, floatY, 0], targetMod);
  const rotationY = (targetMod.rotation[1] || 0) + 0.32;

  return {
    position: worldPos,
    rotationY,
    module: targetMod,
  };
}

/**
 * Builds a realistic multi-part 1.70 m EMU astronaut figure in meters,
 * pivoted at boot soles (y = 0.00 m) with helmet crown at exact y = 1.70 m.
 */
export function buildAstronautGroup(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'AstronautScale170';

  const suitWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xeceae4,
    roughness: 0.68,
    metalness: 0.08,
  });

  const jointFabricMat = new THREE.MeshStandardMaterial({
    color: 0xc2beb2,
    roughness: 0.85,
    metalness: 0.05,
  });

  const trimAccentMat = new THREE.MeshStandardMaterial({
    color: 0xc8b88a,
    roughness: 0.45,
    metalness: 0.25,
  });

  const metalRingMat = new THREE.MeshStandardMaterial({
    color: 0x7c7a74,
    roughness: 0.3,
    metalness: 0.84,
  });

  const darkBootMat = new THREE.MeshStandardMaterial({
    color: 0x262624,
    roughness: 0.75,
    metalness: 0.15,
  });

  const visorMat = new THREE.MeshPhysicalMaterial({
    color: 0xd4a950,
    roughness: 0.12,
    metalness: 0.92,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });

  const gaugeMat = new THREE.LineBasicMaterial({
    color: 0xc8b88a,
    transparent: true,
    opacity: 0.82,
  });

  // 1. Boots (y = 0.00 to 0.09 m)
  [-0.105, 0.105].forEach((lx) => {
    const bootSole = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.04, 0.22), darkBootMat);
    bootSole.position.set(lx, 0.02, 0.03);
    bootSole.castShadow = true;
    root.add(bootSole);

    const ankle = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.062, 0.07, 12), suitWhiteMat);
    ankle.position.set(lx, 0.065, 0.0);
    ankle.castShadow = true;
    root.add(ankle);

    // 2. Lower legs (y = 0.10 to 0.48 m)
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.056, 0.38, 12), suitWhiteMat);
    shin.position.set(lx, 0.29, 0.0);
    shin.castShadow = true;
    root.add(shin);

    // 3. Knee joint bellows
    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 10), jointFabricMat);
    knee.position.set(lx, 0.48, 0.01);
    root.add(knee);

    // 4. Thighs (y = 0.48 to 0.85 m)
    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.066, 0.37, 12), suitWhiteMat);
    thigh.position.set(lx, 0.665, 0.0);
    thigh.castShadow = true;
    root.add(thigh);
  });

  // 5. Pelvis / Waist Bearing Assembly (y = 0.84 to 0.95 m)
  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.175, 0.13, 16), suitWhiteMat);
  pelvis.scale.set(1.05, 1, 0.78);
  pelvis.position.set(0, 0.895, 0);
  pelvis.castShadow = true;
  root.add(pelvis);

  const waistRing = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.016, 8, 20), metalRingMat);
  waistRing.rotation.x = Math.PI / 2;
  waistRing.scale.set(1.08, 0.8, 1);
  waistRing.position.set(0, 0.955, 0);
  root.add(waistRing);

  // 6. Hard Upper Torso (HUT) (y = 0.96 to 1.38 m)
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.195, 0.17, 0.42, 16), suitWhiteMat);
  torso.scale.set(1.12, 1, 0.76);
  torso.position.set(0, 1.17, 0);
  torso.castShadow = true;
  root.add(torso);

  // Commander gold/khaki stripe on torso & legs
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.36, 0.27), trimAccentMat);
  stripe.position.set(-0.19, 1.17, 0);
  root.add(stripe);

  // 7. Chest Display & Control Module (DCM)
  const dcm = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.16, 0.075), jointFabricMat);
  dcm.position.set(0, 1.18, 0.155);
  dcm.castShadow = true;
  root.add(dcm);

  const dcmPlate = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.015), darkBootMat);
  dcmPlate.position.set(0, 1.19, 0.195);
  root.add(dcmPlate);

  // 8. Portable Life Support System (PLSS) backpack
  const plss = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.48, 0.17), suitWhiteMat);
  plss.position.set(0, 1.2, -0.175);
  plss.castShadow = true;
  root.add(plss);

  const plssTrim = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.18), metalRingMat);
  plssTrim.position.set(0, 1.4, -0.175);
  root.add(plssTrim);

  // 9. Arms (shoulders, upper arms, forearms, gloves)
  [-1, 1].forEach((side) => {
    const sx = side * 0.24;
    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.072, 12, 10), jointFabricMat);
    shoulder.position.set(sx, 1.32, 0);
    root.add(shoulder);

    const upperArm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.056, 0.05, 0.25, 10),
      suitWhiteMat
    );
    upperArm.position.set(sx + side * 0.025, 1.18, 0.01);
    upperArm.rotation.z = side * 0.14;
    upperArm.castShadow = true;
    root.add(upperArm);

    const forearm = new THREE.Mesh(
      new THREE.CylinderGeometry(0.048, 0.042, 0.23, 10),
      suitWhiteMat
    );
    forearm.position.set(sx + side * 0.045, 0.98, 0.055);
    forearm.rotation.x = -0.35;
    forearm.rotation.z = side * 0.06;
    forearm.castShadow = true;
    root.add(forearm);

    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.044, 10, 8), darkBootMat);
    glove.position.set(sx + side * 0.05, 0.87, 0.1);
    root.add(glove);
  });

  // 10. Neck disconnect ring (y = 1.38 to 1.42 m)
  const neckRing = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.018, 8, 20), metalRingMat);
  neckRing.rotation.x = Math.PI / 2;
  neckRing.position.set(0, 1.395, 0.01);
  root.add(neckRing);

  // 11. EMU Helmet & Gold Reflective Visor (center y = 1.56 m, radius = 0.14 m => crown = 1.70 m exact!)
  const helmetRadius = 0.14;
  const helmetShell = new THREE.Mesh(
    new THREE.SphereGeometry(helmetRadius, 20, 16),
    suitWhiteMat
  );
  helmetShell.position.set(0, 1.56, 0.01);
  helmetShell.castShadow = true;
  root.add(helmetShell);

  const visor = new THREE.Mesh(
    new THREE.SphereGeometry(helmetRadius * 0.96, 20, 14, -Math.PI * 0.38, Math.PI * 0.76, Math.PI * 0.2, Math.PI * 0.56),
    visorMat
  );
  visor.position.set(0, 1.56, 0.022);
  visor.rotation.y = Math.PI * 0.5; // Face +Z
  root.add(visor);

  // 12. Subtle 1.70 m vertical scale gauge line beside astronaut
  const gaugePoints = [
    new THREE.Vector3(0.42, 0, 0),
    new THREE.Vector3(0.42, ASTRONAUT_HEIGHT_M, 0),
    new THREE.Vector3(0.36, ASTRONAUT_HEIGHT_M, 0),
    new THREE.Vector3(0.48, ASTRONAUT_HEIGHT_M, 0),
    new THREE.Vector3(0.36, 0, 0),
    new THREE.Vector3(0.48, 0, 0),
    new THREE.Vector3(0.39, 1.0, 0),
    new THREE.Vector3(0.45, 1.0, 0),
  ];
  const gaugeGeo = new THREE.BufferGeometry().setFromPoints([
    gaugePoints[0],
    gaugePoints[1],
    gaugePoints[2],
    gaugePoints[3],
    gaugePoints[4],
    gaugePoints[5],
    gaugePoints[6],
    gaugePoints[7],
  ]);
  const gaugeLines = new THREE.LineSegments(gaugeGeo, gaugeMat);
  root.add(gaugeLines);

  return root;
}
