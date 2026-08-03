import { EventEmitter, inject, Injectable } from '@angular/core';
import * as THREE from 'three/webgpu';
import { filter, firstValueFrom, Observable } from 'rxjs';

import { SceneCoreService } from './scene-core.service';
import { CameraControlsService } from '@services/core/camera-controls.service';
import { SceneHelpersService } from './scene-helpers.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';
import { SceneOutlinerService } from './scene-outliner.service';
import { OutlineEffectService } from '@services/selection/outline-effect.service';
import { KeyboardShortcutsService } from '@services/core/keyboard-shortcuts.service';
import { LoadSceneContext, SceneLoaderService } from './scene-loader.service';
import { SceneApiService } from '@services/scene/scene-api.service';
import { SceneSerializerService } from '@services/export/scene-serializer.service';
import { MaterialXWasmService } from '@core/domains/materialx/services/materialx-wasm.service';
import { MaterialXShaderService } from '@core/domains/materialx/services/materialx-shader.service';
import { RendererService } from '@services/core/renderer.service';
import { CanvasResizeService } from '@services/core/canvas-resize.service';
import { ViewportShadingService } from '@services/viewport-shading.service';
import { setCanvasSize } from '@core/utils/canvas-utils';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';

@Injectable({
    providedIn: 'root',
})
export class SceneFacadeService {
    private readyPromise: Promise<void> | null = null;
    private readonly initializedViewports = new Set<number>();

    private readonly sceneCoreService = inject(SceneCoreService);
    private readonly cameraControlsService = inject(CameraControlsService);
    private readonly sceneHelpersService = inject(SceneHelpersService);
    private readonly objectSelectionService = inject(ObjectSelectionService);
    private readonly sceneOutlinerService = inject(SceneOutlinerService);
    private readonly canvasResizeService = inject(CanvasResizeService);
    private readonly viewportShadingService = inject(ViewportShadingService);
    private readonly outlineEffectService = inject(OutlineEffectService);
    private readonly keyboardShortcutsService = inject(KeyboardShortcutsService);
    private readonly sceneLoaderService = inject(SceneLoaderService);
    private readonly sceneApiService = inject(SceneApiService);
    private readonly serializerService = inject(SceneSerializerService);
    private readonly materialXWasmService = inject(MaterialXWasmService);
    private readonly materialXShaderService = inject(MaterialXShaderService);
    private readonly rendererService = inject(RendererService);
    private readonly graphCoreService = inject(GraphCoreService);

    get sceneCore(): SceneCoreService {
        return this.sceneCoreService;
    }

    get cameraControls(): CameraControlsService {
        return this.cameraControlsService;
    }

    get sceneHelpers(): SceneHelpersService {
        return this.sceneHelpersService;
    }

    get objectSelection(): ObjectSelectionService {
        return this.objectSelectionService;
    }

    get sceneOutliner(): SceneOutlinerService {
        return this.sceneOutlinerService;
    }

    get outlineEffect(): OutlineEffectService {
        return this.outlineEffectService;
    }

    get keyboardShortcuts(): KeyboardShortcutsService {
        return this.keyboardShortcutsService;
    }

    get scene(): THREE.Scene {
        return this.sceneCoreService.scene;
    }

    get camera(): THREE.PerspectiveCamera {
        return this.sceneCoreService.camera;
    }

    get renderer(): THREE.WebGPURenderer {
        return this.sceneCoreService.renderer;
    }

    get sceneReady$(): Observable<boolean> {
        return this.sceneCoreService.sceneReady$;
    }

    get objectsDeleted(): EventEmitter<string[]> {
        return this.objectSelectionService.objectsDeleted;
    }

    async initializeAll(container: HTMLElement, viewportId: number): Promise<void> {
        if (this.initializedViewports.has(viewportId)) {
            return;
        }

        this.initializedViewports.add(viewportId);
        const isFirstViewport = this.initializedViewports.size === 1;

        this.keyboardShortcutsService.initializeKeyboardListeners(viewportId);

        if (!this.sceneCoreService.getSceneReady) {
            await this.sceneCoreService.initScene(container);
        } else if (isFirstViewport) {
            // Scene already initialised but the renderer canvas was detached when the previous viewport was destroyed.
            const rendererCanvas = this.sceneCoreService.renderer.domElement;
            if (!container.contains(rendererCanvas)) {
                container.appendChild(rendererCanvas);
            }
        }

        const overlayRenderer = this.sceneCoreService.renderer as any;
        const device = overlayRenderer.backend.device;

        const wasmCanvas = document.createElement('canvas');
        wasmCanvas.style.position = 'absolute';
        wasmCanvas.style.inset = '0';
        wasmCanvas.style.display = 'block';
        wasmCanvas.style.zIndex = '1';
        wasmCanvas.style.background = 'transparent';
        wasmCanvas.style.pointerEvents = 'none';
        wasmCanvas.style.touchAction = 'none';

        if (!container.style.position) {
            container.style.position = 'relative';
        }
        container.prepend(wasmCanvas);

        const overlayCanvas = overlayRenderer.domElement as HTMLCanvasElement;
        overlayCanvas.style.position = 'absolute';
        overlayCanvas.style.inset = '0';
        overlayCanvas.style.display = 'block';
        overlayCanvas.style.zIndex = '2';
        overlayCanvas.style.pointerEvents = 'auto';
        overlayCanvas.style.background = 'transparent';

        this.canvasResizeService.observe(container).subscribe(({ width, height }) => {
            if (!width || !height) {
                return;
            }

            if (isFirstViewport) {
                try {
                    this.sceneCoreService.renderer.setSize(width, height, false);
                    overlayCanvas.style.width = `${width}px`;
                    overlayCanvas.style.height = `${height}px`;
                } catch {
                    /* ignore */
                }

                const camera = this.sceneCoreService.camera;
                camera.aspect = width / Math.max(1, height);
                camera.updateProjectionMatrix();
            }

            setCanvasSize(wasmCanvas, width, height);
            try {
                this.rendererService.updateResolution(viewportId, width, height);
            } catch {
                /* ignore */
            }
        });

        await this.rendererService.initWithDevice(viewportId, device, wasmCanvas, container);
        await this.viewportShadingService.initMatcap();

        this.cameraControlsService.initControls(viewportId, container);

        await this.sceneHelpersService.updateGrid();
        this.objectSelectionService.initialize();
        await this.initializeOutlineEffects(container);
        // await this.ensureWasmReady();
        await this.graphCoreService.ensureSchemaLoaded();
    }

    ensureWasmReady(): Promise<void> {
        if (!this.readyPromise) {
            this.readyPromise = (async () => {
                try {
                    await this.materialXWasmService.initialize();
                } catch (e) {
                    this.readyPromise = null;
                    throw e;
                }
            })();
        }
        return this.readyPromise;
    }

    async initializeOutlineEffects(container: HTMLElement): Promise<void> {
        this.sceneReady$.subscribe(async (ready) => {
            if (ready) {
                this.updateSceneTree();
            }
        });
    }

    updateSceneTree(): void {
        this.sceneOutlinerService.resetGlobalStateTracking();
        this.sceneOutlinerService.buildSceneTree(this.scene);
    }

    async render(): Promise<void> {
        await this.sceneCoreService.render();
    }

    dispose(): void {
        this.objectSelectionService.clearSelection();
        this.cameraControlsService.dispose();
        this.sceneCoreService.dispose();
    }

    async getRemoteHead(sceneId: string): Promise<string | null | undefined> {
        const resp = await this.sceneApiService.getScene(sceneId);
        if (!resp.head_commit) {
            return null;
        }
        this.scene.userData['headCommitId'] = resp.head_commit;
        return resp.head_commit;
    }

    prepareLocalEmptyScene(name?: string): void {
        (this.scene as any).userData = (this.scene as any).userData || {};
        (this.scene as any).userData.editorId ||= `scene-${Date.now().toString(36)}`;
        if (name) {
            (this.scene as any).userData.name = name;
        }

        this.sceneHelpers.updateGrid();

        if (this.sceneCore && (this.sceneCore as any).renderer) {
            this.render();
            this.updateSceneTree?.();
        }
    }

    async createWorkingSnapshot(sceneId: string, message = 'Working changes') {
        await firstValueFrom(this.sceneReady$.pipe(filter((r) => r)));

        const { document } = await this.serializerService.serializeScene(sceneId);

        return this.sceneApiService.createWorkingSnapshot(sceneId, {
            snapshot: document,
            message,
        });
    }

    async commitWorkingSnapshot(sceneId: string, workingSnapshotId: string, message = 'Commit changes') {
        const result = await this.sceneApiService.commitWorkingSnapshot(sceneId, {
            working_snapshot_id: workingSnapshotId,
            message,
        });
        this.scene.userData['headCommitId'] = result.commit_id;
        return result;
    }

    async createAndPersistEmptyScene(opts?: { sceneId?: string; name?: string } | string) {
        let providedSceneId: string | undefined;
        let providedName = 'Untitled Scene';

        if (typeof opts === 'string') {
            providedName = opts;
        } else if (opts && typeof opts === 'object') {
            providedSceneId = opts.sceneId;
            if (opts.name) {
                providedName = opts.name;
            }
        }

        this.prepareLocalEmptyScene(providedName);

        let created: { scene_id: string };
        if (providedSceneId) {
            created = { scene_id: providedSceneId };
        } else {
            created = await this.sceneApiService.createScene({ name: providedName });
        }

        const workingSnapshot = await this.createWorkingSnapshot(created.scene_id, 'Initial commit');
        await this.commitWorkingSnapshot(created.scene_id, workingSnapshot.working_snapshot_id, 'Initial commit');

        this.scene.userData['sceneId'] = created.scene_id;
        return { scene_id: created.scene_id };
    }

    async loadScene(sceneId: string, loadWorkingSnapshot = true): Promise<void> {
        const context: LoadSceneContext = {
            scene: this.scene,
            disposeObjectRecursive: this.disposeObjectRecursive.bind(this),
            render: this.render.bind(this),
            updateSceneTree: this.updateSceneTree.bind(this),
        };
        //
        // try {
        //     await this.ensureWasmReady();
        // } catch (e) {
        //     console.warn('MaterialX WASM not ready - skipping MaterialX assign', e);
        // }

        return this.sceneLoaderService.loadScene(sceneId, context, loadWorkingSnapshot);
    }

    private disposeObjectRecursive(obj: THREE.Object3D): void {
        obj.traverse((o: any) => {
            if (o.isMesh) {
                if (o.geometry) {
                    try {
                        o.geometry.dispose();
                    } catch {
                        /*empty*/
                    }
                }

                const materials = Array.isArray(o.material) ? o.material : [o.material];
                materials.forEach((mat: any) => {
                    if (!mat) {
                        return;
                    }
                    const texKeys = [
                        'map',
                        'alphaMap',
                        'aoMap',
                        'bumpMap',
                        'normalMap',
                        'displacementMap',
                        'roughnessMap',
                        'metalnessMap',
                        'emissiveMap',
                        'envMap',
                        'matcap',
                    ];
                    texKeys.forEach((k) => {
                        if (mat[k] && mat[k] instanceof THREE.Texture) {
                            try {
                                mat[k].dispose();
                            } catch {
                                /* empty */
                            }
                        }
                    });
                    try {
                        mat.dispose();
                    } catch {
                        /* empty */
                    }
                });
            }
        });
    }

    disposeViewport(viewportId: number, container: HTMLElement): void {
        this.canvasResizeService.unobserve(container);
        this.rendererService.stopLoop(viewportId);
        this.rendererService.disposeViewport(viewportId);
        this.cameraControlsService.disposeViewport(viewportId);
        this.initializedViewports.delete(viewportId);
    }
}
