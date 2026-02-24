import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { SceneCoreService } from '@services/scene/scene-core.service';
import { createGridUniforms, gridColorNode, gridOpacityNode } from '@core/tsl/grid.tsl';

@Injectable({
  providedIn: 'root',
})
export class SceneHelpersService {
  private _gridMesh!: THREE.Mesh;
  private gridUniforms!: ReturnType<typeof createGridUniforms>;
  private currentMaxDimension = 0;

  private readonly sceneCoreService = inject(SceneCoreService);

  private _gridVisible = true;

  toggleGrid(): void {
    if (!this._gridMesh) {
      return;
    }

    this._gridVisible = !this._gridVisible;
    this._gridMesh.visible = this._gridVisible;
  }

  get gridVisible(): boolean {
    return this._gridVisible;
  }

  async updateGrid(): Promise<void> {
    const scene = this.sceneCoreService.scene;
    if (!scene) {
      return;
    }

    const oldGrid = scene.getObjectByName('gridHelper');
    if (oldGrid) {
      scene.remove(oldGrid);
    }

    const oldAxes = scene.getObjectByName('axesHelper');
    if (oldAxes) {
      scene.remove(oldAxes);
    }

    this.gridUniforms = createGridUniforms();

    // Create material with TSL
    const gridMaterial = new MeshBasicNodeMaterial();
    gridMaterial.colorNode = gridColorNode(this.gridUniforms);
    gridMaterial.opacityNode = gridOpacityNode(this.gridUniforms);
    gridMaterial.transparent = true;
    gridMaterial.depthWrite = false;
    gridMaterial.depthTest = true;
    gridMaterial.polygonOffset = true;
    gridMaterial.polygonOffsetFactor = 1;
    gridMaterial.polygonOffsetUnits = 1;
    gridMaterial.side = THREE.DoubleSide;

    const gridSize = Math.max(1000, this.currentMaxDimension * 10);
    const gridGeometry = new THREE.PlaneGeometry(gridSize, gridSize);

    this._gridMesh = new THREE.Mesh(gridGeometry, gridMaterial);
    this._gridMesh.name = 'gridHelper';
    this._gridMesh.frustumCulled = false; // Always render
    this._gridMesh.rotation.x = -Math.PI / 2;
    this._gridMesh.userData = this._gridMesh.userData || {};
    this._gridMesh.userData['isUserAsset'] = false;
    this._gridMesh.position.y = 0;
    this._gridMesh.renderOrder = 1;

    scene.add(this._gridMesh);
    this.sceneCoreService.render();
  }

  updateGridPosition(target: THREE.Vector3): void {
    if (!this._gridMesh) {
      return;
    }
    // Move grid with camera to maintain "infinite" illusion
    this._gridMesh.position.set(target.x, 0, target.z);
  }

  updateGridForNewModel(model: THREE.Object3D): void {
    if (!this.gridUniforms) {
      return;
    }

    const boundingBox = new THREE.Box3().setFromObject(model);
    const size = boundingBox.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z);

    this.gridUniforms.fadeDistance.value = Math.max(100, maxDim * 5);
  }

  setGridColors(gridColor: number): void {
    if (!this.gridUniforms) {
      return;
    }
    (this.gridUniforms.gridColor.value as THREE.Color).setHex(gridColor);
  }

  setAxisColors(xAxisColor: number, zAxisColor: number): void {
    if (!this.gridUniforms) {
      return;
    }
    (this.gridUniforms.xAxisColor.value as THREE.Color).setHex(xAxisColor);
    (this.gridUniforms.zAxisColor.value as THREE.Color).setHex(zAxisColor);
  }

  setGridScale(size: number): void {
    if (!this.gridUniforms) {
      return;
    }
    this.gridUniforms.gridSize.value = size;
  }
}
