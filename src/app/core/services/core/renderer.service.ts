import { inject, Injectable, NgZone } from '@angular/core';
import * as THREE from 'three';
import { WasmLoaderService } from '@core/domains/modeling/services/wasm-loader.service';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { GraphModelService } from '@core/domains/geometry/services/graph-model.service';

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

  async initWithDevice(device: GPUDevice, canvas: HTMLCanvasElement): Promise<void> {
    this.device = device;
    this.canvas = canvas;

    const ctx = this.canvas.getContext('webgpu');

    if (!ctx) {
      throw new Error("Can't find canvas context");
    }

    const format = navigator.gpu.getPreferredCanvasFormat?.() || 'bgra8unorm';
    ctx.configure({ device, format });

    await this.wasmLoaderService.init(device, device.queue);
    this.wasm = this.wasmLoaderService.getModule();

    if (this.wasm && typeof this.wasm.set_canvas_context === 'function') {
      this.wasm.set_canvas_context(ctx, format);
    }
  }

  updateResolution(width: number, height: number): void {
    if (!this.canvas || !this.device) {
      return;
    }
    const ratio = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.floor(width * ratio));
    const h = Math.max(1, Math.floor(height * ratio));

    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.canvas.width = w;
    this.canvas.height = h;

    const ctx = this.canvas.getContext('webgpu') as GPUCanvasContext | null;
    if (!ctx) {
      return;
    }

    const format = navigator.gpu.getPreferredCanvasFormat?.() || 'bgra8unorm';
    // re-configure with same device and format to make sure presentation size matches backing store
    ctx.configure({ device: this.device, format, alphaMode: 'premultiplied' });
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

    console.log(graphJson);

    const tapeJson: string = this.wasm.compile_graph(graphJson);
    if (!tapeJson) {
      throw new Error('compile_graph returned empty');
    }

    console.log(tapeJson);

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

      this.wasm.set_mesh_buffers(mesh_handle, posBuf, normBuf, uvBuf, indexBuf, vertex_count, index_count);

      const proxy = new THREE.Object3D();
      proxy.name = `wasm_mesh_${a.mesh_handle}`;
      scene.add(proxy);
      this.meshMap.set(a.mesh_handle, { object3d: proxy, vertex_count });
    }

    this.wasm.run_tape(tapeJson);
  }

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
        throw new Error('update_model_matrix does not not exist');
      }
    }

    if (this.wasm && typeof this.wasm.render_frame === 'function') {
      this.wasm.render_frame(proj, view);
    } else {
      throw new Error('render_frame does not exist');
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
        this.renderFrame(camera);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }
  stopLoop(): void {
    this.running = false;
  }
}
