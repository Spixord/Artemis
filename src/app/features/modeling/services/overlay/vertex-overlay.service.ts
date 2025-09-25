import { inject, Injectable, OnDestroy } from '@angular/core';
import * as THREE from 'three';
import { WasmLoaderService } from '@features/modeling/services/wasm-loader.service';
import { ShaderLoaderService } from '@core/shader-loader.service';
import { ObjectSelectionService } from '@services/selection/object-selection.service';

interface VertexOverlayEntry {
  overlay: THREE.Points;
  targetUuid: string;
  wasmHandle?: number;
}

export interface VertexPickResult {
  vertexIndex: number;
  point: THREE.Vector3;
  object: THREE.Object3D;
}

@Injectable({
  providedIn: 'root',
})
export class VertexOverlayService implements OnDestroy {
  private entries = new Map<string, VertexOverlayEntry>();
  private shaderMaterial: THREE.ShaderMaterial | null = null;
  private raycaster = new THREE.Raycaster();
  private debugSphere: THREE.Mesh | null = null;
  private debugEnabled = false;

  private readonly wasmLoaderService = inject(WasmLoaderService);
  private readonly shaderLoaderService = inject(ShaderLoaderService);
  private readonly objectSelectionService = inject(ObjectSelectionService);

  constructor() {
    this.raycaster.params.Points.threshold = 1;

    this.objectSelectionService.getSelectedVertex$().subscribe((selection) => {
      this.updateVertexHighlighting(selection);
    });

    this.objectSelectionService.getHoveredVertex$().subscribe((hover) => {
      this.updateVertexHover(hover);
    });
  }

  enableDebug(scene: THREE.Scene): void {
    this.debugEnabled = true;
    if (!this.debugSphere) {
      const geometry = new THREE.SphereGeometry(0.1, 8, 8);
      const material = new THREE.MeshBasicMaterial({
        color: 0xff00ff,
        transparent: true,
        opacity: 0.8,
        depthTest: false,
      });
      this.debugSphere = new THREE.Mesh(geometry, material);
      this.debugSphere.visible = false;
      scene.add(this.debugSphere);
    }
  }

  disableDebug(): void {
    this.debugEnabled = false;
    if (this.debugSphere) {
      this.debugSphere.visible = false;
    }
  }

  async create(mesh: THREE.Mesh): Promise<THREE.Points | undefined> {
    const existing = this.entries.get(mesh.uuid);
    if (existing) return existing.overlay;

    const wasmHandle = mesh.userData['wasmHandle'];

    if (typeof wasmHandle === 'number') {
      return this.createWasmVertexOverlay(mesh, wasmHandle);
    }

    return this.createFallbackVertexOverlay(mesh);
  }

  private async createWasmVertexOverlay(
    mesh: THREE.Mesh,
    wasmHandle: number,
  ): Promise<THREE.Points | undefined> {
    try {
      const meshData =
        await this.wasmLoaderService.readMeshDataFromHandle(wasmHandle);
      if (!meshData.positions.length) return undefined;

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        'position',
        new THREE.BufferAttribute(meshData.positions, 3),
      );

      const vertexCount = meshData.positions.length / 3;

      // Create vertex indices for shader
      const indices = new Float32Array(vertexCount);
      for (let i = 0; i < vertexCount; i++) {
        indices[i] = i;
      }
      geometry.setAttribute(
        'vertexIndex',
        new THREE.BufferAttribute(indices, 1),
      );

      const overlay = new THREE.Points(
        geometry,
        await this.getVertexShaderMaterial(),
      );

      // z-fighting fixes
      overlay.frustumCulled = false;
      overlay.renderOrder = 10000;
      overlay.matrixAutoUpdate = false;
      overlay.matrix.copy(mesh.matrixWorld);
      overlay.userData['isUserAsset'] = false;
      overlay.userData['isTopologyOverlay'] = true;
      overlay.userData['parentMesh'] = mesh;

      this.entries.set(mesh.uuid, {
        overlay,
        targetUuid: mesh.uuid,
        wasmHandle,
      });

      return overlay;
    } catch (error) {
      console.error('Failed to create WASM vertex overlay:', error);
      return undefined;
    }
  }

  private async createFallbackVertexOverlay(
    mesh: THREE.Mesh,
  ): Promise<THREE.Points | undefined> {
    const geom = mesh.geometry as THREE.BufferGeometry;
    const posAttr = geom.getAttribute('position') as THREE.BufferAttribute;

    if (!posAttr) return undefined;

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', posAttr.clone());

    const vertexCount = posAttr.count;

    // Create vertex indices for shader
    const indices = new Float32Array(vertexCount);
    for (let i = 0; i < vertexCount; i++) {
      indices[i] = i;
    }
    geometry.setAttribute('vertexIndex', new THREE.BufferAttribute(indices, 1));

    const overlay = new THREE.Points(
      geometry,
      await this.getVertexShaderMaterial(),
    );
    overlay.frustumCulled = false;
    overlay.renderOrder = 10000;
    overlay.matrixAutoUpdate = false;
    overlay.matrix.copy(mesh.matrixWorld);
    overlay.userData['isUserAsset'] = false;
    overlay.userData['isTopologyOverlay'] = true;
    overlay.userData['parentMesh'] = mesh;

    this.entries.set(mesh.uuid, {
      overlay,
      targetUuid: mesh.uuid,
    });

    return overlay;
  }

  private async getVertexShaderMaterial(): Promise<THREE.ShaderMaterial> {
    if (this.shaderMaterial) return this.shaderMaterial;

    const [vertexShader, fragmentShader] = await Promise.all([
      this.shaderLoaderService.load('overlay/vertex/vertex.glsl'),
      this.shaderLoaderService.load('overlay/vertex/fragment.glsl'),
    ]);

    this.shaderMaterial = new THREE.ShaderMaterial({
      vertexShader: vertexShader,
      fragmentShader: fragmentShader,
      uniforms: {
        pointSize: { value: 0.0001 },
        color: { value: new THREE.Color(0x141414) },
        resolution: { value: new THREE.Vector2(1920, 1080) },
        selectedColor: { value: new THREE.Color(0x00ff00) },
        hoverColor: { value: new THREE.Color(0xa100ff) },
        selectedVertex: { value: -1 },
        hoveredVertex: { value: -1 },
        vertexOffset: { value: 0.05 },
      },
      transparent: true,
      alphaTest: 0.1,
      depthTest: true,
      depthWrite: false,
      // Remove polygon offset - we're using vertex offset instead
      side: THREE.DoubleSide,
    });

    return this.shaderMaterial;
  }

  dispose(mesh: THREE.Mesh): void {
    const entry = this.entries.get(mesh.uuid);
    if (!entry) return;

    entry.overlay.geometry.dispose();
    this.entries.delete(mesh.uuid);
  }

  updateTransform(mesh: THREE.Mesh): void {
    const entry = this.entries.get(mesh.uuid);
    if (entry) {
      entry.overlay.matrix.copy(mesh.matrixWorld);
    }
  }

  pick(
    pointer: THREE.Vector2,
    camera: THREE.Camera,
    domRect: DOMRect,
  ): VertexPickResult | null {
    this.raycaster.setFromCamera(pointer, camera);

    let closestResult: VertexPickResult | null = null;
    let closestDistance = Infinity;

    for (const entry of this.entries.values()) {
      const intersects = this.raycaster.intersectObject(entry.overlay);

      for (const intersection of intersects) {
        if (intersection.distance < closestDistance) {
          closestDistance = intersection.distance;
          const parentMesh = entry.overlay.userData['parentMesh'];

          closestResult = {
            vertexIndex: intersection.index || 0,
            point: intersection.point,
            object: parentMesh,
          };

          // Debug visualization
          if (this.debugEnabled && this.debugSphere) {
            this.debugSphere.position.copy(intersection.point);
            this.debugSphere.visible = true;
          }
        }
      }
    }

    // Hide debug sphere if no intersection
    if (!closestResult && this.debugEnabled && this.debugSphere) {
      this.debugSphere.visible = false;
    }

    return closestResult;
  }

  private updateVertexHighlighting(
    selection: { object: THREE.Object3D; vertexIndex: number } | null,
  ): void {
    if (this.shaderMaterial) {
      this.shaderMaterial.uniforms['selectedVertex'].value = selection
        ? selection.vertexIndex
        : -1;
    }
  }

  private updateVertexHover(
    hover: { object: THREE.Object3D; vertexIndex: number } | null,
  ): void {
    if (this.shaderMaterial) {
      this.shaderMaterial.uniforms['hoveredVertex'].value = hover
        ? hover.vertexIndex
        : -1;
    }
  }

  updateResolution(width: number, height: number): void {
    if (this.shaderMaterial) {
      this.shaderMaterial.uniforms['resolution'].value.set(width, height);
    }
  }

  setPointSize(size: number): void {
    if (this.shaderMaterial) {
      this.shaderMaterial.uniforms['pointSize'].value = size;
    }
  }

  setColor(color: number | THREE.Color): void {
    if (this.shaderMaterial) {
      if (typeof color === 'number') {
        this.shaderMaterial.uniforms['color'].value.setHex(color);
      } else {
        this.shaderMaterial.uniforms['color'].value.copy(color);
      }
    }
  }

  setVertexOffset(offset: number): void {
    if (this.shaderMaterial) {
      this.shaderMaterial.uniforms['vertexOffset'].value = offset;
    }
  }

  ngOnDestroy(): void {
    this.entries.forEach((entry) => {
      try {
        entry.overlay.geometry.dispose();
      } catch (e) {}
    });
    this.entries.clear();

    if (this.shaderMaterial) {
      this.shaderMaterial.dispose();
      this.shaderMaterial = null;
    }

    if (this.debugSphere) {
      this.debugSphere.geometry.dispose();
      (this.debugSphere.material as THREE.Material).dispose();
    }
  }
}
