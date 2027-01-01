import {
    AfterViewInit,
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    inject,
    OnDestroy,
    ViewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import * as THREE from 'three/webgpu';
import { MaterialXShaderService } from '@core/domains/materialx/services/materialx-shader.service';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ShaderBallUtilsService } from '@core/domains/materialx/services/shader-ball-utils.service';
import { startWith } from 'rxjs';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-shader-ball',
    standalone: true,
    imports: [CommonModule],
    templateUrl: './shader-ball.component.html',
})
export class ShaderBallComponent implements AfterViewInit, OnDestroy {
    @ViewChild('shaderBallContainer', { static: true })
    shaderBallContainer!: ElementRef<HTMLDivElement>;
    private resizeObserver?: ResizeObserver;
    private resizeTimeout?: number;

    private readonly materialXShaderService = inject(MaterialXShaderService);
    private readonly shaderBallUtilsService = inject(ShaderBallUtilsService);

    async ngAfterViewInit(): Promise<void> {
        await this.shaderBallUtilsService.initShaderBallViewer(this.shaderBallContainer);
        await this.loadShaderBallGeometry();
        this.setupResizeObserver();
    }

    private setupResizeObserver(): void {
        const container = this.shaderBallContainer.nativeElement;
        this.resizeObserver = new ResizeObserver(() => {
            if (this.resizeTimeout) {
                clearTimeout(this.resizeTimeout);
            }
            this.resizeTimeout = window.setTimeout(() => {
                this.shaderBallUtilsService.handleResize(container);
            }, 50);
        });
        this.resizeObserver.observe(container);
    }

    private async loadShaderBallGeometry(): Promise<void> {
        try {
            if (!this.materialXShaderService.shaderBall) {
                const loader = new GLTFLoader();
                const gltf = await new Promise<any>((resolve, reject) => {
                    loader.load(
                        'assets/geometry/shaderball.glb',
                        (gltf) => resolve(gltf),
                        undefined,
                        (error) => reject(error),
                    );
                });

                const loadedObject = gltf.scene;

                // Process the loaded geometry
                const modelMesh = loadedObject.children[0];
                modelMesh.name = 'ShaderBall';
                (modelMesh as any).userData['isShaderBall'] = true;

                if (modelMesh instanceof THREE.Mesh) {
                    this.materialXShaderService.disposeMaterial(modelMesh);
                    modelMesh.userData['isShaderBall'] = true;
                    const defaultMaterial = this.materialXShaderService.materialXCache.get('M_Default');

                    if (defaultMaterial) {
                        modelMesh.material = defaultMaterial;
                        modelMesh.material.needsUpdate = true;
                    }
                }
                this.materialXShaderService.setShaderBall(modelMesh);
            } else {
                this.materialXShaderService.setCurrentMesh(this.materialXShaderService.shaderBall);
            }

            const mesh = this.materialXShaderService.shaderBall;
            this.shaderBallUtilsService.shaderBall = mesh;
            this.shaderBallUtilsService.scene.add(mesh);
            // Center and scale the object
            const box = new THREE.Box3().setFromObject(mesh);
            const center = box.getCenter(new THREE.Vector3());
            const size = box.getSize(new THREE.Vector3());
            const maxSize = Math.max(size.x, size.y, size.z);
            const scale = 2 / maxSize;

            mesh.position.sub(center);
            mesh.scale.setScalar(scale);
            this.shaderBallUtilsService.controls.update();
            this.materialXShaderService.setAssignMaterial('ShaderBall_shaderball_default', '/geo/ShaderBall/*');
            this.loadCurrentMaterial();
        } catch (error) {
            console.warn('Failed to load shaderball, using fallback geometry:', error);
        }
    }

    private loadCurrentMaterial(): void {
        this.materialXShaderService.currentMaterial$
            .pipe(startWith(this.materialXShaderService.shaderBall.material))
            .subscribe({
                next: (material: any) => {
                    const child = this.shaderBallUtilsService.shaderBall;

                    if (!(material instanceof THREE.NodeMaterial) || !(child instanceof THREE.Mesh)) {
                        return;
                    }

                    if (child.material !== material) {
                        this.materialXShaderService.disposeMaterial(child);
                        child.material = material;
                    }

                    child.material.needsUpdate = true;

                    this.shaderBallUtilsService.render();
                },
            });
    }

    ngOnDestroy(): void {
        if (this.resizeTimeout) {
            clearTimeout(this.resizeTimeout);
        }
        if (this.resizeObserver) {
            this.resizeObserver.disconnect();
        }
    }
}
