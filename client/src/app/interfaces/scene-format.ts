// Central types used by exporter, bundler and engine loader.

export type GLTFJson = any;

export interface SceneBundle {
  gltf: GLTFJson;
  extensions?: { [extensionName: string]: any };
  version: string; // bundle format version
  metadata?: SceneMetadata;
}

/** Export configuration used by the exporter UI and services */
export interface ExportConfig {
  format: 'GLB' | 'GLTF';
  embedAssets: boolean;
  includeExtensions?: string[];
  maxTextureSize?: number;
  enableDraco?: boolean;
}

export interface SceneMetadata {
  name?: string;
  author?: string;
  version?: string;
  createdAt?: string;
  lastModified?: string;
  tags?: string[];
  thumbnail?: string;
  bounds?: BoundingBox;
}

export interface BoundingBox {
  min: [number, number, number];
  max: [number, number, number];
}

export interface PlatformMetadata {
  version: string;
  author?: string;
  created?: string;
  tags?: string[];
  thumbnail?: string; // URI or asset key
  note?: string;
}

export interface HierarchyEntry {
  uuid: string;
  name?: string;
  parent?: string | null;
}
export interface HierarchyExtensionData {
  nodes: HierarchyEntry[];
}

export interface ModifierEntry {
  id: string;
  type: string;
  parameters: Record<string, unknown>;
  applied?: boolean;
}

export interface SimulationCacheEntry {
  id: string;
  type: 'vdb' | 'mesh-frames' | 'particles' | 'cloth' | string;
  startFrame: number;
  endFrame: number;
  sampleRate: number;
  cacheUris: Array<{ frame: number; uri: string }>;
  format?: string; // optional codec hint
}

export interface RenderSettings {
  engine?: 'path-tracer' | 'raster' | 'hybrid';
  samples?: number;
  exposure?: number;
  colorSpace?: 'srgb' | 'rec2020' | 'aces';
  denoiser?: boolean;
}

export const EXTENSION_NAMES = {
  PLATFORM_METADATA: 'EXT_platform_metadata',
  HIERARCHY: 'EXT_platform_hierarchy',
  MODIFIERS: 'EXT_platform_modifiers',
  SIMULATION_CACHE: 'EXT_platform_simulation_cache',
  RENDER_SETTINGS: 'EXT_platform_render_settings',
} as const;
