import * as THREE from 'three';
import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import { NgClass } from '@angular/common';
import { Subscription } from 'rxjs';
import {
  ShadingMode,
  ViewportShadingService,
} from '@services/viewport-shading.service';
import { SceneFacadeService } from '@services/scene-facade.service';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'app-viewport-shading',
  templateUrl: './viewport-shading.component.html',
  imports: [NgClass, FormsModule],
})
export class ViewportShadingComponent implements OnInit, OnDestroy {
  currentMode: ShadingMode = 'material';

  private sceneReadySubscription: Subscription | null = null;
  private modeSubscription: Subscription | null = null;

  private readonly viewportShadingService = inject(ViewportShadingService);
  private readonly sceneFacadeService = inject(SceneFacadeService);

  ngOnInit() {
    this.currentMode = this.viewportShadingService.currentMode;

    this.modeSubscription = this.viewportShadingService.currentMode$.subscribe(
      (mode) => {
        if (mode !== this.currentMode) {
          this.currentMode = mode;
          this.applyModeToScene();
        }
      },
    );
  }

  public setMode(mode: ShadingMode): void {
    if (this.currentMode === mode) return;

    this.currentMode = mode;
    this.viewportShadingService.setMode(mode);
    this.applyModeToScene();
  }

  private applyModeToScene(): void {
    const scene = this.sceneFacadeService.scene;
    const allObjects: THREE.Object3D[] = [];

    scene.traverse((object) => {
      if (object.userData['isUserAsset'] === true) {
        allObjects.push(object);
      }
    });

    this.viewportShadingService.applyModeToObjects(allObjects);

    this.sceneFacadeService.render();
  }

  ngOnDestroy() {
    this.sceneReadySubscription?.unsubscribe();
    this.modeSubscription?.unsubscribe();
  }
}
