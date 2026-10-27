import * as THREE from 'three/webgpu';
import type { ToolOperationSurface } from './operation-surface.types';

export type GizmoUpdateContext =
    | {
          kind: 'world';
          center: THREE.Vector3;
          normal: THREE.Vector3;
          camera: THREE.Camera;
      }
    | {
          kind: 'screen-rect';
          x0: number;
          y0: number;
          x1: number;
          y1: number;
          canvasWidth: number;
          canvasHeight: number;
          camera?: THREE.Camera;
      };

export type IGizmo = {
    readonly kind?: 'world' | 'screen';

    visualize?(center: THREE.Vector3, normal: THREE.Vector3): Promise<void>;

    mount?(surface: ToolOperationSurface): void;
    unmount?(): void;

    update?(context: GizmoUpdateContext): void;
    updateFacing?(camera: THREE.Camera): void;

    getObject(): THREE.Object3D | null;
    dispose(): void;
};
