import * as THREE from 'three';

export interface SceneConfig {
  enableShadows: boolean;
  shadowMapSize: number;
  shadowType: THREE.ShadowMapType;
  toneMapping: THREE.ToneMapping;
  toneMappingExposure: number;
  outputColorSpace: THREE.ColorSpace;
  antialias: boolean;
  alpha: boolean;
  pixelRatio?: number;
}

export interface CameraConfig {
  fov: number;
  aspect: number;
  near: number;
  far: number;
  position: THREE.Vector3;
  lookAt: THREE.Vector3;
}
