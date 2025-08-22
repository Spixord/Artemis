import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { BaseThreeService } from './base-three.service';
import { ResourcePool, ResourcePoolService } from './resource-pool.service';
import { SceneCoreService } from './scene-core.service';
import { SceneHelpersService } from './scene-helpers.service';
import { SceneOutlinerService } from './scene-outliner.service';
import { ObjectSelectionService } from './object-selection.service';
import { ViewportShadingService } from './viewport-shading.service';

interface GeometryConfig {
  type: string;
  params: any[];
  createFn: () => THREE.BufferGeometry;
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
  private readonly resourcePoolService = inject(ResourcePoolService);

  private meshCounter = 0;
  private materialPool!: ResourcePool<THREE.MeshStandardMaterial>;
  private readonly geometryCache = new Map<string, THREE.BufferGeometry>();

  constructor() {
    super();
    this.initializePools();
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

  private initializePools(): void {
    this.materialPool = this.resourcePoolService.createPool(
      'standardMaterials',
      () => this.createStandardMaterial(),
      20,
      (material) => this.resetMaterial(material),
      (material) => this.disposeMaterial(material),
    );

    this.addDisposable(() => {
      this.resourcePoolService.disposePool('standardMaterials');
      this.disposeGeometryCache();
    });
  }

  private createStandardMaterial(): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({
      color: new THREE.Color(0.8, 0.8, 0.8),
      roughness: 0.5,
      metalness: 0.1,
    });
  }

  private resetMaterial(material: THREE.MeshStandardMaterial): void {
    material.color.setHex(0xcccccc);
    material.roughness = 0.5;
    material.metalness = 0.1;
    material.transparent = false;
    material.opacity = 1.0;
    material.visible = true;
    material.needsUpdate = true;
  }

  private createBasicMaterial(color?: THREE.Color): THREE.MeshStandardMaterial {
    const material = this.materialPool.acquire();

    this.resetMaterial(material);
    if (color) {
      material.color.copy(color);
    }
    material.needsUpdate = true;

    return material;
  }

  private getGeometryConfig(type: string): GeometryConfig | undefined {
    const configs: Record<string, GeometryConfig> = {
      box: {
        type: 'box',
        params: [2, 2, 2],
        createFn: () => new THREE.BoxGeometry(2, 2, 2),
      },
      sphere: {
        type: 'sphere',
        params: [1, 32, 16],
        createFn: () => new THREE.SphereGeometry(1, 32, 16),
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

  private createOrGetGeometry(type: string): THREE.BufferGeometry {
    const config = this.getGeometryConfig(type);
    if (!config) {
      throw new Error(`Unknown geometry type: ${type}`);
    }

    const geometry = config.createFn();

    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();

    return geometry;
  }

  private createMesh(
    geometryType: string,
    name: string,
    customMaterial?: THREE.Material,
  ): THREE.Mesh {
    const geometry = this.createOrGetGeometry(geometryType);
    const material = customMaterial || this.createBasicMaterial();
    const mesh = new THREE.Mesh(geometry, material);

    mesh.name = `${name}_${++this.meshCounter}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    (mesh as any).isUserModel = true;
    mesh.position.set(0, 0, 0);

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

  public addCube(): void {
    const mesh = this.createMesh('box', 'Cube');
    this.addObjectToScene(mesh);
    this.selectObjectAfterCreation(mesh);
  }

  public addSphere(): void {
    const mesh = this.createMesh('sphere', 'Sphere');
    this.addObjectToScene(mesh);
    this.selectObjectAfterCreation(mesh);
  }

  public addPlane(): void {
    const mesh = this.createMesh('plane', 'Plane');
    this.addObjectToScene(mesh);
    this.selectObjectAfterCreation(mesh);
  }

  public addCylinder(): void {
    const mesh = this.createMesh('cylinder', 'Cylinder');
    this.addObjectToScene(mesh);
    this.selectObjectAfterCreation(mesh);
  }

  public addCone(): void {
    const mesh = this.createMesh('cone', 'Cone');
    this.addObjectToScene(mesh);
    this.selectObjectAfterCreation(mesh);
  }

  public addTorus(): void {
    const mesh = this.createMesh('torus', 'Torus');
    this.addObjectToScene(mesh);
    this.selectObjectAfterCreation(mesh);
  }

  public addIcosphere(): void {
    const mesh = this.createMesh('icosahedron', 'Icosphere');
    this.addObjectToScene(mesh);
    this.selectObjectAfterCreation(mesh);
  }

  public addCustomMesh(
    geometry: THREE.BufferGeometry,
    name: string,
    material?: THREE.Material,
  ): THREE.Mesh {
    const meshMaterial = material || this.createBasicMaterial();
    const mesh = new THREE.Mesh(geometry, meshMaterial);
    mesh.name = `${name}_${++this.meshCounter}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    (mesh as any).isUserModel = true;
    mesh.position.set(0, 0, 0);

    this.addObjectToScene(mesh);
    this.selectObjectAfterCreation(mesh);
    return mesh;
  }

  public addMeshAtPosition(
    geometry: THREE.BufferGeometry,
    name: string,
    position: THREE.Vector3,
    material?: THREE.Material,
  ): THREE.Mesh {
    const meshMaterial = material || this.createBasicMaterial();
    const mesh = new THREE.Mesh(geometry, meshMaterial);
    mesh.name = `${name}_${++this.meshCounter}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    (mesh as any).isUserModel = true;
    mesh.position.copy(position);

    this.addObjectToScene(mesh);

    return mesh;
  }

  public releaseMaterial(material: THREE.MeshStandardMaterial): void {
    this.materialPool.release(material);
  }

  public getPoolStats(): { materialPool: number } {
    return {
      materialPool: this.materialPool.poolSize,
    };
  }

  public override ngOnDestroy(): void {
    super.ngOnDestroy();
  }
}
