import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { WasmLoaderService } from '@features/modeling/services/wasm-loader.service';
import { ModeManagerService } from '@core/mode/services/mode-manager.service';
import { Mode } from '@core/mode/models/mode.model';
import {
  MeshTopologyData,
  OverlayColors,
  OverlayHandle,
  OverlayLayer,
  OverlayType,
  SelectionResult,
} from '@features/modeling/types/overlay.types';
import { VertexLayer } from './vertex.layer';
import { EdgeLayer } from './edge.layer';
import { FaceLayer } from './face.layer';

@Injectable({ providedIn: 'root' })
export class OverlayService {
  private readonly wasmLoaderService = inject(WasmLoaderService);
  private readonly modeManagerService = inject(ModeManagerService);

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

  private async loadTopologyData(
    wasmHandle: number,
  ): Promise<MeshTopologyData> {
    const [meshData, topologyData] = await Promise.all([
      this.wasmLoaderService.readMeshDataFromHandle(wasmHandle),
      this.wasmLoaderService.readTopologyData(wasmHandle),
    ]);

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
    layers.set(OverlayType.FACE, new FaceLayer(topologyData, this.colors));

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

    // Show new active layer
    handle.activeType = type;
    const newLayer = handle.layers.get(type);
    newLayer?.setVisibility(true);
  }

  getActiveLayer(meshUuid: string): OverlayLayer | null {
    const handle = this.overlays.get(meshUuid);
    return handle ? handle.layers.get(handle.activeType) || null : null;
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
      scene.remove(layer.object);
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

    // Simple fallback picking - you can enhance this later
    for (const handle of this.overlays.values()) {
      const activeLayer = handle.layers.get(handle.activeType);
      if (!activeLayer?.visible) continue;

      const intersections = this.raycaster.intersectObject(activeLayer.object);
      if (intersections.length > 0) {
        const hit = intersections[0];
        let index = hit.index || 0;

        // For face layer, extract faceId from the hit triangle
        if (handle.activeType === OverlayType.FACE && hit.face) {
          const geometry = (activeLayer.object as THREE.Mesh).geometry;
          const faceIdAttr = geometry.getAttribute('faceId');
          if (faceIdAttr) {
            // Get faceId from the first vertex of the hit triangle
            const faceIndex =
              hit.faceIndex !== undefined ? hit.faceIndex : hit.index || 0;
            index = faceIdAttr.getX(faceIndex! * 3);
          }
        }

        return {
          type: handle.activeType,
          index: index,
          worldPosition: hit.point,
          object: handle.mesh,
        };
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
    overlayObject.position.copy(mesh.position);
    overlayObject.rotation.copy(mesh.rotation);
    overlayObject.scale.copy(mesh.scale);
    overlayObject.updateMatrix();
    overlayObject.updateMatrixWorld(true);
  }

  dispose(meshUuid: string): void {
    const handle = this.overlays.get(meshUuid);
    if (!handle) return;

    handle.layers.forEach((layer) => layer.dispose());
    this.overlays.delete(meshUuid);
  }

  disposeAll(): void {
    this.overlays.forEach((_, uuid) => this.dispose(uuid));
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
