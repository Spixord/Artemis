import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { BehaviorSubject, Observable } from 'rxjs';
import { EditModeOperationService } from './edit-mode-operation.service';
import { OverlayService } from '@core/domains/modeling/services/overlay/overlay.service';
import { WasmLoaderService } from '@core/domains/modeling/services/wasm-loader.service';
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

  readonly gizmoState$: Observable<GizmoState> = this.gizmoState.asObservable();

  async initializeOperation(
    operation: EditOperation,
    mesh: THREE.Mesh,
    selectionIndices: number[],
    selectionType: OverlayType,
  ): Promise<void> {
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

    // Create visual gizmo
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
      !this.operationContext?.targetMesh
    ) {
      return;
    }

    try {
      const state = this.gizmoState.value;
      this.gizmoState.next({ ...state, currentValue: distance });
    } catch (err) {
      console.error('Gizmo updatePreview error', err);
    }
  }

  async commitOperation(): Promise<void> {
    if (!this.operationContext || !this.currentOperation || this.isCommitting) {
      return;
    }

    this.isCommitting = true;
    try {
      const distance = this.gizmoState.value.currentValue;
      const operationConfig: OperationConfig = { distance };

      const params = this.operationService.buildOperationParams(
        this.currentOperation,
        operationConfig,
      );
      const selection = this.operationService.buildOperationSelection(
        this.currentOperation,
        this.operationContext,
      );

      if (!params || !selection) {
        console.error('Failed to build operation params/selection');
        return;
      }

      // Execute operation via WASM
      const result = await this.wasmLoaderService.runOpJson(
        this.operationContext.wasmHandle,
        this.currentOperation,
        { selection, ...params },
      );

      if (!result || result.error) {
        console.error('Operation failed:', result?.error);
        return;
      }

      // Update mesh geometry
      const final = await this.wasmLoaderService.readMeshDataFromHandle(
        this.operationContext.wasmHandle,
      );

      console.log(final);

      if (final) {
        this.updateMeshGeometryInline(this.operationContext.targetMesh, final);
      }

      // Rebuild overlay
      this.overlayService.dispose(this.operationContext.targetMesh.uuid);
      await this.overlayService.createOverlay(this.operationContext.targetMesh);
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

    // Normals: prefer WASM-supplied normals. Only compute if missing or size mismatch.
    const posCount =
      meshData.positions && meshData.positions.length > 0
        ? Math.floor(meshData.positions.length / 3)
        : ((geom.getAttribute('position') as THREE.BufferAttribute)?.count ??
          0);

    if (meshData.normals && meshData.normals.length > 0) {
      // If normals length doesn't match positions we fall back to recompute below.
      const expectedNormalLen = posCount * 3;
      if (meshData.normals.length === expectedNormalLen) {
        geom.setAttribute(
          'normal',
          new THREE.BufferAttribute(meshData.normals, 3),
        );
        const nAttr = geom.getAttribute('normal') as THREE.BufferAttribute;
        nAttr.needsUpdate = true;
      } else {
        // mismatch; compute from positions to be safe
        geom.computeVertexNormals();
        const nAttr = geom.getAttribute('normal') as THREE.BufferAttribute;
        if (nAttr) nAttr.needsUpdate = true;
      }
    } else {
      // no normals from WASM -> compute
      geom.computeVertexNormals();
      const nAttr = geom.getAttribute('normal') as THREE.BufferAttribute;
      if (nAttr) nAttr.needsUpdate = true;
    }

    // UVs: expected length derived from positions/expanded-loop scheme
    const expectedUVLength = posCount * 2;

    if (meshData.uvs && meshData.uvs.length > 0) {
      if (meshData.uvs.length >= expectedUVLength) {
        geom.setAttribute('uv', new THREE.BufferAttribute(meshData.uvs, 2));
        const uvAttr = geom.getAttribute('uv') as THREE.BufferAttribute;
        uvAttr.needsUpdate = true;
        console.log('Loaded UVs from WASM:', meshData.uvs.length, 'elements');
      } else {
        // Partial UVs: fill, then generate defaults for rest using spherical projection
        const completeUVs = new Float32Array(expectedUVLength);

        // copy existing
        for (
          let i = 0;
          i < Math.min(meshData.uvs.length, completeUVs.length);
          i++
        ) {
          completeUVs[i] = meshData.uvs[i];
        }

        const posAttr = geom.getAttribute('position') as THREE.BufferAttribute;
        for (let i = meshData.uvs.length; i < expectedUVLength; i += 2) {
          const vertexIdx = Math.floor(i / 2);
          if (!posAttr || vertexIdx >= posAttr.count) {
            completeUVs[i] = 0;
            completeUVs[i + 1] = 0;
            continue;
          }
          const x = posAttr.getX(vertexIdx);
          const y = posAttr.getY(vertexIdx);
          const z = posAttr.getZ(vertexIdx);
          const len = Math.sqrt(x * x + y * y + z * z);
          if (len > 1e-8) {
            const nx = x / len;
            const ny = y / len;
            const nz = z / len;
            const u = Math.atan2(nz, nx) / (2 * Math.PI) + 0.5;
            const v = 0.5 - Math.asin(ny) / Math.PI;
            completeUVs[i] = u;
            completeUVs[i + 1] = v;
          } else {
            completeUVs[i] = 0.5;
            completeUVs[i + 1] = 0.5;
          }
        }

        geom.setAttribute('uv', new THREE.BufferAttribute(completeUVs, 2));
        const uvAttr = geom.getAttribute('uv') as THREE.BufferAttribute;
        uvAttr.needsUpdate = true;
        console.warn(
          'Completed partial UVs from WASM. Had:',
          meshData.uvs.length,
          'Expected:',
          expectedUVLength,
        );
      }
    } else {
      // No UVs: generate simple box projection
      console.warn('No UVs from WASM, generating default box projection');
      const posAttr = geom.getAttribute('position') as THREE.BufferAttribute;
      const vertexCount = posAttr ? posAttr.count : 0;
      const defaultUVs = new Float32Array(vertexCount * 2);
      for (let i = 0; i < vertexCount; i++) {
        const x = posAttr.getX(i);
        const y = posAttr.getY(i);
        // box projection: X->U, Y->V
        defaultUVs[i * 2] = (x * 0.5 + 0.5) % 1.0;
        defaultUVs[i * 2 + 1] = (y * 0.5 + 0.5) % 1.0;
      }
      geom.setAttribute('uv', new THREE.BufferAttribute(defaultUVs, 2));
      const uvAttr = geom.getAttribute('uv') as THREE.BufferAttribute;
      if (uvAttr) uvAttr.needsUpdate = true;
    }

    // Recompute bounding volumes
    geom.computeBoundingBox();
    geom.computeBoundingSphere();

    // Ensure attributes flagged
    const posA = geom.getAttribute('position') as THREE.BufferAttribute;
    if (posA) posA.needsUpdate = true;
    const normA = geom.getAttribute('normal') as THREE.BufferAttribute;
    if (normA) normA.needsUpdate = true;
    const uvA = geom.getAttribute('uv') as THREE.BufferAttribute;
    if (uvA) uvA.needsUpdate = true;

    // If using a material that caches flat/smooth, ensure it uses the vertex normals provided.
    // Do not recompute or override material.flatShading here. If you need flat shading for the whole mesh:
    // mesh.material.flatShading = true; mesh.material.needsUpdate = true;
  }

  private cleanup(): void {
    if (this.gizmoObject) {
      this.gizmoObject.removeFromParent();
    }

    if (this.currentOperation) {
      this.operationService.disposeGizmo(this.currentOperation);
    }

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

  async cancelOperation(): Promise<void> {
    this.cleanup();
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

    // smooth rendering settings
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // draw translucent feathered ring
    const cx = s / 2;
    const cy = s / 2;
    const radius = s * 0.5 - strokePx * dpr;
    // outer glow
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

    // inner clear area (to create ring)
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(cx, cy, radius - strokePx * dpr * 0.5, 0, Math.PI * 2);
    ctx.fill();

    // restore to draw crisp outer stroke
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
    if ((tex as any).anisotropy !== undefined) {
      // @ts-ignore
      tex.anisotropy = Math.min(
        16,
        (THREE as any).Renderer?.capabilities?.getMaxAnisotropy?.() ?? 1,
      );
    }
    return tex;
  }

  private async createVisualGizmo(
    operation: EditOperation,
    mesh: THREE.Mesh,
    selection: number[],
    type: OverlayType,
  ): Promise<void> {
    if (!this.operationContext?.topologyData) return;

    // simple center
    const center = new THREE.Box3()
      .setFromObject(mesh)
      .getCenter(new THREE.Vector3());
    center.applyMatrix4(mesh.matrixWorld);

    // create a crisp ring sprite texture using canvas at devicePixelRatio
    const tex = this.createGizmoSpriteTexture(128, 8); // sizePx, strokePx

    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: false, // draw on top
      depthWrite: false,
    });

    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 9999;
    sprite.position.copy(center);

    // scale in world units relative to object size so it's visible but not huge
    const bbox = new THREE.Box3().setFromObject(mesh);
    const size = bbox.getSize(new THREE.Vector3()).length();
    const worldScale = Math.max(size * 0.15, 0.2); // tweak to taste
    sprite.scale.set(worldScale, worldScale, 1);

    this.gizmoObject = sprite;
  }

  private computeSelectionCenterAndNormal(
    /* keep signature for compatibility */
    selection: number[],
    type: OverlayType,
    mesh: THREE.Mesh,
    topology: MeshTopologyData,
  ): { center: THREE.Vector3; normal: THREE.Vector3 } {
    // place at object's bounding-box center in world space
    const bbox = new THREE.Box3().setFromObject(mesh);
    const center = bbox.getCenter(new THREE.Vector3());
    // ensure in world space (setFromObject already does, but keep safe)
    center.applyMatrix4(mesh.matrixWorld);

    // choose a stable "up" for fallback visuals; actual orientation will be camera-driven
    const normal = new THREE.Vector3(0, 1, 0).applyQuaternion(mesh.quaternion);

    return { center, normal };
  }

  /** Call this from your main render loop: manager.updateGizmoFacing(camera) */
  updateGizmoFacing(camera: THREE.Camera): void {
    if (!this.gizmoObject) return;

    // keep it at object center if target exists
    const target = this.gizmoState.value.targetMesh;
    if (target) {
      const center = new THREE.Box3()
        .setFromObject(target)
        .getCenter(new THREE.Vector3());
      center.applyMatrix4(target.matrixWorld);
      this.gizmoObject.position.copy(center);
    }

    // camera billboard: copy camera quaternion so it faces camera exactly
    this.gizmoObject.quaternion.copy(camera.quaternion);
  }
}
