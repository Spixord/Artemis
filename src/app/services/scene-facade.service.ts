import { EventEmitter, inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { filter, firstValueFrom, map, Observable } from 'rxjs';

import { SceneCoreService } from './scene-core.service';
import { CameraControlsService } from './camera-controls.service';
import { SceneHelpersService } from './scene-helpers.service';
import { ObjectSelectionService } from './object-selection.service';
import { SceneOutlinerService } from './scene-outliner.service';
import { OutlineEffectService } from './outline-effect.service';
import { KeyboardShortcutsService } from './keyboard-shortcuts.service';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { MaterialXWasmService } from '@app/materialx/services/materialx-wasm.service';
import { MaterialXShaderService } from '@app/materialx/services/materialx-shader.service';
import { SceneApiService } from '@services/scene-api.service';
import { SceneSerializerService } from '@services/export/scene-serializer.service';
import { MeshCreationService } from '@services/mesh-creation.service';

@Injectable({
  providedIn: 'root',
})
export class SceneFacadeService {
  private _frame = 0;
  private readonly sceneCoreService = inject(SceneCoreService);
  private readonly cameraControlsService = inject(CameraControlsService);
  private readonly sceneHelpersService = inject(SceneHelpersService);
  private readonly objectSelectionService = inject(ObjectSelectionService);
  private readonly sceneOutlinerService = inject(SceneOutlinerService);
  private readonly outlineEffectService = inject(OutlineEffectService);
  private readonly keyboardShortcutsService = inject(KeyboardShortcutsService);
  private readonly sceneApi = inject(SceneApiService);
  private readonly serializer = inject(SceneSerializerService);
  private readonly materialXWasmService = inject(MaterialXWasmService);
  private readonly materialXShaderService = inject(MaterialXShaderService);
  private readonly meshCreationService = inject(MeshCreationService);

  public get sceneCore(): SceneCoreService {
    return this.sceneCoreService;
  }

  public get cameraControls(): CameraControlsService {
    return this.cameraControlsService;
  }

  public get sceneHelpers(): SceneHelpersService {
    return this.sceneHelpersService;
  }

  public get objectSelection(): ObjectSelectionService {
    return this.objectSelectionService;
  }

  public get sceneOutliner(): SceneOutlinerService {
    return this.sceneOutlinerService;
  }

  public get outlineEffect(): OutlineEffectService {
    return this.outlineEffectService;
  }

  public get keyboardShortcuts(): KeyboardShortcutsService {
    return this.keyboardShortcutsService;
  }

  public get scene(): THREE.Scene {
    return this.sceneCoreService.scene;
  }

  public get camera(): THREE.PerspectiveCamera {
    return this.sceneCoreService.camera;
  }

  public get orbitControls(): OrbitControls {
    return this.cameraControlsService.controls;
  }

  public get renderer(): THREE.WebGLRenderer {
    return this.sceneCoreService.renderer;
  }

  public get sceneReady$(): Observable<boolean> {
    return this.sceneCoreService.sceneReady$;
  }

  public get getSelectedObject$() {
    return this.objectSelectionService.getSelectedObject$();
  }

  public async initializeAll(container: HTMLElement): Promise<void> {
    this.keyboardShortcutsService.initializeKeyboardListeners();
    this.sceneCoreService.initScene(container);
    this.cameraControlsService.initControls();
    await this.sceneHelpersService.updateGrid();
    this.objectSelectionService.initialize();
    await this.initializeOutlineEffects(container);
    await this.materialXWasmService.initialize();
    this.materialXShaderService.initDefaultConfig();
  }

  public async initializeOutlineEffects(container: HTMLElement): Promise<void> {
    this.sceneReady$.subscribe(async (ready) => {
      if (ready) {
        await this.outlineEffectService.init(
          container.clientWidth,
          container.clientHeight,
        );
        this.updateSceneTree();
      }
    });
  }

  public updateSceneTree(): void {
    this.sceneOutlinerService.resetGlobalStateTracking();
    this.sceneOutlinerService.buildSceneTree(this.scene);
  }

  public render(): void {
    this.cameraControlsService.update();
    this.sceneCoreService.render();
    this.outlineEffectService.setSelectedObjects(
      this.objectSelectionService.getSelectedObjects(),
    );
    this.outlineEffectService.render();
    this.cameraControlsService.renderGizmo();
  }

  public get objectsDeleted(): EventEmitter<string[]> {
    return this.objectSelectionService.objectsDeleted;
  }

  public dispose(): void {
    this.objectSelectionService.clearSelection();
    this.cameraControlsService.dispose();
    this.sceneCoreService.dispose();
  }

  public async getRemoteHead(
    sceneId: string,
  ): Promise<string | null | undefined> {
    const resp = await this.sceneApi.getScene(sceneId);

    if (!resp.head_commit) return null;

    this.scene.userData['headCommitId'] = resp.head_commit;
    return resp.head_commit;
  }

  public prepareLocalEmptyScene(name?: string) {
    // clear children
    while (this.scene.children.length)
      this.scene.remove(this.scene.children[0]);

    // stable editor id for scene
    (this.scene as any).userData = (this.scene as any).userData || {};
    (this.scene as any).userData.editorId ||=
      `scene-${Date.now().toString(36)}`;
    if (name) (this.scene as any).userData.name = name;

    this.sceneHelpers.updateGrid();

    // update UI if ready
    if (this.sceneCore && (this.sceneCore as any).renderer) {
      this.render();
      this.updateSceneTree?.();
    }
  }

  public async createWorkingSnapshot(
    sceneId: string,
    message = 'Working changes',
  ) {
    await firstValueFrom(this.sceneReady$.pipe(filter((r) => !!r)));

    return this.serializer
      .serializeSceneForCommit(this.scene)
      .then(({ snapshot }) =>
        this.sceneApi.createWorkingSnapshot(sceneId, { snapshot, message }),
      );
  }

  public async commitWorkingSnapshot(
    sceneId: string,
    workingSnapshotId: string,
    message = 'Commit changes',
  ) {
    const result = await this.sceneApi.commitWorkingSnapshot(sceneId, {
      working_snapshot_id: workingSnapshotId,
      message,
    });

    // Update scene userData with new head commit
    this.scene.userData['headCommitId'] = result.commit_id;

    return result;
  }

  public async createAndPersistEmptyScene(
    opts?: { sceneId?: string; name?: string } | string,
  ) {
    let providedSceneId: string | undefined;
    let providedName = 'Untitled Scene';
    if (typeof opts === 'string') providedName = opts;
    else if (opts && typeof opts === 'object') {
      providedSceneId = opts.sceneId;
      if (opts.name) providedName = opts.name;
    }

    this.prepareLocalEmptyScene(providedName);

    // If caller didn't provide scene id, create remote scene
    let created: { scene_id: string };
    if (providedSceneId) {
      created = { scene_id: providedSceneId };
    } else {
      created = await this.sceneApi.createScene({ name: providedName });
    }

    // Persist snapshot
    const workingSnapshot = await this.createWorkingSnapshot(
      created.scene_id,
      'Initial commit',
    );

    await this.commitWorkingSnapshot(
      created.scene_id,
      workingSnapshot.working_snapshot_id,
      'Initial commit',
    );

    this.scene.userData['sceneId'] = created.scene_id;

    return { scene_id: created.scene_id };
  }

  private disposeObjectRecursive(obj: THREE.Object3D) {
    obj.traverse((o: any) => {
      if (o.isMesh) {
        if (o.geometry) {
          try {
            o.geometry.dispose();
          } catch (_) {}
        }

        const materials = Array.isArray(o.material) ? o.material : [o.material];
        materials.forEach((mat: any) => {
          if (!mat) return;
          // dispose linked textures (map, normalMap, roughnessMap, envMap, etc.)
          const texKeys = [
            'map',
            'alphaMap',
            'aoMap',
            'bumpMap',
            'normalMap',
            'displacementMap',
            'roughnessMap',
            'metalnessMap',
            'emissiveMap',
            'envMap',
            'matcap',
          ];
          texKeys.forEach((k) => {
            if (mat[k] && mat[k] instanceof THREE.Texture) {
              try {
                mat[k].dispose();
              } catch (_) {}
            }
          });
          try {
            mat.dispose();
          } catch (_) {}
        });
      }
    });
  }

  /**
   * Resolve blob references in snapshot to actual data
   */
  private async resolveBlobsInSnapshot(snapshot: any): Promise<any> {
    const resolvedSnapshot = JSON.parse(JSON.stringify(snapshot));
    const blobsToResolve: Array<{
      path: string[];
      blobId: string;
      metadata?: any;
    }> = [];

    const findBlobs = (obj: any, path: string[] = []) => {
      if (!obj || typeof obj !== 'object') return;

      for (const [key, value] of Object.entries(obj)) {
        if (value && typeof value === 'object' && (value as any).blob) {
          blobsToResolve.push({
            path: [...path, key],
            blobId: (value as any).blob,
            metadata: value, // Preserve metadata for geometry attributes
          });
        } else if (value && typeof value === 'object') {
          findBlobs(value, [...path, key]);
        }
      }
    };

    findBlobs(resolvedSnapshot);

    const blobPromises = blobsToResolve.map(
      async ({ path, blobId, metadata }) => {
        try {
          const blobUrl = await this.sceneApi.getBlobUrl(blobId);
          const response = await fetch(blobUrl);
          const arrayBuffer = await response.arrayBuffer();

          // Determine if this is geometry data based on path structure
          const isGeometryData = this.isGeometryPath(path);
          const isIndexData = path[path.length - 1] === 'index';

          if (isGeometryData || isIndexData) {
            // Handle geometry buffer attributes properly
            await this.reconstructGeometryAttribute(
              resolvedSnapshot,
              path,
              arrayBuffer,
              metadata,
            );
          } else {
            // Handle images - convert to data URL
            await this.reconstructImageData(
              resolvedSnapshot,
              path,
              arrayBuffer,
              response,
            );
          }

          return { success: true };
        } catch (err) {
          console.error(`Failed to resolve blob ${blobId}:`, err);
          return { success: false };
        }
      },
    );

    await Promise.all(blobPromises);
    return resolvedSnapshot;
  }

  /**
   * Check if a path represents geometry data
   */
  private isGeometryPath(path: string[]): boolean {
    return (
      (path.length >= 2 && path[0] === 'geometries') ||
      (path.length >= 3 && path[1] === 'attributes') ||
      (path.length >= 4 && path[2] === 'attributes') ||
      (path.length >= 3 && path[1] === 'data' && path[2] === 'attributes')
    );
  }

  /**
   * Properly reconstruct geometry attributes for Three.js compatibility
   */
  private async reconstructGeometryAttribute(
    snapshot: any,
    path: string[],
    arrayBuffer: ArrayBuffer,
    metadata: any,
  ): Promise<void> {
    const finalKey = path[path.length - 1];

    // Navigate to the target object
    let target = snapshot;
    for (let i = 0; i < path.length - 1; i++) {
      if (!target[path[i]]) {
        target[path[i]] = {};
      }
      target = target[path[i]];
    }

    // Handle index attributes
    if (finalKey === 'index') {
      const arrayType = metadata?.type || 'Uint16Array';
      let typedArray: Uint32Array | Uint16Array;

      if (arrayType === 'Uint32Array') {
        typedArray = new Uint32Array(arrayBuffer);
      } else {
        typedArray = new Uint16Array(arrayBuffer);
      }

      target[finalKey] = {
        array: Array.from(typedArray),
        type: arrayType,
      };
      return;
    }

    // Handle regular attributes
    const arrayType = metadata?.type || 'Float32Array';
    const itemSize = metadata?.itemSize || 3;
    const normalized = metadata?.normalized || false;
    const count = metadata?.count;

    let typedArray: Float32Array | Uint32Array | Uint16Array;

    switch (arrayType) {
      case 'Uint32Array':
        typedArray = new Uint32Array(arrayBuffer);
        break;
      case 'Uint16Array':
        typedArray = new Uint16Array(arrayBuffer);
        break;
      case 'Float32Array':
      default:
        typedArray = new Float32Array(arrayBuffer);
        break;
    }

    target[finalKey] = {
      itemSize: itemSize,
      type: arrayType,
      array: Array.from(typedArray),
      normalized: normalized,
    };

    // Add count if available for validation
    if (count !== undefined) {
      target[finalKey].count = count;
    }
  }

  /**
   * Reconstruct image data as data URLs
   */
  private async reconstructImageData(
    snapshot: any,
    path: string[],
    arrayBuffer: ArrayBuffer,
    response: Response,
  ): Promise<void> {
    const base64 = btoa(String.fromCharCode(...new Uint8Array(arrayBuffer)));
    const mimeType =
      response.headers.get('content-type') || 'application/octet-stream';
    const dataUrl = `data:${mimeType};base64,${base64}`;

    // Navigate to target
    let target = snapshot;
    for (let i = 0; i < path.length - 1; i++) {
      target = target[path[i]];
    }

    const finalKey = path[path.length - 1];
    target[finalKey] = {
      ...target[finalKey],
      url: dataUrl,
    };
  }

  public async loadScene(
    sceneId: string,
    loadWorkingSnapshot = true,
  ): Promise<void> {
    let snapshotData: any;

    if (loadWorkingSnapshot) {
      try {
        const workingSnapshots = await firstValueFrom(
          this.sceneApi.getWorkingSnapshots(sceneId),
        );
        if (workingSnapshots.length > 0) {
          const latestWorkingSnapshot = workingSnapshots[0];
          snapshotData = await this.sceneApi.getWorkingSnapshot(
            sceneId,
            latestWorkingSnapshot.id,
          );
          this.scene.userData['currentWorkingSnapshotId'] =
            latestWorkingSnapshot.id;
          console.log(
            'Loaded latest working snapshot:',
            latestWorkingSnapshot.id,
          );
        }
      } catch (err) {
        console.warn(
          'Failed to load working snapshot, falling back to head commit:',
          err,
        );
      }
    }

    // Fallback to head commit if no working snapshot or if explicitly requested
    if (!snapshotData) {
      const headResp = await this.sceneApi.getScene(sceneId);
      const headCommit = headResp.head_commit;
      if (!headCommit) {
        console.warn('No head commit found');
        return;
      }

      snapshotData = await this.sceneApi.getSnapshot(sceneId, headCommit);
      this.scene.userData['headCommitId'] = headCommit;
      console.log('Loaded head commit snapshot:', headCommit);
    }

    this.scene.userData['sceneId'] = sceneId;

    let raw = snapshotData.data || snapshotData;

    raw = await this.resolveBlobsInSnapshot(raw);

    // Normalize common API wrappers into a Three.js toJSON shape
    const makeMetadata = (m?: any) =>
      m || { type: 'Object', version: 4.6, generator: 'Object3D.toJSON' };

    let threeJson: any = null;

    if (raw && raw.data && raw.data.object) {
      threeJson = {
        metadata: makeMetadata(raw.data.metadata ?? raw.metadata),
        object: raw.data.object,
        geometries: raw.data.geometries,
        materials: raw.data.materials,
        textures: raw.data.textures,
        images: raw.data.images,
      };
    } else if (raw && raw.object) {
      threeJson = {
        metadata: makeMetadata(raw.metadata),
        object: raw.object,
        geometries: raw.geometries,
        materials: raw.materials,
        textures: raw.textures,
        images: raw.images,
      };
    } else if (raw && raw.scene) {
      threeJson = {
        metadata: makeMetadata(raw.metadata),
        object: raw.scene,
        geometries: raw.geometries,
        materials: raw.materials,
        textures: raw.textures,
        images: raw.images,
      };
    } else {
      threeJson = {
        metadata: makeMetadata(raw?.metadata),
        object: raw,
      };
    }

    if (!threeJson.object || typeof threeJson.object !== 'object') {
      console.error('Invalid snapshot structure for scene', raw);
      return;
    }

    const jsonStr = JSON.stringify(raw, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'scene-raw.json';
    a.click();
    URL.revokeObjectURL(url);

    try {
      const loader = new THREE.ObjectLoader();
      const parsed = loader.parse(threeJson);

      // replace current scene children cleanly
      for (let i = this.scene.children.length - 1; i >= 0; i--) {
        const child = this.scene.children[i];
        if (
          (child as any).isUserModel === true ||
          (child.userData && child.userData['isUserAsset'] === true)
        ) {
          this.disposeObjectRecursive(child);
          this.scene.remove(child);
        }
      }

      if ((parsed as THREE.Scene).children && (parsed as any).isScene) {
        (parsed as THREE.Scene).children.forEach((c: any) => this.scene.add(c));
      } else if ((parsed as THREE.Object3D).children) {
        (parsed as THREE.Object3D).children.forEach((c: any) =>
          this.scene.add(c),
        );
      } else {
        this.scene.add(parsed as any);
      }

      this.render();
      this.updateSceneTree?.();
    } catch (err) {
      console.error('Failed to parse scene snapshot', err, raw);
    }
  }
}
