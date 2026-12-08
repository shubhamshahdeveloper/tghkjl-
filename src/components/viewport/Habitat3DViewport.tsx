import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, OrthographicCamera, PerspectiveCamera } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import {
  checkGhostPlacementValidity,
  resolveFirstPersonMove,
} from '../../engine/firstPersonPhysics';
import { moduleLocalToWorld } from '../../engine/geometry';
import { HABITAT_RULES, ZONE_META } from '../../engine/rulesEngine';
import {
  evaluateBreakTest,
  runBodyClearanceCheck,
  sampleCrewAvatarsAtHour,
} from '../../engine/simulations';
import { computeFittedCameraPose } from '../../engine/stationBounds';
import { resolveCinematicTarget, useHabiForgeStore } from '../../store/useHabiForgeStore';
import type { HabitatModule, Vec3 } from '../../types/habitat';
import { AstronautScaleFigure, getAstronautLabelWorldPos } from './AstronautScaleFigure';
import { getAstronautPlacement } from './astronautBuilder';
import { CinematicDockingHatch, type CinematicHatchRefs } from './CinematicDockingHatch';
import { CinematicOverlay } from './CinematicOverlay';
import {
  CinematicSequenceController,
  type InteriorSectionLightsRefs,
  OutsideDepthOfField,
} from './CinematicSequenceController';
import { DockingSystemGLB } from './DockingSystemGLB';
import { createExteriorKitAssets, type ExteriorKitAssets } from './exteriorMaterials';
import { FirstPersonHUD } from './FirstPersonHUD';
import {
  buildGhostPreviewGroup,
  buildHatchGroup,
  buildModuleGroup,
  buildNoiseFieldOverlay,
  buildZoneGroup,
  createRealisticEarthGroup,
  createSolarPanelTexture,
  createStarfield,
  detectSoftwareWebGL,
  disposeObject3D,
  getZoneSeverityMap,
} from './habitatThreeBuilder';
import { createInteriorKitAssets, type InteriorKitAssets } from './interiorKit';
import { buildRealisticCylinderGroup } from './realisticCylinderBuilder';

// Reusable scratch math helpers (zero allocations inside useFrame)
const _dummy = new THREE.Object3D();
const _dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _dragHit = new THREE.Vector3();
const _fpForward = new THREE.Vector3();
const _fpRight = new THREE.Vector3();
const _fpUp = new THREE.Vector3();
const _fpAccel = new THREE.Vector3();
const _fpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _fpRayOrigin = new THREE.Vector3();
const _fpRayDir = new THREE.Vector3();
const _pointerNdc = new THREE.Vector2();
const _projVec = new THREE.Vector3();
const _camWorldPos = new THREE.Vector3();
const _camWorldDir = new THREE.Vector3();
const _toLabelVec = new THREE.Vector3();

function resolveHitItem(
  obj: THREE.Object3D | null
): { itemId: string; itemType: 'zone' | 'module' | 'hatch' } | null {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    const id = cur.userData?.itemId as string | undefined;
    const type = cur.userData?.itemType as 'zone' | 'module' | 'hatch' | undefined;
    if (id && type) {
      return { itemId: id, itemType: type };
    }
    cur = cur.parent;
  }
  return null;
}

interface ProjectedLabelItem {
  id: string;
  worldPos: Vec3;
  node: React.ReactNode;
}

interface SharedSceneRefs {
  orbitRef: React.RefObject<OrbitControlsImpl | null>;
  perspCamRef: React.RefObject<THREE.PerspectiveCamera | null>;
  orthoCamRef: React.RefObject<THREE.OrthographicCamera | null>;
  modulesGroupRef: React.RefObject<THREE.Group | null>;
  zonesGroupRef: React.RefObject<THREE.Group | null>;
  hatchesGroupRef: React.RefObject<THREE.Group | null>;
  fpGhostGroupRef: React.RefObject<THREE.Group | null>;
  glideActive: boolean;
  glideCamPos: THREE.Vector3;
  glideTarget: THREE.Vector3;
  flyInProgress: number;
  explodedFactor: number;
  fpState: {
    flyInPhase: number;
    flyStart: THREE.Vector3;
    flyHatch: THREE.Vector3;
    flyEnd: THREE.Vector3;
    yaw: number;
    pitch: number;
    roll: number;
    velocity: THREE.Vector3;
    heldRotY: number;
    heldPreviewPos: Vec3;
    heldValid: boolean;
    heldModuleId: string;
    lastHudSync: number;
    lastRaycastSync: number;
  };
}

/**
 * Generates immediate RoomEnvironment IBL and upgrades smoothly to local CC0 studio HDRI for realistic metal reflections.
 */
const StudioEnvironment: React.FC = () => {
  const { gl, scene } = useThree();

  useEffect(() => {
    let disposed = false;
    scene.background = new THREE.Color(0x0b0c0e);
    scene.fog = new THREE.FogExp2(0x0b0c0e, 0.0012);

    const pmrem = new THREE.PMREMGenerator(gl);
    pmrem.compileEquirectangularShader();
    let currentTarget: THREE.WebGLRenderTarget | null = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = currentTarget.texture;
    scene.environmentIntensity = 0.72;

    const rgbeLoader = new RGBELoader();
    rgbeLoader.load(
      '/env/studio_small_09_1k.hdr',
      (hdrTex) => {
        if (disposed) {
          hdrTex.dispose();
          return;
        }
        const hdrTarget = pmrem.fromEquirectangular(hdrTex);
        hdrTex.dispose();
        const prev = currentTarget;
        currentTarget = hdrTarget;
        scene.environment = hdrTarget.texture;
        scene.environmentIntensity = 0.72;
        prev?.dispose();
      },
      undefined,
      () => {
        // Keep RoomEnvironment fallback cleanly if HDR load fails
      }
    );

    return () => {
      disposed = true;
      scene.environment = null;
      currentTarget?.dispose();
      currentTarget = null;
      pmrem.dispose();
    };
  }, [gl, scene]);

  return null;
};

/**
 * High-res 2K NASA Blue Marble Earth (large and low in frame), starfield, sharp solar key, and cool Earthshine fill.
 */
const OrbitalBackdrop: React.FC<{ isSoftwareGl: boolean }> = ({ isSoftwareGl }) => {
  const { gl } = useThree();
  const reduceMotion = useHabiForgeStore((s) => s.reduceMotion);

  const stars = useMemo(() => createStarfield(640), []);
  const earthRig = useMemo(() => {
    const maxAniso = gl.capabilities.getMaxAnisotropy();
    const sunDir = new THREE.Vector3(26, 20, 18).normalize();
    const rig = createRealisticEarthGroup(maxAniso, sunDir, 52);
    rig.group.position.set(-6, -59.5, -18);
    return rig;
  }, [gl]);

  useEffect(() => {
    return () => {
      disposeObject3D(stars);
      earthRig.dispose();
    };
  }, [stars, earthRig]);

  useFrame((_state, delta) => {
    if (reduceMotion) return;
    const dt = Math.min(0.1, delta);
    earthRig.surfaceMesh.rotation.y += dt * 0.008;
    earthRig.cloudsMesh.rotation.y += dt * 0.012;
  });

  return (
    <>
      <primitive object={stars} />
      <primitive object={earthRig.group} />
      <hemisphereLight args={[0x222a36, 0x4b637e, 0.24]} />
      <directionalLight
        color={0xfff8ee}
        intensity={3.1}
        position={[26, 20, 18]}
        castShadow={!isSoftwareGl}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0003}
        shadow-normalBias={0.015}
        shadow-radius={1.2}
        shadow-camera-left={-18}
        shadow-camera-right={18}
        shadow-camera-top={16}
        shadow-camera-bottom={-16}
        shadow-camera-near={2}
        shadow-camera-far={75}
      />
      <directionalLight color={0x86a8cc} intensity={0.44} position={[-12, -24, -14]} />
    </>
  );
};

/**
 * Renders a crisp 1:1 meter inner-width caliper across the active or selected module.
 */
const ModuleScaleCaliper: React.FC<{ mod: HabitatModule }> = ({ mod }) => {
  const innerRadius = Math.max(0.4, mod.radius - HABITAT_RULES.hullWallThicknessM);
  const rotY = mod.rotation[1] || 0;

  const caliperGeo = useMemo(() => {
    const pts = [
      new THREE.Vector3(0, 0, -innerRadius),
      new THREE.Vector3(0, 0, innerRadius),
      new THREE.Vector3(-0.18, 0, -innerRadius),
      new THREE.Vector3(0.18, 0, -innerRadius),
      new THREE.Vector3(-0.18, 0, innerRadius),
      new THREE.Vector3(0.18, 0, innerRadius),
    ];
    return new THREE.BufferGeometry().setFromPoints(pts);
  }, [innerRadius]);

  useEffect(() => {
    return () => caliperGeo.dispose();
  }, [caliperGeo]);

  return (
    <group
      position={[mod.position[0], mod.position[1] - mod.radius * 0.45, mod.position[2]]}
      rotation={[0, rotY, 0]}
    >
      <lineSegments geometry={caliperGeo}>
        <lineBasicMaterial color={0xc8b88a} />
      </lineSegments>
    </group>
  );
};

interface HabitatSceneProps {
  isSoftwareGl: boolean;
  setHeldInvalidReason: (reason: string | null) => void;
  projectedLabels: ProjectedLabelItem[];
  labelDomMapRef: React.MutableRefObject<Map<string, HTMLDivElement>>;
}

const HabitatScene: React.FC<HabitatSceneProps> = ({
  isSoftwareGl,
  setHeldInvalidReason,
  projectedLabels,
  labelDomMapRef,
}) => {
  const { gl, size, scene } = useThree();

  const layout = useHabiForgeStore((s) => s.layout);
  const validation = useHabiForgeStore((s) => s.validation);
  const selectedId = useHabiForgeStore((s) => s.selectedId);
  const selectedKind = useHabiForgeStore((s) => s.selectedKind);
  const selectedZoneIds = useHabiForgeStore((s) => s.selectedZoneIds);
  const hoveredId = useHabiForgeStore((s) => s.hoveredId);
  const hiddenZoneTypes = useHabiForgeStore((s) => s.hiddenZoneTypes);
  const cameraPreset = useHabiForgeStore((s) => s.cameraPreset);
  const cameraPresetNonce = useHabiForgeStore((s) => s.cameraPresetNonce);
  const cameraFocusTarget = useHabiForgeStore((s) => s.cameraFocusTarget);
  const cameraFov = useHabiForgeStore((s) => s.cameraFov);
  const showGrid = useHabiForgeStore((s) => s.showGrid);
  const showLabels = useHabiForgeStore((s) => s.showLabels);
  const showMeasurements = useHabiForgeStore((s) => s.showMeasurements);
  const showAstronaut = useHabiForgeStore((s) => s.showAstronaut);
  const cutawayView = useHabiForgeStore((s) => s.cutawayView);
  const explodedView = useHabiForgeStore((s) => s.explodedView);
  const noiseHeatmap = useHabiForgeStore((s) => s.noiseHeatmap);
  const emergencyMode = useHabiForgeStore((s) => s.emergencyMode);
  const reduceMotion = useHabiForgeStore((s) => s.reduceMotion);
  const flyInTrigger = useHabiForgeStore((s) => s.flyInTrigger);
  const optimizationCandidates = useHabiForgeStore((s) => s.optimizationCandidates);
  const previewCandidateId = useHabiForgeStore((s) => s.previewCandidateId);

  const firstPersonMode = useHabiForgeStore((s) => s.firstPersonMode);
  const cinematicPhase = useHabiForgeStore((s) => s.cinematicPhase);
  const cinematicHatchId = useHabiForgeStore((s) => s.cinematicHatchId);
  const finishCinematicEnter = useHabiForgeStore((s) => s.finishCinematicEnter);
  const finishCinematicExit = useHabiForgeStore((s) => s.finishCinematicExit);
  const fpWalkMode = useHabiForgeStore((s) => s.fpWalkMode);
  const fpHeldZoneId = useHabiForgeStore((s) => s.fpHeldZoneId);
  const snapEnabled = useHabiForgeStore((s) => s.snapEnabled);

  const activeSimTool = useHabiForgeStore((s) => s.activeSimTool);
  const crewDayHour = useHabiForgeStore((s) => s.crewDayHour);
  const crewDayPlaying = useHabiForgeStore((s) => s.crewDayPlaying);
  const spofHighlightHatchIds = useHabiForgeStore((s) => s.spofHighlightHatchIds);
  const breakTestFocusHatchId = useHabiForgeStore((s) => s.breakTestFocusHatchId);
  const breakTestPreviewFix = useHabiForgeStore((s) => s.breakTestPreviewFix);
  const emergencyDrill = useHabiForgeStore((s) => s.emergencyDrill);
  const bodyClearanceConfig = useHabiForgeStore((s) => s.bodyClearanceConfig);
  const editorTool = useHabiForgeStore((s) => s.editorTool);

  const orbitRef = useRef<OrbitControlsImpl | null>(null);
  const perspCamRef = useRef<THREE.PerspectiveCamera | null>(null);
  const orthoCamRef = useRef<THREE.OrthographicCamera | null>(null);
  const modulesGroupRef = useRef<THREE.Group | null>(null);
  const zonesGroupRef = useRef<THREE.Group | null>(null);
  const hatchesGroupRef = useRef<THREE.Group | null>(null);
  const cinematicHatchGroupRef = useRef<THREE.Group | null>(null);
  const overlayGroupRef = useRef<THREE.Group | null>(null);
  const fpGhostGroupRef = useRef<THREE.Group | null>(null);
  const dockingGroupRef = useRef<THREE.Group | null>(null);
  const emergencyParticlesRef = useRef<THREE.InstancedMesh | null>(null);
  const crewAvatarsMeshRef = useRef<THREE.InstancedMesh | null>(null);

  // Articulated primary docking hatch refs & section-by-section interior lights
  const hatchLockRingRef = useRef<THREE.Group | null>(null);
  const hatchDoorHingeRef = useRef<THREE.Group | null>(null);
  const hatchStatusMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const hatchSpillLightRef = useRef<THREE.PointLight | null>(null);
  const hatchSpillConeMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const hatchRefs = useMemo<CinematicHatchRefs>(
    () => ({
      lockRingRef: hatchLockRingRef,
      doorHingeRef: hatchDoorHingeRef,
      statusMatRef: hatchStatusMatRef,
      spillLightRef: hatchSpillLightRef,
      spillConeMatRef: hatchSpillConeMatRef,
    }),
    []
  );

  const section0LightRef = useRef<THREE.PointLight | null>(null);
  const section1LightRef = useRef<THREE.PointLight | null>(null);
  const section2LightRef = useRef<THREE.PointLight | null>(null);
  const sectionLightsRefs = useMemo<InteriorSectionLightsRefs>(
    () => ({
      section0Ref: section0LightRef,
      section1Ref: section1LightRef,
      section2Ref: section2LightRef,
    }),
    []
  );

  const dofStrengthRef = useRef(1);
  const focusDistRef = useRef(14);
  const skipTransitionGlideRef = useRef(false);
  const hasInitialFitRef = useRef(false);

  const initialFit = useMemo(
    () => computeFittedCameraPose(layout, cameraFov, (size.width || 960) / (size.height || 600)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const sharedRef = useRef<SharedSceneRefs>({
    orbitRef,
    perspCamRef,
    orthoCamRef,
    modulesGroupRef,
    zonesGroupRef,
    hatchesGroupRef,
    fpGhostGroupRef,
    glideActive: false,
    glideCamPos: new THREE.Vector3(...initialFit.position),
    glideTarget: new THREE.Vector3(...initialFit.target),
    flyInProgress: 1,
    explodedFactor: 0,
    fpState: {
      flyInPhase: 1,
      flyStart: new THREE.Vector3(9.2, 6.2, 11.4),
      flyHatch: new THREE.Vector3(0, 0, -2),
      flyEnd: new THREE.Vector3(0, 0, 0),
      yaw: -Math.PI / 2,
      pitch: 0,
      roll: 0,
      velocity: new THREE.Vector3(),
      heldRotY: 0,
      heldPreviewPos: [0, 0, 0],
      heldValid: true,
      heldModuleId: '',
      lastHudSync: 0,
      lastRaycastSync: 0,
    },
  });

  // Primary realistic cylindrical module upgraded first before applying across the full station
  const heroCylinderMod = useMemo(
    () =>
      layout.modules.find((m) => m.id === 'mod-hab') ||
      layout.modules.find((m) => m.shape === 'cylinder') ||
      null,
    [layout.modules]
  );

  const stateRef = useRef({
    layout,
    validation,
    selectedId,
    hoveredId,
    showLabels,
    showMeasurements,
    explodedView,
    emergencyMode,
    reduceMotion,
    firstPersonMode,
    cinematicPhase,
    fpWalkMode,
    fpHeldZoneId,
    snapEnabled,
    activeSimTool,
    crewDayHour,
    crewDayPlaying,
    emergencyDrill,
    editorTool,
    heroCylinderModId: heroCylinderMod?.id || null,
  });
  stateRef.current = {
    layout,
    validation,
    selectedId,
    hoveredId,
    showLabels,
    showMeasurements,
    explodedView,
    emergencyMode,
    reduceMotion,
    firstPersonMode,
    cinematicPhase,
    fpWalkMode,
    fpHeldZoneId,
    snapEnabled,
    activeSimTool,
    crewDayHour,
    crewDayPlaying,
    emergencyDrill,
    editorTool,
    heroCylinderModId: heroCylinderMod?.id || null,
  };

  const fpGhostEdgesGeo = useMemo(() => {
    const box = new THREE.BoxGeometry(1, 1, 1);
    const edges = new THREE.EdgesGeometry(box);
    box.dispose();
    return edges;
  }, []);

  useEffect(() => {
    return () => {
      fpGhostEdgesGeo.dispose();
    };
  }, [fpGhostEdgesGeo]);

  // Shared procedural & PBR materials/textures
  const assets = useMemo(() => {
    const maxAniso = gl.capabilities.getMaxAnisotropy();
    const solarTex = createSolarPanelTexture(maxAniso);
    const kitAssets: InteriorKitAssets = createInteriorKitAssets(maxAniso);
    const exteriorAssets: ExteriorKitAssets = createExteriorKitAssets(maxAniso);
    return { solarTex, kitAssets, exteriorAssets };
  }, [gl]);

  useEffect(() => {
    return () => {
      assets.solarTex.dispose();
      assets.kitAssets.dispose();
      assets.exteriorAssets.dispose();
    };
  }, [assets]);

  // Mount NASA Orbiter Docking System GLB on the outer forward bulkhead without intersecting adjacent modules
  const dockingAttachMod = useMemo(() => {
    if (!heroCylinderMod) return null;
    const attachedFwdPort = layout.modules.find(
      (m) => m.id === 'mod-dock-fwd' && m.connections.includes(heroCylinderMod.id)
    );
    if (attachedFwdPort) return attachedFwdPort;
    return heroCylinderMod.connections.length <= 1 ? heroCylinderMod : null;
  }, [layout.modules, heroCylinderMod]);

  const cinematicTarget = useMemo(
    () => resolveCinematicTarget(layout, cinematicHatchId),
    [layout, cinematicHatchId]
  );

  // Interior section light anchor positions inside reachable station modules
  const interiorLightPositions = useMemo<[Vec3, Vec3, Vec3]>(() => {
    const [sx, sy, sz] = cinematicTarget.spawnPos;
    const wingModules = layout.modules.filter(
      (m) => m.shape === 'cylinder' || m.shape === 'node'
    );
    const leftWing = wingModules.find((m) => m.position[0] < sx - 1.5);
    const rightWing = wingModules.find((m) => m.position[0] > sx + 1.5);
    return [
      [sx, sy + 1.05, sz],
      leftWing
        ? [leftWing.position[0], leftWing.position[1] + 1.15, leftWing.position[2]]
        : [sx - 4.4, sy + 1.15, sz],
      rightWing
        ? [rightWing.position[0], rightWing.position[1] + 1.15, rightWing.position[2]]
        : [sx + 4.4, sy + 1.15, sz],
    ];
  }, [cinematicTarget.spawnPos, layout.modules]);

  // Keep perspective camera FOV updated (default ~70 deg)
  useEffect(() => {
    const cam = perspCamRef.current;
    if (!cam) return;
    cam.fov = cameraFov;
    cam.updateProjectionMatrix();
  }, [cameraFov]);

  // Keep orthographic camera frustum synced to viewport aspect and full station size
  const aspect = (size.width || 960) / (size.height || 600);
  const fittedDefaultPose = useMemo(
    () => computeFittedCameraPose(layout, cameraFov, aspect),
    [layout, cameraFov, aspect]
  );
  const orthoFrustum = fittedDefaultPose.orthoHeight;
  const isOrtho = !firstPersonMode && cinematicPhase === 'idle' && cameraPreset === 'orthographic';

  // Fit entire station in view immediately on first mount once OrbitControls & camera exist
  useEffect(() => {
    if (hasInitialFitRef.current) return;
    const persp = perspCamRef.current;
    const controls = orbitRef.current;
    if (!persp || !controls) return;
    hasInitialFitRef.current = true;
    persp.position.set(...fittedDefaultPose.position);
    controls.target.set(...fittedDefaultPose.target);
    controls.update();
    sharedRef.current.glideCamPos.set(...fittedDefaultPose.position);
    sharedRef.current.glideTarget.set(...fittedDefaultPose.target);
    sharedRef.current.glideActive = false;
  }, [fittedDefaultPose]);

  // Rebuild station meshes whenever layout, validation, selection, cutaway, or overlays change
  useEffect(() => {
    const modulesGroup = modulesGroupRef.current;
    const zonesGroup = zonesGroupRef.current;
    const hatchesGroup = hatchesGroupRef.current;
    const overlayGroup = overlayGroupRef.current;
    if (!modulesGroup || !zonesGroup || !hatchesGroup || !overlayGroup) return;

    [modulesGroup, zonesGroup, hatchesGroup, overlayGroup].forEach((grp) => {
      while (grp.children.length > 0) {
        const c = grp.children[0];
        grp.remove(c);
        disposeObject3D(c);
      }
    });

    const showInteriorDetail = firstPersonMode || cinematicPhase !== 'idle';

    for (const mod of layout.modules) {
      if (heroCylinderMod && mod.id === heroCylinderMod.id) {
        modulesGroup.add(
          buildRealisticCylinderGroup(
            mod,
            assets.exteriorAssets,
            selectedId === mod.id,
            assets.kitAssets,
            showInteriorDetail,
            showInteriorDetail ? false : cutawayView,
            layout.modules
          )
        );
      } else {
        modulesGroup.add(
          buildModuleGroup(
            mod,
            assets.solarTex,
            selectedId === mod.id,
            assets.kitAssets,
            showInteriorDetail,
            false,
            layout.modules
          )
        );
      }
    }

    const breakEval =
      activeSimTool === 'break_test'
        ? evaluateBreakTest(layout, breakTestFocusHatchId)
        : null;
    const breakActiveVal =
      activeSimTool === 'break_test'
        ? breakTestPreviewFix
          ? breakTestPreviewFix.afterFixWhileBlockedStats.validation
          : breakEval?.blocked.validation || null
        : null;
    const breakCutoffSet = new Set(
      (breakActiveVal?.exitPaths || []).filter((ep) => !ep.reachable).map((ep) => ep.zoneId)
    );
    const simBlockedHatchSet = new Set(breakEval?.activeBlockedHatchIds || []);

    const sevMap = getZoneSeverityMap(validation);
    for (const z of layout.zones) {
      if (hiddenZoneTypes[z.type]) continue;
      if (!cutawayView && !showInteriorDetail && heroCylinderMod && z.moduleId === heroCylinderMod.id) {
        continue;
      }
      const status = breakCutoffSet.has(z.id) ? 'critical' : sevMap.get(z.id) || 'normal';
      const isSelected = selectedId === z.id || selectedZoneIds.includes(z.id);
      zonesGroup.add(
        buildZoneGroup(z, status, isSelected, hoveredId === z.id, assets.kitAssets)
      );
    }

    for (const h of layout.hatches) {
      // Hero target hatch is mounted via articulated CinematicDockingHatch component
      if (cinematicTarget.hatch && h.id === cinematicTarget.hatch.id) {
        continue;
      }
      const isDrillOrBreakBlocked =
        (emergencyDrill.active && emergencyDrill.blockedHatchIds.includes(h.id)) ||
        (activeSimTool === 'break_test' && simBlockedHatchSet.has(h.id));
      const effectiveHatch = isDrillOrBreakBlocked ? { ...h, blocked: true } : h;
      hatchesGroup.add(
        buildHatchGroup(effectiveHatch, selectedId === h.id, assets.kitAssets, layout.modules)
      );
    }

    if (noiseHeatmap) {
      overlayGroup.add(buildNoiseFieldOverlay(layout));
    }

    if (spofHighlightHatchIds.length > 0 || simBlockedHatchSet.size > 0) {
      for (const h of layout.hatches) {
        if (!spofHighlightHatchIds.includes(h.id) && !simBlockedHatchSet.has(h.id)) continue;
        const halo = new THREE.Mesh(
          new THREE.TorusGeometry(0.72, 0.045, 10, 28),
          new THREE.MeshBasicMaterial({ color: 0xd0675a })
        );
        halo.rotation.y = Math.PI / 2;
        halo.position.set(h.position[0], h.position[1], h.position[2]);
        overlayGroup.add(halo);
      }
    }

    // Break Test live BFS green routes & proposed fix ghost preview
    if (activeSimTool === 'break_test' && breakActiveVal) {
      for (const ep of breakActiveVal.exitPaths) {
        if (!ep.reachable || ep.pathPoints.length < 2) continue;
        const pts = ep.pathPoints.map((p) => new THREE.Vector3(p[0], p[1] - 0.35, p[2]));
        const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
        const routeLine = new THREE.Line(
          lineGeo,
          new THREE.LineBasicMaterial({ color: 0x8a9a6b })
        );
        overlayGroup.add(routeLine);
      }

      if (breakTestPreviewFix) {
        for (const fh of breakTestPreviewFix.addedHatches) {
          const ring = new THREE.Mesh(
            new THREE.TorusGeometry(0.65, 0.055, 10, 28),
            new THREE.MeshBasicMaterial({ color: 0x48a878 })
          );
          ring.rotation.y = Math.PI / 2;
          ring.position.set(fh.position[0], fh.position[1], fh.position[2]);
          overlayGroup.add(ring);
        }
        const changedIds = breakTestPreviewFix.proposedLayout.zones
          .filter((pz) => {
            const cur = layout.zones.find((z) => z.id === pz.id);
            return (
              cur &&
              (Math.abs(cur.position[0] - pz.position[0]) >= 0.05 ||
                Math.abs(cur.position[2] - pz.position[2]) >= 0.05)
            );
          })
          .map((z) => z.id);
        if (changedIds.length > 0) {
          overlayGroup.add(buildGhostPreviewGroup(breakTestPreviewFix.proposedLayout, changedIds));
        }
      }
    }

    if (
      emergencyDrill.active &&
      emergencyDrill.showRoute &&
      emergencyDrill.routePoints.length >= 2
    ) {
      const curvePts = emergencyDrill.routePoints.map(
        (p) => new THREE.Vector3(p[0], p[1] - 0.35, p[2])
      );
      const curve = new THREE.CatmullRomCurve3(curvePts, false, 'catmullrom', 0.15);
      const routeTube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, Math.max(16, curvePts.length * 10), 0.045, 8, false),
        new THREE.MeshStandardMaterial({
          color: 0x8a9a6b,
          emissive: 0x8a9a6b,
          emissiveIntensity: 0.35,
        })
      );
      overlayGroup.add(routeTube);
    }

    if (bodyClearanceConfig.active) {
      const clearance = runBodyClearanceCheck(layout, {
        label: 'Astronaut Envelope',
        widthM: bodyClearanceConfig.widthM,
        depthM: bodyClearanceConfig.depthM,
        heightM: bodyClearanceConfig.heightM,
      });
      for (const seg of clearance.sweptRouteSegments) {
        if (seg.length < 2) continue;
        const pts = seg.map((p) => new THREE.Vector3(p[0], p[1] - 0.15, p[2]));
        const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
        const line = new THREE.Line(
          lineGeo,
          new THREE.LineBasicMaterial({ color: 0xc8b88a, transparent: true, opacity: 0.75 })
        );
        overlayGroup.add(line);
      }
      for (const pinch of clearance.pinchPoints) {
        const marker = new THREE.Mesh(
          new THREE.SphereGeometry(0.24, 14, 14),
          new THREE.MeshStandardMaterial({
            color: 0xd0675a,
            emissive: 0xd0675a,
            emissiveIntensity: 0.25,
            transparent: true,
            opacity: 0.85,
          })
        );
        marker.position.set(pinch.position[0], pinch.position[1], pinch.position[2]);
        overlayGroup.add(marker);
      }
    }

    if (previewCandidateId) {
      const cand = optimizationCandidates.find((c) => c.id === previewCandidateId);
      if (cand) {
        overlayGroup.add(buildGhostPreviewGroup(cand.proposedLayout, cand.changedZoneIds));
      }
    }
  }, [
    layout,
    validation,
    selectedId,
    selectedZoneIds,
    hoveredId,
    hiddenZoneTypes,
    noiseHeatmap,
    previewCandidateId,
    optimizationCandidates,
    firstPersonMode,
    cinematicPhase,
    cinematicTarget.hatch?.id,
    cutawayView,
    heroCylinderMod,
    activeSimTool,
    breakTestFocusHatchId,
    breakTestPreviewFix,
    spofHighlightHatchIds,
    emergencyDrill,
    bodyClearanceConfig,
    assets,
  ]);

  // Fly-in trigger & fit-on-load whenever a new layout/template is loaded
  useEffect(() => {
    if (flyInTrigger > 0) {
      sharedRef.current.flyInProgress = reduceMotion ? 1 : 0;
      const fit = computeFittedCameraPose(layout, cameraFov, aspect);
      sharedRef.current.glideTarget.set(...fit.target);
      sharedRef.current.glideCamPos.set(...fit.position);
      sharedRef.current.glideActive = true;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flyInTrigger, reduceMotion]);

  // Camera presets (perspective, orthographic, front, side, top, reset) fitted to full station
  useEffect(() => {
    const persp = perspCamRef.current;
    const ortho = orthoCamRef.current;
    const controls = orbitRef.current;
    if (!persp || !ortho) return;

    if (cameraPreset === 'orthographic') {
      ortho.position.copy(persp.position);
      if (controls) ortho.lookAt(controls.target);
      return;
    }

    if (cameraPreset === 'front') {
      const fit = computeFittedCameraPose(layout, cameraFov, aspect, [0, 0.14, 1], 1.18);
      sharedRef.current.glideTarget.set(...fit.target);
      sharedRef.current.glideCamPos.set(...fit.position);
      sharedRef.current.glideActive = true;
    } else if (cameraPreset === 'side') {
      const fit = computeFittedCameraPose(layout, cameraFov, aspect, [-1, 0.18, 0.2], 1.18);
      sharedRef.current.glideTarget.set(...fit.target);
      sharedRef.current.glideCamPos.set(...fit.position);
      sharedRef.current.glideActive = true;
    } else if (cameraPreset === 'top') {
      const fit = computeFittedCameraPose(layout, cameraFov, aspect, [0, 1, 0.001], 1.18);
      sharedRef.current.glideTarget.set(...fit.target);
      sharedRef.current.glideCamPos.set(...fit.position);
      sharedRef.current.glideActive = true;
    } else if (cameraPreset === 'reset' || cameraPreset === 'perspective') {
      const fit = computeFittedCameraPose(layout, cameraFov, aspect, [0.56, 0.36, 0.74], 1.18);
      sharedRef.current.glideTarget.set(...fit.target);
      sharedRef.current.glideCamPos.set(...fit.position);
      sharedRef.current.glideActive = true;
    }
  }, [cameraPreset, cameraPresetNonce, layout, cameraFov, aspect]);

  // Camera focus when user clicks an issue
  useEffect(() => {
    if (!cameraFocusTarget) return;
    const [tx, ty, tz] = cameraFocusTarget.position;
    sharedRef.current.glideTarget.set(tx, ty, tz);
    sharedRef.current.glideCamPos.set(tx + 4.2, ty + 3.8, tz + 5.6);
    sharedRef.current.glideActive = true;
  }, [cameraFocusTarget]);

  // Handle seamless pose handoff when GSAP cinematic timeline completes
  const handleCinematicComplete = useCallback(
    (phase: 'entering' | 'exiting', settlePos: Vec3, settleYaw: number) => {
      const persp = perspCamRef.current;
      const { fpState } = sharedRef.current;
      skipTransitionGlideRef.current = true;
      sharedRef.current.glideActive = false;

      if (phase === 'entering') {
        fpState.flyInPhase = 1;
        fpState.velocity.set(0, 0, 0);
        fpState.yaw = settleYaw;
        fpState.pitch = 0;
        fpState.roll = 0;
        if (persp) {
          persp.position.set(settlePos[0], settlePos[1], settlePos[2]);
          _fpEuler.set(0, settleYaw, 0, 'YXZ');
          persp.quaternion.setFromEuler(_fpEuler);
        }
        finishCinematicEnter();
      } else {
        if (fpGhostGroupRef.current) fpGhostGroupRef.current.visible = false;
        setHeldInvalidReason(null);
        finishCinematicExit();
      }
    },
    [finishCinematicEnter, finishCinematicExit, setHeldInvalidReason]
  );

  // Direct First-Person state sync (used for Emergency Drill or non-cinematic state changes)
  useEffect(() => {
    const persp = perspCamRef.current;
    const fpGhostGroup = fpGhostGroupRef.current;
    const { fpState } = sharedRef.current;
    const store = useHabiForgeStore.getState();

    if (store.cinematicPhase !== 'idle') return;
    if (skipTransitionGlideRef.current) {
      skipTransitionGlideRef.current = false;
      return;
    }
    if (!persp) return;

    if (firstPersonMode) {
      const spawn = store.fpPlayerPose.position;
      fpState.flyStart.copy(persp.position);
      fpState.flyHatch.set(spawn[0], spawn[1], spawn[2]);
      fpState.flyEnd.set(spawn[0], spawn[1], spawn[2]);
      fpState.flyInPhase = 1;
      fpState.velocity.set(0, 0, 0);
      fpState.yaw = store.fpPlayerPose.yaw ?? Math.PI;
      fpState.pitch = 0;
      fpState.roll = 0;
      persp.position.copy(fpState.flyEnd);
      _fpEuler.set(0, fpState.yaw, 0, 'YXZ');
      persp.quaternion.setFromEuler(_fpEuler);
    } else {
      if (fpGhostGroup) fpGhostGroup.visible = false;
      setHeldInvalidReason(null);
      const fit = computeFittedCameraPose(store.layout, store.cameraFov, aspect);
      sharedRef.current.glideTarget.set(...fit.target);
      sharedRef.current.glideCamPos.set(...fit.position);
      sharedRef.current.glideActive = true;
    }
  }, [firstPersonMode, setHeldInvalidReason, aspect]);

  // Keyboard & pointer interaction inside the WebGL canvas
  const keysPressedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const dom = gl.domElement;
    const keysPressed = keysPressedRef.current;
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);

    let fpDragLookActive = false;
    let lastMouseX = 0;
    let lastMouseY = 0;
    let draggingZoneId: string | null = null;
    let draggingModuleId: string | null = null;
    let connectSourceModId: string | null = null;
    const dragOffset = new THREE.Vector3();
    let pointerDownMoved = false;
    let lastHoverTime = 0;

    const getActiveCam = () =>
      !stateRef.current.firstPersonMode &&
      useHabiForgeStore.getState().cameraPreset === 'orthographic' &&
      orthoCamRef.current
        ? orthoCamRef.current
        : perspCamRef.current!;

    const updatePointerNdc = (e: PointerEvent) => {
      const rect = dom.getBoundingClientRect();
      _pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const targetEl = e.target as HTMLElement | null;
      if (
        targetEl &&
        (targetEl.tagName === 'INPUT' ||
          targetEl.tagName === 'TEXTAREA' ||
          targetEl.tagName === 'SELECT')
      ) {
        return;
      }
      const store = useHabiForgeStore.getState();
      if (store.cinematicPhase !== 'idle') {
        if (e.code === 'Escape') {
          e.preventDefault();
          store.skipCinematic();
        }
        return;
      }

      const st = stateRef.current;
      if (!st.firstPersonMode) return;

      keysPressed.add(e.code);
      if (e.code === 'Space') e.preventDefault();

      const { fpState } = sharedRef.current;
      const fpGhostGroup = fpGhostGroupRef.current;

      if (e.code === 'Escape') {
        if (store.fpHeldZoneId) {
          store.setFpHeldZoneId(null);
          if (fpGhostGroup) fpGhostGroup.visible = false;
          setHeldInvalidReason(null);
        } else {
          if (document.pointerLockElement === dom) {
            document.exitPointerLock?.();
          }
          store.startCinematicExit();
        }
        return;
      }

      if (e.code === 'KeyF') {
        if (store.fpHeldZoneId) {
          const heldId = store.fpHeldZoneId;
          store.moveZone(
            heldId,
            fpState.heldPreviewPos,
            fpState.heldModuleId || undefined,
            true
          );
          store.updateZone(heldId, { rotation: [0, fpState.heldRotY, 0] }, false);
          store.setFpHeldZoneId(null);
          if (fpGhostGroup) fpGhostGroup.visible = false;
          setHeldInvalidReason(null);
        } else if (store.fpCrosshairTarget?.kind === 'zone') {
          const z = store.layout.zones.find((item) => item.id === store.fpCrosshairTarget!.id);
          if (z) {
            fpState.heldRotY = z.rotation[1] || 0;
            store.setFpHeldZoneId(z.id);
            store.selectItem(z.id, 'zone');
          }
        }
        return;
      }

      if (e.code === 'KeyR') {
        if (store.fpHeldZoneId) {
          fpState.heldRotY = Number(((fpState.heldRotY + Math.PI / 2) % (Math.PI * 2)).toFixed(3));
        } else if (store.fpCrosshairTarget?.kind === 'zone') {
          const z = store.layout.zones.find((item) => item.id === store.fpCrosshairTarget!.id);
          if (z) {
            store.updateZone(z.id, {
              rotation: [
                0,
                Number((((z.rotation[1] || 0) + Math.PI / 2) % (Math.PI * 2)).toFixed(3)),
                0,
              ],
            });
          }
        }
        return;
      }

      if (e.code === 'Delete' || e.code === 'Backspace') {
        const targetId =
          store.fpHeldZoneId ||
          (store.fpCrosshairTarget?.kind === 'zone' ? store.fpCrosshairTarget.id : null);
        if (targetId) {
          store.deleteZone(targetId);
          store.setFpHeldZoneId(null);
          if (fpGhostGroup) fpGhostGroup.visible = false;
          setHeldInvalidReason(null);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysPressed.delete(e.code);
    };

    const pickInteractiveHit = (ray: THREE.Raycaster) => {
      const zonesGroup = zonesGroupRef.current;
      const hatchesGroup = hatchesGroupRef.current;
      const modulesGroup = modulesGroupRef.current;
      if (!zonesGroup || !hatchesGroup) return null;

      const hatchTargets = [...hatchesGroup.children];
      if (cinematicHatchGroupRef.current) {
        hatchTargets.push(cinematicHatchGroupRef.current);
      }
      const primaryTargets = [...hatchTargets, ...zonesGroup.children];
      const primaryHits = ray.intersectObjects(primaryTargets, true);
      let firstPrimary: {
        itemId: string;
        itemType: 'zone' | 'hatch';
        distance: number;
      } | null = null;
      for (const h of primaryHits) {
        const res = resolveHitItem(h.object);
        if (res && (res.itemType === 'zone' || res.itemType === 'hatch')) {
          firstPrimary = { itemId: res.itemId, itemType: res.itemType, distance: h.distance };
          break;
        }
      }

      const modHits = modulesGroup ? ray.intersectObjects(modulesGroup.children, true) : [];
      let firstModule: { itemId: string; distance: number } | null = null;
      for (const h of modHits) {
        const res = resolveHitItem(h.object);
        if (res && res.itemType === 'module') {
          firstModule = { itemId: res.itemId, distance: h.distance };
          break;
        }
      }

      if (firstPrimary) {
        // If clicking the solid closed outer hull of the hero cylinder/docking port strictly in front of an interior zone behind it, pick that foreground module
        if (
          firstPrimary.itemType === 'zone' &&
          firstModule &&
          firstModule.distance + 0.15 < firstPrimary.distance
        ) {
          const store = useHabiForgeStore.getState();
          const hitMod = store.layout.modules.find((m) => m.id === firstModule!.itemId);
          const isSolidForeground =
            hitMod &&
            (hitMod.shape === 'docking_port' ||
              (hitMod.id === stateRef.current.heroCylinderModId && !store.cutawayView));
          if (isSolidForeground) {
            return { itemId: firstModule.itemId, itemType: 'module' as const };
          }
        }
        return { itemId: firstPrimary.itemId, itemType: firstPrimary.itemType };
      }

      if (firstModule) {
        return { itemId: firstModule.itemId, itemType: 'module' as const };
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (stateRef.current.cinematicPhase !== 'idle') return;
      if (stateRef.current.firstPersonMode) {
        fpDragLookActive = true;
        lastMouseX = e.clientX;
        lastMouseY = e.clientY;
        try {
          if (document.pointerLockElement !== dom) {
            const p = dom.requestPointerLock?.() as unknown as Promise<void> | undefined;
            if (p && typeof p.catch === 'function') p.catch(() => {});
          }
        } catch {
          // Drag look fallback remains active
        }
        return;
      }
      if (e.button !== 0) return;

      const cam = getActiveCam();
      if (!cam) return;

      updatePointerNdc(e);
      raycaster.setFromCamera(_pointerNdc, cam);
      pointerDownMoved = false;

      const hit = pickInteractiveHit(raycaster);
      if (!hit) {
        connectSourceModId = null;
        return;
      }

      const store = useHabiForgeStore.getState();
      if (hit.itemType === 'zone') {
        const zone = store.layout.zones.find((z) => z.id === hit.itemId);
        if (zone) {
          store.selectItem(hit.itemId, 'zone');
          if (zone.locked) return;
          if (stateRef.current.editorTool === 'rotate') {
            store.updateZone(zone.id, {
              rotation: [
                0,
                Number((((zone.rotation[1] || 0) + Math.PI / 2) % (Math.PI * 2)).toFixed(3)),
                0,
              ],
            });
            return;
          }
          store.pushHistorySnapshot();
          draggingZoneId = hit.itemId;
          if (orbitRef.current) orbitRef.current.enabled = false;
          _dragPlane.constant = -zone.position[1];
          if (raycaster.ray.intersectPlane(_dragPlane, _dragHit)) {
            dragOffset.set(
              zone.position[0] - _dragHit.x,
              0,
              zone.position[2] - _dragHit.z
            );
          }
          dom.style.cursor = 'grabbing';
        }
        return;
      }

      if (hit.itemType === 'hatch') {
        if (store.activeSimTool === 'break_test') {
          store.toggleHatchBlocked(hit.itemId);
        }
        store.selectItem(hit.itemId, 'hatch');
        return;
      }

      if (hit.itemType === 'module') {
        const mod = store.layout.modules.find((m) => m.id === hit.itemId);
        if (!mod) return;
        if (stateRef.current.editorTool === 'connect') {
          if (!connectSourceModId) {
            connectSourceModId = mod.id;
            store.selectItem(mod.id, 'module');
          } else if (connectSourceModId !== mod.id) {
            store.connectModules(connectSourceModId, mod.id);
            connectSourceModId = null;
          }
          return;
        }
        store.selectItem(hit.itemId, 'module');
        if (stateRef.current.editorTool === 'rotate') {
          store.updateModule(mod.id, {
            rotation: [
              0,
              Number((((mod.rotation[1] || 0) + Math.PI / 2) % (Math.PI * 2)).toFixed(3)),
              0,
            ],
          });
          return;
        }
        if (stateRef.current.editorTool === 'move') {
          store.pushHistorySnapshot();
          draggingModuleId = mod.id;
          if (orbitRef.current) orbitRef.current.enabled = false;
          _dragPlane.constant = -mod.position[1];
          if (raycaster.ray.intersectPlane(_dragPlane, _dragHit)) {
            dragOffset.set(
              mod.position[0] - _dragHit.x,
              0,
              mod.position[2] - _dragHit.z
            );
          }
          dom.style.cursor = 'grabbing';
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (stateRef.current.cinematicPhase !== 'idle') return;
      if (stateRef.current.firstPersonMode) {
        const locked = document.pointerLockElement === dom;
        if (locked || fpDragLookActive) {
          const dx = locked ? e.movementX : e.clientX - lastMouseX;
          const dy = locked ? e.movementY : e.clientY - lastMouseY;
          lastMouseX = e.clientX;
          lastMouseY = e.clientY;
          const { fpState } = sharedRef.current;
          fpState.yaw -= dx * 0.0024;
          fpState.pitch = Math.max(-1.42, Math.min(1.42, fpState.pitch - dy * 0.0024));
        }
        return;
      }

      const cam = getActiveCam();
      if (!cam) return;

      updatePointerNdc(e);

      if (draggingZoneId) {
        pointerDownMoved = true;
        raycaster.setFromCamera(_pointerNdc, cam);
        if (raycaster.ray.intersectPlane(_dragPlane, _dragHit)) {
          const store = useHabiForgeStore.getState();
          const current = store.layout.zones.find((z) => z.id === draggingZoneId);
          if (current) {
            const nextPos: Vec3 = [
              _dragHit.x + dragOffset.x,
              current.position[1],
              _dragHit.z + dragOffset.z,
            ];
            store.moveZone(draggingZoneId, nextPos, undefined, false);
          }
        }
        return;
      }

      if (draggingModuleId) {
        pointerDownMoved = true;
        raycaster.setFromCamera(_pointerNdc, cam);
        if (raycaster.ray.intersectPlane(_dragPlane, _dragHit)) {
          const store = useHabiForgeStore.getState();
          const current = store.layout.modules.find((m) => m.id === draggingModuleId);
          if (current) {
            const nextPos: Vec3 = [
              _dragHit.x + dragOffset.x,
              current.position[1],
              _dragHit.z + dragOffset.z,
            ];
            store.moveModule(draggingModuleId, nextPos, false);
          }
        }
        return;
      }

      const now = performance.now();
      if (now - lastHoverTime < 60) return;
      lastHoverTime = now;

      raycaster.setFromCamera(_pointerNdc, cam);
      const hit = pickInteractiveHit(raycaster);
      const nextHover = hit?.itemId || null;
      if (nextHover !== useHabiForgeStore.getState().hoveredId) {
        useHabiForgeStore.getState().setHoveredId(nextHover);
      }
      dom.style.cursor = hit
        ? (hit.itemType === 'zone' ||
            (hit.itemType === 'module' && stateRef.current.editorTool === 'move')) &&
          stateRef.current.editorTool !== 'rotate'
          ? 'grab'
          : 'pointer'
        : 'default';
    };

    const onPointerUp = () => {
      fpDragLookActive = false;
      if (stateRef.current.cinematicPhase !== 'idle' || stateRef.current.firstPersonMode) return;
      if (draggingZoneId || draggingModuleId) {
        draggingZoneId = null;
        draggingModuleId = null;
        if (orbitRef.current) orbitRef.current.enabled = true;
        dom.style.cursor = 'default';
      } else if (!pointerDownMoved) {
        const cam = getActiveCam();
        if (!cam) return;
        raycaster.setFromCamera(_pointerNdc, cam);
        const hit = pickInteractiveHit(raycaster);
        if (!hit) {
          useHabiForgeStore.getState().selectItem(null, null);
        }
      }
    };

    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    return () => {
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [gl, setHeldInvalidReason]);

  // Per-frame physics, glide damping, fly-in, exploded view, crew/emergency particles
  const raycasterFp = useMemo(() => {
    const rc = new THREE.Raycaster();
    rc.layers.set(1);
    return rc;
  }, []);

  useFrame((state, delta) => {
    const dt = Math.min(0.1, delta);
    const elapsed = state.clock.elapsedTime;
    const now = performance.now();
    const st = stateRef.current;
    const persp = perspCamRef.current;
    const controls = orbitRef.current;
    const modulesGroup = modulesGroupRef.current;
    const zonesGroup = zonesGroupRef.current;
    const hatchesGroup = hatchesGroupRef.current;
    const fpGhostGroup = fpGhostGroupRef.current;
    const emergencyParticles = emergencyParticlesRef.current;
    const crewAvatarsMesh = crewAvatarsMeshRef.current;
    const { fpState } = sharedRef.current;
    const keysPressed = keysPressedRef.current;

    if (st.firstPersonMode && st.cinematicPhase === 'idle' && persp) {
      if (fpState.flyInPhase < 1) {
        fpState.flyInPhase = 1;
      } else {
        if (st.fpWalkMode) {
          fpState.roll = THREE.MathUtils.damp(fpState.roll, 0, 10, dt);
        } else {
          const rollInput = (keysPressed.has('KeyQ') ? 1 : 0) - (keysPressed.has('KeyE') ? 1 : 0);
          fpState.roll += rollInput * dt * 1.45;
        }

        _fpEuler.set(fpState.pitch, fpState.yaw, fpState.roll, 'YXZ');
        persp.quaternion.setFromEuler(_fpEuler);

        _fpForward.set(0, 0, -1).applyQuaternion(persp.quaternion);
        _fpRight.set(1, 0, 0).applyQuaternion(persp.quaternion);
        _fpUp.set(0, 1, 0).applyQuaternion(persp.quaternion);

        if (st.fpWalkMode) {
          _fpForward.y = 0;
          if (_fpForward.lengthSq() > 1e-5) _fpForward.normalize();
          _fpRight.y = 0;
          if (_fpRight.lengthSq() > 1e-5) _fpRight.normalize();
          _fpUp.set(0, 1, 0);
        }

        const fwd = (keysPressed.has('KeyW') ? 1 : 0) - (keysPressed.has('KeyS') ? 1 : 0);
        const strafe = (keysPressed.has('KeyD') ? 1 : 0) - (keysPressed.has('KeyA') ? 1 : 0);
        const vert = (keysPressed.has('Space') ? 1 : 0) - (keysPressed.has('KeyC') ? 1 : 0);

        _fpAccel.set(0, 0, 0);
        _fpAccel.addScaledVector(_fpForward, fwd);
        _fpAccel.addScaledVector(_fpRight, strafe);
        _fpAccel.addScaledVector(_fpUp, vert);
        if (_fpAccel.lengthSq() > 1e-5) {
          _fpAccel.normalize().multiplyScalar(st.fpWalkMode ? 12.0 : 8.2);
          fpState.velocity.addScaledVector(_fpAccel, dt);
        }

        const dampK = st.fpWalkMode ? 7.5 : 2.5;
        fpState.velocity.multiplyScalar(Math.exp(-dampK * dt));

        const curPos: Vec3 = [persp.position.x, persp.position.y, persp.position.z];
        let propY = curPos[1] + fpState.velocity.y * dt;
        if (st.fpWalkMode && Math.abs(vert) < 0.01) {
          propY = THREE.MathUtils.damp(propY, -0.18, 6, dt);
        }
        const proposed: Vec3 = [
          curPos[0] + fpState.velocity.x * dt,
          propY,
          curPos[2] + fpState.velocity.z * dt,
        ];

        const drillLayout =
          st.emergencyDrill.active && st.emergencyDrill.blockedHatchIds.length > 0
            ? {
                ...st.layout,
                hatches: st.layout.hatches.map((h) =>
                  st.emergencyDrill.blockedHatchIds.includes(h.id) ? { ...h, blocked: true } : h
                ),
              }
            : st.layout;

        const resolved = resolveFirstPersonMove(
          curPos,
          proposed,
          drillLayout,
          0.26,
          st.fpHeldZoneId
        );
        if (Math.abs(resolved[0] - curPos[0]) < 1e-4) fpState.velocity.x *= 0.2;
        if (Math.abs(resolved[1] - curPos[1]) < 1e-4) fpState.velocity.y *= 0.2;
        if (Math.abs(resolved[2] - curPos[2]) < 1e-4) fpState.velocity.z *= 0.2;
        persp.position.set(resolved[0], resolved[1], resolved[2]);

        if (st.emergencyDrill.active && st.emergencyDrill.completedSec === null) {
          for (const h of drillLayout.hatches) {
            if (!h.isExit || h.blocked) continue;
            const d = Math.hypot(
              resolved[0] - h.position[0],
              resolved[1] - h.position[1],
              resolved[2] - h.position[2]
            );
            if (d <= 1.25) {
              const sec = Number(
                ((Date.now() - st.emergencyDrill.startedAtMs) / 1000).toFixed(1)
              );
              useHabiForgeStore.getState().completeEmergencyDrill(sec);
              break;
            }
          }
        }

        if (now - fpState.lastRaycastSync > 65) {
          fpState.lastRaycastSync = now;
          if (st.fpHeldZoneId && fpGhostGroup) {
            const heldZ = st.layout.zones.find((z) => z.id === st.fpHeldZoneId);
            if (heldZ) {
              _fpRayDir.set(0, 0, -1).applyQuaternion(persp.quaternion).normalize();
              const snap = st.snapEnabled ? 0.25 : 0.05;
              const rawX = persp.position.x + _fpRayDir.x * 2.1;
              const rawZ = persp.position.z + _fpRayDir.z * 2.1;
              const snapPos: Vec3 = [
                Number((Math.round(rawX / snap) * snap).toFixed(2)),
                0,
                Number((Math.round(rawZ / snap) * snap).toFixed(2)),
              ];
              const check = checkGhostPlacementValidity(
                heldZ,
                snapPos,
                fpState.heldRotY,
                st.layout
              );
              fpState.heldPreviewPos = snapPos;
              fpState.heldValid = check.valid;
              fpState.heldModuleId = check.moduleId;
              setHeldInvalidReason(check.valid ? null : check.reason || 'Invalid placement');

              fpGhostGroup.visible = true;
              fpGhostGroup.position.set(snapPos[0], snapPos[1], snapPos[2]);
              fpGhostGroup.rotation.set(0, fpState.heldRotY, 0);
              fpGhostGroup.scale.set(
                heldZ.dimensions[0],
                heldZ.dimensions[1],
                heldZ.dimensions[2]
              );
              const gMesh = fpGhostGroup.children[0] as THREE.Mesh | undefined;
              if (gMesh) {
                (gMesh.material as THREE.MeshBasicMaterial).color.setHex(
                  check.valid ? 0xc8b88a : 0xd0675a
                );
              }
            }
          } else if (zonesGroup && hatchesGroup) {
            if (fpGhostGroup) fpGhostGroup.visible = false;
            setHeldInvalidReason(null);
            _fpRayOrigin.copy(persp.position);
            _fpRayDir.set(0, 0, -1).applyQuaternion(persp.quaternion).normalize();
            raycasterFp.set(_fpRayOrigin, _fpRayDir);
            raycasterFp.far = 6.5;
            const hits = raycasterFp.intersectObjects(
              [...zonesGroup.children, ...hatchesGroup.children],
              true
            );
            raycasterFp.far = Infinity;
            const hitInfo = resolveHitItem(hits[0]?.object || null);
            const itemId = hitInfo?.itemId;
            const itemType = hitInfo?.itemType;
            if (itemId && itemType === 'zone') {
              const z = st.layout.zones.find((item) => item.id === itemId);
              useHabiForgeStore
                .getState()
                .setFpCrosshairTarget(z ? { id: z.id, kind: 'zone', label: z.name } : null);
            } else if (itemId && itemType === 'hatch') {
              const h = st.layout.hatches.find((item) => item.id === itemId);
              useHabiForgeStore
                .getState()
                .setFpCrosshairTarget(h ? { id: h.id, kind: 'hatch', label: h.label } : null);
            } else {
              useHabiForgeStore.getState().setFpCrosshairTarget(null);
            }
          }
        }

        if (now - fpState.lastHudSync > 85) {
          fpState.lastHudSync = now;
          useHabiForgeStore.getState().setFpPlayerPose({
            position: [
              Number(persp.position.x.toFixed(2)),
              Number(persp.position.y.toFixed(2)),
              Number(persp.position.z.toFixed(2)),
            ],
            yaw: fpState.yaw,
          });
        }
      }
    } else if (st.cinematicPhase === 'idle' && sharedRef.current.glideActive && controls) {
      const cam = isOrtho ? orthoCamRef.current : persp;
      if (cam) {
        const dampLambda = st.reduceMotion ? 100 : 6.5;
        cam.position.x = THREE.MathUtils.damp(cam.position.x, sharedRef.current.glideCamPos.x, dampLambda, dt);
        cam.position.y = THREE.MathUtils.damp(cam.position.y, sharedRef.current.glideCamPos.y, dampLambda, dt);
        cam.position.z = THREE.MathUtils.damp(cam.position.z, sharedRef.current.glideCamPos.z, dampLambda, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, sharedRef.current.glideTarget.x, dampLambda, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, sharedRef.current.glideTarget.y, dampLambda, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, sharedRef.current.glideTarget.z, dampLambda, dt);
        if (cam.position.distanceTo(sharedRef.current.glideCamPos) < 0.06) {
          sharedRef.current.glideActive = false;
        }
      }
    }

    if (st.cinematicPhase === 'idle' && !st.firstPersonMode && controls) {
      focusDistRef.current = Math.max(2.0, state.camera.position.distanceTo(controls.target));
      dofStrengthRef.current = 1;
    }

    // Fly-in docking & Exploded view damping
    const targetExplode = st.explodedView ? 1 : 0;
    sharedRef.current.explodedFactor = THREE.MathUtils.damp(
      sharedRef.current.explodedFactor,
      targetExplode,
      st.reduceMotion ? 100 : 7,
      dt
    );
    if (sharedRef.current.flyInProgress < 1) {
      sharedRef.current.flyInProgress = st.reduceMotion
        ? 1
        : Math.min(1, sharedRef.current.flyInProgress + dt * 0.9);
    }
    const flyP = sharedRef.current.flyInProgress;
    const expF = sharedRef.current.explodedFactor;

    if (modulesGroup) {
      modulesGroup.children.forEach((modObj, idx) => {
        const basePos = modObj.userData?.basePos as Vec3 | undefined;
        if (!basePos) return;
        const stagger = Math.max(0, Math.min(1, (flyP - idx * 0.1) / 0.55));
        const ease = 1 - Math.pow(1 - stagger, 3);
        const flyOffsetY = (1 - ease) * 9;
        const explodeDirX = Math.sign(basePos[0]) * expF * 2.2;
        const explodeDirZ = Math.sign(basePos[2]) * expF * 2.2;
        modObj.position.set(
          basePos[0] + explodeDirX,
          basePos[1] + flyOffsetY,
          basePos[2] + explodeDirZ
        );
        if (dockingAttachMod && modObj.userData?.itemId === dockingAttachMod.id && dockingGroupRef.current) {
          dockingGroupRef.current.position.copy(modObj.position);
        }
      });
    }

    if (zonesGroup) {
      const sevMap = getZoneSeverityMap(st.validation);
      zonesGroup.traverse((child) => {
        if (child.userData?.isPulseTarget) {
          const mat = (child as THREE.Mesh).material as THREE.MeshStandardMaterial;
          const zId = child.userData.itemId as string;
          const sev = sevMap.get(zId);
          if (sev === 'critical') {
            mat.emissive.setHex(0xd0675a);
            mat.emissiveIntensity = st.reduceMotion ? 0.2 : 0.16 + 0.08 * Math.sin(elapsed * 4.0);
          } else if (sev === 'warning') {
            mat.emissive.setHex(0xc99a4b);
            mat.emissiveIntensity = st.reduceMotion ? 0.15 : 0.12 + 0.06 * Math.sin(elapsed * 2.5);
          }
        }
      });
    }

    if (crewAvatarsMesh) {
      if (st.activeSimTool === 'crew_day') {
        const simHour = useHabiForgeStore.getState().crewDayHour;
        const avatars = sampleCrewAvatarsAtHour(st.layout, simHour);
        const count = Math.min(24, avatars.length);
        crewAvatarsMesh.visible = count > 0;
        crewAvatarsMesh.count = count;
        for (let i = 0; i < count; i++) {
          const av = avatars[i];
          _dummy.position.set(av.position[0], av.position[1], av.position[2]);
          _dummy.rotation.set(av.inSleep ? Math.PI / 2 : 0, 0, 0);
          _dummy.scale.setScalar(1);
          _dummy.updateMatrix();
          crewAvatarsMesh.setMatrixAt(i, _dummy.matrix);
        }
        crewAvatarsMesh.instanceMatrix.needsUpdate = true;
      } else {
        crewAvatarsMesh.visible = false;
      }
    }

    if (emergencyParticles) {
      const hemi = scene.children.find((c) => c instanceof THREE.HemisphereLight) as
        | THREE.HemisphereLight
        | undefined;
      if (st.emergencyMode || st.emergencyDrill.active) {
        if (hemi) {
          hemi.color.setHex(0xd0675a);
          hemi.groundColor.setHex(0x281816);
          hemi.intensity = st.reduceMotion ? 0.9 : 0.78 + 0.2 * Math.sin(elapsed * 4.0);
        }
        const reachable = st.validation.exitPaths.filter(
          (ep) => ep.reachable && ep.pathPoints.length >= 2
        );
        if (reachable.length > 0) {
          emergencyParticles.visible = true;
          const particleCount = 72;
          for (let i = 0; i < particleCount; i++) {
            const ep = reachable[i % reachable.length];
            const pts = ep.pathPoints;
            const tRaw = (elapsed * (st.reduceMotion ? 0.15 : 0.55) + (i / particleCount) * 2.5) % 1;
            const segFloat = tRaw * (pts.length - 1);
            const segIdx = Math.min(pts.length - 2, Math.floor(segFloat));
            const alpha = segFloat - segIdx;
            const pA = pts[segIdx];
            const pB = pts[segIdx + 1];
            _dummy.position.set(
              THREE.MathUtils.lerp(pA[0], pB[0], alpha),
              THREE.MathUtils.lerp(pA[1], pB[1], alpha) + 0.15,
              THREE.MathUtils.lerp(pA[2], pB[2], alpha)
            );
            _dummy.scale.setScalar(1);
            _dummy.updateMatrix();
            emergencyParticles.setMatrixAt(i, _dummy.matrix);
          }
          emergencyParticles.instanceMatrix.needsUpdate = true;
        } else {
          emergencyParticles.visible = false;
        }
      } else {
        if (hemi) {
          hemi.color.setHex(0x222a36);
          hemi.groundColor.setHex(0x4b637e);
          hemi.intensity = 0.24;
        }
        emergencyParticles.visible = false;
      }
    }

    // Project 3D HUD labels cleanly onto outer ReactDOM nodes without nested createRoot
    const domMap = labelDomMapRef.current;
    if (domMap.size > 0) {
      const cam = state.camera;
      cam.updateMatrixWorld();
      _camWorldPos.setFromMatrixPosition(cam.matrixWorld);
      cam.getWorldDirection(_camWorldDir);
      const halfW = size.width * 0.5;
      const halfH = size.height * 0.5;

      for (const item of projectedLabels) {
        const el = domMap.get(item.id);
        if (!el) continue;
        _projVec.set(item.worldPos[0], item.worldPos[1], item.worldPos[2]);
        _toLabelVec.subVectors(_projVec, _camWorldPos);
        if (_toLabelVec.dot(_camWorldDir) <= 0.05) {
          el.style.display = 'none';
          continue;
        }
        _projVec.project(cam);
        if (_projVec.z < -1 || _projVec.z > 1) {
          el.style.display = 'none';
          continue;
        }
        const sx = _projVec.x * halfW + halfW;
        const sy = -_projVec.y * halfH + halfH;
        el.style.display = 'block';
        el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
      }
    }
  });

  // 1.70 m crew figure placement (strictly inside module in Cutaway or Inside view only)
  const astronautPlacement = useMemo(() => getAstronautPlacement(layout), [layout]);
  const showCrewInside =
    showAstronaut && (cutawayView || firstPersonMode || cinematicPhase !== 'idle');

  // Show inner-width caliper on selected module or primary habitation cylinder when measurements enabled
  const measuredModules = useMemo(() => {
    if (firstPersonMode || cinematicPhase !== 'idle') return [];
    if (showMeasurements) {
      return layout.modules.filter((m) => m.shape === 'cylinder' || m.shape === 'node');
    }
    const selMod = layout.modules.find((m) => m.id === selectedId);
    return selMod ? [selMod] : [];
  }, [firstPersonMode, cinematicPhase, showMeasurements, layout.modules, selectedId]);

  const isEditingMode =
    !firstPersonMode &&
    cinematicPhase === 'idle' &&
    (editorTool !== 'select' || selectedKind === 'zone' || cutawayView);

  const dofMounted =
    !isSoftwareGl && !isOrtho && (!firstPersonMode || cinematicPhase !== 'idle');

  return (
    <>
      <StudioEnvironment />
      <OrbitalBackdrop isSoftwareGl={isSoftwareGl} />

      {/* Section-by-section interior warm cabin lights energized during entry */}
      <pointLight
        ref={section0LightRef}
        color={0xfff3dd}
        intensity={0}
        distance={10}
        decay={1.6}
        position={interiorLightPositions[0]}
      />
      <pointLight
        ref={section1LightRef}
        color={0xfff3dd}
        intensity={0}
        distance={11}
        decay={1.6}
        position={interiorLightPositions[1]}
      />
      <pointLight
        ref={section2LightRef}
        color={0xfff3dd}
        intensity={0}
        distance={11}
        decay={1.6}
        position={interiorLightPositions[2]}
      />

      <PerspectiveCamera
        ref={perspCamRef}
        makeDefault={!isOrtho}
        fov={cameraFov}
        near={0.1}
        far={500}
        position={initialFit.position}
      />
      <OrthographicCamera
        ref={orthoCamRef}
        makeDefault={isOrtho}
        left={(-orthoFrustum * aspect) / 2}
        right={(orthoFrustum * aspect) / 2}
        top={orthoFrustum / 2}
        bottom={-orthoFrustum / 2}
        near={0.1}
        far={500}
        position={initialFit.position}
      />

      {!firstPersonMode && cinematicPhase === 'idle' && (
        <OrbitControls
          ref={orbitRef}
          makeDefault
          enableDamping={!isSoftwareGl}
          dampingFactor={0.06}
          minDistance={3}
          maxDistance={60}
          onStart={() => {
            sharedRef.current.glideActive = false;
          }}
        />
      )}

      {/* 1 m meter-scale Grid Helper (only shown while editing, hidden in presentation view) */}
      <gridHelper
        args={[32, 32, 0x2e2e2b, 0x1c1c1a]}
        position={[0, -2.5, 0]}
        visible={showGrid && isEditingMode}
      />

      {/* Station Groups */}
      <group>
        <group ref={modulesGroupRef} />
        {dockingAttachMod && (
          <DockingSystemGLB mod={dockingAttachMod} groupRef={dockingGroupRef} />
        )}
        <group ref={zonesGroupRef} />
        <group ref={hatchesGroupRef} />
        {cinematicTarget.hatch && (
          <CinematicDockingHatch
            hatch={cinematicTarget.hatch}
            outwardDir={cinematicTarget.outwardDir}
            isSelected={selectedId === cinematicTarget.hatch.id}
            refs={hatchRefs}
            groupRef={cinematicHatchGroupRef}
          />
        )}
        <group ref={overlayGroupRef} />

        {/* First-person placement ghost preview */}
        <group ref={fpGhostGroupRef} visible={false}>
          <mesh>
            <boxGeometry args={[1, 1, 1]} />
            <meshBasicMaterial color={0xc8b88a} transparent opacity={0.24} depthWrite={false} />
          </mesh>
          <lineSegments geometry={fpGhostEdgesGeo}>
            <lineBasicMaterial color={0xeceae4} />
          </lineSegments>
        </group>

        {/* Step 1: 1.70 m Crew Scale Figure (shown strictly inside a module in Cutaway or Inside view) */}
        {showCrewInside && astronautPlacement.module && (
          <AstronautScaleFigure
            position={astronautPlacement.position}
            rotationY={astronautPlacement.rotationY}
          />
        )}

        {/* Inner-width meter calipers on measured/selected modules */}
        {measuredModules.map((mod) => (
          <ModuleScaleCaliper key={`caliper-${mod.id}`} mod={mod} />
        ))}
      </group>

      {/* Emergency BFS flow particles */}
      <instancedMesh ref={emergencyParticlesRef} args={[undefined, undefined, 72]} visible={false} frustumCulled={false}>
        <sphereGeometry args={[0.11, 8, 8]} />
        <meshBasicMaterial color={0x8a9a6b} />
      </instancedMesh>

      {/* Stage 3 Crew Day simulation avatars */}
      <instancedMesh ref={crewAvatarsMeshRef} args={[undefined, undefined, 24]} visible={false} frustumCulled={false}>
        <capsuleGeometry args={[0.14, 0.42, 6, 10]} />
        <meshStandardMaterial
          color={0xc8b88a}
          emissive={0x6e6243}
          emissiveIntensity={0.18}
          roughness={0.42}
          metalness={0.15}
        />
      </instancedMesh>

      <CinematicSequenceController
        layout={layout}
        perspCamRef={perspCamRef}
        orbitRef={orbitRef}
        hatchRefs={hatchRefs}
        sectionLightsRefs={sectionLightsRefs}
        kitAssets={assets.kitAssets}
        dofStrengthRef={dofStrengthRef}
        focusDistRef={focusDistRef}
        onTimelineComplete={handleCinematicComplete}
      />

      {dofMounted && (
        <OutsideDepthOfField
          enabled={dofMounted}
          dofStrengthRef={dofStrengthRef}
          focusDistRef={focusDistRef}
        />
      )}
    </>
  );
};

export const Habitat3DViewport: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const [webglError, setWebglError] = useState<string | null>(null);
  const [heldInvalidReason, setHeldInvalidReason] = useState<string | null>(null);
  const [drillElapsedSec, setDrillElapsedSec] = useState(0);
  const labelDomMapRef = useRef<Map<string, HTMLDivElement>>(new Map());

  const isSoftwareGl = useMemo(() => detectSoftwareWebGL(), []);

  const layout = useHabiForgeStore((s) => s.layout);
  const selectedId = useHabiForgeStore((s) => s.selectedId);
  const hoveredId = useHabiForgeStore((s) => s.hoveredId);
  const hiddenZoneTypes = useHabiForgeStore((s) => s.hiddenZoneTypes);
  const firstPersonMode = useHabiForgeStore((s) => s.firstPersonMode);
  const cinematicPhase = useHabiForgeStore((s) => s.cinematicPhase);
  const showAstronaut = useHabiForgeStore((s) => s.showAstronaut);
  const cutawayView = useHabiForgeStore((s) => s.cutawayView);
  const showLabels = useHabiForgeStore((s) => s.showLabels);
  const showMeasurements = useHabiForgeStore((s) => s.showMeasurements);
  const cameraFov = useHabiForgeStore((s) => s.cameraFov);
  const emergencyDrill = useHabiForgeStore((s) => s.emergencyDrill);
  const toggleDrillRoute = useHabiForgeStore((s) => s.toggleDrillRoute);
  const stopEmergencyDrill = useHabiForgeStore((s) => s.stopEmergencyDrill);

  const primaryCylinder = useMemo(
    () =>
      layout.modules.find((m) => m.id === 'mod-hab') ||
      layout.modules.find((m) => m.shape === 'cylinder') ||
      layout.modules[0],
    [layout.modules]
  );

  const innerWidthM = primaryCylinder
    ? Math.max(0.5, (primaryCylinder.radius - HABITAT_RULES.hullWallThicknessM) * 2)
    : 4.2;

  const projectedLabels = useMemo<ProjectedLabelItem[]>(() => {
    if (firstPersonMode || cinematicPhase !== 'idle') return [];
    const items: ProjectedLabelItem[] = [];

    if (showAstronaut && cutawayView && (showLabels || showMeasurements)) {
      const placement = getAstronautPlacement(layout);
      if (placement.module) {
        items.push({
          id: 'astronaut-scale',
          worldPos: getAstronautLabelWorldPos(placement.position, placement.rotationY),
          node: (
            <div className="px-2 py-1 rounded-[3px] bg-[#1C1C1A] border border-[#2E2E2B] text-[11px] font-mono tabular-nums text-[#C8B88A] whitespace-nowrap">
              Crew 1.70 m
            </div>
          ),
        });
      }
    }

    const measuredMods = showMeasurements
      ? layout.modules.filter((m) => m.shape === 'cylinder' || m.shape === 'node')
      : layout.modules.filter((m) => m.id === selectedId);

    for (const mod of measuredMods) {
      const innerWidth = Math.max(0.4, mod.radius - HABITAT_RULES.hullWallThicknessM) * 2;
      items.push({
        id: `caliper-${mod.id}`,
        worldPos: moduleLocalToWorld([0, mod.radius + 0.35, 0], mod),
        node: (
          <div className="px-2 py-1 rounded-[3px] bg-[#1C1C1A] border border-[#2E2E2B] text-[11px] font-mono tabular-nums text-[#ECEAE4] whitespace-nowrap">
            {mod.length.toFixed(1)} m × {innerWidth.toFixed(2)} m inner Ø
          </div>
        ),
      });
    }

    if (showLabels) {
      const activeZone =
        layout.zones.find((item) => item.id === selectedId) ||
        layout.zones.find((item) => item.id === hoveredId) ||
        null;
      const hiddenInsideSolidHero =
        !cutawayView && activeZone && primaryCylinder && activeZone.moduleId === primaryCylinder.id;
      if (activeZone && !hiddenZoneTypes[activeZone.type] && !hiddenInsideSolidHero) {
        items.push({
          id: `zone-${activeZone.id}`,
          worldPos: [
            activeZone.position[0],
            activeZone.position[1] + activeZone.dimensions[1] * 0.58,
            activeZone.position[2],
          ],
          node: (
            <div className="px-2 py-1.5 rounded-[3px] bg-[#1C1C1A] border border-[#2E2E2B] text-[12px] leading-tight whitespace-nowrap">
              <div className="flex items-center gap-2 font-medium text-[#ECEAE4]">
                <span
                  className="inline-block w-2 h-2 rounded-[2px] shrink-0"
                  style={{ backgroundColor: activeZone.customColor || ZONE_META[activeZone.type].color }}
                />
                <span>{activeZone.customLabel || activeZone.name || ZONE_META[activeZone.type].shortLabel}</span>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-[#98958C] mt-0.5">
                {ZONE_META[activeZone.type].ncLabel} · {activeZone.volume.toFixed(1)} m³
              </div>
            </div>
          ),
        });
      }
    }

    return items;
  }, [
    firstPersonMode,
    cinematicPhase,
    cutawayView,
    showAstronaut,
    showLabels,
    showMeasurements,
    layout,
    primaryCylinder,
    selectedId,
    hoveredId,
    hiddenZoneTypes,
  ]);

  useEffect(() => {
    if (!emergencyDrill.active || emergencyDrill.completedSec !== null) return;
    setDrillElapsedSec(0);
    const id = window.setInterval(() => {
      setDrillElapsedSec((Date.now() - emergencyDrill.startedAtMs) / 1000);
    }, 200);
    return () => window.clearInterval(id);
  }, [emergencyDrill.active, emergencyDrill.startedAtMs, emergencyDrill.completedSec]);

  if (webglError) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-[var(--bg)] text-[var(--text)] p-8 text-center">
        <p className="text-[16px] font-medium text-[var(--text)] mb-2">3D Viewport Unavailable</p>
        <p className="text-[13px] text-[var(--muted)] max-w-md">{webglError}</p>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full overflow-hidden bg-[var(--bg)]">
      <Canvas
        dpr={isSoftwareGl ? 1 : [1, 2]}
        shadows={!isSoftwareGl}
        gl={{
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.12,
        }}
        camera={{ fov: cameraFov, near: 0.1, far: 500, position: [9.2, 6.2, 11.4] }}
        onCreated={({ gl }) => {
          gl.outputColorSpace = THREE.SRGBColorSpace;
          gl.domElement.addEventListener('webglcontextlost', (e) => {
            e.preventDefault();
            setWebglError('WebGL context paused. Switching or restoring...');
          });
          gl.domElement.addEventListener('webglcontextrestored', () => {
            setWebglError(null);
          });
        }}
      >
        <HabitatScene
          isSoftwareGl={isSoftwareGl}
          setHeldInvalidReason={setHeldInvalidReason}
          projectedLabels={projectedLabels}
          labelDomMapRef={labelDomMapRef}
        />
      </Canvas>

      {/* Projected 3D-to-2D HTML labels rendered natively in the outer ReactDOM tree */}
      {!compact && projectedLabels.length > 0 && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden z-10">
          {projectedLabels.map((item) => (
            <div
              key={item.id}
              ref={(el) => {
                if (el) {
                  labelDomMapRef.current.set(item.id, el);
                } else {
                  labelDomMapRef.current.delete(item.id);
                }
              }}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                display: 'none',
                willChange: 'transform',
              }}
            >
              {item.node}
            </div>
          ))}
        </div>
      )}

      {/* Bottom-left unobtrusive real-scale readout */}
      {!compact && !firstPersonMode && cinematicPhase === 'idle' && (
        <div className="pointer-events-none absolute bottom-3 left-3 z-10 px-2.5 py-1.5 rounded-[3px] bg-[var(--panel)] border border-[var(--line)] text-[11px] font-mono tabular-nums text-[var(--muted)] flex items-center gap-2">
          <span>Units m</span>
          <span aria-hidden="true">·</span>
          <span>
            Inner Ø <span className="text-[var(--text)]">{innerWidthM.toFixed(2)} m</span>
          </span>
          {showAstronaut && cutawayView && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                Crew <span className="text-[var(--accent)]">1.70 m</span>
              </span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span>
            FOV <span className="text-[var(--text)]">{cameraFov}°</span>
          </span>
        </div>
      )}

      {firstPersonMode && cinematicPhase === 'idle' && (
        <FirstPersonHUD
          heldInvalidReason={heldInvalidReason}
          routeOverlayPoints={
            emergencyDrill.active && emergencyDrill.showRoute
              ? emergencyDrill.routePoints
              : undefined
          }
          drillStatus={
            emergencyDrill.active
              ? {
                  active: true,
                  elapsedSec: drillElapsedSec,
                  blockedModuleName: emergencyDrill.blockedModuleName,
                  showRoute: emergencyDrill.showRoute,
                  completedSec: emergencyDrill.completedSec,
                  onToggleRoute: toggleDrillRoute,
                  onStopDrill: stopEmergencyDrill,
                }
              : null
          }
        />
      )}

      <CinematicOverlay />
    </div>
  );
};
