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

  /** Updates the grid and axes based on model size */
  public updateGrid(modelSize: number): void {
    if (!this.sceneCore.scene) return;

    const scene = this.sceneCore.scene;

    const oldGrid = scene.getObjectByName('gridHelper');
    if (oldGrid) scene.remove(oldGrid);

    const oldAxes = scene.getObjectByName('axesHelper');
    if (oldAxes) scene.remove(oldAxes);

    const gridSize = Math.max(100, modelSize * 2);
    const divisions = Math.max(50, gridSize / 10);

    this._gridHelper = new THREE.GridHelper(
      gridSize,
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
      new THREE.Vector3(-gridSize / 2, 0, 0),
      new THREE.Vector3(gridSize / 2, 0, 0),
    ]);
    const xAxis = new THREE.Line(xAxisGeometry, xAxisMaterial);
    this._axesHelper.add(xAxis);

    const yAxisMaterial = new THREE.LineBasicMaterial({ color: 0x00ff00 });
    const yAxisGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, -gridSize / 2, 0),
      new THREE.Vector3(0, gridSize / 2, 0),
    ]);
    const yAxis = new THREE.Line(yAxisGeometry, yAxisMaterial);
    this._axesHelper.add(yAxis);

    scene.add(this._axesHelper);

    this.sceneCore.render();
  }
}
