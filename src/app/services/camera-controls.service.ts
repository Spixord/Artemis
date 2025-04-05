import { EventEmitter, Injectable } from '@angular/core';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ViewportGizmo } from 'three-viewport-gizmo';
import { SceneCoreService } from './scene-core.service';

@Injectable({
  providedIn: 'root',
})
export class CameraControlsService {
  private _controls!: OrbitControls;
  private _gizmo!: ViewportGizmo;

  /** Fires on user‐driven camera moves */
  public cameraChanged = new EventEmitter<void>();

  constructor(private sceneCore: SceneCoreService) {}

  public get controls(): OrbitControls {
    return this._controls;
  }

  public initControls(): void {
    // 1) OrbitControls
    this._controls = new OrbitControls(
      this.sceneCore.camera,
      this.sceneCore.renderer.domElement
    );
    this._controls.enableDamping = true;
    this._controls.dampingFactor = 0.1;
    this._controls.screenSpacePanning = false;
    this._controls.maxPolarAngle = Math.PI;
    this._controls.addEventListener('change', () => {
      this.cameraChanged.emit();
    });

    // 2) Viewport Gizmo
    this._gizmo = new ViewportGizmo(
      this.sceneCore.camera,
      this.sceneCore.renderer,
      { className: '!top-20' }
    );
    this._gizmo.attachControls(this._controls);
  }

  /** Call each frame to drive damping */
  public update(): void {
    this._controls.update();
  }

  /** Call after your scene+outline render to draw the gizmo on top */
  public renderGizmo(): void {
    this._gizmo.update();
    this._gizmo.render();
  }

  public dispose(): void {
    this._controls.dispose();
    // if gizmo needs cleanup, do it here
  }
}
