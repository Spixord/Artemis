import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import * as THREE from 'three';
import { SceneCoreService } from './scene-core.service';

@Injectable({
  providedIn: 'root',
})
export class SceneHelpersService {
  private _gridMesh!: THREE.Mesh;
  private _axesHelper!: THREE.Group;
  private sceneCore = inject(SceneCoreService);
  private http = inject(HttpClient);
  private currentMaxDimension: number = 0;

  // Cache shaders after first load
  private shaderCache = new Map<string, string>();

  private async loadShader(path: string): Promise<string> {
    if (this.shaderCache.has(path)) {
      return this.shaderCache.get(path)!;
    }

    try {
      const shader = await firstValueFrom(
        this.http.get(`/assets/shaders/${path}`, { responseType: 'text' }),
      );

      this.shaderCache.set(path, shader);
      return shader;
    } catch (error) {
      console.error(`Failed to load shader: ${path}`, error);
      throw error;
    }
  }

  public async updateGrid(): Promise<void> {
    const scene = this.sceneCore.scene;
    if (!scene) return;

    // Load shaders
    const [vertexShader, fragmentShader] = await Promise.all([
      this.loadShader('grid/vertex.glsl'),
      this.loadShader('grid/fragment.glsl'),
    ]);

    // Remove old grid and axes
    const oldGrid = scene.getObjectByName('gridHelper');
    if (oldGrid) scene.remove(oldGrid);
    const oldAxes = scene.getObjectByName('axesHelper');
    if (oldAxes) scene.remove(oldAxes);

    // Create shader material for infinite grid
    const gridMaterial = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        gridScale: { value: 1.0 },
        gridMinPixelsBetweenCells: { value: 2.0 },
        gridColorThin: { value: new THREE.Color(0x888888) },
        gridColorThick: { value: new THREE.Color(0xaaaaaa) },
        nearDistance: { value: Math.max(50, this.currentMaxDimension) },
        farDistance: { value: Math.max(200, this.currentMaxDimension * 4) },
      },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    });

    // Create a large plane for the grid
    const gridSize = Math.max(1000, this.currentMaxDimension * 10);
    const gridGeometry = new THREE.PlaneGeometry(gridSize, gridSize);

    this._gridMesh = new THREE.Mesh(gridGeometry, gridMaterial);
    this._gridMesh.name = 'gridHelper';
    this._gridMesh.rotation.x = 0;
    this._gridMesh.position.y = 0;
    this._gridMesh.renderOrder = -1;

    scene.add(this._gridMesh);

    // Create enhanced axes
    this.createAxes(scene, gridSize);

    this.sceneCore.render();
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

  private createAxes(scene: THREE.Scene, gridSize: number): void {
    this._axesHelper = new THREE.Group();
    this._axesHelper.name = 'axesHelper';

    const axisLength = gridSize / 4;

    // X-axis (Red)
    const xAxisMaterial = new THREE.LineBasicMaterial({
      color: 0xff3333,
      linewidth: 2,
      transparent: true,
      opacity: 0.8,
    });
    const xAxisGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-axisLength, 0, 0),
      new THREE.Vector3(axisLength, 0, 0),
    ]);
    const xAxis = new THREE.Line(xAxisGeometry, xAxisMaterial);
    this._axesHelper.add(xAxis);

    // Y-axis (Green) - Note: In your coordinate system, this might be the "forward" axis
    const yAxisMaterial = new THREE.LineBasicMaterial({
      color: 0x33ff33,
      linewidth: 2,
      transparent: true,
      opacity: 0.8,
    });
    const yAxisGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, -axisLength, 0),
      new THREE.Vector3(0, axisLength, 0),
    ]);
    const yAxis = new THREE.Line(yAxisGeometry, yAxisMaterial);
    this._axesHelper.add(yAxis);

    scene.add(this._axesHelper);
  }

  // Method to update grid parameters dynamically
  public updateGridParameters(camera: THREE.Camera): void {
    if (!this._gridMesh) return;

    const material = this._gridMesh.material as THREE.ShaderMaterial;
    const cameraPosition = camera.position;
    const distanceFromOrigin = Math.sqrt(
      cameraPosition.x * cameraPosition.x + cameraPosition.y * cameraPosition.y,
    );

    // Adjust grid scale based on camera distance
    const baseScale = Math.max(0.1, Math.min(10, distanceFromOrigin / 50));
    material.uniforms['gridScale'].value = baseScale;

    // Adjust fade distances
    const nearDist = Math.max(20, distanceFromOrigin * 0.5);
    const farDist = Math.max(100, distanceFromOrigin * 2);

    material.uniforms['nearDistance'].value = nearDist;
    material.uniforms['farDistance'].value = farDist;
  }

  // Call this in your render loop for dynamic updates
  public update(camera: THREE.Camera): void {
    this.updateGridParameters(camera);
  }

  // Method to customize grid colors
  public setGridColors(thinColor: number, thickColor: number): void {
    if (!this._gridMesh) return;

    const material = this._gridMesh.material as THREE.ShaderMaterial;
    material.uniforms['gridColorThin'].value.setHex(thinColor);
    material.uniforms['gridColorThick'].value.setHex(thickColor);
  }
}
