import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { ColladaLoader } from 'three/examples/jsm/loaders/ColladaLoader.js';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BehaviorSubject, takeUntil } from 'rxjs';
import { SceneCoreService } from '@services/scene/scene-core.service';
import { SceneHelpersService } from '@services/scene/scene-helpers.service';
import { SceneOutlinerService } from '@services/scene/scene-outliner.service';
import { ViewportShadingService } from '@services/viewport-shading.service';
import { BaseThreeService } from '@services/core/base-three.service';
import { MeshCreationService } from '@services/mesh-creation.service';
import { SceneSaveService } from '@services/scene/scene-save.service';

export interface SavedObject {
  id?: number;
  name: string;
  fileContent: string;
  fileType: string;
  dateAdded: number;
  position?: { x: number; y: number; z: number };
  rotation?: { x: number; y: number; z: number };
  scale?: { x: number; y: number; z: number };
}

export enum SupportedFormats {
  OBJ = 'obj',
  GLTF = 'gltf',
  GLB = 'glb',
  FBX = 'fbx',
  DAE = 'dae',
}

interface LoaderCache {
  obj: OBJLoader;
  gltf: GLTFLoader;
  fbx: FBXLoader;
  dae: ColladaLoader;
}

interface LoadingTask {
  id: string;
  fileName: string;
  fileType: string;
  promise: Promise<THREE.Object3D[] | void>;
  abortController: AbortController;
}

@Injectable({
  providedIn: 'root',
})
export class ModelStorageService extends BaseThreeService {
  private loadingTasksSubject = new BehaviorSubject<LoadingTask[]>([]);
  public loadingTasks$ = this.loadingTasksSubject.asObservable();

  private readonly sceneCoreService = inject(SceneCoreService);
  private readonly sceneHelpersService = inject(SceneHelpersService);
  private readonly sceneOutlinerService = inject(SceneOutlinerService);
  private readonly viewportShadingService = inject(ViewportShadingService);
  private readonly meshCreationService = inject(MeshCreationService);

  private loaderCache!: LoaderCache;
  private loadingTasks = new Map<string, LoadingTask>();

  private outlinerUpdateSubject = this.createThrottledSubject<void>(100);
  private shadingApplySubject =
    this.createDebouncedSubject<THREE.Object3D[]>(50);
  private readonly sceneSaveService = inject(SceneSaveService);

  private readonly SUPPORTED_EXTENSIONS = [
    '.obj',
    '.gltf',
    '.glb',
    '.fbx',
    '.dae',
  ];

  constructor() {
    super();
    this.initializeLoaderCache();
    this.initializeCleanupListeners();
    this.initializeRxJSOperations();
  }

  private initializeLoaderCache(): void {
    this.loaderCache = {
      obj: new OBJLoader(),
      gltf: new GLTFLoader(),
      fbx: new FBXLoader(),
      dae: new ColladaLoader(),
    };
  }

  private initializeCleanupListeners(): void {
    this.loadingTasks$.pipe(takeUntil(this.destroy$)).subscribe((tasks) => {
      tasks.forEach((task) => {
        task.promise.finally(() => {
          this.loadingTasks.delete(task.id);
          this.updateLoadingTasksSubject();
        });
      });
    });
  }

  private initializeRxJSOperations(): void {
    this.outlinerUpdateSubject.pipe(takeUntil(this.destroy$)).subscribe(() => {
      this.sceneOutlinerService.buildSceneTree(this.sceneCoreService.scene);
    });

    this.shadingApplySubject
      .pipe(takeUntil(this.destroy$))
      .subscribe((objects) => {
        this.viewportShadingService.applyModeToObjects(objects);
      });
  }

  private getFileExtension(filename: string): string {
    return filename.toLowerCase().split('.').pop() || '';
  }

  public isSupportedFormat(filename: string): boolean {
    const extension = '.' + this.getFileExtension(filename);
    return this.SUPPORTED_EXTENSIONS.includes(extension);
  }

  public getSupportedFormats(): string[] {
    return this.SUPPORTED_EXTENSIONS;
  }

  public async handleFileUpload(file: File): Promise<void> {
    if (!this.isSupportedFormat(file.name)) {
      throw new Error(
        `Unsupported file format. Supported formats: ${this.SUPPORTED_EXTENSIONS.join(', ')}`,
      );
    }

    const taskId = `${file.name}-${Date.now()}`;
    const abortController = new AbortController();

    const loadingTask: LoadingTask = {
      id: taskId,
      fileName: file.name,
      fileType: this.getFileExtension(file.name),
      promise: this.processFileUpload(file, abortController.signal),
      abortController,
    };

    this.loadingTasks.set(taskId, loadingTask);
    this.updateLoadingTasksSubject();

    try {
      await loadingTask.promise;
    } catch (error: any) {
      if (error.name !== 'AbortError') {
        console.error('Error loading model:', error);
        throw error;
      }
    } finally {
      this.loadingTasks.delete(taskId);
      this.updateLoadingTasksSubject();
    }
  }

  private updateLoadingTasksSubject(): void {
    this.loadingTasksSubject.next(Array.from(this.loadingTasks.values()));
  }

  public cancelLoading(taskId: string): void {
    const task = this.loadingTasks.get(taskId);
    if (task) {
      task.abortController.abort();
      this.loadingTasks.delete(taskId);
      this.updateLoadingTasksSubject();
    }
  }

  public cancelAllLoading(): void {
    this.loadingTasks.forEach((task) => task.abortController.abort());
    this.loadingTasks.clear();
    this.updateLoadingTasksSubject();
  }

  private async processFileUpload(
    file: File,
    signal: AbortSignal,
  ): Promise<void> {
    const fileType = this.getFileExtension(file.name) as SupportedFormats;
    const isBinaryFormat = [
      SupportedFormats.GLB,
      SupportedFormats.FBX,
    ].includes(fileType);

    return new Promise(async (resolve, reject) => {
      if (signal.aborted) {
        reject(new DOMException('Operation aborted', 'AbortError'));
        return;
      }

      const reader = new FileReader();

      const cleanup = () => {
        signal.removeEventListener('abort', handleAbort);
      };

      const handleAbort = () => {
        reader.abort();
        cleanup();
        reject(new DOMException('Operation aborted', 'AbortError'));
      };

      signal.addEventListener('abort', handleAbort);

      reader.onload = async (e) => {
        cleanup();
        const content = e.target?.result;
        if (!content) {
          reject(new Error('Failed to read file content'));
          return;
        }

        try {
          const objects = await this.loadModelIntoScene(
            content,
            file.name,
            fileType,
            signal,
          );

          const sceneId = this.sceneCoreService.scene.userData['sceneId'];
          if (sceneId) {
            await this.sceneSaveService.saveSceneAsWorkingSnapshot({
              scene: this.sceneCoreService.scene,
              sceneId,
              message: `Imported ${file.name}`,
            });
          } else {
            console.warn(
              'No sceneId found - skipping working snapshot creation',
            );
          }

          resolve();
        } catch (error) {
          reject(error);
        }
      };

      reader.onerror = () => {
        cleanup();
        reject(new Error('Error reading file'));
      };

      reader.onabort = () => {
        cleanup();
        reject(new DOMException('Operation aborted', 'AbortError'));
      };

      if (isBinaryFormat) {
        reader.readAsArrayBuffer(file);
      } else {
        reader.readAsText(file);
      }
    });
  }

  private async loadModelIntoScene(
    content: string | ArrayBuffer,
    fileName: string,
    fileType: string,
    signal?: AbortSignal,
  ): Promise<THREE.Object3D[]> {
    const scene = this.sceneCoreService.scene;
    const individualObjects: THREE.Object3D[] = [];

    try {
      if (signal?.aborted) {
        throw new DOMException('Operation aborted', 'AbortError');
      }

      let loadedObject: THREE.Object3D | THREE.Group;

      switch (fileType) {
        case SupportedFormats.OBJ:
          loadedObject = await this.loadOBJ(content as string);
          break;
        case SupportedFormats.GLTF:
          loadedObject = await this.loadGLTF(content as string, fileName);
          break;
        case SupportedFormats.GLB:
          loadedObject = await this.loadGLB(content as ArrayBuffer);
          break;
        case SupportedFormats.FBX:
          loadedObject = await this.loadFBX(content as ArrayBuffer);
          break;
        case SupportedFormats.DAE:
          loadedObject = await this.loadCollada(content as string);
          break;
        default:
          throw new Error(`Unsupported file format: ${fileType}`);
      }

      if (signal?.aborted) {
        this.disposeObject3D(loadedObject);
        throw new DOMException('Operation aborted', 'AbortError');
      }

      this.processLoadedObject(loadedObject, fileName, individualObjects);
      this.positionAndAddToScene(individualObjects, scene);

      this.shadingApplySubject.next(individualObjects);

      this.updateHelpersForNewModels(individualObjects);

      this.outlinerUpdateSubject.next();

      return individualObjects;
    } catch (error: any) {
      if (error.name !== 'AbortError') {
        console.error(`Error loading ${fileType.toUpperCase()} file:`, error);
      }
      individualObjects.forEach((obj) => this.disposeObject3D(obj));
      throw error;
    }
  }

  private updateHelpersForNewModels(objects: THREE.Object3D[]): void {
    const boundingBox = new THREE.Box3();
    objects.forEach((obj) => boundingBox.expandByObject(obj));

    if (!boundingBox.isEmpty()) {
      this.sceneHelpersService.updateGridForNewModel(objects[0]);
    }
  }

  private async loadOBJ(content: string): Promise<THREE.Group> {
    try {
      const loadedObject = this.loaderCache.obj.parse(content);

      // Process each mesh in the loaded object
      loadedObject.traverse((child: any) => {
        if (child.isMesh) {
          let geometry = child.geometry;

          console.log(
            'Original geometry attributes:',
            Object.keys(geometry.attributes),
          );

          // Compute vertex normals if they don't exist
          if (!geometry.attributes.normal) {
            console.log('Computing vertex normals...');
            geometry.computeVertexNormals();
          }

          // Ensure UV coordinates exist
          if (!geometry.attributes.uv) {
            console.warn('OBJ missing UV coordinates, generating box UVs');
            this.generateBoxUVMapping(geometry);
          }

          // Convert to indexed geometry if it isn't already
          if (!geometry.index) {
            console.log('Converting to indexed geometry...');
            geometry = BufferGeometryUtils.mergeVertices(geometry);
          }

          this.computeOrCreateTangents(geometry);

          child.geometry = geometry;

          console.log(
            'Final geometry attributes:',
            Object.keys(geometry.attributes),
          );
        }
      });

      return loadedObject;
    } catch (error: any) {
      throw new Error(`Failed to load OBJ: ${error.message}`);
    }
  }

  private generateBoxUVMapping(geometry: THREE.BufferGeometry): void {
    const positionAttribute = geometry.attributes['position'];
    const uvs = [];

    for (let i = 0; i < positionAttribute.count; i++) {
      const x = positionAttribute.getX(i);
      const y = positionAttribute.getY(i);
      const z = positionAttribute.getZ(i);

      let u, v;
      if (Math.abs(x) > Math.abs(y) && Math.abs(x) > Math.abs(z)) {
        // X face
        u = (z + 1) / 2;
        v = (y + 1) / 2;
      } else if (Math.abs(y) > Math.abs(z)) {
        // Y face
        u = (x + 1) / 2;
        v = (z + 1) / 2;
      } else {
        // Z face
        u = (x + 1) / 2;
        v = (y + 1) / 2;
      }

      uvs.push(u, v);
    }

    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  }

  private computeOrCreateTangents(geometry: THREE.BufferGeometry): void {
    // Only compute tangents if we have all required attributes
    const hasRequiredAttributes =
      geometry.attributes['position'] &&
      geometry.attributes['normal'] &&
      geometry.attributes['uv'] &&
      geometry.index;

    if (hasRequiredAttributes && !geometry.attributes['tangent']) {
      try {
        console.log('Computing tangents...');
        geometry.computeTangents();
      } catch (error) {
        console.warn('Failed to compute tangents:', error);
        this.createDefaultTangents(geometry);
      }
    } else if (!hasRequiredAttributes) {
      console.warn(
        'Missing required attributes for tangent computation, using default tangents',
      );
      this.createDefaultTangents(geometry);
    }
  }

  private createDefaultTangents(geometry: THREE.BufferGeometry): void {
    const tangents = [];
    const count = geometry.attributes['position'].count;
    for (let i = 0; i < count; i++) {
      tangents.push(1, 0, 0, 1); // Default tangent vector
    }
    geometry.setAttribute(
      'tangent',
      new THREE.Float32BufferAttribute(tangents, 4),
    );
  }

  // generic method for other loaders
  // private processGeometryAttributes(object: THREE.Object3D): void {
  //   object.traverse((child: any) => {
  //     if (child.isMesh) {
  //       let geometry = child.geometry;
  //
  //       // Compute vertex normals if they don't exist
  //       if (!geometry.attributes.normal) {
  //         geometry.computeVertexNormals();
  //       }
  //
  //       // Ensure UV coordinates exist
  //       if (!geometry.attributes.uv) {
  //         this.generateBoxUVMapping(geometry);
  //       }
  //
  //       // Convert to indexed geometry if it isn't already
  //       if (!geometry.index) {
  //         geometry = BufferGeometryUtils.mergeVertices(geometry);
  //       }
  //
  //       // Compute tangents for normal mapping
  //       this.computeOrCreateTangents(geometry);
  //
  //       // Update the child's geometry
  //       child.geometry = geometry;
  //     }
  //   });
  // }

  private async loadGLTF(
    content: string,
    fileName: string,
  ): Promise<THREE.Group> {
    return new Promise((resolve, reject) => {
      try {
        this.loaderCache.gltf.parse(
          content,
          '',
          (gltf) => {
            if (!gltf.scene) {
              reject(new Error('Invalid GLTF: Missing scene'));
              return;
            }
            resolve(gltf.scene);
          },
          (error) =>
            reject(new Error(`Failed to load GLTF: ${error.message || error}`)),
        );
      } catch (error: any) {
        reject(new Error(`Failed to parse GLTF: ${error.message}`));
      }
    });
  }

  private async loadGLB(content: ArrayBuffer): Promise<THREE.Group> {
    return new Promise((resolve, reject) => {
      try {
        this.loaderCache.gltf.parse(
          content,
          '',
          (gltf) => {
            if (!gltf.scene) {
              reject(new Error('Invalid GLB: Missing scene'));
              return;
            }
            resolve(gltf.scene);
          },
          (error) =>
            reject(new Error(`Failed to load GLB: ${error.message || error}`)),
        );
      } catch (error: any) {
        reject(new Error(`Failed to parse GLB: ${error.message}`));
      }
    });
  }

  private async loadFBX(content: ArrayBuffer): Promise<THREE.Group> {
    try {
      const result = this.loaderCache.fbx.parse(content, '');
      if (!result) {
        throw new Error('Failed to parse FBX file');
      }
      return result;
    } catch (error: any) {
      throw new Error(`Failed to load FBX: ${error.message}`);
    }
  }

  private async loadCollada(content: string): Promise<THREE.Group> {
    return new Promise((resolve, reject) => {
      try {
        const collada = this.loaderCache.dae.parse(content, '');
        if (!collada.scene) {
          reject(new Error('Invalid Collada: Missing scene'));
          return;
        }

        const group = new THREE.Group();
        while (collada.scene.children.length > 0) {
          group.add(collada.scene.children[0]);
        }
        resolve(group);
      } catch (error: any) {
        reject(new Error(`Failed to load Collada: ${error.message}`));
      }
    });
  }

  private processLoadedObject(
    loadedObject: THREE.Object3D,
    fileName: string,
    individualObjects: THREE.Object3D[],
  ): void {
    const baseName = fileName.replace(/\.[^/.]+$/, ''); // Remove extension
    const modelGroup = new THREE.Group();
    modelGroup.name = baseName;
    modelGroup.userData['isUserAsset'] = true;

    if (
      loadedObject instanceof THREE.Group ||
      loadedObject.children.length > 0
    ) {
      while (loadedObject.children.length > 0) {
        const child = loadedObject.children[0];
        modelGroup.add(child);
      }
    } else {
      modelGroup.add(loadedObject);
    }

    // Mark all children as user assets and ensure proper mesh setup
    modelGroup.traverse((child) => {
      child.userData['isUserAsset'] = true;

      if (child instanceof THREE.Mesh) {
        child.userData['isUserAsset'] = true;

        // Enable shadows
        child.castShadow = true;
        child.receiveShadow = true;

        // Ensure geometry is properly computed
        if (child.geometry) {
          child.geometry.computeBoundingBox();
          child.geometry.computeBoundingSphere();
          if (!child.geometry.attributes.normal) {
            child.geometry.computeVertexNormals();
          }
        }

        // Dispose existing materials before applying new ones
        if (child.material) {
          if (Array.isArray(child.material)) {
            child.material.forEach((mat) => mat.dispose());
          } else {
            child.material.dispose();
          }
        }
      }
    });

    // Apply MaterialX material
    this.meshCreationService.applyGroupMaterial(modelGroup, baseName);

    individualObjects.push(modelGroup);
  }

  private positionAndAddToScene(
    objects: THREE.Object3D[],
    scene: THREE.Scene,
  ): void {
    if (objects.length === 0) return;

    objects.forEach((obj) => {
      scene.add(obj);
    });

    const boundingBox = new THREE.Box3();
    objects.forEach((obj) => boundingBox.expandByObject(obj));
  }

  public clearScene(): void {
    const scene = this.sceneCoreService.scene;
    const objectsToRemove: THREE.Object3D[] = [];

    scene.traverse((object) => {
      if (object.userData['isUserAsset'] === true) {
        objectsToRemove.push(object);
      }
    });

    objectsToRemove.forEach((obj) => {
      scene.remove(obj);
      this.disposeObject3D(obj);
    });

    this.outlinerUpdateSubject.next();
  }

  public getLoadingProgress(): { active: number; total: number } {
    const tasks = Array.from(this.loadingTasks.values());
    return {
      active: tasks.length,
      total: tasks.length,
    };
  }

  public override ngOnDestroy(): void {
    this.cancelAllLoading();

    Object.values(this.loaderCache).forEach((loader) => {
      if (loader && typeof (loader as any).dispose === 'function') {
        (loader as any).dispose();
      }
    });

    super.ngOnDestroy();
  }
}
