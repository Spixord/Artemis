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

    // Remove old grid (axes are now part of the grid)
    const oldGrid = scene.getObjectByName('gridHelper');
    if (oldGrid) scene.remove(oldGrid);

    // Remove old separate axes if they exist
    const oldAxes = scene.getObjectByName('axesHelper');
    if (oldAxes) scene.remove(oldAxes);

    // Create shader material for infinite grid with integrated axes
    const gridMaterial = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: {
        gridScale: { value: 1.0 },
        gridMinPixelsBetweenCells: { value: 2.0 },
        gridColorThin: { value: new THREE.Color(0x888888) },
        gridColorThick: { value: new THREE.Color(0xaaaaaa) },
        xAxisColor: { value: new THREE.Color(0xff3333) }, // Red for X-axis
        yAxisColor: { value: new THREE.Color(0x33ff33) }, // Green for Y-axis
        axisWidth: { value: 3.0 }, // Width of axis lines
        nearDistance: { value: Math.max(50, this.currentMaxDimension) },
        farDistance: { value: Math.max(200, this.currentMaxDimension * 4) },
      },
      transparent: true,
      depthWrite: false, // Changed to false for better transparency handling
      depthTest: true,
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

    this.sceneCore.render();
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

  // Add this method to your SceneHelpersService
  public updateGridParameters(camera: THREE.Camera): void {
    if (!this._gridMesh) return;

    const material = this._gridMesh.material as THREE.ShaderMaterial;
    const cameraPosition = camera.position;

    // Make the grid follow the camera (keep it centered on camera XZ position)
    this._gridMesh.position.x = cameraPosition.x;
    this._gridMesh.position.z = cameraPosition.z;
    // Keep Y at 0 for ground plane
    this._gridMesh.position.y = 0;

    const distanceFromOrigin = Math.sqrt(
      cameraPosition.x * cameraPosition.x + cameraPosition.y * cameraPosition.y,
    );

    // Adjust grid scale based on camera distance
    const baseScale = Math.max(0.1, Math.min(10, distanceFromOrigin / 50));
    material.uniforms['gridScale'].value = baseScale;

    // Adjust fade distances - remove or increase farDistance to avoid premature fading
    const nearDist = Math.max(20, distanceFromOrigin * 0.5);
    const farDist = Math.max(1000, distanceFromOrigin * 10); // Increased multiplier

    material.uniforms['nearDistance'].value = nearDist;
    material.uniforms['farDistance'].value = farDist;

    // Adjust axis width based on camera distance for better visibility
    const axisWidth = Math.max(2.0, Math.min(6.0, distanceFromOrigin / 20));
    material.uniforms['axisWidth'].value = axisWidth;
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

  // Method to customize axis colors
  public setAxisColors(xAxisColor: number, yAxisColor: number): void {
    if (!this._gridMesh) return;

    const material = this._gridMesh.material as THREE.ShaderMaterial;
    material.uniforms['xAxisColor'].value.setHex(xAxisColor);
    material.uniforms['yAxisColor'].value.setHex(yAxisColor);
  }

  // Method to set axis line width
  public setAxisWidth(width: number): void {
    if (!this._gridMesh) return;

    const material = this._gridMesh.material as THREE.ShaderMaterial;
    material.uniforms['axisWidth'].value = width;
  }
}
