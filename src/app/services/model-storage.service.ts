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
  DAE = 'dae', // Collada
}

@Injectable({
  providedIn: 'root',
})
export class ModelStorageService {
  private readonly DB_NAME = '3d-models-db';
  private readonly DB_VERSION = 2; // Updated version for new schema
  private readonly STORE_NAME = 'models-store'; // Updated store name
  private db!: IDBDatabase;
  private dbInitialized = false;

  private modelsSubject = new BehaviorSubject<SavedObject[]>([]);
  public models$ = this.modelsSubject.asObservable();

  private modelsLoadedSubject = new BehaviorSubject<boolean>(false);
  public modelsLoaded$ = this.modelsLoadedSubject.asObservable();

  private sceneCoreService = inject(SceneCoreService);
  private sceneHelpersService = inject(SceneHelpersService);
  private sceneOutlinerService = inject(SceneOutlinerService);

  // Supported file extensions
  private readonly SUPPORTED_EXTENSIONS = [
    '.obj',
    '.gltf',
    '.glb',
    '.fbx',
    '.ply',
    '.stl',
    '.dae',
  ];

  constructor() {
    this.initIndexedDB()
      .then(() => {
        this.dbInitialized = true;
        this.refreshModelsList();
      })
      .catch((error) => {
        console.error('Failed to initialize IndexedDB:', error);
      });
  }

  /**
   * Initialize the IndexedDB
   */
  private initIndexedDB(): Promise<void> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.DB_NAME, this.DB_VERSION);

      request.onerror = (event) => {
        reject('IndexedDB error: ' + (event.target as IDBOpenDBRequest).error);
      };

      request.onsuccess = (event) => {
        this.db = (event.target as IDBOpenDBRequest).result;
        resolve();
      };

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;

        // Remove old store if it exists
        if (db.objectStoreNames.contains('obj-models')) {
          db.deleteObjectStore('obj-models');
        }

        // Create new object store for all model types
        if (!db.objectStoreNames.contains(this.STORE_NAME)) {
          db.createObjectStore(this.STORE_NAME, {
            keyPath: 'id',
            autoIncrement: true,
          });
        }
      };
    });
  }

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
   * Ensure database is initialized
   */
  private async ensureDbInitialized(): Promise<void> {
    if (!this.dbInitialized) {
      await this.initIndexedDB();
    }
  }

  /**
   * Refresh the models list from IndexedDB
   */
  public async refreshModelsList(): Promise<void> {
    await this.ensureDbInitialized();

    const transaction = this.db.transaction([this.STORE_NAME], 'readonly');
    const store = transaction.objectStore(this.STORE_NAME);
    const request = store.getAll();

    request.onsuccess = () => {
      const savedObjects: SavedObject[] = request.result;
      this.modelsSubject.next(savedObjects);
    };

    request.onerror = (event) => {
      console.error(
        'Error loading models list from IndexedDB:',
        (event.target as IDBRequest).error,
      );
    };
  }

  /**
   * Save model content to IndexedDB
   */
  public async saveModelToIndexedDB(
    fileContent: string | ArrayBuffer,
    fileName: string,
  ): Promise<void> {
    await this.ensureDbInitialized();

    const transaction = this.db.transaction([this.STORE_NAME], 'readwrite');
    const store = transaction.objectStore(this.STORE_NAME);
    const fileType = this.getFileExtension(fileName);

    // Convert ArrayBuffer to base64 for binary files
    let contentToStore: string;
    if (fileContent instanceof ArrayBuffer) {
      const bytes = new Uint8Array(fileContent);
      contentToStore = btoa(String.fromCharCode(...bytes));
    } else {
      contentToStore = fileContent;
    }

    // Create new saved object entry
    const newSavedObject: SavedObject = {
      name: fileName,
      fileContent: contentToStore,
      fileType: fileType,
      dateAdded: Date.now(),
    };

    // Add to IndexedDB
    const request = store.add(newSavedObject);

    request.onsuccess = () => {
      console.log('Model saved successfully to IndexedDB');
      this.refreshModelsList();
    };

    request.onerror = (event) => {
      console.error(
        'Error saving model to IndexedDB:',
        (event.target as IDBRequest).error,
      );
    };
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
        this.loadModelIntoScene(content, file.name, fileType)
          .then(() => {
            // Save the model data for persistence
            return this.saveModelToIndexedDB(content, file.name);
          })
          .then(() => resolve())
          .catch((err) => reject(err));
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
   * Load all saved models into the scene
   */
  public async loadSavedModels(): Promise<void> {
    await this.ensureDbInitialized();

    const transaction = this.db.transaction([this.STORE_NAME], 'readonly');
    const store = transaction.objectStore(this.STORE_NAME);
    const request = store.getAll();

    request.onsuccess = async () => {
      const savedObjects: SavedObject[] = request.result;

      if (savedObjects.length === 0) {
        this.modelsLoadedSubject.next(true);
        return;
      }

      this.clearScene();

      try {
        for (const savedObj of savedObjects) {
          let content: string | ArrayBuffer;

          // Convert base64 back to ArrayBuffer for binary files
          const isBinaryFormat = ['glb', 'fbx', 'ply', 'stl'].includes(
            savedObj.fileType,
          );
          if (isBinaryFormat) {
            const binaryString = atob(savedObj.fileContent);
            const bytes = new Uint8Array(binaryString.length);
            for (let i = 0; i < binaryString.length; i++) {
              bytes[i] = binaryString.charCodeAt(i);
            }
            content = bytes.buffer;
          } else {
            content = savedObj.fileContent;
          }

          const objects = await this.loadModelIntoScene(
            content,
            savedObj.name,
            savedObj.fileType,
          );

          // Apply saved transform if available
          if (savedObj.position && savedObj.rotation && savedObj.scale) {
            objects.forEach((obj) => {
              obj.position.set(
                savedObj.position!.x,
                savedObj.position!.y,
                savedObj.position!.z,
              );
              obj.rotation.set(
                savedObj.rotation!.x,
                savedObj.rotation!.y,
                savedObj.rotation!.z,
              );
              obj.scale.set(
                savedObj.scale!.x,
                savedObj.scale!.y,
                savedObj.scale!.z,
              );
            });
          }
        }

        this.sceneOutlinerService.buildSceneTree(this.sceneCoreService.scene);
        this.modelsLoadedSubject.next(true);
      } catch (error) {
        console.error('Error loading saved models:', error);
        this.modelsLoadedSubject.next(false);
      }
    };

    request.onerror = (event) => {
      console.error(
        'Error loading models from IndexedDB:',
        (event.target as IDBRequest).error,
      );
      this.modelsLoadedSubject.next(false);
    };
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
      this.addLights(scene);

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
        // Copy all children from scene to group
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
    // Instead of breaking down into individual meshes, keep the original structure
    const baseName = fileName.replace(/\.[^/.]+$/, ''); // Remove extension

    // Create a wrapper group for the entire model
    const modelGroup = new THREE.Group();
    modelGroup.name = baseName;
    (modelGroup as any).isUserModel = true;

    // Add the loaded object to the model group
    if (
      loadedObject instanceof THREE.Group ||
      loadedObject.children.length > 0
    ) {
      // If it's already a group or has children, add all children to our model group
      while (loadedObject.children.length > 0) {
        const child = loadedObject.children[0];
        modelGroup.add(child);
      }
    } else {
      // If it's a single object, add it directly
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
   * Apply default material to object
   */
  private applyDefaultMaterial(object: THREE.Object3D): void {
    object.traverse((child) => {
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
    const center = boundingBox.getCenter(new THREE.Vector3());
    const size = boundingBox.getSize(new THREE.Vector3());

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
   * Update an object's transform in the database
   */
  public async updateObjectTransform(
    objectName: string,
    position: THREE.Vector3,
    rotation: THREE.Euler,
    scale: THREE.Vector3,
  ): Promise<void> {
    await this.ensureDbInitialized();

    const transaction = this.db.transaction([this.STORE_NAME], 'readwrite');
    const store = transaction.objectStore(this.STORE_NAME);

    // First get all objects
    const request = store.getAll();

    request.onsuccess = () => {
      const savedObjects: SavedObject[] = request.result;
      const baseObjectName = objectName.split('_')[0];
      const objectToUpdate = savedObjects.find(
        (obj) => obj.name.replace(/\.[^/.]+$/, '') === baseObjectName,
      );

      if (objectToUpdate && objectToUpdate.id) {
        // Update transform data
        objectToUpdate.position = {
          x: position.x,
          y: position.y,
          z: position.z,
        };
        objectToUpdate.rotation = {
          x: rotation.x,
          y: rotation.y,
          z: rotation.z,
        };
        objectToUpdate.scale = { x: scale.x, y: scale.y, z: scale.z };

        // Save updated object
        store.put(objectToUpdate);
      }
    };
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

  /**
   * Clear all saved models from IndexedDB and scene
   */
  public async clearSavedModels(): Promise<void> {
    await this.ensureDbInitialized();

    const transaction = this.db.transaction([this.STORE_NAME], 'readwrite');
    const store = transaction.objectStore(this.STORE_NAME);
    const request = store.clear();

    request.onsuccess = () => {
      console.log('All saved models cleared');
      this.clearScene();

      this.addLights(this.sceneCoreService.scene);
      this.sceneHelpersService.updateGrid();

      this.sceneOutlinerService.buildSceneTree(this.sceneCoreService.scene);
      this.refreshModelsList();
    };

    request.onerror = (event) => {
      console.error(
        'Error clearing saved models:',
        (event.target as IDBRequest).error,
      );
    };
  }

  /**
   * Delete a specific model by ID
   */
  public async deleteModel(modelId: number): Promise<void> {
    await this.ensureDbInitialized();

    const transaction = this.db.transaction([this.STORE_NAME], 'readwrite');
    const store = transaction.objectStore(this.STORE_NAME);
    const request = store.delete(modelId);

    request.onsuccess = () => {
      console.log(`Model with ID ${modelId} deleted`);
      // Reload the scene to reflect changes
      this.clearScene();
      this.loadSavedModels();
      this.refreshModelsList();
    };
  }

  /**
   * Delete a specific model by name
   */
  public async deleteModelByName(modelName: string): Promise<void> {
    await this.ensureDbInitialized();

    const transaction = this.db.transaction([this.STORE_NAME], 'readwrite');
    const store = transaction.objectStore(this.STORE_NAME);
    const request = store.getAll();

    request.onsuccess = () => {
      const savedObjects: SavedObject[] = request.result;
      const objectToDelete = savedObjects.find((obj) => obj.name === modelName);

      if (objectToDelete && objectToDelete.id) {
        store.delete(objectToDelete.id);
        console.log(`Model ${modelName} deleted`);
        this.clearScene();
        this.loadSavedModels();
        this.refreshModelsList();
      }
    };
  }

  /**
   * Add standard lighting to the scene
   */
  private addLights(scene: THREE.Scene): void {
    // Remove existing lights
    const lightsToRemove: THREE.Light[] = [];
    scene.traverse((obj) => {
      if (obj instanceof THREE.Light) {
        lightsToRemove.push(obj);
      }
    });
    lightsToRemove.forEach((light) => scene.remove(light));

    // Higher intensity ambient light for overall brightness
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.8);
    scene.add(ambientLight);

    // Main directional light (key light)
    const mainLight = new THREE.DirectionalLight(0xffffff, 1.2);
    mainLight.position.set(5, 10, 5);
    mainLight.castShadow = true;
    scene.add(mainLight);

    // Fill light from opposite side
    const fillLight = new THREE.DirectionalLight(0xffffff, 0.6);
    fillLight.position.set(-5, 5, -5);
    scene.add(fillLight);

    // Top light for even illumination
    const topLight = new THREE.DirectionalLight(0xffffff, 0.4);
    topLight.position.set(0, 10, 0);
    scene.add(topLight);

    // Hemisphere light for more natural lighting
    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x444444, 0.3);
    scene.add(hemiLight);
  }
}
