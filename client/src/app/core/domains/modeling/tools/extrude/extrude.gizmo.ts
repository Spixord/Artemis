import * as THREE from 'three';
import { IGizmo } from '@core/tools/types/gizmo.types';

export class ExtrudeGizmo implements IGizmo {
    private gizmoObject: THREE.Group | null = null;
    private gizmoMesh: THREE.Mesh | null = null;
    private hitMesh: THREE.Mesh | null = null;

    async visualize(center: THREE.Vector3, normal: THREE.Vector3): Promise<void> {
        /*TODO*/
    }

    getObject(): THREE.Object3D | null {
        return this.gizmoObject;
    }

    dispose(): void {
        if (this.gizmoObject) {
            this.gizmoObject.removeFromParent();

            // Dispose geometries and materials
            if (this.gizmoMesh) {
                this.gizmoMesh.geometry.dispose();
                if (this.gizmoMesh.material instanceof THREE.Material) {
                    this.gizmoMesh.material.dispose();
                }
            }

            if (this.hitMesh) {
                this.hitMesh.geometry.dispose();
                if (this.hitMesh.material instanceof THREE.Material) {
                    this.hitMesh.material.dispose();
                }
            }
        }

        this.gizmoObject = null;
        this.gizmoMesh = null;
        this.hitMesh = null;
    }
}
