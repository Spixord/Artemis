// material-assignment.service.ts
import { inject, Injectable } from '@angular/core';
import { MaterialXShaderService } from '@app/materialx/services/materialx-shader.service';
import { ObjectSelectionService } from '@services/object-selection.service';
import { ViewportShadingService } from '@services/viewport-shading.service';
import { MaterialXNodeOperationsService } from './materialx-node-operations.service';
import * as THREE from 'three';

@Injectable({
  providedIn: 'root',
})
export class MaterialAssignmentService {
  private readonly materialXShaderService = inject(MaterialXShaderService);
  private readonly objectSelectionService = inject(ObjectSelectionService);
  private readonly viewportShadingService = inject(ViewportShadingService);
  private readonly materialXNodeService = inject(
    MaterialXNodeOperationsService,
  );

  private materialAssignments = new Map<string, string>();

  public get getMaterialAssignments() {
    return this.materialAssignments;
  }

  assignMaterialToGeometry(
    obj: THREE.Mesh,
    assignName: string,
    geomName: string,
    materialNodeId: string,
  ): void {
    const nodeMap = this.materialXNodeService.getNodeMap;
    const materialXNode = nodeMap.get(materialNodeId);

    if (
      !obj ||
      ((!materialXNode || materialXNode.getType() !== 'material') &&
        materialNodeId !== 'M_Default')
    )
      return;

    // Store assignment
    this.materialAssignments.set(`${assignName}`, materialNodeId);

    if (materialNodeId === 'M_Default') {
      this.materialXShaderService.setAssignMaterial(assignName, geomName);
    } else {
      this.materialXShaderService.setAssignMaterial(
        assignName,
        geomName,
        materialXNode.getName(),
      );
    }

    // Update shader
    this.materialXShaderService.updateShaderForGeometry(
      obj,
      this.viewportShadingService.currentMode,
    );
  }

  clearMaterialAssignment(assignName: string): void {
    this.materialXShaderService.removeMaterialAssign(assignName);
    this.materialAssignments.delete(assignName);
  }

  isNodeAssignedToGeometry(nodeId: string): boolean {
    // Check if this node is assigned and the assignment is not M_Default
    for (const [_, assignedMaterialId] of this.materialAssignments.entries()) {
      if (assignedMaterialId === nodeId) {
        return true;
      }
    }

    return false;
  }

  createAssignNameAndGeomName(obj: THREE.Mesh): [string, string] {
    if (!obj) return ['', ''];

    if (obj.uuid === 'shaderball_default') {
      return ['ShaderBall_shaderball_default', '/geo/ShaderBall/*'];
    }

    const groupName = this.objectSelectionService.selectedGroupName;

    if (!groupName) return ['', ''];

    const assignName = this.materialXShaderService.makeAssignName(
      obj.name,
      obj.uuid,
    );

    const geomName = this.materialXShaderService.makeGeomName(
      groupName,
      obj.name,
      obj.uuid,
    );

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
  clearNodeAssignments(nodeId: string): void {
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
