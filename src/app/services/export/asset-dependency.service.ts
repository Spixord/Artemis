import { Injectable } from '@angular/core';
import * as THREE from 'three';

export interface ExtractedAssets {
  textures: THREE.Texture[];
  materials: THREE.Material[];
  geometries: THREE.BufferGeometry[];
}

/**
 * Simplified asset dependency service focused on extraction only
 * No fake URIs, no complex dependency graphs, no asset registries
 */
@Injectable({
  providedIn: 'root',
})
export class AssetDependencyService {
  /**
   * Extract assets from scene
   */
  extractAssets(scene: THREE.Scene): ExtractedAssets {
    const textures: THREE.Texture[] = [];
    const materials: THREE.Material[] = [];
    const geometries: THREE.BufferGeometry[] = [];

    const textureSet = new Set<string>();
    const materialSet = new Set<string>();
    const geometrySet = new Set<string>();

    scene.traverse((object) => {
      // Extract geometries
      if (object instanceof THREE.Mesh && object.geometry) {
        if (!geometrySet.has(object.geometry.uuid)) {
          geometries.push(object.geometry);
          geometrySet.add(object.geometry.uuid);
        }

        // Extract materials
        const meshMaterials = Array.isArray(object.material)
          ? object.material
          : [object.material];

        meshMaterials.forEach((material) => {
          if (material && !materialSet.has(material.uuid)) {
            materials.push(material);
            materialSet.add(material.uuid);

            // Extract textures from this material
            this.extractTexturesFromMaterial(material, textures, textureSet);
          }
        });
      }
    });

    return { textures, materials, geometries };
  }

  /**
   *  Create deterministic asset key for bundler
   */
  createAssetKey(
    object: THREE.Texture | THREE.Material | THREE.BufferGeometry,
  ): string {
    if (object instanceof THREE.Texture) {
      return `textures/${object.uuid}`;
    } else if (object instanceof THREE.Material) {
      return `materials/${object.uuid}`;
    } else if (object instanceof THREE.BufferGeometry) {
      return `geometries/${object.uuid}`;
    }
    return `unknown/${(object as any).uuid}`;
  }

  private extractTexturesFromMaterial(
    material: THREE.Material,
    textures: THREE.Texture[],
    textureSet: Set<string>,
  ): void {
    // Standard texture properties that Three.js GLTFExporter handles
    const textureProperties = [
      'map',
      'normalMap',
      'roughnessMap',
      'metalnessMap',
      'aoMap',
      'emissiveMap',
      'bumpMap',
      'displacementMap',
      'alphaMap',
      'lightMap',
      'envMap',
    ];

    textureProperties.forEach((prop) => {
      const texture = (material as any)[prop];
      if (texture && texture.isTexture && !textureSet.has(texture.uuid)) {
        textures.push(texture);
        textureSet.add(texture.uuid);
      }
    });
  }
}
