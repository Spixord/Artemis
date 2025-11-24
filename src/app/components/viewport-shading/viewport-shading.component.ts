import * as THREE from 'three';
import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import { NgClass } from '@angular/common';
import { distinctUntilChanged, Subscription } from 'rxjs';
import {
  ViewportShadingService,
  ShadingMode,
} from '@services/viewport-shading.service';
import { FormsModule } from '@angular/forms';
import { SceneCoreService } from '@services/scene-core.service';
import { MaterialXWasmService } from '@app/materialx/services/materialx-wasm.service';
import { MaterialXShaderService } from '@app/materialx/services/materialx-shader.service';
import { VisibilityService } from '@services/visibility-service';

@Component({
  selector: 'app-viewport-shading',
  templateUrl: './viewport-shading.component.html',
  imports: [NgClass, FormsModule],
})
export class ViewportShadingComponent implements OnInit, OnDestroy {
  currentMode: ShadingMode = 'solid';
  materialMode: ShadingMode = 'material';

  private sceneReadySubscription: Subscription | null = null;
  private modeSubscription: Subscription | null = null;

  private readonly viewportShadingService = inject(ViewportShadingService);
  private readonly sceneCoreService = inject(SceneCoreService);
  private readonly materialXWasmService = inject(MaterialXWasmService);
  private readonly materialXShaderService = inject(MaterialXShaderService);
  private readonly visibilityService = inject(VisibilityService);

  ngOnInit() {
    this.currentMode = this.viewportShadingService.currentMode;

    this.modeSubscription = this.viewportShadingService.currentMode$
      .pipe(distinctUntilChanged())
      .subscribe((mode) => {
        if (mode !== this.currentMode) {
          this.currentMode = mode;
          this.manageMaterialMode(mode).then(() => this.applyModeToScene());
        }
      });
  }

  private async manageMaterialMode(mode: ShadingMode): Promise<void> {
    if (mode !== this.materialMode) {
      this.sceneCoreService.scene.background = null;
      return;
    }

    if (!this.materialXWasmService.module) {
      await this.materialXWasmService.initialize();
      await this.materialXShaderService.initDefaultConfig();
    }

    this.visibilityService
      .visibility$(this.visibilityService.visible.workspace.nodeEditor.showHDRI)
      .subscribe((value) => {
        if (value && mode === this.materialMode) {
          this.sceneCoreService.scene.background =
            this.sceneCoreService.getBackground;
        } else {
          this.sceneCoreService.scene.background = null;
        }
      });
  }

  public setMode(mode: ShadingMode): void {
    if (this.currentMode === mode) return;
    this.viewportShadingService.setMode(mode);
  }

  private applyModeToScene(): void {
    const scene = this.sceneCoreService.scene;
    const allObjects: THREE.Object3D[] = [];

    scene.traverse((object) => {
      if ((object as any).isUserModel === true) {
        allObjects.push(object);
      }
    });

    this.viewportShadingService.applyModeToObjects(allObjects);
  }

  ngOnDestroy() {
    this.sceneReadySubscription?.unsubscribe();
    this.modeSubscription?.unsubscribe();
  }
}
