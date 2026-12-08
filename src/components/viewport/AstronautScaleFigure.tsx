import React, { useEffect, useMemo } from 'react';
import { disposeObject3D } from './habitatThreeBuilder';
import { ASTRONAUT_HEIGHT_M, buildAstronautGroup } from './astronautBuilder';
import type { Vec3 } from '../../types/habitat';

interface AstronautScaleFigureProps {
  position: Vec3;
  rotationY: number;
}

export function getAstronautLabelWorldPos(position: Vec3, rotationY: number): Vec3 {
  const localX = 0.42;
  const localY = ASTRONAUT_HEIGHT_M + 0.14;
  return [
    position[0] + Math.cos(rotationY) * localX,
    position[1] + localY,
    position[2] - Math.sin(rotationY) * localX,
  ];
}

export const AstronautScaleFigure: React.FC<AstronautScaleFigureProps> = ({
  position,
  rotationY,
}) => {
  const astronautGroup = useMemo(() => buildAstronautGroup(), []);

  useEffect(() => {
    return () => {
      disposeObject3D(astronautGroup);
    };
  }, [astronautGroup]);

  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <primitive object={astronautGroup} />
    </group>
  );
};
