import * as THREE from 'three';
import {
  MeshTopologyData,
  OverlayColors,
  OverlayLayer,
  OverlayType,
} from '../../types/overlay.types';

export class FaceLayer implements OverlayLayer {
  readonly type = OverlayType.FACE;
  readonly object: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly geometry: THREE.BufferGeometry;

  private overlayTexture: THREE.DataTexture = new THREE.DataTexture(
    new Uint8Array(0),
    1,
    1,
    THREE.RGBAFormat,
  );
  private textureData: Uint8Array = new Uint8Array(0);
  private readonly faceCount: number;

  constructor(
    private topologyData: MeshTopologyData,
    private colors: OverlayColors,
  ) {
    this.faceCount = this.topologyData.faceIds.length;
    this.createTexture();
    this.geometry = this.createGeometry();
    this.material = this.createMaterial();
    this.object = new THREE.Mesh(this.geometry, this.material);

    this.object.frustumCulled = false;
    this.object.renderOrder = 998;
    this.visible = false;
  }

  visible: boolean;

  private createTexture(): void {
    // 1D texture for face colors (RGBA per face)
    this.textureData = new Uint8Array(this.faceCount * 4);

    // Initialize all faces transparent (no fill). RGB can be set to default but alpha=0.
    const defaultColor = this.colors.default;
    for (let i = 0; i < this.faceCount; i++) {
      this.textureData[i * 4] = Math.floor(defaultColor.r * 255);
      this.textureData[i * 4 + 1] = Math.floor(defaultColor.g * 255);
      this.textureData[i * 4 + 2] = Math.floor(defaultColor.b * 255);
      this.textureData[i * 4 + 3] = 0; // fully transparent by default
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

    // First pass: group triangles by face
    const faceTriangles = new Map<number, number[]>();
    for (let i = 0; i < triCount; i++) {
      const faceId = triFaceIds[i];
      if (!faceTriangles.has(faceId)) {
        faceTriangles.set(faceId, []);
      }
      faceTriangles.get(faceId)!.push(i);
    }

    // Second pass: build geometry with proper barycentric coords per face
    const outPos: number[] = [];
    const outNormals: number[] = [];
    const outUVs: number[] = [];
    const faceIdAttr: number[] = [];
    const bary: number[] = [];

    for (const [faceId, triangles] of faceTriangles) {
      // Collect all unique vertices for this face
      const faceVertIndices = new Set<number>();
      for (const triIdx of triangles) {
        faceVertIndices.add(indices[triIdx * 3]);
        faceVertIndices.add(indices[triIdx * 3 + 1]);
        faceVertIndices.add(indices[triIdx * 3 + 2]);
      }

      const uniqueVerts = Array.from(faceVertIndices);
      const vertCount = uniqueVerts.length;

      // Create a mapping from original vertex index to barycentric index
      const vertToBaryIndex = new Map<number, number>();
      uniqueVerts.forEach((vertIdx, baryIdx) => {
        vertToBaryIndex.set(vertIdx, baryIdx);
      });

      // Process each triangle in this face
      for (const triIdx of triangles) {
        const ia = indices[triIdx * 3];
        const ib = indices[triIdx * 3 + 1];
        const ic = indices[triIdx * 3 + 2];

        // Get barycentric indices for these vertices
        const baryA = vertToBaryIndex.get(ia)!;
        const baryB = vertToBaryIndex.get(ib)!;
        const baryC = vertToBaryIndex.get(ic)!;

        // Add positions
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

        // Add normals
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

        // Add UVs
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

        // Add face ID (same for all 3 vertices)
        faceIdAttr.push(faceId, faceId, faceId);

        // Add barycentric coordinates based on logical face boundary
        // Each vertex gets a unique index in the face's vertex list
        const baryCoords = new Array(vertCount).fill(0);

        // Vertex A
        const baryVecA = [...baryCoords];
        baryVecA[baryA] = 1;
        bary.push(
          ...baryVecA
            .slice(0, 3)
            .concat(Array(Math.max(0, 3 - baryVecA.length)).fill(0))
            .slice(0, 3),
        );

        // Vertex B
        const baryVecB = [...baryCoords];
        baryVecB[baryB] = 1;
        bary.push(
          ...baryVecB
            .slice(0, 3)
            .concat(Array(Math.max(0, 3 - baryVecB.length)).fill(0))
            .slice(0, 3),
        );

        // Vertex C
        const baryVecC = [...baryCoords];
        baryVecC[baryC] = 1;
        bary.push(
          ...baryVecC
            .slice(0, 3)
            .concat(Array(Math.max(0, 3 - baryVecC.length)).fill(0))
            .slice(0, 3),
        );
      }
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

  private createMaterial(): THREE.ShaderMaterial {
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        overlayTexture: { value: this.overlayTexture },
        faceCount: { value: this.faceCount },
        edgeWidth: { value: 1.0 }, // thickness in screen space
        edgeColor: { value: new THREE.Color(0x000000) },
        selectedEdgeColor: { value: new THREE.Color(0xa100ff) },
        selectedFillColor: { value: new THREE.Color(0xa100ff) },
        resolution: { value: new THREE.Vector2(1920, 1080) },
      },
      vertexShader: `
      attribute float faceId;
      attribute vec3 barycentric;
      varying float vFaceId;
      varying vec3 vBary;
      varying vec4 vScreenPos;
      
      void main() {
        vFaceId = faceId;
        vBary = barycentric;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        vScreenPos = gl_Position;
      }
    `,
      fragmentShader: `
      uniform sampler2D overlayTexture;
      uniform float faceCount;
      uniform float edgeWidth;
      uniform vec3 edgeColor;
      uniform vec3 selectedEdgeColor;
      uniform vec3 selectedFillColor;
      uniform vec2 resolution;
      
      varying float vFaceId;
      varying vec3 vBary;
      varying vec4 vScreenPos;
      
      float edgeFactor() {
        vec3 d = fwidth(vBary);
        vec3 a3 = smoothstep(vec3(0.0), d * edgeWidth, vBary);
        return min(min(a3.x, a3.y), a3.z);
      }
      
      void main() {
        int fi = int(floor(vFaceId + 0.5));
        if (fi < 0 || fi >= int(faceCount)) discard;
        
        vec4 col = texelFetch(overlayTexture, ivec2(fi, 0), 0);
        bool isSelected = col.a > (1.0/255.0);
        
        float edge = edgeFactor();
        
        if (isSelected) {
          // Selected face: purple fill with purple edges
          vec3 fillColor = selectedFillColor;
          vec3 wireColor = selectedEdgeColor;
          float fillAlpha = 0.5; // 50% transparency for fill
          
          // Mix between edge and fill
          vec3 finalColor = mix(wireColor, fillColor, edge);
          float finalAlpha = mix(1.0, fillAlpha, edge);
          
          gl_FragColor = vec4(finalColor, finalAlpha);
        } else {
          // Unselected face: only show thin black edges
          if (edge > 0.99) {
            discard;
          }
          gl_FragColor = vec4(edgeColor, 1.0);
        }
      }
    `,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    // reduce z-fighting
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -1;
    mat.polygonOffsetUnits = -4;

    return mat;
  }

  updateSelection(indices: number[]): void {
    const defaultColor = this.colors.default;
    const selectedColor = this.colors.selected;

    // Reset alpha for all faces to transparent (no fill)
    for (let i = 0; i < this.faceCount; i++) {
      this.textureData[i * 4] = Math.floor(defaultColor.r * 255);
      this.textureData[i * 4 + 1] = Math.floor(defaultColor.g * 255);
      this.textureData[i * 4 + 2] = Math.floor(defaultColor.b * 255);
      this.textureData[i * 4 + 3] = 0; // transparent
    }

    // Set selected faces to filled color (opaque)
    for (const faceIndex of indices) {
      if (faceIndex < this.faceCount && faceIndex >= 0) {
        this.textureData[faceIndex * 4] = Math.floor(selectedColor.r * 255);
        this.textureData[faceIndex * 4 + 1] = Math.floor(selectedColor.g * 255);
        this.textureData[faceIndex * 4 + 2] = Math.floor(selectedColor.b * 255);
        this.textureData[faceIndex * 4 + 3] = 255; // fully visible fill
      }
    }

    this.overlayTexture.needsUpdate = true;
  }

  updateResolution(width: number, height: number): void {
    if (this.material.uniforms['resolution']) {
      this.material.uniforms['resolution'].value.set(width, height);
    }
  }

  setVisibility(visible: boolean): void {
    this.visible = visible;
    this.object.visible = visible;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.overlayTexture.dispose();
  }
}
