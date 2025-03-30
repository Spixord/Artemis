import { EventEmitter, inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { Observable } from 'rxjs';
import { SceneCoreService } from './scene-core.service';
import { CameraControlsService } from './camera-controls.service';
import { SceneHelpersService } from './scene-helpers.service';
import { ObjectSelectionService } from './object-selection.service';
import { SceneOutlinerService } from './scene-outliner.service';

@Injectable({
  providedIn: 'root',
})
export class SceneFacadeService {
  private sceneCore = inject(SceneCoreService);
  private cameraControls = inject(CameraControlsService);
  private sceneHelpers = inject(SceneHelpersService);
  private objectSelection = inject(ObjectSelectionService);
  private outlinerService = inject(SceneOutlinerService);

  // Expose key properties from individual services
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

  // Initialize the entire 3D environment
  public initializeAll(container: HTMLElement, modelSize: number = 10): void {
    // Initialize core scene components
    this.sceneCore.initScene(container);

    // Initialize camera controls
    this.cameraControls.initControls();

    // Initialize helpers
    this.sceneHelpers.updateGrid(modelSize);

    // Initialize selection service
    this.objectSelection.initialize();

    this.sceneReady$.subscribe(() => {
      this.updateSceneTree();
    });
  }

  public updateSceneTree(): void {
    this.outlinerService.buildSceneTree(this.scene);
  }

  // Facade methods for common operations
  public render(): void {
    this.sceneCore.render();
    this.cameraControls.updateGizmo();
  }

  public updateGrid(modelSize: number): void {
    this.sceneHelpers.updateGrid(modelSize);
  }

  public clearSelection(): void {
    this.objectSelection.clearSelection();
  }

  public getSelectedObject(): THREE.Object3D | null {
    return this.objectSelection.getSelectedObject();
  }

  public addObject(object: THREE.Object3D): void {
    this.scene.add(object);
    this.render();
    this.updateSceneTree();
  }

  /**
   * Remove an object from the scene
   * @param object The 3D object to remove
   */
  public removeObject(object: THREE.Object3D): void {
    this.scene.remove(object);
    this.render();
    this.updateSceneTree();
  }

  /**
   * Clean up all resources
   */
  public dispose(): void {
    this.objectSelection.clearSelection();
    this.cameraControls.dispose();
    this.sceneCore.dispose();
  }
}
