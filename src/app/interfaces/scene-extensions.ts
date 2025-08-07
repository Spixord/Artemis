import * as THREE from 'three';
import { BaseExtension, ExtensionRegistry } from '@extensions/base-extension';
import {
  EditorMetadataExtension,
  SceneStatistics,
  HierarchyExtension as HierarchyExtensionData,
  HierarchyGroup,
  Layer,
  SelectionSet,
  EditorStateExtension as EditorStateExtensionData,
  EditorCamera,
  LightingSetup,
  ViewportSettings,
} from './scene-format';

export interface SerializationContext {
  scene: THREE.Scene;
  objects: THREE.Object3D[];
  materials: THREE.Material[];
  textures: THREE.Texture[];
  nodeIndexMap: Map<string, number>;
  materialIndexMap: Map<string, number>;
  textureIndexMap: Map<string, number>;
  gltf?: any;
  currentExporter?: any;
}

export interface DeserializationContext {
  gltf: any;
  nodeMap: Map<number, THREE.Object3D>;
  materialMap: Map<number, THREE.Material>;
  textureMap: Map<number, THREE.Texture>;
}

export interface ValidationResult {
  isValid: boolean;
  errors: string[];
  warnings: string[];
}

export interface ExtensionSchema {
  type: 'object';
  properties: { [key: string]: any };
  required?: string[];
  additionalProperties?: boolean;
}

export class MetadataExtension extends BaseExtension {
  readonly name = 'EDITOR_metadata';
  readonly version = '1.0.0';
  readonly required = false;

  private metadata: EditorMetadataExtension | null = null;

  serialize(context: SerializationContext): EditorMetadataExtension {
    const statistics = this.calculateSceneStatistics(context);

    return {
      editorVersion: this.getEditorVersion(),
      createdBy: this.getCurrentUser(),
      createdAt: new Date().toISOString(),
      lastModified: new Date().toISOString(),
      exportSettings: {
        coordinateSystem: 'Z_UP',
        units: 'METERS',
        optimizations: ['MERGE_GEOMETRIES', 'DEDUPLICATE_MATERIALS'],
        compression: {
          geometry: true,
          textures: true,
          animations: false,
        },
      },
      sceneStatistics: statistics,
    };
  }

  deserialize(
    data: EditorMetadataExtension,
    context: DeserializationContext,
  ): void {
    this.metadata = data;
  }

  validate(data: any): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    if (!data.editorVersion) {
      errors.push('Missing editorVersion field');
    }

    if (!data.createdAt) {
      errors.push('Missing createdAt field');
    }

    if (
      data.sceneStatistics &&
      typeof data.sceneStatistics.triangleCount !== 'number'
    ) {
      warnings.push('Invalid triangleCount in scene statistics');
    }

    return {
      isValid: errors.length === 0,
      errors,
      warnings,
    };
  }

  getSchema(): ExtensionSchema {
    return {
      type: 'object',
      properties: {
        editorVersion: { type: 'string' },
        createdBy: { type: 'string' },
        createdAt: { type: 'string', format: 'date-time' },
        lastModified: { type: 'string', format: 'date-time' },
        exportSettings: {
          type: 'object',
          properties: {
            coordinateSystem: { type: 'string', enum: ['Y_UP', 'Z_UP'] },
            units: {
              type: 'string',
              enum: ['METERS', 'CENTIMETERS', 'MILLIMETERS'],
            },
            optimizations: { type: 'array', items: { type: 'string' } },
            compression: {
              type: 'object',
              properties: {
                geometry: { type: 'boolean' },
                textures: { type: 'boolean' },
                animations: { type: 'boolean' },
              },
            },
          },
        },
        sceneStatistics: {
          type: 'object',
          properties: {
            triangleCount: { type: 'number' },
            vertexCount: { type: 'number' },
            materialCount: { type: 'number' },
            textureCount: { type: 'number' },
            objectCount: { type: 'number' },
            lightCount: { type: 'number' },
            cameraCount: { type: 'number' },
          },
        },
      },
      required: ['editorVersion', 'createdAt'],
    };
  }

  getMetadata(): EditorMetadataExtension | null {
    return this.metadata;
  }

  private calculateSceneStatistics(
    context: SerializationContext,
  ): SceneStatistics {
    let triangleCount = 0;
    let vertexCount = 0;
    let lightCount = 0;
    let cameraCount = 0;

    context.scene.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        const geometry = object.geometry;
        if (geometry.index) {
          triangleCount += geometry.index.count / 3;
        } else if (geometry.attributes.position) {
          triangleCount += geometry.attributes.position.count / 3;
        }

        if (geometry.attributes.position) {
          vertexCount += geometry.attributes.position.count;
        }
      } else if (object instanceof THREE.Light) {
        lightCount++;
      } else if (object instanceof THREE.Camera) {
        cameraCount++;
      }
    });

    return {
      triangleCount: Math.floor(triangleCount),
      vertexCount,
      materialCount: context.materials.length,
      textureCount: context.textures.length,
      objectCount: context.objects.length,
      lightCount,
      cameraCount,
    };
  }

  private getEditorVersion(): string {
    return '1.0.0';
  }

  private getCurrentUser(): string {
    return 'Anonymous';
  }
}

export class HierarchyExtension extends BaseExtension {
  readonly name = 'EDITOR_hierarchy';
  readonly version = '1.0.0';
  readonly required = false;

  private hierarchyData: HierarchyExtensionData | null = null;

  serialize(context: SerializationContext): HierarchyExtensionData {
    const groups = this.extractGroups(context);
    const layers = this.extractLayers(context);
    const selectionSets = this.extractSelectionSets(context);

    return { groups, layers, selectionSets };
  }

  deserialize(
    data: HierarchyExtensionData,
    context: DeserializationContext,
  ): void {
    this.hierarchyData = data;
  }

  validate(data: any): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    if (data.groups && !Array.isArray(data.groups)) {
      errors.push('Groups must be an array');
    }

    if (data.layers && !Array.isArray(data.layers)) {
      errors.push('Layers must be an array');
    }

    return { isValid: errors.length === 0, errors, warnings };
  }

  getSchema(): ExtensionSchema {
    return {
      type: 'object',
      properties: {
        groups: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              name: { type: 'string' },
              nodeIndices: { type: 'array', items: { type: 'number' } },
              visible: { type: 'boolean' },
              locked: { type: 'boolean' },
              color: { type: 'string' },
            },
            required: ['id', 'name', 'nodeIndices'],
          },
        },
        layers: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              name: { type: 'string' },
              nodeIndices: { type: 'array', items: { type: 'number' } },
              visible: { type: 'boolean' },
              color: { type: 'string' },
            },
            required: ['id', 'name', 'nodeIndices'],
          },
        },
        selectionSets: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              name: { type: 'string' },
              nodeIndices: { type: 'array', items: { type: 'number' } },
            },
            required: ['id', 'name', 'nodeIndices'],
          },
        },
      },
    };
  }

  getHierarchyData(): HierarchyExtensionData | null {
    return this.hierarchyData;
  }

  private extractGroups(context: SerializationContext): HierarchyGroup[] {
    const groups: HierarchyGroup[] = [];

    context.scene.traverse((object) => {
      if ((object as any).isUserModel && object instanceof THREE.Group) {
        const nodeIndices: number[] = [];
        object.traverse((child) => {
          const index = context.nodeIndexMap.get(child.uuid);
          if (index !== undefined) {
            nodeIndices.push(index);
          }
        });

        groups.push({
          id: object.uuid,
          name: object.name || 'Unnamed Group',
          nodeIndices,
          visible: object.visible,
          locked: false,
          color: '#ffffff',
        });
      }
    });

    return groups;
  }

  private extractLayers(context: SerializationContext): Layer[] {
    const userObjectIndices: number[] = [];

    context.scene.traverse((object) => {
      if ((object as any).isUserModel) {
        const index = context.nodeIndexMap.get(object.uuid);
        if (index !== undefined) {
          userObjectIndices.push(index);
        }
      }
    });

    return [
      {
        id: 'default-layer',
        name: 'Default Layer',
        nodeIndices: userObjectIndices,
        visible: true,
        color: '#4A90E2',
      },
    ];
  }

  private extractSelectionSets(context: SerializationContext): SelectionSet[] {
    return [];
  }
}

export class EditorStateExtension extends BaseExtension {
  readonly name = 'EDITOR_state';
  readonly version = '1.0.0';
  readonly required = false;

  private stateData: EditorStateExtensionData | null = null;

  serialize(context: SerializationContext): EditorStateExtensionData {
    return {
      cameras: this.extractCameras(context),
      lighting: this.extractLighting(context),
      viewport: this.extractViewport(context),
    };
  }

  deserialize(
    data: EditorStateExtensionData,
    context: DeserializationContext,
  ): void {
    this.stateData = data;
  }

  validate(data: any): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    if (data.cameras && !Array.isArray(data.cameras)) {
      errors.push('Cameras must be an array');
    }

    if (data.lighting && typeof data.lighting !== 'object') {
      errors.push('Lighting must be an object');
    }

    return { isValid: errors.length === 0, errors, warnings };
  }

  getSchema(): ExtensionSchema {
    return {
      type: 'object',
      properties: {
        cameras: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              position: {
                type: 'array',
                items: { type: 'number' },
                minItems: 3,
                maxItems: 3,
              },
              target: {
                type: 'array',
                items: { type: 'number' },
                minItems: 3,
                maxItems: 3,
              },
              up: {
                type: 'array',
                items: { type: 'number' },
                minItems: 3,
                maxItems: 3,
              },
              fov: { type: 'number' },
              near: { type: 'number' },
              far: { type: 'number' },
            },
            required: ['name', 'position', 'target', 'up'],
          },
        },
        lighting: {
          type: 'object',
          properties: {
            environmentMap: { type: 'string' },
            exposure: { type: 'number' },
            shadows: { type: 'boolean' },
            ambientIntensity: { type: 'number' },
          },
        },
        viewport: {
          type: 'object',
          properties: {
            shadingMode: {
              type: 'string',
              enum: ['SOLID', 'WIREFRAME', 'MATERIAL', 'RENDERED'],
            },
            showGrid: { type: 'boolean' },
            showAxes: { type: 'boolean' },
            gridSize: { type: 'number' },
          },
        },
      },
    };
  }

  getStateData(): EditorStateExtensionData | null {
    return this.stateData;
  }

  private extractCameras(context: SerializationContext): EditorCamera[] {
    const cameras: EditorCamera[] = [];

    context.scene.traverse((object) => {
      if (object instanceof THREE.PerspectiveCamera) {
        const target = new THREE.Vector3();
        object.getWorldDirection(target);
        target.multiplyScalar(10).add(object.position);

        cameras.push({
          name: object.name || 'Camera',
          position: [object.position.x, object.position.y, object.position.z],
          target: [target.x, target.y, target.z],
          up: [object.up.x, object.up.y, object.up.z],
          fov: object.fov,
          near: object.near,
          far: object.far,
        });
      }
    });

    return cameras;
  }

  private extractLighting(context: SerializationContext): LightingSetup {
    let ambientIntensity = 0;
    let shadows = false;

    context.scene.traverse((object) => {
      if (object instanceof THREE.AmbientLight) {
        ambientIntensity = object.intensity;
      } else if (object instanceof THREE.DirectionalLight) {
        shadows = shadows || object.castShadow;
      }
    });

    return { exposure: 1.0, shadows, ambientIntensity };
  }

  private extractViewport(context: SerializationContext): ViewportSettings {
    return {
      shadingMode: 'MATERIAL',
      showGrid: true,
      showAxes: true,
      gridSize: 1.0,
    };
  }
}

ExtensionRegistry.register(MetadataExtension);
ExtensionRegistry.register(HierarchyExtension);
ExtensionRegistry.register(EditorStateExtension);
