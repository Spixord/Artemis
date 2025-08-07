import * as THREE from 'three';
import { BaseExtension } from './base-extension';
import {
  SerializationContext,
  DeserializationContext,
  ValidationResult,
  ExtensionSchema,
} from '@interfaces/scene-extensions';
import {
  HierarchyExtension as HierarchyExtensionData,
  HierarchyGroup,
  Layer,
  SelectionSet,
} from '../interfaces/scene-format';

/**
 * Enhanced scene hierarchy extension - stores groups, layers, and selection sets
 * Extension name: EDITOR_hierarchy
 */
export class HierarchyExtension extends BaseExtension {
  readonly name = 'EDITOR_hierarchy';
  readonly version = '1.0.0';
  readonly required = false;

  private hierarchyData: HierarchyExtensionData | null = null;

  serialize(context: SerializationContext): HierarchyExtensionData {
    const groups = this.extractGroups(context);
    const layers = this.extractLayers(context);
    const selectionSets = this.extractSelectionSets(context);

    return {
      groups,
      layers,
      selectionSets,
    };
  }

  deserialize(
    data: HierarchyExtensionData,
    context: DeserializationContext,
  ): void {
    this.hierarchyData = data;

    // Apply hierarchy data to scene
    this.applyGroups(data.groups, context);
    this.applyLayers(data.layers, context);
    // Selection sets are typically applied by editor UI, not during import
  }

  validate(data: any): ValidationResult {
    const errors = this.validateRequiredFields(data, []);
    const warnings: string[] = [];

    // Validate groups
    if (data.groups) {
      if (!Array.isArray(data.groups)) {
        errors.push('Groups must be an array');
      } else {
        data.groups.forEach((group: any, index: number) => {
          const groupErrors = this.validateGroup(group, index);
          errors.push(...groupErrors);
        });
      }
    }

    // Validate layers
    if (data.layers) {
      if (!Array.isArray(data.layers)) {
        errors.push('Layers must be an array');
      } else {
        data.layers.forEach((layer: any, index: number) => {
          const layerErrors = this.validateLayer(layer, index);
          errors.push(...layerErrors);
        });
      }
    }

    // Validate selection sets
    if (data.selectionSets) {
      if (!Array.isArray(data.selectionSets)) {
        errors.push('Selection sets must be an array');
      } else {
        data.selectionSets.forEach((selectionSet: any, index: number) => {
          const selectionErrors = this.validateSelectionSet(
            selectionSet,
            index,
          );
          errors.push(...selectionErrors);
        });
      }
    }

    return this.createValidationResult(errors, warnings);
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
              nodeIndices: {
                type: 'array',
                items: { type: 'number', minimum: 0 },
              },
              visible: { type: 'boolean' },
              locked: { type: 'boolean' },
              color: { type: 'string', pattern: '^#[0-9A-Fa-f]{6}$' },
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
              nodeIndices: {
                type: 'array',
                items: { type: 'number', minimum: 0 },
              },
              visible: { type: 'boolean' },
              color: { type: 'string', pattern: '^#[0-9A-Fa-f]{6}$' },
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
              nodeIndices: {
                type: 'array',
                items: { type: 'number', minimum: 0 },
              },
            },
            required: ['id', 'name', 'nodeIndices'],
          },
        },
      },
    };
  }

  // getSpecificationUrl(): string | null {
  //   return 'https://docs.your-editor.com/extensions/hierarchy';
  // }

  /**
   * Get stored hierarchy data (after deserialization)
   */
  getHierarchyData(): HierarchyExtensionData | null {
    return this.hierarchyData;
  }

  private extractGroups(context: SerializationContext): HierarchyGroup[] {
    const groups: HierarchyGroup[] = [];

    context.scene.traverse((object) => {
      // Look for user-created groups
      if (
        (object as any).isUserModel &&
        object instanceof THREE.Group &&
        object.children.length > 0
      ) {
        const nodeIndices: number[] = [];

        // Collect all child node indices
        object.traverse((child) => {
          const index = context.nodeIndexMap.get(child.uuid);
          if (index !== undefined) {
            nodeIndices.push(index);
          }
        });

        if (nodeIndices.length > 0) {
          groups.push({
            id: object.uuid,
            name: object.name || `Group_${groups.length + 1}`,
            nodeIndices,
            visible: object.visible,
            locked: (object.userData as any)?.locked || false,
            color: (object.userData as any)?.color || '#ffffff',
          });
        }
      }
    });

    return groups;
  }

  private extractLayers(context: SerializationContext): Layer[] {
    const layers: Layer[] = [];
    const layerMap = new Map<string, number[]>();

    // Group objects by layer
    context.scene.traverse((object) => {
      if ((object as any).isUserModel) {
        const layerName = (object.userData as any)?.layer || 'Default';
        const index = context.nodeIndexMap.get(object.uuid);

        if (index !== undefined) {
          if (!layerMap.has(layerName)) {
            layerMap.set(layerName, []);
          }
          layerMap.get(layerName)!.push(index);
        }
      }
    });

    // Convert to layer objects
    layerMap.forEach((nodeIndices, layerName) => {
      layers.push({
        id: this.generateLayerId(layerName),
        name: layerName,
        nodeIndices,
        visible: true, // Default visible
        color: this.getLayerColor(layerName),
      });
    });

    // Ensure at least one default layer exists
    if (layers.length === 0) {
      const allUserObjects: number[] = [];
      context.scene.traverse((object) => {
        if ((object as any).isUserModel) {
          const index = context.nodeIndexMap.get(object.uuid);
          if (index !== undefined) {
            allUserObjects.push(index);
          }
        }
      });

      if (allUserObjects.length > 0) {
        layers.push({
          id: 'default-layer',
          name: 'Default',
          nodeIndices: allUserObjects,
          visible: true,
          color: '#4A90E2',
        });
      }
    }

    return layers;
  }

  private extractSelectionSets(context: SerializationContext): SelectionSet[] {
    // Selection sets are typically managed by the editor UI
    // For now, return empty array - could be enhanced with saved selections
    const selectionSets: SelectionSet[] = [];

    // Example: Extract from scene userData if selection sets were saved
    const sceneUserData = context.scene.userData as any;
    if (sceneUserData?.savedSelections) {
      sceneUserData.savedSelections.forEach((selection: any) => {
        const nodeIndices: number[] = [];

        selection.objectIds?.forEach((uuid: string) => {
          const index = context.nodeIndexMap.get(uuid);
          if (index !== undefined) {
            nodeIndices.push(index);
          }
        });

        if (nodeIndices.length > 0) {
          selectionSets.push({
            id: selection.id || this.generateId(),
            name: selection.name || 'Unnamed Selection',
            nodeIndices,
          });
        }
      });
    }

    return selectionSets;
  }

  private applyGroups(
    groups: HierarchyGroup[],
    context: DeserializationContext,
  ): void {
    groups.forEach((group) => {
      // Apply group properties to nodes
      group.nodeIndices.forEach((nodeIndex) => {
        const node = context.nodeMap.get(nodeIndex);
        if (node) {
          node.visible = group.visible;
          node.userData = {
            ...node.userData,
            groupId: group.id,
            groupName: group.name,
            locked: group.locked,
            groupColor: group.color,
          };
        }
      });
    });
  }

  private applyLayers(layers: Layer[], context: DeserializationContext): void {
    layers.forEach((layer) => {
      layer.nodeIndices.forEach((nodeIndex) => {
        const node = context.nodeMap.get(nodeIndex);
        if (node) {
          node.userData = {
            ...node.userData,
            layer: layer.name,
            layerId: layer.id,
            layerColor: layer.color,
          };

          // Apply layer visibility
          if (!layer.visible) {
            node.visible = false;
          }
        }
      });
    });
  }

  private validateGroup(group: any, index: number): string[] {
    const errors: string[] = [];
    const prefix = `Group[${index}]`;

    const requiredFields = ['id', 'name', 'nodeIndices'];
    const fieldErrors = this.validateRequiredFields(group, requiredFields);
    errors.push(...fieldErrors.map((err) => `${prefix}: ${err}`));

    if (group.nodeIndices && !Array.isArray(group.nodeIndices)) {
      errors.push(`${prefix}: nodeIndices must be an array`);
    }

    if (group.color && !this.isValidHexColor(group.color)) {
      errors.push(`${prefix}: invalid hex color format`);
    }

    return errors;
  }

  private validateLayer(layer: any, index: number): string[] {
    const errors: string[] = [];
    const prefix = `Layer[${index}]`;

    const requiredFields = ['id', 'name', 'nodeIndices'];
    const fieldErrors = this.validateRequiredFields(layer, requiredFields);
    errors.push(...fieldErrors.map((err) => `${prefix}: ${err}`));

    if (layer.nodeIndices && !Array.isArray(layer.nodeIndices)) {
      errors.push(`${prefix}: nodeIndices must be an array`);
    }

    if (layer.color && !this.isValidHexColor(layer.color)) {
      errors.push(`${prefix}: invalid hex color format`);
    }

    return errors;
  }

  private validateSelectionSet(selectionSet: any, index: number): string[] {
    const errors: string[] = [];
    const prefix = `SelectionSet[${index}]`;

    const requiredFields = ['id', 'name', 'nodeIndices'];
    const fieldErrors = this.validateRequiredFields(
      selectionSet,
      requiredFields,
    );
    errors.push(...fieldErrors.map((err) => `${prefix}: ${err}`));

    if (selectionSet.nodeIndices && !Array.isArray(selectionSet.nodeIndices)) {
      errors.push(`${prefix}: nodeIndices must be an array`);
    }

    return errors;
  }

  private isValidHexColor(color: string): boolean {
    return /^#[0-9A-Fa-f]{6}$/.test(color);
  }

  private generateLayerId(layerName: string): string {
    return `layer_${layerName.toLowerCase().replace(/\s+/g, '_')}`;
  }

  private getLayerColor(layerName: string): string {
    // Generate consistent colors for layer names
    const colors = [
      '#4A90E2',
      '#50C878',
      '#FFB347',
      '#DDA0DD',
      '#87CEEB',
      '#F0E68C',
      '#FFA07A',
      '#98FB98',
    ];

    let hash = 0;
    for (let i = 0; i < layerName.length; i++) {
      hash = layerName.charCodeAt(i) + ((hash << 5) - hash);
    }

    return colors[Math.abs(hash) % colors.length];
  }

  private generateId(): string {
    return 'selection_' + Math.random().toString(36).substr(2, 9);
  }
}
