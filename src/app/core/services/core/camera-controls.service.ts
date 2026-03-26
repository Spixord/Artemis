import { EventEmitter, inject, Injectable } from '@angular/core';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { SceneCoreService } from '@services/scene/scene-core.service';
import { BaseThreeService } from '@services/core/base-three.service';

@Injectable({
  providedIn: 'root',
})
export class CameraControlsService extends BaseThreeService {
  private _controls!: OrbitControls;

  cameraChanged = new EventEmitter<void>();
  private sceneCoreService = inject(SceneCoreService);

  get controls(): OrbitControls {
    return this._controls;
  }

  initControls(): void {
    this._controls = new OrbitControls(this.sceneCoreService.camera, this.sceneCoreService.renderer.domElement);
    this._controls.enableDamping = false;
    this._controls.maxPolarAngle = Math.PI;
    this._controls.addEventListener('change', () => {
      this.cameraChanged.emit();
    });
  }

  dispose(): void {
    if (this._controls) {
      this._controls.dispose();
    }

    this.cameraChanged.complete();

    this._controls = null as any;
  }

  override ngOnDestroy(): void {
    this.dispose();
    super.ngOnDestroy();
  }
}
