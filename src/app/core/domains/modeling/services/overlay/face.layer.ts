import * as THREE from 'three';
import {
  MeshTopologyData,
  OverlayColors,
  OverlayLayer,
  OverlayType,
} from '../../types/overlay.types';
import { ShaderLoaderService } from '@app/core/shader-loader.service';

export class FaceLayer implements OverlayLayer {
  private readonly shaderLoaderService: ShaderLoaderService;

  readonly type = OverlayType.FACE;
  readonly object: THREE.Group;
  material!: THREE.ShaderMaterial;
  readonly geometry: THREE.BufferGeometry;

  private readonly fillMesh: THREE.Mesh;
  private readonly edgeLines: THREE.LineSegments;
  private readonly edgeGeometry: THREE.BufferGeometry;
  private readonly edgeMaterial: THREE.ShaderMaterial;

  private overlayTexture: THREE.DataTexture = new THREE.DataTexture(
    new Uint8Array(0),
    1,
    1,
    THREE.RGBAFormat,
  );
  private textureData: Uint8Array = new Uint8Array(0);
  private readonly faceCount: number;
  private isDisposed = false;

  constructor(
    private topologyData: MeshTopologyData,
    private colors: OverlayColors,
    shaderLoaderService: ShaderLoaderService,
  ) {
    this.shaderLoaderService = shaderLoaderService;

    this.faceCount = this.topologyData.faceIds.length;
    this.createTexture();

    this.geometry = this.createGeometry();
    this.createMaterial().then((mat) => {
      if (!this.isDisposed) {
        this.material = mat;
        this.fillMesh.material = mat;
      }
    });
    this.fillMesh = new THREE.Mesh(this.geometry, this.material);
    this.fillMesh.frustumCulled = false;
    this.fillMesh.renderOrder = 998;

    this.edgeGeometry = this.createEdgeGeometry();
    this.edgeMaterial = this.createEdgeMaterial();
    this.edgeLines = new THREE.LineSegments(
      this.edgeGeometry,
      this.edgeMaterial,
    );
    this.edgeLines.frustumCulled = false;
    this.edgeLines.renderOrder = 999;

    // Group both together
    this.object = new THREE.Group();
    this.object.add(this.fillMesh);
    this.object.add(this.edgeLines);

    this.visible = false;
  }

  visible: boolean;

  private createTexture(): void {
    // 1D RGBA texture for face colors
    this.textureData = new Uint8Array(this.faceCount * 4);
    const defaultColor = this.colors.default;
    for (let i = 0; i < this.faceCount; i++) {
      this.textureData[i * 4] = Math.floor(defaultColor.r * 255);
      this.textureData[i * 4 + 1] = Math.floor(defaultColor.g * 255);
      this.textureData[i * 4 + 2] = Math.floor(defaultColor.b * 255);
      this.textureData[i * 4 + 3] = 0;
    }

    this.overlayTexture = new THREE.DataTexture(
      this.textureData,
      this.faceCount,
      1,
      THREE.RGBAFormat,
      THREE.UnsignedByteType,
    );
    this.overlayTexture.minFilter = THREE.NearestFilter;
    this.overlayTexture.magFilter = THREE.NearestFilter;
    this.overlayTexture.generateMipmaps = false;
    this.overlayTexture.needsUpdate = true;
  }

  private createGeometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    const positions = this.topologyData.positions;
    const indices = this.topologyData.indices;
    const normals = this.topologyData.normals;
    const uvs = this.topologyData.uvs;
    const triFaceIds = this.topologyData.triangleFaceIds;

    const triCount = indices.length / 3;
    if (triFaceIds.length !== triCount) {
      console.warn(
        'triangleFaceIds length mismatch',
        triFaceIds.length,
        triCount,
      );
    }

    const outPos: number[] = [];
    const outNormals: number[] = [];
    const outUVs: number[] = [];
    const faceIdAttr: number[] = [];
    const bary: number[] = [];

    for (let triIdx = 0; triIdx < triCount; triIdx++) {
      const ia = indices[triIdx * 3] as number;
      const ib = indices[triIdx * 3 + 1] as number;
      const ic = indices[triIdx * 3 + 2] as number;

      outPos.push(
        positions[ia * 3],
        positions[ia * 3 + 1],
        positions[ia * 3 + 2],
        positions[ib * 3],
        positions[ib * 3 + 1],
        positions[ib * 3 + 2],
        positions[ic * 3],
        positions[ic * 3 + 1],
        positions[ic * 3 + 2],
      );

      if (normals) {
        outNormals.push(
          normals[ia * 3],
          normals[ia * 3 + 1],
          normals[ia * 3 + 2],
          normals[ib * 3],
          normals[ib * 3 + 1],
          normals[ib * 3 + 2],
          normals[ic * 3],
          normals[ic * 3 + 1],
          normals[ic * 3 + 2],
        );
      }

      if (uvs) {
        outUVs.push(
          uvs[ia * 2],
          uvs[ia * 2 + 1],
          uvs[ib * 2],
          uvs[ib * 2 + 1],
          uvs[ic * 2],
          uvs[ic * 2 + 1],
        );
      }

      const faceId = triFaceIds[triIdx] ?? -1;
      faceIdAttr.push(faceId, faceId, faceId);

      bary.push(
        1,
        0,
        0, // vertex A
        0,
        1,
        0, // vertex B
        0,
        0,
        1, // vertex C
      );
    }

    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(outPos), 3).setUsage(
        THREE.StaticDrawUsage,
      ),
    );

    if (outNormals.length > 0) {
      geometry.setAttribute(
        'normal',
        new THREE.BufferAttribute(new Float32Array(outNormals), 3).setUsage(
          THREE.StaticDrawUsage,
        ),
      );
    } else {
      geometry.computeVertexNormals();
    }

    if (outUVs.length > 0) {
      geometry.setAttribute(
        'uv',
        new THREE.BufferAttribute(new Float32Array(outUVs), 2).setUsage(
          THREE.StaticDrawUsage,
        ),
      );
    }

    geometry.setAttribute(
      'faceId',
      new THREE.BufferAttribute(new Float32Array(faceIdAttr), 1).setUsage(
        THREE.StaticDrawUsage,
      ),
    );

    geometry.setAttribute(
      'barycentric',
      new THREE.BufferAttribute(new Float32Array(bary), 3).setUsage(
        THREE.StaticDrawUsage,
      ),
    );

    geometry.computeBoundingSphere();
    return geometry;
  }

  private createEdgeGeometry(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    const positions = this.topologyData.positions;
    const loops = this.topologyData.loops;
    const faceCounts = this.topologyData.faceCounts;

    const edgePositions: number[] = [];
    const edgeFaceIds: number[] = [];

    let loopOffset = 0;
    for (let fi = 0; fi < faceCounts.length; fi++) {
      const count = faceCounts[fi];
      if (count < 2) {
        loopOffset += count;
        continue;
      }
      for (let k = 0; k < count; k++) {
        const ia = loops[loopOffset + k] as number;
        const ib = loops[loopOffset + ((k + 1) % count)] as number;

        edgePositions.push(
          positions[ia * 3],
          positions[ia * 3 + 1],
          positions[ia * 3 + 2],
          positions[ib * 3],
          positions[ib * 3 + 1],
          positions[ib * 3 + 2],
        );
        edgeFaceIds.push(fi, fi);
      }
      loopOffset += count;
    }

    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(edgePositions), 3),
    );
    geometry.setAttribute(
      'faceId',
      new THREE.BufferAttribute(new Float32Array(edgeFaceIds), 1),
    );

    return geometry;
  }

  private async createMaterial(): Promise<THREE.ShaderMaterial> {
    const [vertexShader, fragmentShader] = await Promise.all([
      this.shaderLoaderService.load('overlay/face/vertex.glsl'),
      this.shaderLoaderService.load('overlay/face/fragment.glsl'),
    ]);

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        overlayTexture: { value: this.overlayTexture },
        faceCount: { value: this.faceCount },
        selectedFillColor: { value: new THREE.Color(0xa100ff) },
      },
      vertexShader: vertexShader,
      fragmentShader: fragmentShader,
      side: THREE.DoubleSide,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -1;
    mat.polygonOffsetUnits = -4;

    return mat;
  }

  private createEdgeMaterial(): THREE.ShaderMaterial {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        overlayTexture: { value: this.overlayTexture },
        faceCount: { value: this.faceCount },
        edgeColor: { value: new THREE.Color(0x1a1a1a) },
        selectedEdgeColor: { value: new THREE.Color(0xa100ff) },
      },
      vertexShader: `
        attribute float faceId;
        
        varying float vFaceId;

        void main() {
          vFaceId = faceId;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        uniform sampler2D overlayTexture;
        uniform float faceCount;
        uniform vec3 edgeColor;
        uniform vec3 selectedEdgeColor;
        
        varying float vFaceId;

        void main() {
          int fi = int(floor(vFaceId + 0.5));
          if (fi < 0 || fi >= int(faceCount)) discard;

          vec4 col = texelFetch(overlayTexture, ivec2(fi, 0), 0);
          bool isSelected = col.a > (1.0/255.0);

          if (isSelected) {
            gl_FragColor = vec4(selectedEdgeColor, 1.0);
          } else {
            gl_FragColor = vec4(edgeColor, 1.0);
          }
        }
      `,
      transparent: false,
      depthTest: true,
      depthWrite: false,
      linewidth: 1,
    });

    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -2;
    mat.polygonOffsetUnits = -4;

    return mat;
  }

  public updateGeometry(topologyData: MeshTopologyData): void {
    // Dispose old geometries
    try {
      this.geometry.dispose();
    } catch (e) {}
    try {
      this.edgeGeometry.dispose();
    } catch (e) {}

    const newGeometry = this.createGeometry();
    const newEdgeGeometry = this.createEdgeGeometry();

    this.fillMesh.geometry.dispose();
    this.fillMesh.geometry = newGeometry;

    this.edgeLines.geometry.dispose();
    this.edgeLines.geometry = newEdgeGeometry;

    this.topologyData = topologyData;
  }

  updateSelection(indices: number[]): void {
    const defaultColor = this.colors.default;
    const selectedColor = this.colors.selected;

    for (let i = 0; i < this.faceCount; i++) {
      this.textureData[i * 4] = Math.floor(defaultColor.r * 255);
      this.textureData[i * 4 + 1] = Math.floor(defaultColor.g * 255);
      this.textureData[i * 4 + 2] = Math.floor(defaultColor.b * 255);
      this.textureData[i * 4 + 3] = 0;
    }

    for (const faceIndex of indices) {
      if (faceIndex < this.faceCount && faceIndex >= 0) {
        this.textureData[faceIndex * 4] = Math.floor(selectedColor.r * 255);
        this.textureData[faceIndex * 4 + 1] = Math.floor(selectedColor.g * 255);
        this.textureData[faceIndex * 4 + 2] = Math.floor(selectedColor.b * 255);
        this.textureData[faceIndex * 4 + 3] = 255;
      }
    }

    this.overlayTexture.needsUpdate = true;
  }

  updateResolution(width: number, height: number): void {
    // Not needed anymore
  }

  setVisibility(visible: boolean): void {
    this.visible = visible;
    this.object.visible = visible;
  }

  dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;

    try {
      this.geometry.dispose();
    } catch (e) {
      console.warn('Error disposing fill geometry:', e);
    }

    // Only dispose material if it was actually set
    if (this.material && this.material instanceof THREE.ShaderMaterial) {
      try {
        this.material.dispose();
      } catch (e) {
        console.warn('Error disposing fill material:', e);
      }
    }

    try {
      this.edgeGeometry.dispose();
    } catch (e) {
      console.warn('Error disposing edge geometry:', e);
    }

    try {
      this.edgeMaterial.dispose();
    } catch (e) {
      console.warn('Error disposing edge material:', e);
    }

    try {
      this.overlayTexture.dispose();
    } catch (e) {
      console.warn('Error disposing texture:', e);
    }
  }
}
