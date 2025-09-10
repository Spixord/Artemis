import { Injectable } from '@angular/core';
import * as THREE from 'three';
import { BehaviorSubject, fromEvent, takeUntil } from 'rxjs';
import { BaseThreeService } from '@services/base-three.service';
import { CameraConfig, SceneConfig } from '@interfaces/scene-core';

@Injectable({
  providedIn: 'root',
})
export class SceneCoreService extends BaseThreeService {
  private readonly _scene: THREE.Scene;
  private _camera!: THREE.PerspectiveCamera;
  private _renderer!: THREE.WebGLRenderer;
  private _container!: HTMLElement;
  private flipV: boolean = true;

  private sceneReady = new BehaviorSubject<boolean>(false);
  public sceneReady$ = this.sceneReady.asObservable();

  private resizeSubject = this.createDebouncedSubject<void>(100);

  private readonly defaultSceneConfig: SceneConfig = {
    enableShadows: true,
    shadowMapSize: 2048,
    shadowType: THREE.PCFSoftShadowMap,
    toneMapping: THREE.ACESFilmicToneMapping,
    toneMappingExposure: 1.0,
    outputColorSpace: THREE.SRGBColorSpace,
    antialias: true,
    alpha: true,
  };

  private readonly defaultCameraConfig: CameraConfig = {
    fov: 75,
    aspect: 1,
    near: 0.1,
    far: 1000,
    position: new THREE.Vector3(10, 5, 10),
    lookAt: new THREE.Vector3(0, 10, 0),
  };

  constructor() {
    super();
    this._scene = new THREE.Scene();
    this.setupRxJSOperations();
  }

  public get getFlipGeometryV(): boolean {
    return this.flipV;
  }

  public get scene(): THREE.Scene {
    return this._scene;
  }

  public get camera(): THREE.PerspectiveCamera {
    return this._camera;
  }

  public get renderer(): THREE.WebGLRenderer {
    return this._renderer;
  }

  private setupRxJSOperations(): void {
    this.resizeSubject.pipe(takeUntil(this.destroy$)).subscribe(() => {
      this.performResize();
    });
  }

  private initializeCamera(container: HTMLElement, config: CameraConfig): void {
    const width = container.clientWidth || 800;
    const height = container.clientHeight || 600;
    const aspect = width / height;

    this._camera = new THREE.PerspectiveCamera(
      config.fov,
      aspect,
      config.near,
      config.far,
    );

    this._camera.position.copy(config.position);
    this._camera.lookAt(config.lookAt);

    this.addDisposable(() => {
      if (this._camera) {
        this._camera.clear();
      }
    });
  }

  private initializeRenderer(
    container: HTMLElement,
    config: SceneConfig,
  ): void {
    const width = container.clientWidth || 800;
    const height = container.clientHeight || 600;

    this._renderer = new THREE.WebGLRenderer({
      antialias: config.antialias,
      alpha: config.alpha,
    });

    this._renderer.setSize(width, height);
    this._renderer.setPixelRatio(config.pixelRatio || window.devicePixelRatio);

    this._renderer.shadowMap.enabled = config.enableShadows;
    this._renderer.shadowMap.type = config.shadowType;

    this._renderer.outputColorSpace = config.outputColorSpace;
    this._renderer.toneMapping = config.toneMapping;
    this._renderer.toneMappingExposure = config.toneMappingExposure;

    container.appendChild(this._renderer.domElement);

    this.addDisposable(() => {
      if (this._renderer) {
        if (this._renderer.domElement?.parentElement) {
          this._renderer.domElement.parentElement.removeChild(
            this._renderer.domElement,
          );
        }
        this._renderer.dispose();
      }
    });
    // const gl = this._renderer.getContext();
    // const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    //
    // if (debugInfo) {
    //   const renderer = gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL);
    //   const vendor = gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL);
    //   console.log('Active GPU:', renderer, 'Vendor:', vendor);
    // } else {
    //   console.warn('WEBGL_debug_renderer_info not available');
    // }
  }

  public initScene(
    container: HTMLElement,
    sceneConfig?: Partial<SceneConfig>,
    cameraConfig?: Partial<CameraConfig>,
  ): void {
    if (this.sceneReady.value) {
      console.warn(
        'Scene already initialized. Call dispose() first if reinitializing.',
      );
      return;
    }
    try {
      this._container = container;
      const config = { ...this.defaultSceneConfig, ...sceneConfig };
      const camConfig = { ...this.defaultCameraConfig, ...cameraConfig };

      this.initializeCamera(container, camConfig);
      this.initializeRenderer(container, config);
      this.setupEventListeners();

      this.sceneReady.next(true);
      this.render();
    } catch (error) {
      console.error('Failed to initialize scene:', error);
      this.sceneReady.next(false);
      throw error;
    }
  }

  private setupEventListeners(): void {
    if (!this._container) return;

    const resizeObservable = fromEvent(window, 'resize');
    resizeObservable.pipe(takeUntil(this.destroy$)).subscribe(() => {
      this.resizeSubject.next();
    });
  }

  private performResize(): void {
    if (!this._container || !this._camera || !this._renderer) return;

    const width = this._container.clientWidth;
    const height = this._container.clientHeight;

    if (width === 0 || height === 0) return;

    this._camera.aspect = width / height;
    this._camera.updateProjectionMatrix();
    this._renderer.setSize(width, height);

    this.render();
  }

  public render(): void {
    if (this._renderer && this._scene && this._camera) {
      this._renderer.render(this._scene, this._camera);
    }
  }

  public clearScene(): void {
    const objectsToRemove: THREE.Object3D[] = [];

    this._scene.traverse((object) => {
      if ((object as any).isUserModel === true) {
        objectsToRemove.push(object);
      }
    });

    objectsToRemove.forEach((obj) => {
      this._scene.remove(obj);
      this.disposeObject3D(obj);
    });

    this.render();
  }

  public get getSceneReady(): boolean {
    return this.sceneReady.value;
  }

  public dispose(): void {
    this.clearScene();
    this.sceneReady.next(false);
  }

  public override ngOnDestroy(): void {
    this.dispose();
    super.ngOnDestroy();
  }
}
