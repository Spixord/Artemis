import { EventEmitter, inject, Injectable } from '@angular/core';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ViewportGizmo } from 'three-viewport-gizmo';
import { SceneCoreService } from './scene-core.service';

@Injectable({
  providedIn: 'root',
})
export class CameraControlsService {
  private _controls!: OrbitControls;
  private _gizmo!: ViewportGizmo;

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

    this._gizmo = new ViewportGizmo(
      this.sceneCoreService.camera,
      this.sceneCoreService.renderer,
      { className: '!top-5 !right-5 !w-24 !h-24' },
    );
    this._gizmo.attachControls(this._controls);
  }

  /** Call each frame to drive damping */
  public update(): void {
    this._controls.update();
  }

  public renderGizmo(): void {
    this._gizmo.update();
    this._gizmo.render();
  }

  public dispose(): void {
    this._controls.dispose();
  }
}
