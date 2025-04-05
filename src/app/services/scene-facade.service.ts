import { EventEmitter, Injectable, inject } from '@angular/core';
import * as THREE from 'three';
import { Observable } from 'rxjs';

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
  // inject all your services here
  private sceneCore = inject(SceneCoreService);
  private cameraControls = inject(CameraControlsService);
  private sceneHelpers = inject(SceneHelpersService);
  private objectSelection = inject(ObjectSelectionService);
  private outlinerService = inject(SceneOutlinerService);

  // now public so components can reach it
  public outlineEffect = inject(OutlineEffectService);

  /** Expose key bits */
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

  /** bootstrap everything */
  public initializeAll(container: HTMLElement): void {
    this.sceneCore.initScene(container);
    this.cameraControls.initControls();
    this.sceneHelpers.updateGrid();
    this.objectSelection.initialize();

    // once the core scene is up, wire in the outline composer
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

  /** build your tree UI */
  public updateSceneTree(): void {
    this.outlinerService.buildSceneTree(this.scene);
  }

  /** your unified render loop now includes the outline pass */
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

  public dispose(): void {
    this.objectSelection.clearSelection();
    this.cameraControls.dispose();
    this.sceneCore.dispose();
  }
}
