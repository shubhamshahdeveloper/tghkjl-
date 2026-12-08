import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ZONE_META } from '../../engine/rulesEngine';
import { computeFittedCameraPose } from '../../engine/stationBounds';
import type { HabitatLayout, ValidationResult, Vec3 } from '../../types/habitat';
import { Habitat2DPlan } from './Habitat2DPlan';
import {
  buildHatchGroup,
  buildModuleGroup,
  buildZoneGroup,
  createRealisticEarthGroup,
  createSolarPanelTexture,
  createStarfield,
  detectSoftwareWebGL,
  disposeObject3D,
  getZoneSeverityMap,
} from './habitatThreeBuilder';
import { createInteriorKitAssets, type InteriorKitAssets } from './interiorKit';

export type WelcomeShellMode = 'cutaway' | 'solid' | 'exploded';
export type WelcomeCameraPreset = 'orbit' | 'side' | 'top';

export interface WelcomeHoverInfo {
  kind: 'module' | 'zone';
  id: string;
  title: string;
  detail: string;
}

interface Welcome3DStageProps {
  layout: HabitatLayout;
  validation: ValidationResult;
  shellMode: WelcomeShellMode;
  cameraPreset: WelcomeCameraPreset;
  cameraNonce: number;
  autoRotate: boolean;
  reduceMotion: boolean;
  onHoverChange?: (info: WelcomeHoverInfo | null) => void;
  onOpenItemInEditor?: (id: string, kind: 'module' | 'zone') => void;
}

function getPresetCamera(
  layout: HabitatLayout,
  preset: WelcomeCameraPreset,
  aspect: number
): {
  pos: [number, number, number];
  target: [number, number, number];
} {
  let dir: Vec3 = [0.54, 0.34, 0.77];
  if (preset === 'side') {
    dir = [0.76, 0.16, 0.62];
  } else if (preset === 'top') {
    dir = [0.0, 0.98, 0.2];
  }
  const fitted = computeFittedCameraPose(layout, 42, aspect, dir, 1.24);
  return {
    pos: fitted.position,
    target: fitted.target,
  };
}

function computeExplodeOffset(basePos: [number, number, number]): [number, number, number] {
  const len = Math.hypot(basePos[0], basePos[1], basePos[2]);
  if (len < 0.25) {
    return [0, 1.35, 0];
  }
  const scale = 0.55;
  return [
    (basePos[0] / len) * (1.2 + len * scale),
    (basePos[1] / len) * (0.4 + len * 0.25),
    (basePos[2] / len) * (1.2 + len * scale),
  ];
}

// Reusable scratch vectors (zero per-frame allocations)
const _pointerNdc = new THREE.Vector2();

export const Welcome3DStage: React.FC<Welcome3DStageProps> = ({
  layout,
  validation,
  shellMode,
  cameraPreset,
  cameraNonce,
  autoRotate,
  reduceMotion,
  onHoverChange,
  onOpenItemInEditor,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [webglError, setWebglError] = useState(false);

  const propsRef = useRef({
    layout,
    validation,
    shellMode,
    cameraPreset,
    autoRotate,
    reduceMotion,
    onHoverChange,
    onOpenItemInEditor,
  });
  propsRef.current = {
    layout,
    validation,
    shellMode,
    cameraPreset,
    autoRotate,
    reduceMotion,
    onHoverChange,
    onOpenItemInEditor,
  };

  const sceneRefs = useRef<{
    renderer?: THREE.WebGLRenderer;
    scene?: THREE.Scene;
    camera?: THREE.PerspectiveCamera;
    controls?: OrbitControls;
    modulesGroup?: THREE.Group;
    zonesGroup?: THREE.Group;
    hatchesGroup?: THREE.Group;
    solarTex?: THREE.CanvasTexture;
    kitAssets?: InteriorKitAssets;
    glideActive: boolean;
    glidePos: THREE.Vector3;
    glideTarget: THREE.Vector3;
    userOrbited: boolean;
    explodedFactor: number;
    hoveredKey: string | null;
    rebuildGeometry?: () => void;
  }>({
    glideActive: false,
    glidePos: new THREE.Vector3(11.8, 7.2, 16.8),
    glideTarget: new THREE.Vector3(0, 0, 0),
    userOrbited: false,
    explodedFactor: 0,
    hoveredKey: null,
  });

  // Initialize Three.js WebGL stage once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = container.clientWidth || 1280;
    const height = container.clientHeight || 720;
    renderer.setSize(width, height);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    const onContextRestored = () => {
      setWebglError(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x141413);
    scene.fog = new THREE.FogExp2(0x141413, 0.0032);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const initialCam = getPresetCamera(propsRef.current.layout, propsRef.current.cameraPreset, width / height);
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 400);
    camera.position.set(...initialCam.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.055;
    controls.minDistance = 4.5;
    controls.maxDistance = 120;
    controls.target.set(...initialCam.target);
    controls.autoRotate = propsRef.current.autoRotate && !propsRef.current.reduceMotion && !isSoftwareGl;
    controls.autoRotateSpeed = 0.48;

    controls.addEventListener('start', () => {
      sceneRefs.current.glideActive = false;
      sceneRefs.current.userOrbited = true;
    });

    // Balanced orbital studio lighting
    const hemiLight = new THREE.HemisphereLight(0xeceae4, 0x1c1c1a, 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfffdf8, 1.55);
    keyLight.position.set(18, 22, 16);
    keyLight.castShadow = !isSoftwareGl;
    if (keyLight.castShadow) {
      keyLight.shadow.mapSize.width = 2048;
      keyLight.shadow.mapSize.height = 2048;
      keyLight.shadow.camera.near = 2;
      keyLight.shadow.camera.far = 65;
      keyLight.shadow.camera.left = -18;
      keyLight.shadow.camera.right = 18;
      keyLight.shadow.camera.top = 18;
      keyLight.shadow.camera.bottom = -18;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x98958c, 0.62);
    rimLight.position.set(-16, -6, -18);
    scene.add(rimLight);

    const stars = createStarfield(620);
    scene.add(stars);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const sunDir = keyLight.position.clone().normalize();
    const earthRig = createRealisticEarthGroup(maxAniso, sunDir, 19.5);
    earthRig.group.position.set(-2, -22, -46);
    scene.add(earthRig.group);

    const solarTex = createSolarPanelTexture(maxAniso);
    const kitAssets = createInteriorKitAssets(maxAniso);

    const stationRoot = new THREE.Group();
    const modulesGroup = new THREE.Group();
    const zonesGroup = new THREE.Group();
    const hatchesGroup = new THREE.Group();
    stationRoot.add(modulesGroup, zonesGroup, hatchesGroup);
    scene.add(stationRoot);

    const rebuildGeometry = () => {
      const { layout: curLayout, validation: curVal, shellMode: curShell } = propsRef.current;

      while (modulesGroup.children.length > 0) {
        const c = modulesGroup.children[0];
        modulesGroup.remove(c);
        disposeObject3D(c);
      }
      while (zonesGroup.children.length > 0) {
        const c = zonesGroup.children[0];
        zonesGroup.remove(c);
        disposeObject3D(c);
      }
      while (hatchesGroup.children.length > 0) {
        const c = hatchesGroup.children[0];
        hatchesGroup.remove(c);
        disposeObject3D(c);
      }

      const modMap = new Map(curLayout.modules.map((m) => [m.id, m]));
      const solidHull = curShell === 'solid';

      for (const mod of curLayout.modules) {
        const grp = buildModuleGroup(mod, solarTex, false, kitAssets, false, solidHull, curLayout.modules);
        grp.userData.explodeOffset = computeExplodeOffset(mod.position);
        modulesGroup.add(grp);
      }

      const sevMap = getZoneSeverityMap(curVal);
      for (const zone of curLayout.zones) {
        const status = sevMap.get(zone.id) || 'normal';
        const grp = buildZoneGroup(zone, status, false, false, kitAssets);
        grp.userData.basePos = [...zone.position];
        const parentMod = modMap.get(zone.moduleId);
        grp.userData.explodeOffset = parentMod
          ? computeExplodeOffset(parentMod.position)
          : [0, 0, 0];
        zonesGroup.add(grp);
      }

      for (const hatch of curLayout.hatches) {
        const grp = buildHatchGroup(hatch, false, kitAssets);
        grp.userData.basePos = [...hatch.position];
        const parentMod = modMap.get(hatch.moduleAId);
        grp.userData.explodeOffset = parentMod
          ? computeExplodeOffset(parentMod.position)
          : [0, 0, 0];
        hatchesGroup.add(grp);
      }
    };

    sceneRefs.current.renderer = renderer;
    sceneRefs.current.scene = scene;
    sceneRefs.current.camera = camera;
    sceneRefs.current.controls = controls;
    sceneRefs.current.modulesGroup = modulesGroup;
    sceneRefs.current.zonesGroup = zonesGroup;
    sceneRefs.current.hatchesGroup = hatchesGroup;
    sceneRefs.current.solarTex = solarTex;
    sceneRefs.current.kitAssets = kitAssets;
    sceneRefs.current.rebuildGeometry = rebuildGeometry;

    rebuildGeometry();
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Raycasting on layer 1 for hover inspection & double-click open
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    let lastHoverTs = 0;

    const resolveHitInfo = (
      e: PointerEvent | MouseEvent
    ): WelcomeHoverInfo | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      _pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(_pointerNdc, camera);
      const zoneHits = raycaster.intersectObjects(zonesGroup.children, true);
      const curLayout = propsRef.current.layout;

      if (zoneHits.length > 0) {
        const zid = zoneHits[0].object.userData?.itemId as string | undefined;
        const zone = curLayout.zones.find((z) => z.id === zid);
        if (zone) {
          const meta = ZONE_META[zone.type];
          return {
            kind: 'zone',
            id: zone.id,
            title: meta.label,
            detail: `${zone.volume.toFixed(1)} m³ · ${meta.ncRating}`,
          };
        }
      }

      const modHits = raycaster.intersectObjects(modulesGroup.children, true);
      if (modHits.length > 0) {
        const mid = modHits[0].object.userData?.itemId as string | undefined;
        const mod = curLayout.modules.find((m) => m.id === mid);
        if (mod) {
          return {
            kind: 'module',
            id: mod.id,
            title: mod.name,
            detail: `${mod.length.toFixed(1)}m × r${mod.radius.toFixed(1)}m`,
          };
        }
      }

      return null;
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverTs < 50) return;
      lastHoverTs = now;

      const info = resolveHitInfo(e);
      const nextKey = info ? `${info.kind}:${info.id}` : null;
      if (nextKey !== sceneRefs.current.hoveredKey) {
        sceneRefs.current.hoveredKey = nextKey;
        renderer.domElement.style.cursor = info ? 'pointer' : 'grab';
        propsRef.current.onHoverChange?.(info);
      }
    };

    const onPointerLeave = () => {
      if (sceneRefs.current.hoveredKey !== null) {
        sceneRefs.current.hoveredKey = null;
        renderer.domElement.style.cursor = 'grab';
        propsRef.current.onHoverChange?.(null);
      }
    };

    const onDoubleClick = (e: MouseEvent) => {
      const info = resolveHitInfo(e);
      if (info) {
        propsRef.current.onOpenItemInEditor?.(info.id, info.kind);
      }
    };

    renderer.domElement.style.cursor = 'grab';
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);
    renderer.domElement.addEventListener('dblclick', onDoubleClick);

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || 1280;
      const h = container.clientHeight || 720;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      if (!sceneRefs.current.userOrbited && !sceneRefs.current.glideActive) {
        const fitted = getPresetCamera(propsRef.current.layout, propsRef.current.cameraPreset, w / h);
        camera.position.set(...fitted.pos);
        controls.target.set(...fitted.target);
        controls.update();
      }
    };
    const ro = new ResizeObserver(handleResize);
    ro.observe(container);

    let frameId = 0;
    let lastTime = performance.now();
    let disposed = false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      const st = propsRef.current;

      // Rotate realistic orbital Earth and cloud deck slowly
      if (!st.reduceMotion) {
        earthRig.surfaceMesh.rotation.y += dt * 0.011;
        earthRig.cloudsMesh.rotation.y += dt * 0.016;
      }

      // Smoothly damp exploded assembly factor
      const targetExplode = st.shellMode === 'exploded' ? 1 : 0;
      if (Math.abs(sceneRefs.current.explodedFactor - targetExplode) > 0.001) {
        sceneRefs.current.explodedFactor = st.reduceMotion
          ? targetExplode
          : THREE.MathUtils.damp(sceneRefs.current.explodedFactor, targetExplode, 5.5, dt);

        const f = sceneRefs.current.explodedFactor;
        const applyExplode = (group: THREE.Group) => {
          group.children.forEach((child) => {
            const base = child.userData.basePos as [number, number, number] | undefined;
            const offset = child.userData.explodeOffset as [number, number, number] | undefined;
            if (base && offset) {
              child.position.set(
                base[0] + offset[0] * f,
                base[1] + offset[1] * f,
                base[2] + offset[2] * f
              );
            }
          });
        };
        applyExplode(modulesGroup);
        applyExplode(zonesGroup);
        applyExplode(hatchesGroup);
      }

      // Smooth camera preset glide
      if (sceneRefs.current.glideActive) {
        if (st.reduceMotion) {
          camera.position.copy(sceneRefs.current.glidePos);
          controls.target.copy(sceneRefs.current.glideTarget);
          sceneRefs.current.glideActive = false;
        } else {
          const alpha = 1 - Math.exp(-5.5 * dt);
          camera.position.lerp(sceneRefs.current.glidePos, alpha);
          controls.target.lerp(sceneRefs.current.glideTarget, alpha);
          if (
            camera.position.distanceTo(sceneRefs.current.glidePos) < 0.04 &&
            controls.target.distanceTo(sceneRefs.current.glideTarget) < 0.04
          ) {
            sceneRefs.current.glideActive = false;
          }
        }
      }

      controls.autoRotate = st.autoRotate && !st.reduceMotion && !isSoftwareGl && !sceneRefs.current.glideActive;
      controls.update();

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      renderer.domElement.removeEventListener('dblclick', onDoubleClick);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      solarTex.dispose();
      kitAssets.dispose();
      earthRig.dispose();
      disposeObject3D(scene);
      renderer.dispose();
    };
  }, []);

  // Rebuild station geometry when layout, validation, or cutaway/solid shell changes
  const isSolid = shellMode === 'solid';
  useEffect(() => {
    sceneRefs.current.rebuildGeometry?.();
  }, [layout, validation, isSolid]);

  // Refit full station when switching showcased layouts
  useEffect(() => {
    const cam = sceneRefs.current.camera;
    const ctrl = sceneRefs.current.controls;
    if (!cam || !ctrl) return;
    sceneRefs.current.userOrbited = false;
    const fitted = getPresetCamera(layout, cameraPreset, cam.aspect || 1.6);
    sceneRefs.current.glidePos.set(...fitted.pos);
    sceneRefs.current.glideTarget.set(...fitted.target);
    sceneRefs.current.glideActive = true;
  }, [layout.id]);

  // Smooth camera glide on preset trigger
  useEffect(() => {
    if (cameraNonce === 0) return;
    const aspect = sceneRefs.current.camera?.aspect || 1.6;
    const { pos, target } = getPresetCamera(propsRef.current.layout, cameraPreset, aspect);
    sceneRefs.current.userOrbited = false;
    sceneRefs.current.glidePos.set(...pos);
    sceneRefs.current.glideTarget.set(...target);
    sceneRefs.current.glideActive = true;
  }, [cameraPreset, cameraNonce]);

  if (webglError) {
    return (
      <div className="w-full h-full flex items-center justify-center p-10 bg-[var(--bg)]">
        <div className="w-full max-w-4xl h-[520px] border border-[var(--line)] rounded-[3px] overflow-hidden">
          <Habitat2DPlan />
        </div>
      </div>
    );
  }

  return <div ref={mountRef} className="w-full h-full" />;
};
