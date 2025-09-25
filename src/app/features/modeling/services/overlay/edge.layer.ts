import * as THREE from 'three';
import {
  MeshTopologyData,
  OverlayColors,
  OverlayLayer,
  OverlayType,
} from '../../types/overlay.types';

export class EdgeLayer implements OverlayLayer {
  readonly type = OverlayType.EDGE;
  readonly object: THREE.LineSegments;
  readonly material: THREE.LineBasicMaterial;
  readonly geometry: THREE.BufferGeometry;

  private colorArray: Float32Array = new Float32Array(0);
  private colorAttribute: THREE.BufferAttribute = new THREE.BufferAttribute(
    new Float32Array(0),
    3,
  );
  private edgeCount: number;

  constructor(
    private topologyData: MeshTopologyData,
    private colors: OverlayColors,
  ) {
    this.edgeCount = this.topologyData.edgePairs.length / 2;
    this.geometry = this.createGeometry();
    this.material = this.createMaterial();
    this.object = new THREE.LineSegments(this.geometry, this.material);

    this.object.frustumCulled = false;
    this.object.renderOrder = 999;
    this.visible = false;
  }

  visible: boolean;

  private createGeometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();

    // Build edge positions from edge pairs
    const edgePositions = new Float32Array(this.edgeCount * 6); // 2 vertices per edge * 3 coords
    const positions = this.topologyData.positions;

    for (let i = 0; i < this.edgeCount; i++) {
      const v1Idx = this.topologyData.edgePairs[i * 2];
      const v2Idx = this.topologyData.edgePairs[i * 2 + 1];

      // Copy vertex 1 position
      edgePositions[i * 6] = positions[v1Idx * 3];
      edgePositions[i * 6 + 1] = positions[v1Idx * 3 + 1];
      edgePositions[i * 6 + 2] = positions[v1Idx * 3 + 2];

      // Copy vertex 2 position
      edgePositions[i * 6 + 3] = positions[v2Idx * 3];
      edgePositions[i * 6 + 4] = positions[v2Idx * 3 + 1];
      edgePositions[i * 6 + 5] = positions[v2Idx * 3 + 2];
    }

    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(edgePositions, 3),
    );

    // Create color attribute - 2 colors per edge (one for each vertex)
    this.colorArray = new Float32Array(this.edgeCount * 6); // 2 vertices per edge * 3 color components

    // Initialize all edges with default color
    for (let i = 0; i < this.edgeCount * 2; i++) {
      this.colors.default.toArray(this.colorArray, i * 3);
    }

    this.colorAttribute = new THREE.BufferAttribute(this.colorArray, 3);
    this.colorAttribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('color', this.colorAttribute);

    return geometry;
  }

  private createMaterial(): THREE.LineBasicMaterial {
    return new THREE.LineBasicMaterial({
      vertexColors: true,
      linewidth: 2,
      transparent: true,
      opacity: 0.8,
    });
  }

  updateSelection(indices: number[]): void {
    // Reset all edges to default color
    for (let i = 0; i < this.edgeCount * 2; i++) {
      this.colors.default.toArray(this.colorArray, i * 3);
    }

    // Set selected edges to selected color
    indices.forEach((edgeIndex) => {
      if (edgeIndex < this.edgeCount) {
        // Color both vertices of the selected edge
        this.colors.selected.toArray(this.colorArray, edgeIndex * 6);
        this.colors.selected.toArray(this.colorArray, edgeIndex * 6 + 3);
      }
    });

    this.colorAttribute.needsUpdate = true;
  }

  setVisibility(visible: boolean): void {
    this.visible = visible;
    this.object.visible = visible;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
