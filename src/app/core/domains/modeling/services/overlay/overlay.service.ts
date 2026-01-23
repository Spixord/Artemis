import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { WasmLoaderService } from '@core/domains/modeling/services/wasm-loader.service';
import { ModeManagerService } from '@core/mode/services/mode-manager.service';
import { Mode } from '@core/mode/models/mode.model';
import {
  MeshTopologyData,
  OverlayColors,
  OverlayHandle,
  OverlayLayer,
  OverlayType,
  SelectionResult,
} from '@core/domains/modeling/types/overlay.types';
import { VertexLayer } from './vertex.layer';
import { EdgeLayer } from './edge.layer';
import { FaceLayer } from './face.layer';
import { ShaderLoaderService } from '@services/core/shader-loader.service';

@Injectable({ providedIn: 'root' })
export class OverlayService {
  private readonly wasmLoaderService = inject(WasmLoaderService);
  private readonly modeManagerService = inject(ModeManagerService);
  private readonly shaderLoaderService = inject(ShaderLoaderService);

  private overlays = new Map<string, OverlayHandle>();
  private raycaster = new THREE.Raycaster();

  readonly colors: OverlayColors = {
    default: new THREE.Color(0x444444),
    selected: new THREE.Color(0x44ff44),
  };

  async createOverlay(mesh: THREE.Mesh): Promise<OverlayHandle | null> {
    if (!this.modeManagerService.isMode(Mode.EDIT)) return null;

    const existing = this.overlays.get(mesh.uuid);
    if (existing) return existing;

    const wasmHandle = mesh.userData['wasmHandle'];
    if (typeof wasmHandle !== 'number') return null;

    try {
      const topologyData = await this.loadTopologyData(wasmHandle);
      const handle = this.buildOverlayHandle(mesh, topologyData);

      this.overlays.set(mesh.uuid, handle);
      return handle;
    } catch (error) {
      console.error('Failed to create overlay:', error);
      return null;
    }
  }

  getOverlayHandle(meshUuid: string): OverlayHandle | null {
    return this.overlays.get(meshUuid) || null;
  }

  private async loadTopologyData(
    wasmHandle: number,
  ): Promise<MeshTopologyData> {
    const [meshData, topologyData] = await Promise.all([
      this.wasmLoaderService.readMeshDataFromHandle(wasmHandle),
      this.wasmLoaderService.readTopologyData(wasmHandle),
    ]);

    // console.log(meshData, topologyData);

    return {
      ...meshData,
      ...topologyData,
      topologyVersion: this.wasmLoaderService.topologyVersion(wasmHandle),
    };
  }

  private buildOverlayHandle(
    mesh: THREE.Mesh,
    topologyData: MeshTopologyData,
  ): OverlayHandle {
    const layers = new Map<OverlayType, OverlayLayer>();

    // Create all three layers
    layers.set(OverlayType.VERTEX, new VertexLayer(topologyData, this.colors));
    layers.set(OverlayType.EDGE, new EdgeLayer(topologyData, this.colors));
    layers.set(
      OverlayType.FACE,
      new FaceLayer(topologyData, this.colors, this.shaderLoaderService),
    );

    const handle: OverlayHandle = {
      mesh,
      topologyData,
      layers,
      activeType: OverlayType.VERTEX,
      selectedIndices: new Set(),
    };

    // Store topology data in mesh userData for fast access
    mesh.userData['topologyVersion'] = topologyData.topologyVersion;
    mesh.userData['faceIds'] = topologyData.faceIds;

    return handle;
  }

  setActiveOverlayType(meshUuid: string, type: OverlayType): void {
    const handle = this.overlays.get(meshUuid);
    if (!handle) return;

    // Hide current active layer
    const currentLayer = handle.layers.get(handle.activeType);
    currentLayer?.setVisibility(false);

    handle.activeType = type;
    const newLayer = handle.layers.get(type);
    newLayer?.setVisibility(true);
  }

  getActiveLayer(meshUuid: string): OverlayLayer | null {
    const handle = this.overlays.get(meshUuid);
    return handle ? handle.layers.get(handle.activeType) || null : null;
  }

  /**
   * Force refresh overlay layers with current mesh geometry
   * Call this when mesh geometry changes but topology IDs haven't changed
   */
  async refreshOverlayGeometry(meshUuid: string): Promise<void> {
    const handle = this.overlays.get(meshUuid);
    if (!handle) return;

    try {
      const wasmHandle = handle.mesh.userData['wasmHandle'];
      if (typeof wasmHandle !== 'number') return;

      // Reload topology data from WASM to get updated geometry
      const topologyData = await this.loadTopologyData(wasmHandle);

      // Update cached topology data
      handle.topologyData = topologyData;

      // Update all layers with new geometry
      // For FaceLayer, we need to rebuild the geometry
      const faceLayer = handle.layers.get(OverlayType.FACE) as FaceLayer;
      if (faceLayer && 'updateGeometry' in faceLayer) {
        // Call custom update method if available
        (faceLayer as any).updateGeometry(topologyData);
      }

      const edgeLayer = handle.layers.get(OverlayType.EDGE) as EdgeLayer;
      if (edgeLayer && 'updateGeometry' in edgeLayer) {
        (edgeLayer as any).updateGeometry(topologyData);
      }

      const vertexLayer = handle.layers.get(OverlayType.VERTEX) as VertexLayer;
      if (vertexLayer && 'updateGeometry' in vertexLayer) {
        (vertexLayer as any).updateGeometry(topologyData);
      }
    } catch (error) {
      console.error('Failed to refresh overlay geometry:', error);
    }
  }

  addToScene(meshUuid: string, scene: THREE.Scene): void {
    const handle = this.overlays.get(meshUuid);
    if (!handle) return;

    // Add all layers to scene but only show active one
    handle.layers.forEach((layer, type) => {
      scene.add(layer.object);
      layer.setVisibility(type === handle.activeType);
      this.syncTransform(layer.object, handle.mesh);
    });
  }

  removeFromScene(meshUuid: string, scene: THREE.Scene): void {
    const handle = this.overlays.get(meshUuid);
    if (!handle) return;

    handle.layers.forEach((layer) => {
      // Ensure the layer object is removed from scene
      if (layer.object.parent) {
        scene.remove(layer.object);
      }
    });
  }

  updateSelection(meshUuid: string, indices: number[]): void {
    const handle = this.overlays.get(meshUuid);
    if (!handle) return;

    handle.selectedIndices.clear();
    indices.forEach((idx) => handle.selectedIndices.add(idx));

    const activeLayer = handle.layers.get(handle.activeType);
    activeLayer?.updateSelection(indices);
  }

  clearSelection(meshUuid: string): void {
    this.updateSelection(meshUuid, []);
  }

  pick(pointer: THREE.Vector2, camera: THREE.Camera): SelectionResult | null {
    this.raycaster.setFromCamera(pointer, camera);

    for (const handle of this.overlays.values()) {
      const activeLayer = handle.layers.get(handle.activeType);
      if (!activeLayer?.visible) continue;

      // For face layer, we need to raycast against the fill mesh inside the group
      if (handle.activeType === OverlayType.FACE) {
        const group = activeLayer.object as THREE.Group;
        const fillMesh = group.children[0] as THREE.Mesh; // First child is the fill mesh

        if (!fillMesh) continue;

        const intersections = this.raycaster.intersectObject(fillMesh, false);
        if (intersections.length > 0) {
          const hit = intersections[0];

          // Extract faceId from the geometry
          const geometry = fillMesh.geometry;
          const faceIdAttr = geometry.getAttribute('faceId');

          if (faceIdAttr && hit.faceIndex !== undefined) {
            // hit.faceIndex is the triangle index in the non-indexed geometry
            const faceId = faceIdAttr.getX(hit.faceIndex! * 3);

            return {
              type: handle.activeType,
              index: faceId,
              worldPosition: hit.point,
              object: handle.mesh,
            };
          }
        }
      } else {
        // For vertex and edge layers, use normal intersection
        const intersections = this.raycaster.intersectObject(
          activeLayer.object,
          true,
        );
        if (intersections.length > 0) {
          const hit = intersections[0];
          let index = hit.index || 0;

          return {
            type: handle.activeType,
            index: index,
            worldPosition: hit.point,
            object: handle.mesh,
          };
        }
      }
    }

    return null;
  }

  updateTransform(meshUuid: string): void {
    const handle = this.overlays.get(meshUuid);
    if (!handle) return;

    handle.layers.forEach((layer) => {
      this.syncTransform(layer.object, handle.mesh);
    });
  }

  private syncTransform(overlayObject: THREE.Object3D, mesh: THREE.Mesh): void {
    // Ensure mesh's world matrix is up-to-date before copying
    mesh.updateMatrixWorld(true);

    // Copy world transform
    overlayObject.position.copy(mesh.position);
    overlayObject.rotation.copy(mesh.rotation);
    overlayObject.scale.copy(mesh.scale);
    overlayObject.quaternion.copy(mesh.quaternion);
    overlayObject.updateMatrix();
    overlayObject.updateMatrixWorld(true);
  }

  dispose(meshUuid: string): void {
    const handle = this.overlays.get(meshUuid);
    if (!handle) return;

    // First remove from scene if present
    handle.layers.forEach((layer) => {
      if (layer.object.parent) {
        layer.object.removeFromParent();
      }
    });

    // Then dispose each layer
    handle.layers.forEach((layer) => {
      try {
        layer.dispose();
      } catch (err) {
        console.error(`Error disposing layer ${layer.type}:`, err);
      }
    });

    this.overlays.delete(meshUuid);
  }

  disposeAll(): void {
    const meshUuids = Array.from(this.overlays.keys());
    meshUuids.forEach((uuid) => {
      this.dispose(uuid);
    });
  }

  updateResolution(width: number, height: number): void {
    // Update any resolution-dependent settings
    this.raycaster.params.Points.threshold = Math.max(
      10 / Math.min(width, height),
      0.001,
    );

    // Update face layer resolution for proper edge width
    this.overlays.forEach((handle) => {
      const faceLayer = handle.layers.get(OverlayType.FACE);
      if (faceLayer && 'updateResolution' in faceLayer) {
        (faceLayer as any).updateResolution(width, height);
      }
    });
  }
}
