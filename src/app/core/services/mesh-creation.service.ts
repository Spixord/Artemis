import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { BaseThreeService } from '@services/core/base-three.service';
import { SceneCoreService } from '@services/scene/scene-core.service';
import { SceneHelpersService } from '@services/scene/scene-helpers.service';
import { SceneOutlinerService } from '@services/scene/scene-outliner.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { ViewportShadingService } from './viewport-shading.service';
import { WasmLoaderService } from '@core/domains/modeling/services/wasm-loader.service';

@Injectable({
  providedIn: 'root',
})
export class MeshCreationService extends BaseThreeService {
  private readonly sceneCoreService = inject(SceneCoreService);
  private readonly sceneHelpersService = inject(SceneHelpersService);
  private readonly sceneOutlinerService = inject(SceneOutlinerService);
  private readonly objectSelectionService = inject(ObjectSelectionService);
  private readonly viewportShadingService = inject(ViewportShadingService);
  private readonly wasmLoaderService = inject(WasmLoaderService);

  private meshCounters = new Map<string, number>();
  private readonly geometryCache = new Map<string, THREE.BufferGeometry>();

  constructor() {
    super();
    this.setupObjectDeletionListener();
  }

  private setupObjectDeletionListener(): void {
    this.objectSelectionService.objectsDeleted.subscribe(() => {
      this.clearGeometryCache();
    });
  }

  private clearGeometryCache(): void {
    this.geometryCache.clear();
  }

  private createBasicMaterial(): THREE.MeshBasicMaterial {
    const material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
    });
    material.userData['__viewport'] = true;
    material.needsUpdate = true;
    return material;
  }

  private getNextName(baseName: string): string {
    const count = this.meshCounters.get(baseName) ?? 0;
    this.meshCounters.set(baseName, count + 1);

    return count === 0 ? baseName : `${baseName}_${count}`;
  }

  private addObjectToScene(object: THREE.Object3D): void {
    this.sceneCoreService.scene.add(object);
    this.sceneHelpersService.updateGridForNewModel(object);
    this.viewportShadingService.applyModeToObjects([object]);
    this.sceneCoreService.render();
    this.updateSceneTree();
  }

  private updateSceneTree(): void {
    this.sceneOutlinerService.resetGlobalStateTracking();
    this.sceneOutlinerService.buildSceneTree(this.sceneCoreService.scene);
  }

  private selectObjectAfterCreation(mesh: THREE.Mesh): void {
    this.objectSelectionService.clearSelection();
    requestAnimationFrame(() => {
      this.objectSelectionService.selectObject(mesh);
    });
  }
}
