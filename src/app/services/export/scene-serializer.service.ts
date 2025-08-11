import { Injectable, inject } from '@angular/core';
import * as THREE from 'three';
import { AssetDependencyService } from './asset-dependency.service';
import { computeSceneStatistics } from '@extensions/scene-utils';
import { SerializationContext } from '@extensions/base-extension';

/**
 * Scene serializer focused on building context for GLTF exporter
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

    let estimatedSize = 0;

    estimatedSize += stats.totalVertices * 12;

    estimatedSize += context.textures.length * (1024 * 1024 * 4);

    estimatedSize += context.materials.length * 1024;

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
    // Check if this object or any ancestor is marked as user model
    let current: THREE.Object3D | null = object;
    while (current) {
      if ((current as any).isUserModel === true) {
        // If inside a user model, only include visible objects
        return object.visible;
      }
      current = current.parent;
    }

    // Include important system objects even if not user models
    if (!object.visible) {
      return false;
    }

    return object instanceof THREE.Light || object instanceof THREE.Camera;
  }
}
