import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { BehaviorSubject, Observable } from 'rxjs';
import { EditModeOperationService } from './edit-mode-operation.service';
import { OverlayService } from '@core/domains/modeling/services/overlay/overlay.service';
import { WasmLoaderService } from '@core/domains/modeling/services/wasm-loader.service';
import {
  MeshPreviewService,
  PreviewResult,
} from '@core/domains/modeling/services/mesh-preview.service';
import {
  OperationSessionConfig,
  OperationSessionService,
} from '@core/domains/modeling/services/operation-session.service';
import {
  EditOperation,
  OperationConfig,
  OperationContext,
} from '@core/domains/modeling/types/edit-mode-operation.types';
import {
  MeshTopologyData,
  OverlayType,
} from '@core/domains/modeling/types/overlay.types';

export enum GizmoMode {
  EXTRUDE = 'extrude',
  INSET = 'inset',
  BEVEL = 'bevel',
  NONE = 'none',
}

export interface GizmoState {
  mode: GizmoMode;
  isActive: boolean;
  targetMesh: THREE.Mesh | null;
  initialValue: number;
  currentValue: number;
}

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
    targetMesh: null,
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
    mesh: THREE.Mesh,
    selectionIndices: number[],
    selectionType: OverlayType,
  ): Promise<void> {
    // Clean up any existing gizmo first
    this.clearGizmo();

    if (!mesh || selectionIndices.length === 0) {
      console.warn('Gizmo init: invalid args');
      return;
    }

    const wasmHandle = mesh.userData['wasmHandle'] ?? null;
    if (!wasmHandle) {
      console.error('Gizmo init: no WASM handle');
      return;
    }

    await this.loadTopologyData(mesh);

    const topologyData = this.operationContext?.topologyData;
    if (!topologyData) {
      console.error('Gizmo init: failed to load topology');
      return;
    }

    // Build operation context
    const triangleIndices =
      selectionType === OverlayType.FACE
        ? this.mapSelectionToTriangleIndices(selectionIndices, topologyData)
        : selectionIndices.slice();

    if (triangleIndices.length === 0) {
      console.error('Gizmo init: no geometry selected');
      return;
    }

    this.operationContext = {
      targetMesh: mesh,
      selectionIndices,
      selectionType,
      wasmHandle,
      triangleIndices,
      topologyData,
    };

    // Validate operation can execute
    if (!this.operationService.canExecute(operation, this.operationContext)) {
      console.error(`Gizmo init: operation ${operation} cannot execute`);
      return;
    }

    this.currentOperation = operation;

    // Initialize preview system
    this.meshPreviewService.initializePreview(mesh.uuid, mesh);

    // Build selection for session
    const selection = this.operationService.buildSelection(
      operation,
      this.operationContext,
    );

    // Start operation session
    const sessionConfig: OperationSessionConfig = {
      handle: wasmHandle,
      opName: operation,
      selection,
    };
    this.sessionService.startSession(sessionConfig);

    // Create visual gizmo at selection center
    await this.createVisualGizmo(
      operation,
      mesh,
      selectionIndices,
      selectionType,
    );

    const gizmoModeMap: Record<EditOperation, GizmoMode> = {
      [EditOperation.EXTRUDE]: GizmoMode.EXTRUDE,
      [EditOperation.INSET]: GizmoMode.INSET,
      [EditOperation.BEVEL]: GizmoMode.BEVEL,
    };

    this.gizmoState.next({
      mode: gizmoModeMap[operation],
      isActive: true,
      targetMesh: mesh,
      initialValue: 0,
      currentValue: 0,
    });
  }

  private mapSelectionToTriangleIndices(
    faceIndices: number[],
    topologyData: MeshTopologyData,
  ): number[] {
    const triangles: number[] = [];
    const tfi = topologyData.triangleFaceIds;
    for (const faceIdx of faceIndices) {
      for (let ti = 0; ti < tfi.length; ti++) {
        if (tfi[ti] === faceIdx) triangles.push(ti);
      }
    }
    return triangles;
  }

  async updatePreview(distance: number): Promise<void> {
    if (
      !this.operationContext?.wasmHandle ||
      !this.operationContext?.targetMesh ||
      !this.currentOperation
    ) {
      return;
    }

    try {
      // Update state immediately for UI feedback
      const state = this.gizmoState.value;
      this.gizmoState.next({ ...state, currentValue: distance });

      // Throttle preview requests to ~30fps
      if (this.previewThrottleTimer) {
        return;
      }

      this.previewThrottleTimer = setTimeout(async () => {
        await this.executePreview(distance);
        this.previewThrottleTimer = null;
      }, 33); // ~30fps
    } catch (err) {
      console.error('Gizmo updatePreview error', err);
    }
  }

  private async executePreview(distance: number): Promise<void> {
    if (!this.currentOperation || !this.operationContext) {
      return;
    }

    try {
      const operationConfig: OperationConfig = { distance };
      const params = this.operationService.buildOperationParams(
        this.currentOperation,
        operationConfig,
      );

      if (!params) {
        console.error('Failed to build operation params');
        return;
      }

      // Create preview request with sequence tracking
      const request = this.sessionService.createPreviewRequest(params);
      const session = this.sessionService.getActiveSession()!;

      // Call WASM preview
      const previewResult: PreviewResult =
        await this.wasmLoaderService.runOpPreview(
          session.handle,
          session.opName,
          session.selection,
          params,
          request.seq,
        );

      // Check if this sequence is still relevant
      if (!this.sessionService.isSequencePending(request.seq)) {
        console.log(`Discarding stale preview seq=${request.seq}`);
        return;
      }

      // Mark sequence as resolved
      this.sessionService.resolveSequence(request.seq);

      // Apply preview to mesh geometry
      this.meshPreviewService.applyPreview(
        this.operationContext.targetMesh.uuid,
        previewResult,
      );

      console.log(
        `Preview applied: seq=${previewResult.seq}, topology_changed=${previewResult.topology_changed}, time=${previewResult.compute_time_us}µs`,
      );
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
      // Clear any pending throttled previews
      if (this.previewThrottleTimer) {
        clearTimeout(this.previewThrottleTimer);
        this.previewThrottleTimer = null;
      }

      // Cancel any pending preview sequences
      this.sessionService.cancelPending();

      const distance = this.gizmoState.value.currentValue;
      const operationConfig: OperationConfig = { distance };

      const params = this.operationService.buildOperationParams(
        this.currentOperation,
        operationConfig,
      );
      const selection = this.operationService.buildSelection(
        this.currentOperation,
        this.operationContext,
      );

      if (!params || !selection) {
        console.error('Failed to build operation params/selection');
        return;
      }

      // Execute operation via WASM (commit mode)
      const result = await this.wasmLoaderService.runOpJson(
        this.operationContext.wasmHandle,
        this.currentOperation,
        { selection, ...params },
      );

      if (!result || result.error) {
        console.error('Operation failed:', result?.error);
        return;
      }

      // Commit preview to permanent geometry
      this.meshPreviewService.commit(this.operationContext.targetMesh.uuid);

      // Update mesh geometry from WASM (ensures consistency)
      const final = await this.wasmLoaderService.readMeshDataFromHandle(
        this.operationContext.wasmHandle,
      );

      if (final) {
        this.updateMeshGeometryInline(this.operationContext.targetMesh, final);
      }

      // Rebuild overlay
      this.overlayService.dispose(this.operationContext.targetMesh.uuid);
      await this.overlayService.createOverlay(this.operationContext.targetMesh);

      console.log('Operation committed successfully');
    } catch (err) {
      console.error('Operation commit exception', err);
    } finally {
      this.isCommitting = false;
    }
  }

  private updateMeshGeometryInline(mesh: THREE.Mesh, meshData: any): void {
    const geom = mesh.geometry as THREE.BufferGeometry;

    // Positions
    if (meshData.positions && meshData.positions.length > 0) {
      geom.setAttribute(
        'position',
        new THREE.BufferAttribute(meshData.positions, 3),
      );
      const posAttr = geom.getAttribute('position') as THREE.BufferAttribute;
      posAttr.needsUpdate = true;
    }

    // Indices
    if (meshData.indices && meshData.indices.length > 0) {
      geom.setIndex(new THREE.BufferAttribute(meshData.indices, 1));
      if (geom.index) (geom.index as THREE.BufferAttribute).needsUpdate = true;
    } else {
      geom.setIndex(null);
    }

    // Normals
    const posCount =
      meshData.positions && meshData.positions.length > 0
        ? Math.floor(meshData.positions.length / 3)
        : ((geom.getAttribute('position') as THREE.BufferAttribute)?.count ??
          0);

    if (meshData.normals && meshData.normals.length > 0) {
      const expectedNormalLen = posCount * 3;
      if (meshData.normals.length === expectedNormalLen) {
        geom.setAttribute(
          'normal',
          new THREE.BufferAttribute(meshData.normals, 3),
        );
        const nAttr = geom.getAttribute('normal') as THREE.BufferAttribute;
        nAttr.needsUpdate = true;
      } else {
        geom.computeVertexNormals();
        const nAttr = geom.getAttribute('normal') as THREE.BufferAttribute;
        if (nAttr) nAttr.needsUpdate = true;
      }
    } else {
      geom.computeVertexNormals();
      const nAttr = geom.getAttribute('normal') as THREE.BufferAttribute;
      if (nAttr) nAttr.needsUpdate = true;
    }

    // UVs
    const expectedUVLength = posCount * 2;
    if (meshData.uvs && meshData.uvs.length >= expectedUVLength) {
      geom.setAttribute('uv', new THREE.BufferAttribute(meshData.uvs, 2));
      const uvAttr = geom.getAttribute('uv') as THREE.BufferAttribute;
      uvAttr.needsUpdate = true;
    } else {
      // Generate default UVs if missing
      const posAttr = geom.getAttribute('position') as THREE.BufferAttribute;
      const vertexCount = posAttr ? posAttr.count : 0;
      const defaultUVs = new Float32Array(vertexCount * 2);
      for (let i = 0; i < vertexCount; i++) {
        const x = posAttr.getX(i);
        const y = posAttr.getY(i);
        defaultUVs[i * 2] = (x * 0.5 + 0.5) % 1.0;
        defaultUVs[i * 2 + 1] = (y * 0.5 + 0.5) % 1.0;
      }
      geom.setAttribute('uv', new THREE.BufferAttribute(defaultUVs, 2));
    }

    // Recompute bounding volumes
    geom.computeBoundingBox();
    geom.computeBoundingSphere();

    // Flag all attributes as updated
    const posA = geom.getAttribute('position') as THREE.BufferAttribute;
    if (posA) posA.needsUpdate = true;
    const normA = geom.getAttribute('normal') as THREE.BufferAttribute;
    if (normA) normA.needsUpdate = true;
    const uvA = geom.getAttribute('uv') as THREE.BufferAttribute;
    if (uvA) uvA.needsUpdate = true;
  }

  /**
   * Clear gizmo without full cleanup - useful when switching tools
   */
  clearGizmo(): void {
    if (this.previewThrottleTimer) {
      clearTimeout(this.previewThrottleTimer);
      this.previewThrottleTimer = null;
    }

    if (this.gizmoObject) {
      this.gizmoObject.removeFromParent();
    }

    if (this.currentOperation) {
      this.operationService.disposeGizmo(this.currentOperation);
    }

    if (this.operationContext?.targetMesh) {
      this.meshPreviewService.cancel(this.operationContext.targetMesh.uuid);
    }

    this.sessionService.cancelPending();
    this.sessionService.endSession();

    this.gizmoObject = null;
    this.currentOperation = null;
    this.operationContext = null;

    this.gizmoState.next({
      mode: GizmoMode.NONE,
      isActive: false,
      targetMesh: null,
      initialValue: 0,
      currentValue: 0,
    });
  }

  private cleanup(): void {
    this.clearGizmo();
  }

  async cancelOperation(): Promise<void> {
    this.clearGizmo();
  }

  addGizmoToScene(scene: THREE.Scene): void {
    if (this.gizmoObject && !this.gizmoObject.parent) {
      scene.add(this.gizmoObject);
    }
  }

  removeGizmoFromScene(scene: THREE.Scene): void {
    if (this.gizmoObject && this.gizmoObject.parent) {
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
    this.cleanup();
  }

  private async loadTopologyData(mesh: THREE.Mesh): Promise<void> {
    const oh = this.overlayService.getOverlayHandle(mesh.uuid);
    if (oh) {
      this.operationContext = {
        targetMesh: mesh,
        selectionIndices: [],
        selectionType: OverlayType.FACE,
        wasmHandle: mesh.userData['wasmHandle'] ?? 0,
        triangleIndices: [],
        topologyData: oh.topologyData,
      };
    }
  }

  private createGizmoSpriteTexture(sizePx = 128, strokePx = 8): THREE.Texture {
    const dpr = Math.max(
      1,
      (typeof window !== 'undefined' && window.devicePixelRatio) || 1,
    );
    const s = Math.floor(sizePx * dpr);
    const canvas = document.createElement('canvas');
    canvas.width = s;
    canvas.height = s;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, s, s);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const cx = s / 2;
    const cy = s / 2;
    const radius = s * 0.5 - strokePx * dpr;

    const grad = ctx.createRadialGradient(
      cx,
      cy,
      radius - strokePx * dpr * 1.5,
      cx,
      cy,
      radius + strokePx * dpr * 1.5,
    );
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.6, 'rgba(255,255,255,0.6)');
    grad.addColorStop(1, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, radius + strokePx * dpr * 0.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(cx, cy, radius - strokePx * dpr * 0.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalCompositeOperation = 'source-over';
    ctx.lineWidth = strokePx * dpr;
    ctx.strokeStyle = 'rgba(255,255,255,1)';
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;

    return tex;
  }

  private async createVisualGizmo(
    operation: EditOperation,
    mesh: THREE.Mesh,
    selection: number[],
    type: OverlayType,
  ): Promise<void> {
    if (!this.operationContext?.topologyData) return;

    // Calculate center of selected faces
    const center = this.calculateSelectionCenter(mesh, selection, type);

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

    const bbox = new THREE.Box3().setFromObject(mesh);
    const size = bbox.getSize(new THREE.Vector3()).length();
    const worldScale = Math.max(size * 0.15, 0.2);
    sprite.scale.set(worldScale, worldScale, 1);

    // Mark as gizmo for interaction
    sprite.userData['isGizmo'] = true;
    sprite.userData['gizmoMode'] = GizmoMode.EXTRUDE;

    this.gizmoObject = sprite;
  }

  /**
   * Calculate center of selected geometry
   */
  private calculateSelectionCenter(
    mesh: THREE.Mesh,
    selection: number[],
    type: OverlayType,
  ): THREE.Vector3 {
    const center = new THREE.Vector3();

    if (type !== OverlayType.FACE || !this.operationContext?.topologyData) {
      // Fallback to mesh center
      return new THREE.Box3().setFromObject(mesh).getCenter(center);
    }

    const topology = this.operationContext.topologyData;
    const faceCenters = topology.faceCenters;

    if (!faceCenters || selection.length === 0) {
      return new THREE.Box3().setFromObject(mesh).getCenter(center);
    }

    // Average the centers of selected faces
    let count = 0;
    for (const faceIdx of selection) {
      if (faceIdx * 3 + 2 < faceCenters.length) {
        center.x += faceCenters[faceIdx * 3];
        center.y += faceCenters[faceIdx * 3 + 1];
        center.z += faceCenters[faceIdx * 3 + 2];
        count++;
      }
    }

    if (count > 0) {
      center.divideScalar(count);
      // Transform to world space
      center.applyMatrix4(mesh.matrixWorld);
    } else {
      // Fallback
      new THREE.Box3().setFromObject(mesh).getCenter(center);
    }

    return center;
  }

  updateGizmoFacing(camera: THREE.Camera): void {
    if (!this.gizmoObject) return;

    // Update position if target mesh moved
    const target = this.gizmoState.value.targetMesh;
    if (target && this.operationContext) {
      const center = this.calculateSelectionCenter(
        target,
        this.operationContext.selectionIndices,
        this.operationContext.selectionType,
      );
      this.gizmoObject.position.copy(center);
    }

    // Billboard facing
    this.gizmoObject.quaternion.copy(camera.quaternion);
  }
}
