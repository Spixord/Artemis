import {inject, Injectable} from '@angular/core';
import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { BehaviorSubject } from 'rxjs';
import { SceneCoreService } from './scene-core.service';
import { SceneHelpersService } from './scene-helpers.service';
import { SceneFacadeService } from './scene-facade.service';
import {SceneOutlinerService} from './scene-outliner.service';

export interface SavedObject {
  id?: number;
  name: string;
  objContent: string;
  dateAdded: number;
  position?: { x: number; y: number; z: number };
  rotation?: { x: number; y: number; z: number };
  scale?: { x: number; y: number; z: number };
}

@Injectable({
  providedIn: 'root',
})
export class ModelStorageService {
  private readonly DB_NAME = '3d-models-db';
  private readonly DB_VERSION = 1;
  private readonly STORE_NAME = 'obj-models';
  private db!: IDBDatabase;
  private dbInitialized = false;

  private modelsSubject = new BehaviorSubject<SavedObject[]>([]);
  public models$ = this.modelsSubject.asObservable();

  private modelsLoadedSubject = new BehaviorSubject<boolean>(false);
  public modelsLoaded$ = this.modelsLoadedSubject.asObservable();

  private sceneCoreService = inject(SceneCoreService);
  private sceneHelpersService = inject(SceneHelpersService);
  private sceneOutlinerService = inject(SceneOutlinerService);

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

  public async fetchAndLoadModel(modelUrl: string): Promise<void> {
  try {
    // 1. Download the OBJ text
    const response = await fetch(decodeURIComponent(modelUrl));
    if (!response.ok) {
      throw new Error(`Failed to fetch model: ${response.statusText}`);
    }
    const objText = await response.text();

    // 2. Parse & add to scene
    const objects = this.loadObjIntoScene(objText, this.extractFileName(modelUrl));

    // 3. (Optional) save to IndexedDB if you want persistence
    // await this.saveObjToIndexedDB(objText, this.extractFileName(modelUrl));
  } catch (err) {
    console.error('Error fetching & loading model:', err);
  }
}

/** Helper to pull the filename (e.g. “M4A1.obj”) off a URL. */
private extractFileName(url: string): string {
  const parts = decodeURIComponent(url).split('/');
  return parts[parts.length - 1].split('?')[0];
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

        // Create object store for OBJ models if it doesn't exist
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
   * Save OBJ content to IndexedDB
   */
  public async saveObjToIndexedDB(
    objContent: string,
    fileName: string,
  ): Promise<void> {
    await this.ensureDbInitialized();

    const transaction = this.db.transaction([this.STORE_NAME], 'readwrite');
    const store = transaction.objectStore(this.STORE_NAME);

    // Create new saved object entry
    const newSavedObject: SavedObject = {
      name: fileName,
      objContent: objContent,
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
      const reader = new FileReader();
      reader.onload = (e) => {
        const content = e.target?.result;
        if (!content) {
          reject('Failed to read file content');
          return;
        }

        // Load the object into scene
        this.loadObjIntoScene(content as string, file.name);

        // Save the object data for persistence
        this.saveObjToIndexedDB(content as string, file.name)
          .then(() => resolve())
          .catch((err) => reject(err));
      };

      reader.onerror = () => reject('Error reading file');
      reader.readAsText(file);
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

    request.onsuccess = () => {
      const savedObjects: SavedObject[] = request.result;

      if (savedObjects.length === 0) {
        this.modelsLoadedSubject.next(true);
        return;
      }

      this.clearScene();

      savedObjects.forEach((savedObj) => {
        const objects = this.loadObjIntoScene(
          savedObj.objContent,
          savedObj.name,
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
      });

      this.sceneOutlinerService.buildSceneTree(this.sceneCoreService.scene);
      this.modelsLoadedSubject.next(true);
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
   * Load OBJ content into the scene and return the created objects
   */
  private loadObjIntoScene(
    objContent: string,
    fileName: string,
  ): THREE.Object3D[] {
    const objLoader = new OBJLoader();
    const scene = this.sceneCoreService.scene;

    try {
      const loadedObject = objLoader.parse(objContent);

      // Process object
      const individualObjects: THREE.Object3D[] = [];

      loadedObject.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;

          // Create a new object for each mesh
          const individualObject = new THREE.Group();
          individualObject.add(mesh.clone());

          // Set individual name
          individualObject.name = `${fileName.replace('.obj', '')}_${mesh.name || 'object'}`;

          // Apply default material if not present
          individualObject.traverse((childMesh) => {
            if ((childMesh as THREE.Mesh).isMesh) {
              const currentMesh = childMesh as THREE.Mesh;
              if (!currentMesh.material) {
                currentMesh.material = new THREE.MeshStandardMaterial({
                  color: 0xaaaaaa, // Default gray color
                  metalness: 0.3,
                  roughness: 0.8,
                });
              }
            }
          });

          individualObjects.push(individualObject);
        }
      });

      // Compute bounding box to center objects
      const boundingBox = new THREE.Box3();
      individualObjects.forEach((obj) => boundingBox.expandByObject(obj));
      const center = boundingBox.getCenter(new THREE.Vector3());
      const size = boundingBox.getSize(new THREE.Vector3());

      // Position logic for single vs multiple objects
      if (individualObjects.length === 1) {
        // Only apply rotation but don't reposition
        individualObjects[0].rotation.x = Math.PI / 2;
        scene.add(individualObjects[0]);
      } else {
        // For multiple objects
        individualObjects.forEach((obj) => {
          // Rotate to align with XY plane
          obj.rotation.x = Math.PI / 2;

          // Add to scene without repositioning
          scene.add(obj);
        });
      }

      // Update grid size based on overall model size
      const maxSize = Math.max(size.x, size.y, size.z);
      individualObjects.forEach((obj) => {
        this.sceneHelpersService.updateGridForNewModel(obj);
      });
      // Add lights for better shading
      this.addLights(scene);

      this.addAxisMarkers(maxSize);

      this.sceneOutlinerService.buildSceneTree(this.sceneCoreService.scene);

      return individualObjects;
    } catch (error) {
      console.error('Error parsing OBJ file:', error);
      return [];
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
      const objectToUpdate = savedObjects.find(
        (obj) => obj.name === objectName.split('_')[0] + '.obj',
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
      // Keep only essential objects
      if (
        !(object instanceof THREE.Camera) &&
        !(object instanceof THREE.Light) &&
        !(object instanceof THREE.GridHelper) &&
        !(object instanceof THREE.AxesHelper) &&
        object !== scene
      ) {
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

    // Ambient Light for soft illumination
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.5);
    scene.add(ambientLight);

    // Directional Light for shadows and highlights
    const dirLight = new THREE.DirectionalLight(0xffffff, 1);
    dirLight.position.set(5, 5, 5);
    dirLight.castShadow = true;
    scene.add(dirLight);
  }

  /**
   * Add axis markers to the scene
   */
  private addAxisMarkers(size: number): void {
    const scene = this.sceneCoreService.scene;

    // Remove existing axis markers
    scene.children = scene.children.filter(
      (obj) => !(obj instanceof THREE.Group && obj.name === 'axisMarkers'),
    );

    const axisGroup = new THREE.Group();
    axisGroup.name = 'axisMarkers';

    // X-Axis (Red)
    const xMaterial = new THREE.LineBasicMaterial({ color: 0xff0000 });
    const xGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-size, 0, 0),
      new THREE.Vector3(size, 0, 0),
    ]);
    axisGroup.add(new THREE.Line(xGeometry, xMaterial));

    // Y-Axis (Green)
    const yMaterial = new THREE.LineBasicMaterial({ color: 0x00ff00 });
    const yGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, -size, 0),
      new THREE.Vector3(0, size, 0),
    ]);
    axisGroup.add(new THREE.Line(yGeometry, yMaterial));

    // Z-Axis (Blue)
    const zMaterial = new THREE.LineBasicMaterial({ color: 0x0000ff });
    const zGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, -size),
      new THREE.Vector3(0, 0, size),
    ]);
    axisGroup.add(new THREE.Line(zGeometry, zMaterial));

    scene.add(axisGroup);
  }
}
