import * as THREE from 'three';
import { ZONE_META } from '../../engine/rulesEngine';
import type { HabitatModule, ZoneType } from '../../types/habitat';

export interface InteriorKitAssets {
  panelColorTex: THREE.CanvasTexture;
  panelBumpTex: THREE.CanvasTexture;
  fabricTex: THREE.CanvasTexture;
  bedMattressColorTex: THREE.CanvasTexture;
  bedMattressBumpTex: THREE.CanvasTexture;
  bedQuiltColorTex: THREE.CanvasTexture;
  bedQuiltBumpTex: THREE.CanvasTexture;
  bedStrapTex: THREE.CanvasTexture;
  bedBrushedMetalTex: THREE.CanvasTexture;
  aoFloorTex: THREE.CanvasTexture;
  wallPanelMat: THREE.MeshStandardMaterial;
  rackFrameMat: THREE.MeshStandardMaterial;
  deckCompositeMat: THREE.MeshStandardMaterial;
  darkPolymerMat: THREE.MeshStandardMaterial;
  lightPolymerMat: THREE.MeshStandardMaterial;
  brushedMetalMat: THREE.MeshStandardMaterial;
  bedFrameMat: THREE.MeshStandardMaterial;
  bedHardwareMat: THREE.MeshStandardMaterial;
  bedMattressMat: THREE.MeshPhysicalMaterial;
  bedPillowMat: THREE.MeshPhysicalMaterial;
  bedBagMat: THREE.MeshPhysicalMaterial;
  bedStrapMat: THREE.MeshPhysicalMaterial;
  handrailMat: THREE.MeshStandardMaterial;
  cableMat: THREE.MeshStandardMaterial;
  fabricMat: THREE.MeshPhysicalMaterial;
  stripLightMat: THREE.MeshStandardMaterial;
  screenEmissiveMat: THREE.MeshStandardMaterial;
  aoFloorMat: THREE.MeshBasicMaterial;
  dispose: () => void;
}

function makePanelTextures(maxAnisotropy: number): {
  color: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  // Neutral warm off-white bulkhead base
  ctx.fillStyle = '#ECEAE4';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle acoustic micro-speckle
  for (let i = 0; i < 1600; i++) {
    const x = (i * 97) % 512;
    const y = (i * 193) % 512;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(236,234,228,0.22)' : 'rgba(124,122,116,0.12)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Modular rack bay panel seams & corner fastener sockets
  ctx.strokeStyle = '#B8B4AA';
  ctx.lineWidth = 3;
  for (let x = 0; x <= 512; x += 128) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 512);
    ctx.stroke();
  }
  for (let y = 0; y <= 512; y += 128) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  ctx.fillStyle = '#7C7A74';
  for (let x = 12; x < 512; x += 128) {
    for (let y = 12; y < 512; y += 128) {
      ctx.fillRect(x, y, 4, 4);
      ctx.fillRect(x + 100, y, 4, 4);
    }
  }

  const color = new THREE.CanvasTexture(c);
  color.colorSpace = THREE.SRGBColorSpace;
  color.wrapS = THREE.RepeatWrapping;
  color.wrapT = THREE.RepeatWrapping;
  color.anisotropy = maxAnisotropy;

  // Matching bump map for panel grooves
  const b = document.createElement('canvas');
  b.width = 512;
  b.height = 512;
  const bctx = b.getContext('2d')!;
  bctx.fillStyle = '#c8c8c8';
  bctx.fillRect(0, 0, 512, 512);
  bctx.strokeStyle = '#404040';
  bctx.lineWidth = 4;
  for (let x = 0; x <= 512; x += 128) {
    bctx.beginPath();
    bctx.moveTo(x, 0);
    bctx.lineTo(x, 512);
    bctx.stroke();
  }
  for (let y = 0; y <= 512; y += 128) {
    bctx.beginPath();
    bctx.moveTo(0, y);
    bctx.lineTo(512, y);
    bctx.stroke();
  }

  const bump = new THREE.CanvasTexture(b);
  bump.colorSpace = THREE.NoColorSpace;
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.anisotropy = maxAnisotropy;

  return { color, bump };
}

function makeFabricTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#D8D3C4';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle Nomex/ballistic weave diamond quilt
  ctx.strokeStyle = 'rgba(124, 122, 116, 0.25)';
  ctx.lineWidth = 1.5;
  for (let d = -256; d < 512; d += 24) {
    ctx.beginPath();
    ctx.moveTo(d, 0);
    ctx.lineTo(d + 256, 256);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(d, 256);
    ctx.lineTo(d + 256, 0);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function makeSoftAoFloorTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(10, 10, 9, 0.16)';
  ctx.fillRect(8, 8, 112, 112);
  ctx.fillStyle = 'rgba(10, 10, 9, 0.24)';
  ctx.fillRect(22, 22, 84, 84);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBedMattressTextures(maxAnisotropy: number): {
  color: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  // Crisp neutral warm-stone Nomex woven mattress canvas
  ctx.fillStyle = '#CFCAC0';
  ctx.fillRect(0, 0, 512, 512);

  // Fine twill textile grain
  ctx.strokeStyle = 'rgba(130, 126, 118, 0.16)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 512; i += 4) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(244, 242, 236, 0.22)';
  for (let j = 0; j < 512; j += 4) {
    ctx.beginPath();
    ctx.moveTo(0, j);
    ctx.lineTo(512, j);
    ctx.stroke();
  }

  // Subtle quilted mattress seam grid & tufted stitch dimples
  ctx.strokeStyle = 'rgba(105, 102, 95, 0.34)';
  ctx.lineWidth = 2;
  for (let x = 64; x < 512; x += 128) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 512);
    ctx.stroke();
  }
  for (let y = 64; y < 512; y += 128) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  const color = new THREE.CanvasTexture(c);
  color.colorSpace = THREE.SRGBColorSpace;
  color.wrapS = THREE.RepeatWrapping;
  color.wrapT = THREE.RepeatWrapping;
  color.anisotropy = maxAnisotropy;

  const b = document.createElement('canvas');
  b.width = 512;
  b.height = 512;
  const bctx = b.getContext('2d')!;
  bctx.fillStyle = '#d4d4d4';
  bctx.fillRect(0, 0, 512, 512);
  bctx.strokeStyle = '#929292';
  bctx.lineWidth = 1.5;
  for (let i = 0; i < 512; i += 4) {
    bctx.beginPath();
    bctx.moveTo(i, 0);
    bctx.lineTo(i, 512);
    bctx.stroke();
  }
  bctx.strokeStyle = '#525252';
  bctx.lineWidth = 4;
  for (let x = 64; x < 512; x += 128) {
    bctx.beginPath();
    bctx.moveTo(x, 0);
    bctx.lineTo(x, 512);
    bctx.stroke();
  }
  for (let y = 64; y < 512; y += 128) {
    bctx.beginPath();
    bctx.moveTo(0, y);
    bctx.lineTo(512, y);
    bctx.stroke();
  }

  const bump = new THREE.CanvasTexture(b);
  bump.colorSpace = THREE.NoColorSpace;
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.anisotropy = maxAnisotropy;

  return { color, bump };
}

function makeBedQuiltTextures(maxAnisotropy: number): {
  color: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  // ISS-inspired slate-olive technical ripstop Nomex sleeping bag shell
  ctx.fillStyle = '#4B5550';
  ctx.fillRect(0, 0, 512, 512);

  // Ripstop micro-grid
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 512; i += 8) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  // Horizontal insulated baffle stitch channels with soft gradient loft
  for (let y = 0; y < 512; y += 64) {
    const grad = ctx.createLinearGradient(0, y, 0, y + 64);
    grad.addColorStop(0, 'rgba(24, 28, 26, 0.28)');
    grad.addColorStop(0.2, 'rgba(255, 255, 255, 0.08)');
    grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.02)');
    grad.addColorStop(0.92, 'rgba(18, 22, 20, 0.25)');
    grad.addColorStop(1, 'rgba(18, 22, 20, 0.35)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, y, 512, 64);
  }

  // Subtle cross quilting stitches
  ctx.strokeStyle = 'rgba(30, 34, 32, 0.38)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 4]);
  for (let x = 85; x < 512; x += 170) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 512);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  const color = new THREE.CanvasTexture(c);
  color.colorSpace = THREE.SRGBColorSpace;
  color.wrapS = THREE.RepeatWrapping;
  color.wrapT = THREE.RepeatWrapping;
  color.anisotropy = maxAnisotropy;

  // Matching baffle loft bump texture
  const b = document.createElement('canvas');
  b.width = 512;
  b.height = 512;
  const bctx = b.getContext('2d')!;
  bctx.fillStyle = '#c8c8c8';
  bctx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 64) {
    const grad = bctx.createLinearGradient(0, y, 0, y + 64);
    grad.addColorStop(0, '#444444');
    grad.addColorStop(0.18, '#dcdcdc');
    grad.addColorStop(0.5, '#ffffff');
    grad.addColorStop(0.84, '#d8d8d8');
    grad.addColorStop(1, '#444444');
    bctx.fillStyle = grad;
    bctx.fillRect(0, y, 512, 64);
  }

  const bump = new THREE.CanvasTexture(b);
  bump.colorSpace = THREE.NoColorSpace;
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.anisotropy = maxAnisotropy;

  return { color, bump };
}

function makeStrapWebbingTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#25272B';
  ctx.fillRect(0, 0, 256, 64);

  // Subtle tan aerospace webbing center marker stripe
  ctx.fillStyle = '#8F856E';
  ctx.fillRect(0, 27, 256, 10);

  // Woven transverse ribs along strap webbing
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  for (let x = 0; x < 256; x += 4) {
    ctx.fillRect(x, 0, 2, 64);
  }
  ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
  for (let x = 2; x < 256; x += 4) {
    ctx.fillRect(x, 0, 2, 64);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function makeBrushedMetalTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#9c9c9c';
  ctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y += 2) {
    const shade = 132 + ((y * 37) % 44);
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.fillRect(0, y, 256, 1);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createRoundedRectShape(width: number, height: number, radius: number): THREE.Shape {
  const r = Math.min(radius, width * 0.45, height * 0.45);
  const hw = width * 0.5;
  const hh = height * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return shape;
}

export function createInteriorKitAssets(maxAnisotropy: number): InteriorKitAssets {
  const { color: panelColorTex, bump: panelBumpTex } = makePanelTextures(maxAnisotropy);
  const fabricTex = makeFabricTexture(maxAnisotropy);
  const { color: bedMattressColorTex, bump: bedMattressBumpTex } =
    makeBedMattressTextures(maxAnisotropy);
  const { color: bedQuiltColorTex, bump: bedQuiltBumpTex } =
    makeBedQuiltTextures(maxAnisotropy);
  const bedStrapTex = makeStrapWebbingTexture(maxAnisotropy);
  const bedBrushedMetalTex = makeBrushedMetalTexture(maxAnisotropy);
  const aoFloorTex = makeSoftAoFloorTexture();

  const wallPanelMat = new THREE.MeshStandardMaterial({
    map: panelColorTex,
    bumpMap: panelBumpTex,
    bumpScale: 0.015,
    color: 0xeceae4,
    roughness: 0.65,
    metalness: 0.1,
    side: THREE.DoubleSide,
  });

  const rackFrameMat = new THREE.MeshStandardMaterial({
    color: 0x98958c,
    metalness: 0.62,
    roughness: 0.38,
  });

  const deckCompositeMat = new THREE.MeshStandardMaterial({
    map: panelColorTex,
    bumpMap: panelBumpTex,
    bumpScale: 0.01,
    color: 0x2e2e2b,
    metalness: 0.22,
    roughness: 0.74,
  });

  const darkPolymerMat = new THREE.MeshStandardMaterial({
    color: 0x242422,
    metalness: 0.16,
    roughness: 0.7,
  });

  const lightPolymerMat = new THREE.MeshStandardMaterial({
    color: 0xd8d3c4,
    metalness: 0.06,
    roughness: 0.52,
  });

  const brushedMetalMat = new THREE.MeshStandardMaterial({
    color: 0x8e8b82,
    metalness: 0.82,
    roughness: 0.3,
  });

  const handrailMat = new THREE.MeshStandardMaterial({
    color: 0xc8c4ba,
    metalness: 0.74,
    roughness: 0.32,
  });

  const cableMat = new THREE.MeshStandardMaterial({
    color: 0x1c1c1a,
    metalness: 0.14,
    roughness: 0.82,
  });

  const bedFrameMat = new THREE.MeshStandardMaterial({
    color: 0xa29f96,
    metalness: 0.85,
    roughness: 0.26,
    bumpMap: bedBrushedMetalTex,
    bumpScale: 0.008,
  });

  const bedHardwareMat = new THREE.MeshStandardMaterial({
    color: 0xd4d0c7,
    metalness: 0.88,
    roughness: 0.22,
  });

  const bedMattressMat = new THREE.MeshPhysicalMaterial({
    map: bedMattressColorTex,
    bumpMap: bedMattressBumpTex,
    bumpScale: 0.012,
    color: 0xd6d2c8,
    roughness: 0.9,
    metalness: 0.0,
    sheen: 0.35,
    sheenRoughness: 0.78,
    sheenColor: new THREE.Color(0xefede7),
  });

  const bedPillowMat = new THREE.MeshPhysicalMaterial({
    map: bedMattressColorTex,
    color: 0xe6e3da,
    roughness: 0.92,
    metalness: 0.0,
    sheen: 0.42,
    sheenRoughness: 0.74,
    sheenColor: new THREE.Color(0xf6f4ee),
  });

  const bedBagMat = new THREE.MeshPhysicalMaterial({
    map: bedQuiltColorTex,
    bumpMap: bedQuiltBumpTex,
    bumpScale: 0.02,
    color: 0xffffff,
    roughness: 0.86,
    metalness: 0.0,
    sheen: 0.32,
    sheenRoughness: 0.72,
    sheenColor: new THREE.Color(0xa6aea8),
  });

  const bedStrapMat = new THREE.MeshPhysicalMaterial({
    map: bedStrapTex,
    color: 0xffffff,
    roughness: 0.82,
    metalness: 0.0,
    sheen: 0.22,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color(0x8a8c90),
  });

  const fabricMat = new THREE.MeshPhysicalMaterial({
    map: fabricTex,
    color: 0xd8d3c4,
    roughness: 0.88,
    metalness: 0.0,
    sheen: 0.3,
    sheenRoughness: 0.78,
    sheenColor: new THREE.Color(0xeceae4),
  });

  const stripLightMat = new THREE.MeshStandardMaterial({
    color: 0xeceae4,
    emissive: 0xeceae4,
    emissiveIntensity: 0.32,
    roughness: 0.25,
    metalness: 0.05,
  });

  const screenEmissiveMat = new THREE.MeshStandardMaterial({
    color: 0x1c1c1a,
    emissive: 0x8a9a6b,
    emissiveIntensity: 0.28,
    roughness: 0.28,
    metalness: 0.1,
  });

  const aoFloorMat = new THREE.MeshBasicMaterial({
    map: aoFloorTex,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });

  const sharedMats: THREE.Material[] = [
    wallPanelMat,
    rackFrameMat,
    deckCompositeMat,
    darkPolymerMat,
    lightPolymerMat,
    brushedMetalMat,
    bedFrameMat,
    bedHardwareMat,
    bedMattressMat,
    bedPillowMat,
    bedBagMat,
    bedStrapMat,
    handrailMat,
    cableMat,
    fabricMat,
    stripLightMat,
    screenEmissiveMat,
    aoFloorMat,
  ];
  for (const m of sharedMats) {
    m.userData.sharedKit = true;
  }

  return {
    panelColorTex,
    panelBumpTex,
    fabricTex,
    bedMattressColorTex,
    bedMattressBumpTex,
    bedQuiltColorTex,
    bedQuiltBumpTex,
    bedStrapTex,
    bedBrushedMetalTex,
    aoFloorTex,
    wallPanelMat,
    rackFrameMat,
    deckCompositeMat,
    darkPolymerMat,
    lightPolymerMat,
    brushedMetalMat,
    bedFrameMat,
    bedHardwareMat,
    bedMattressMat,
    bedPillowMat,
    bedBagMat,
    bedStrapMat,
    handrailMat,
    cableMat,
    fabricMat,
    stripLightMat,
    screenEmissiveMat,
    aoFloorMat,
    dispose: () => {
      panelColorTex.dispose();
      panelBumpTex.dispose();
      fabricTex.dispose();
      bedMattressColorTex.dispose();
      bedMattressBumpTex.dispose();
      bedQuiltColorTex.dispose();
      bedQuiltBumpTex.dispose();
      bedStrapTex.dispose();
      bedBrushedMetalTex.dispose();
      aoFloorTex.dispose();
      wallPanelMat.dispose();
      rackFrameMat.dispose();
      deckCompositeMat.dispose();
      darkPolymerMat.dispose();
      lightPolymerMat.dispose();
      brushedMetalMat.dispose();
      bedFrameMat.dispose();
      bedHardwareMat.dispose();
      bedMattressMat.dispose();
      bedPillowMat.dispose();
      bedBagMat.dispose();
      bedStrapMat.dispose();
      handrailMat.dispose();
      cableMat.dispose();
      fabricMat.dispose();
      stripLightMat.dispose();
      screenEmissiveMat.dispose();
      aoFloorMat.dispose();
    },
  };
}

/**
 * Adds instanced overhead strip lights, wall handrails + stanchions, and utility cable runs
 * inside cylindrical or node habitat modules. Uses InstancedMesh for repeated fittings.
 */
export function buildModuleInteriorFittings(
  mod: HabitatModule,
  assets: InteriorKitAssets,
  interiorFullEnclosure: boolean,
  cutawaySolidRange?: { start: number; length: number }
): THREE.Group {
  const grp = new THREE.Group();
  const r = mod.radius;
  const len = mod.length;
  const dummy = new THREE.Object3D();

  if (mod.shape === 'node') {
    const innerHalf = len * 0.44;
    // Interior wall cladding plates along non-corridor corners & overhead ceiling spine
    const ceilingPlate = new THREE.Mesh(
      new THREE.BoxGeometry(len * 0.88, 0.05, len * 0.88),
      assets.wallPanelMat
    );
    ceilingPlate.position.y = r * 0.82;
    ceilingPlate.visible = interiorFullEnclosure;
    grp.add(ceilingPlate);

    // 4 instanced overhead strip lights in hub node
    const lightGeo = new THREE.BoxGeometry(len * 0.58, 0.03, 0.08);
    const lights = new THREE.InstancedMesh(lightGeo, assets.stripLightMat, 4);
    [-0.95, 0.95].forEach((off, i) => {
      dummy.position.set(0, r * 0.76, off);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      lights.setMatrixAt(i, dummy.matrix);

      dummy.position.set(off, r * 0.76, 0);
      dummy.rotation.set(0, Math.PI / 2, 0);
      dummy.updateMatrix();
      lights.setMatrixAt(i + 2, dummy.matrix);
    });
    lights.instanceMatrix.needsUpdate = true;
    lights.computeBoundingSphere();
    grp.add(lights);

    // 4 corner handrails
    const railGeo = new THREE.CylinderGeometry(0.016, 0.016, len * 0.46, 8);
    const rails = new THREE.InstancedMesh(railGeo, assets.handrailMat, 4);
    const corners: [number, number][] = [
      [-innerHalf * 0.82, -innerHalf * 0.82],
      [innerHalf * 0.82, -innerHalf * 0.82],
      [-innerHalf * 0.82, innerHalf * 0.82],
      [innerHalf * 0.82, innerHalf * 0.82],
    ];
    corners.forEach(([cx, cz], idx) => {
      dummy.position.set(cx, 0, cz);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      rails.setMatrixAt(idx, dummy.matrix);
    });
    rails.instanceMatrix.needsUpdate = true;
    rails.computeBoundingSphere();
    grp.add(rails);

    return grp;
  }

  // Cylinder-axis interior architecture
  // 1. Interior padded/ribbed bulkhead lining (full upper arch in first-person, solid rear/dorsal sector in cutaway)
  if (interiorFullEnclosure) {
    const innerLinerGeo = new THREE.CylinderGeometry(
      r * 0.96,
      r * 0.96,
      len - 0.12,
      32,
      1,
      true
    );
    innerLinerGeo.rotateZ(Math.PI / 2);
    const innerLiner = new THREE.Mesh(innerLinerGeo, assets.wallPanelMat);
    grp.add(innerLiner);
  } else if (cutawaySolidRange) {
    const linerGeo = new THREE.CylinderGeometry(
      r * 0.955,
      r * 0.955,
      len - 0.18,
      28,
      1,
      true,
      cutawaySolidRange.start,
      cutawaySolidRange.length
    );
    linerGeo.rotateZ(Math.PI / 2);
    const liner = new THREE.Mesh(linerGeo, assets.wallPanelMat);
    grp.add(liner);
  } else {
    // Side acoustic wall panel bands (leaving top open for legacy CAD inspection)
    [-1, 1].forEach((side) => {
      const arcStart = side > 0 ? Math.PI * 0.28 : Math.PI * 1.24;
      const bandGeo = new THREE.CylinderGeometry(
        r * 0.955,
        r * 0.955,
        len - 0.18,
        16,
        1,
        true,
        arcStart,
        Math.PI * 0.48
      );
      bandGeo.rotateZ(Math.PI / 2);
      const band = new THREE.Mesh(bandGeo, assets.wallPanelMat);
      grp.add(band);
    });
  }

  // 2. Instanced LED strip lights along upper spine (both sides of ceiling aisle)
  const bayCount = Math.max(2, Math.round(len / 1.55));
  const baySpan = (len - 0.5) / bayCount;
  const stripGeo = new THREE.BoxGeometry(baySpan * 0.72, 0.028, 0.075);
  const stripInst = new THREE.InstancedMesh(stripGeo, assets.stripLightMat, bayCount * 2);
  let stripIdx = 0;
  for (let b = 0; b < bayCount; b++) {
    const bx = -(len - 0.5) / 2 + baySpan * (b + 0.5);
    for (const sz of [-0.42, 0.42]) {
      dummy.position.set(bx, r * 0.78, sz);
      dummy.rotation.set(sz > 0 ? 0.28 : -0.28, 0, 0);
      dummy.updateMatrix();
      stripInst.setMatrixAt(stripIdx++, dummy.matrix);
    }
  }
  stripInst.instanceMatrix.needsUpdate = true;
  stripInst.computeBoundingSphere();
  grp.add(stripInst);

  // 3. Longitudinal crew translation handrails (left & right corridor walls) + instanced stanchions
  const railLen = len - 0.35;
  [-1, 1].forEach((side) => {
    const railGeo = new THREE.CylinderGeometry(0.017, 0.017, railLen, 8);
    railGeo.rotateZ(Math.PI / 2);
    const rail = new THREE.Mesh(railGeo, assets.handrailMat);
    rail.position.set(0, 0.18, side * (r * 0.56));
    grp.add(rail);

    // Overhead power/data cable run conduit along upper shoulder
    const cableGeo = new THREE.CylinderGeometry(0.022, 0.022, railLen, 8);
    cableGeo.rotateZ(Math.PI / 2);
    const cable = new THREE.Mesh(cableGeo, assets.cableMat);
    cable.position.set(0, r * 0.66, side * (r * 0.54));
    grp.add(cable);
  });

  // Instanced handrail stanchions + cable clamps
  const clampCount = bayCount * 2 * 2;
  const clampGeo = new THREE.BoxGeometry(0.035, 0.035, 0.09);
  const clamps = new THREE.InstancedMesh(clampGeo, assets.rackFrameMat, clampCount);
  let cIdx = 0;
  for (let b = 0; b < bayCount; b++) {
    const bx = -(len - 0.5) / 2 + baySpan * (b + 0.5);
    for (const side of [-1, 1]) {
      dummy.position.set(bx, 0.18, side * (r * 0.59));
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      clamps.setMatrixAt(cIdx++, dummy.matrix);

      dummy.position.set(bx, r * 0.67, side * (r * 0.57));
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      clamps.setMatrixAt(cIdx++, dummy.matrix);
    }
  }
  clamps.instanceMatrix.needsUpdate = true;
  clamps.computeBoundingSphere();
  grp.add(clamps);

  // 4. Soft grounded ambient occlusion strip down corridor deck
  const aoStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(len - 0.25, r * 1.15),
    assets.aoFloorMat
  );
  aoStrip.rotation.x = -Math.PI / 2;
  aoStrip.position.y = -r * 0.52 + 0.033;
  grp.add(aoStrip);

  return grp;
}

/**
 * High-detail interior zone equipment kit: neutral white/grey racks, quilted pods,
 * handrails, dual screens, CTB lockers — zone color restricted strictly to thin trim accent.
 */
export function buildDetailedZoneEquipment(
  type: ZoneType,
  dims: [number, number, number],
  assets: InteriorKitAssets
): THREE.Group {
  const equip = new THREE.Group();
  const [lx, ly, lz] = dims;

  const accentColor = new THREE.Color(ZONE_META[type].color);
  const accentTrimMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    emissive: accentColor,
    emissiveIntensity: 0.22,
    roughness: 0.4,
    metalness: 0.2,
  });

  // Keep clean ISPR overhead trim header for rack bays, but omit overhead cage for minimal sleep bed
  if (type !== 'sleep') {
    const headerBar = new THREE.Mesh(
      new THREE.BoxGeometry(lx * 0.94, 0.035, lz * 0.94),
      assets.rackFrameMat
    );
    headerBar.position.set(0, ly * 0.46, 0);
    equip.add(headerBar);

    // Thin zone-color identification stripe along header edge
    const accentStrip = new THREE.Mesh(
      new THREE.BoxGeometry(lx * 0.92, 0.024, lz * 0.96),
      accentTrimMat
    );
    accentStrip.position.set(0, ly * 0.43, 0);
    equip.add(accentStrip);
  }

  // Grounding soft AO footprint beneath rack
  const aoPad = new THREE.Mesh(new THREE.PlaneGeometry(lx * 0.95, lz * 0.95), assets.aoFloorMat);
  aoPad.rotation.x = -Math.PI / 2;
  aoPad.position.set(0, -ly * 0.48, 0);
  equip.add(aoPad);

  if (type === 'sleep') {
    // Straight horizontal ISS-inspired astronaut sleeping bed (single berth, minimal metallic frame, no cage/bunk/capsule)
    const deckY = -ly * 0.48;
    const bedLen = Math.min(Math.max(1.76, lx * 0.9), 2.02);
    const bedWidth = Math.min(Math.max(0.66, lz * 0.74), 0.78);

    const railThick = 0.028;
    const legHeight = 0.085;
    const frameY = deckY + legHeight;
    const bedGroup = new THREE.Group();

    // 1. Simple brushed-metal tubular perimeter frame + 4 slim grounded legs + under-mattress slats
    const legGeo = new THREE.CylinderGeometry(0.016, 0.018, legHeight, 10);
    const footGeo = new THREE.CylinderGeometry(0.026, 0.028, 0.012, 12);
    const cornerX = bedLen * 0.5 - 0.055;
    const cornerZ = bedWidth * 0.5 - 0.035;
    for (const sx of [-cornerX, cornerX]) {
      for (const sz of [-cornerZ, cornerZ]) {
        const leg = new THREE.Mesh(legGeo, assets.bedFrameMat);
        leg.position.set(sx, deckY + legHeight * 0.5, sz);
        leg.castShadow = true;
        leg.receiveShadow = true;
        bedGroup.add(leg);

        const foot = new THREE.Mesh(footGeo, assets.darkPolymerMat);
        foot.position.set(sx, deckY + 0.006, sz);
        bedGroup.add(foot);
      }
    }

    // Side rails along X
    const sideRailGeo = new THREE.BoxGeometry(bedLen, railThick, railThick);
    [-1, 1].forEach((side) => {
      const rail = new THREE.Mesh(sideRailGeo, assets.bedFrameMat);
      rail.position.set(0, frameY, side * (bedWidth * 0.5 - railThick * 0.5));
      rail.castShadow = true;
      rail.receiveShadow = true;
      bedGroup.add(rail);
    });

    // End rails along Z
    const endRailGeo = new THREE.BoxGeometry(railThick, railThick, bedWidth - railThick * 2);
    [-1, 1].forEach((endDir) => {
      const endRail = new THREE.Mesh(endRailGeo, assets.bedFrameMat);
      endRail.position.set(endDir * (bedLen * 0.5 - railThick * 0.5), frameY, 0);
      endRail.castShadow = true;
      endRail.receiveShadow = true;
      bedGroup.add(endRail);
    });

    // Thin transverse under-mattress support cross-slats
    const slatGeo = new THREE.BoxGeometry(0.042, 0.012, bedWidth - railThick * 2);
    [-0.36, -0.18, 0, 0.18, 0.36].forEach((t) => {
      const slat = new THREE.Mesh(slatGeo, assets.bedFrameMat);
      slat.position.set(t * bedLen, frameY - 0.004, 0);
      bedGroup.add(slat);
    });

    // Slim flush zone identification marker tab on the outer front rail (+Z)
    const idTab = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.015, 0.008), accentTrimMat);
    idTab.position.set(-bedLen * 0.28, frameY, bedWidth * 0.5 + 0.004);
    bedGroup.add(idTab);

    // 2. Thin padded mattress (beveled horizontal technical canvas pad resting cleanly on frame)
    const mattressLen = bedLen - railThick * 2.1;
    const mattressWidth = bedWidth - railThick * 2.1;
    const mattressThick = 0.056;
    const mattressShape = createRoundedRectShape(mattressLen, mattressWidth, 0.04);
    const mattressGeo = new THREE.ExtrudeGeometry(mattressShape, {
      depth: mattressThick,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.012,
      bevelSegments: 3,
      curveSegments: 8,
    });
    mattressGeo.rotateX(Math.PI / 2);
    const mattressTopBaseY = frameY + 0.004 + mattressThick + 0.01;
    const mattress = new THREE.Mesh(mattressGeo, assets.bedMattressMat);
    mattress.position.set(0, mattressTopBaseY, 0);
    mattress.castShadow = true;
    mattress.receiveShadow = true;
    bedGroup.add(mattress);

    // 3. Small crew headrest pillow at -X head end
    const pillowLen = 0.27;
    const pillowWidth = Math.min(0.46, mattressWidth * 0.66);
    const pillowThick = 0.042;
    const pillowShape = createRoundedRectShape(pillowLen, pillowWidth, 0.055);
    const pillowGeo = new THREE.ExtrudeGeometry(pillowShape, {
      depth: pillowThick,
      bevelEnabled: true,
      bevelThickness: 0.014,
      bevelSize: 0.016,
      bevelSegments: 4,
      curveSegments: 10,
    });
    pillowGeo.rotateX(Math.PI / 2);
    const pillow = new THREE.Mesh(pillowGeo, assets.bedPillowMat);
    pillow.position.set(
      -mattressLen * 0.5 + pillowLen * 0.5 + 0.075,
      mattressTopBaseY + pillowThick + 0.014,
      0
    );
    pillow.castShadow = true;
    pillow.receiveShadow = true;
    bedGroup.add(pillow);

    // 4. Quilted straight sleeping bag resting horizontally from chest/torso to foot end
    const bagLen = mattressLen * 0.72;
    const bagWidth = mattressWidth * 0.84;
    const bagThick = 0.058;
    const bagCenterX = mattressLen * 0.5 - bagLen * 0.5 - 0.055;
    const bagShape = createRoundedRectShape(bagLen, bagWidth, 0.07);
    const bagGeo = new THREE.ExtrudeGeometry(bagShape, {
      depth: bagThick,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.018,
      bevelSegments: 4,
      curveSegments: 10,
    });
    bagGeo.rotateX(Math.PI / 2);
    const bagTopY = mattressTopBaseY + bagThick + 0.018;
    const sleepingBag = new THREE.Mesh(bagGeo, assets.bedBagMat);
    sleepingBag.position.set(bagCenterX, bagTopY, 0);
    sleepingBag.castShadow = true;
    sleepingBag.receiveShadow = true;
    bedGroup.add(sleepingBag);

    // Folded-down inner lining neck collar cuff at upper edge of sleeping bag
    const collarLen = 0.13;
    const collarThick = 0.018;
    const collarShape = createRoundedRectShape(collarLen, bagWidth * 0.94, 0.028);
    const collarGeo = new THREE.ExtrudeGeometry(collarShape, {
      depth: collarThick,
      bevelEnabled: true,
      bevelThickness: 0.006,
      bevelSize: 0.008,
      bevelSegments: 2,
      curveSegments: 8,
    });
    collarGeo.rotateX(Math.PI / 2);
    const collarCuff = new THREE.Mesh(collarGeo, assets.bedPillowMat);
    collarCuff.position.set(
      bagCenterX - bagLen * 0.5 + collarLen * 0.55,
      bagTopY + collarThick + 0.004,
      0
    );
    collarCuff.castShadow = true;
    collarCuff.receiveShadow = true;
    bedGroup.add(collarCuff);

    // Center longitudinal zipper placket seam + metal pull tab
    const zipperTrack = new THREE.Mesh(
      new THREE.BoxGeometry(bagLen - collarLen - 0.08, 0.006, 0.016),
      assets.darkPolymerMat
    );
    zipperTrack.position.set(bagCenterX + collarLen * 0.48, bagTopY + 0.002, 0);
    bedGroup.add(zipperTrack);

    const zipperPull = new THREE.Mesh(
      new THREE.BoxGeometry(0.022, 0.012, 0.022),
      assets.bedHardwareMat
    );
    zipperPull.position.set(bagCenterX - bagLen * 0.5 + collarLen + 0.05, bagTopY + 0.006, 0);
    bedGroup.add(zipperPull);

    // 5. Two horizontal safety restraint straps wrapping across the sleeping bag & latched with metal buckles
    const strapPositionsX = [bagCenterX - bagLen * 0.24, bagCenterX + bagLen * 0.18];
    const strapW = 0.048;
    const strapThick = 0.007;
    const strapTopY = bagTopY + 0.009;
    const strapInnerHalfZ = bagWidth * 0.5 + 0.014;
    const frameHalfZ = bedWidth * 0.5 - railThick * 0.35;
    const strapDropHeight = Math.max(0.04, strapTopY - frameY);

    strapPositionsX.forEach((sx) => {
      // Top webbing band spanning across the sleeping bag
      const topStrap = new THREE.Mesh(
        new THREE.BoxGeometry(strapW, strapThick, strapInnerHalfZ * 2),
        assets.bedStrapMat
      );
      topStrap.position.set(sx, strapTopY, 0);
      topStrap.castShadow = true;
      bedGroup.add(topStrap);

      // Angled / vertical side webbing drops anchoring onto the metallic side rails
      [-1, 1].forEach((side) => {
        const dx = 0;
        const dy = strapTopY - frameY;
        const dz = (frameHalfZ - strapInnerHalfZ) * side;
        const sideLen = Math.hypot(dx, dy, dz);
        const sideStrap = new THREE.Mesh(
          new THREE.BoxGeometry(strapW, sideLen, strapThick),
          assets.bedStrapMat
        );
        sideStrap.position.set(
          sx,
          (strapTopY + frameY) * 0.5,
          side * ((strapInnerHalfZ + frameHalfZ) * 0.5)
        );
        sideStrap.rotation.x = side * Math.atan2(Math.abs(dz), strapDropHeight);
        sideStrap.castShadow = true;
        bedGroup.add(sideStrap);

        // Anchor clip bracket bolted onto side metal frame rail
        const railClip = new THREE.Mesh(
          new THREE.BoxGeometry(strapW + 0.016, 0.034, 0.022),
          assets.bedHardwareMat
        );
        railClip.position.set(sx, frameY, side * (bedWidth * 0.5 + 0.002));
        bedGroup.add(railClip);
      });

      // Anodized metallic cam buckle + tongue clasp centered atop the strap
      const buckleBody = new THREE.Mesh(
        new THREE.BoxGeometry(strapW + 0.018, 0.016, 0.072),
        assets.bedHardwareMat
      );
      buckleBody.position.set(sx, strapTopY + 0.006, 0.05);
      buckleBody.castShadow = true;
      bedGroup.add(buckleBody);

      const buckleSlot = new THREE.Mesh(
        new THREE.BoxGeometry(strapW + 0.006, 0.019, 0.024),
        assets.darkPolymerMat
      );
      buckleSlot.position.set(sx, strapTopY + 0.007, 0.05);
      bedGroup.add(buckleSlot);
    });

    equip.add(bedGroup);
  } else if (type === 'hygiene') {
    // Crew Hygiene / WHC Enclosed Partition + Basin Vanity
    const stallShell = new THREE.Mesh(
      new THREE.CylinderGeometry(
        Math.min(lx, lz) * 0.33,
        Math.min(lx, lz) * 0.33,
        ly * 0.8,
        20
      ),
      assets.lightPolymerMat
    );
    stallShell.position.set(-lx * 0.14, -ly * 0.03, 0);
    equip.add(stallShell);

    const doorFrame = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, ly * 0.76, lz * 0.44),
      assets.rackFrameMat
    );
    doorFrame.position.set(lx * 0.08, -ly * 0.03, lz * 0.18);
    equip.add(doorFrame);

    const vanity = new THREE.Mesh(
      new THREE.BoxGeometry(lx * 0.28, ly * 0.48, lz * 0.62),
      assets.wallPanelMat
    );
    vanity.position.set(lx * 0.28, -ly * 0.18, 0);
    equip.add(vanity);

    const mirror = new THREE.Mesh(
      new THREE.BoxGeometry(0.025, ly * 0.26, lz * 0.44),
      assets.brushedMetalMat
    );
    mirror.position.set(lx * 0.39, ly * 0.14, 0);
    equip.add(mirror);
  } else if (type === 'food') {
    // Galley Rack (rehydration dispensers & warmer bays) + Foldable Wardroom Table
    const galleyCab = new THREE.Mesh(
      new THREE.BoxGeometry(lx * 0.3, ly * 0.8, lz * 0.76),
      assets.wallPanelMat
    );
    galleyCab.position.set(lx * 0.28, -ly * 0.03, 0);
    equip.add(galleyCab);

    const ovenWindow = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, ly * 0.22, lz * 0.46),
      assets.darkPolymerMat
    );
    ovenWindow.position.set(lx * 0.12, ly * 0.08, 0);
    equip.add(ovenWindow);

    const wardTable = new THREE.Mesh(
      new THREE.BoxGeometry(lx * 0.5, 0.06, lz * 0.62),
      assets.lightPolymerMat
    );
    wardTable.position.set(-lx * 0.16, -ly * 0.06, 0);
    equip.add(wardTable);

    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.12, ly * 0.4, 12),
      assets.brushedMetalMat
    );
    pedestal.position.set(-lx * 0.16, -ly * 0.27, 0);
    equip.add(pedestal);
  } else if (type === 'exercise') {
    // T2 Vibration-Isolated Treadmill + ARED Resistance Rack
    const isoDeck = new THREE.Mesh(
      new THREE.BoxGeometry(lx * 0.72, 0.14, lz * 0.64),
      assets.darkPolymerMat
    );
    isoDeck.position.set(-lx * 0.04, -ly * 0.34, 0);
    equip.add(isoDeck);

    const belt = new THREE.Mesh(
      new THREE.BoxGeometry(lx * 0.58, 0.03, lz * 0.46),
      assets.cableMat
    );
    belt.position.set(-lx * 0.04, -ly * 0.26, 0);
    equip.add(belt);

    // ARED twin vacuum canisters & upright frame
    [-lz * 0.22, lz * 0.22].forEach((cz) => {
      const piston = new THREE.Mesh(
        new THREE.CylinderGeometry(0.065, 0.065, ly * 0.66, 12),
        assets.brushedMetalMat
      );
      piston.position.set(lx * 0.28, -ly * 0.06, cz);
      equip.add(piston);
    });

    const crossBar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, lz * 0.68, 10),
      assets.handrailMat
    );
    crossBar.rotation.x = Math.PI / 2;
    crossBar.position.set(lx * 0.22, ly * 0.1, 0);
    equip.add(crossBar);
  } else if (type === 'work') {
    // ISPR Science / Command Rack + Dual Telemetry Monitors + Keyboard Tray
    const rackBody = new THREE.Mesh(
      new THREE.BoxGeometry(lx * 0.82, ly * 0.74, lz * 0.32),
      assets.wallPanelMat
    );
    rackBody.position.set(0, -ly * 0.05, -lz * 0.24);
    equip.add(rackBody);

    const bench = new THREE.Mesh(
      new THREE.BoxGeometry(lx * 0.8, 0.06, lz * 0.42),
      assets.darkPolymerMat
    );
    bench.position.set(0, -ly * 0.14, lz * 0.1);
    equip.add(bench);

    [-lx * 0.2, lx * 0.2].forEach((mx) => {
      const bezel = new THREE.Mesh(
        new THREE.BoxGeometry(0.36, 0.24, 0.035),
        assets.darkPolymerMat
      );
      bezel.position.set(mx, ly * 0.12, -lz * 0.05);
      equip.add(bezel);

      const screen = new THREE.Mesh(
        new THREE.PlaneGeometry(0.32, 0.2),
        assets.screenEmissiveMat
      );
      screen.position.set(mx, ly * 0.12, -lz * 0.031);
      equip.add(screen);
    });
  } else if (type === 'medical') {
    // Crew Medical Restraint Litter + Diagnostic Bio-Scanner Arch + Supply Drawers
    const baseRack = new THREE.Mesh(
      new THREE.BoxGeometry(lx * 0.78, ly * 0.28, lz * 0.56),
      assets.wallPanelMat
    );
    baseRack.position.set(0, -ly * 0.28, 0);
    equip.add(baseRack);

    const mattress = new THREE.Mesh(
      new THREE.BoxGeometry(lx * 0.76, 0.1, lz * 0.52),
      assets.fabricMat
    );
    mattress.position.set(0, -ly * 0.1, 0);
    equip.add(mattress);

    const arch = new THREE.Mesh(
      new THREE.TorusGeometry(lz * 0.34, 0.045, 10, 20, Math.PI),
      assets.rackFrameMat
    );
    arch.rotation.y = Math.PI / 2;
    arch.position.set(-lx * 0.12, -ly * 0.02, 0);
    equip.add(arch);

    const bioScreen = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.24, 0.32),
      assets.screenEmissiveMat
    );
    bioScreen.position.set(lx * 0.3, ly * 0.12, -lz * 0.18);
    equip.add(bioScreen);
  } else {
    // Storage: ISPR Frame + Stacked Cargo Transfer Bags (CTBs)
    const shelfCount = 3;
    const bagCount = shelfCount * 2;
    const bagGeo = new THREE.BoxGeometry(lx * 0.34, ly * 0.21, lz * 0.62);
    const bags = new THREE.InstancedMesh(bagGeo, assets.fabricMat, bagCount);
    const dummy = new THREE.Object3D();
    let idx = 0;
    for (let r = -1; r <= 1; r++) {
      const shelfPlate = new THREE.Mesh(
        new THREE.BoxGeometry(lx * 0.82, 0.035, lz * 0.68),
        assets.rackFrameMat
      );
      shelfPlate.position.set(0, r * (ly * 0.26) - ly * 0.12, 0);
      equip.add(shelfPlate);

      for (const sx of [-lx * 0.2, lx * 0.2]) {
        dummy.position.set(sx, r * (ly * 0.26), 0);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        bags.setMatrixAt(idx++, dummy.matrix);
      }
    }
    bags.instanceMatrix.needsUpdate = true;
    bags.computeBoundingSphere();
    equip.add(bags);
  }

  return equip;
}
