import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { BaseThreeService } from '@services/core/base-three.service';
import { SceneCoreService } from '@services/scene/scene-core.service';
import { SceneHelpersService } from '@services/scene/scene-helpers.service';
import { SceneOutlinerService } from '@services/scene/scene-outliner.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { ViewportShadingService } from './viewport-shading.service';
import { MaterialXShaderService } from '@app/materialx/services/materialx-shader.service';
import {
  WasmLoaderService,
  WasmMeshData,
} from '@features/modeling/services/wasm-loader.service';

interface GeometryConfig {
  type: string;
  params: any[];
  createFn: () => THREE.BufferGeometry;
  wasmFn?: () => Promise<WasmMeshData>;
}

@Injectable({
  providedIn: 'root',
})
export class MeshCreationService extends BaseThreeService {
  private readonly sceneCoreService = inject(SceneCoreService);
  private readonly sceneHelpersService = inject(SceneHelpersService);
  private readonly sceneOutlinerService = inject(SceneOutlinerService);
  private readonly objectSelectionService = inject(ObjectSelectionService);
  private readonly viewportShadingService = inject(ViewportShadingService);
  private readonly materialXShaderService = inject(MaterialXShaderService);
  private readonly wasmLoaderService = inject(WasmLoaderService);

  private meshCounter = 0;
  private readonly geometryCache = new Map<string, THREE.BufferGeometry>();
  private wasmInitialized = this.wasmLoaderService.isInitialized();

  constructor() {
    super();
    this.setupObjectDeletionListener();
    this.initializeWasm();
  }

  private async initializeWasm(): Promise<void> {
    if (this.wasmInitialized) return;
    try {
      await this.wasmLoaderService.init();
      this.wasmInitialized = true;
      console.log('WASM initialized in MeshCreationService');
    } catch (error) {
      console.error('Failed to initialize WASM:', error);
    }
  }

  private setupObjectDeletionListener(): void {
    this.objectSelectionService.objectsDeleted.subscribe(() => {
      this.clearGeometryCache();
    });
  }

  private clearGeometryCache(): void {
    this.geometryCache.clear();
  }

  private createBasicMaterial(): THREE.MeshBasicMaterial {
    const material = new THREE.MeshBasicMaterial({ color: 0x000000 });
    material.userData['__viewport'] = true;
    material.needsUpdate = true;
    return material;
  }

  private getGeometryConfig(type: string): GeometryConfig | undefined {
    const configs: Record<string, GeometryConfig> = {
      box: {
        type: 'box',
        params: [2, 2, 2],
        createFn: () => new THREE.BoxGeometry(2, 2, 2),
        wasmFn: async () => {
          const handle = await this.wasmLoaderService.createCubeHandle();
          return await this.readMeshFromHandleAndFree(handle);
        },
      },
      sphere: {
        type: 'sphere',
        params: [1, 32, 16],
        createFn: () => new THREE.SphereGeometry(1, 32, 16),
        wasmFn: async () => {
          const handle = await this.wasmLoaderService.createSphereHandle(
            1,
            32,
            16,
          );
          return await this.readMeshFromHandleAndFree(handle);
        },
      },
      plane: {
        type: 'plane',
        params: [2, 2],
        createFn: () => {
          const geo = new THREE.PlaneGeometry(2, 2);
          geo.rotateX(-Math.PI / 2);
          return geo;
        },
      },
      cylinder: {
        type: 'cylinder',
        params: [1, 1, 2, 32],
        createFn: () => new THREE.CylinderGeometry(1, 1, 2, 32),
      },
      cone: {
        type: 'cone',
        params: [1, 2, 32],
        createFn: () => new THREE.ConeGeometry(1, 2, 32),
      },
      torus: {
        type: 'torus',
        params: [1, 0.3, 16, 100],
        createFn: () => new THREE.TorusGeometry(1, 0.3, 16, 100),
      },
      icosahedron: {
        type: 'icosahedron',
        params: [1, 1],
        createFn: () => {
          const geo = new THREE.IcosahedronGeometry(1, 1);
          geo.computeVertexNormals();
          return geo;
        },
      },
    };
    return configs[type];
  }

  // Read raw pointers from WASM memory, copy into new JS-owned typed arrays,
  // free the WASM handle, return WasmMeshData.
  private async readMeshFromHandleAndFree(
    handle: number,
  ): Promise<WasmMeshData> {
    const memBuffer = this.wasmLoaderService.getMemoryBuffer();
    if (!memBuffer) {
      return await this.wasmLoaderService.createMeshCopyFromHandle(handle);
    }

    // positions
    const posPtr = this.wasmLoaderService.positionsPtr(handle);
    const posLen = this.wasmLoaderService.positionsLen(handle);
    if (!posPtr || !posLen) {
      await this.wasmLoaderService.freeMesh(handle);
      throw new Error('WASM: invalid positions pointer/length');
    }
    const positionsView = new Float32Array(memBuffer, posPtr, posLen);
    const positions = new Float32Array(posLen);
    positions.set(positionsView);

    // indices
    const idxPtr = this.wasmLoaderService.indicesPtr(handle);
    const idxLen = this.wasmLoaderService.indicesLen(handle);
    if (!idxPtr || !idxLen) {
      await this.wasmLoaderService.freeMesh(handle);
      throw new Error('WASM: invalid indices pointer/length');
    }
    const indicesView = new Uint32Array(memBuffer, idxPtr, idxLen);
    const indices = new Uint32Array(idxLen);
    indices.set(indicesView);

    // normals
    let normals: Float32Array | undefined;
    const nPtr = this.wasmLoaderService.normalsPtr(handle);
    const nLen = this.wasmLoaderService.normalsLen(handle);
    if (nPtr && nLen) {
      const normalsView = new Float32Array(memBuffer, nPtr, nLen);
      normals = new Float32Array(nLen);
      normals.set(normalsView);
    }

    // free WASM handle
    await this.wasmLoaderService.freeMesh(handle);

    return { positions, indices, normals };
  }

  private createGeometryFromWasm(wasmData: WasmMeshData): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();

    // Set positions
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(wasmData.positions, 3),
    );

    // Set indices
    geometry.setIndex(new THREE.BufferAttribute(wasmData.indices, 1));

    // Set normals if available
    if (wasmData.normals && wasmData.normals.length > 0) {
      geometry.setAttribute(
        'normal',
        new THREE.BufferAttribute(wasmData.normals, 3),
      );
    } else {
      geometry.computeVertexNormals();
    }

    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();

    return geometry;
  }

  private async createOrGetGeometry(
    type: string,
  ): Promise<THREE.BufferGeometry> {
    const config = this.getGeometryConfig(type);
    if (!config) {
      throw new Error(`Unknown geometry type: ${type}`);
    }

    if (this.wasmInitialized && config.wasmFn) {
      try {
        console.log(`Creating ${type} geometry via WASM...`);
        const wasmData = await config.wasmFn();
        const geometry = this.createGeometryFromWasm(wasmData);
        console.log(`Successfully created ${type} via WASM`);
        return geometry;
      } catch (error) {
        console.warn(
          `WASM creation failed for ${type}, falling back to Three.js:`,
          error,
        );
        // fallthrough to Three.js
      }
    }

    console.log(`Creating ${type} geometry via Three.js...`);
    const geometry = config.createFn();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  }

  public applyGroupMaterial(
    group: THREE.Object3D,
    groupName: string,
    materialName: string = 'M_Default',
  ): void {
    const geomPath = `/geo/${groupName}/*`;
    const assignName = `${groupName}`;

    this.materialXShaderService.setAssignMaterial(
      assignName,
      geomPath,
      materialName,
    );
    const elem = this.materialXShaderService.getMaterialElement(assignName);
    const rawShaderMaterial =
      this.materialXShaderService.generateShaderMaterial(elem);

    if (group) {
      group.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          if (child.material && child.material !== rawShaderMaterial) {
            if (Array.isArray(child.material)) {
              child.material.forEach((mat) => mat.dispose());
            } else {
              child.material.dispose();
            }
          }

          child.material = rawShaderMaterial.clone();
          child.material.needsUpdate = true;

          if (child.geometry) {
            child.geometry.computeBoundingBox();
            child.geometry.computeBoundingSphere();
          }
        }
      });
    }
  }

  public generateGroupMaterial(
    groupName: string,
    materialName: string = 'M_Default',
  ): THREE.Material {
    const geomPath = `/geo/${groupName}/*`;
    const assignName = `${groupName}`;

    this.materialXShaderService.setAssignMaterial(
      assignName,
      geomPath,
      materialName,
    );
    const elem = this.materialXShaderService.getMaterialElement(assignName);
    return this.materialXShaderService.generateShaderMaterial(elem);
  }

  private async createMesh(
    geometryType: string,
    name: string,
    customMaterial?: THREE.Material,
  ): Promise<THREE.Mesh> {
    const geometry = await this.createOrGetGeometry(geometryType);
    const material = customMaterial || this.createBasicMaterial();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `${name}_${++this.meshCounter}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData['isUserAsset'] = true;
    mesh.userData['geometryType'] = geometryType; // Store for topology overlay
    mesh.position.set(0, 0, 0);
    this.applyGroupMaterial(mesh, name);
    return mesh;
  }

  private addObjectToScene(object: THREE.Object3D): void {
    this.sceneCoreService.scene.add(object);
    this.sceneHelpersService.updateGridForNewModel(object);
    this.viewportShadingService.applyModeToObjects([object]);
    this.sceneCoreService.render();
    this.updateSceneTree();
  }

  private updateSceneTree(): void {
    this.sceneOutlinerService.resetGlobalStateTracking();
    this.sceneOutlinerService.buildSceneTree(this.sceneCoreService.scene);
  }

  private selectObjectAfterCreation(mesh: THREE.Mesh): void {
    this.objectSelectionService.clearSelection();
    requestAnimationFrame(() => {
      this.objectSelectionService.selectObject(mesh);
    });
  }

  private disposeGeometryCache(): void {
    this.geometryCache.forEach((geometry) => {
      this.disposeGeometry(geometry);
    });
    this.geometryCache.clear();
  }

  public async addCube(): Promise<void> {
    const mesh = await this.createMesh('box', 'Cube');
    this.addObjectToScene(mesh);
    this.selectObjectAfterCreation(mesh);
  }

  public async addSphere(): Promise<void> {
    const mesh = await this.createMesh('sphere', 'Sphere');
    this.addObjectToScene(mesh);
    this.selectObjectAfterCreation(mesh);
  }

  public async addPlane(): Promise<void> {
    const mesh = await this.createMesh('plane', 'Plane');
    this.addObjectToScene(mesh);
    this.selectObjectAfterCreation(mesh);
  }

  public async addCylinder(): Promise<void> {
    const mesh = await this.createMesh('cylinder', 'Cylinder');
    this.addObjectToScene(mesh);
    this.selectObjectAfterCreation(mesh);
  }

  public async addCone(): Promise<void> {
    const mesh = await this.createMesh('cone', 'Cone');
    this.addObjectToScene(mesh);
    this.selectObjectAfterCreation(mesh);
  }

  public async addTorus(): Promise<void> {
    const mesh = await this.createMesh('torus', 'Torus');
    this.addObjectToScene(mesh);
    this.selectObjectAfterCreation(mesh);
  }

  public async addIcosphere(): Promise<void> {
    const mesh = await this.createMesh('icosahedron', 'Icosphere');
    this.addObjectToScene(mesh);
    this.selectObjectAfterCreation(mesh);
  }

  /**
   * Get WASM initialization status
   */
  public isWasmInitialized(): boolean {
    return this.wasmInitialized;
  }

  public override ngOnDestroy(): void {
    super.ngOnDestroy();
    this.disposeGeometryCache();
  }
}
