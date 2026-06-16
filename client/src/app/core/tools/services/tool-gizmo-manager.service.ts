import { Injectable } from '@angular/core';
import * as THREE from 'three';
import { IGizmo } from '@core/tools/types/gizmo.types';

@Injectable({ providedIn: 'root' })
export class ToolGizmoManagerService {
    private activeGizmo: IGizmo | null = null;
    private gizmoObject: THREE.Object3D | null = null;
    private _isActive = false;

    get isActive(): boolean {
        return this._isActive;
    }

    async show(gizmo: IGizmo, center: THREE.Vector3, normal: THREE.Vector3, scene: THREE.Scene): Promise<void> {
        this.clear();
        await gizmo.visualize?.(center, normal);
        const obj = gizmo.getObject();
        if (!obj) {
            return;
        }
        this.activeGizmo = gizmo;
        this.gizmoObject = obj;
        this._isActive = true;
        scene.add(obj);
    }

    clear(): void {
        this.activeGizmo?.dispose();
        this.activeGizmo = null;
        this.gizmoObject = null;
        this._isActive = false;
    }

    getObject(): THREE.Object3D | null {
        return this.gizmoObject;
    }

    updateFacing(camera: THREE.Camera): void {
        if (!this.gizmoObject || !this._isActive) {
            return;
        }

        if (this.activeGizmo?.updateFacing) {
            this.activeGizmo.updateFacing(camera);
            return;
        }

        this.gizmoObject.quaternion.copy(camera.quaternion);
    }
}
