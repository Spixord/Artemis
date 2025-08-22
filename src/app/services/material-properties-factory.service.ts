// material-properties-factory.service.ts
import { Injectable } from '@angular/core';
import * as THREE from 'three';
import { MaterialProperty } from '@interfaces/material';

@Injectable({
  providedIn: 'root',
})
export class MaterialPropertiesFactoryService {
  /**
   * Build base material properties that are common to all materials
   */
  buildBaseMaterialProperties(material: THREE.Material): MaterialProperty[] {
    const baseProperties: MaterialProperty[] = [];

    // Common properties across all materials
    if ('opacity' in material) {
      baseProperties.push({
        label: 'Opacity',
        key: 'opacity',
        type: 'number',
        min: 0,
        max: 1,
        step: 0.01,
        value: (material as any).opacity,
      });
    }

    if ('transparent' in material) {
      baseProperties.push({
        label: 'Transparent',
        key: 'transparent',
        type: 'boolean',
        value: (material as any).transparent,
      });
    }

    if ('depthTest' in material) {
      baseProperties.push({
        label: 'Depth Test',
        key: 'depthTest',
        type: 'boolean',
        value: (material as any).depthTest,
      });
    }

    if ('depthWrite' in material) {
      baseProperties.push({
        label: 'Depth Write',
        key: 'depthWrite',
        type: 'boolean',
        value: (material as any).depthWrite,
      });
    }

    if ('alphaTest' in material) {
      baseProperties.push({
        label: 'Alpha Test',
        key: 'alphaTest',
        type: 'number',
        min: 0,
        max: 1,
        step: 0.01,
        value: (material as any).alphaTest,
      });
    }

    if ('visible' in material) {
      baseProperties.push({
        label: 'Visible',
        key: 'visible',
        type: 'boolean',
        value: (material as any).visible,
      });
    }

    return baseProperties;
  }

  /**
   * Build MeshStandardMaterial specific properties
   */
  buildMeshStandardMaterialProperties(material: THREE.MeshStandardMaterial): {
    standard: MaterialProperty[];
    advanced: MaterialProperty[];
  } {
    const standardProperties: MaterialProperty[] = [];
    const advancedProperties: MaterialProperty[] = [];

    // Standard properties
    if ('color' in material) {
      standardProperties.push({
        label: 'Base Color',
        key: 'color',
        type: 'color',
        value: material.color,
      });
    }

    standardProperties.push(
      {
        label: 'Metalness',
        key: 'metalness',
        type: 'number',
        min: 0,
        max: 1,
        step: 0.01,
        value: material.metalness,
      },
      {
        label: 'Roughness',
        key: 'roughness',
        type: 'number',
        min: 0,
        max: 1,
        step: 0.01,
        value: material.roughness,
      },
    );

    if ('emissive' in material) {
      standardProperties.push({
        label: 'Emissive',
        key: 'emissive',
        type: 'color',
        value: material.emissive,
      });
    }

    if ('emissiveIntensity' in material) {
      standardProperties.push({
        label: 'Emissive Intensity',
        key: 'emissiveIntensity',
        type: 'number',
        min: 0,
        max: 10,
        step: 0.1,
        value: material.emissiveIntensity,
      });
    }

    // Advanced properties
    advancedProperties.push(
      {
        label: 'Environment Map Intensity',
        key: 'envMapIntensity',
        type: 'number',
        min: 0,
        max: 3,
        step: 0.1,
        value: material.envMapIntensity,
      },
      {
        label: 'Normal Scale',
        key: 'normalScale',
        type: 'number',
        min: 0,
        max: 2,
        step: 0.1,
        value: material.normalScale ? material.normalScale.x : 1,
      },
      {
        label: 'Wireframe',
        key: 'wireframe',
        type: 'boolean',
        value: material.wireframe,
      },
      {
        label: 'Flat Shading',
        key: 'flatShading',
        type: 'boolean',
        value: material.flatShading,
      },
      {
        label: 'Fog',
        key: 'fog',
        type: 'boolean',
        value: material.fog,
      },
    );

    // Texture map properties (read-only indicators)
    const textureMaps = [
      { key: 'map', label: 'Diffuse Map' },
      { key: 'normalMap', label: 'Normal Map' },
      { key: 'roughnessMap', label: 'Roughness Map' },
      { key: 'metalnessMap', label: 'Metalness Map' },
      { key: 'alphaMap', label: 'Alpha Map' },
      { key: 'aoMap', label: 'AO Map' },
      { key: 'emissiveMap', label: 'Emissive Map' },
    ];

    textureMaps.forEach(({ key, label }) => {
      if (key in material) {
        const hasTexture = !!(material as any)[key];
        advancedProperties.push({
          label,
          key,
          type: 'boolean',
          value: hasTexture,
          readonly: true,
        });
      }
    });

    return { standard: standardProperties, advanced: advancedProperties };
  }

  /**
   * Build properties for any material type
   */
  buildMaterialProperties(material: THREE.Material): {
    base: MaterialProperty[];
    standard: MaterialProperty[];
    advanced: MaterialProperty[];
  } {
    const baseProperties = this.buildBaseMaterialProperties(material);

    if (material instanceof THREE.MeshStandardMaterial) {
      const { standard, advanced } =
        this.buildMeshStandardMaterialProperties(material);
      return {
        base: baseProperties,
        standard,
        advanced,
      };
    }

    // Add support for other material types here
    // e.g., MeshBasicMaterial, MeshPhongMaterial, etc.

    return {
      base: baseProperties,
      standard: [],
      advanced: [],
    };
  }
}
