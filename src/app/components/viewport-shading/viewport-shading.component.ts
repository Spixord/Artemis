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
  customHDRIFile: File | null = null;
  useCustomHDRI = false;
  showHdriPanel = false;
  environmentConfig: EditMapConfig = {
    rotation: 0,
    strength: 1.0,
    worldOpacity: 0.0,
    blur: 0.5,
  };

  private sceneReadySubscription: Subscription | null = null;
  private modeSubscription: Subscription | null = null;
  private environmentConfigSubscription: Subscription | null = null;

  private readonly viewportShadingService = inject(ViewportShadingService);
  private readonly sceneFacadeService = inject(SceneFacadeService);
  private readonly hdriService = inject(HDRIService);
  private readonly sceneOutlinerService = inject(SceneOutlinerService);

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

    this.customHDRIFile = this.hdriService.getCurrentCustomHDRIFile();
    this.useCustomHDRI = this.hdriService.getCurrentUseCustomHDRI();
  }

  public toggleHdriPanel(): void {
    this.showHdriPanel = !this.showHdriPanel;
  }

  public updateEnvironmentProperty(key: string, value: number): void {
    const config = { [key]: value };
    this.hdriService.updateEnvironmentConfig(config);
    if (this.currentMode === 'material') {
      this.hdriService.applyEnvironmentToScene(this.sceneFacadeService.scene);
      this.sceneFacadeService.render();
    }
  }

  public resetEnvironment(): void {
    this.hdriService.resetToDefaultEnvironment();
  }

  public setMode(mode: ShadingMode): void {
    if (this.currentMode === mode) return;

    this.handleModeChange(this.currentMode, mode);
    this.currentMode = mode;
    this.viewportShadingService.setMode(mode);
    this.applyModeToScene();
  }

  private handleModeChange(
    previousMode: ShadingMode,
    newMode: ShadingMode,
  ): void {
    if (previousMode === 'material' && newMode !== 'material') {
      this.onExitMaterialMode();
    }
    if (newMode === 'material' && previousMode !== 'material') {
      this.onEnterMaterialMode();
    }
  }

  private onEnterMaterialMode(): void {
    try {
      this.hdriService.applyEnvironmentToScene(this.sceneFacadeService.scene);
      this.rebuildSceneTree();
    } catch (error) {
      console.error('Failed to initialize material mode:', error);
    }
  }

  private onExitMaterialMode(): void {
    try {
      this.hdriService.removeEnvironmentFromScene(
        this.sceneFacadeService.scene,
      );
      this.rebuildSceneTree();
    } catch (error) {
      console.error('Failed to deinitialize material mode:', error);
    }
  }

  private rebuildSceneTree(): void {
    this.sceneOutlinerService.buildSceneTree(this.sceneFacadeService.scene);
  }

  private applyModeToScene(): void {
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

  public onCustomHDRIUpload(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];

    if (file) {
      const validExtensions = ['.hdr', '.exr'];
      const fileExtension = file.name
        .toLowerCase()
        .slice(file.name.lastIndexOf('.'));

      if (!validExtensions.includes(fileExtension)) {
        alert('Please upload a valid HDR or EXR file');
        return;
      }

      this.customHDRIFile = file;
      this.hdriService
        .loadCustomHDRI(file)
        .then(() => {
          this.toggleCustomHDRI();
        })
        .catch((error) => {
          console.error('Failed to load custom HDRI:', error);
          alert('Failed to load HDRI file');
          this.customHDRIFile = null;
        });
    }
  }

  public toggleCustomHDRI(): void {
    if (!this.customHDRIFile) {
      alert('Please upload a custom HDRI first');
      this.useCustomHDRI = false;
      return;
    }

    this.hdriService.toggleCustomHDRI(this.useCustomHDRI);

    if (this.currentMode === 'material') {
      this.hdriService.applyEnvironmentToScene(this.sceneFacadeService.scene);
      this.sceneFacadeService.render();
    }
  }

  public hasCustomHDRI(): boolean {
    return this.hdriService.hasCustomHDRI();
  }

  ngOnDestroy() {
    this.sceneReadySubscription?.unsubscribe();
    this.modeSubscription?.unsubscribe();
    this.environmentConfigSubscription?.unsubscribe();
  }
}
