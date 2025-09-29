import { Injectable } from '@angular/core';
import * as THREE from 'three';

export interface FacePickResult {
  faceIndex: number;
  point: THREE.Vector3;
  object: THREE.Object3D;
}

@Injectable({
  providedIn: 'root',
})
export class FaceOverlayService {
  // Stub implementation for future face overlay functionality

  async create(mesh: THREE.Mesh): Promise<THREE.Mesh | null> {
    // TODO: Implement face overlay creation
    return null;
  }

  dispose(mesh: THREE.Mesh): void {
    // TODO: Implement face overlay disposal
  }

  updateTransform(mesh: THREE.Mesh): void {
    // TODO: Implement transform update
  }

  pick(
    pointer: THREE.Vector2,
    camera: THREE.Camera,
    domRect: DOMRect,
  ): FacePickResult | null {
    // TODO: Implement face picking
    return null;
  }

  highlight(
    object: THREE.Object3D,
    faceIndex: number,
    state: 'hover' | 'select' | 'clear',
  ): void {
    // TODO: Implement face highlighting
  }
}
