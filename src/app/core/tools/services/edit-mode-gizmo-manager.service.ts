import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { BehaviorSubject, Observable } from 'rxjs';
import { EditModeOperationService } from './edit-mode-operation.service';
import { OverlayService } from '@core/domains/modeling/services/overlay/overlay.service';
import { WasmLoaderService } from '@core/domains/modeling/services/wasm-loader.service';
import { MeshPreviewService, PreviewResult } from '@core/domains/modeling/services/mesh-preview.service';
import {
  OperationSessionConfig,
  OperationSessionService,
} from '@core/domains/modeling/services/operation-session.service';
import {
  EditOperation,
  OperationConfig,
  OperationContext,
} from '@core/domains/modeling/types/edit-mode-operation.types';
import { MeshTopologyData, OverlayType } from '@core/domains/modeling/types/overlay.types';

export enum GizmoMode {
  EXTRUDE = 'extrude',
  INSET = 'inset',
  BEVEL = 'bevel',
  NONE = 'none',
}

export type GizmoState = {
  mode: GizmoMode;
  isActive: boolean;
  activeWasmHandle: number | null;
  initialValue: number;
  currentValue: number;
};

@Injectable({ providedIn: 'root' })
export class EditModeGizmoManagerService {
  private readonly overlayService = inject(OverlayService);
  private readonly wasmLoaderService = inject(WasmLoaderService);
  private readonly operationService = inject(EditModeOperationService);
  private readonly meshPreviewService = inject(MeshPreviewService);
  private readonly sessionService = inject(OperationSessionService);

  private gizmoState = new BehaviorSubject<GizmoState>({
    mode: GizmoMode.NONE,
    isActive: false,
    activeWasmHandle: null,
    initialValue: 0,
    currentValue: 0,
  });

  private gizmoObject: THREE.Object3D | null = null;
  private currentOperation: EditOperation | null = null;
  private operationContext: OperationContext | null = null;
  private isCommitting = false;
  private previewThrottleTimer: any = null;

  readonly gizmoState$: Observable<GizmoState> = this.gizmoState.asObservable();

  async initializeOperation(
    operation: EditOperation,
    wasmHandle: number,
    selectionIndices: number[],
    selectionType: OverlayType,
  ): Promise<void> {
    this.clearGizmo();

    if (selectionIndices.length === 0) {
      console.warn('Gizmo init: empty selection');
      return;
    }

    const topologyData = this.operationContext?.topologyData;
    if (!topologyData) {
      console.error('Gizmo init: topology data not available');
      return;
    }

    const triangleIndices =
      selectionType === OverlayType.FACE
        ? this.mapFacesToTriangles(selectionIndices, topologyData)
        : selectionIndices.slice();

    if (triangleIndices.length === 0) {
      console.error('Gizmo init: no geometry after triangle mapping');
      return;
    }

    this.operationContext = {
      wasmHandle,
      selectionIndices,
      selectionType,
      triangleIndices,
      topologyData,
      // targetMesh is no longer stored — everything goes through wasmHandle.
      targetMesh: null as any,
    };

    if (!this.operationService.canExecute(operation, this.operationContext)) {
      console.error(`Gizmo init: operation ${operation} cannot execute`);
      return;
    }

    this.currentOperation = operation;

    this.meshPreviewService.initializePreview(String(wasmHandle), null as any);

    const selection = this.operationService.buildSelection(operation, this.operationContext);

    this.sessionService.startSession({
      handle: wasmHandle,
      opName: operation,
      selection,
    } satisfies OperationSessionConfig);

    this.createVisualGizmo(operation, selectionIndices, selectionType, topologyData);

    const gizmoModeMap: Record<EditOperation, GizmoMode> = {
      [EditOperation.EXTRUDE]: GizmoMode.EXTRUDE,
      [EditOperation.INSET]: GizmoMode.INSET,
      [EditOperation.BEVEL]: GizmoMode.BEVEL,
    };

    this.gizmoState.next({
      mode: gizmoModeMap[operation],
      isActive: true,
      activeWasmHandle: wasmHandle,
      initialValue: 0,
      currentValue: 0,
    });
  }

  async updatePreview(distance: number): Promise<void> {
    if (!this.operationContext || !this.currentOperation) {
      return;
    }

    this.gizmoState.next({ ...this.gizmoState.value, currentValue: distance });

    if (this.previewThrottleTimer) {
      return;
    }

    this.previewThrottleTimer = setTimeout(async () => {
      await this.executePreview(distance);
      this.previewThrottleTimer = null;
    }, 33); // ~30 fps
  }

  private async executePreview(distance: number): Promise<void> {
    if (!this.currentOperation || !this.operationContext) {
      return;
    }

    try {
      const params = this.operationService.buildOperationParams(this.currentOperation, {
        distance,
      } satisfies OperationConfig);
      if (!params) {
        console.error('Failed to build operation params');
        return;
      }

      const request = this.sessionService.createPreviewRequest(params);
      const session = this.sessionService.getActiveSession()!;

      const result: PreviewResult = await this.wasmLoaderService.runOpPreview(
        session.handle,
        session.opName,
        session.selection,
        params,
        request.seq,
      );

      if (!this.sessionService.isSequencePending(request.seq)) {
        return;
      }
      this.sessionService.resolveSequence(request.seq);

      this.meshPreviewService.applyPreview(String(this.operationContext.wasmHandle), result);
    } catch (err) {
      console.error('Preview execution error:', err);
    }
  }

  async commitOperation(): Promise<void> {
    if (!this.operationContext || !this.currentOperation || this.isCommitting) {
      return;
    }

    this.isCommitting = true;
    try {
      if (this.previewThrottleTimer) {
        clearTimeout(this.previewThrottleTimer);
        this.previewThrottleTimer = null;
      }
      this.sessionService.cancelPending();

      const params = this.operationService.buildOperationParams(this.currentOperation, {
        distance: this.gizmoState.value.currentValue,
      });
      const selection = this.operationService.buildSelection(this.currentOperation, this.operationContext);

      if (!params || !selection) {
        console.error('Failed to build operation params/selection');
        return;
      }

      const result = await this.wasmLoaderService.runOpJson(this.operationContext.wasmHandle, this.currentOperation, {
        selection,
        ...params,
      });

      if (!result || result.error) {
        console.error('Operation failed:', result?.error);
        return;
      }

      this.meshPreviewService.commit(String(this.operationContext.wasmHandle));

      // WASM rebuilt the overlay inside run_op_json; re-register the JS cache.
      this.overlayService.reregister(this.operationContext.wasmHandle);

      console.log('Operation committed successfully');
    } catch (err) {
      console.error('Operation commit exception', err);
    } finally {
      this.isCommitting = false;
    }
  }

  async cancelOperation(): Promise<void> {
    this.clearGizmo();
  }

  clearGizmo(): void {
    if (this.previewThrottleTimer) {
      clearTimeout(this.previewThrottleTimer);
      this.previewThrottleTimer = null;
    }

    this.gizmoObject?.removeFromParent();

    if (this.currentOperation) {
      this.operationService.disposeGizmo(this.currentOperation);
    }

    if (this.operationContext) {
      this.meshPreviewService.cancel(String(this.operationContext.wasmHandle));
    }

    this.sessionService.cancelPending();
    this.sessionService.endSession();

    this.gizmoObject = null;
    this.currentOperation = null;
    this.operationContext = null;

    this.gizmoState.next({
      mode: GizmoMode.NONE,
      isActive: false,
      activeWasmHandle: null,
      initialValue: 0,
      currentValue: 0,
    });
  }

  addGizmoToScene(scene: THREE.Scene): void {
    if (this.gizmoObject && !this.gizmoObject.parent) {
      scene.add(this.gizmoObject);
    }
  }

  removeGizmoFromScene(scene: THREE.Scene): void {
    if (this.gizmoObject?.parent === scene) {
      scene.remove(this.gizmoObject);
    }
  }

  getGizmoObject(): THREE.Object3D | null {
    return this.gizmoObject;
  }
  get isGizmoActive(): boolean {
    return this.gizmoState.value.isActive;
  }

  dispose(): void {
    this.clearGizmo();
  }

  private mapFacesToTriangles(faceIndices: number[], topo: MeshTopologyData): number[] {
    const out: number[] = [];
    const tfi = topo.triangleFaceIds;
    for (const fi of faceIndices) {
      for (let ti = 0; ti < tfi.length; ti++) {
        if (tfi[ti] === fi) {
          out.push(ti);
        }
      }
    }
    return out;
  }

  private createVisualGizmo(
    operation: EditOperation,
    selection: number[],
    type: OverlayType,
    topo: MeshTopologyData,
  ): void {
    const center = this.computeSelectionCenter(selection, type, topo);
    const tex = this.createGizmoSpriteTexture(128, 8);

    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });

    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 9999;
    sprite.position.copy(center);
    sprite.scale.set(0.3, 0.3, 1);
    sprite.userData['isGizmo'] = true;
    sprite.userData['gizmoMode'] = GizmoMode.EXTRUDE;

    this.gizmoObject = sprite;
  }

  private computeSelectionCenter(selection: number[], type: OverlayType, topo: MeshTopologyData): THREE.Vector3 {
    const center = new THREE.Vector3();

    if (type !== OverlayType.FACE || !topo.faceCenters || selection.length === 0) {
      return center;
    }

    let count = 0;
    for (const fi of selection) {
      const base = fi * 3;
      if (base + 2 < topo.faceCenters.length) {
        center.x += topo.faceCenters[base];
        center.y += topo.faceCenters[base + 1];
        center.z += topo.faceCenters[base + 2];
        count++;
      }
    }
    if (count > 0) {
      center.divideScalar(count);
    }
    return center;
  }

  private createGizmoSpriteTexture(sizePx = 128, strokePx = 8): THREE.Texture {
    const dpr = Math.max(1, window?.devicePixelRatio ?? 1);
    const s = Math.floor(sizePx * dpr);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = s;
    const ctx = canvas.getContext('2d')!;
    const cx = s / 2;
    const r = s * 0.5 - strokePx * dpr;

    ctx.clearRect(0, 0, s, s);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const grad = ctx.createRadialGradient(cx, cx, r - strokePx * dpr * 1.5, cx, cx, r + strokePx * dpr * 1.5);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.6, 'rgba(255,255,255,0.6)');
    grad.addColorStop(1, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cx, r + strokePx * dpr * 0.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(cx, cx, r - strokePx * dpr * 0.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalCompositeOperation = 'source-over';
    ctx.lineWidth = strokePx * dpr;
    ctx.strokeStyle = 'rgba(255,255,255,1)';
    ctx.beginPath();
    ctx.arc(cx, cx, r, 0, Math.PI * 2);
    ctx.stroke();

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    return tex;
  }
}
