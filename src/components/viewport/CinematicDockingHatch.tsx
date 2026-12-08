import React, { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { EXIT_HATCH_COLOR } from '../../engine/rulesEngine';
import type { HabitatHatch, Vec3 } from '../../types/habitat';

export interface CinematicHatchRefs {
  lockRingRef: React.RefObject<THREE.Group | null>;
  doorHingeRef: React.RefObject<THREE.Group | null>;
  statusMatRef: React.RefObject<THREE.MeshStandardMaterial | null>;
  spillLightRef: React.RefObject<THREE.PointLight | null>;
  spillConeMatRef: React.RefObject<THREE.MeshBasicMaterial | null>;
}

interface CinematicDockingHatchProps {
  hatch: HabitatHatch;
  outwardDir: Vec3;
  isSelected: boolean;
  refs: CinematicHatchRefs;
  groupRef?: React.RefObject<THREE.Group | null>;
}

/**
 * Articulated primary docking hatch built for the cinematic Enter/Exit sequence:
 * - Fixed machined CBM pressure collar & bulkhead seal flange
 * - Rotating dogging lock ring (turns 45 deg when unlocking)
 * - Hinged pressure hatch door leaf (swings outward cleanly before tunnel entry)
 * - Warm tungsten spill PointLight + soft volumetric light cone inside doorway
 */
export const CinematicDockingHatch: React.FC<CinematicDockingHatchProps> = ({
  hatch,
  outwardDir,
  isSelected,
  refs,
  groupRef,
}) => {
  // Orient group local +Z along outwardDir so +Z faces space and -Z faces interior tunnel
  const groupQuat = useMemo(() => {
    const outVec = new THREE.Vector3(outwardDir[0], outwardDir[1], outwardDir[2]).normalize();
    return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), outVec);
  }, [outwardDir]);

  const coneGeo = useMemo(() => {
    // Open cone expanding outward along +Z (narrow 0.44 m at hatch z=0 -> 1.35 m at z=+2.2)
    const geo = new THREE.CylinderGeometry(1.35, 0.44, 2.2, 24, 1, true);
    geo.rotateX(Math.PI / 2);
    geo.translate(0, 0, 1.1);
    return geo;
  }, []);

  useEffect(() => {
    return () => coneGeo.dispose();
  }, [coneGeo]);

  const hingeRadius = 0.56;
  const statusBaseHex = hatch.blocked
    ? 0xd0675a
    : hatch.isExit
    ? new THREE.Color(EXIT_HATCH_COLOR).getHex()
    : 0xc99a4b;

  return (
    <group
      ref={groupRef}
      position={[hatch.position[0], hatch.position[1], hatch.position[2]]}
      quaternion={groupQuat}
      userData={{ itemType: 'hatch', itemId: hatch.id }}
      onUpdate={(self) => self.traverse((c) => c.layers.enable(1))}
    >
      {/* Bulkhead wall baffle around the circular hatch opening (XY plane faces +Z) */}
      <mesh
        castShadow
        receiveShadow
        onUpdate={(self) => self.layers.enable(1)}
        userData={{ itemType: 'hatch', itemId: hatch.id }}
      >
        <ringGeometry args={[0.54, 1.28, 32]} />
        <meshStandardMaterial
          color={0x44433f}
          metalness={0.78}
          roughness={0.38}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Outer heavy machined titanium docking collar */}
      <mesh
        castShadow
        receiveShadow
        onUpdate={(self) => self.layers.enable(1)}
        userData={{ itemType: 'hatch', itemId: hatch.id }}
      >
        <torusGeometry args={[0.58, 0.08, 12, 32]} />
        <meshStandardMaterial color={0x98958c} metalness={0.86} roughness={0.28} />
      </mesh>

      {/* Recessed inner tunnel sleeve */}
      <mesh rotation={[Math.PI / 2, 0, 0]} receiveShadow>
        <cylinderGeometry args={[0.54, 0.54, 0.24, 28, 1, true]} />
        <meshStandardMaterial
          color={0x2a2a27}
          metalness={0.72}
          roughness={0.44}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Status LED ring (transitions amber -> bright green on unlock) */}
      <mesh position={[0, 0, 0.06]}>
        <torusGeometry args={[0.5, 0.018, 8, 32]} />
        <meshStandardMaterial
          ref={refs.statusMatRef}
          color={statusBaseHex}
          emissive={statusBaseHex}
          emissiveIntensity={0.4}
          metalness={0.3}
          roughness={0.35}
        />
      </mesh>

      {/* Rotating dogging lock ring with 6 radial lock lugs */}
      <group ref={refs.lockRingRef} position={[0, 0, 0.05]}>
        <mesh>
          <torusGeometry args={[0.65, 0.024, 8, 32]} />
          <meshStandardMaterial color={0xc8b88a} metalness={0.84} roughness={0.3} />
        </mesh>
        {[0, 1, 2, 3, 4, 5].map((idx) => {
          const ang = (idx / 6) * Math.PI * 2;
          return (
            <mesh
              key={idx}
              position={[Math.cos(ang) * 0.63, Math.sin(ang) * 0.63, 0.015]}
              rotation={[0, 0, ang]}
            >
              <boxGeometry args={[0.09, 0.045, 0.045]} />
              <meshStandardMaterial color={0xb8b2a4} metalness={0.86} roughness={0.28} />
            </mesh>
          );
        })}
      </group>

      {/* Hinged pressurized hatch door leaf pivoting around -X rim outward toward +Z */}
      <group ref={refs.doorHingeRef} position={[-hingeRadius, 0, 0.04]}>
        {/* Hinge knuckles */}
        <mesh position={[0, 0.16, 0]}>
          <cylinderGeometry args={[0.025, 0.025, 0.1, 10]} />
          <meshStandardMaterial color={0x7c7a74} metalness={0.85} roughness={0.32} />
        </mesh>
        <mesh position={[0, -0.16, 0]}>
          <cylinderGeometry args={[0.025, 0.025, 0.1, 10]} />
          <meshStandardMaterial color={0x7c7a74} metalness={0.85} roughness={0.32} />
        </mesh>

        {/* Offset circular door plate centered at +hingeRadius from hinge axis */}
        <group position={[hingeRadius, 0, 0]}>
          <mesh
            rotation={[Math.PI / 2, 0, 0]}
            castShadow
            receiveShadow
            onUpdate={(self) => self.layers.enable(1)}
            userData={{ itemType: 'hatch', itemId: hatch.id }}
          >
            <cylinderGeometry args={[0.51, 0.51, 0.06, 28]} />
            <meshStandardMaterial
              color={0xd8d5cc}
              metalness={0.55}
              roughness={0.38}
            />
          </mesh>

          {/* Outer stiffener cross ribs & rotary handwheel */}
          <mesh position={[0, 0, 0.038]}>
            <boxGeometry args={[0.72, 0.045, 0.025]} />
            <meshStandardMaterial color={0x6e6d68} metalness={0.82} roughness={0.32} />
          </mesh>
          <mesh position={[0, 0, 0.038]}>
            <boxGeometry args={[0.045, 0.72, 0.025]} />
            <meshStandardMaterial color={0x6e6d68} metalness={0.82} roughness={0.32} />
          </mesh>
          <mesh position={[0, 0, 0.06]}>
            <torusGeometry args={[0.14, 0.016, 8, 20]} />
            <meshStandardMaterial color={0xc8b88a} metalness={0.85} roughness={0.28} />
          </mesh>

          {/* Circular optical viewport in door center */}
          <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0.18, 0]}>
            <cylinderGeometry args={[0.095, 0.095, 0.072, 18]} />
            <meshPhysicalMaterial
              color={0x86a8cc}
              roughness={0.08}
              metalness={0.1}
              clearcoat={1}
              transparent
              opacity={0.78}
            />
          </mesh>
        </group>
      </group>

      {/* Warm interior tungsten spill light + subtle light shaft when door swings open */}
      <pointLight
        ref={refs.spillLightRef}
        position={[0, 0.12, -0.35]}
        color={0xffe2ad}
        intensity={0}
        distance={7.5}
        decay={1.8}
        castShadow={false}
      />
      <mesh geometry={coneGeo} renderOrder={4}>
        <meshBasicMaterial
          ref={refs.spillConeMatRef}
          color={0xffe3b2}
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          side={THREE.DoubleSide}
        />
      </mesh>

      {isSelected && (
        <mesh position={[0, 0, 0.07]}>
          <torusGeometry args={[0.72, 0.024, 8, 32]} />
          <meshBasicMaterial color={0xc8b88a} />
        </mesh>
      )}
    </group>
  );
};
