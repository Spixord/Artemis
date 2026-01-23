import * as THREE from 'three';

export enum OverlayType {
  VERTEX = 'vertex',
  EDGE = 'edge',
  FACE = 'face',
}

export interface MeshTopologyData {
  // Base mesh data
  positions: Float32Array;
  indices: Uint32Array;
  normals?: Float32Array;
  uvs?: Float32Array;

  // Topology data from WASM
  edgePairs: Uint32Array;
  edgeFaces: Int32Array;
  faceToEdge: Uint32Array;
  vertexFaceOffsets: Uint32Array;
  vertexFaces: Uint32Array;
  faceCenters: Float32Array;
  faceNormals: Float32Array;
  triangleFaceIds: Uint32Array;
  faceIds: Uint32Array;
  loops: Uint32Array;
  faceCounts: Uint32Array;

  // Version tracking
  topologyVersion: number;
}

export interface OverlayLayer {
  type: OverlayType;
  object: THREE.Object3D;
  material: THREE.Material;
  geometry: THREE.BufferGeometry;
  visible: boolean;

  dispose(): void;

  updateSelection(indices: number[]): void;

  setVisibility(visible: boolean): void;
}

export interface OverlayColors {
  default: THREE.Color;
  selected: THREE.Color;
}

export interface SelectionResult {
  type: OverlayType;
  index: number;
  worldPosition: THREE.Vector3;
  object: THREE.Object3D;
}

export interface OverlayHandle {
  mesh: THREE.Mesh;
  topologyData: MeshTopologyData;
  layers: Map<OverlayType, OverlayLayer>;
  activeType: OverlayType;
  selectedIndices: Set<number>;
}
