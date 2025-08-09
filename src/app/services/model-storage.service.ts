import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { ColladaLoader } from 'three/examples/jsm/loaders/ColladaLoader.js';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';
import { BehaviorSubject } from 'rxjs';
import { SceneCoreService } from './scene-core.service';
import { SceneHelpersService } from './scene-helpers.service';
import { SceneFacadeService } from './scene-facade.service';
import { SceneOutlinerService } from './scene-outliner.service';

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

  private sceneCoreService = inject(SceneCoreService);
  private sceneHelpersService = inject(SceneHelpersService);
  private sceneOutlinerService = inject(SceneOutlinerService);

  private readonly SUPPORTED_EXTENSIONS = [
    '.obj',
    '.gltf',
    '.glb',
    '.fbx',
    '.ply',
    '.stl',
    '.dae',
  ];

  /**
   * Get file extension from filename
   */
  private getFileExtension(filename: string): string {
    return filename.toLowerCase().split('.').pop() || '';
  }

  /**
   * Check if file format is supported
   */
  public isSupportedFormat(filename: string): boolean {
    const extension = '.' + this.getFileExtension(filename);
    return this.SUPPORTED_EXTENSIONS.includes(extension);
  }

  /**
   * Get supported formats list
   */
  public getSupportedFormats(): string[] {
    return this.SUPPORTED_EXTENSIONS;
  }

  /**
   * Process uploaded file and load it into scene
   */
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

      reader.onload = (e) => {
        const content = e.target?.result;
        if (!content) {
          reject('Failed to read file content');
          return;
        }

        // Load the object into scene
        this.loadModelIntoScene(content, file.name, fileType);
      };

      reader.onerror = () => reject('Error reading file');

      // Read as ArrayBuffer for binary formats, text for others
      if (isBinaryFormat) {
        reader.readAsArrayBuffer(file);
      } else {
        reader.readAsText(file);
      }
    });
  }

  /**
   * Load model content into the scene using appropriate loader
   */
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

      // Process the loaded object
      this.processLoadedObject(loadedObject, fileName, individualObjects);

      // Position and add objects to scene
      this.positionAndAddToScene(individualObjects, scene);

      // Update grid and add lights
      individualObjects.forEach((obj) => {
        this.sceneHelpersService.updateGridForNewModel(obj);
      });
      // this.addLights(scene);

      this.sceneOutlinerService.buildSceneTree(this.sceneCoreService.scene);

      return individualObjects;
    } catch (error) {
      console.error(`Error loading ${fileType.toUpperCase()} file:`, error);
      return [];
    }
  }

  /**
   * Load OBJ file
   */
  private async loadOBJ(content: string): Promise<THREE.Group> {
    const loader = new OBJLoader();
    return loader.parse(content);
  }

  /**
   * Load GLTF file
   */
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

  /**
   * Load GLB file
   */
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

  /**
   * Load FBX file
   */
  private async loadFBX(content: ArrayBuffer): Promise<THREE.Group> {
    const loader = new FBXLoader();
    return loader.parse(content, '');
  }

  /**
   * Load PLY file
   */
  private async loadPLY(content: ArrayBuffer): Promise<THREE.Mesh> {
    const loader = new PLYLoader();
    const geometry = loader.parse(content);
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff });
    return new THREE.Mesh(geometry, material);
  }

  /**
   * Load STL file
   */
  private async loadSTL(content: ArrayBuffer): Promise<THREE.Mesh> {
    const loader = new STLLoader();
    const geometry = loader.parse(content);
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff });
    return new THREE.Mesh(geometry, material);
  }

  /**
   * Load Collada (DAE) file
   */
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

  /**
   * Process loaded object and extract individual meshes
   */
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

    // Mark all descendants as user models and apply materials
    modelGroup.traverse((child) => {
      (child as any).isUserModel = true;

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

  /**
   * Position and add objects to scene
   */
  private positionAndAddToScene(
    objects: THREE.Object3D[],
    scene: THREE.Scene,
  ): void {
    if (objects.length === 0) return;

    // Compute bounding box to center objects
    const boundingBox = new THREE.Box3();
    objects.forEach((obj) => boundingBox.expandByObject(obj));

    // Position logic for single vs multiple objects
    if (objects.length === 1) {
      // Only apply rotation but don't reposition
      objects[0].rotation.x = Math.PI / 2;
      scene.add(objects[0]);
    } else {
      // For multiple objects
      objects.forEach((obj) => {
        // Rotate to align with XY plane
        obj.rotation.x = Math.PI / 2;
        scene.add(obj);
      });
    }
  }

  /**
   * Clear all objects from the scene
   */
  public clearScene(): void {
    const scene = this.sceneCoreService.scene;

    // Remove all objects except camera, lights, and helpers
    const objectsToRemove: THREE.Object3D[] = [];
    scene.traverse((object) => {
      if ((object as any).isUserModel === true) {
        objectsToRemove.push(object);
      }
    });

    objectsToRemove.forEach((obj) => scene.remove(obj));

    this.sceneOutlinerService.buildSceneTree(this.sceneCoreService.scene);
  }
}
