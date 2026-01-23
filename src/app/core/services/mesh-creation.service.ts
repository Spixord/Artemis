import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { BaseThreeService } from '@services/core/base-three.service';
import { SceneCoreService } from '@services/scene/scene-core.service';
import { SceneHelpersService } from '@services/scene/scene-helpers.service';
import { SceneOutlinerService } from '@services/scene/scene-outliner.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { ViewportShadingService } from './viewport-shading.service';
import {
  WasmLoaderService,
  WasmMeshData,
} from '@core/domains/modeling/services/wasm-loader.service';
import {MaterialXShaderService} from "@core/domains/materialx/services/materialx-shader.service";

interface GeometryResult {
  geometry: THREE.BufferGeometry;
  wasmHandle?: number;
}

interface GeometryConfig {
  type: string;
  threeFn: () => THREE.BufferGeometry;
  wasmFn?: () => Promise<{ data: WasmMeshData; handle: number }>;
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

  private meshCounters = new Map<string, number>();
  private readonly geometryCache = new Map<string, THREE.BufferGeometry>();

  constructor() {
    super();
    this.setupObjectDeletionListener();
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
    const material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
    });
    material.userData['__viewport'] = true;
    material.needsUpdate = true;
    return material;
  }

  private getGeometryConfig(type: string): GeometryConfig | undefined {
    const configs: Record<string, GeometryConfig> = {
      box: {
        type: 'box',
        threeFn: () => new THREE.BoxGeometry(2, 2, 2),
        wasmFn: async () => {
          const handle = await this.wasmLoaderService.createCubeHandle(2);
          const data =
            await this.wasmLoaderService.readMeshDataFromHandle(handle);
          return { data, handle };
        },
      },
      sphere: {
        type: 'sphere',
        threeFn: () => new THREE.SphereGeometry(1, 32, 16),
        wasmFn: async () => {
          const handle = await this.wasmLoaderService.createSphereHandle(
            1,
            32,
            16,
          );
          const data =
            await this.wasmLoaderService.readMeshDataFromHandle(handle);
          return { data, handle };
        },
      },
      plane: {
        type: 'plane',
        threeFn: () => {
          const geo = new THREE.PlaneGeometry(2, 2);
          geo.rotateX(-Math.PI / 2);
          return geo;
        },
      },
      cylinder: {
        type: 'cylinder',
        threeFn: () => new THREE.CylinderGeometry(1, 1, 2, 32),
      },
      cone: {
        type: 'cone',
        threeFn: () => new THREE.ConeGeometry(1, 2, 32),
      },
      torus: {
        type: 'torus',
        threeFn: () => new THREE.TorusGeometry(1, 0.3, 16, 100),
      },
      icosahedron: {
        type: 'icosahedron',
        threeFn: () => {
          const geo = new THREE.IcosahedronGeometry(1, 1);
          geo.computeVertexNormals();
          return geo;
        },
      },
    };
    return configs[type];
  }

  private createGeometryFromWasm(wasmData: WasmMeshData): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();

    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(wasmData.positions, 3),
    );
    geometry.setIndex(new THREE.BufferAttribute(wasmData.indices, 1));

    if (wasmData.normals?.length) {
      geometry.setAttribute(
        'normal',
        new THREE.BufferAttribute(wasmData.normals, 3),
      );
    } else {
      geometry.computeVertexNormals();
    }

    // Add UV attribute
    if (wasmData.uvs?.length) {
      geometry.setAttribute('uv', new THREE.BufferAttribute(wasmData.uvs, 2));
    }

    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  }

  private async createOrGetGeometry(type: string): Promise<GeometryResult> {
    const config = this.getGeometryConfig(type);
    if (!config) throw new Error(`Unknown geometry type: ${type}`);

    // Try WASM first if available and initialized
    if (this.wasmLoaderService.isInitialized() && config.wasmFn) {
      try {
        const { data, handle } = await config.wasmFn();
        const geometry = this.createGeometryFromWasm(data);
        return { geometry, wasmHandle: handle };
      } catch (error) {
        console.warn(
          `WASM creation failed for ${type}, falling back to Three.js:`,
          error,
        );
      }
    }

    // Fallback to Three.js
    const geometry = config.threeFn();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return { geometry };
  }

  public applyGroupMaterial(
    group: THREE.Object3D,
    groupName: string,
    materialName = 'M_Default',
  ): void {
    const geomPath = `/geo/${groupName}/*`;
    const assignName = `${groupName}`;

    this.materialXShaderService.setAssignMaterial(
      assignName,
      geomPath,
      materialName,
    );
    const elem =
      this.materialXShaderService.getMaterialElementByAssignName(assignName);
    const rawShaderMaterial =
      this.materialXShaderService.generateShaderMaterial(elem);

    group.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        if (child.material && child.material !== rawShaderMaterial) {
          if (Array.isArray(child.material)) {
            child.material.forEach((mat) => mat.dispose());
          } else {
            child.material.dispose();
          }
        }
        child.material = rawShaderMaterial?.clone();
        child.material.needsUpdate = true;

        if (child.geometry) {
          child.geometry.computeBoundingBox();
          child.geometry.computeBoundingSphere();
        }
      }
    });
  }

  public generateGroupMaterial(
    groupName: string,
    materialName = 'M_Default',
  ): THREE.Material | null {
    const geomPath = `/geo/${groupName}/*`;
    const assignName = `${groupName}`;
    this.materialXShaderService.setAssignMaterial(
      assignName,
      geomPath,
      materialName,
    );
    const elem =
      this.materialXShaderService.getMaterialElementByAssignName(assignName);
    return this.materialXShaderService.generateShaderMaterial(elem);
  }

  private getNextName(baseName: string): string {
    const count = this.meshCounters.get(baseName) ?? 0;
    this.meshCounters.set(baseName, count + 1);

    return count === 0 ? baseName : `${baseName}_${count}`;
  }

  private async createMesh(
    geometryType: string,
    name: string,
    customMaterial?: THREE.Material,
  ): Promise<THREE.Mesh> {
    const { geometry, wasmHandle } =
      await this.createOrGetGeometry(geometryType);
    const material = customMaterial || this.createBasicMaterial();
    const mesh = new THREE.Mesh(geometry, material);

    mesh.name = this.getNextName(name);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData['isUserAsset'] = true;
    mesh.userData['geometryType'] = geometryType;

    if (wasmHandle !== undefined) {
      mesh.userData['wasmHandle'] = wasmHandle;
    }

    // mesh.position.set(0, 0, 0);
    this.applyGroupMaterial(mesh, name);
    return mesh;
  }

  public async freeWasmHandleForObject(obj: THREE.Object3D): Promise<void> {
    const handle = obj.userData['wasmHandle'];
    if (typeof handle === 'number') {
      await this.wasmLoaderService.freeMesh(handle);
      delete obj.userData['wasmHandle'];
    }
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

  private async createAndAdd(type: string, name: string): Promise<void> {
    const mesh = await this.createMesh(type, name);
    // const jsonStr = JSON.stringify(mesh, null, 2);
    // const blob = new Blob([jsonStr], { type: 'application/json' });
    // const url = URL.createObjectURL(blob);
    // const a = document.createElement('a');
    // a.href = url;
    // a.download = 'scene-raw.json';
    // a.click();
    // URL.revokeObjectURL(url);
    // mesh.material = new THREE.ShaderMaterial({
    //   uniforms: {},
    //   vertexShader: `
    //   varying vec2 vUv;
    //   void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }
    // `,
    //   fragmentShader: `
    //   varying vec2 vUv;
    //   void main(){
    //     // display U and V separately so tiny ranges are obvious
    //     gl_FragColor = vec4(fract(vUv.x*8.0), fract(vUv.y*8.0), 0.0, 1.0);
    //   }
    // `,
    //   side: THREE.DoubleSide,
    // });
    // mesh.material.needsUpdate = true;
    this.addObjectToScene(mesh);
    this.selectObjectAfterCreation(mesh);
  }

  public async addCube(): Promise<void> {
    await this.createAndAdd('box', 'Cube');
  }

  public async addSphere(): Promise<void> {
    await this.createAndAdd('sphere', 'Sphere');
  }

  public async addPlane(): Promise<void> {
    await this.createAndAdd('plane', 'Plane');
  }

  public async addCylinder(): Promise<void> {
    await this.createAndAdd('cylinder', 'Cylinder');
  }

  public async addCone(): Promise<void> {
    await this.createAndAdd('cone', 'Cone');
  }

  public async addTorus(): Promise<void> {
    await this.createAndAdd('torus', 'Torus');
  }

  public async addIcosphere(): Promise<void> {
    await this.createAndAdd('icosahedron', 'Icosphere');
  }

  public isWasmInitialized(): boolean {
    return this.wasmLoaderService.isInitialized();
  }
}
