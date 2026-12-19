import { inject, Injectable, NgZone } from '@angular/core';
import * as THREE from 'three';
import { WasmLoaderService } from '@services/core/wasm/wasm-loader.service';
import { setCanvasSize } from '@core/utils/canvas-utils';
import { WasmViewportApiService } from '@services/core/wasm/api/wasm-viewport-api.service';
import { WasmRenderingApiService } from '@services/core/wasm/api/wasm-rendering-api.service';
import { WasmFrameBridgeService } from '@services/core/wasm/wasm-frame-bridge.service';
import { CameraControlsService } from '@services/core/camera-controls.service';

// Grid cell size is distance * 0.05, snapped to 1-2-5 steps
const GRID_CELLS_PER_DISTANCE = 0.05;

function niceStep(x: number): number {
    const exp = 10 ** Math.floor(Math.log10(x));
    const m = x / exp;
    return (m < 1.414 ? 1 : m < 3.162 ? 2 : m < 7.071 ? 5 : 10) * exp;
}

type ViewportRuntimeState = {
    canvas: HTMLCanvasElement;
    running: boolean;
    knownHandles: Set<number>;
    rafId: number | null;
    gridScale: number;
};

@Injectable({ providedIn: 'root' })
export class RendererService {
    private device: GPUDevice | null = null;
    private readonly viewports = new Map<number, ViewportRuntimeState>();
    private readonly ngZone = inject(NgZone);
    private readonly wasmViewportApiService = inject(WasmViewportApiService);
    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly wasmRenderingApiService = inject(WasmRenderingApiService);
    private readonly wasmFrameBridgeService = inject(WasmFrameBridgeService);
    private readonly cameraControlsService = inject(CameraControlsService);

    async initWithDevice(
        viewportId: number,
        device: GPUDevice,
        canvas: HTMLCanvasElement,
        container?: HTMLElement,
    ): Promise<void> {
        this.device = device;

        this.viewports.set(viewportId, {
            canvas,
            running: false,
            knownHandles: new Set<number>(),
            rafId: null,
            gridScale: 0,
        });

        await this.wasmLoaderService.init(device, device.queue);

        const { ctx, format } = this.setupSurface(viewportId);
        this.updateResolutionFromElement(viewportId, container ?? canvas);

        this.wasmViewportApiService.setCanvasContext(viewportId, ctx, format, canvas.width, canvas.height);
        this.wasmViewportApiService.onCanvasResize(viewportId, canvas.width, canvas.height);
    }

    updateResolution(viewportId: number, width: number, height: number): void {
        const state = this.viewports.get(viewportId);
        if (!state) {
            return;
        }

        setCanvasSize(state.canvas, Math.max(1, Math.floor(width)), Math.max(1, Math.floor(height)));
        this.wasmViewportApiService.onCanvasResize(viewportId, state.canvas.width, state.canvas.height);
    }

    getCanvas(viewportId: number): HTMLCanvasElement {
        const state = this.viewports.get(viewportId);
        if (!state) {
            throw new Error(`RendererService: canvas not initialized for viewport ${viewportId}`);
        }
        return state.canvas;
    }

    private updateGridScale(viewportId: number, state: ViewportRuntimeState, camera: THREE.PerspectiveCamera): void {
        const controls = this.cameraControlsService.getControls(viewportId);
        const distance = controls ? camera.position.distanceTo(controls.target) : camera.position.length();
        const scale = niceStep(Math.max(distance, 1e-3) * GRID_CELLS_PER_DISTANCE);

        if (scale === state.gridScale) {
            return;
        }

        state.gridScale = scale;
        this.wasmViewportApiService.setGridScale(viewportId, scale);
    }

    frameBounds(viewportId: number, camera: THREE.PerspectiveCamera, bounds: Float32Array): void {
        const controls = this.cameraControlsService.getControls(viewportId);
        if (!controls) {
            return;
        }

        const min = new THREE.Vector3(bounds[0], bounds[1], bounds[2]);
        const max = new THREE.Vector3(bounds[3], bounds[4], bounds[5]);
        const center = min.clone().add(max).multiplyScalar(0.5);
        const radius = Math.max(min.distanceTo(max) * 0.5, 1e-3);

        const vFov = THREE.MathUtils.degToRad(camera.fov);
        const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
        const distance = (radius / Math.sin(Math.min(vFov, hFov) / 2)) * 1.1;

        const dir = camera.position.clone().sub(controls.target).normalize();

        controls.target.copy(center);
        camera.position.copy(center).addScaledVector(dir, distance);
        controls.update();
    }

    renderFrame(viewportId: number, camera: THREE.PerspectiveCamera): void {
        const state = this.viewports.get(viewportId);
        if (!state) {
            return;
        }

        camera.updateMatrixWorld();
        camera.updateProjectionMatrix();

        this.updateGridScale(viewportId, state, camera);
        this.wasmFrameBridgeService.syncScene(viewportId);

        this.wasmRenderingApiService.renderFrame(
            viewportId,
            new Float32Array(camera.projectionMatrix.elements),
            new Float32Array(camera.matrixWorldInverse.elements),
        );
    }

    startLoop(viewportId: number, camera: THREE.PerspectiveCamera): void {
        const state = this.viewports.get(viewportId);
        if (!state || state.running) {
            return;
        }

        state.running = true;

        this.ngZone.runOutsideAngular(() => {
            const tick = (): void => {
                const current = this.viewports.get(viewportId);
                if (!current?.running) {
                    return;
                }

                try {
                    this.renderFrame(viewportId, camera);
                } catch {
                    // ignore one-frame render failures
                }

                current.rafId = requestAnimationFrame(tick);
            };

            state.rafId = requestAnimationFrame(tick);
        });
    }

    stopLoop(viewportId: number): void {
        const state = this.viewports.get(viewportId);
        if (!state) {
            return;
        }

        state.running = false;

        if (state.rafId !== null) {
            cancelAnimationFrame(state.rafId);
            state.rafId = null;
        }
    }

    disposeViewport(viewportId: number): void {
        const state = this.viewports.get(viewportId);
        if (state) {
            state.running = false;
            if (state.rafId !== null) {
                cancelAnimationFrame(state.rafId);
            }
            state.knownHandles.clear();
        }

        this.viewports.delete(viewportId);
    }

    private setupSurface(viewportId: number): { ctx: GPUCanvasContext; format: GPUTextureFormat } {
        const state = this.viewports.get(viewportId);
        if (!state) {
            throw new Error(`RendererService: viewport ${viewportId} not initialized`);
        }

        const ctx = state.canvas.getContext('webgpu') as GPUCanvasContext | null;
        if (!ctx) {
            throw new Error(`RendererService: WebGPU context not available for viewport ${viewportId}`);
        }

        const format = navigator.gpu.getPreferredCanvasFormat();
        if (!this.device) {
            throw new Error('RendererService: device not initialized');
        }

        ctx.configure({
            device: this.device,
            format,
            alphaMode: 'premultiplied',
        });

        return { ctx, format };
    }

    private updateResolutionFromElement(viewportId: number, element: HTMLElement): void {
        const state = this.viewports.get(viewportId);
        if (!state) {
            return;
        }

        const rect = element.getBoundingClientRect();
        const pixelWidth = Math.max(1, Math.floor(rect.width));
        const pixelHeight = Math.max(1, Math.floor(rect.height));

        if (state.canvas.width === pixelWidth && state.canvas.height === pixelHeight) {
            return;
        }

        state.canvas.width = pixelWidth;
        state.canvas.height = pixelHeight;
    }
}
