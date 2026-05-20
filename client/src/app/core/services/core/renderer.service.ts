import { inject, Injectable, NgZone, signal } from '@angular/core';
import * as THREE from 'three';
import { WasmLoaderService } from '@services/core/wasm-loader.service';
import { setCanvasSize } from '@core/utils/canvas-utils';

@Injectable({ providedIn: 'root' })
export class RendererService {
    private device: GPUDevice | null = null;
    private canvas: HTMLCanvasElement | null = null;
    private running = false;

    private readonly _knownHandles = new Set<number>();
    readonly meshRegistered = signal<Set<number>>(new Set());

    private readonly ngZone = inject(NgZone);
    private readonly wasmLoaderService = inject(WasmLoaderService);

    async initWithDevice(device: GPUDevice, canvas: HTMLCanvasElement, container?: HTMLElement): Promise<void> {
        this.device = device;
        this.canvas = canvas;

        await this.wasmLoaderService.init(device, device.queue);

        const { ctx, format } = this.setupSurface();
        this.updateResolutionFromElement(container ?? canvas);

        this.wasmLoaderService.setCanvasContext(ctx, format, this.canvas.width, this.canvas.height);
        this.wasmLoaderService.onCanvasResize(this.canvas.width, this.canvas.height);

        this.registerMeshBufferCallback();
    }

    private registerMeshBufferCallback(): void {
        (window as any).request_mesh_buffers = (
            mesh_handle: number,
            vertex_count: number,
            index_count: number,
        ): void => {
            if (!this.device) {
                console.error('request_mesh_buffers: device/wasm not ready');
                return;
            }

            const vcount = Math.max(1, Math.floor(vertex_count));
            const icount = Math.max(0, Math.floor(index_count));

            const posBuf = this.device.createBuffer({
                size: vcount * 3 * 4,
                // eslint-disable-next-line no-bitwise
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
            });
            const normBuf = this.device.createBuffer({
                size: vcount * 3 * 4,
                // eslint-disable-next-line no-bitwise
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
            });
            const uvBuf = this.device.createBuffer({
                size: vcount * 2 * 4,
                // eslint-disable-next-line no-bitwise
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
            });
            const indexBuf = this.device.createBuffer({
                size: Math.max(4, icount * 4),
                // eslint-disable-next-line no-bitwise
                usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
            });

            try {
                this.wasmLoaderService.setMeshBuffers(mesh_handle, posBuf, normBuf, uvBuf, indexBuf, vcount, icount);
            } catch (e) {
                console.error('wasm.set_mesh_buffers threw', e);
            }

            if (!this._knownHandles.has(mesh_handle)) {
                this._knownHandles.add(mesh_handle);
                this.meshRegistered.update((prev) => {
                    const next = new Set(prev);
                    next.add(mesh_handle);
                    return next;
                });
            }
        };
    }

    private setupSurface(): { ctx: GPUCanvasContext; format: GPUTextureFormat } {
        if (!this.canvas || !this.device) {
            throw new Error('Renderer not initialized');
        }

        const ctx = this.canvas.getContext('webgpu') as GPUCanvasContext | null;
        if (!ctx) {
            throw new Error('WebGPU context not available');
        }

        const format = navigator.gpu.getPreferredCanvasFormat();

        ctx.configure({
            device: this.device,
            format,
            alphaMode: 'premultiplied',
        });

        return { ctx, format };
    }

    private updateResolutionFromElement(element: HTMLElement): void {
        if (!this.canvas || !this.device) {
            return;
        }

        const rect = element.getBoundingClientRect();
        const pixelWidth = Math.max(1, Math.floor(rect.width));
        const pixelHeight = Math.max(1, Math.floor(rect.height));

        if (this.canvas.width === pixelWidth && this.canvas.height === pixelHeight) {
            return;
        }

        this.canvas.width = pixelWidth;
        this.canvas.height = pixelHeight;
    }

    updateResolution(width: number, height: number): void {
        if (!this.canvas || !this.device) {
            return;
        }

        setCanvasSize(this.canvas, Math.max(1, Math.floor(width)), Math.max(1, Math.floor(height)));

        this.wasmLoaderService.onCanvasResize(this.canvas.width, this.canvas.height);
    }

    getCanvas(): HTMLCanvasElement {
        if (!this.canvas) {
            throw new Error('RendererService: canvas not initialized');
        }
        return this.canvas;
    }

    renderFrame(camera: THREE.PerspectiveCamera): void {
        camera.updateMatrixWorld();
        camera.updateProjectionMatrix();

        this.wasmLoaderService.renderFrame(
            new Float32Array(camera.projectionMatrix.elements),
            new Float32Array(camera.matrixWorldInverse.elements),
        );
    }

    startLoop(camera: THREE.PerspectiveCamera): void {
        if (this.running) {
            return;
        }
        this.running = true;
        this.ngZone.runOutsideAngular(() => {
            const tick = (): void => {
                if (!this.running) {
                    return;
                }
                try {
                    this.renderFrame(camera);
                } catch {
                    /* swallow */
                }
                requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
        });
    }

    stopLoop(): void {
        this.running = false;
    }

    dispose(): void {
        this.stopLoop();
        this._knownHandles.clear();
        this.meshRegistered.set(new Set());
        this.canvas = null;
        this.device = null;
    }
}
