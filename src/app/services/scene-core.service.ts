import { Injectable } from '@angular/core';
import * as THREE from 'three';
import { BehaviorSubject } from 'rxjs';

@Injectable({
  providedIn: 'root',
})
export class SceneCoreService {
  private _scene: THREE.Scene;
  private _camera!: THREE.PerspectiveCamera;
  private _renderer!: THREE.WebGLRenderer;
  private _container!: HTMLElement;

  private sceneReady = new BehaviorSubject<boolean>(false);
  public sceneReady$ = this.sceneReady.asObservable();

  constructor() {
    this._scene = new THREE.Scene();
  }

  /** Public getters for essential scene objects */
  public get scene(): THREE.Scene {
    return this._scene;
  }

  public get camera(): THREE.PerspectiveCamera {
    return this._camera;
  }

  public get renderer(): THREE.WebGLRenderer {
    return this._renderer;
  }

  /** Initializes the scene, camera, and renderer */
  public initScene(container: HTMLElement): void {
    THREE.Object3D.DEFAULT_UP.set(0, 0, 1);
    const width = container.clientWidth;
    const height = container.clientHeight;

    this._camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 1000);
    this._camera.position.set(10, 10, 5);
    this._camera.lookAt(0, 0, 10);
    this._camera.up.set(0, 0, 1);

    this._renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this._renderer.setSize(width, height);
    this._renderer.setPixelRatio(window.devicePixelRatio);
    this._renderer.shadowMap.enabled = true;
    this._renderer.outputColorSpace = THREE.SRGBColorSpace;
    this._renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this._renderer.toneMappingExposure = 1.0;
    this._renderer.shadowMap.enabled = true;
    this._renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this._renderer.domElement);

    window.addEventListener('resize', () => this.onWindowResize());

    this.sceneReady.next(true);
  }

  /** Handles window resize events */
  private onWindowResize(): void {
    if (!this._container) return;

    const width = this._container.clientWidth;
    const height = this._container.clientHeight;
    if (width === 0 || height === 0) return;
    this._camera.aspect = width / height;
    this._camera.updateProjectionMatrix();
    this._renderer.setSize(width, height);

    this.render();
  }

  /** Direct render method */
  public render(): void {
    if (this._renderer && this._scene && this._camera) {
      this._renderer.render(this._scene, this._camera);
    }
  }

  /** Clean up method */
  public dispose(): void {
    window.removeEventListener('resize', () => this.onWindowResize());
    if (this._renderer && this._renderer.domElement.parentElement) {
      this._renderer.domElement.parentElement.removeChild(
        this._renderer.domElement,
      );
    }
    this._renderer.dispose();
  }
}
