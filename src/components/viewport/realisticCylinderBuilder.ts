import * as THREE from 'three';
import { getClearedSolarWingSides } from '../../engine/stationBounds';
import type { HabitatModule } from '../../types/habitat';
import type { ExteriorKitAssets } from './exteriorMaterials';
import { buildModuleInteriorFittings, type InteriorKitAssets } from './interiorKit';

// Open front-facing cutaway sector (-0.14π .. +0.38π) keeps the dorsal +Y spine (0.5π)
// 100% solid so the truss, solar arrays, radiators, and antennas never float over an open hole.
const CUTAWAY_OPEN_END = 0.38 * Math.PI;
const CUTAWAY_SOLID_START = CUTAWAY_OPEN_END;
const CUTAWAY_SOLID_LEN = 1.48 * Math.PI; // 0.38π -> 1.86π (-0.14π)

function isAngleCutawayOpen(theta: number): boolean {
  const norm = ((theta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  return norm > 1.86 * Math.PI || norm < CUTAWAY_OPEN_END;
}

/**
 * Adds a strut connecting exact world/local endpoints `a` and `b`.
 */
function pushStrutTransform(
  transforms: THREE.Matrix4[],
  a: THREE.Vector3,
  b: THREE.Vector3,
  radScale = 1
) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  if (len < 0.001) return;
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    dir.normalize()
  );
  transforms.push(new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(radScale, len, radScale)));
}

/**
 * Builds a small, low-profile circular viewport porthole recessed flush into the curved hull.
 */
function buildViewportWindow(
  x: number,
  radius: number,
  theta: number,
  assets: ExteriorKitAssets,
  winRadius = 0.125
): THREE.Group {
  const win = new THREE.Group();
  const ny = Math.sin(theta);
  const nz = Math.cos(theta);
  // Seated slightly inside outer radius so perimeter edges stay flush with the curved skin
  win.position.set(x, ny * (radius - 0.008), nz * (radius - 0.008));

  const normal = new THREE.Vector3(0, ny, nz).normalize();
  win.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);

  // Low-profile titanium retaining bezel (31 cm compact OD)
  const outerBezel = new THREE.Mesh(
    new THREE.CylinderGeometry(winRadius + 0.026, winRadius + 0.036, 0.024, 24),
    assets.windowBezelMat
  );
  outerBezel.castShadow = true;
  outerBezel.receiveShadow = true;
  win.add(outerBezel);

  // Fine recessed gasket rim
  const innerRim = new THREE.Mesh(
    new THREE.TorusGeometry(winRadius, 0.009, 8, 24),
    assets.seamTrimMat
  );
  innerRim.rotation.x = Math.PI / 2;
  innerRim.position.y = 0.011;
  win.add(innerRim);

  // Flush optical sapphire pane
  const glass = new THREE.Mesh(
    new THREE.CylinderGeometry(winRadius * 0.96, winRadius * 0.96, 0.012, 24),
    assets.windowGlassMat
  );
  glass.position.y = 0.008;
  win.add(glass);

  // 8 small instanced retaining fasteners flush on bezel face
  const boltCount = 8;
  const boltGeo = new THREE.CylinderGeometry(0.005, 0.005, 0.008, 6);
  const bolts = new THREE.InstancedMesh(boltGeo, assets.boltMat, boltCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < boltCount; i++) {
    const a = (i / boltCount) * Math.PI * 2;
    const br = winRadius + 0.018;
    dummy.position.set(Math.cos(a) * br, 0.012, Math.sin(a) * br);
    dummy.rotation.set(0, a, 0);
    dummy.updateMatrix();
    bolts.setMatrixAt(i, dummy.matrix);
  }
  bolts.instanceMatrix.needsUpdate = true;
  bolts.computeBoundingSphere();
  win.add(bolts);

  return win;
}

/**
 * Builds a compact, low-profile ISS-style EVA translation handrail seated flush onto the curved skin.
 */
function buildEvaHandrail(
  xCenter: number,
  spanLen: number,
  radius: number,
  theta: number,
  assets: ExteriorKitAssets
): THREE.Group {
  const railGrp = new THREE.Group();
  const ny = Math.sin(theta);
  const nz = Math.cos(theta);
  const standoffH = 0.036;

  railGrp.position.set(xCenter, ny * radius, nz * radius);
  const normal = new THREE.Vector3(0, ny, nz).normalize();
  railGrp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);

  // Compact grab bar along local X
  const barGeo = new THREE.CylinderGeometry(0.009, 0.009, spanLen, 10);
  barGeo.rotateZ(Math.PI / 2);
  const bar = new THREE.Mesh(barGeo, assets.handrailMat);
  bar.position.y = standoffH;
  bar.castShadow = true;
  railGrp.add(bar);

  // Standoff posts + flush mounting feet embedded cleanly into the curved hull
  [-spanLen * 0.43, spanLen * 0.43].forEach((sx) => {
    const post = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.01, standoffH + 0.006, 8),
      assets.windowBezelMat
    );
    post.position.set(sx, (standoffH - 0.006) * 0.5, 0);
    post.castShadow = true;
    railGrp.add(post);

    const foot = new THREE.Mesh(
      new THREE.BoxGeometry(0.028, 0.012, 0.024),
      assets.seamTrimMat
    );
    foot.position.set(sx, 0.001, 0);
    railGrp.add(foot);
  });

  return railGrp;
}

/**
 * Builds the dorsal Pratt truss tower bolted cleanly onto the upper hull spine,
 * twin symmetrical dark blue-brown solar arrays, independent aft white radiators,
 * and forward avionics/communications antennas — with every component physically joined.
 */
function buildDorsalTrussAndArrays(
  mod: HabitatModule,
  assets: ExteriorKitAssets,
  allModules: HabitatModule[] = [mod]
): THREE.Group {
  const dorsal = new THREE.Group();
  const r = mod.radius;

  // 1. Curved dorsal keel mounting cradles & longitudinal beams solidly seated into the hull spine
  const halfX = 0.82;
  const halfW = 0.26;

  [-halfX, halfX].forEach((kx) => {
    const saddle = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.22, 0.7),
      assets.windowBezelMat
    );
    saddle.position.set(kx, r - 0.02, 0);
    saddle.castShadow = true;
    saddle.receiveShadow = true;
    dorsal.add(saddle);
  });

  [-halfW, halfW].forEach((kz) => {
    const keelRail = new THREE.Mesh(
      new THREE.BoxGeometry(halfX * 2 + 0.26, 0.14, 0.11),
      assets.windowBezelMat
    );
    keelRail.position.set(0, r + 0.01, kz);
    keelRail.castShadow = true;
    keelRail.receiveShadow = true;
    dorsal.add(keelRail);
  });

  // 2. Vertical Pratt truss mast connecting directly from keel rails (r + 0.06) to SARJ platform (r + 1.08)
  const mastBaseY = r + 0.06;
  const mastTopY = r + 1.08;
  const mastMidY = (mastBaseY + mastTopY) * 0.5;
  const wingMastY = mastTopY + 0.2;

  const strutGeo = new THREE.CylinderGeometry(0.018, 0.018, 1, 8);
  const strutTransforms: THREE.Matrix4[] = [];

  // 4 vertical truss corner columns
  for (const sx of [-halfX, halfX]) {
    for (const sz of [-halfW, halfW]) {
      pushStrutTransform(
        strutTransforms,
        new THREE.Vector3(sx, mastBaseY, sz),
        new THREE.Vector3(sx, mastTopY, sz),
        1.15
      );
    }
  }
  // Horizontal rectangular truss bays (base, mid, top)
  [mastBaseY, mastMidY, mastTopY].forEach((yy) => {
    pushStrutTransform(
      strutTransforms,
      new THREE.Vector3(-halfX, yy, -halfW),
      new THREE.Vector3(halfX, yy, -halfW)
    );
    pushStrutTransform(
      strutTransforms,
      new THREE.Vector3(-halfX, yy, halfW),
      new THREE.Vector3(halfX, yy, halfW)
    );
    pushStrutTransform(
      strutTransforms,
      new THREE.Vector3(-halfX, yy, -halfW),
      new THREE.Vector3(-halfX, yy, halfW)
    );
    pushStrutTransform(
      strutTransforms,
      new THREE.Vector3(halfX, yy, -halfW),
      new THREE.Vector3(halfX, yy, halfW)
    );
    pushStrutTransform(
      strutTransforms,
      new THREE.Vector3(0, yy, -halfW),
      new THREE.Vector3(0, yy, halfW)
    );
  });
  // Diagonal X-bracing on front/back faces (+Z / -Z)
  for (const sz of [-halfW, halfW]) {
    pushStrutTransform(
      strutTransforms,
      new THREE.Vector3(-halfX, mastBaseY, sz),
      new THREE.Vector3(0, mastMidY, sz),
      0.8
    );
    pushStrutTransform(
      strutTransforms,
      new THREE.Vector3(0, mastBaseY, sz),
      new THREE.Vector3(-halfX, mastMidY, sz),
      0.8
    );
    pushStrutTransform(
      strutTransforms,
      new THREE.Vector3(0, mastBaseY, sz),
      new THREE.Vector3(halfX, mastMidY, sz),
      0.8
    );
    pushStrutTransform(
      strutTransforms,
      new THREE.Vector3(halfX, mastBaseY, sz),
      new THREE.Vector3(0, mastMidY, sz),
      0.8
    );
    pushStrutTransform(
      strutTransforms,
      new THREE.Vector3(-halfX, mastMidY, sz),
      new THREE.Vector3(0, mastTopY, sz),
      0.8
    );
    pushStrutTransform(
      strutTransforms,
      new THREE.Vector3(0, mastMidY, sz),
      new THREE.Vector3(-halfX, mastTopY, sz),
      0.8
    );
    pushStrutTransform(
      strutTransforms,
      new THREE.Vector3(0, mastMidY, sz),
      new THREE.Vector3(halfX, mastTopY, sz),
      0.8
    );
    pushStrutTransform(
      strutTransforms,
      new THREE.Vector3(halfX, mastMidY, sz),
      new THREE.Vector3(0, mastTopY, sz),
      0.8
    );
  }
  // Diagonal end braces on -X / +X truss sides
  for (const sx of [-halfX, halfX]) {
    pushStrutTransform(
      strutTransforms,
      new THREE.Vector3(sx, mastBaseY, -halfW),
      new THREE.Vector3(sx, mastMidY, halfW),
      0.78
    );
    pushStrutTransform(
      strutTransforms,
      new THREE.Vector3(sx, mastBaseY, halfW),
      new THREE.Vector3(sx, mastMidY, -halfW),
      0.78
    );
    pushStrutTransform(
      strutTransforms,
      new THREE.Vector3(sx, mastMidY, -halfW),
      new THREE.Vector3(sx, mastTopY, halfW),
      0.78
    );
    pushStrutTransform(
      strutTransforms,
      new THREE.Vector3(sx, mastMidY, halfW),
      new THREE.Vector3(sx, mastTopY, -halfW),
      0.78
    );
  }

  // Upper truss transition cap plate + SARJ rotary hub
  const trussCapPlate = new THREE.Mesh(
    new THREE.BoxGeometry(halfX * 2 + 0.14, 0.07, halfW * 2 + 0.14),
    assets.windowBezelMat
  );
  trussCapPlate.position.set(0, mastTopY, 0);
  trussCapPlate.castShadow = true;
  dorsal.add(trussCapPlate);

  const sarjDrum = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.24, 0.72, 24),
    assets.kaptonFoilMat
  );
  sarjDrum.rotation.x = Math.PI / 2;
  sarjDrum.position.set(0, wingMastY, 0);
  sarjDrum.castShadow = true;
  dorsal.add(sarjDrum);

  const sarjCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.27, 0.27, 0.12, 24),
    assets.windowBezelMat
  );
  sarjCollar.rotation.x = Math.PI / 2;
  sarjCollar.position.set(0, wingMastY, 0);
  dorsal.add(sarjCollar);

  // Horizontal cross-truss boom extending outward beyond hull radius to cleared sides only
  const boomLoY = wingMastY - 0.14;
  const boomHiY = wingMastY + 0.14;
  const boomOutZ = r + 0.62;
  const wingStartZ = r + 0.72;
  const wingLen = 5.4;
  const clearedSides = getClearedSolarWingSides(mod, allModules, wingStartZ, wingLen, 1.05);
  const boomMinZ = clearedSides.includes(-1) ? -boomOutZ : -0.3;
  const boomMaxZ = clearedSides.includes(1) ? boomOutZ : 0.3;

  for (const sy of [boomLoY, boomHiY]) {
    for (const sx of [-0.21, 0.21]) {
      pushStrutTransform(
        strutTransforms,
        new THREE.Vector3(sx, sy, boomMinZ),
        new THREE.Vector3(sx, sy, boomMaxZ),
        0.98
      );
    }
  }
  const ribSteps: number[] = [0];
  for (let z = 0.65; z < Math.abs(boomMinZ) - 0.15; z += 0.65) {
    ribSteps.push(-z);
  }
  if (boomMinZ < -0.35) ribSteps.push(boomMinZ);
  for (let z = 0.65; z < Math.abs(boomMaxZ) - 0.15; z += 0.65) {
    ribSteps.push(z);
  }
  if (boomMaxZ > 0.35) ribSteps.push(boomMaxZ);

  ribSteps.forEach((bz) => {
    pushStrutTransform(
      strutTransforms,
      new THREE.Vector3(-0.21, boomLoY, bz),
      new THREE.Vector3(0.21, boomHiY, bz),
      0.75
    );
    pushStrutTransform(
      strutTransforms,
      new THREE.Vector3(0.21, boomLoY, bz),
      new THREE.Vector3(-0.21, boomHiY, bz),
      0.75
    );
    pushStrutTransform(
      strutTransforms,
      new THREE.Vector3(-0.21, boomLoY, bz),
      new THREE.Vector3(-0.21, boomHiY, bz),
      0.75
    );
    pushStrutTransform(
      strutTransforms,
      new THREE.Vector3(0.21, boomLoY, bz),
      new THREE.Vector3(0.21, boomHiY, bz),
      0.75
    );
  });

  const trussInst = new THREE.InstancedMesh(strutGeo, assets.trussMat, strutTransforms.length);
  trussInst.castShadow = true;
  trussInst.receiveShadow = true;
  strutTransforms.forEach((m, idx) => trussInst.setMatrixAt(idx, m));
  trussInst.instanceMatrix.needsUpdate = true;
  trussInst.computeBoundingSphere();
  dorsal.add(trussInst);

  // 3. Symmetrical Dark Blue-Brown Solar Array Wings mounted strictly outward on cleared trusses
  const blanketW = 0.88;
  clearedSides.forEach((side) => {
    // Solid tip yoke block clamping cross-truss boom directly onto beta gimbal
    const tipYoke = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.34, 0.12),
      assets.windowBezelMat
    );
    tipYoke.position.set(0, wingMastY, side * boomOutZ);
    tipYoke.castShadow = true;
    dorsal.add(tipYoke);

    const wing = new THREE.Group();
    wing.position.set(0, wingMastY, side * wingStartZ);
    // Identical solar pitch on both wings so port & starboard arrays are symmetrical
    wing.rotation.z = 0.24;

    const gimbal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.15, 0.17, 0.34, 16),
      assets.kaptonFoilMat
    );
    gimbal.rotation.x = Math.PI / 2;
    gimbal.castShadow = true;
    wing.add(gimbal);

    const deployMast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.046, wingLen + 0.36, 10),
      assets.trussMat
    );
    deployMast.rotation.x = Math.PI / 2;
    deployMast.position.set(0, 0, side * (wingLen * 0.5 + 0.18));
    deployMast.castShadow = true;
    wing.add(deployMast);

    // Twin parallel dark blue-brown photovoltaic blankets per wing
    [-0.54, 0.54].forEach((bx) => {
      const blanket = new THREE.Mesh(
        new THREE.BoxGeometry(blanketW, 0.02, wingLen),
        assets.solarArrayMat
      );
      blanket.position.set(bx, 0, side * (wingLen * 0.5 + 0.24));
      blanket.castShadow = true;
      blanket.receiveShadow = true;
      wing.add(blanket);
    });

    // Root, mid-span, and tip spreader bars connecting both blankets cleanly to the deployment mast
    [0.24, wingLen * 0.5 + 0.24, wingLen + 0.24].forEach((sz) => {
      const spreader = new THREE.Mesh(
        new THREE.BoxGeometry(2.06, 0.042, 0.055),
        assets.trussMat
      );
      spreader.position.set(0, 0, side * sz);
      spreader.castShadow = true;
      wing.add(spreader);
    });

    dorsal.add(wing);
  });

  // 4. Flat White Thermal Radiator Panels on Dedicated Aft Supports (clear of hull & solar arrays)
  const radX = Math.min(mod.length * 0.29, 2.38);

  // Curved aft hull pedestal seated solidly into dorsal spine
  const radBase = new THREE.Mesh(
    new THREE.BoxGeometry(0.54, 0.2, 0.62),
    assets.windowBezelMat
  );
  radBase.position.set(radX, r - 0.02, 0);
  radBase.castShadow = true;
  radBase.receiveShadow = true;
  dorsal.add(radBase);

  const radPylon = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.105, 0.64, 14),
    assets.trussMat
  );
  radPylon.position.set(radX, r + 0.38, 0);
  radPylon.castShadow = true;
  dorsal.add(radPylon);

  // Diagonal stabilizer struts from pedestal edges to swivel collar
  const radStrutMats: THREE.Matrix4[] = [];
  [-0.2, 0.2].forEach((dx) => {
    pushStrutTransform(
      radStrutMats,
      new THREE.Vector3(radX + dx, r + 0.06, 0),
      new THREE.Vector3(radX, r + 0.64, 0),
      0.85
    );
  });
  const radStrutInst = new THREE.InstancedMesh(strutGeo, assets.trussMat, radStrutMats.length);
  radStrutMats.forEach((m, idx) => radStrutInst.setMatrixAt(idx, m));
  radStrutInst.instanceMatrix.needsUpdate = true;
  dorsal.add(radStrutInst);

  const radSwivelHub = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.11, 0.24, 16),
    assets.windowBezelMat
  );
  radSwivelHub.position.set(radX, r + 0.68, 0);
  radSwivelHub.castShadow = true;
  dorsal.add(radSwivelHub);

  // Horizontal outrigger support boom connecting swivel hub cleanly to both flat radiator wings
  const radOutrigger = new THREE.Mesh(
    new THREE.CylinderGeometry(0.038, 0.038, 1.24, 12),
    assets.trussMat
  );
  radOutrigger.rotation.x = Math.PI / 2;
  radOutrigger.position.set(radX, r + 0.68, 0);
  radOutrigger.castShadow = true;
  dorsal.add(radOutrigger);

  [-1, 1].forEach((side) => {
    const radWing = new THREE.Group();
    radWing.position.set(radX, r + 0.68, side * 0.56);
    // Symmetrical gentle outward V-cant (~16 deg) clearing hull by >=0.68 m and solar arrays by >0.9 m
    radWing.rotation.x = side * 0.28;

    const rootClamp = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.12, 0.14),
      assets.windowBezelMat
    );
    rootClamp.castShadow = true;
    radWing.add(rootClamp);

    // Central fluid manifold spine running up the back of the flat panel from the root clamp
    const manifold = new THREE.Mesh(
      new THREE.CylinderGeometry(0.024, 0.028, 2.34, 10),
      assets.trussMat
    );
    manifold.position.set(0, 1.18, 0);
    manifold.castShadow = true;
    radWing.add(manifold);

    // Single flat white ceramic radiator panel (zero segment wobble, zero hull/array contact)
    const panel = new THREE.Mesh(
      new THREE.BoxGeometry(0.86, 2.18, 0.024),
      assets.radiatorMat
    );
    panel.position.set(0, 1.25, 0);
    panel.castShadow = true;
    panel.receiveShadow = true;
    radWing.add(panel);

    // Flush metallic top & bottom frame trim bars
    [0.16, 2.34].forEach((ey) => {
      const frameBar = new THREE.Mesh(
        new THREE.BoxGeometry(0.88, 0.032, 0.032),
        assets.trussMat
      );
      frameBar.position.set(0, ey, 0);
      radWing.add(frameBar);
    });

    dorsal.add(radWing);
  });

  // 5. Communications & Navigation Antennas (forward dorsal avionics deck — every base embedded flush)
  const antX = -Math.min(mod.length * 0.28, 2.25);
  const avionicsPallet = new THREE.Mesh(
    new THREE.BoxGeometry(0.92, 0.18, 0.72),
    assets.windowBezelMat
  );
  avionicsPallet.position.set(antX, r - 0.03, 0);
  avionicsPallet.castShadow = true;
  avionicsPallet.receiveShadow = true;
  dorsal.add(avionicsPallet);

  // Ku-Band Parabolic Dish Antenna cleanly mounted from avionics pallet (y = r + 0.04) up to gimbal hub (y = r + 0.44)
  const dishMount = new THREE.Mesh(
    new THREE.CylinderGeometry(0.042, 0.056, 0.4, 12),
    assets.trussMat
  );
  dishMount.position.set(antX - 0.14, r + 0.24, -0.14);
  dishMount.castShadow = true;
  dorsal.add(dishMount);

  const dishGimbal = new THREE.Mesh(
    new THREE.SphereGeometry(0.062, 12, 10),
    assets.windowBezelMat
  );
  dishGimbal.position.set(antX - 0.14, r + 0.44, -0.14);
  dorsal.add(dishGimbal);

  const dishGroup = new THREE.Group();
  dishGroup.position.set(antX - 0.14, r + 0.44, -0.14);
  dishGroup.rotation.set(0.45, 0.3, -0.55);

  const dishPoints: THREE.Vector2[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const dr = t * 0.4;
    const dy = dr * dr * 0.72;
    dishPoints.push(new THREE.Vector2(dr, dy));
  }
  const dishGeo = new THREE.LatheGeometry(dishPoints, 24);
  const dishMesh = new THREE.Mesh(dishGeo, assets.radiatorMat);
  dishMesh.castShadow = true;
  dishMesh.receiveShadow = true;
  dishGroup.add(dishMesh);

  // Exact vertex-to-horn tripod struts inside dishGroup
  const tripodMats: THREE.Matrix4[] = [];
  const hornPos = new THREE.Vector3(0, 0.31, 0);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const rAttach = 0.34;
    const rimPos = new THREE.Vector3(
      Math.cos(a) * rAttach,
      rAttach * rAttach * 0.72,
      Math.sin(a) * rAttach
    );
    pushStrutTransform(tripodMats, rimPos, hornPos, 0.42);
  }
  const tripodInst = new THREE.InstancedMesh(strutGeo, assets.seamTrimMat, tripodMats.length);
  tripodMats.forEach((m, idx) => tripodInst.setMatrixAt(idx, m));
  tripodInst.instanceMatrix.needsUpdate = true;
  dishGroup.add(tripodInst);

  const feedHorn = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.022, 0.08, 10),
    assets.kaptonFoilMat
  );
  feedHorn.position.copy(hornPos);
  dishGroup.add(feedHorn);
  dorsal.add(dishGroup);

  // Dual UHF telemetry antennas rooted solidly inside avionicsPallet (y = r + 0.04)
  [0.18, -0.22].forEach((az, idx) => {
    const mHeight = idx === 0 ? 0.62 : 0.44;
    const mastBase = r + 0.04;
    const mast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.018, mHeight, 8),
      assets.trussMat
    );
    mast.position.set(antX + 0.24, mastBase + mHeight * 0.5, az);
    mast.castShadow = true;
    dorsal.add(mast);

    const tipCoil = new THREE.Mesh(
      new THREE.CylinderGeometry(0.026, 0.026, 0.1, 10),
      assets.kaptonFoilMat
    );
    tipCoil.position.set(antX + 0.24, mastBase + mHeight, az);
    dorsal.add(tipCoil);
  });

  // Optical star-tracker on dedicated riser post seated on avionicsPallet
  const trackerPost = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.042, 0.14, 10),
    assets.trussMat
  );
  trackerPost.position.set(antX + 0.08, r + 0.11, 0.2);
  trackerPost.castShadow = true;
  dorsal.add(trackerPost);

  const starTracker = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.056, 0.22, 14),
    assets.windowBezelMat
  );
  starTracker.position.set(antX + 0.08, r + 0.22, 0.2);
  starTracker.rotation.set(0.35, 0, -0.35);
  starTracker.castShadow = true;
  dorsal.add(starTracker);

  return dorsal;
}

/**
 * Builds one aerospace-grade cylindrical habitat module with:
 * - Mostly off-white Beta-cloth thermal insulation panels with slight shade variation
 * - Thin, subtle metallic panel seams & flush instanced fasteners (no heavy black/beige stripes)
 * - Small, flush viewport portholes & compact EVA handrails
 * - Solid outer hull by default; front-facing cutaway sector when `cutawayView` is true
 *   (keeping the dorsal spine solid so truss, solar arrays & radiators stay firmly attached)
 */
export function buildRealisticCylinderGroup(
  mod: HabitatModule,
  exteriorAssets: ExteriorKitAssets,
  isSelected: boolean,
  kitAssets?: InteriorKitAssets,
  interiorFullEnclosure = false,
  cutawayView = false,
  allModules: HabitatModule[] = [mod]
): THREE.Group {
  const group = new THREE.Group();
  group.position.set(mod.position[0], mod.position[1], mod.position[2]);
  group.rotation.set(mod.rotation[0], mod.rotation[1], mod.rotation[2]);
  group.userData = { itemType: 'module', itemId: mod.id, basePos: [...mod.position] };

  const r = mod.radius;
  const len = mod.length;
  const barrelLen = Math.max(2.4, len - 0.96);
  const bayCount = 5;
  const bayLen = barrelLen / bayCount;

  const thetaStart = cutawayView ? CUTAWAY_SOLID_START : 0;
  const thetaLen = cutawayView ? CUTAWAY_SOLID_LEN : Math.PI * 2;
  const radialSegs = cutawayView ? 36 : 48;

  // 1. Mostly off-white Beta-cloth insulation panels with subtle neutral shade variation
  for (let i = 0; i < bayCount; i++) {
    const bx = -barrelLen * 0.5 + bayLen * (i + 0.5);
    const mat = exteriorAssets.blanketMats[i % exteriorAssets.blanketMats.length];

    const bayGeo = new THREE.CylinderGeometry(
      r,
      r,
      bayLen - 0.004,
      radialSegs,
      1,
      true,
      thetaStart,
      thetaLen
    );
    bayGeo.rotateZ(Math.PI / 2);
    const bayMesh = new THREE.Mesh(bayGeo, mat);
    bayMesh.position.x = bx;
    bayMesh.castShadow = true;
    bayMesh.receiveShadow = true;
    bayMesh.layers.enable(1);
    bayMesh.userData = { itemType: 'module', itemId: mod.id };
    group.add(bayMesh);
  }

  // 2. Thin hairline panel seams between bays & subtle longitudinal seams
  for (let i = 0; i <= bayCount; i++) {
    const sx = -barrelLen * 0.5 + bayLen * i;
    const seamGeo = new THREE.CylinderGeometry(
      r + 0.0015,
      r + 0.0015,
      0.009,
      radialSegs,
      1,
      true,
      thetaStart,
      thetaLen
    );
    seamGeo.rotateZ(Math.PI / 2);
    const seamMesh = new THREE.Mesh(
      seamGeo,
      isSelected ? exteriorAssets.selectedAccentMat : exteriorAssets.seamTrimMat
    );
    seamMesh.position.x = sx;
    group.add(seamMesh);
  }

  const stringerCount = 12;
  for (let s = 0; s < stringerCount; s++) {
    const theta = (s / stringerCount) * Math.PI * 2;
    if (cutawayView && isAngleCutawayOpen(theta)) continue;
    const ny = Math.sin(theta);
    const nz = Math.cos(theta);
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(barrelLen, 0.005, 0.008),
      exteriorAssets.seamTrimMat
    );
    strip.position.set(0, ny * (r + 0.001), nz * (r + 0.001));
    strip.rotation.x = -theta;
    group.add(strip);
  }

  // 3. Small flush stainless fasteners along panel seam rings
  const boltsPerRing = 32;
  const boltMatrices: THREE.Matrix4[] = [];
  const upVec = new THREE.Vector3(0, 1, 0);
  const tmpNormal = new THREE.Vector3();
  const tmpPos = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const unitScale = new THREE.Vector3(1, 1, 1);

  for (let i = 0; i <= bayCount; i++) {
    const sx = -barrelLen * 0.5 + bayLen * i;
    for (let b = 0; b < boltsPerRing; b++) {
      const theta = (b / boltsPerRing) * Math.PI * 2;
      if (cutawayView && isAngleCutawayOpen(theta)) continue;
      const ny = Math.sin(theta);
      const nz = Math.cos(theta);
      tmpNormal.set(0, ny, nz).normalize();
      tmpPos.set(sx, ny * (r + 0.003), nz * (r + 0.003));
      tmpQuat.setFromUnitVectors(upVec, tmpNormal);
      boltMatrices.push(new THREE.Matrix4().compose(tmpPos, tmpQuat, unitScale));
    }
  }
  if (boltMatrices.length > 0) {
    const boltGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.007, 6);
    const boltInst = new THREE.InstancedMesh(
      boltGeo,
      exteriorAssets.boltMat,
      boltMatrices.length
    );
    boltMatrices.forEach((mat, idx) => boltInst.setMatrixAt(idx, mat));
    boltInst.instanceMatrix.needsUpdate = true;
    boltInst.computeBoundingSphere();
    group.add(boltInst);
  }

  // 4. Light brushed metallic conical structural bulkhead endcones & berthing flanges
  const coneLen = 0.48;
  const collarR = Math.min(r * 0.63, 1.34);
  [-1, 1].forEach((dir) => {
    const coneCenterX = dir * (barrelLen * 0.5 + coneLen * 0.5);
    const coneGeo = new THREE.CylinderGeometry(
      dir > 0 ? collarR : r,
      dir > 0 ? r : collarR,
      coneLen,
      40,
      1,
      false
    );
    coneGeo.rotateZ(Math.PI / 2);
    const coneMesh = new THREE.Mesh(coneGeo, exteriorAssets.metalMats[0]);
    coneMesh.position.x = coneCenterX;
    coneMesh.castShadow = true;
    coneMesh.receiveShadow = true;
    coneMesh.layers.enable(1);
    coneMesh.userData = { itemType: 'module', itemId: mod.id };
    group.add(coneMesh);

    const flange = new THREE.Mesh(
      new THREE.CylinderGeometry(collarR + 0.025, collarR + 0.025, 0.06, 32),
      exteriorAssets.windowBezelMat
    );
    flange.rotation.z = Math.PI / 2;
    flange.position.x = dir * (barrelLen * 0.5 + coneLen);
    flange.castShadow = true;
    group.add(flange);

    const hatchFace = new THREE.Mesh(
      new THREE.CylinderGeometry(collarR * 0.82, collarR * 0.82, 0.07, 24),
      exteriorAssets.seamTrimMat
    );
    hatchFace.rotation.z = Math.PI / 2;
    hatchFace.position.x = dir * (barrelLen * 0.5 + coneLen + 0.008);
    group.add(hatchFace);
  });

  // 5. Small flush viewport porthole windows centered inside off-white panel bays
  const winSpecs: [number, number][] = [
    [-bayLen, 0.08 * Math.PI],
    [bayLen, -0.22 * Math.PI],
    [0, 0.9 * Math.PI],
  ];
  for (const [wx, wTheta] of winSpecs) {
    if (cutawayView && isAngleCutawayOpen(wTheta)) continue;
    group.add(buildViewportWindow(wx, r, wTheta, exteriorAssets, 0.125));
  }

  // 6. Small flush EVA handrails strictly centered inside panel bays
  const railSpecs: [number, number, number][] = [
    [-bayLen * 1.0, 0.42, -0.05 * Math.PI],
    [bayLen * 1.0, 0.42, 0.06 * Math.PI],
    [0, 0.42, -0.22 * Math.PI],
    [-bayLen * 1.0, 0.42, 0.94 * Math.PI],
    [bayLen * 1.0, 0.42, 0.94 * Math.PI],
    [0, 0.42, 0.66 * Math.PI],
  ];
  for (const [rx, rLen, rTheta] of railSpecs) {
    if (cutawayView && isAngleCutawayOpen(rTheta)) continue;
    group.add(buildEvaHandrail(rx, rLen, r, rTheta, exteriorAssets));
  }

  // 7. Internal floor deck + detailed interior architecture (revealed cleanly when Cutaway or 1st-person)
  const floorWidth = r * 1.55;
  const deckMat = kitAssets ? kitAssets.deckCompositeMat : exteriorAssets.seamTrimMat;
  const floorDeck = new THREE.Mesh(
    new THREE.BoxGeometry(len - 0.22, 0.06, floorWidth),
    deckMat
  );
  floorDeck.position.y = -r * 0.52;
  floorDeck.receiveShadow = true;
  group.add(floorDeck);

  if (kitAssets && (cutawayView || interiorFullEnclosure)) {
    group.add(
      buildModuleInteriorFittings(
        mod,
        kitAssets,
        interiorFullEnclosure,
        cutawayView && !interiorFullEnclosure
          ? { start: CUTAWAY_SOLID_START, length: CUTAWAY_SOLID_LEN }
          : undefined
      )
    );
  }

  // 8. Dorsal truss mast, two symmetrical dark blue-brown solar arrays, flat white radiators & antennas
  // Seated directly on the solid upper spine in both exterior & cutaway views (zero floating!)
  const dorsal = buildDorsalTrussAndArrays(mod, exteriorAssets, allModules);
  if (cutawayView) {
    dorsal.traverse((c) => {
      const mesh = c as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = false;
      }
    });
  }
  group.add(dorsal);

  if (isSelected) {
    [-1, 1].forEach((dir) => {
      const selCollar = new THREE.Mesh(
        new THREE.TorusGeometry(collarR + 0.055, 0.026, 8, 36),
        exteriorAssets.selectedAccentMat
      );
      selCollar.rotation.y = Math.PI / 2;
      selCollar.position.x = dir * (barrelLen * 0.5 + coneLen);
      group.add(selCollar);
    });
  }

  group.traverse((c) => {
    c.layers.enable(1);
  });

  return group;
}
