import { Injectable } from '@angular/core';
import * as THREE from 'three';

export interface PreviewResult {
  seq: number;
  topology_changed: boolean;
  positions?: Float32Array; // Optional for delta-only updates
  full_snapshot?: {
    positions: Float32Array;
    normals: Float32Array;
    uvs: Float32Array;
    indices: Uint32Array;
    loops: Uint32Array;
    face_counts: Uint32Array;
  };
  compute_time_us: number;
  vertex_count: number;
}

interface MeshPreviewState {
  mesh: THREE.Mesh;
  committedGeometry: THREE.BufferGeometry;
  previewGeometry: THREE.BufferGeometry | null;
  isActive: boolean;
}

@Injectable({
  providedIn: 'root',
})
export class MeshPreviewService {
  private previews = new Map<string, MeshPreviewState>();

  /**
   * Initialize preview for a mesh
   */
  initializePreview(meshId: string, mesh: THREE.Mesh): void {
    if (this.previews.has(meshId)) {
      console.warn(`Preview already initialized for mesh ${meshId}`);
      return;
    }

    this.previews.set(meshId, {
      mesh,
      committedGeometry: mesh.geometry,
      previewGeometry: null,
      isActive: false,
    });
  }

  /**
   * Apply preview result to mesh geometry
   */
  applyPreview(meshId: string, result: PreviewResult): void {
    const state = this.previews.get(meshId);
    if (!state) {
      console.warn(`No preview state for mesh ${meshId}`);
      return;
    }

    if (result.topology_changed && result.full_snapshot) {
      this.applyFullPreview(state, result);
    } else if (!result.topology_changed && result.positions) {
      this.applyPositionDelta(state, result);
    } else {
      console.error('Invalid preview result: missing data', result);
      return;
    }

    state.isActive = true;
  }

  /**
   * Apply full geometry preview (topology changed)
   */
  private applyFullPreview(
    state: MeshPreviewState,
    result: PreviewResult,
  ): void {
    if (!result.full_snapshot) {
      console.error('Full snapshot required for topology change');
      return;
    }

    const { positions, normals, uvs, indices } = result.full_snapshot;

    // Dispose old preview geometry if exists
    if (state.previewGeometry) {
      state.previewGeometry.dispose();
    }

    // Create new preview geometry
    state.previewGeometry = new THREE.BufferGeometry();

    // Set attributes
    state.previewGeometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(positions, 3),
    );
    state.previewGeometry.setAttribute(
      'normal',
      new THREE.Float32BufferAttribute(normals, 3),
    );
    state.previewGeometry.setAttribute(
      'uv',
      new THREE.Float32BufferAttribute(uvs, 2),
    );
    state.previewGeometry.setIndex(new THREE.Uint32BufferAttribute(indices, 1));

    // Mark for dynamic updates
    // Mark for dynamic updates
    const posAttr = state.previewGeometry.getAttribute('position');
    if (posAttr instanceof THREE.BufferAttribute) {
      posAttr.setUsage(THREE.DynamicDrawUsage);
    }

    const normAttr = state.previewGeometry.getAttribute('normal');
    if (normAttr instanceof THREE.BufferAttribute) {
      normAttr.setUsage(THREE.DynamicDrawUsage);
    }

    // Compute bounds
    state.previewGeometry.computeBoundingSphere();
    state.previewGeometry.computeBoundingBox();

    // Swap to preview geometry
    state.mesh.geometry = state.previewGeometry;
  }

  /**
   * Apply position-only delta (topology unchanged)
   */
  private applyPositionDelta(
    state: MeshPreviewState,
    result: PreviewResult,
  ): void {
    if (!state.previewGeometry) {
      // First preview with same topology - clone committed
      state.previewGeometry = state.committedGeometry.clone();
      state.mesh.geometry = state.previewGeometry;
    }

    const positionAttr = state.previewGeometry.attributes['position'];

    if (positionAttr.count * 3 !== result.positions?.length) {
      console.error(
        `Position delta size mismatch: ${positionAttr.count * 3} vs ${result.positions?.length}`,
      );
      return;
    }

    // Update positions
    if (positionAttr instanceof THREE.BufferAttribute) {
      positionAttr.array.set(result.positions);
      positionAttr.needsUpdate = true;
    }

    // Recompute normals for smooth shading
    state.previewGeometry.computeVertexNormals();

    // Update bounds
    state.previewGeometry.computeBoundingSphere();
    state.previewGeometry.computeBoundingBox();
  }

  /**
   * Commit preview to permanent geometry
   */
  commit(meshId: string): void {
    const state = this.previews.get(meshId);
    if (!state || !state.previewGeometry || !state.isActive) {
      return;
    }

    // Dispose old committed geometry
    state.committedGeometry.dispose();

    // Make preview the new committed state
    state.committedGeometry = state.previewGeometry.clone();
    state.previewGeometry = null;
    state.isActive = false;

    // Ensure mesh uses committed geometry
    state.mesh.geometry = state.committedGeometry;
  }

  /**
   * Cancel preview and revert to committed geometry
   */
  cancel(meshId: string): void {
    const state = this.previews.get(meshId);
    if (!state) return;

    if (state.previewGeometry) {
      state.previewGeometry.dispose();
      state.previewGeometry = null;
    }

    state.isActive = false;

    // Restore committed geometry
    state.mesh.geometry = state.committedGeometry;
  }

  /**
   * Check if preview is active for a mesh
   */
  hasActivePreview(meshId: string): boolean {
    return this.previews.get(meshId)?.isActive ?? false;
  }

  /**
   * Dispose preview state for a mesh
   */
  dispose(meshId: string): void {
    const state = this.previews.get(meshId);
    if (!state) return;

    if (state.previewGeometry) {
      state.previewGeometry.dispose();
    }

    this.previews.delete(meshId);
  }

  /**
   * Dispose all previews
   */
  disposeAll(): void {
    for (const [meshId] of this.previews) {
      this.dispose(meshId);
    }
  }
}
