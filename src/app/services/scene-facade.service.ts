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

  public async getRemoteHead(sceneId: string): Promise<string | null> {
    const resp = await this.sceneApi.getScene(sceneId);
    return resp?.head_commit ?? null;
  }

  public prepareLocalEmptyScene(name?: string) {
    // clear children
    while (this.scene.children.length)
      this.scene.remove(this.scene.children[0]);

    // stable editor Id for scene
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

  // persist snapshot - upload blobs, create commit
  public async persistSnapshotForScene(
    sceneId: string,
    message = 'Initial commit',
    parentCommit: string | null = null,
  ) {
    // wait until renderer & scene are fully ready
    await firstValueFrom(this.sceneReady$.pipe(filter((r) => !!r)));

    const { snapshot, blobs } = await this.serializer.serializeSceneForCommit(
      this.scene,
    );

    // upload blobs
    for (const b of blobs) {
      const presign = await this.sceneApi.presignBlob(
        b.key,
        b.type,
        (b.data as Blob).size,
      );
      await fetch(presign.upload_url, { method: 'PUT', body: b.data });
      await this.sceneApi.completeBlob(presign.blob_id, {
        size: (b.data as Blob).size,
        content_type: b.type,
      });
      this.replaceBlobPlaceholders(snapshot, b.key, presign.blob_id);
    }

    // create commit
    await this.sceneApi.createCommit(sceneId, {
      snapshot,
      parent_commit: parentCommit,
      message,
    });
  }

  // modify/create convenience wrapper used elsewhere if needed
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

    // If caller didn't provide scene id, create remote scene here.
    let created: { scene_id: string };
    if (providedSceneId) {
      created = { scene_id: providedSceneId };
    } else {
      created = await this.sceneApi.createScene({ name: providedName });
    }

    // Persist snapshot (waits for sceneReady internally)
    await this.persistSnapshotForScene(
      created.scene_id,
      'Initial commit',
      null,
    );

    return { scene_id: created.scene_id };
  }

  // load scene by id: fetch head commit, then snapshot and then parse into scene
  public async loadScene(sceneId: string): Promise<void> {
    const headResp = await this.sceneApi.getScene(sceneId);
    const headCommit = headResp.head_commit;
    if (!headCommit) {
      // no commits yet — keep empty scene
      return;
    }

    const snapResp = await this.sceneApi.getSnapshot(sceneId, headCommit);
    const snapshot = snapResp.snapshot ?? snapResp;

    const loader = new THREE.ObjectLoader();
    const parsed = loader.parse(snapshot);

    // replace current scene children with parsed scene children
    while (this.scene.children.length)
      this.scene.remove(this.scene.children[0]);
    parsed.children.forEach((c: any) => this.scene.add(c));

    this.render();
    this.updateSceneTree?.();
  }

  private replaceBlobPlaceholders(snapshot: any, key: string, blobId: string) {
    const replacer = (obj: any) => {
      if (!obj || typeof obj !== 'object') return;
      for (const k of Object.keys(obj)) {
        const v = obj[k];
        if (v && typeof v === 'object') {
          if (v.__blobPlaceholder === key) {
            obj[k] = { blob: blobId };
            continue;
          }
          replacer(v);
        }
      }
    };
    replacer(snapshot);
  }
}
