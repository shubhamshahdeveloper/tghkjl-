import React, { useMemo } from 'react';
import * as THREE from 'three';
import { useGLTF } from '@react-three/drei';
import type { HabitatModule } from '../../types/habitat';

const MODEL_PATH = '/models/orbiter_docking_system.glb';

interface DockingSystemGLBProps {
  mod: HabitatModule;
  groupRef?: React.RefObject<THREE.Group | null>;
}

class GLTFErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

const DockingSystemInner: React.FC<DockingSystemGLBProps> = ({ mod, groupRef }) => {
  const gltf = useGLTF(MODEL_PATH);

  const normalizedModel = useMemo(() => {
    const clone = gltf.scene.clone(true);

    // Measure raw bounds to detect the thin docking-ring axis and align ring normal to -X
    const rawBox = new THREE.Box3().setFromObject(clone);
    const rawSize = rawBox.getSize(new THREE.Vector3());

    const pivot = new THREE.Group();
    pivot.add(clone);

    if (rawSize.z <= rawSize.x && rawSize.z <= rawSize.y) {
      // Ring lies in X-Y plane facing +/-Z; rotate +90 deg around Y so ring faces along +/-X
      clone.rotation.y = Math.PI / 2;
    } else if (rawSize.y <= rawSize.x && rawSize.y <= rawSize.z) {
      // Ring lies in X-Z plane facing +/-Y; rotate +90 deg around Z so ring faces along +/-X
      clone.rotation.z = Math.PI / 2;
    }

    pivot.updateMatrixWorld(true);
    const orientedBox = new THREE.Box3().setFromObject(pivot);
    const orientedSize = orientedBox.getSize(new THREE.Vector3());
    const ringSpan = Math.max(orientedSize.y, orientedSize.z, 0.001);

    const targetDiameter = Math.min(mod.radius * 0.96, 1.36);
    const scale = targetDiameter / ringSpan;
    pivot.scale.setScalar(scale);
    pivot.updateMatrixWorld(true);

    // Shift so inner mounting back face (max.x) sits flush at x = 0 and centered on Y=0, Z=0
    const scaledBox = new THREE.Box3().setFromObject(pivot);
    const scaledCenter = scaledBox.getCenter(new THREE.Vector3());
    pivot.position.set(-scaledBox.max.x, -scaledCenter.y, -scaledCenter.z);

    clone.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.layers.enable(1);
        mesh.userData = { itemType: 'module', itemId: mod.id };
      }
    });

    const wrapper = new THREE.Group();
    wrapper.add(pivot);
    return wrapper;
  }, [gltf.scene, mod.id, mod.radius]);

  // Mount flush on the outward (-X) bulkhead face
  const mountOffsetX = -mod.length * 0.5;

  return (
    <group
      ref={groupRef}
      position={[mod.position[0], mod.position[1], mod.position[2]]}
    >
      <group rotation={[mod.rotation[0], mod.rotation[1], mod.rotation[2]]}>
        <group position={[mountOffsetX, 0, 0]}>
          <primitive object={normalizedModel} />
        </group>
      </group>
    </group>
  );
};

export const DockingSystemGLB: React.FC<DockingSystemGLBProps> = ({ mod, groupRef }) => {
  return (
    <GLTFErrorBoundary>
      <React.Suspense fallback={null}>
        <DockingSystemInner mod={mod} groupRef={groupRef} />
      </React.Suspense>
    </GLTFErrorBoundary>
  );
};

useGLTF.preload(MODEL_PATH);
