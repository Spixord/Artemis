import { inject, Injectable } from '@angular/core';
import { MaterialXShaderService } from '@core/domains/materialx/services/materialx-shader.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { ViewportShadingService } from '@services/viewport-shading.service';
import { MaterialXNodeOperationsService } from './materialx-node-operations.service';
import * as THREE from 'three/webgpu';

@Injectable({
    providedIn: 'root',
})
export class MaterialAssignmentService {
    private readonly materialXShaderService = inject(MaterialXShaderService);
    private readonly objectSelectionService = inject(ObjectSelectionService);
    private readonly viewportShadingService = inject(ViewportShadingService);
    private readonly materialXNodeService = inject(MaterialXNodeOperationsService);

    private materialAssignments = new Map<string, number>();

    get getMaterialAssignments(): Map<string, number> {
        return this.materialAssignments;
    }

    assignMaterialToGeometry(obj: THREE.Mesh, assignName: string, geomName: string, materialNodeId: number): void {
        const nodeMap = this.materialXNodeService.getNodeMap;
        const materialXNode = nodeMap.get(materialNodeId);

        if (!obj || ((!materialXNode || materialXNode.getType() !== 'material') && materialNodeId !== -1)) {
            return;
        }

        // Store assignment
        this.materialAssignments.set(`${assignName}`, materialNodeId);

        if (materialNodeId === -1) {
            this.materialXShaderService.setAssignMaterial(assignName, geomName);
        } else {
            this.materialXShaderService.setAssignMaterial(assignName, geomName, materialXNode.getName());
        }

        // Update shader
        this.materialXShaderService.updateShaderForGeometry(obj, this.viewportShadingService.currentMode());
    }

    clearMaterialAssignment(assignName: string): void {
        this.materialXShaderService.removeMaterialAssign(assignName);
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
        const nodeMap = this.materialXNodeService.getNodeMap;
        const materialXNode = nodeMap.get(nodeId);

        if (materialXNode?.getType() === 'material') {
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
