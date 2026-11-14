import { inject, Injectable } from '@angular/core';
import { MaterialXShaderService } from '@core/domains/materialx/services/materialx-shader.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { ViewportShadingService } from '@services/viewport-shading.service';
import { MaterialXNodeOperationsService } from './materialx-node-operations.service';
import * as THREE from 'three/webgpu';

@Injectable()
export class MaterialAssignmentService {
    private readonly materialXShaderService = inject(MaterialXShaderService);
    private readonly objectSelectionService = inject(ObjectSelectionService);
    private readonly viewportShadingService = inject(ViewportShadingService);
    private readonly materialXNodeService = inject(MaterialXNodeOperationsService);

    private materialAssignments = new Map<string, number>();

    get getMaterialAssignments(): Map<string, number> {
        return this.materialAssignments;
    }

    async assignMaterialToGeometry(
        obj: THREE.Mesh,
        assignName: string,
        geomName: string,
        materialNodeId: number,
    ): Promise<void> {
        const meta = this.materialXNodeService.getNodeMeta(materialNodeId);
        if (!obj || ((!meta || meta.type !== 'material') && materialNodeId !== -1)) {
            return;
        }
        this.materialAssignments.set(assignName, materialNodeId);

        await (materialNodeId === -1
            ? this.materialXShaderService.setAssignMaterial(assignName, geomName)
            : this.materialXShaderService.setAssignMaterial(assignName, geomName, meta!.name));

        await this.materialXShaderService.updateShaderForGeometry(obj, this.viewportShadingService.currentMode());
    }

    clearMaterialAssignment(assignName: string): void {
        void this.materialXShaderService.removeMaterialAssign(assignName);
        this.materialAssignments.delete(assignName);
    }

    isNodeAssignedToGeometry(nodeId: number): boolean {
        for (const [_, assignedMaterialId] of this.materialAssignments.entries()) {
            if (assignedMaterialId === nodeId) {
                return true;
            }
        }

        return false;
    }

    createAssignNameAndGeomName(obj: THREE.Mesh): [string, string] {
        if (!obj) {
            return ['', ''];
        }

        if (obj.uuid === 'shaderball_default') {
            return ['ShaderBall_shaderball_default', '/geo/ShaderBall/*'];
        }

        const groupName = this.objectSelectionService.selectedGroupName;

        if (!groupName) {
            return ['', ''];
        }

        const assignName = this.materialXShaderService.makeAssignName(obj.name, obj.uuid);

        const geomName = this.materialXShaderService.makeGeomName(groupName, obj.name, obj.uuid);

        return [assignName, geomName];
    }

    createShaderBallProxy(): any {
        return {
            name: 'ShaderBall',
            uuid: 'shaderball_default',
            material: null,
            userData: {},
        };
    }

    // Remove node-related assignments when a node is removed
    clearNodeAssignments(nodeId: number): void {
        const meta = this.materialXNodeService.getNodeMeta(nodeId);

        if (meta?.type === 'material') {
            // Find and clear any assignments using this material
            const assignmentsToRemove: string[] = [];
            this.materialAssignments.forEach((assignedMaterialId, assignName) => {
                if (assignedMaterialId === nodeId) {
                    assignmentsToRemove.push(assignName);
                }
            });

            // Clear those assignments
            assignmentsToRemove.forEach((assignName) => {
                this.clearMaterialAssignment(assignName);
            });
        }
    }
}
