import * as THREE from 'three';
import {
  MeshTopologyData,
  OverlayColors,
  OverlayLayer,
  OverlayType,
} from '../../types/overlay.types';

export class VertexLayer implements OverlayLayer {
  readonly type = OverlayType.VERTEX;
  readonly object: THREE.Points;
  readonly material: THREE.PointsMaterial;
  readonly geometry: THREE.BufferGeometry;

  private colorArray: Float32Array = new Float32Array(0);
  private colorAttribute: THREE.BufferAttribute = new THREE.BufferAttribute(
    new Float32Array(0),
    3,
  );

  constructor(
    private topologyData: MeshTopologyData,
    private colors: OverlayColors,
  ) {
    this.geometry = this.createGeometry();
    this.material = this.createMaterial();
    this.object = new THREE.Points(this.geometry, this.material);

    this.object.frustumCulled = false;
    this.object.renderOrder = 1000;
    this.visible = false;
  }

  visible: boolean;

  private createGeometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();

    // Set positions from topology data
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(this.topologyData.positions, 3),
    );

    // Create color attribute
    const vertexCount = this.topologyData.positions.length / 3;
    this.colorArray = new Float32Array(vertexCount * 3);

    // Initialize all vertices with default color
    for (let i = 0; i < vertexCount; i++) {
      this.colors.default.toArray(this.colorArray, i * 3);
    }

    this.colorAttribute = new THREE.BufferAttribute(this.colorArray, 3);
    this.colorAttribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('color', this.colorAttribute);

    return geometry;
  }

  private createMaterial(): THREE.PointsMaterial {
    return new THREE.PointsMaterial({
      vertexColors: true,
      size: 0.02,
      sizeAttenuation: true,
      depthTest: true,
      depthWrite: false,
      transparent: true,
    });
  }

  updateSelection(indices: number[]): void {
    const vertexCount = this.topologyData.positions.length / 3;

    // Reset all colors to default
    for (let i = 0; i < vertexCount; i++) {
      this.colors.default.toArray(this.colorArray, i * 3);
    }

    // Set selected vertices to selected color
    indices.forEach((index) => {
      if (index < vertexCount) {
        this.colors.selected.toArray(this.colorArray, index * 3);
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
