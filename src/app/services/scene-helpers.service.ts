import { Injectable, inject } from '@angular/core';
import * as THREE from 'three';
import { SceneCoreService } from './scene-core.service';
import { ShaderLoaderService } from '@services/shader-loader.service';

@Injectable({
  providedIn: 'root',
})
export class SceneHelpersService {
  private _gridMesh!: THREE.Mesh;
  private readonly sceneCoreService = inject(SceneCoreService);
  private readonly shaderLoaderService = inject(ShaderLoaderService);
  private currentMaxDimension: number = 0;
  private _gridVisible: boolean = true;

  public toggleGrid(): void {
    if (!this._gridMesh) return;

    this._gridVisible = !this._gridVisible;
    this._gridMesh.visible = this._gridVisible;
  }

  public get gridVisible(): boolean {
    return this._gridVisible;
  }

  public async updateGrid(): Promise<void> {
    const scene = this.sceneCoreService.scene;
    if (!scene) return;

    const [vertexShader, fragmentShader] = await Promise.all([
      this.shaderLoaderService.loadShader('grid/vertex.glsl'),
      this.shaderLoaderService.loadShader('grid/fragment.glsl'),
    ]);

    const oldGrid = scene.getObjectByName('gridHelper');
    if (oldGrid) scene.remove(oldGrid);

    const oldAxes = scene.getObjectByName('axesHelper');
    if (oldAxes) scene.remove(oldAxes);

    const gridMaterial = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        gridScale: { value: 1.0 },
        gridMinPixelsBetweenCells: { value: 2.0 },
        gridColorThin: { value: new THREE.Color(0x888888) },
        gridColorThick: { value: new THREE.Color(0xaaaaaa) },
        xAxisColor: { value: new THREE.Color(0xff3333) },
        zAxisColor: { value: new THREE.Color(0x3333ff) },
        axisWidth: { value: 3.0 },
        nearDistance: { value: Math.max(50, this.currentMaxDimension) },
        farDistance: { value: Math.max(200, this.currentMaxDimension * 4) },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    });

    const gridSize = Math.max(1000, this.currentMaxDimension * 10);
    const gridGeometry = new THREE.PlaneGeometry(gridSize, gridSize);

    this._gridMesh = new THREE.Mesh(gridGeometry, gridMaterial);
    this._gridMesh.name = 'gridHelper';
    this._gridMesh.rotation.x = -Math.PI / 2;
    this._gridMesh.position.y = 0;
    this._gridMesh.renderOrder = 1;

    scene.add(this._gridMesh);
    this.setAxisWidth(1.5);
  }

  public updateGridForNewModel(model: THREE.Object3D): void {
    const boundingBox = new THREE.Box3().setFromObject(model);
    const size = boundingBox.getSize(new THREE.Vector3());
    const modelMaxDimension = Math.max(size.x, size.y, size.z);

    if (modelMaxDimension > this.currentMaxDimension) {
      this.currentMaxDimension = modelMaxDimension;
      this.updateGrid();
    }
  }

  public setGridColors(thinColor: number, thickColor: number): void {
    if (!this._gridMesh) return;

    const material = this._gridMesh.material as THREE.ShaderMaterial;
    material.uniforms['gridColorThin'].value.setHex(thinColor);
    material.uniforms['gridColorThick'].value.setHex(thickColor);
  }

  public setAxisColors(xAxisColor: number, zAxisColor: number): void {
    if (!this._gridMesh) return;

    const material = this._gridMesh.material as THREE.ShaderMaterial;
    material.uniforms['xAxisColor'].value.setHex(xAxisColor);
    material.uniforms['zAxisColor'].value.setHex(zAxisColor);
  }

  public setAxisWidth(width: number): void {
    if (!this._gridMesh) return;

    const material = this._gridMesh.material as THREE.ShaderMaterial;
    material.uniforms['axisWidth'].value = width;
  }
}
