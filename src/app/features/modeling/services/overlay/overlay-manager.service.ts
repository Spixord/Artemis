import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { ModeManagerService } from '@core/mode/services/mode-manager.service';
import { Mode } from '@core/mode/models/mode.model';
import { VertexOverlayService } from './vertex-overlay.service';
import { EdgeOverlayService } from './edge-overlay.service';
import { FaceOverlayService } from './face-overlay.service';

export interface OverlayHandle {
  vertex?: THREE.Points;
  edge?: THREE.LineSegments;
  face?: THREE.Mesh;
}

export interface PickResult {
  type: 'vertex' | 'edge' | 'face';
  index: number;
  point: THREE.Vector3;
  object: THREE.Object3D;
}

@Injectable({
  providedIn: 'root',
})
export class OverlayManagerService {
  private overlays = new Map<string, OverlayHandle>();

  private readonly modeManagerService = inject(ModeManagerService);
  private readonly vertexOverlayService = inject(VertexOverlayService);
  private readonly edgeOverlayService = inject(EdgeOverlayService);
  private readonly faceOverlayService = inject(FaceOverlayService);

  async createOverlayFor(object: THREE.Object3D | null): Promise<void> {
    if (!object || !(object instanceof THREE.Mesh)) return;

    const existing = this.overlays.get(object.uuid);
    if (existing) return;

    const handle: OverlayHandle = {};

    if (this.modeManagerService.isMode(Mode.EDIT)) {
      handle.vertex = await this.vertexOverlayService.create(
        object as THREE.Mesh,
      );
      // edge/face providers can be added similarly when needed:
      // handle.edge = await this.edgeOverlay.create(object as THREE.Mesh);
      // handle.face = await this.faceOverlay.create(object as THREE.Mesh);
    }

    this.overlays.set(object.uuid, handle);
  }

  removeOverlayFor(object: THREE.Object3D | null): void {
    if (!object) return;

    const handle = this.overlays.get(object.uuid);
    if (!handle) return;

    if (handle.vertex) {
      this.vertexOverlayService.dispose(object as THREE.Mesh);
    }
    if (handle.edge) {
      this.edgeOverlayService.dispose(object as THREE.Mesh);
    }
    if (handle.face) {
      this.faceOverlayService.dispose(object as THREE.Mesh);
    }

    this.overlays.delete(object.uuid);
  }

  getOverlay(object: THREE.Object3D): OverlayHandle | null {
    return this.overlays.get(object.uuid) || null;
  }

  pick(
    pointer: THREE.Vector2,
    camera: THREE.Camera,
    domRect: DOMRect,
  ): PickResult | null {
    if (!this.modeManagerService.isMode(Mode.EDIT)) return null;

    // Vertex first (closest, hi-priority). providers return null if nothing hit.
    const vertexResult = this.vertexOverlayService.pick(
      pointer,
      camera,
      domRect,
    );
    if (vertexResult) {
      return {
        type: 'vertex',
        index: vertexResult.vertexIndex,
        point: vertexResult.point,
        object: vertexResult.object,
      };
    }

    // future: edge/face picks
    // const edgeResult = this.edgeOverlay.pick(pointer, camera, domRect);
    // if (edgeResult) return { type:'edge', index: edgeResult.edgeIndex, point: edgeResult.point, object: edgeResult.object };

    return null;
  }

  updateTransform(object: THREE.Object3D): void {
    const handle = this.overlays.get(object.uuid);
    if (!handle) return;

    if (handle.vertex && object instanceof THREE.Mesh) {
      this.vertexOverlayService.updateTransform(object as THREE.Mesh);
    }
    if (handle.edge && object instanceof THREE.Mesh) {
      this.edgeOverlayService.updateTransform(object as THREE.Mesh);
    }
    if (handle.face && object instanceof THREE.Mesh) {
      this.faceOverlayService.updateTransform(object as THREE.Mesh);
    }
  }

  updateResolution(width: number, height: number): void {
    // delegate to providers
    try {
      this.vertexOverlayService.updateResolution(width, height);
    } catch (e) {
      // ignore if provider missing or not implemented
      // console.warn('vertexOverlay.updateResolution failed', e);
    }

    // try {
    //   this.edgeOverlay.updateResolution?.(width, height);
    // } catch (e) {}
    //
    // try {
    //   this.faceOverlay.updateResolution?.(width, height);
    // } catch (e) {}
  }
}
