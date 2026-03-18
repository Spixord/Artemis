import { inject, Injectable, NgZone, signal } from '@angular/core';
import * as THREE from 'three';
import { WasmLoaderService } from '@core/domains/modeling/services/wasm-loader.service';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { GraphModelService } from '@core/domains/geometry/services/graph-model.service';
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
  private readonly graphCoreService = inject(GraphCoreService);
  private readonly graphModelService = inject(GraphModelService);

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

    ctx.configure({
      device,
      format,
      alphaMode: 'premultiplied',
    });

    if (this.wasm?.set_canvas_context) {
      this.wasm.set_canvas_context(ctx, format, canvas.width, canvas.height);
    }
  }

  private updateResolutionFromElement(element: HTMLElement): void {
    if (!this.canvas || !this.device) {
      return;
    }

    const rect = element.getBoundingClientRect();

    const pixelWidth = Math.max(1, Math.floor(rect.width));
    const pixelHeight = Math.max(1, Math.floor(rect.height));

    if (this.canvas.width === pixelWidth && this.canvas.height === pixelHeight) {
      return; // no change
    }

    this.canvas.width = pixelWidth;
    this.canvas.height = pixelHeight;

    const ctx = this.canvas.getContext('webgpu') as GPUCanvasContext | null;
    if (!ctx) {
      return;
    }

    const format = navigator.gpu.getPreferredCanvasFormat();

    ctx.configure({
      device: this.device,
      format,
      alphaMode: 'premultiplied',
    });

    this.wasm?.on_canvas_resize?.(pixelWidth, pixelHeight);
  }

  updateResolution(width: number, height: number): void {
    if (!this.canvas || !this.device) {
      return;
    }

    const cssWidth = Math.max(1, Math.floor(width));
    const cssHeight = Math.max(1, Math.floor(height));

    setCanvasSize(this.canvas, cssWidth, cssHeight);

    const ctx = this.canvas.getContext('webgpu') as unknown as GPUCanvasContext | null;
    if (!ctx) {
      return;
    }

    const format = navigator.gpu.getPreferredCanvasFormat();
    ctx.configure({
      device: this.device,
      format,
      alphaMode: 'premultiplied',
    });

    try {
      if (this.wasm && typeof this.wasm.on_canvas_resize === 'function') {
        this.wasm.on_canvas_resize(this.canvas.width, this.canvas.height);
      }
    } catch (e) {
      // swallow; optional hook
    }
  }

  async executeGraphForObject(objectUuid: string, scene: THREE.Scene): Promise<void> {
    if (!this.wasm) {
      throw new Error('wasm missing');
    }
    if (!this.device) {
      throw new Error('device missing');
    }

    const graph = this.graphCoreService.getGraphForObject('Geometry', objectUuid) ?? this.graphCoreService.currentGraph;
    const graphJson = this.graphModelService.serializeGraphForWasm(graph);

    const tapeJson: string = this.wasm.compile_graph(graphJson);
    if (!tapeJson) {
      throw new Error('compile_graph returned empty');
    }

    (window as any).request_mesh_buffers = (mesh_handle: number, vertex_count: number, index_count: number): void => {
      if (!this.device || !this.wasm) {
        console.error('request_mesh_buffers called before device/wasm ready');
        return;
      }

      const vcount = Math.max(1, Math.floor(vertex_count));
      const icount = Math.max(0, Math.floor(index_count));

      // sizes in bytes
      const posSize = vcount * 3 * 4;
      const normSize = vcount * 3 * 4;
      const uvSize = vcount * 2 * 4;
      const indexSize = icount * 4;

      const posBuf = this.device.createBuffer({
        size: posSize,
        // eslint-disable-next-line no-bitwise
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      const normBuf = this.device.createBuffer({
        size: normSize,
        // eslint-disable-next-line no-bitwise
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      const uvBuf = this.device.createBuffer({
        size: uvSize,
        // eslint-disable-next-line no-bitwise
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      const indexBuf = this.device.createBuffer({
        size: Math.max(1, indexSize),
        // eslint-disable-next-line no-bitwise
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
      });

      if (typeof this.wasm.set_mesh_buffers === 'function') {
        try {
          this.wasm.set_mesh_buffers(mesh_handle, posBuf, normBuf, uvBuf, indexBuf, vcount, icount);
        } catch (e) {
          console.error('wasm.set_mesh_buffers threw', e);
        }
      } else {
        console.error('wasm.set_mesh_buffers not available');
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

    if (typeof this.wasm.run_tape === 'function') {
      this.wasm.run_tape(tapeJson);
    } else {
      throw new Error('wasm.run_tape not available');
    }
  }

  renderFrame(camera: THREE.PerspectiveCamera): void {
    if (!this.wasm) {
      return;
    }

    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();

    const proj = new Float32Array(camera.projectionMatrix.elements);
    const view = new Float32Array(camera.matrixWorldInverse.elements);

    if (this.wasm && typeof this.wasm.render_frame === 'function') {
      this.wasm.render_frame(proj, view);
    } else {
      throw new Error('render_frame does not exist on wasm module');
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
        } catch (err) {
          // console.error('renderFrame error', err);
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
      if (this.wasm && typeof this.wasm.dispose === 'function') {
        this.wasm.dispose();
      }
    } catch {
      /* ignore disposal errors */
    }

    this._knownHandles.clear();

    this.meshRegistered.set(new Set());

    this.canvas = null;
    this.wasm = null;
    this.device = null;
  }
}
