import { Mode } from '@core/mode/models/mode.model';
import * as THREE from 'three/webgpu';

export type IModeController = {
    readonly modeId: Mode;
    activate(scene: THREE.Scene, camera: THREE.Camera): void;
    deactivate(): void;
    updateGizmoFacing(camera: THREE.Camera): void;
    clearGizmo(): void;
    getGizmoObject(): THREE.Object3D | null;
    isOperationActive(): boolean;
    handleGizmoDragStart(pos: THREE.Vector2): void;
    handleGizmoDrag(pos: THREE.Vector2, camera: THREE.Camera): void;
    finishOperation(): Promise<void>;
    cancelOperation(): Promise<void>;
};
