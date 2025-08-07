import * as THREE from 'three';
import { BaseExtension } from './base-extension';
import {
  SerializationContext,
  DeserializationContext,
  ValidationResult,
  ExtensionSchema,
} from '@interfaces/scene-extensions';
import {
  EditorMetadataExtension,
  SceneStatistics,
  ExportSettings,
  CompressionSettings,
} from '@interfaces/scene-format';

/**
 * Editor metadata extension - stores editor information, export settings, and scene statistics
 * Extension name: EDITOR_metadata
 */
export class MetadataExtension extends BaseExtension {
  readonly name = 'EDITOR_metadata';
  readonly version = '1.0.0';
  readonly required = false;

  private metadata: EditorMetadataExtension | null = null;

  serialize(context: SerializationContext): EditorMetadataExtension {
    const statistics = this.calculateSceneStatistics(context);
    const exportSettings = this.getExportSettings();

    return {
      editorVersion: this.getEditorVersion(),
      createdBy: this.getCurrentUser(),
      createdAt: this.createTimestamp(),
      lastModified: this.createTimestamp(),
      exportSettings,
      sceneStatistics: statistics,
    };
  }

  deserialize(
    data: EditorMetadataExtension,
    context: DeserializationContext,
  ): void {
    this.metadata = data;
    // Metadata is read-only, no scene modifications needed
  }

  validate(data: any): ValidationResult {
    const errors = this.validateRequiredFields(data, [
      'editorVersion',
      'createdAt',
      'exportSettings',
      'sceneStatistics',
    ]);

    const warnings: string[] = [];

    // Validate field types
    const typeErrors = this.validateFieldTypes(data, {
      editorVersion: 'string',
      createdBy: 'string',
      createdAt: 'string',
      lastModified: 'string',
      exportSettings: 'object',
      sceneStatistics: 'object',
    });
    errors.push(...typeErrors);

    // Validate timestamps
    if (data.createdAt && !this.validateTimestamp(data.createdAt)) {
      errors.push('Invalid createdAt timestamp format');
    }
    if (data.lastModified && !this.validateTimestamp(data.lastModified)) {
      errors.push('Invalid lastModified timestamp format');
    }

    // Validate export settings
    if (data.exportSettings) {
      const settingsErrors = this.validateExportSettings(data.exportSettings);
      errors.push(...settingsErrors);
    }

    // Validate scene statistics
    if (data.sceneStatistics) {
      const statsWarnings = this.validateSceneStatistics(data.sceneStatistics);
      warnings.push(...statsWarnings);
    }

    return this.createValidationResult(errors, warnings);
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
            coordinateSystem: {
              type: 'string',
              enum: ['Y_UP', 'Z_UP'],
            },
            units: {
              type: 'string',
              enum: ['METERS', 'CENTIMETERS', 'MILLIMETERS'],
            },
            optimizations: {
              type: 'array',
              items: { type: 'string' },
            },
            compression: {
              type: 'object',
              properties: {
                geometry: { type: 'boolean' },
                textures: { type: 'boolean' },
                animations: { type: 'boolean' },
              },
              required: ['geometry', 'textures', 'animations'],
            },
          },
          required: ['coordinateSystem', 'units', 'compression'],
        },
        sceneStatistics: {
          type: 'object',
          properties: {
            triangleCount: { type: 'number', minimum: 0 },
            vertexCount: { type: 'number', minimum: 0 },
            materialCount: { type: 'number', minimum: 0 },
            textureCount: { type: 'number', minimum: 0 },
            objectCount: { type: 'number', minimum: 0 },
            lightCount: { type: 'number', minimum: 0 },
            cameraCount: { type: 'number', minimum: 0 },
          },
          required: [
            'triangleCount',
            'vertexCount',
            'materialCount',
            'textureCount',
            'objectCount',
          ],
        },
      },
      required: [
        'editorVersion',
        'createdAt',
        'exportSettings',
        'sceneStatistics',
      ],
    };
  }

  // getSpecificationUrl(): string | null {
  //   return 'https://docs.your-editor.com/extensions/metadata';
  // }

  /**
   * Get stored metadata (after deserialization)
   */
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

        // Calculate triangles
        if (geometry.index) {
          triangleCount += geometry.index.count / 3;
        } else if (geometry.attributes.position) {
          triangleCount += geometry.attributes.position.count / 3;
        }

        // Calculate vertices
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

  private getExportSettings(): ExportSettings {
    return {
      coordinateSystem: 'Z_UP', // Three.js default
      units: 'METERS',
      optimizations: [
        'MERGE_GEOMETRIES',
        'DEDUPLICATE_MATERIALS',
        'COMPRESS_TEXTURES',
      ],
      compression: {
        geometry: true,
        textures: true,
        animations: false,
      },
    };
  }

  private validateExportSettings(settings: any): string[] {
    const errors: string[] = [];

    const validCoordinateSystems = ['Y_UP', 'Z_UP'];
    if (!validCoordinateSystems.includes(settings.coordinateSystem)) {
      errors.push(`Invalid coordinateSystem: ${settings.coordinateSystem}`);
    }

    const validUnits = ['METERS', 'CENTIMETERS', 'MILLIMETERS'];
    if (!validUnits.includes(settings.units)) {
      errors.push(`Invalid units: ${settings.units}`);
    }

    if (settings.optimizations && !Array.isArray(settings.optimizations)) {
      errors.push('Optimizations must be an array');
    }

    if (!settings.compression || typeof settings.compression !== 'object') {
      errors.push('Compression settings are required');
    } else {
      const compressionFields = ['geometry', 'textures', 'animations'];
      for (const field of compressionFields) {
        if (typeof settings.compression[field] !== 'boolean') {
          errors.push(`Compression.${field} must be a boolean`);
        }
      }
    }

    return errors;
  }

  private validateSceneStatistics(stats: any): string[] {
    const warnings: string[] = [];

    const numericFields = [
      'triangleCount',
      'vertexCount',
      'materialCount',
      'textureCount',
      'objectCount',
      'lightCount',
      'cameraCount',
    ];

    for (const field of numericFields) {
      const value = stats[field];
      if (typeof value !== 'number' || value < 0) {
        warnings.push(
          `Invalid ${field}: expected non-negative number, got ${value}`,
        );
      }
    }

    // Sanity checks
    if (stats.triangleCount > 10000000) {
      warnings.push(
        'Very high triangle count detected - may impact performance',
      );
    }

    if (stats.textureCount > 100) {
      warnings.push('High texture count detected - consider texture atlasing');
    }

    return warnings;
  }

  private getEditorVersion(): string {
    // In production, this would come from package.json or build config
    return process.env['EDITOR_VERSION'] || '1.0.0';
  }

  private getCurrentUser(): string {
    // In production, this would come from authentication service
    return process.env['USER'] || 'Anonymous';
  }
}
