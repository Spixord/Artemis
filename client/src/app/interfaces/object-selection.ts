import * as THREE from 'three';

export interface OriginalTransform {
  position: THREE.Vector3;
  rotation: THREE.Euler;
  scale: THREE.Vector3;
}

export interface MousePosition {
  x: number;
  y: number;
}
