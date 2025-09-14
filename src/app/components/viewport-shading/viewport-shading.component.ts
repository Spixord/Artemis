import * as THREE from 'three';
import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import { NgClass } from '@angular/common';
import { Subscription } from 'rxjs';
import {
  ShadingMode,
  ViewportShadingService,
} from '@services/viewport-shading.service';
import { SceneFacadeService } from '@services/scene-facade.service';
import { ViewportService } from '@services/viewport.service';

@Component({
  selector: 'app-viewport-shading',
  templateUrl: './viewport-shading.component.html',
  imports: [NgClass],
})
export class ViewportShadingComponent implements OnInit, OnDestroy {
  currentMode: ShadingMode = 'solid';
  private sceneReadySubscription: Subscription | null = null;
  private modeSubscription: Subscription | null = null;

  private readonly viewportShadingService = inject(ViewportShadingService);
  private readonly sceneFacadeService = inject(SceneFacadeService);
  private readonly viewportService = inject(ViewportService);

  ngOnInit() {
    this.currentMode = this.viewportService.getCurrentShadingMode();
    this.viewportShadingService.setMode(this.currentMode);

    // Subscribe to mode changes from service
    this.modeSubscription = this.viewportShadingService.currentMode$.subscribe(
      (mode) => {
        if (mode !== this.currentMode) {
          this.currentMode = mode;
          this.applyModeToScene();
        }
      },
    );

    this.sceneReadySubscription = this.sceneFacadeService.sceneReady$.subscribe(
      (ready) => {
        if (ready) {
          this.applyModeToScene();
        }
      },
    );
  }

  ngOnDestroy() {
    this.sceneReadySubscription?.unsubscribe();
    this.modeSubscription?.unsubscribe();
  }

  setMode(mode: ShadingMode) {
    if (this.currentMode === mode) return;

    this.currentMode = mode;
    this.viewportService.setShadingMode(mode);
    this.viewportShadingService.setMode(mode);
    this.applyModeToScene();
  }

  private applyModeToScene() {
    const scene = this.sceneFacadeService.scene;
    const allObjects: THREE.Object3D[] = [];

    scene.traverse((object) => {
      if (object.userData['isUserAsset'] === true) {
        allObjects.push(object);
      }
    });

    this.viewportShadingService.applyModeToObjects(allObjects);
  }

  // Public methods for external control
  public setMatcapVariant(matcapUrl: string) {
    // Implementation moved to service if needed
  }

  public setSolidTint(color: THREE.Color) {
    // Implementation moved to service if needed
  }
}
