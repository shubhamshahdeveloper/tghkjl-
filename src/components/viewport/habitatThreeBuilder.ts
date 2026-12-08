import * as THREE from 'three';
import { getClearedSolarWingSides } from '../../engine/stationBounds';
import { EXIT_HATCH_COLOR, ZONE_META } from '../../engine/rulesEngine';
import type {
  HabitatHatch,
  HabitatLayout,
  HabitatModule,
  HabitatZone,
  ValidationResult,
} from '../../types/habitat';
import {
  buildDetailedZoneEquipment,
  buildModuleInteriorFittings,
  type InteriorKitAssets,
} from './interiorKit';

export function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export interface RealisticEarthRig {
  group: THREE.Group;
  surfaceMesh: THREE.Mesh;
  cloudsMesh: THREE.Mesh;
  dispose: () => void;
}

export function createRealisticEarthGroup(
  maxAnisotropy: number,
  sunDirection: THREE.Vector3,
  radius = 52
): RealisticEarthRig {
  const loader = new THREE.TextureLoader();

  const albedoTex = loader.load('/textures/earth/earth_atmos_2048.jpg');
  albedoTex.colorSpace = THREE.SRGBColorSpace;
  albedoTex.anisotropy = maxAnisotropy;

  const normalTex = loader.load('/textures/earth/earth_normal_2048.jpg');
  normalTex.colorSpace = THREE.NoColorSpace;
  normalTex.anisotropy = maxAnisotropy;

  const specularTex = loader.load('/textures/earth/earth_specular_2048.jpg');
  specularTex.colorSpace = THREE.NoColorSpace;
  specularTex.anisotropy = maxAnisotropy;

  const cloudTex = loader.load('/textures/earth/earth_clouds_1024.png');
  cloudTex.colorSpace = THREE.SRGBColorSpace;
  cloudTex.anisotropy = maxAnisotropy;

  const group = new THREE.Group();
  // Axial obliquity (~23.4 deg)
  group.rotation.z = 0.38;

  const surfaceGeo = new THREE.SphereGeometry(radius, 96, 64);
  const surfaceMat = new THREE.MeshPhongMaterial({
    map: albedoTex,
    normalMap: normalTex,
    normalScale: new THREE.Vector2(0.85, 0.85),
    specularMap: specularTex,
    specular: new THREE.Color(0x587aa0),
    shininess: 22,
    fog: false,
  });
  const surfaceMesh = new THREE.Mesh(surfaceGeo, surfaceMat);
  surfaceMesh.rotation.y = 2.35;
  group.add(surfaceMesh);

  const cloudsGeo = new THREE.SphereGeometry(radius * 1.0045, 96, 64);
  const cloudsMat = new THREE.MeshStandardMaterial({
    map: cloudTex,
    transparent: true,
    opacity: 0.78,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.08,
    depthWrite: false,
    fog: false,
  });
  const cloudsMesh = new THREE.Mesh(cloudsGeo, cloudsMat);
  cloudsMesh.rotation.y = 2.55;
  group.add(cloudsMesh);

  // Subtle front-facing surface horizon scattering (aerial perspective near the limb)
  const hazeGeo = new THREE.SphereGeometry(radius * 1.006, 96, 64);
  const hazeMat = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: sunDirection.clone().normalize() },
    },
    vertexShader: `
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float ndotv = max(0.0, dot(vWorldNormal, viewDir));
        float fresnel = pow(1.0 - ndotv, 4.4);
        float sunDot = dot(vWorldNormal, normalize(uSunDir));
        float dayMask = smoothstep(-0.15, 0.42, sunDot);
        float terminator = smoothstep(-0.15, 0.08, sunDot) * (1.0 - smoothstep(0.08, 0.42, sunDot));
        vec3 rayleigh = vec3(0.45, 0.68, 0.96);
        vec3 twilight = vec3(0.86, 0.56, 0.36);
        vec3 col = mix(rayleigh, twilight, terminator * 0.38);
        float alpha = fresnel * dayMask * 0.48;
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
    side: THREE.FrontSide,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const hazeMesh = new THREE.Mesh(hazeGeo, hazeMat);
  group.add(hazeMesh);

  // Thin crisp outer Rayleigh atmospheric limb (fades sharply to black vacuum)
  const atmoGeo = new THREE.SphereGeometry(radius * 1.018, 96, 64);
  const atmoMat = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: sunDirection.clone().normalize() },
    },
    vertexShader: `
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float limb = pow(clamp(-dot(vWorldNormal, viewDir) * 5.2, 0.0, 1.0), 3.0);
        float sunDot = dot(vWorldNormal, normalize(uSunDir));
        float dayMask = smoothstep(-0.16, 0.42, sunDot);
        float terminator = smoothstep(-0.16, 0.08, sunDot) * (1.0 - smoothstep(0.08, 0.42, sunDot));
        vec3 rayleigh = vec3(0.46, 0.70, 0.98);
        vec3 twilight = vec3(0.82, 0.56, 0.38);
        vec3 col = mix(rayleigh, twilight, terminator * 0.40);
        float alpha = limb * dayMask * 0.65;
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
    side: THREE.BackSide,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const atmoMesh = new THREE.Mesh(atmoGeo, atmoMat);
  group.add(atmoMesh);

  return {
    group,
    surfaceMesh,
    cloudsMesh,
    dispose: () => {
      albedoTex.dispose();
      normalTex.dispose();
      specularTex.dispose();
      cloudTex.dispose();
      surfaceGeo.dispose();
      surfaceMat.dispose();
      cloudsGeo.dispose();
      cloudsMat.dispose();
      hazeGeo.dispose();
      hazeMat.dispose();
      atmoGeo.dispose();
      atmoMat.dispose();
    },
  };
}

export function createSolarPanelTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1C1C1A';
  ctx.fillRect(0, 0, 256, 128);

  ctx.strokeStyle = '#5C5A52';
  ctx.lineWidth = 1;
  for (let x = 0; x <= 256; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 128);
    ctx.stroke();
  }
  for (let y = 0; y <= 128; y += 16) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createStarfield(count = 1600): THREE.Points {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const r = 85 + Math.random() * 140;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.cos(phi);
    positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

    const tint = 0.65 + Math.random() * 0.25;
    colors[i * 3] = tint;
    colors[i * 3 + 1] = tint * 0.99;
    colors[i * 3 + 2] = tint * 0.96;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.PointsMaterial({
    size: 0.45,
    vertexColors: true,
    transparent: true,
    opacity: 0.85,
    sizeAttenuation: true,
  });

  return new THREE.Points(geo, mat);
}

/**
 * Builds composite multi-part cylindrical / node / docking / life-support module Group
 * with THREE.LOD (high detail < 18 m, simplified proxy >= 18 m) and interior fittings.
 */
export function buildModuleGroup(
  mod: HabitatModule,
  solarTexture: THREE.Texture,
  isSelected: boolean,
  kitAssets?: InteriorKitAssets,
  interiorFullEnclosure = false,
  solidHull = false,
  allModules: HabitatModule[] = [mod]
): THREE.Group {
  const group = new THREE.Group();
  group.position.set(mod.position[0], mod.position[1], mod.position[2]);
  group.rotation.set(mod.rotation[0], mod.rotation[1], mod.rotation[2]);
  group.userData = { itemType: 'module', itemId: mod.id, basePos: [...mod.position] };

  const metalMat = new THREE.MeshStandardMaterial({
    color: isSelected ? 0xc8b88a : 0x98958c,
    metalness: 0.72,
    roughness: 0.34,
  });

  const deckMat = kitAssets
    ? kitAssets.deckCompositeMat
    : new THREE.MeshStandardMaterial({
        color: 0x2e2e2b,
        metalness: 0.22,
        roughness: 0.75,
      });

  const useOpaqueShell = solidHull || mod.shape === 'docking_port';
  const hullCutawayMat = useOpaqueShell
    ? new THREE.MeshStandardMaterial({
        color: isSelected ? 0xd9cdb0 : 0xd8d5cc,
        metalness: 0.42,
        roughness: 0.36,
        side: THREE.DoubleSide,
      })
    : new THREE.MeshPhysicalMaterial({
        color: 0xeceae4,
        metalness: 0.08,
        roughness: 0.26,
        transparent: true,
        opacity: interiorFullEnclosure ? 0.04 : 0.12,
        side: THREE.DoubleSide,
        depthWrite: false,
      });

  const lowerShellMat = new THREE.MeshStandardMaterial({
    color: 0x3b3a36,
    metalness: 0.45,
    roughness: 0.48,
    side: THREE.DoubleSide,
  });

  const lod = new THREE.LOD();
  const highDetail = new THREE.Group();
  const lowDetail = new THREE.Group();

  if (mod.shape === 'node') {
    const hubGeo = new THREE.BoxGeometry(mod.length, mod.radius * 1.75, mod.length);
    const hubGlass = new THREE.Mesh(hubGeo, hullCutawayMat);
    hubGlass.renderOrder = 3;
    hubGlass.layers.enable(1);
    hubGlass.userData = { itemType: 'module', itemId: mod.id };
    highDetail.add(hubGlass);

    const frameEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(hubGeo),
      new THREE.LineBasicMaterial({ color: isSelected ? 0xc8b88a : 0x5c5a53 })
    );
    highDetail.add(frameEdges);

    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(mod.length - 0.12, 0.08, mod.length - 0.12),
      deckMat
    );
    floor.position.y = -mod.radius * 0.75;
    floor.receiveShadow = true;
    highDetail.add(floor);

    const cupolaRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.68, 0.08, 12, 24),
      metalMat
    );
    cupolaRing.rotation.x = Math.PI / 2;
    cupolaRing.position.y = mod.radius * 0.88;
    highDetail.add(cupolaRing);

    if (kitAssets) {
      highDetail.add(buildModuleInteriorFittings(mod, kitAssets, interiorFullEnclosure));
    }

    // Low-detail distant proxy for node
    const proxyBox = new THREE.Mesh(hubGeo, lowerShellMat);
    lowDetail.add(proxyBox);

    lod.addLevel(highDetail, 0);
    lod.addLevel(lowDetail, 22);
    group.add(lod);
    group.traverse((c) => {
      c.layers.enable(1);
    });
    return group;
  }

  // Cylinder-axis modules (cylinder, docking_port, life_support) aligned along X
  const shellGeo = new THREE.CylinderGeometry(mod.radius, mod.radius, mod.length, 32, 1, true);
  shellGeo.rotateZ(Math.PI / 2);
  const shellMesh = new THREE.Mesh(shellGeo, hullCutawayMat);
  shellMesh.renderOrder = 3;
  shellMesh.layers.enable(1);
  shellMesh.userData = { itemType: 'module', itemId: mod.id };
  highDetail.add(shellMesh);

  const cradleGeo = new THREE.CylinderGeometry(
    mod.radius * 0.99,
    mod.radius * 0.99,
    mod.length,
    28,
    1,
    true,
    Math.PI * 0.68,
    Math.PI * 0.64
  );
  cradleGeo.rotateZ(Math.PI / 2);
  const cradleMesh = new THREE.Mesh(cradleGeo, lowerShellMat);
  cradleMesh.layers.enable(1);
  cradleMesh.userData = { itemType: 'module', itemId: mod.id };
  highDetail.add(cradleMesh);

  // Instanced structural pressure rib rings along X
  const ribCount = Math.max(3, Math.round(mod.length / 1.8) + 1);
  const ribGeo = new THREE.TorusGeometry(mod.radius + 0.03, 0.055, 8, 32);
  ribGeo.rotateY(Math.PI / 2);
  const ribInst = new THREE.InstancedMesh(ribGeo, metalMat, ribCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < ribCount; i++) {
    const t = ribCount === 1 ? 0 : i / (ribCount - 1) - 0.5;
    dummy.position.set(t * mod.length, 0, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    ribInst.setMatrixAt(i, dummy.matrix);
  }
  ribInst.instanceMatrix.needsUpdate = true;
  ribInst.computeBoundingSphere();
  highDetail.add(ribInst);

  // Internal floor deck
  const floorWidth = mod.radius * 1.55;
  const floorDeck = new THREE.Mesh(
    new THREE.BoxGeometry(mod.length - 0.14, 0.06, floorWidth),
    deckMat
  );
  floorDeck.position.y = -mod.radius * 0.52;
  floorDeck.receiveShadow = true;
  highDetail.add(floorDeck);

  // Docking collar flanges on both ends
  [-mod.length / 2, mod.length / 2].forEach((endX) => {
    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(mod.radius * 0.62, 0.07, 10, 24),
      metalMat
    );
    collar.rotation.y = Math.PI / 2;
    collar.position.x = endX;
    highDetail.add(collar);
  });

  if (
    kitAssets &&
    (mod.shape === 'cylinder' || mod.shape === 'life_support' || mod.shape === 'docking_port')
  ) {
    highDetail.add(buildModuleInteriorFittings(mod, kitAssets, interiorFullEnclosure));
  }

  // Specialized external details for life_support & docking_port
  if (mod.shape === 'life_support') {
    const tankMat = new THREE.MeshStandardMaterial({
      color: 0xeceae4,
      metalness: 0.42,
      roughness: 0.36,
    });
    [-0.55, 0.55].forEach((tz) => {
      const tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.8, 8, 12), tankMat);
      tank.rotation.z = Math.PI / 2;
      tank.position.set(0, mod.radius + 0.32, tz);
      highDetail.add(tank);
    });

    const wingStartZ = mod.radius + 0.65;
    const wingLen = 4.2;
    const clearedSides = getClearedSolarWingSides(mod, allModules, wingStartZ, wingLen, 0.85);

    if (clearedSides.length > 0) {
      const solarMat = new THREE.MeshStandardMaterial({
        map: solarTexture,
        metalness: 0.45,
        roughness: 0.28,
        side: THREE.DoubleSide,
      });

      const trussY = mod.radius + 0.72;
      const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.16, 0.56), metalMat);
      saddle.position.set(0, mod.radius + 0.04, 0);
      highDetail.add(saddle);

      // Vertical truss riser posts from hull saddle to cross-truss boom
      for (const px of [-0.18, 0.18]) {
        for (const pz of [-0.18, 0.18]) {
          const post = new THREE.Mesh(
            new THREE.CylinderGeometry(0.025, 0.025, 0.68, 8),
            metalMat
          );
          post.position.set(px, mod.radius + 0.38, pz);
          highDetail.add(post);
        }
      }

      clearedSides.forEach((side) => {
        const boomLen = wingStartZ - 0.15;
        // Twin horizontal lattice truss rails extending outward past module hull
        for (const bx of [-0.18, 0.18]) {
          for (const by of [trussY - 0.1, trussY + 0.1]) {
            const rail = new THREE.Mesh(
              new THREE.CylinderGeometry(0.022, 0.022, boomLen, 8),
              metalMat
            );
            rail.rotation.x = Math.PI / 2;
            rail.position.set(bx, by, side * (boomLen * 0.5));
            highDetail.add(rail);
          }
        }
        // Cross-brace frames along the outward truss boom
        [0.45, boomLen * 0.65, boomLen - 0.08].forEach((bz) => {
          const frame = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.22, 0.05), metalMat);
          frame.position.set(0, trussY, side * bz);
          highDetail.add(frame);
        });

        const wing = new THREE.Group();
        wing.position.set(0, trussY, side * wingStartZ);
        wing.rotation.z = 0.18;

        const deployMast = new THREE.Mesh(
          new THREE.CylinderGeometry(0.032, 0.038, wingLen + 0.2, 8),
          metalMat
        );
        deployMast.rotation.x = Math.PI / 2;
        deployMast.position.set(0, 0, side * (wingLen * 0.5 + 0.1));
        wing.add(deployMast);

        [-0.44, 0.44].forEach((bx) => {
          const blanket = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.03, wingLen), solarMat);
          blanket.position.set(bx, 0, side * (wingLen * 0.5 + 0.12));
          wing.add(blanket);
        });

        [0.12, wingLen * 0.5 + 0.12, wingLen + 0.12].forEach((sz) => {
          const spreader = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.04, 0.05), metalMat);
          spreader.position.set(0, 0, side * sz);
          wing.add(spreader);
        });

        highDetail.add(wing);
      });
    }
  }

  if (mod.shape === 'docking_port') {
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x98958c,
      metalness: 0.82,
      roughness: 0.25,
    });
    const guideRing = new THREE.Mesh(
      new THREE.TorusGeometry(mod.radius * 0.78, 0.09, 12, 24),
      ringMat
    );
    guideRing.rotation.y = Math.PI / 2;
    guideRing.position.x = mod.length * 0.35;
    highDetail.add(guideRing);
  }

  // Low-detail LOD proxy for distant modules (>= 24 m)
  const lowShellGeo = new THREE.CylinderGeometry(
    mod.radius,
    mod.radius,
    mod.length,
    14,
    1,
    mod.shape === 'docking_port'
  );
  lowShellGeo.rotateZ(Math.PI / 2);
  const lowHullMat = new THREE.MeshStandardMaterial({
    color: isSelected ? 0xc8b88a : 0x7c7a74,
    metalness: 0.45,
    roughness: 0.48,
  });
  const lowShell = new THREE.Mesh(lowShellGeo, lowHullMat);
  lowDetail.add(lowShell);

  lod.addLevel(highDetail, 0);
  lod.addLevel(lowDetail, 24);
  group.add(lod);
  group.traverse((c) => {
    c.layers.enable(1);
  });

  return group;
}

/**
 * Builds functional zone Group with raycast envelope, thin zone accent frame,
 * and LOD switching between high-detail procedural interior kit and simple proxy block.
 */
export function buildZoneGroup(
  zone: HabitatZone,
  status: 'normal' | 'warning' | 'critical',
  isSelected: boolean,
  isHovered: boolean,
  kitAssets?: InteriorKitAssets
): THREE.Group {
  const group = new THREE.Group();
  group.position.set(zone.position[0], zone.position[1], zone.position[2]);
  group.rotation.set(zone.rotation[0], zone.rotation[1], zone.rotation[2]);
  group.userData = { itemType: 'zone', itemId: zone.id };

  const meta = ZONE_META[zone.type];
  const baseColor = new THREE.Color(zone.customColor || meta.color);
  const [lx, ly, lz] = zone.dimensions;

  const boxGeo = new THREE.BoxGeometry(lx, ly, lz);
  const emissiveColor =
    status === 'critical'
      ? new THREE.Color(0xd0675a)
      : status === 'warning'
      ? new THREE.Color(0xc99a4b)
      : new THREE.Color(0x000000);

  const isSleep = zone.type === 'sleep';
  // Very subtle bounding tint so realistic neutral interior hardware dominates cleanly
  const boxMat = new THREE.MeshStandardMaterial({
    color: isSelected || isHovered ? baseColor : new THREE.Color(0x3a3935),
    emissive: emissiveColor,
    emissiveIntensity: status === 'critical' ? 0.18 : status === 'warning' ? 0.14 : 0,
    transparent: true,
    opacity: isSelected || isHovered ? 0.15 : isSleep ? 0.01 : 0.035,
    roughness: 0.55,
    metalness: 0.1,
    depthWrite: false,
  });

  const boxMesh = new THREE.Mesh(boxGeo, boxMat);
  boxMesh.userData = { itemType: 'zone', itemId: zone.id, isPulseTarget: true };
  boxMesh.layers.enable(1); // Raycast layer 1
  boxMesh.renderOrder = 2;
  group.add(boxMesh);

  const edgeColor =
    status === 'critical'
      ? 0xd0675a
      : status === 'warning'
      ? 0xc99a4b
      : isSelected
      ? 0xeceae4
      : baseColor.getHex();
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(boxGeo),
    new THREE.LineBasicMaterial({
      color: edgeColor,
      transparent: true,
      opacity: isSelected
        ? 0.95
        : status !== 'normal'
        ? 0.65
        : isHovered
        ? 0.65
        : isSleep
        ? 0.08
        : 0.38,
    })
  );
  group.add(edges);

  // LOD for zone interior equipment
  const lod = new THREE.LOD();
  const detailedEquip = kitAssets
    ? buildDetailedZoneEquipment(zone.type, zone.dimensions, kitAssets)
    : new THREE.Group();
  detailedEquip.traverse((c) => {
    const mesh = c as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.layers.enable(1);
    }
  });

  const proxyEquip = new THREE.Mesh(
    new THREE.BoxGeometry(lx * 0.82, ly * 0.78, lz * 0.78),
    kitAssets
      ? kitAssets.wallPanelMat
      : new THREE.MeshStandardMaterial({ color: 0xd8d3c4, roughness: 0.6 })
  );

  lod.addLevel(detailedEquip, 0);
  lod.addLevel(proxyEquip, 16);
  group.add(lod);
  group.traverse((c) => {
    c.layers.enable(1);
  });

  return group;
}

export function buildHatchGroup(
  hatch: HabitatHatch,
  isSelected: boolean,
  kitAssets?: InteriorKitAssets,
  modules?: HabitatModule[]
): THREE.Group {
  const group = new THREE.Group();
  group.position.set(hatch.position[0], hatch.position[1], hatch.position[2]);
  group.userData = { itemType: 'hatch', itemId: hatch.id };

  if (modules && modules.length > 0) {
    const modA = modules.find((m) => m.id === hatch.moduleAId);
    const modB = hatch.moduleBId ? modules.find((m) => m.id === hatch.moduleBId) : null;
    if (modA) {
      const dx = modB ? modB.position[0] - modA.position[0] : hatch.position[0] - modA.position[0];
      const dz = modB ? modB.position[2] - modA.position[2] : hatch.position[2] - modA.position[2];
      if (Math.hypot(dx, dz) > 0.05) {
        const axis =
          Math.abs(dz) > Math.abs(dx)
            ? new THREE.Vector3(0, 0, Math.sign(dz) || 1)
            : new THREE.Vector3(Math.sign(dx) || 1, 0, 0);
        group.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), axis);
      }
    }
  }

  const statusHex = hatch.blocked
    ? 0xd0675a
    : hatch.isExit
    ? new THREE.Color(EXIT_HATCH_COLOR).getHex()
    : 0x98958c;

  const collarMat = kitAssets
    ? kitAssets.brushedMetalMat
    : new THREE.MeshStandardMaterial({ color: 0x98958c, metalness: 0.82, roughness: 0.28 });

  // Neutral metallic CBM bulkhead ring flange
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.065, 10, 24), collarMat);
  collar.rotation.y = Math.PI / 2;
  collar.layers.enable(1);
  collar.userData = { itemType: 'hatch', itemId: hatch.id };
  group.add(collar);

  // Thin matte status ring (no glow)
  const statusMat = new THREE.MeshStandardMaterial({
    color: statusHex,
    emissive: statusHex,
    emissiveIntensity: hatch.isExit || hatch.blocked ? 0.28 : 0.08,
    metalness: 0.35,
    roughness: 0.38,
  });
  const statusRing = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.02, 8, 24), statusMat);
  statusRing.rotation.y = Math.PI / 2;
  statusRing.layers.enable(1);
  statusRing.userData = { itemType: 'hatch', itemId: hatch.id };
  group.add(statusRing);

  // Mechanical latch bar + dogging handle
  const latchBar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.34), collarMat);
  latchBar.position.set(0, 0.42, 0);
  group.add(latchBar);

  // If blocked or external exit, show pressurized hatch door plate with circular viewport
  if (hatch.blocked || hatch.isExit) {
    const doorMat = kitAssets
      ? kitAssets.wallPanelMat
      : new THREE.MeshStandardMaterial({ color: 0xd8d3c4, roughness: 0.5 });
    const doorPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.04, 20), doorMat);
    doorPlate.rotation.z = Math.PI / 2;
    doorPlate.layers.enable(1);
    doorPlate.userData = { itemType: 'hatch', itemId: hatch.id };
    group.add(doorPlate);

    const viewport = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.11, 0.05, 14),
      new THREE.MeshStandardMaterial({
        color: statusHex,
        emissive: statusHex,
        emissiveIntensity: 0.25,
        transparent: true,
        opacity: 0.72,
      })
    );
    viewport.rotation.z = Math.PI / 2;
    group.add(viewport);
  }

  if (isSelected) {
    const selRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.62, 0.025, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0xc8b88a })
    );
    selRing.rotation.y = Math.PI / 2;
    group.add(selRing);
  }

  group.traverse((c) => {
    c.layers.enable(1);
  });

  return group;
}

export function buildNoiseFieldOverlay(layout: HabitatLayout): THREE.Group {
  const group = new THREE.Group();
  for (const z of layout.zones) {
    if (z.noiseClass === 'quiet') continue;
    const isVeryLoud = z.type === 'exercise';
    const maxR = isVeryLoud ? 3.2 : 2.3;
    const color = isVeryLoud ? 0xb06a72 : 0xc99a4b;

    [0.45, 0.72, 1.0].forEach((scale, idx) => {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(maxR * scale - 0.14, maxR * scale, 36),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.34 - idx * 0.09,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(z.position[0], -1.05 + idx * 0.01, z.position[2]);
      group.add(ring);
    });
  }
  return group;
}

export function buildGhostPreviewGroup(
  proposed: HabitatLayout,
  changedZoneIds: string[]
): THREE.Group {
  const group = new THREE.Group();
  for (const z of proposed.zones) {
    if (!changedZoneIds.includes(z.id)) continue;
    const geo = new THREE.BoxGeometry(
      z.dimensions[0],
      z.dimensions[1],
      z.dimensions[2]
    );
    const ghost = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        color: 0xc8b88a,
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
      })
    );
    ghost.position.set(z.position[0], z.position[1], z.position[2]);
    ghost.rotation.set(z.rotation[0], z.rotation[1], z.rotation[2]);
    group.add(ghost);

    const wire = new THREE.LineSegments(
      new THREE.EdgesGeometry(geo),
      new THREE.LineBasicMaterial({ color: 0xc8b88a })
    );
    wire.position.copy(ghost.position);
    wire.rotation.copy(ghost.rotation);
    group.add(wire);
  }
  return group;
}

export function getZoneSeverityMap(
  validation: ValidationResult
): Map<string, 'critical' | 'warning'> {
  const map = new Map<string, 'critical' | 'warning'>();
  for (const issue of validation.issues) {
    if (issue.severity === 'pass') continue;
    for (const id of issue.affectedIds) {
      const prev = map.get(id);
      if (issue.severity === 'critical' || !prev) {
        map.set(id, issue.severity);
      }
    }
  }
  return map;
}

export function disposeObject3D(obj: THREE.Object3D) {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => {
          if (!m.userData?.sharedKit && !m.userData?.sharedExterior) m.dispose();
        });
      } else if (!mesh.material.userData?.sharedKit && !mesh.material.userData?.sharedExterior) {
        mesh.material.dispose();
      }
    }
  });
}
