import { inject, Injectable } from '@angular/core';
import * as THREE from 'three/webgpu';
import { BehaviorSubject, fromEvent, takeUntil } from 'rxjs';
import { BaseThreeService } from '@services/core/base-three.service';
import { CameraConfig, SceneConfig } from '@interfaces/scene-core';
import { RenderControlService } from '@services/render-control.service';
import { MaterialXUniformService } from '@core/domains/materialx/services/materialx-uniforms.service';
import { MaterialXLightsService } from '@core/domains/materialx/services/materialx-lights.service';

@Injectable({
    providedIn: 'root',
})
export class SceneCoreService extends BaseThreeService {
    private _renderPaused = false;
    private _frame = 0;
    private readonly _scene: THREE.Scene;
    private _camera!: THREE.PerspectiveCamera;
    private _renderer!: THREE.WebGPURenderer;
    private _container!: HTMLElement;
    private flipV = true;
    private background: any = null;
    private readonly materialXUniformService = inject(MaterialXUniformService);
    private readonly materialXLightsService = inject(MaterialXLightsService);
    private readonly renderControl = inject(RenderControlService);

    private sceneReady = new BehaviorSubject<boolean>(false);
    sceneReady$ = this.sceneReady.asObservable();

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
        fov: 50,
        aspect: 1,
        near: 0.1,
        far: 1000,
        position: new THREE.Vector3(6, 4, 8),
        lookAt: new THREE.Vector3(0, 0, 0),
    };

    constructor() {
        super();
        this._scene = new THREE.Scene();
        this.setupRxJSOperations();
        this.renderControl.paused$.subscribe((paused) => (this._renderPaused = paused));
    }

    get getFlipGeometryV(): boolean {
        return this.flipV;
    }

    get getBackground(): any | null {
        return this.background;
    }

    setBackground(background: any): void {
        this.background = background;
    }

    get scene(): THREE.Scene {
        return this._scene;
    }

    get camera(): THREE.PerspectiveCamera {
        return this._camera;
    }

    get renderer(): THREE.WebGPURenderer {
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

        this._camera = new THREE.PerspectiveCamera(config.fov, aspect, config.near, config.far);

        this._camera.position.copy(config.position);
        this._camera.lookAt(config.lookAt);

        this.addDisposable(() => {
            if (this._camera) {
                this._camera.clear();
            }
        });
    }

    private async initializeRenderer(container: HTMLElement, config: SceneConfig): Promise<void> {
        this._renderer = new THREE.WebGPURenderer({
            antialias: config.antialias,
            alpha: config.alpha,
        });

        this._renderer.setPixelRatio(config.pixelRatio || window.devicePixelRatio);

        this._renderer.shadowMap.enabled = config.enableShadows;
        this._renderer.shadowMap.type = config.shadowType;

        this._renderer.outputColorSpace = config.outputColorSpace;
        this._renderer.toneMapping = config.toneMapping;
        this._renderer.toneMappingExposure = config.toneMappingExposure;

        await this._renderer.init();

        container.appendChild(this._renderer.domElement);

        this.addDisposable(() => {
            if (this._renderer) {
                if (this._renderer.domElement?.parentElement) {
                    this._renderer.domElement.parentElement.removeChild(this._renderer.domElement);
                }
                this._renderer.dispose();
            }
        });
    }

    async initScene(
        container: HTMLElement,
        sceneConfig?: Partial<SceneConfig>,
        cameraConfig?: Partial<CameraConfig>,
    ): Promise<void> {
        if (this.sceneReady.value) {
            console.warn('Scene already initialized. Call dispose() first if reinitializing.');
            return;
        }
        try {
            this._container = container;
            const config = { ...this.defaultSceneConfig, ...sceneConfig };
            const camConfig = { ...this.defaultCameraConfig, ...cameraConfig };

            this.initializeCamera(container, camConfig);
            await this.initializeRenderer(container, config);
            this.setupEventListeners();
            // this.initializeDefaultLight();
            this.sceneReady.next(true);
            this.render();
        } catch (error) {
            console.error('Failed to initialize scene:', error);
            this.sceneReady.next(false);
            throw error;
        }
    }

    // private initializeDefaultLight(): void {
    //   const color = new THREE.Color(1, 0.894474, 0.567234);
    //   const intensity = 2.52776;
    //
    //   const directionalLight = new THREE.DirectionalLight(color, intensity);
    // directionalLight.userData['isUserAsset'] = false;
    //   directionalLight.position.set(5, 5, 5);
    //
    //   directionalLight.target.position.set(0, 0, 0);
    //   directionalLight.castShadow = true;
    //
    //   directionalLight.shadow.bias = -0.005;
    //   directionalLight.shadow.normalBias = 0.02;
    //   directionalLight.name = 'Default Directional Light';
    //   directionalLight.shadow.camera.updateProjectionMatrix();
    //
    //   this.scene.add(directionalLight);
    //   this.scene.add(directionalLight.target);
    //
    //   this.materialXLightsService.lightParams$
    //     .pipe(takeUntil(this.destroy$))
    //     .subscribe((params) => {
    //       if (params) {
    //         directionalLight.color.copy(params.color);
    //         directionalLight.intensity = params.intensity;
    //       }
    //     });
    //
    //   const directionalLightHelper = new THREE.DirectionalLightHelper(
    //     directionalLight,
    //     1,
    //     0xff8800,
    //   );
    // directionalLightHelper.userData['isUserAsset'] = false;
    //   directionalLightHelper.name = 'Default Directional Light Helper';
    //   this.scene.add(directionalLightHelper);
    // }

    private setupEventListeners(): void {
        if (!this._container) {
            return;
        }

        const resizeObservable = fromEvent(window, 'resize');
        resizeObservable.pipe(takeUntil(this.destroy$)).subscribe(() => {
            this.resizeSubject.next();
        });
    }

    private performResize(): void {
        if (!this._container || !this._camera || !this._renderer) {
            return;
        }

        const width = this._container.clientWidth;
        const height = this._container.clientHeight;

        if (width === 0 || height === 0) {
            return;
        }

        this._camera.aspect = width / height;
        this._camera.updateProjectionMatrix();

        this.render();
    }

    async render(scene?: THREE.Scene, camera?: THREE.Camera): Promise<void> {
        if (this._renderPaused) {
            return;
        }

        this.updateFrameState();

        if (this._renderer) {
            const renderScene = scene || this._scene;
            const renderCamera = camera || this._camera;

            if (renderScene && renderCamera) {
                this._renderer.render(renderScene, renderCamera);
            }
        }
    }

    private updateFrameState(): void {
        this._frame++;
        const time = performance.now() / 1000.0;
        const frame = this._frame;

        const bbox = new THREE.Box3().setFromObject(this.scene);
        const bsphere = new THREE.Sphere();
        bbox.getBoundingSphere(bsphere);

        const flipV = this.getFlipGeometryV;
        const currentMesh = this.materialXUniformService.currentMeshSubject.value;
        const hasLoadingTextures = this.materialXUniformService.hasPendingTextureLoads();
        this.scene.traverse((child: any) => {
            if (!child.isMesh) {
                return;
            }

            if (child === currentMesh && hasLoadingTextures) {
                child.visible = false;
                return;
            } else if (child === currentMesh && !hasLoadingTextures) {
                child.visible = true;
            }

            // const directionalLight = this.scene.getObjectByName('Default Directional Light') as THREE.DirectionalLight;
            // if (directionalLight) {
            //   this.materialXLightsService.updateLightFromThreeJS(directionalLight);
            // }

            // ---- Time uniforms ----
            if (child.material && child.material.uniforms) {
                const uniforms = child.material.uniforms;
                if (uniforms.u_time) {
                    uniforms.u_time.value = time;
                }
                if (uniforms.u_frame) {
                    uniforms.u_frame.value = frame;
                }
            }

            // // ---- MaterialX uniforms ----
            // if (child.material instanceof THREE.RawShaderMaterial) {
            //   this.materialXUniformService.updateObjectUniforms(child, child.material, this.camera);
            //
            //   // Update light uniforms for each object
            //   // const lightData = this.materialXLightsService.getLightData;
            //   // if (lightData) {
            //   //   this.materialXUniformService.updateLightUniforms(
            //   //     child.material,
            //   //     child,
            //   //     lightData,
            //   //   );
            //   // }
            //
            //   // Force uniform update
            //   child.material.uniformsNeedUpdate = true;
            // }

            // ---- Geometry fixes ----
            // const geom = child.geometry;

            // UV generation / flipping
            // if (!geom.attributes.uv) {
            //   const posCount = geom.attributes.position.count;
            //   const pos = geom.attributes.position.array;
            //   const uvs: number[] = [];
            //
            //   for (let i = 0; i < posCount; i++) {
            //     uvs.push((pos[i * 3] - bsphere.center.x) / bsphere.radius);
            //     uvs.push((pos[i * 3 + 1] - bsphere.center.y) / bsphere.radius);
            //   }
            //
            //   geom.setAttribute(
            //     'uv',
            //     new THREE.BufferAttribute(new Float32Array(uvs), 2),
            //   );
            // } else if (flipV) {
            //   const uvCount = geom.attributes.position.count;
            //   const uvs = geom.attributes.uv.array;
            //   for (let i = 0; i < uvCount; i++) {
            //     uvs[i * 2 + 1] = 1.0 - uvs[i * 2 + 1];
            //   }
            // }
            //
            // // Normals / tangents
            // if (!geom.attributes.normal) geom.computeVertexNormals();
            // if (!geom.attributes.tangent) {
            //   // For non-indexed geometries like IcosahedronGeometry, we need to create an index first
            //   if (!geom.getIndex()) {
            //     // Create a temporary indexed version to compute tangents
            //     const tempGeom = geom.clone();
            //     tempGeom.setIndex(
            //       Array.from({ length: geom.attributes.position.count }, (_, i) => i),
            //     );
            //     tempGeom.computeTangents();
            //     if (tempGeom.attributes.tangent) {
            //       geom.setAttribute('tangent', tempGeom.attributes.tangent);
            //     }
            //     tempGeom.dispose();
            //   } else {
            //     geom.computeTangents();
            //   }
            // }

            // MaterialX naming convention
            // geom.attributes.i_position = geom.attributes.position;
            // if (geom.attributes.normal)
            //   geom.attributes.i_normal = geom.attributes.normal;
            // if (geom.attributes.tangent)
            //   geom.attributes.i_tangent = geom.attributes.tangent;
            // if (geom.attributes.color)
            //   geom.attributes.i_color_0 = geom.attributes.color;
            // if (geom.attributes.color_1)
            //   geom.attributes.i_color_1 = geom.attributes.color_1;
            // if (geom.attributes.uv) geom.attributes.i_texcoord_0 = geom.attributes.uv;
            // if (geom.attributes.uv1)
            //   geom.attributes.i_texcoord_1 = geom.attributes.uv1;
            // if (geom.attributes.uv2)
            //   geom.attributes.i_texcoord_2 = geom.attributes.uv2;
        });
    }

    clearScene(): void {
        const objectsToRemove: THREE.Object3D[] = [];

        this._scene.traverse((object) => {
            if (object.userData['isUserAsset'] === true) {
                objectsToRemove.push(object);
            }
        });

        objectsToRemove.forEach((obj) => {
            this._scene.remove(obj);
            this.disposeObject3D(obj);
        });

        this.render();
    }

    get getSceneReady(): boolean {
        return this.sceneReady.value;
    }

    dispose(): void {
        this.clearScene();
        this.sceneReady.next(false);
    }

    override ngOnDestroy(): void {
        this.dispose();
        super.ngOnDestroy();
    }
}
