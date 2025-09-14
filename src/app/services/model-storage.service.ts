import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { ColladaLoader } from 'three/examples/jsm/loaders/ColladaLoader.js';
import { BehaviorSubject } from 'rxjs';
import { SceneCoreService } from './scene-core.service';
import { SceneHelpersService } from './scene-helpers.service';
import { SceneOutlinerService } from './scene-outliner.service';
import { ViewportShadingService } from '@services/viewport-shading.service';
import { SceneSaveService } from '@services/scene-save.service';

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

@Injectable({
  providedIn: 'root',
})
export class ModelStorageService {
  private modelsSubject = new BehaviorSubject<SavedObject[]>([]);
  public models$ = this.modelsSubject.asObservable();

  private modelsLoadedSubject = new BehaviorSubject<boolean>(false);
  public modelsLoaded$ = this.modelsLoadedSubject.asObservable();

  private readonly sceneCoreService = inject(SceneCoreService);
  private readonly sceneHelpersService = inject(SceneHelpersService);
  private readonly sceneOutlinerService = inject(SceneOutlinerService);
  private readonly viewportShadingService = inject(ViewportShadingService);
  private readonly sceneSaveService = inject(SceneSaveService);

  private readonly SUPPORTED_EXTENSIONS = [
    '.obj',
    '.gltf',
    '.glb',
    '.fbx',
    '.ply',
    '.stl',
    '.dae',
  ];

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

  public handleFileUpload(file: File): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!this.isSupportedFormat(file.name)) {
        reject(
          `Unsupported file format. Supported formats: ${this.SUPPORTED_EXTENSIONS.join(', ')}`,
        );
        return;
      }

      const fileType = this.getFileExtension(file.name);
      const isBinaryFormat = ['glb', 'fbx', 'ply', 'stl'].includes(fileType);

      const reader = new FileReader();

      reader.onload = async (e) => {
        const content = e.target?.result;
        if (!content) {
          reject('Failed to read file content');
          return;
        }

        try {
          const objects = await this.loadModelIntoScene(
            content,
            file.name,
            fileType,
          );

          // Get scene ID from userData or reject if not available
          const sceneId = this.sceneCoreService.scene.userData['sceneId'];
          if (!sceneId) {
            console.warn(
              'No sceneId found - skipping working snapshot creation',
            );
            resolve();
            return;
          }

          // Save scene with imported objects
          await this.sceneSaveService.saveSceneAsWorkingSnapshot({
            scene: this.sceneCoreService.scene,
            sceneId,
            message: `Imported ${file.name}`,
          });

          resolve();
        } catch (err) {
          console.error('Failed to import and save file:', err);
          reject(err);
        }
      };

      reader.onerror = () => reject('Error reading file');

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
  ): Promise<THREE.Object3D[]> {
    const scene = this.sceneCoreService.scene;
    const individualObjects: THREE.Object3D[] = [];

    try {
      let loadedObject: THREE.Object3D | THREE.Group;

      switch (fileType) {
        case 'obj':
          loadedObject = await this.loadOBJ(content as string);
          break;
        case 'gltf':
          loadedObject = await this.loadGLTF(content as string, fileName);
          break;
        case 'glb':
          loadedObject = await this.loadGLB(content as ArrayBuffer);
          break;
        case 'fbx':
          loadedObject = await this.loadFBX(content as ArrayBuffer);
          break;
        case 'ply':
          loadedObject = await this.loadPLY(content as ArrayBuffer);
          break;
        case 'stl':
          loadedObject = await this.loadSTL(content as ArrayBuffer);
          break;
        case 'dae':
          loadedObject = await this.loadCollada(content as string);
          break;
        default:
          throw new Error(`Unsupported file format: ${fileType}`);
      }

      this.processLoadedObject(loadedObject, fileName, individualObjects);
      this.positionAndAddToScene(individualObjects, scene);

      this.viewportShadingService.applyModeToObjects(individualObjects);

      individualObjects.forEach((obj) => {
        this.sceneHelpersService.updateGridForNewModel(obj);
      });

      this.sceneOutlinerService.buildSceneTree(this.sceneCoreService.scene);

      return individualObjects;
    } catch (error) {
      console.error(`Error loading ${fileType.toUpperCase()} file:`, error);
      return [];
    }
  }

  private async loadOBJ(content: string): Promise<THREE.Group> {
    const loader = new OBJLoader();
    return loader.parse(content);
  }

  private async loadGLTF(
    content: string,
    fileName: string,
  ): Promise<THREE.Group> {
    return new Promise((resolve, reject) => {
      const loader = new GLTFLoader();
      loader.parse(
        content,
        '',
        (gltf) => {
          resolve(gltf.scene);
        },
        reject,
      );
    });
  }

  private async loadGLB(content: ArrayBuffer): Promise<THREE.Group> {
    return new Promise((resolve, reject) => {
      const loader = new GLTFLoader();
      loader.parse(
        content,
        '',
        (gltf) => {
          resolve(gltf.scene);
        },
        reject,
      );
    });
  }

  private async loadFBX(content: ArrayBuffer): Promise<THREE.Group> {
    const loader = new FBXLoader();
    return loader.parse(content, '');
  }

  private async loadPLY(content: ArrayBuffer): Promise<THREE.Mesh> {
    const loader = new PLYLoader();
    const geometry = loader.parse(content);
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff });
    return new THREE.Mesh(geometry, material);
  }

  private async loadSTL(content: ArrayBuffer): Promise<THREE.Mesh> {
    const loader = new STLLoader();
    const geometry = loader.parse(content);
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff });
    return new THREE.Mesh(geometry, material);
  }

  private async loadCollada(content: string): Promise<THREE.Group> {
    return new Promise((resolve, reject) => {
      const loader = new ColladaLoader();
      try {
        const collada = loader.parse(content, '');
        // Convert Scene to Group
        const group = new THREE.Group();
        while (collada.scene.children.length > 0) {
          group.add(collada.scene.children[0]);
        }
        resolve(group);
      } catch (error) {
        reject(error);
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

    modelGroup.traverse((child) => {
      child.userData['isUserAsset'] = true;

      // Apply default material if needed
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        if (
          !mesh.material ||
          (Array.isArray(mesh.material) && mesh.material.length === 0)
        ) {
          mesh.material = new THREE.MeshStandardMaterial({
            color: 0xffffff,
            metalness: 0.0,
            roughness: 0.5,
            transparent: false,
            opacity: 1.0,
            emissive: 0x000000,
            emissiveIntensity: 0,
            flatShading: false,
          });
        }
      }
    });

    individualObjects.push(modelGroup);
  }

  private positionAndAddToScene(
    objects: THREE.Object3D[],
    scene: THREE.Scene,
  ): void {
    if (objects.length === 0) return;

    const boundingBox = new THREE.Box3();
    objects.forEach((obj) => boundingBox.expandByObject(obj));

    if (objects.length === 1) {
      scene.add(objects[0]);
    } else {
      // For multiple objects
      objects.forEach((obj) => {
        scene.add(obj);
      });
    }
  }

  public clearScene(): void {
    const scene = this.sceneCoreService.scene;

    // Remove all objects except camera, lights, and helpers
    const objectsToRemove: THREE.Object3D[] = [];
    scene.traverse((object) => {
      if (object.userData['isUserAsset'] === true) {
        objectsToRemove.push(object);
      }
    });

    objectsToRemove.forEach((obj) => scene.remove(obj));

    this.sceneOutlinerService.buildSceneTree(this.sceneCoreService.scene);
  }
}
