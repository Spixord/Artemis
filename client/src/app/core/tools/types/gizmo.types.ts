import * as THREE from 'three';

export type IGizmo = {
    visualize(center: THREE.Vector3, normal: THREE.Vector3): Promise<void>;
    getObject(): THREE.Object3D | null;
    dispose(): void;
}
