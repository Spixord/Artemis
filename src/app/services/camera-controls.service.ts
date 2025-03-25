import { EventEmitter, Injectable } from '@angular/core';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ViewportGizmo } from 'three-viewport-gizmo';
import { SceneCoreService } from './scene-core.service';

@Injectable({
  providedIn: 'root',
})
export class CameraControlsService {
  private _controls!: OrbitControls;
  public _gizmo!: ViewportGizmo;
  private _animationFrameId: number | null = null;

  // Event emitter for camera movements to notify the gizmo
  public cameraChanged = new EventEmitter<void>();

  constructor(private sceneCore: SceneCoreService) {}

  public get controls(): OrbitControls {
    return this._controls;
  }

  public initControls(): void {
    // Add orbit controls
    this._controls = new OrbitControls(
      this.sceneCore.camera,
      this.sceneCore.renderer.domElement,
    );
    this._controls.enableDamping = true;
    this._controls.dampingFactor = 0.1;
    this._controls.screenSpacePanning = false;
    this._controls.maxPolarAngle = Math.PI;

    // Notify on camera changes
    this._controls.addEventListener('change', () => {
      this.cameraChanged.emit();
      this.sceneCore.render();
    });

    // Setup viewport gizmo
    this._gizmo = new ViewportGizmo(
      this.sceneCore.camera,
      this.sceneCore.renderer,
      {
        className: 'responsive-gizmo',
      },
    );
    this._gizmo.attachControls(this._controls);

    // Start rendering loop
    this.startRendering();
  }

  public updateGizmo(): void {
    if (this._gizmo) {
      this._gizmo.update();
      this._gizmo.render();
    }
  }

  /** Starts the animation loop */
  private startRendering(): void {
    const animate = () => {
      this._animationFrameId = requestAnimationFrame(animate);
      this._controls.update();
      this.sceneCore.render();
      this._gizmo.render();
    };
    animate();
  }

  public dispose(): void {
    if (this._animationFrameId !== null) {
      cancelAnimationFrame(this._animationFrameId);
      this._animationFrameId = null;
    }

    if (this._controls) {
      this._controls.dispose();
    }

    if (this._gizmo) {
      // Any gizmo cleanup if needed
    }
  }
}
