import * as THREE from 'three';
import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import { NgClass } from '@angular/common';
import { Subscription } from 'rxjs';
import {
  ViewportShadingService,
  ShadingMode,
} from '@services/viewport-shading.service';
import { SceneFacadeService } from '@services/scene-facade.service';
import { SceneOutlinerService } from '@services/scene-outliner.service';
import { FormsModule } from '@angular/forms';
import { EditMapConfig } from '@interfaces/hdri-environment';
import { HDRIService } from '@services/hdri.service';

@Component({
  selector: 'app-viewport-shading',
  templateUrl: './viewport-shading.component.html',
  imports: [NgClass, FormsModule],
})
export class ViewportShadingComponent implements OnInit, OnDestroy {
  currentMode: ShadingMode = 'solid';
  private sceneReadySubscription: Subscription | null = null;
  private modeSubscription: Subscription | null = null;

  private readonly viewportShadingService = inject(ViewportShadingService);
  private readonly sceneFacadeService = inject(SceneFacadeService);
  private readonly hdriService = inject(HDRIService);
  private readonly sceneOutlinerService = inject(SceneOutlinerService);
  showHdriPanel = false;
  environmentConfig: EditMapConfig = {
    rotation: 0,
    strength: 1.0,
    worldOpacity: 0.0,
    blur: 0.5,
  };
  private environmentConfigSubscription: Subscription | null = null;

  ngOnInit() {
    this.currentMode = this.viewportShadingService.currentMode;

    this.modeSubscription = this.viewportShadingService.currentMode$.subscribe(
      (mode) => {
        if (mode !== this.currentMode) {
          this.handleModeChange(this.currentMode, mode);
          this.currentMode = mode;
          this.applyModeToScene();
        }
      },
    );
    this.environmentConfigSubscription =
      this.hdriService.environmentConfig$.subscribe((config) => {
        this.environmentConfig = config;
      });
  }

  toggleHdriPanel() {
    this.showHdriPanel = !this.showHdriPanel;
  }

  updateEnvironmentProperty(key: string, value: number) {
    const config = { [key]: value };
    this.hdriService.updateEnvironmentConfig(config);
    if (this.currentMode === 'material') {
      this.hdriService.applyEnvironmentToScene(this.sceneFacadeService.scene);
      this.sceneFacadeService.render();
    }
  }

  resetEnvironment() {
    this.hdriService.resetToDefaultEnvironment();
  }

  setMode(mode: ShadingMode) {
    if (this.currentMode === mode) return;

    this.handleModeChange(this.currentMode, mode);
    this.currentMode = mode;
    this.viewportShadingService.setMode(mode);
    this.applyModeToScene();
  }

  private handleModeChange(previousMode: ShadingMode, newMode: ShadingMode) {
    if (previousMode === 'material' && newMode !== 'material') {
      this.onExitMaterialMode();
    }
    if (newMode === 'material' && previousMode !== 'material') {
      this.onEnterMaterialMode();
    }
  }

  private onEnterMaterialMode() {
    try {
      this.hdriService.applyEnvironmentToScene(this.sceneFacadeService.scene);
      this.rebuildSceneTree();
    } catch (error) {
      console.error('Failed to initialize material mode:', error);
    }
  }

  private onExitMaterialMode() {
    try {
      this.hdriService.removeEnvironmentFromScene(
        this.sceneFacadeService.scene,
      );
      this.rebuildSceneTree();
    } catch (error) {
      console.error('Failed to deinitialize material mode:', error);
    }
  }

  private rebuildSceneTree() {
    this.sceneOutlinerService.buildSceneTree(this.sceneFacadeService.scene);
  }

  private applyModeToScene() {
    const scene = this.sceneFacadeService.scene;
    const allObjects: THREE.Object3D[] = [];

    scene.traverse((object) => {
      if ((object as any).isUserModel === true) {
        allObjects.push(object);
      }
    });

    this.viewportShadingService.applyModeToObjects(allObjects);

    this.sceneFacadeService.render();
  }

  // Public methods for external control
  public setMatcapVariant(matcapUrl: string) {
    // Implementation moved to service if needed
  }

  public setSolidTint(color: THREE.Color) {
    // Implementation moved to service if needed
  }

  ngOnDestroy() {
    this.sceneReadySubscription?.unsubscribe();
    this.modeSubscription?.unsubscribe();
    this.environmentConfigSubscription?.unsubscribe();
  }
}
