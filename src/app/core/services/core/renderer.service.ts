import { inject, Injectable, NgZone, signal } from '@angular/core';
import * as THREE from 'three';
import { WasmLoaderService } from '@services/core/wasm-loader.service';
import { setCanvasSize } from '@core/utils/canvas-utils';

@Injectable({ providedIn: 'root' })
export class RendererService {
  private device: GPUDevice | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private wasm: any = null;
  private running = false;

  private readonly _knownHandles = new Set<number>();
  readonly meshRegistered = signal<Set<number>>(new Set());

  private readonly ngZone = inject(NgZone);
  private readonly wasmLoaderService = inject(WasmLoaderService);

  async initWithDevice(device: GPUDevice, canvas: HTMLCanvasElement, container?: HTMLElement): Promise<void> {
    this.device = device;
    this.canvas = canvas;

    const ctx = canvas.getContext('webgpu') as GPUCanvasContext | null;
    if (!ctx) {
      throw new Error('WebGPU context not available');
    }

    const format = navigator.gpu.getPreferredCanvasFormat();

    await this.wasmLoaderService.init(device, device.queue);
    this.wasm = this.wasmLoaderService.getModule();

    this.updateResolutionFromElement(container ?? canvas);

    ctx.configure({ device, format, alphaMode: 'premultiplied' });

    if (this.wasm?.set_canvas_context) {
      this.wasm.set_canvas_context(ctx, format, canvas.width, canvas.height);
    }

    this.registerMeshBufferCallback();
  }

  private registerMeshBufferCallback(): void {
    (window as any).request_mesh_buffers = (mesh_handle: number, vertex_count: number, index_count: number): void => {
      if (!this.device || !this.wasm) {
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

      if (typeof this.wasm.set_mesh_buffers === 'function') {
        try {
          this.wasm.set_mesh_buffers(mesh_handle, posBuf, normBuf, uvBuf, indexBuf, vcount, icount);
        } catch (e) {
          console.error('wasm.set_mesh_buffers threw', e);
        }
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

    const ctx = this.canvas.getContext('webgpu') as GPUCanvasContext | null;
    if (!ctx) {
      return;
    }

    ctx.configure({
      device: this.device!,
      format: navigator.gpu.getPreferredCanvasFormat(),
      alphaMode: 'premultiplied',
    });

    this.wasm?.on_canvas_resize?.(pixelWidth, pixelHeight);
  }

  updateResolution(width: number, height: number): void {
    if (!this.canvas || !this.device) {
      return;
    }

    setCanvasSize(this.canvas, Math.max(1, Math.floor(width)), Math.max(1, Math.floor(height)));

    const ctx = this.canvas.getContext('webgpu') as unknown as GPUCanvasContext | null;
    if (!ctx) {
      return;
    }

    ctx.configure({
      device: this.device,
      format: navigator.gpu.getPreferredCanvasFormat(),
      alphaMode: 'premultiplied',
    });

    try {
      this.wasm?.on_canvas_resize?.(this.canvas.width, this.canvas.height);
    } catch {
      // optional hook
    }
  }

  getCanvas(): HTMLCanvasElement {
    if (!this.canvas) {
      throw new Error('RendererService: canvas not initialized');
    }
    return this.canvas;
  }

  renderFrame(camera: THREE.PerspectiveCamera): void {
    if (!this.wasm) {
      return;
    }

    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();

    if (typeof this.wasm.render_frame === 'function') {
      this.wasm.render_frame(
        new Float32Array(camera.projectionMatrix.elements),
        new Float32Array(camera.matrixWorldInverse.elements),
      );
    }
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
    try {
      this.wasm?.dispose?.();
    } catch {
      /* ignore */
    }
    this._knownHandles.clear();
    this.meshRegistered.set(new Set());
    this.canvas = null;
    this.wasm = null;
    this.device = null;
  }
}
