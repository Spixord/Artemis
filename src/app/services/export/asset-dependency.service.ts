import { Injectable } from '@angular/core';
import * as THREE from 'three';

export interface ExtractedAssets {
  textures: THREE.Texture[];
  materials: THREE.Material[];
  geometries: THREE.BufferGeometry[];
}

@Injectable({
  providedIn: 'root',
})
export class AssetDependencyService {
  /**
   * Extract assets from scene - only from user models
   */
  extractAssets(scene: THREE.Scene): ExtractedAssets {
    const textures: THREE.Texture[] = [];
    const materials: THREE.Material[] = [];
    const geometries: THREE.BufferGeometry[] = [];

    const textureSet = new Set<string>();
    const materialSet = new Set<string>();
    const geometrySet = new Set<string>();

    scene.traverse((object) => {
      // Skip non-user model objects
      if (!this.isExportableObject(object)) {
        return;
      }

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
   * Check if object should be included in export
   */
  private isExportableObject(object: THREE.Object3D): boolean {
    // Check if this object or any ancestor is marked as user model
    let current: THREE.Object3D | null = object;
    while (current) {
      if ((current as any).isUserModel === true) {
        return true;
      }
      current = current.parent;
    }

    // Include important system objects like lights and cameras
    return object instanceof THREE.Light || object instanceof THREE.Camera;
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
