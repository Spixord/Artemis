import { Injectable } from '@angular/core';
import * as THREE from 'three';

export interface EdgePickResult {
  edgeIndex: number;
  point: THREE.Vector3;
  object: THREE.Object3D;
}

@Injectable({
  providedIn: 'root',
})
export class EdgeOverlayService {
  // Stub implementation for future edge overlay functionality

  async create(mesh: THREE.Mesh): Promise<THREE.LineSegments | null> {
    // TODO: Implement edge overlay creation
    return null;
  }

  dispose(mesh: THREE.Mesh): void {
    // TODO: Implement edge overlay disposal
  }

  updateTransform(mesh: THREE.Mesh): void {
    // TODO: Implement transform update
  }

  pick(
    pointer: THREE.Vector2,
    camera: THREE.Camera,
    domRect: DOMRect,
  ): EdgePickResult | null {
    // TODO: Implement edge picking
    return null;
  }

  highlight(
    object: THREE.Object3D,
    edgeIndex: number,
    state: 'hover' | 'select' | 'clear',
  ): void {
    // TODO: Implement edge highlighting
  }
}
