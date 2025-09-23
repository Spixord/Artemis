import { inject, Injectable, OnDestroy } from '@angular/core';
import * as THREE from 'three';
import { WasmLoaderService } from './wasm-loader.service';
import { ModeManagerService } from '@core/mode/services/mode-manager.service';
import { Mode } from '@core/mode/models/mode.model';

interface OverlayEntry {
  overlay: THREE.Mesh;
  targetUuid: string;
  wasmHandle?: number;
}

@Injectable({
  providedIn: 'root',
})
export class TopologyOverlayService implements OnDestroy {
  private entries = new Map<string, OverlayEntry>();
  private shaderMaterial: THREE.ShaderMaterial | null = null;

  private readonly wasmLoaderService = inject(WasmLoaderService);
  private readonly modeManagerService = inject(ModeManagerService);

  async createTopologyOverlay(
    targetObject: THREE.Object3D,
  ): Promise<THREE.Mesh | null> {
    // Only create overlays in EDIT mode
    if (!this.modeManagerService.isMode(Mode.EDIT)) {
      return null;
    }

    if (!(targetObject instanceof THREE.Mesh)) return null;

    const existing = this.entries.get(targetObject.uuid);
    if (existing) return existing.overlay;

    const wasmHandle = targetObject.userData['wasmHandle'];

    if (typeof wasmHandle === 'number') {
      return this.createWasmOverlay(targetObject, wasmHandle);
    }

    return this.createFallbackOverlay(targetObject);
  }

  private async createWasmOverlay(
    mesh: THREE.Mesh,
    wasmHandle: number,
  ): Promise<THREE.Mesh | null> {
    try {
      const edgePairs =
        await this.wasmLoaderService.readEdgePairsAndFree(wasmHandle);
      if (!edgePairs.length) return null;

      const sourceGeom = mesh.geometry as THREE.BufferGeometry;
      const positionAttr = sourceGeom.getAttribute(
        'position',
      ) as THREE.BufferAttribute;

      const overlayGeom = this.createEdgeQuadGeometry(positionAttr, edgePairs);
      const overlay = new THREE.Mesh(overlayGeom, this.getShaderMaterial());
      overlay.matrixAutoUpdate = false;

      this.entries.set(mesh.uuid, {
        overlay,
        targetUuid: mesh.uuid,
        wasmHandle,
      });

      return overlay;
    } catch (error) {
      console.error('Failed to create WASM topology overlay:', error);
      return null;
    }
  }

  private createFallbackOverlay(mesh: THREE.Mesh): THREE.Mesh | null {
    const geom = mesh.geometry as THREE.BufferGeometry;
    const posAttr = geom.getAttribute('position') as THREE.BufferAttribute;
    const indexAttr = geom.getIndex();

    if (!posAttr) return null;

    const edges = this.extractEdges(indexAttr, posAttr.count);
    if (!edges.length) return null;

    const edgePairs = new Uint32Array(edges);
    const overlayGeom = this.createEdgeQuadGeometry(posAttr, edgePairs);
    const overlay = new THREE.Mesh(overlayGeom, this.getShaderMaterial());
    overlay.matrixAutoUpdate = false;

    this.entries.set(mesh.uuid, {
      overlay,
      targetUuid: mesh.uuid,
    });

    return overlay;
  }

  private createEdgeQuadGeometry(
    positionAttr: THREE.BufferAttribute,
    edgePairs: Uint32Array,
  ): THREE.BufferGeometry {
    const edgeCount = edgePairs.length / 2;
    const quadCount = edgeCount;
    const vertexCount = quadCount * 4; // 4 vertices per quad

    const positions = new Float32Array(vertexCount * 3);
    const directions = new Float32Array(vertexCount * 3);
    const sides = new Float32Array(vertexCount); // -1 or 1 for quad expansion
    const indices = new Uint32Array(quadCount * 6); // 2 triangles per quad

    const sourcePos = positionAttr.array as Float32Array;

    for (let e = 0; e < edgeCount; e++) {
      const i0 = edgePairs[e * 2];
      const i1 = edgePairs[e * 2 + 1];

      // Get edge endpoints
      const p0 = [
        sourcePos[i0 * 3],
        sourcePos[i0 * 3 + 1],
        sourcePos[i0 * 3 + 2],
      ];
      const p1 = [
        sourcePos[i1 * 3],
        sourcePos[i1 * 3 + 1],
        sourcePos[i1 * 3 + 2],
      ];

      // Edge direction
      const dir = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];

      const baseIdx = e * 4;

      // Quad vertices: p0-side, p0+side, p1-side, p1+side
      for (let v = 0; v < 4; v++) {
        const vtxIdx = baseIdx + v;
        const isP1 = v >= 2;
        const side = v % 2 === 0 ? -1 : 1;

        const pos = isP1 ? p1 : p0;
        positions[vtxIdx * 3] = pos[0];
        positions[vtxIdx * 3 + 1] = pos[1];
        positions[vtxIdx * 3 + 2] = pos[2];

        directions[vtxIdx * 3] = dir[0];
        directions[vtxIdx * 3 + 1] = dir[1];
        directions[vtxIdx * 3 + 2] = dir[2];

        sides[vtxIdx] = side;
      }

      // Quad indices (two triangles)
      const quadBase = e * 6;
      indices[quadBase] = baseIdx;
      indices[quadBase + 1] = baseIdx + 1;
      indices[quadBase + 2] = baseIdx + 2;
      indices[quadBase + 3] = baseIdx + 1;
      indices[quadBase + 4] = baseIdx + 3;
      indices[quadBase + 5] = baseIdx + 2;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute(
      'direction',
      new THREE.BufferAttribute(directions, 3),
    );
    geometry.setAttribute('side', new THREE.BufferAttribute(sides, 1));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));

    return geometry;
  }

  private extractEdges(
    indexAttr: THREE.BufferAttribute | null,
    vertexCount: number,
  ): number[] {
    const edges: number[] = [];
    const seen = new Set<string>();

    const addEdge = (a: number, b: number) => {
      const min = Math.min(a, b);
      const max = Math.max(a, b);
      const key = `${min}_${max}`;
      if (!seen.has(key)) {
        seen.add(key);
        edges.push(min, max);
      }
    };

    if (indexAttr?.array.length) {
      const indices = indexAttr.array;
      for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = [indices[i], indices[i + 1], indices[i + 2]];
        addEdge(a, b);
        addEdge(b, c);
        addEdge(c, a);
      }
    } else {
      for (let i = 0; i + 2 < vertexCount; i += 3) {
        addEdge(i, i + 1);
        addEdge(i + 1, i + 2);
        addEdge(i + 2, i);
      }
    }

    return edges;
  }

  private getShaderMaterial(): THREE.ShaderMaterial {
    if (!this.shaderMaterial) {
      this.shaderMaterial = new THREE.ShaderMaterial({
        vertexShader: this.getVertexShader(),
        fragmentShader: this.getFragmentShader(),
        uniforms: {
          // Topology overlay uniforms
          thickness: { value: 2.0 },
          color: { value: new THREE.Color(0xe6e6e6) },
          resolution: { value: new THREE.Vector2(1920, 1080) },

          // Add MaterialX expected uniforms (adjust based on your MaterialX requirements)
          time: { value: 0.0 },
          opacity: { value: 1.0 },
          // Add other uniforms your MaterialX service expects
        },
        transparent: false,
        depthTest: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });

      // Mark as overlay material
      (this.shaderMaterial as any).isTopologyOverlayMaterial = true;
    }
    return this.shaderMaterial as THREE.ShaderMaterial;
  }

  private getVertexShader(): string {
    return `
      uniform vec2 resolution;
      uniform float thickness;
      
      attribute vec3 direction;
      attribute float side;
      
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vec4 mvDir = modelViewMatrix * vec4(direction, 0.0);
        
        // Project to clip space
        vec4 clipPos = projectionMatrix * mvPos;
        vec4 clipDir = projectionMatrix * (mvPos + mvDir) - clipPos;
        
        // Convert to screen space
        vec2 screenPos = clipPos.xy / clipPos.w;
        vec2 screenDir = normalize(clipDir.xy / clipPos.w);
        
        // Perpendicular direction for thickness
        vec2 perpDir = vec2(-screenDir.y, screenDir.x);
        
        // Expand quad in screen space
        vec2 offset = perpDir * side * thickness / resolution;
        screenPos += offset;
        
        // Convert back to clip space
        gl_Position = vec4(screenPos * clipPos.w, clipPos.z, clipPos.w);
      }
    `;
  }

  private getFragmentShader(): string {
    return `
      uniform vec3 color;
      
      void main() {
        gl_FragColor = vec4(color, 0.0);
      }
    `;
  }

  updateResolution(width: number, height: number): void {
    if (this.shaderMaterial) {
      this.shaderMaterial.uniforms['resolution'].value.set(width, height);
    }
  }

  setThickness(thickness: number): void {
    if (this.shaderMaterial) {
      this.shaderMaterial.uniforms['thickness'].value = thickness;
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

  getTopologyOverlay(targetObject: THREE.Object3D): THREE.Mesh | null {
    return this.entries.get(targetObject.uuid)?.overlay || null;
  }

  removeTopologyOverlay(targetObject: THREE.Object3D): void {
    const entry = this.entries.get(targetObject.uuid);
    if (!entry) return;

    entry.overlay.geometry.dispose();
    this.entries.delete(targetObject.uuid);
  }

  updateOverlayTransform(targetObject: THREE.Object3D): void {
    const entry = this.entries.get(targetObject.uuid);
    if (entry) {
      entry.overlay.matrix.copy(targetObject.matrixWorld);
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
  }
}
