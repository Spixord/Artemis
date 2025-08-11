import { Injectable, inject } from '@angular/core';
import * as THREE from 'three';
import { AssetDependencyService } from './asset-dependency.service';
import { computeSceneStatistics } from '@extensions/scene-utils';
import { SerializationContext } from '@extensions/base-extension';

/**
 * Sscene serializer focused on building context for GLTF exporter
 */
@Injectable({
  providedIn: 'root',
})
export class SceneSerializerService {
  private readonly assetDependency = inject(AssetDependencyService);

  /**
   * Create serialization context for extensions and GLTF exporter
   */
  createSerializationContext(scene: THREE.Scene): SerializationContext {
    const assets = this.assetDependency.extractAssets(scene);

    const objects = this.collectExportableObjects(scene);

    const nodeIndexMap = new Map<string, number>();
    const materialIndexMap = new Map<string, number>();
    const textureIndexMap = new Map<string, number>();

    objects.forEach((obj, index) => nodeIndexMap.set(obj.uuid, index));
    assets.materials.forEach((mat, index) =>
      materialIndexMap.set(mat.uuid, index),
    );
    assets.textures.forEach((tex, index) =>
      textureIndexMap.set(tex.uuid, index),
    );

    return {
      scene,
      objects,
      materials: assets.materials,
      textures: assets.textures,
      geometries: assets.geometries,
      nodeIndexMap,
      materialIndexMap,
      textureIndexMap,
    };
  }

  /**
   * Collect materials from context - helper for extensions
   */
  collectMaterials(context: SerializationContext): THREE.Material[] {
    return context.materials;
  }

  /**
   * Collect textures from context - helper for extensions
   */
  collectTextures(context: SerializationContext): THREE.Texture[] {
    return context.textures;
  }

  /**
   * Estimate scene size using scene-utils
   */
  estimateSize(context: SerializationContext): number {
    const stats = computeSceneStatistics(context.scene);

    // Rough size estimation based on scene statistics
    let estimatedSize = 0;

    // Estimate geometry size (vertices * 12 bytes for position + normals + UV)
    estimatedSize += stats.totalVertices * 12;

    // Estimate texture size (assume average 1024x1024 RGBA)
    estimatedSize += context.textures.length * (1024 * 1024 * 4);

    // Add material overhead
    estimatedSize += context.materials.length * 1024; // ~1KB per material

    return estimatedSize;
  }

  private collectExportableObjects(scene: THREE.Scene): THREE.Object3D[] {
    const objects: THREE.Object3D[] = [];

    scene.traverse((object) => {
      // Include objects that should be exported
      if (this.shouldIncludeObject(object)) {
        objects.push(object);
      }
    });

    return objects;
  }

  private shouldIncludeObject(object: THREE.Object3D): boolean {
    // Always include if marked as user model
    if ((object as any).isUserModel) {
      return true;
    }

    // Include visible meshes, lights, cameras, groups
    if (!object.visible) {
      return false;
    }

    return (
      object instanceof THREE.Mesh ||
      object instanceof THREE.Light ||
      object instanceof THREE.Camera ||
      object instanceof THREE.Group ||
      object.children.length > 0 // Groups with children
    );
  }
}
