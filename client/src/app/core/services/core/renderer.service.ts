import { inject, Injectable, NgZone } from '@angular/core';
import * as THREE from 'three';
import { WasmLoaderService } from '@services/core/wasm/wasm-loader.service';
import { setCanvasSize } from '@core/utils/canvas-utils';
import { WasmViewportApiService } from '@services/core/wasm/api/wasm-viewport-api.service';
import { WasmRenderingApiService } from '@services/core/wasm/api/wasm-rendering-api.service';

type ViewportRuntimeState = {
    canvas: HTMLCanvasElement;
    running: boolean;
    knownHandles: Set<number>;
    rafId: number | null;
};

@Injectable({ providedIn: 'root' })
export class RendererService {
    private device: GPUDevice | null = null;
    private readonly viewports = new Map<number, ViewportRuntimeState>();
    private readonly ngZone = inject(NgZone);
    private readonly wasmViewportApiService = inject(WasmViewportApiService);
    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly wasmRenderingApiService = inject(WasmRenderingApiService);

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
        });

        await this.wasmLoaderService.init(device, device.queue);

        const { ctx, format } = this.setupSurface(viewportId);
        this.updateResolutionFromElement(viewportId, container ?? canvas);

        this.wasmViewportApiService.setCanvasContext(viewportId, ctx, format, canvas.width, canvas.height);
        this.wasmViewportApiService.onCanvasResize(viewportId, canvas.width, canvas.height);

        this.installGlobalMeshBufferDispatcher();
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

    renderFrame(viewportId: number, camera: THREE.PerspectiveCamera): void {
        if (!this.viewports.has(viewportId)) {
            return;
        }

        camera.updateMatrixWorld();
        camera.updateProjectionMatrix();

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

    private installGlobalMeshBufferDispatcher(): void {
        if ((window as any).request_mesh_buffers) {
            return;
        }

        (window as any).request_mesh_buffers = (
            mesh_handle: number,
            vertex_count: number,
            index_count: number,
        ): void => {
            const device = this.device;
            if (!device) {
                console.error('request_mesh_buffers: device not ready');
                return;
            }

            const vcount = Math.max(1, Math.floor(vertex_count));
            const icount = Math.max(0, Math.floor(index_count));

            // eslint-disable-next-line no-bitwise
            const vertexUsage = GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST;

            // eslint-disable-next-line no-bitwise
            const indexUsage = GPUBufferUsage.STORAGE | GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST;

            const posBuf = device.createBuffer({
                size: vcount * 3 * 4,
                usage: vertexUsage,
            });

            const normBuf = device.createBuffer({
                size: vcount * 3 * 4,
                usage: vertexUsage,
            });

            const uvBuf = device.createBuffer({
                size: vcount * 2 * 4,
                usage: vertexUsage,
            });

            const tangentBuf = device.createBuffer({
                size: vcount * 3 * 4,
                usage: vertexUsage,
            });

            const indexBuf = device.createBuffer({
                size: Math.max(4, icount * 4),
                usage: indexUsage,
            });

            try {
                this.wasmRenderingApiService.setMeshBuffers(
                    mesh_handle,
                    posBuf,
                    normBuf,
                    uvBuf,
                    tangentBuf,
                    indexBuf,
                    vcount,
                    icount,
                );
            } catch (e) {
                console.error('set_mesh_buffers threw', e);
            }
        };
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
