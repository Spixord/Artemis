import * as THREE from 'three';
import { ShaderLoaderService } from '@services/core/shader-loader.service';
import { OperationGizmo } from '@core/domains/modeling/types/edit-mode-operation.types';
import { GizmoMode } from '@core/tools/services/edit-mode-gizmo-manager.service';

export class ExtrudeGizmo implements OperationGizmo {
  private gizmoObject: THREE.Group | null = null;
  private gizmoMesh: THREE.Mesh | null = null;
  private hitMesh: THREE.Mesh | null = null;

  constructor(private shaderLoaderService: ShaderLoaderService) {
    console.log('ExtrudeSdfCircleGizmo constructed');
  }

  async visualize(center: THREE.Vector3, normal: THREE.Vector3): Promise<void> {
    console.log('ExtrudeSdfCircleGizmo.visualize() called', { center, normal });

    try {
      const [vertexShader, fragmentShader] = await Promise.all([
        this.shaderLoaderService.load('gizmo/extrude/vertex.glsl'),
        this.shaderLoaderService.load('gizmo/extrude/fragment.glsl'),
      ]);

      console.log('Shaders loaded successfully');

      const group = new THREE.Group();

      const plane = new THREE.PlaneGeometry(1, 1);

      const material = new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        transparent: true,
        depthTest: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uThickness: { value: 0.02 },
          uScale: { value: 1.0 },
          uRadius: { value: 0.5 },
          uFeather: { value: 0.01 },
        },
      });

      const sdfMesh = new THREE.Mesh(plane, material);
      sdfMesh.renderOrder = 9999;

      // Orient plane +Z to normal
      const z = new THREE.Vector3(0, 0, 1);
      const q = new THREE.Quaternion().setFromUnitVectors(
        z,
        normal.clone().normalize(),
      );
      sdfMesh.quaternion.copy(q);
      sdfMesh.position.copy(center);
      sdfMesh.userData['isGizmoVisual'] = true;

      // Invisible interaction mesh
      const hitGeom = new THREE.SphereGeometry(0.25, 8, 8);
      const hitMat = new THREE.MeshBasicMaterial({ visible: false });
      const hitMesh = new THREE.Mesh(hitGeom, hitMat);
      hitMesh.position.copy(center);
      hitMesh.userData['isGizmo'] = true;
      hitMesh.userData['gizmoMode'] = GizmoMode.EXTRUDE;
      hitMesh.renderOrder = 10000;

      group.add(sdfMesh);
      group.add(hitMesh);
      group.userData['isGizmoGroup'] = true;

      // Ensure group is placed at center for easier transforms
      group.position.copy(center);

      this.gizmoObject = group;
      this.gizmoMesh = sdfMesh;
      this.hitMesh = hitMesh;

      console.log('Gizmo group fully initialized', {
        hasObject: !!this.gizmoObject,
        children: group.children.length,
        position: group.position,
      });
    } catch (error) {
      console.error('Error in ExtrudeSdfCircleGizmo.visualize():', error);
      throw error;
    }
  }

  getObject(): THREE.Object3D | null {
    console.log('ExtrudeSdfCircleGizmo.getObject() returning:', {
      hasObject: !!this.gizmoObject,
      isGroup: this.gizmoObject instanceof THREE.Group,
    });
    return this.gizmoObject;
  }

  dispose(): void {
    console.log('ExtrudeSdfCircleGizmo.dispose() called');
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
