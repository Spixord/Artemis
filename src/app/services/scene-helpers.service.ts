import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { SceneCoreService } from './scene-core.service';

@Injectable({
  providedIn: 'root',
})
export class SceneHelpersService {
  private _gridHelper!: THREE.GridHelper;
  private _axesHelper!: THREE.Group;
  private sceneCore = inject(SceneCoreService);

  private currentGridSize: number = 100;
  private currentMaxDimension: number = 0;

  public updateGridForNewModel(model: THREE.Object3D): void {
    const boundingBox = new THREE.Box3().setFromObject(model);
    const size = boundingBox.getSize(new THREE.Vector3());
    const modelMaxDimension = Math.max(size.x, size.y, size.z);

    if (modelMaxDimension > this.currentMaxDimension) {
      this.currentMaxDimension = modelMaxDimension;
      this.updateGrid();
    }
  }

  public updateGrid(): void {
    const scene = this.sceneCore.scene;
    if (!scene) return;

    const desiredGridSize = Math.max(100, this.currentMaxDimension * 2);

    const oldGrid = scene.getObjectByName('gridHelper');
    if (oldGrid && desiredGridSize <= this.currentGridSize) {
      return;
    }
    this.currentGridSize = desiredGridSize;

    if (oldGrid) scene.remove(oldGrid);
    const oldAxes = scene.getObjectByName('axesHelper');
    if (oldAxes) scene.remove(oldAxes);

    const divisions = Math.max(50, desiredGridSize / 10);

    this._gridHelper = new THREE.GridHelper(
      desiredGridSize,
      divisions,
      0xffffff,
      0xa9a9a9,
    );
    this._gridHelper.name = 'gridHelper';
    this._gridHelper.rotation.x = Math.PI / 2;
    scene.add(this._gridHelper);

    this._axesHelper = new THREE.Group();
    this._axesHelper.name = 'axesHelper';

    const xAxisMaterial = new THREE.LineBasicMaterial({ color: 0xff0000 });
    const xAxisGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-desiredGridSize / 2, 0, 0),
      new THREE.Vector3(desiredGridSize / 2, 0, 0),
    ]);
    const xAxis = new THREE.Line(xAxisGeometry, xAxisMaterial);
    this._axesHelper.add(xAxis);

    const yAxisMaterial = new THREE.LineBasicMaterial({ color: 0x00ff00 });
    const yAxisGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, -desiredGridSize / 2, 0),
      new THREE.Vector3(0, desiredGridSize / 2, 0),
    ]);
    const yAxis = new THREE.Line(yAxisGeometry, yAxisMaterial);
    this._axesHelper.add(yAxis);

    scene.add(this._axesHelper);

    this.sceneCore.render();
  }
}
