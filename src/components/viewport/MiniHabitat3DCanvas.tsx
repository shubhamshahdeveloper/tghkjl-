import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { computeFittedCameraPose } from '../../engine/stationBounds';
import type { HabitatLayout, ValidationResult } from '../../types/habitat';
import {
  buildHatchGroup,
  buildModuleGroup,
  buildZoneGroup,
  createSolarPanelTexture,
  detectSoftwareWebGL,
  disposeObject3D,
  getZoneSeverityMap,
} from './habitatThreeBuilder';
import { createInteriorKitAssets, type InteriorKitAssets } from './interiorKit';

export interface CameraSyncState {
  position: [number, number, number];
  target: [number, number, number];
}

interface MiniHabitat3DCanvasProps {
  layout: HabitatLayout;
  validation: ValidationResult;
  heightClass?: string;
  syncedCamera?: CameraSyncState | null;
  onCameraChange?: (state: CameraSyncState) => void;
  changedZoneIds?: string[];
}

export const MiniHabitat3DCanvas: React.FC<MiniHabitat3DCanvasProps> = ({
  layout,
  validation,
  heightClass = 'h-60',
  syncedCamera,
  onCameraChange,
  changedZoneIds,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const refs = useRef<{
    camera?: THREE.PerspectiveCamera;
    controls?: OrbitControls;
    renderer?: THREE.WebGLRenderer;
    scene?: THREE.Scene;
    root?: THREE.Group;
    solarTex?: THREE.CanvasTexture;
    kitAssets?: InteriorKitAssets;
    suppressNextEmit?: boolean;
    renderNow?: () => void;
    lastFittedLayoutId?: string;
  }>({});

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
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));

    const w = container.clientWidth || 360;
    const h = container.clientHeight || 240;
    renderer.setSize(w, h);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x141413);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const fittedInit = computeFittedCameraPose(layout, 44, w / h, [0.56, 0.36, 0.74], 1.24);
    const camera = new THREE.PerspectiveCamera(44, w / h, 0.1, 240);
    camera.position.set(...fittedInit.position);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = false;
    controls.minDistance = 4;
    controls.maxDistance = 95;
    controls.target.set(...fittedInit.target);

    scene.add(new THREE.HemisphereLight(0xeceae4, 0x1c1c1a, 0.85));
    const key = new THREE.DirectionalLight(0xfffdf8, 1.45);
    key.position.set(14, 18, 12);
    scene.add(key);

    const rim = new THREE.DirectionalLight(0x98958c, 0.55);
    rim.position.set(-14, -6, -14);
    scene.add(rim);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const solarTex = createSolarPanelTexture(maxAniso);
    const kitAssets = createInteriorKitAssets(maxAniso);
    const root = new THREE.Group();
    scene.add(root);

    const renderNow = () => {
      controls.update();
      renderer.render(scene, camera);
    };

    controls.addEventListener('change', () => {
      renderer.render(scene, camera);
      if (refs.current.suppressNextEmit) {
        refs.current.suppressNextEmit = false;
        return;
      }
      onCameraChange?.({
        position: [camera.position.x, camera.position.y, camera.position.z],
        target: [controls.target.x, controls.target.y, controls.target.z],
      });
    });

    const ro = new ResizeObserver(() => {
      if (!container) return;
      const nw = container.clientWidth || 360;
      const nh = container.clientHeight || 240;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
      renderNow();
    });
    ro.observe(container);

    refs.current = {
      camera,
      controls,
      renderer,
      scene,
      root,
      solarTex,
      kitAssets,
      renderNow,
      lastFittedLayoutId: layout.id,
    };
    renderNow();

    return () => {
      ro.disconnect();
      controls.dispose();
      solarTex.dispose();
      kitAssets.dispose();
      disposeObject3D(scene);
      renderer.dispose();
    };
  }, []);

  // Populate scene geometry when layout changes
  useEffect(() => {
    const { root, solarTex, kitAssets, renderNow, camera, controls } = refs.current;
    if (!root || !solarTex || !renderNow) return;

    while (root.children.length > 0) {
      const c = root.children[0];
      root.remove(c);
      disposeObject3D(c);
    }

    for (const mod of layout.modules) {
      root.add(buildModuleGroup(mod, solarTex, false, kitAssets, false, false, layout.modules));
    }
    const sevMap = getZoneSeverityMap(validation);
    for (const z of layout.zones) {
      const status = sevMap.get(z.id) || 'normal';
      const highlight = changedZoneIds ? changedZoneIds.includes(z.id) : false;
      root.add(buildZoneGroup(z, status, highlight, false, kitAssets));
    }
    for (const h of layout.hatches) {
      root.add(buildHatchGroup(h, false, kitAssets));
    }

    if (camera && controls && !syncedCamera && refs.current.lastFittedLayoutId !== layout.id) {
      const fitted = computeFittedCameraPose(layout, 44, camera.aspect || 1.5, [0.56, 0.36, 0.74], 1.24);
      refs.current.suppressNextEmit = true;
      camera.position.set(...fitted.position);
      controls.target.set(...fitted.target);
      refs.current.lastFittedLayoutId = layout.id;
    }

    renderNow();
  }, [layout, validation, changedZoneIds, syncedCamera]);

  // Apply external synced camera updates (used in Compare view)
  useEffect(() => {
    const { camera, controls, renderer, scene } = refs.current;
    if (!syncedCamera || !camera || !controls || !renderer || !scene) return;
    refs.current.suppressNextEmit = true;
    camera.position.set(...syncedCamera.position);
    controls.target.set(...syncedCamera.target);
    controls.update();
    renderer.render(scene, camera);
  }, [syncedCamera]);

  return (
    <div
      ref={mountRef}
      className={`w-full ${heightClass} rounded-[3px] overflow-hidden border border-[var(--line)] bg-[var(--bg)]`}
    />
  );
};
