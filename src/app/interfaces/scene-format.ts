export interface SceneBundle {
  gltf: GLTFDocument;
  extensions: SceneExtensions;
  version: string;
  metadata: SceneMetadata;
  /** Asset manifest and dependencies */
  assets: AssetManifest;
}

export interface GLTFDocument {
  asset: GLTFAsset;
  scene?: number;
  scenes?: GLTFScene[];
  nodes?: GLTFNode[];
  meshes?: GLTFMesh[];
  materials?: GLTFMaterial[];
  textures?: GLTFTexture[];
  images?: GLTFImage[];
  samplers?: GLTFSampler[];
  buffers?: GLTFBuffer[];
  bufferViews?: GLTFBufferView[];
  accessors?: GLTFAccessor[];
  animations?: GLTFAnimation[];
  cameras?: GLTFCamera[];
  extensions?: { [key: string]: any };
  extensionsUsed?: string[];
  extensionsRequired?: string[];
}

export interface GLTFAsset {
  version: string;
  generator?: string;
  copyright?: string;
  minVersion?: string;
}

export interface GLTFScene {
  name?: string;
  nodes?: number[];
  extensions?: { [key: string]: any };
}

export interface GLTFNode {
  name?: string;
  mesh?: number;
  camera?: number;
  children?: number[];
  matrix?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
  weights?: number[];
  extensions?: { [key: string]: any };
}

export interface GLTFMesh {
  name?: string;
  primitives: GLTFPrimitive[];
  weights?: number[];
  extensions?: { [key: string]: any };
}

export interface GLTFPrimitive {
  attributes: { [key: string]: number };
  indices?: number;
  material?: number;
  mode?: number;
  targets?: { [key: string]: number }[];
  extensions?: { [key: string]: any };
}

export interface GLTFMaterial {
  name?: string;
  pbrMetallicRoughness?: GLTFPBRMetallicRoughness;
  normalTexture?: GLTFNormalTextureInfo;
  occlusionTexture?: GLTFOcclusionTextureInfo;
  emissiveTexture?: GLTFTextureInfo;
  emissiveFactor?: number[];
  alphaMode?: 'OPAQUE' | 'MASK' | 'BLEND';
  alphaCutoff?: number;
  doubleSided?: boolean;
  extensions?: { [key: string]: any };
}

export interface GLTFPBRMetallicRoughness {
  baseColorFactor?: number[];
  baseColorTexture?: GLTFTextureInfo;
  metallicFactor?: number;
  roughnessFactor?: number;
  metallicRoughnessTexture?: GLTFTextureInfo;
}

export interface GLTFTextureInfo {
  index: number;
  texCoord?: number;
  extensions?: { [key: string]: any };
}

export interface GLTFNormalTextureInfo extends GLTFTextureInfo {
  scale?: number;
}

export interface GLTFOcclusionTextureInfo extends GLTFTextureInfo {
  strength?: number;
}

export interface GLTFTexture {
  sampler?: number;
  source?: number;
  name?: string;
  extensions?: { [key: string]: any };
}

export interface GLTFImage {
  uri?: string;
  mimeType?: string;
  bufferView?: number;
  name?: string;
  extensions?: { [key: string]: any };
}

export interface GLTFSampler {
  magFilter?: number;
  minFilter?: number;
  wrapS?: number;
  wrapT?: number;
  name?: string;
  extensions?: { [key: string]: any };
}

export interface GLTFBuffer {
  uri?: string;
  byteLength: number;
  name?: string;
  extensions?: { [key: string]: any };
}

export interface GLTFBufferView {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
  target?: number;
  name?: string;
  extensions?: { [key: string]: any };
}

export interface GLTFAccessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  normalized?: boolean;
  count: number;
  type: string;
  max?: number[];
  min?: number[];
  sparse?: GLTFAccessorSparse;
  name?: string;
  extensions?: { [key: string]: any };
}

export interface GLTFAccessorSparse {
  count: number;
  indices: GLTFAccessorSparseIndices;
  values: GLTFAccessorSparseValues;
}

export interface GLTFAccessorSparseIndices {
  bufferView: number;
  byteOffset?: number;
  componentType: number;
  extensions?: { [key: string]: any };
}

export interface GLTFAccessorSparseValues {
  bufferView: number;
  byteOffset?: number;
  extensions?: { [key: string]: any };
}

export interface GLTFAnimation {
  name?: string;
  channels: GLTFAnimationChannel[];
  samplers: GLTFAnimationSampler[];
  extensions?: { [key: string]: any };
}

export interface GLTFAnimationChannel {
  sampler: number;
  target: GLTFAnimationChannelTarget;
  extensions?: { [key: string]: any };
}

export interface GLTFAnimationChannelTarget {
  node?: number;
  path: string;
  extensions?: { [key: string]: any };
}

export interface GLTFAnimationSampler {
  input: number;
  interpolation?: 'LINEAR' | 'STEP' | 'CUBICSPLINE';
  output: number;
  extensions?: { [key: string]: any };
}

export interface GLTFCamera {
  name?: string;
  orthographic?: GLTFCameraOrthographic;
  perspective?: GLTFCameraPerspective;
  type: 'perspective' | 'orthographic';
  extensions?: { [key: string]: any };
}

export interface GLTFCameraOrthographic {
  xmag: number;
  ymag: number;
  zfar: number;
  znear: number;
  extensions?: { [key: string]: any };
}

export interface GLTFCameraPerspective {
  aspectRatio?: number;
  yfov: number;
  zfar?: number;
  znear: number;
  extensions?: { [key: string]: any };
}

// ========== CUSTOM EXTENSIONS ==========

export interface SceneExtensions {
  /** Editor metadata extension */
  EDITOR_metadata?: EditorMetadataExtension;
  /** Enhanced hierarchy extension */
  EDITOR_hierarchy?: HierarchyExtension;
  /** Editor state extension */
  EDITOR_state?: EditorStateExtension;
  /** Future modifier extension */
  EDITOR_modifiers?: ModifierExtension;
  /** Custom extensions */
  [key: string]: any;
}

export interface EditorMetadataExtension {
  editorVersion: string;
  createdBy: string;
  createdAt: string;
  lastModified: string;
  exportSettings: ExportSettings;
  sceneStatistics: SceneStatistics;
}

export interface ExportSettings {
  coordinateSystem: 'Y_UP' | 'Z_UP';
  units: 'METERS' | 'CENTIMETERS' | 'MILLIMETERS';
  optimizations: string[];
  compression: CompressionSettings;
}

export interface CompressionSettings {
  geometry: boolean;
  textures: boolean;
  animations: boolean;
}

export interface SceneStatistics {
  triangleCount: number;
  vertexCount: number;
  materialCount: number;
  textureCount: number;
  objectCount: number;
  lightCount: number;
  cameraCount: number;
}

export interface HierarchyExtension {
  groups: HierarchyGroup[];
  layers: Layer[];
  selectionSets: SelectionSet[];
}

export interface HierarchyGroup {
  id: string;
  name: string;
  nodeIndices: number[];
  visible: boolean;
  locked: boolean;
  color?: string;
}

export interface Layer {
  id: string;
  name: string;
  nodeIndices: number[];
  visible: boolean;
  color?: string;
}

export interface SelectionSet {
  id: string;
  name: string;
  nodeIndices: number[];
}

export interface EditorStateExtension {
  cameras: EditorCamera[];
  lighting: LightingSetup;
  viewport: ViewportSettings;
}

export interface EditorCamera {
  name: string;
  position: [number, number, number];
  target: [number, number, number];
  up: [number, number, number];
  fov?: number;
  near?: number;
  far?: number;
}

export interface LightingSetup {
  environmentMap?: string;
  exposure: number;
  shadows: boolean;
  ambientIntensity: number;
}

export interface ViewportSettings {
  shadingMode: 'SOLID' | 'WIREFRAME' | 'MATERIAL' | 'RENDERED';
  showGrid: boolean;
  showAxes: boolean;
  gridSize: number;
}

export interface ModifierExtension {
  modifiers: Modifier[];
  simulationCaches: SimulationCache[];
}

export interface Modifier {
  id: string;
  type: string;
  targetNodeIndex: number;
  parameters: { [key: string]: any };
  enabled: boolean;
}

export interface SimulationCache {
  id: string;
  type: string;
  targetNodeIndex: number;
  dataUri: string;
  frameCount: number;
  compressed: boolean;
}

export interface SceneMetadata {
  name: string;
  description?: string;
  author: string;
  version: string;
  createdAt: string;
  lastModified: string;
  tags: string[];
  thumbnail?: string;
  bounds: BoundingBox;
}

export interface BoundingBox {
  min: [number, number, number];
  max: [number, number, number];
  center: [number, number, number];
  size: [number, number, number];
}

// ========== ASSET MANIFEST ==========

export interface AssetManifest {
  assets: AssetEntry[];
  dependencies: DependencyGraph;
  totalSize: number;
  checksums: { [assetId: string]: string };
}

export interface AssetEntry {
  id: string;
  name: string;
  type: AssetType;
  uri: string;
  size: number;
  mimeType: string;
  compression?: CompressionInfo;
  metadata?: AssetMetadata;
}

export type AssetType =
  | 'TEXTURE'
  | 'GEOMETRY'
  | 'MATERIAL'
  | 'ANIMATION'
  | 'AUDIO'
  | 'SIMULATION_CACHE'
  | 'SHADER'
  | 'OTHER';

export interface CompressionInfo {
  algorithm: string;
  originalSize: number;
  compressedSize: number;
  ratio: number;
}

export interface AssetMetadata {
  [key: string]: any;
}

export interface DependencyGraph {
  nodes: DependencyNode[];
  edges: DependencyEdge[];
}

export interface DependencyNode {
  id: string;
  assetId: string;
  type: AssetType;
}

export interface DependencyEdge {
  from: string;
  to: string;
  type: DependencyType;
}

export type DependencyType =
  | 'REQUIRES'
  | 'REFERENCES'
  | 'OPTIONAL'
  | 'DERIVED_FROM';

export interface ExportConfig {
  format: 'GLB' | 'GLTF';
  embedAssets: boolean;
  optimizeGeometry: boolean;
  optimizeTextures: boolean;
  compressionLevel: number;
  includeExtensions: string[];
  targetPlatform: 'WEB' | 'VULKAN' | 'UNIVERSAL';
  maxTextureSize: number;
  generateMipmaps: boolean;
}

export interface ValidationResult {
  isValid: boolean;
  errors: ValidationError[];
  warnings: ValidationWarning[];
  statistics: ValidationStatistics;
}

export interface ValidationError {
  code: string;
  message: string;
  severity: 'ERROR' | 'WARNING' | 'INFO';
  location?: string;
}

export interface ValidationWarning extends ValidationError {
  suggestion?: string;
}

export interface ValidationStatistics {
  totalNodes: number;
  totalAssets: number;
  memoryUsage: number;
  estimatedLoadTime: number;
}
