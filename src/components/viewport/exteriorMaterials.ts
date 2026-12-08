import * as THREE from 'three';

export interface ExteriorKitAssets {
  textures: THREE.Texture[];
  materials: THREE.Material[];
  blanketMats: THREE.MeshPhysicalMaterial[];
  metalMats: THREE.MeshStandardMaterial[];
  seamTrimMat: THREE.MeshStandardMaterial;
  boltMat: THREE.MeshStandardMaterial;
  handrailMat: THREE.MeshStandardMaterial;
  windowBezelMat: THREE.MeshStandardMaterial;
  windowGlassMat: THREE.MeshPhysicalMaterial;
  kaptonFoilMat: THREE.MeshStandardMaterial;
  solarArrayMat: THREE.MeshStandardMaterial;
  radiatorMat: THREE.MeshStandardMaterial;
  trussMat: THREE.MeshStandardMaterial;
  selectedAccentMat: THREE.MeshStandardMaterial;
  dispose: () => void;
}

function loadPbrTex(
  loader: THREE.TextureLoader,
  url: string,
  isColor: boolean,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number
): THREE.Texture {
  const tex = loader.load(url);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * Generates high-resolution dark blue-brown photovoltaic solar array PBR textures
 * with crisp cell boundaries, silver-copper busbars, and collector lines.
 */
function createDarkBlueBrownSolarTextures(maxAnisotropy: number): {
  color: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  rough: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 512;

  const cCanvas = document.createElement('canvas');
  cCanvas.width = w;
  cCanvas.height = h;
  const cCtx = cCanvas.getContext('2d')!;

  const bCanvas = document.createElement('canvas');
  bCanvas.width = w;
  bCanvas.height = h;
  const bCtx = bCanvas.getContext('2d')!;

  const rCanvas = document.createElement('canvas');
  rCanvas.width = w;
  rCanvas.height = h;
  const rCtx = rCanvas.getContext('2d')!;

  // Dark bronze-slate backing substrate with crisp cell grid channels
  cCtx.fillStyle = '#3a332b';
  cCtx.fillRect(0, 0, w, h);
  bCtx.fillStyle = '#484848';
  bCtx.fillRect(0, 0, w, h);
  rCtx.fillStyle = '#b4b4b4';
  rCtx.fillRect(0, 0, w, h);

  const cols = 6;
  const rows = 12;
  const cellW = w / cols;
  const cellH = h / rows;

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = col * cellW + 3;
      const y = row * cellH + 2.5;
      const cw = cellW - 6;
      const ch = cellH - 5;

      // Dark blue-brown wafer tint with subtle cell-to-cell sheen variation
      const hash = ((row * 31 + col * 17) % 11) / 10;
      const grad = cCtx.createLinearGradient(x, y, x + cw, y + ch);
      const r0 = Math.round(28 + hash * 12);
      const g0 = Math.round(33 + hash * 11);
      const b0 = Math.round(46 + hash * 14);
      grad.addColorStop(0, `rgb(${r0}, ${g0}, ${b0})`);
      grad.addColorStop(0.5, `rgb(${r0 + 18}, ${g0 + 12}, ${b0 + 6})`); // warm bronze-brown mid sheen
      grad.addColorStop(1, `rgb(${r0 + 4}, ${g0 - 2}, ${b0 - 8})`);
      cCtx.fillStyle = grad;
      cCtx.fillRect(x, y, cw, ch);

      // Visible light cell outline for crisp orbital cell definition
      cCtx.strokeStyle = 'rgba(176, 166, 146, 0.55)';
      cCtx.lineWidth = 1;
      cCtx.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1);

      // Smooth glossy photovoltaic surface in bump & roughness maps
      bCtx.fillStyle = '#d4d4d4';
      bCtx.fillRect(x, y, cw, ch);
      rCtx.fillStyle = `rgb(${Math.round(50 + hash * 16)}, ${Math.round(50 + hash * 16)}, ${Math.round(50 + hash * 16)})`;
      rCtx.fillRect(x, y, cw, ch);

      // Fine horizontal metallic collector fingers
      cCtx.strokeStyle = 'rgba(182, 164, 134, 0.34)';
      cCtx.lineWidth = 1;
      for (let fy = y + 5; fy < y + ch - 3; fy += 6) {
        cCtx.beginPath();
        cCtx.moveTo(x + 2, fy);
        cCtx.lineTo(x + cw - 2, fy);
        cCtx.stroke();
      }

      // Twin copper-silver vertical busbars per cell
      cCtx.fillStyle = '#9e8864';
      cCtx.fillRect(x + cw * 0.3, y, 1.5, ch);
      cCtx.fillRect(x + cw * 0.7, y, 1.5, ch);

      // Corner silver interconnect tabs
      cCtx.fillStyle = '#b9b4a8';
      cCtx.fillRect(x, y, 3.5, 2.5);
      cCtx.fillRect(x + cw - 3.5, y + ch - 2.5, 3.5, 2.5);
    }
  }

  // Subtle bronze structural border ribs along blanket hinges
  cCtx.fillStyle = '#5c4b35';
  cCtx.fillRect(0, 0, w, 4);
  cCtx.fillRect(0, h - 4, w, 4);

  const color = new THREE.CanvasTexture(cCanvas);
  color.colorSpace = THREE.SRGBColorSpace;
  color.wrapS = THREE.RepeatWrapping;
  color.wrapT = THREE.RepeatWrapping;
  color.repeat.set(2, 5);
  color.anisotropy = maxAnisotropy;

  const bump = new THREE.CanvasTexture(bCanvas);
  bump.colorSpace = THREE.NoColorSpace;
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(2, 5);
  bump.anisotropy = maxAnisotropy;

  const rough = new THREE.CanvasTexture(rCanvas);
  rough.colorSpace = THREE.NoColorSpace;
  rough.wrapS = THREE.RepeatWrapping;
  rough.wrapT = THREE.RepeatWrapping;
  rough.repeat.set(2, 5);
  rough.anisotropy = maxAnisotropy;

  return { color, bump, rough };
}

/**
 * Generates subtle flat heat-pipe panel bump map for white ceramic thermal radiator wings.
 */
function createRadiatorBumpTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#dadada';
  ctx.fillRect(0, 0, w, h);

  // Subtle micro heat-pipe lines
  for (let y = 0; y < h; y += 32) {
    ctx.fillStyle = '#ececec';
    ctx.fillRect(0, y + 2, w, 26);
    ctx.fillStyle = '#b0b0b0';
    ctx.fillRect(0, y + 29, w, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 2);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createExteriorKitAssets(maxAnisotropy: number): ExteriorKitAssets {
  const loader = new THREE.TextureLoader();

  // CC0 Poly Haven brushed metal plate PBR maps (used cleanly for endcones, collars & clamps)
  const metalDiff = loadPbrTex(
    loader,
    '/textures/pbr/metal_plate/diff.jpg',
    true,
    3,
    2,
    maxAnisotropy
  );
  const metalNorm = loadPbrTex(
    loader,
    '/textures/pbr/metal_plate/nor_gl.jpg',
    false,
    3,
    2,
    maxAnisotropy
  );
  const metalRough = loadPbrTex(
    loader,
    '/textures/pbr/metal_plate/rough.jpg',
    false,
    3,
    2,
    maxAnisotropy
  );

  // CC0 Poly Haven woven fabric PBR maps (for off-white Beta-cloth thermal blankets)
  const fabricDiff = loadPbrTex(
    loader,
    '/textures/pbr/fabric/diff.jpg',
    true,
    5,
    3,
    maxAnisotropy
  );
  const fabricNorm = loadPbrTex(
    loader,
    '/textures/pbr/fabric/nor_gl.jpg',
    false,
    5,
    3,
    maxAnisotropy
  );
  const fabricRough = loadPbrTex(
    loader,
    '/textures/pbr/fabric/rough.jpg',
    false,
    5,
    3,
    maxAnisotropy
  );

  const solarTex = createDarkBlueBrownSolarTextures(maxAnisotropy);
  const radiatorBump = createRadiatorBumpTexture(maxAnisotropy);

  const textures: THREE.Texture[] = [
    metalDiff,
    metalNorm,
    metalRough,
    fabricDiff,
    fabricNorm,
    fabricRough,
    solarTex.color,
    solarTex.bump,
    solarTex.rough,
    radiatorBump,
  ];

  // Clean off-white Beta-cloth insulation panels with subtle neutral shade & roughness variation
  const blanketVariants = [
    { color: 0xf1f0eb, roughness: 0.84 },
    { color: 0xe9e8e2, roughness: 0.89 },
    { color: 0xf5f4ef, roughness: 0.82 },
    { color: 0xe3e2dc, roughness: 0.91 },
  ];
  const blanketMats = blanketVariants.map(
    (v) =>
      new THREE.MeshPhysicalMaterial({
        color: v.color,
        map: fabricDiff,
        normalMap: fabricNorm,
        normalScale: new THREE.Vector2(0.32, 0.32),
        roughnessMap: fabricRough,
        roughness: v.roughness,
        metalness: 0.02,
        sheen: 0.2,
        sheenRoughness: 0.82,
        sheenColor: new THREE.Color(0xf8f7f3),
        envMapIntensity: 0.6,
        side: THREE.DoubleSide,
      })
  );

  // Light brushed aluminum-lithium alloy for endcones, collars & fittings
  const metalVariants = [
    { color: 0xd8d7d2, roughness: 0.32, metalness: 0.82 },
    { color: 0xcac9c3, roughness: 0.36, metalness: 0.84 },
    { color: 0xe0dfda, roughness: 0.28, metalness: 0.85 },
  ];
  const metalMats = metalVariants.map(
    (v) =>
      new THREE.MeshStandardMaterial({
        color: v.color,
        map: metalDiff,
        normalMap: metalNorm,
        normalScale: new THREE.Vector2(0.32, 0.32),
        roughnessMap: metalRough,
        roughness: v.roughness,
        metalness: v.metalness,
        envMapIntensity: 1.08,
        side: THREE.DoubleSide,
      })
  );

  // Subtle neutral titanium panel seam lines (replaces heavy black stripes)
  const seamTrimMat = new THREE.MeshStandardMaterial({
    color: 0x8e8c86,
    metalness: 0.58,
    roughness: 0.48,
    envMapIntensity: 0.85,
  });

  const boltMat = new THREE.MeshStandardMaterial({
    color: 0xd4d3cd,
    metalness: 0.9,
    roughness: 0.24,
    envMapIntensity: 1.2,
  });

  // Compact brushed anodized titanium/champagne EVA handrail finish
  const handrailMat = new THREE.MeshStandardMaterial({
    color: 0xc29e52,
    metalness: 0.78,
    roughness: 0.32,
    envMapIntensity: 1.05,
  });

  const windowBezelMat = new THREE.MeshStandardMaterial({
    color: 0x767570,
    normalMap: metalNorm,
    normalScale: new THREE.Vector2(0.2, 0.2),
    metalness: 0.84,
    roughness: 0.28,
    envMapIntensity: 1.1,
  });

  const windowGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0a1622,
    metalness: 0.08,
    roughness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    reflectivity: 0.95,
    envMapIntensity: 1.75,
  });

  const kaptonFoilMat = new THREE.MeshStandardMaterial({
    color: 0xb68432,
    normalMap: fabricNorm,
    normalScale: new THREE.Vector2(0.6, 0.6),
    metalness: 0.88,
    roughness: 0.28,
    envMapIntensity: 1.25,
  });

  const solarArrayMat = new THREE.MeshStandardMaterial({
    map: solarTex.color,
    bumpMap: solarTex.bump,
    bumpScale: 0.01,
    roughnessMap: solarTex.rough,
    roughness: 0.36,
    metalness: 0.52,
    envMapIntensity: 1.2,
    side: THREE.DoubleSide,
  });

  const radiatorMat = new THREE.MeshStandardMaterial({
    color: 0xf4f3ef,
    bumpMap: radiatorBump,
    bumpScale: 0.006,
    metalness: 0.05,
    roughness: 0.42,
    envMapIntensity: 0.65,
    side: THREE.DoubleSide,
  });

  const trussMat = new THREE.MeshStandardMaterial({
    color: 0xb0aea7,
    normalMap: metalNorm,
    normalScale: new THREE.Vector2(0.25, 0.25),
    metalness: 0.78,
    roughness: 0.34,
    envMapIntensity: 1.05,
  });

  const selectedAccentMat = new THREE.MeshStandardMaterial({
    color: 0xc8b88a,
    emissive: 0xc8b88a,
    emissiveIntensity: 0.14,
    metalness: 0.65,
    roughness: 0.32,
  });

  const materials: THREE.Material[] = [
    ...blanketMats,
    ...metalMats,
    seamTrimMat,
    boltMat,
    handrailMat,
    windowBezelMat,
    windowGlassMat,
    kaptonFoilMat,
    solarArrayMat,
    radiatorMat,
    trussMat,
    selectedAccentMat,
  ];
  for (const m of materials) {
    m.userData.sharedExterior = true;
  }

  return {
    textures,
    materials,
    blanketMats,
    metalMats,
    seamTrimMat,
    boltMat,
    handrailMat,
    windowBezelMat,
    windowGlassMat,
    kaptonFoilMat,
    solarArrayMat,
    radiatorMat,
    trussMat,
    selectedAccentMat,
    dispose: () => {
      textures.forEach((t) => t.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
