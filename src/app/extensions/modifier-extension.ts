import * as THREE from 'three';
import { BaseExtension } from './base-extension';
import {
  SerializationContext,
  DeserializationContext,
  ValidationResult,
  ExtensionSchema,
} from '../interfaces/scene-extensions';
import {
  ModifierExtension as ModifierExtensionData,
  Modifier,
  SimulationCache,
} from '../interfaces/scene-format';

/**
 * Modifier extension - stores procedural modifiers and simulation data for future use
 * Extension name: EDITOR_modifiers
 */
export class ModifierExtension extends BaseExtension {
  readonly name = 'EDITOR_modifiers';
  readonly version = '1.0.0';
  readonly required = false;

  private modifierData: ModifierExtensionData | null = null;

  serialize(context: SerializationContext): ModifierExtensionData {
    const modifiers = this.extractModifiers(context);
    const simulationCaches = this.extractSimulationCaches(context);

    return {
      modifiers,
      simulationCaches,
    };
  }

  deserialize(
    data: ModifierExtensionData,
    context: DeserializationContext,
  ): void {
    this.modifierData = data;

    // Store modifier data in scene for future processing
    // Actual modifier application would be handled by modifier system
    this.storeModifierData(data, context);
  }

  validate(data: any): ValidationResult {
    const errors: string[] = [];
    const warnings: string[] = [];

    // Validate modifiers
    if (data.modifiers) {
      if (!Array.isArray(data.modifiers)) {
        errors.push('Modifiers must be an array');
      } else {
        data.modifiers.forEach((modifier: any, index: number) => {
          const modifierErrors = this.validateModifier(modifier, index);
          errors.push(...modifierErrors);
        });
      }
    }

    // Validate simulation caches
    if (data.simulationCaches) {
      if (!Array.isArray(data.simulationCaches)) {
        errors.push('Simulation caches must be an array');
      } else {
        data.simulationCaches.forEach((cache: any, index: number) => {
          const cacheErrors = this.validateSimulationCache(cache, index);
          errors.push(...cacheErrors);
        });
      }
    }

    return this.createValidationResult(errors, warnings);
  }

  getSchema(): ExtensionSchema {
    return {
      type: 'object',
      properties: {
        modifiers: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              type: { type: 'string' },
              targetNodeIndex: { type: 'number', minimum: 0 },
              parameters: { type: 'object' },
              enabled: { type: 'boolean' },
            },
            required: [
              'id',
              'type',
              'targetNodeIndex',
              'parameters',
              'enabled',
            ],
          },
        },
        simulationCaches: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              type: { type: 'string' },
              targetNodeIndex: { type: 'number', minimum: 0 },
              dataUri: { type: 'string' },
              frameCount: { type: 'number', minimum: 1 },
              compressed: { type: 'boolean' },
            },
            required: [
              'id',
              'type',
              'targetNodeIndex',
              'dataUri',
              'frameCount',
              'compressed',
            ],
          },
        },
      },
    };
  }

  // getSpecificationUrl(): string | null {
  //   return 'https://docs.your-editor.com/extensions/modifiers';
  // }

  /**
   * Get stored modifier data (after deserialization)
   */
  getModifierData(): ModifierExtensionData | null {
    return this.modifierData;
  }

  /**
   * Get supported modifier types
   */
  getSupportedModifierTypes(): string[] {
    return [
      'ARRAY',
      'MIRROR',
      'SUBDIVISION',
      'SOLIDIFY',
      'BEVEL',
      'DECIMATE',
      'WAVE',
      'NOISE',
      'PHYSICS_RIGID_BODY',
      'PHYSICS_SOFT_BODY',
      'CLOTH',
      'FLUID',
    ];
  }

  /**
   * Get supported simulation types
   */
  getSupportedSimulationTypes(): string[] {
    return [
      'PHYSICS_ANIMATION',
      'CLOTH_SIMULATION',
      'FLUID_SIMULATION',
      'PARTICLE_SYSTEM',
      'HAIR_DYNAMICS',
    ];
  }

  private extractModifiers(context: SerializationContext): Modifier[] {
    const modifiers: Modifier[] = [];

    context.objects.forEach((object, index) => {
      const userData = object.userData as any;

      // Check for stored modifier data
      if (userData?.modifiers && Array.isArray(userData.modifiers)) {
        userData.modifiers.forEach((modifierData: any) => {
          const nodeIndex = context.nodeIndexMap.get(object.uuid);
          if (nodeIndex !== undefined) {
            modifiers.push({
              id: modifierData.id || this.generateId(),
              type: modifierData.type,
              targetNodeIndex: nodeIndex,
              parameters: modifierData.parameters || {},
              enabled: modifierData.enabled !== false, // Default to true
            });
          }
        });
      }

      // Detect implicit modifiers from geometry analysis
      if (object instanceof THREE.Mesh) {
        const implicitModifiers = this.detectImplicitModifiers(object, index);
        modifiers.push(...implicitModifiers);
      }
    });

    return modifiers;
  }

  private extractSimulationCaches(
    context: SerializationContext,
  ): SimulationCache[] {
    const caches: SimulationCache[] = [];

    context.objects.forEach((object) => {
      const userData = object.userData as any;

      // Check for stored simulation cache data
      if (
        userData?.simulationCaches &&
        Array.isArray(userData.simulationCaches)
      ) {
        userData.simulationCaches.forEach((cacheData: any) => {
          const nodeIndex = context.nodeIndexMap.get(object.uuid);
          if (nodeIndex !== undefined) {
            caches.push({
              id: cacheData.id || this.generateId(),
              type: cacheData.type,
              targetNodeIndex: nodeIndex,
              dataUri: cacheData.dataUri,
              frameCount: cacheData.frameCount || 1,
              compressed: cacheData.compressed || false,
            });
          }
        });
      }

      // Check for animation data that could be simulation cache
      if (object.animations && object.animations.length > 0) {
        const nodeIndex = context.nodeIndexMap.get(object.uuid);
        if (nodeIndex !== undefined) {
          object.animations.forEach((animation, animIndex) => {
            caches.push({
              id: `anim_cache_${object.uuid}_${animIndex}`,
              type: 'PHYSICS_ANIMATION',
              targetNodeIndex: nodeIndex,
              dataUri: `data:application/json;base64,${btoa(JSON.stringify(animation))}`,
              frameCount: Math.ceil(animation.duration * 30), // Assume 30fps
              compressed: false,
            });
          });
        }
      }
    });

    return caches;
  }

  private detectImplicitModifiers(mesh: THREE.Mesh, index: number): Modifier[] {
    const modifiers: Modifier[] = [];
    const geometry = mesh.geometry;

    // Detect array modifier (repeated geometry patterns)
    if (this.hasArrayPattern(mesh)) {
      modifiers.push({
        id: `array_${mesh.uuid}`,
        type: 'ARRAY',
        targetNodeIndex: index,
        parameters: {
          count: this.detectArrayCount(mesh),
          offset: this.detectArrayOffset(mesh),
        },
        enabled: true,
      });
    }

    // Detect subdivision (high poly count with smooth surfaces)
    if (this.hasSubdivisionCharacteristics(geometry)) {
      modifiers.push({
        id: `subdivision_${mesh.uuid}`,
        type: 'SUBDIVISION',
        targetNodeIndex: index,
        parameters: {
          levels: this.estimateSubdivisionLevels(geometry),
          smooth: true,
        },
        enabled: true,
      });
    }

    // Detect physics properties
    if (mesh.userData['physics']) {
      const physicsType = mesh.userData['physics'].type || 'RIGID_BODY';
      modifiers.push({
        id: `physics_${mesh.uuid}`,
        type: `PHYSICS_${physicsType.toUpperCase()}`,
        targetNodeIndex: index,
        parameters: mesh.userData['physics'],
        enabled: true,
      });
    }

    return modifiers;
  }

  private storeModifierData(
    data: ModifierExtensionData,
    context: DeserializationContext,
  ): void {
    // Store modifier data in appropriate nodes for future processing
    data.modifiers.forEach((modifier) => {
      const node = context.nodeMap.get(modifier.targetNodeIndex);
      if (node) {
        if (!node.userData['modifiers']) {
          node.userData['modifiers'] = [];
        }
        node.userData['modifiers'].push({
          ...modifier,
          source: 'EDITOR_modifiers_extension',
        });
      }
    });

    // Store simulation cache references
    data.simulationCaches.forEach((cache) => {
      const node = context.nodeMap.get(cache.targetNodeIndex);
      if (node) {
        if (!node.userData['simulationCaches']) {
          node.userData['simulationCaches'] = [];
        }
        node.userData['simulationCaches'].push({
          ...cache,
          source: 'EDITOR_modifiers_extension',
        });
      }
    });
  }

  private validateModifier(modifier: any, index: number): string[] {
    const errors: string[] = [];
    const prefix = `Modifier[${index}]`;

    const requiredFields = [
      'id',
      'type',
      'targetNodeIndex',
      'parameters',
      'enabled',
    ];
    const fieldErrors = this.validateRequiredFields(modifier, requiredFields);
    errors.push(...fieldErrors.map((err) => `${prefix}: ${err}`));

    // Validate modifier type
    if (
      modifier.type &&
      !this.getSupportedModifierTypes().includes(modifier.type)
    ) {
      errors.push(`${prefix}: Unsupported modifier type: ${modifier.type}`);
    }

    // Validate target node index
    if (
      typeof modifier.targetNodeIndex !== 'number' ||
      modifier.targetNodeIndex < 0
    ) {
      errors.push(`${prefix}: targetNodeIndex must be a non-negative number`);
    }

    // Validate parameters object
    if (modifier.parameters && typeof modifier.parameters !== 'object') {
      errors.push(`${prefix}: parameters must be an object`);
    }

    // Validate enabled flag
    if (typeof modifier.enabled !== 'boolean') {
      errors.push(`${prefix}: enabled must be a boolean`);
    }

    return errors;
  }

  private validateSimulationCache(cache: any, index: number): string[] {
    const errors: string[] = [];
    const prefix = `SimulationCache[${index}]`;

    const requiredFields = [
      'id',
      'type',
      'targetNodeIndex',
      'dataUri',
      'frameCount',
      'compressed',
    ];
    const fieldErrors = this.validateRequiredFields(cache, requiredFields);
    errors.push(...fieldErrors.map((err) => `${prefix}: ${err}`));

    // Validate simulation type
    if (
      cache.type &&
      !this.getSupportedSimulationTypes().includes(cache.type)
    ) {
      errors.push(`${prefix}: Unsupported simulation type: ${cache.type}`);
    }

    // Validate data URI format
    if (cache.dataUri && typeof cache.dataUri === 'string') {
      if (
        !cache.dataUri.startsWith('data:') &&
        !cache.dataUri.startsWith('http')
      ) {
        errors.push(`${prefix}: dataUri must be a valid data URI or HTTP URL`);
      }
    }

    // Validate frame count
    if (typeof cache.frameCount !== 'number' || cache.frameCount < 1) {
      errors.push(`${prefix}: frameCount must be a positive number`);
    }

    return errors;
  }

  // Helper methods for implicit modifier detection
  private hasArrayPattern(mesh: THREE.Mesh): boolean {
    // Simple heuristic: check if object name suggests array or if it's part of a pattern
    const name = mesh.name.toLowerCase();
    return (
      name.includes('array') ||
      name.includes('instance') ||
      /\.\d{3}$/.test(mesh.name)
    );
  }

  private detectArrayCount(mesh: THREE.Mesh): number {
    // Simple heuristic based on name pattern
    const match = mesh.name.match(/(\d+)/);
    return match ? parseInt(match[1]) : 3;
  }

  private detectArrayOffset(mesh: THREE.Mesh): [number, number, number] {
    // Default offset - could be enhanced with spatial analysis
    return [2, 0, 0];
  }

  private hasSubdivisionCharacteristics(
    geometry: THREE.BufferGeometry,
  ): boolean {
    // Check for high vertex count and smooth normals
    const positionAttribute = geometry.getAttribute('position');
    if (!positionAttribute) return false;

    const vertexCount = positionAttribute.count;
    const hasNormals = geometry.getAttribute('normal') !== undefined;

    // Heuristic: high vertex count with normals suggests subdivision
    return vertexCount > 10000 && hasNormals;
  }

  private estimateSubdivisionLevels(geometry: THREE.BufferGeometry): number {
    const positionAttribute = geometry.getAttribute('position');
    if (!positionAttribute) return 1;

    const vertexCount = positionAttribute.count;

    // Rough estimation based on vertex count
    if (vertexCount > 100000) return 3;
    if (vertexCount > 25000) return 2;
    return 1;
  }

  private generateId(): string {
    return 'modifier_' + Math.random().toString(36).substr(2, 9);
  }
}
