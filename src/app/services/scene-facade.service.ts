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
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { MaterialXWasmService } from '@app/materialx/services/materialx-wasm.service';
import { MaterialXShaderService } from '@app/materialx/services/materialx-shader.service';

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
  private readonly materialXWasmService = inject(MaterialXWasmService);
  private readonly materialXShaderService = inject(MaterialXShaderService);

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
}
