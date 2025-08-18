import * as THREE from 'three';

export interface ControlsConfig {
  enableDamping: boolean;
  dampingFactor: number;
  enableZoom: boolean;
  enableRotate: boolean;
  enablePan: boolean;
  screenSpacePanning: boolean;
  maxDistance: number;
  minDistance: number;
  maxPolarAngle: number;
  minPolarAngle: number;
  maxAzimuthAngle: number;
  minAzimuthAngle: number;
  autoRotate: boolean;
  autoRotateSpeed: number;
  zoomSpeed: number;
  rotateSpeed: number;
  panSpeed: number;
}

export interface GizmoConfig {
  className?: string;
  size?: number;
  position?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  enabled: boolean;
}

export interface CameraState {
  position: THREE.Vector3;
  target: THREE.Vector3;
  zoom: number;
  up: THREE.Vector3;
}
