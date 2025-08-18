import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { ColladaLoader } from 'three/examples/jsm/loaders/ColladaLoader.js';
import { BehaviorSubject, takeUntil } from 'rxjs';
import { SceneCoreService } from './scene-core.service';
import { SceneHelpersService } from './scene-helpers.service';
import { SceneOutlinerService } from './scene-outliner.service';
import { ViewportShadingService } from '@services/viewport-shading.service';
import { BaseThreeService } from './base-three.service';
import { ResourcePoolService } from './resource-pool.service';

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
  PLY = 'ply',
  STL = 'stl',
  DAE = 'dae',
}

interface LoaderCache {
  obj: OBJLoader;
  gltf: GLTFLoader;
  fbx: FBXLoader;
  ply: PLYLoader;
  stl: STLLoader;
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
  private modelsSubject = new BehaviorSubject<SavedObject[]>([]);

  private modelsLoadedSubject = new BehaviorSubject<boolean>(false);

  private loadingTasksSubject = new BehaviorSubject<LoadingTask[]>([]);
  public loadingTasks$ = this.loadingTasksSubject.asObservable();

  private readonly sceneCoreService = inject(SceneCoreService);
  private readonly sceneHelpersService = inject(SceneHelpersService);
  private readonly sceneOutlinerService = inject(SceneOutlinerService);
  private readonly viewportShadingService = inject(ViewportShadingService);
  private readonly resourcePoolService = inject(ResourcePoolService);

  private loaderCache!: LoaderCache;
  private loadingTasks = new Map<string, LoadingTask>();

  private outlinerUpdateSubject = this.createThrottledSubject<void>(100);
  private shadingApplySubject =
    this.createDebouncedSubject<THREE.Object3D[]>(50);

  private readonly SUPPORTED_EXTENSIONS = [
    '.obj',
    '.gltf',
    '.glb',
    '.fbx',
    '.ply',
    '.stl',
    '.dae',
  ];

  // Default material pool
  private defaultMaterialPool = this.resourcePoolService.createPool(
    'defaultMaterials',
    () =>
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        metalness: 0.0,
        roughness: 0.5,
        transparent: false,
        opacity: 1.0,
        emissive: 0x000000,
        emissiveIntensity: 0,
        flatShading: false,
      }),
    10,
    (material) => {
      // Reset material properties
      material.color.setHex(0xffffff);
      material.metalness = 0.0;
      material.roughness = 0.5;
      material.transparent = false;
      material.opacity = 1.0;
      material.emissive.setHex(0x000000);
      material.emissiveIntensity = 0;
      material.flatShading = false;
    },
    (material) => this.disposeMaterial(material),
  );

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
      ply: new PLYLoader(),
      stl: new STLLoader(),
      dae: new ColladaLoader(),
    };
  }

  private initializeCleanupListeners(): void {
    // Clean up completed loading tasks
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
    // Set up throttled outliner updates
    this.outlinerUpdateSubject.pipe(takeUntil(this.destroy$)).subscribe(() => {
      this.sceneOutlinerService.buildSceneTree(this.sceneCoreService.scene);
    });

    // Set up debounced shading application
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
      SupportedFormats.PLY,
      SupportedFormats.STL,
    ].includes(fileType);

    return new Promise((resolve, reject) => {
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
          await this.loadModelIntoScene(content, file.name, fileType, signal);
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
        case SupportedFormats.PLY:
          loadedObject = await this.loadPLY(content as ArrayBuffer);
          break;
        case SupportedFormats.STL:
          loadedObject = await this.loadSTL(content as ArrayBuffer);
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
      return this.loaderCache.obj.parse(content);
    } catch (error: any) {
      throw new Error(`Failed to load OBJ: ${error.message}`);
    }
  }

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
            // Validate GLTF structure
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

  private async loadPLY(content: ArrayBuffer): Promise<THREE.Mesh> {
    try {
      const geometry = this.loaderCache.ply.parse(content);
      if (!geometry) {
        throw new Error('Failed to parse PLY geometry');
      }

      const material = this.defaultMaterialPool.acquire();
      const mesh = new THREE.Mesh(geometry, material);

      this.addDisposable(() => {
        this.disposeGeometry(geometry);
        this.defaultMaterialPool.release(material);
      });

      return mesh;
    } catch (error: any) {
      throw new Error(`Failed to load PLY: ${error.message}`);
    }
  }

  private async loadSTL(content: ArrayBuffer): Promise<THREE.Mesh> {
    try {
      const geometry = this.loaderCache.stl.parse(content);
      if (!geometry) {
        throw new Error('Failed to parse STL geometry');
      }

      const material = this.defaultMaterialPool.acquire();
      const mesh = new THREE.Mesh(geometry, material);

      this.addDisposable(() => {
        this.disposeGeometry(geometry);
        this.defaultMaterialPool.release(material);
      });

      return mesh;
    } catch (error: any) {
      throw new Error(`Failed to load STL: ${error.message}`);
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
    (modelGroup as any).isUserModel = true;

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

    this.processMaterials(modelGroup);

    modelGroup.traverse((child) => {
      (child as any).isUserModel = true;
    });

    individualObjects.push(modelGroup);
  }

  private processMaterials(object: THREE.Object3D): void {
    object.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;

        if (
          !mesh.material ||
          (Array.isArray(mesh.material) && mesh.material.length === 0)
        ) {
          mesh.material = this.defaultMaterialPool.acquire();
        } else {
          const materials = Array.isArray(mesh.material)
            ? mesh.material
            : [mesh.material];
          materials.forEach((material) => {
            if (!material || typeof material.dispose !== 'function') {
              console.warn('Invalid material detected, replacing with default');
              mesh.material = this.defaultMaterialPool.acquire();
            }
          });
        }
      }
    });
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
      if ((object as any).isUserModel === true) {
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
