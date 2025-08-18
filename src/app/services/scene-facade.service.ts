import { EventEmitter, inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { Observable } from 'rxjs';

import { SceneCoreService } from './scene-core.service';
import { CameraControlsService } from './camera-controls.service';
import { SceneHelpersService } from './scene-helpers.service';
import { ObjectSelectionService } from './object-selection.service';
import { SceneOutlinerService } from './scene-outliner.service';
import { OutlineEffectService } from './outline-effect.service';
import { KeyboardShortcutsService } from './keyboard-shortcuts.service';
import { HDRIService } from '@services/hdri.service';

@Injectable({
  providedIn: 'root',
})
export class SceneFacadeService {
  private readonly sceneCoreService = inject(SceneCoreService);
  private readonly cameraControlsService = inject(CameraControlsService);
  private readonly sceneHelpersService = inject(SceneHelpersService);
  private readonly objectSelectionService = inject(ObjectSelectionService);
  private readonly sceneOutlinerService = inject(SceneOutlinerService);
  private readonly outlineEffectService = inject(OutlineEffectService);
  private readonly keyboardShortcutsService = inject(KeyboardShortcutsService);
  private readonly hdriService = inject(HDRIService);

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

  public get renderer(): THREE.WebGLRenderer {
    return this.sceneCoreService.renderer;
  }

  public get sceneReady$(): Observable<boolean> {
    return this.sceneCoreService.sceneReady$;
  }

  public get getSelectedObject$() {
    return this.objectSelectionService.getSelectedObject$();
  }

  public initializeAll(container: HTMLElement): void {
    this.keyboardShortcutsService.initializeKeyboardListeners();
    this.sceneCoreService.initScene(container);
    this.cameraControlsService.initControls();
    this.sceneHelpersService.updateGrid();
    this.objectSelectionService.initialize();
    this.initializeOutlineEffects(container);
    this.hdriService.initialize(this.renderer);
  }

  public initializeOutlineEffects(container: HTMLElement): void {
    this.sceneReady$.subscribe((ready) => {
      if (ready) {
        this.outlineEffectService.init(
          this.renderer,
          this.scene,
          this.camera,
          container.clientWidth,
          container.clientHeight,
        );
        this.updateSceneTree();

        this.objectSelectionService.getSelectedObjects$().subscribe(() => {
          this.render();
        });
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

  public updateGridForNewModel(model: THREE.Object3D): void {
    this.sceneHelpersService.updateGridForNewModel(model);
  }

  public clearSelection(): void {
    this.objectSelectionService.clearSelection();
  }

  public getSelectedObject(): THREE.Object3D | null {
    return this.objectSelectionService.getSelectedObject();
  }

  public getSelectedObjects(): THREE.Object3D[] {
    return this.objectSelectionService.getSelectedObjects();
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
    return this.objectSelectionService.objectsDeleted;
  }

  public dispose(): void {
    this.objectSelectionService.clearSelection();
    this.cameraControlsService.dispose();
    this.sceneCoreService.dispose();
  }
}
