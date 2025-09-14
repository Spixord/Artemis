import { Injectable } from '@angular/core';
import * as THREE from 'three';

export interface ExtractedAssets {
  objects: THREE.Object3D[];
  textures: THREE.Texture[];
  materials: THREE.Material[];
  geometries: THREE.BufferGeometry[];
}

@Injectable({ providedIn: 'root' })
export class AssetDependencyService {
  // texture property names to scan on materials
  private readonly textureProps = new Set([
    'map',
    'alphaMap',
    'aoMap',
    'emissiveMap',
    'envMap',
    'metalnessMap',
    'normalMap',
    'roughnessMap',
    'displacementMap',
    'lightMap',
    'matcap',
  ]);

  public extractAssets(scene: THREE.Scene): ExtractedAssets {
    const objects: THREE.Object3D[] = [];
    const materialMap = new Map<string, THREE.Material>();
    const textureMap = new Map<string, THREE.Texture>();
    const geometryMap = new Map<string, THREE.BufferGeometry>();

    const traversalStack: THREE.Object3D[] = [scene];

    while (traversalStack.length > 0) {
      const obj = traversalStack.pop()!;
      if (!obj) continue;

      // Skip objects that shouldn't be serialized
      const userData = obj.userData ?? {};
      if (userData['__viewport'] === true) continue;
      if (userData['isUserAsset'] === false) continue;
      if (!obj.visible) continue;

      objects.push(obj);

      // Add children to stack for processing
      if (obj.children?.length) {
        for (let i = obj.children.length - 1; i >= 0; i--) {
          traversalStack.push(obj.children[i]);
        }
      }

      // Process mesh-specific assets
      if ((obj as any).isMesh) {
        const mesh = obj as THREE.Mesh;

        // Geometry processing
        if (mesh.geometry?.uuid) {
          const geometry = mesh.geometry as THREE.BufferGeometry;
          if (!geometryMap.has(geometry.uuid)) {
            geometryMap.set(geometry.uuid, geometry);
          }
        }

        // Material processing
        const materials = Array.isArray(mesh.material)
          ? mesh.material
          : [mesh.material];

        for (const material of materials) {
          if (!material?.uuid) continue;

          // Skip viewport-only materials
          const materialUserData = material.userData ?? {};
          if (materialUserData['__viewport'] === true) continue;

          if (!materialMap.has(material.uuid)) {
            materialMap.set(material.uuid, material);

            // Extract textures from material in single pass
            this.extractTexturesFromMaterial(material, textureMap);
          }
        }
      }
    }

    return {
      objects,
      geometries: Array.from(geometryMap.values()),
      materials: Array.from(materialMap.values()),
      textures: Array.from(textureMap.values()),
    };
  }

  private extractTexturesFromMaterial(
    material: THREE.Material,
    textureMap: Map<string, THREE.Texture>,
  ): void {
    const materialAny = material as any;

    // First pass: scan known texture properties
    for (const prop of this.textureProps) {
      const texture = materialAny[prop] as THREE.Texture | undefined;
      if (texture?.uuid) {
        this.addTextureIfValid(texture, textureMap);
      }
    }

    // Second pass: scan for any other texture properties
    const materialKeys = Object.keys(materialAny);
    for (const key of materialKeys) {
      if (this.textureProps.has(key)) continue;

      const value = materialAny[key];
      if (this.isTextureObject(value)) {
        this.addTextureIfValid(value, textureMap);
      }
    }
  }

  /**
   * Fast texture validation and addition
   */
  private addTextureIfValid(
    texture: THREE.Texture,
    textureMap: Map<string, THREE.Texture>,
  ): void {
    if (!texture.uuid) return;

    const textureUserData = texture.userData ?? {};
    if (textureUserData['__viewport'] === true) return;

    if (!textureMap.has(texture.uuid)) {
      textureMap.set(texture.uuid, texture);
    }
  }

  /**
   * Fast texture object detection
   */
  private isTextureObject(value: any): value is THREE.Texture {
    return (
      value &&
      typeof value === 'object' &&
      value.isTexture === true &&
      typeof value.uuid === 'string'
    );
  }
}
