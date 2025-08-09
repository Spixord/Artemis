import { EventEmitter, Injectable, inject } from '@angular/core';
import * as THREE from 'three';
import {BehaviorSubject, Observable} from 'rxjs';

import { SceneCoreService } from './scene-core.service';
import { CameraControlsService } from './camera-controls.service';
import { SceneHelpersService } from './scene-helpers.service';
import { ObjectSelectionService } from './object-selection.service';
import { SceneOutlinerService } from './scene-outliner.service';
import { OutlineEffectService } from './outline-effect.service';
import {ModelStorageService} from './model-storage.service';

@Injectable({
  providedIn: 'root',
})
export class SceneFacadeService {
  selectedNodeId = new BehaviorSubject<string | null>(null);
  selectedNodeId$ = this.selectedNodeId.asObservable();
  private sceneCore = inject(SceneCoreService);
  private cameraControls = inject(CameraControlsService);
  private sceneHelpers = inject(SceneHelpersService);
  private objectSelection = inject(ObjectSelectionService);
  private outlinerService = inject(SceneOutlinerService);
  public outlineEffect = inject(OutlineEffectService);
  private modelStorageService = inject(ModelStorageService);
  private isPreviewMode = false; // Track preview mode
  constructor() {
      this.objectSelected.subscribe((obj) => {
        this.selectedNodeId.next(obj ? obj.uuid : null);
      })
  }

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
  public get objectSelected(): EventEmitter<THREE.Object3D | null> {
    return this.objectSelection.objectSelected;
  }
  public get cameraChanged(): EventEmitter<void> {
    return this.cameraControls.cameraChanged;
  }

  public initializeAll(container: HTMLElement, previewMode: boolean = false): void {
    this.isPreviewMode = previewMode;
    this.sceneCore.initScene(container);
    this.cameraControls.initControls();
    this.sceneHelpers.updateGrid();
    // Only initialize object selection in edit mode
    if (!previewMode) {
      this.objectSelection.initialize();

      this.objectSelection.deleteRequested.subscribe(obj => {
        this.removeObject(obj);
        const modelName = obj.name.split('_')[0] + '.obj';
        this.modelStorageService.deleteModelByName(modelName);
      });
    }


    this.sceneReady$.subscribe((ready) => {
      if (ready) {
        this.outlineEffect.init(
          this.renderer,
          this.scene,
          this.camera,
          container.clientWidth,
          container.clientHeight
        );
        this.updateSceneTree();
      }
    });
  }

  public updateSceneTree(): void {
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
    if (!this.isPreviewMode) {
      this.objectSelection.clearSelection();
    }
  }

  public getSelectedObject(): THREE.Object3D | null {
    return this.objectSelection.getSelectedObject();
  }

  public addObject(object: THREE.Object3D): void {
    this.scene.add(object);
    this.updateGridForNewModel(object);
    this.render();
    this.updateSceneTree();
  }

  public removeObject(object: THREE.Object3D): void {
    if (!this.isPreviewMode) {
      this.scene.remove(object);
      this.render();
      this.updateSceneTree();
    }
  }

  public dispose(): void {
    if (!this.isPreviewMode) {
      this.objectSelection.clearSelection();
    }
    this.cameraControls.dispose();
    this.sceneCore.dispose();

  }
}
