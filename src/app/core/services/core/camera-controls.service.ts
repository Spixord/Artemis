import { EventEmitter, inject, Injectable } from '@angular/core';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { SceneCoreService } from '@services/scene/scene-core.service';
import { BaseThreeService } from '@services/core/base-three.service';

@Injectable({
  providedIn: 'root',
})
export class CameraControlsService extends BaseThreeService {
  private _controls!: OrbitControls;

  public cameraChanged = new EventEmitter<void>();
  private sceneCoreService = inject(SceneCoreService);

  public get controls(): OrbitControls {
    return this._controls;
  }

  public initControls(): void {
    this._controls = new OrbitControls(
      this.sceneCoreService.camera,
      this.sceneCoreService.renderer.domElement,
    );
    this._controls.enableDamping = true;
    this._controls.dampingFactor = 0.1;
    this._controls.screenSpacePanning = false;
    this._controls.maxPolarAngle = Math.PI;
    this._controls.addEventListener('change', () => {
      this.cameraChanged.emit();
    });
  }

  public update(): void {
    this._controls.update();
  }

  public dispose(): void {
    if (this._controls) {
      this._controls.dispose();
    }

    this.cameraChanged.complete();

    this._controls = null as any;
  }

  public override ngOnDestroy(): void {
    this.dispose();
    super.ngOnDestroy();
  }
}
