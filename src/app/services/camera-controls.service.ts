import { EventEmitter, inject, Injectable } from '@angular/core';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ViewportGizmo } from 'three-viewport-gizmo';
import { SceneCoreService } from './scene-core.service';
import { BaseThreeService } from '@services/base-three.service';

@Injectable({
  providedIn: 'root',
})
export class CameraControlsService extends BaseThreeService {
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
      { className: '!top-8 !right-8 !w-20 !h-20' },
    );
    this._gizmo.attachControls(this._controls);
  }

  public update(): void {
    this._controls.update();
  }

  public renderGizmo(): void {
    this._gizmo.update();
    this._gizmo.render();
  }

  public dispose(): void {
    if (this._controls) {
      this._controls.dispose();
    }

    try {
      (this._gizmo as any)?.detachControls?.();
      (this._gizmo as any)?.dispose?.();
    } catch {
      const maybeDom =
        (this._gizmo as any)?.domElement ??
        (this._gizmo as any)?.renderer?.domElement;
      if (maybeDom && maybeDom.parentNode)
        maybeDom.parentNode.removeChild(maybeDom);
    }

    this.cameraChanged.complete();

    this._controls = null as any;
    this._gizmo = null as any;
  }

  public override ngOnDestroy(): void {
    this.dispose();
    super.ngOnDestroy();
  }
}
