import { EventEmitter, inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { map, Observable } from 'rxjs';

import { SceneCoreService } from './scene-core.service';
import { CameraControlsService } from './camera-controls.service';
import { SceneHelpersService } from './scene-helpers.service';
import { ObjectSelectionService } from './object-selection.service';
import { SceneOutlinerService } from './scene-outliner.service';
import { OutlineEffectService } from './outline-effect.service';

@Injectable({
  providedIn: 'root',
})
export class SceneFacadeService {
  private readonly sceneCore = inject(SceneCoreService);
  private readonly cameraControls = inject(CameraControlsService);
  private readonly sceneHelpers = inject(SceneHelpersService);
  private readonly objectSelection = inject(ObjectSelectionService);
  private readonly outlinerService = inject(SceneOutlinerService);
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
}
