import { inject, Injectable, NgZone } from '@angular/core';
import * as THREE from 'three';
import { WasmLoaderService } from '@core/domains/modeling/services/wasm-loader.service';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { GraphModelService } from '@core/domains/geometry/services/graph-model.service';
import { setCanvasSize } from '@core/utils/canvas-utils';

type AllocDesc = {
  op_index: number;
  reg: number;
  mesh_handle: number;
  vertex_count: number;
  index_count: number;
};

@Injectable({ providedIn: 'root' })
export class RendererService {
  private device: GPUDevice | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private wasm: any = null;
  private meshMap = new Map<number, { object3d: THREE.Object3D; vertex_count: number }>();
  private running = false;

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

    const allocsJson: string = this.wasm.allocate_resources_for_tape(tapeJson);
    const allocs: AllocDesc[] = JSON.parse(allocsJson ?? '[]');

    for (const a of allocs) {
      const { mesh_handle, vertex_count, index_count } = a;

      const posBuf = this.device.createBuffer({
        size: vertex_count * 3 * 4,
        // eslint-disable-next-line no-bitwise
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      const normBuf = this.device.createBuffer({
        size: vertex_count * 3 * 4,
        // eslint-disable-next-line no-bitwise
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      const uvBuf = this.device.createBuffer({
        size: vertex_count * 2 * 4,
        // eslint-disable-next-line no-bitwise
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
      });
      const indexBuf = this.device.createBuffer({
        size: index_count * 4,
        // eslint-disable-next-line no-bitwise
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
      });

      if (typeof this.wasm.set_mesh_buffers === 'function') {
        this.wasm.set_mesh_buffers(mesh_handle, posBuf, normBuf, uvBuf, indexBuf, vertex_count, index_count);
      }

      const proxy = new THREE.Object3D();
      proxy.name = `wasm_mesh_${mesh_handle}`;
      scene.add(proxy);
      this.meshMap.set(mesh_handle, { object3d: proxy, vertex_count });
    }

    if (typeof this.wasm.run_tape === 'function') {
      this.wasm.run_tape(tapeJson);
    } else {
      throw new Error('wasm.run_tape not available');
    }
  }

  /**
   * Prepare per-frame uniforms and call wasm render.
   */
  renderFrame(camera: THREE.PerspectiveCamera): void {
    if (!this.wasm) {
      return;
    }

    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();

    const proj = new Float32Array(camera.projectionMatrix.elements);
    const view = new Float32Array(camera.matrixWorldInverse.elements);

    for (const [handle, meta] of this.meshMap.entries()) {
      const mat = new Float32Array(meta.object3d.matrixWorld.elements);
      if (typeof this.wasm.update_model_matrix === 'function') {
        this.wasm.update_model_matrix(handle, mat);
      } else {
        throw new Error('update_model_matrix does not exist on wasm module');
      }
    }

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

    for (const [, meta] of this.meshMap.entries()) {
      try {
        if (meta.object3d.parent) {
          meta.object3d.parent.remove(meta.object3d);
        }
      } catch {
        /* ignore */
      }
    }
    this.meshMap.clear();

    this.canvas = null;
    this.wasm = null;
    this.device = null;
  }
}
