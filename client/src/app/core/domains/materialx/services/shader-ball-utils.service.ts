import { ElementRef, inject, Injectable } from '@angular/core';
import * as THREE from 'three/webgpu';
import { MaterialXUniformService } from '@core/domains/materialx/services/materialx-uniforms.service';
import { MaterialXLightsService } from '@core/domains/materialx/services/materialx-lights.service';
import { BaseThreeService } from '@services/core/base-three.service';
import { RenderControlService } from '@services/render-control.service';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

@Injectable({
    providedIn: 'root',
})
export class ShaderBallUtilsService extends BaseThreeService {
    private _renderPaused = false;
    _frame = 0;
    scene!: THREE.Scene;
    camera!: THREE.PerspectiveCamera;
    renderer!: THREE.WebGPURenderer;
    controls!: any;
    shaderBall?: THREE.Mesh;
    private animateFrameId?: number;

    private readonly materialXUniformService = inject(MaterialXUniformService);
    private readonly materialXLightsService = inject(MaterialXLightsService);
    private readonly renderControlService = inject(RenderControlService);

    constructor() {
        super();
        this.renderControlService.paused$.subscribe((paused) => (this._renderPaused = paused));
    }

    render(): void {
        if (this.materialXUniformService.hasPendingTextureLoads() || this._renderPaused) {
            if (this.shaderBall) {
                this.shaderBall.visible = false;
            }
        } else {
            if (this.shaderBall) {
                this.shaderBall.visible = true;
            }
        }

        this.updateFrameState();
        if (this.renderer && this.scene && this.camera) {
            this.renderer.render(this.scene, this.camera);
        }
    }

    async initShaderBallViewer(shaderBallContainer: ElementRef<HTMLDivElement>): Promise<void> {
        const container = shaderBallContainer.nativeElement;
        const width = container.clientWidth || 300;
        const height = container.clientHeight || 200;

        this.scene = new THREE.Scene();

        this.camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
        this.camera.position.set(0, 1, 3.5);

        this.renderer = new THREE.WebGPURenderer({
            antialias: true,
            alpha: true,
        });
        this.renderer.setSize(width, height);
        this.renderer.setPixelRatio(window.devicePixelRatio);
        this.renderer.outputColorSpace = THREE.SRGBColorSpace;
        this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
        this.renderer.toneMappingExposure = 1.0;
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

        await this.renderer.init();

        container.appendChild(this.renderer.domElement);

        this.controls = new OrbitControls(this.camera, this.renderer.domElement);

        this.controls.enableDamping = true;
        this.controls.dampingFactor = 0.08;
        this.controls.autoRotate = false;
        this.controls.enableZoom = true;
        this.controls.enablePan = false;
        this.controls.screenSpacePanning = false;
        this.controls.maxPolarAngle = Math.PI;
        this.controls.minPolarAngle = 0;
        this.controls.minDistance = 0.5;
        this.controls.maxDistance = 10;
        this.controls.target.set(0, 0, 0);

        this.animate();

        window.addEventListener('resize', this.onWindowResize.bind(this, shaderBallContainer));
        this.addDisposable(() => {
            if (this.renderer) {
                if (this.renderer.domElement?.parentElement) {
                    this.renderer.domElement.parentElement.removeChild(this.renderer.domElement);
                }
                this.renderer.dispose();
            }
        });
    }

    handleResize(container: HTMLElement): void {
        const width = container.clientWidth;
        const height = container.clientHeight;

        if (
            width > 0 &&
            height > 0 &&
            (this.renderer.domElement.width !== width || this.renderer.domElement.height !== height)
        ) {
            this.camera.aspect = width / height;
            this.camera.updateProjectionMatrix();
            this.renderer.setSize(width, height);
        }
    }

    private animate(): void {
        this.animateFrameId = requestAnimationFrame(() => this.animate());

        if (this.controls) {
            this.controls.update();
            this.render();
        }
    }

    private updateFrameState(): void {
        this._frame++;
        const time = performance.now() / 1000.0;
        const frame = this._frame;

        const bbox = new THREE.Box3().setFromObject(this.scene);
        const bsphere = new THREE.Sphere();
        bbox.getBoundingSphere(bsphere);

        const flipV = true;
        const child: any = this.shaderBall;

        if (child) {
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

            // ---- Geometry fixes ----
            const geom = child.geometry;

            // UV generation / flipping
            if (!geom.attributes.uv) {
                const posCount = geom.attributes.position.count;
                const pos = geom.attributes.position.array;
                const uvs: number[] = [];

                for (let i = 0; i < posCount; i++) {
                    uvs.push((pos[i * 3] - bsphere.center.x) / bsphere.radius);
                    uvs.push((pos[i * 3 + 1] - bsphere.center.y) / bsphere.radius);
                }

                geom.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
            } else if (flipV) {
                const uvCount = geom.attributes.position.count;
                const uvs = geom.attributes.uv.array;
                for (let i = 0; i < uvCount; i++) {
                    uvs[i * 2 + 1] = 1.0 - uvs[i * 2 + 1];
                }
            }

            // Normals / tangents
            if (!geom.attributes.normal) {
                geom.computeVertexNormals();
            }
            if (!geom.attributes.tangent) {
                if (!geom.getIndex()) {
                    const tempGeom = geom.clone();
                    tempGeom.setIndex(Array.from({ length: geom.attributes.position.count }, (_, i) => i));
                    tempGeom.computeTangents();
                    if (tempGeom.attributes.tangent) {
                        geom.setAttribute('tangent', tempGeom.attributes.tangent);
                    }
                    tempGeom.dispose();
                } else {
                    geom.computeTangents();
                }
            }

            // MaterialX naming convention
            geom.attributes.i_position = geom.attributes.position;
            if (geom.attributes.normal) {
                geom.attributes.i_normal = geom.attributes.normal;
            }
            if (geom.attributes.tangent) {
                geom.attributes.i_tangent = geom.attributes.tangent;
            }
            if (geom.attributes.color) {
                geom.attributes.i_color_0 = geom.attributes.color;
            }
            if (geom.attributes.color_1) {
                geom.attributes.i_color_1 = geom.attributes.color_1;
            }
            if (geom.attributes.uv) {
                geom.attributes.i_texcoord_0 = geom.attributes.uv;
            }
            if (geom.attributes.uv1) {
                geom.attributes.i_texcoord_1 = geom.attributes.uv1;
            }
            if (geom.attributes.uv2) {
                geom.attributes.i_texcoord_2 = geom.attributes.uv2;
            }
        }
    }

    private onWindowResize(shaderBallContainer: ElementRef<HTMLDivElement>): void {
        if (!shaderBallContainer) {
            return;
        }

        const container = shaderBallContainer.nativeElement;
        const width = container.clientWidth;
        const height = container.clientHeight;

        this.camera.aspect = width / height;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(width, height);
    }

    clearScene(): void {
        if (this.shaderBall) {
            this.scene.remove(this.shaderBall);
            this.disposeObject3D(this.shaderBall);
        }

        this.render();
    }

    dispose(): void {
        this.clearScene();
        if (this.animateFrameId) {
            cancelAnimationFrame(this.animateFrameId);
        }
    }

    override ngOnDestroy(): void {
        this.dispose();
        super.ngOnDestroy();
    }
}
