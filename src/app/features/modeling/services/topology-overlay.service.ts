import { Injectable, inject } from '@angular/core';
import * as THREE from 'three';
import { WasmLoaderService, WasmQuadMeshData } from './wasm-loader.service';

@Injectable({
  providedIn: 'root',
})
export class TopologyOverlayService {
  private readonly wasmLoaderService = inject(WasmLoaderService);
  private overlayMap = new Map<THREE.Object3D, THREE.LineSegments>();
  private overlayMaterial: THREE.LineBasicMaterial;

  constructor() {
    this.overlayMaterial = new THREE.LineBasicMaterial({
      color: 0x00ff88, // Maya-like green
      linewidth: 2,
      transparent: true,
      opacity: 1,
      depthTest: true,
      depthWrite: false,
    });
  }

  /**
   * Create quad topology overlay for a mesh object
   */
  async createTopologyOverlay(
    targetObject: THREE.Object3D,
  ): Promise<THREE.LineSegments | null> {
    if (!targetObject.userData['geometryType']) {
      console.warn(
        'Object has no geometryType, cannot create topology overlay',
      );
      return null;
    }

    const geometryType = targetObject.userData['geometryType'];
    let quadMeshData: WasmQuadMeshData;

    try {
      switch (geometryType) {
        case 'box':
          quadMeshData = await this.createCubeQuadData();
          break;
        case 'sphere':
          quadMeshData = await this.createSphereQuadData();
          break;
        default:
          console.warn(`Topology overlay not supported for ${geometryType}`);
          return null;
      }

      const wireframeGeometry = this.createWireframeGeometry(quadMeshData);
      const wireframe = new THREE.LineSegments(
        wireframeGeometry,
        this.overlayMaterial.clone(),
      );

      // Copy transform from target object
      wireframe.position.copy(targetObject.position);
      wireframe.rotation.copy(targetObject.rotation);
      wireframe.scale.copy(targetObject.scale);
      wireframe.updateMatrixWorld();

      // Store reference for cleanup
      this.overlayMap.set(targetObject, wireframe);

      return wireframe;
    } catch (error) {
      console.error('Failed to create topology overlay:', error);
      return null;
    }
  }

  /**
   * Remove topology overlay for an object
   */
  removeTopologyOverlay(targetObject: THREE.Object3D): void {
    const overlay = this.overlayMap.get(targetObject);
    if (overlay) {
      overlay.geometry.dispose();
      if (overlay.material !== this.overlayMaterial) {
        (overlay.material as THREE.Material).dispose();
      }
      overlay.parent?.remove(overlay);
      this.overlayMap.delete(targetObject);
    }
  }

  /**
   * Get existing overlay for an object
   */
  getTopologyOverlay(targetObject: THREE.Object3D): THREE.LineSegments | null {
    return this.overlayMap.get(targetObject) || null;
  }

  /**
   * Update overlay transform to match target object
   */
  updateOverlayTransform(targetObject: THREE.Object3D): void {
    const overlay = this.overlayMap.get(targetObject);
    if (overlay) {
      overlay.position.copy(targetObject.position);
      overlay.rotation.copy(targetObject.rotation);
      overlay.scale.copy(targetObject.scale);
      overlay.updateMatrixWorld();
    }
  }

  /**
   * Clear all overlays
   */
  clearAllOverlays(): void {
    for (const [targetObject, overlay] of this.overlayMap) {
      overlay.geometry.dispose();
      if (overlay.material !== this.overlayMaterial) {
        (overlay.material as THREE.Material).dispose();
      }
      overlay.parent?.remove(overlay);
    }
    this.overlayMap.clear();
  }

  private async createCubeQuadData(): Promise<WasmQuadMeshData> {
    const handle = await this.wasmLoaderService.createCubeQuadHandle();
    return await this.wasmLoaderService.createQuadMeshCopyFromHandle(handle);
  }

  private async createSphereQuadData(): Promise<WasmQuadMeshData> {
    const handle = await this.wasmLoaderService.createSphereQuadHandle(
      1,
      16,
      8,
    ); // Lower res for clearer topology
    return await this.wasmLoaderService.createQuadMeshCopyFromHandle(handle);
  }

  /**
   * Convert quad indices to line segment indices (edges)
   */
  private createWireframeGeometry(
    quadMeshData: WasmQuadMeshData,
  ): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();

    // Set positions
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(quadMeshData.positions, 3),
    );

    // Convert quads to edges
    const edges = new Set<string>();
    const quadIndices = quadMeshData.quadIndices;

    for (let i = 0; i < quadIndices.length; i += 4) {
      const v0 = quadIndices[i];
      const v1 = quadIndices[i + 1];
      const v2 = quadIndices[i + 2];
      const v3 = quadIndices[i + 3];

      // Add edges for the quad (4 edges per quad)
      this.addEdge(edges, v0, v1);
      this.addEdge(edges, v1, v2);
      this.addEdge(edges, v2, v3);
      this.addEdge(edges, v3, v0);
    }

    // Convert edges to line indices
    const lineIndices: number[] = [];
    for (const edge of edges) {
      const [a, b] = edge.split('-').map(Number);
      lineIndices.push(a, b);
    }

    geometry.setIndex(lineIndices);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();

    return geometry;
  }

  private addEdge(edges: Set<string>, a: number, b: number): void {
    // Ensure consistent edge ordering (smaller index first)
    const edge = a < b ? `${a}-${b}` : `${b}-${a}`;
    edges.add(edge);
  }

  /**
   * Update overlay material properties
   */
  setOverlayColor(color: number): void {
    this.overlayMaterial.color.setHex(color);
  }

  setOverlayOpacity(opacity: number): void {
    this.overlayMaterial.opacity = Math.max(0, Math.min(1, opacity));
  }

  ngOnDestroy(): void {
    this.clearAllOverlays();
    this.overlayMaterial.dispose();
  }
}
