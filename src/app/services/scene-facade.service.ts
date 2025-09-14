import { EventEmitter, inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { filter, firstValueFrom, map, Observable } from 'rxjs';

import { SceneCoreService } from './scene-core.service';
import { CameraControlsService } from './camera-controls.service';
import { SceneHelpersService } from './scene-helpers.service';
import { ObjectSelectionService } from './object-selection.service';
import { SceneOutlinerService } from './scene-outliner.service';
import { OutlineEffectService } from './outline-effect.service';
import { SceneApiService } from '@services/scene-api.service';
import { SceneSerializerService } from '@services/export/scene-serializer.service';

@Injectable({
  providedIn: 'root',
})
export class SceneFacadeService {
  private readonly sceneCore = inject(SceneCoreService);
  private readonly cameraControls = inject(CameraControlsService);
  private readonly sceneHelpers = inject(SceneHelpersService);
  private readonly objectSelection = inject(ObjectSelectionService);
  private readonly outlinerService = inject(SceneOutlinerService);
  private readonly sceneApi = inject(SceneApiService);
  private readonly serializer = inject(SceneSerializerService);
  public outlineEffect = inject(OutlineEffectService);

  public get scene(): THREE.Scene {
    return this.sceneCore.scene;
  }

  public get camera(): THREE.PerspectiveCamera {
    return this.sceneCore.camera;
  }

  public get renderer(): THREE.WebGLRenderer {
    return this.sceneCore.renderer;
  }

  public get sceneReady$(): Observable<boolean> {
    return this.sceneCore.sceneReady$;
  }

  public get getSelectedObject$() {
    return this.objectSelection
      .getSelectedObjects$()
      .pipe(
        map((objects: THREE.Object3D[]) =>
          objects.length > 0 ? objects[0] : null,
        ),
      );
  }

  public get cameraChanged(): EventEmitter<void> {
    return this.cameraControls.cameraChanged;
  }

  public initializeAll(container: HTMLElement): void {
    this.sceneCore.initScene(container);
    this.cameraControls.initControls();
    this.sceneHelpers.updateGrid();
    this.objectSelection.initialize();
    this.initializeOutlineEffects(container);
  }

  public initializeOutlineEffects(container: HTMLElement): void {
    this.sceneReady$.subscribe((ready) => {
      if (ready) {
        this.outlineEffect.init(
          this.renderer,
          this.scene,
          this.camera,
          container.clientWidth,
          container.clientHeight,
        );
        this.updateSceneTree();

        // Selection changes
        this.objectSelection
          .getSelectedObjects$()
          .subscribe((selectedObjects) => {
            this.outlineEffect.setSelectedObjects(selectedObjects);
            this.render();
          });
      }
    });
  }

  public updateSceneTree(): void {
    this.outlinerService.resetGlobalStateTracking();
    this.outlinerService.buildSceneTree(this.scene);
  }

  public render(): void {
    this.cameraControls.update();
    this.sceneCore.render();
    this.outlineEffect.render();
    this.cameraControls.renderGizmo();
  }

  public updateGridForNewModel(model: THREE.Object3D): void {
    this.sceneHelpers.updateGridForNewModel(model);
  }

  public clearSelection(): void {
    this.objectSelection.clearSelection();
  }

  public getSelectedObject(): THREE.Object3D | null {
    return this.objectSelection.getSelectedObject();
  }

  public getSelectedObjects(): THREE.Object3D[] {
    return this.objectSelection.getSelectedObjects();
  }

  public addObject(object: THREE.Object3D): void {
    this.scene.add(object);
    this.updateGridForNewModel(object);
    this.render();
    this.updateSceneTree();
  }

  public removeObject(object: THREE.Object3D): void {
    this.scene.remove(object);
    this.render();
    this.updateSceneTree();
  }

  public get objectsDeleted(): EventEmitter<string[]> {
    return this.objectSelection.objectsDeleted;
  }

  public dispose(): void {
    this.objectSelection.clearSelection();
    this.cameraControls.dispose();
    this.sceneCore.dispose();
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

    // Prepare the local scene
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
    const blobsToResolve: Array<{ path: string[]; blobId: string }> = [];

    // Find all blob references
    const findBlobs = (obj: any, path: string[] = []) => {
      if (!obj || typeof obj !== 'object') return;

      for (const [key, value] of Object.entries(obj)) {
        if (value && typeof value === 'object' && (value as any).blob) {
          blobsToResolve.push({
            path: [...path, key],
            blobId: (value as any).blob,
          });
        } else if (value && typeof value === 'object') {
          findBlobs(value, [...path, key]);
        }
      }
    };

    findBlobs(resolvedSnapshot);

    // Resolve blobs in parallel
    const blobPromises = blobsToResolve.map(async ({ path, blobId }) => {
      try {
        // Get blob URL from API
        const blobUrl = await this.sceneApi.getBlobUrl(blobId);
        const response = await fetch(blobUrl);
        const arrayBuffer = await response.arrayBuffer();

        // Convert to base64 data URL for Three.js compatibility
        const base64 = btoa(
          String.fromCharCode(...new Uint8Array(arrayBuffer)),
        );
        const mimeType =
          response.headers.get('content-type') || 'application/octet-stream';
        const dataUrl = `data:${mimeType};base64,${base64}`;

        return { path, dataUrl };
      } catch (err) {
        console.error(`Failed to resolve blob ${blobId}:`, err);
        return { path, dataUrl: null };
      }
    });

    const resolvedBlobs = await Promise.all(blobPromises);

    // Replace blob references with resolved data
    for (const { path, dataUrl } of resolvedBlobs) {
      if (!dataUrl) continue;

      let target = resolvedSnapshot;
      for (let i = 0; i < path.length - 1; i++) {
        target = target[path[i]];
      }

      const finalKey = path[path.length - 1];
      if (path[0] === 'images') {
        target[finalKey] = { ...target[finalKey], url: dataUrl };
      } else {
        // For geometry attributes, reconstruct typed arrays
        const response = await fetch(dataUrl);
        const buffer = await response.arrayBuffer();
        const typedArray =
          target[finalKey].type === 'Uint32Array'
            ? new Uint32Array(buffer)
            : new Float32Array(buffer);
        target[finalKey] = {
          ...target[finalKey],
          array: Array.from(typedArray),
        };
      }
    }

    return resolvedSnapshot;
  }

  public async loadScene(sceneId: string): Promise<void> {
    const headResp = await this.sceneApi.getScene(sceneId);
    const headCommit = headResp.head_commit;
    if (!headCommit) return;

    const snapResp = await this.sceneApi.getSnapshot(sceneId, headCommit);
    let raw = snapResp.snapshot ?? snapResp;

    this.scene.userData['sceneId'] = sceneId;

    // Resolve blob references to actual data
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
