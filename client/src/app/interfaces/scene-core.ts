import * as THREE from 'three/webgpu';

export type SceneConfig = {
    enableShadows: boolean;
    shadowMapSize: number;
    shadowType: THREE.ShadowMapType;
    toneMapping: THREE.ToneMapping;
    toneMappingExposure: number;
    outputColorSpace: THREE.ColorSpace;
    antialias: boolean;
    alpha: boolean;
    pixelRatio?: number;
};

export type CameraConfig = {
    fov: number;
    aspect: number;
    near: number;
    far: number;
    position: THREE.Vector3;
    lookAt: THREE.Vector3;
};
