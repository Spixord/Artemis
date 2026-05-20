import { OverlayType } from './overlay-mode.types';
export { OverlayType };

export type MeshTopologyData = {
  // Raw geometry (mirrors what is already in the GMesh position / index buffers)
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

  topologyVersion: number;
};

export type OverlayHandle = {
  /** Three.js mesh UUID – used as the map key. */
  meshUuid: string;
  /** Integer handle passed to every WASM overlay call. */
  wasmHandle: number;
  activeType: OverlayType;
  selectedIndices: Set<number>;
};

export type SelectionResult = {
  type: OverlayType;
  /** Element index (vertex / edge / face) as returned by finish_pick_overlay. */
  index: number;
};
