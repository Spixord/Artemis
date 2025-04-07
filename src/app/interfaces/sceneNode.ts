// ========== BASE INTERFACES ==========

export interface Metadata {
  version: number;
  type: string;
  generator: string;
}

export interface Attributes {
  position: VectorAttribute;
  normal: VectorAttribute;
  uv: VectorAttribute;
}

export interface VectorAttribute {
  itemSize: number;
  type: string;
  array: number[];
  normalized: boolean;
}

export interface BoundingSphere {
  center: number[];
  radius: number;
}

export interface Geometry {
  uuid: string;
  type: string;
  data: {
    attributes: Attributes;
    boundingSphere: BoundingSphere;
  };
}

export interface Material {
  uuid: string;
  type: string;
  name: string;
  color: number;
  emissive: number;
  specular: number;
  shininess: number;
  envMapRotation: [number, number, number, string];
  reflectivity: number;
  refractionRatio: number;
  blendColor: number;
}

export interface ThreeObject {
  uuid: string;
  type: string;
  name: string;
  layers: number;
  matrix: number[];
  up: number[];
  geometry?: string;
  material?: string;
  children?: ThreeObject[];
}

// ========== SCENE GRAPH STRUCTURE ==========

export interface BaseNode {
  id: string;
  name: string;
  type: string;
  visible: boolean;
  selectable: boolean;
  depth: number;
  expanded: boolean;
}

export interface SceneNode extends BaseNode {
  children: GroupNode[];
  object: SceneObject;
}

export interface GroupNode extends BaseNode {
  children: MeshNode[];
  parentId: string;
  object: SceneObject;
}

export interface MeshNode extends BaseNode {
  children: unknown[];
  parentId: string;
  object: MeshObject;
  materialInfo: MaterialInfo;
}

// ========== OBJECT WRAPPERS ==========

export interface SceneObject {
  metadata: Metadata;
  geometries: Geometry[];
  materials: Material[];
  object: ThreeObject;
}

export interface MeshObject {
  metadata: Metadata;
  geometries: Geometry[];
  materials: Material[];
  object: ThreeObject;
}

export interface MaterialInfo {
  name: string;
  color: string;
  type: string;
}
