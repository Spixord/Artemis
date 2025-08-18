import { Injectable, inject } from '@angular/core';
import * as THREE from 'three';
import { BaseThreeService } from '@services/base-three.service';
import {
  ResourcePool,
  ResourcePoolService,
} from '@services/resource-pool.service';
import { MaterialCacheEntry } from '@interfaces/material';
import { HDRIService } from '@services/hdri.service';

@Injectable({
  providedIn: 'root',
})
export class MaterialService extends BaseThreeService {
  private readonly resourcePoolService = inject(ResourcePoolService);
  private readonly hdriService = inject(HDRIService);

  private materialCache = new Map<string, MaterialCacheEntry>();

  constructor() {
    super();
    this.initializeMaterialPool();
  }

  /**
   * Initialize material pooling system
   */
  private initializeMaterialPool(): void {
    // Create separate pools for different material types
    this.resourcePoolService.createPool<THREE.MeshStandardMaterial>(
      'MeshStandardMaterial',
      () => new THREE.MeshStandardMaterial(),
      100,
      (material) => this.resetMaterial(material),
      (material) => this.disposeMaterial(material),
    );

    this.resourcePoolService.createPool<THREE.MeshPhysicalMaterial>(
      'MeshPhysicalMaterial',
      () => new THREE.MeshPhysicalMaterial(),
      50,
      (material) => this.resetMaterial(material),
      (material) => this.disposeMaterial(material),
    );

    this.resourcePoolService.createPool<THREE.MeshBasicMaterial>(
      'MeshBasicMaterial',
      () => new THREE.MeshBasicMaterial(),
      50,
      (material) => this.resetMaterial(material),
      (material) => this.disposeMaterial(material),
    );

    this.resourcePoolService.createPool<THREE.MeshLambertMaterial>(
      'MeshLambertMaterial',
      () => new THREE.MeshLambertMaterial(),
      50,
      (material) => this.resetMaterial(material),
      (material) => this.disposeMaterial(material),
    );

    this.resourcePoolService.createPool<THREE.MeshPhongMaterial>(
      'MeshPhongMaterial',
      () => new THREE.MeshPhongMaterial(),
      50,
      (material) => this.resetMaterial(material),
      (material) => this.disposeMaterial(material),
    );

    this.addDisposable(() => {
      this.resourcePoolService.disposePool('MeshStandardMaterial');
      this.resourcePoolService.disposePool('MeshPhysicalMaterial');
      this.resourcePoolService.disposePool('MeshBasicMaterial');
      this.resourcePoolService.disposePool('MeshLambertMaterial');
      this.resourcePoolService.disposePool('MeshPhongMaterial');
    });
  }

  /**
   * Create or get cached material
   */
  createMaterial(
    type: string,
    properties?: Record<string, any>,
  ): THREE.Material {
    const cacheKey = this.generateMaterialCacheKey(type, properties);
    const cached = this.materialCache.get(cacheKey);

    if (cached) {
      cached.refCount++;
      cached.lastUsed = Date.now();
      const clonedMaterial = cached.material.clone();

      if (this.hdriService.isInitialized()) {
        this.hdriService.applyEnvironmentToMaterial(clonedMaterial);
      }

      return clonedMaterial;
    }

    const material = this.createMaterialByType(type, properties);

    if (this.hdriService.isInitialized()) {
      this.hdriService.applyEnvironmentToMaterial(material);
    }

    this.materialCache.set(cacheKey, {
      material: material.clone(),
      lastUsed: Date.now(),
      refCount: 1,
    });

    return material;
  }

  private createMaterialByType(
    type: string,
    properties?: Record<string, any>,
  ): THREE.Material {
    const pool = this.resourcePoolService.getPool<THREE.Material>(type);

    if (!pool) {
      // Fallback to direct creation if pool doesn't exist
      return this.createMaterialDirectly(type, properties);
    }

    const material = pool.acquire();

    const defaultProperties = {
      color: 0xffffff,
      metalness: 0.0,
      roughness: 0.5,
      ...properties,
    };

    // Apply properties to the pooled material
    switch (type) {
      case 'MeshStandardMaterial':
      case 'MeshPhysicalMaterial':
        Object.assign(material, defaultProperties);
        break;
      case 'MeshBasicMaterial':
      case 'MeshLambertMaterial':
      case 'MeshPhongMaterial':
        if (properties) {
          Object.assign(material, properties);
        }
        break;
      default:
        Object.assign(material, defaultProperties);
    }

    return material;
  }

  private createMaterialDirectly(
    type: string,
    properties?: Record<string, any>,
  ): THREE.Material {
    const defaultProperties = {
      color: 0xffffff,
      metalness: 0.0,
      roughness: 0.5,
      ...properties,
    };

    switch (type) {
      case 'MeshStandardMaterial':
        return new THREE.MeshStandardMaterial(defaultProperties);
      case 'MeshPhysicalMaterial':
        return new THREE.MeshPhysicalMaterial(defaultProperties);
      case 'MeshBasicMaterial':
        return new THREE.MeshBasicMaterial(properties);
      case 'MeshLambertMaterial':
        return new THREE.MeshLambertMaterial(properties);
      case 'MeshPhongMaterial':
        return new THREE.MeshPhongMaterial(properties);
      default:
        return new THREE.MeshStandardMaterial(defaultProperties);
    }
  }

  /**
   * Generate cache key for material
   */
  private generateMaterialCacheKey(
    type: string,
    properties?: Record<string, any>,
  ): string {
    const propsStr = properties ? JSON.stringify(properties) : '';
    return `${type}_${propsStr}`;
  }

  private resetMaterial(material: THREE.Material): void {
    // Reset common properties
    if ('color' in material) {
      (material as any).color.setHex(0xffffff);
    }

    if ('opacity' in material) {
      (material as any).opacity = 1;
    }

    if ('transparent' in material) {
      (material as any).transparent = false;
    }

    // Reset material-specific properties
    if (
      material instanceof THREE.MeshStandardMaterial ||
      material instanceof THREE.MeshPhysicalMaterial
    ) {
      material.metalness = 0;
      material.roughness = 0.5;
      material.emissive.setHex(0x000000);
      material.emissiveIntensity = 0;
    }

    if (material instanceof THREE.MeshPhysicalMaterial) {
      material.clearcoat = 0;
      material.clearcoatRoughness = 0;
      material.transmission = 0;
      material.thickness = 0;
      material.ior = 1.5;
    }

    // Clear any textures
    const textureProperties = [
      'map',
      'normalMap',
      'roughnessMap',
      'metalnessMap',
      'emissiveMap',
      'bumpMap',
      'displacementMap',
    ];
    textureProperties.forEach((prop) => {
      if (prop in material) {
        (material as any)[prop] = null;
      }
    });

    if (this.hdriService.isInitialized()) {
      this.hdriService.applyEnvironmentToMaterial(material);
    }

    material.needsUpdate = true;
  }

  releaseMaterial(material: THREE.Material): void {
    // First check cache and decrement reference count
    for (const [key, entry] of this.materialCache.entries()) {
      if (entry.material === material) {
        entry.refCount--;
        if (entry.refCount <= 0) {
          this.materialCache.delete(key);
          this.returnMaterialToPool(entry.material);
        }
        return;
      }
    }

    // If not in cache, try to return to pool anyway
    this.returnMaterialToPool(material);
  }

  private returnMaterialToPool(material: THREE.Material): void {
    const materialType = material.constructor.name;
    const pool = this.resourcePoolService.getPool<THREE.Material>(materialType);

    if (pool) {
      pool.release(material);
    } else {
      this.disposeMaterial(material);
    }
  }

  /**
   * Clean up old cached materials
   */
  cleanupMaterialCache(maxAge: number = 300000): void {
    const now = Date.now();
    const toDelete: string[] = [];

    this.materialCache.forEach((entry, key) => {
      if (entry.refCount === 0 && now - entry.lastUsed > maxAge) {
        toDelete.push(key);
        this.disposeMaterial(entry.material);
      }
    });

    toDelete.forEach((key) => this.materialCache.delete(key));
  }

  /**
   * Copy common properties between materials
   */
  copyCommonProperties(source: THREE.Material, target: THREE.Material): void {
    // Helper function to safely check and copy properties
    const safeCopyProperty = (
      propName: string,
      copyMethod?: 'copy' | 'set',
    ) => {
      if (propName in source && propName in target) {
        const sourceValue = (source as any)[propName];
        const targetProperty = (target as any)[propName];

        if (
          copyMethod === 'copy' &&
          targetProperty &&
          typeof targetProperty.copy === 'function'
        ) {
          targetProperty.copy(sourceValue);
        } else if (
          copyMethod === 'set' &&
          targetProperty &&
          typeof targetProperty.set === 'function'
        ) {
          if (
            sourceValue &&
            typeof sourceValue.x === 'number' &&
            typeof sourceValue.y === 'number'
          ) {
            targetProperty.set(sourceValue.x, sourceValue.y);
          }
        } else {
          (target as any)[propName] = sourceValue;
        }
      }
    };

    // Copy basic properties
    safeCopyProperty('color', 'copy');
    safeCopyProperty('opacity');
    safeCopyProperty('transparent');
    safeCopyProperty('visible');
    safeCopyProperty('side');
    safeCopyProperty('alphaTest');
    safeCopyProperty('depthTest');
    safeCopyProperty('depthWrite');
    safeCopyProperty('wireframe');
    safeCopyProperty('vertexColors');

    // Copy PBR properties
    safeCopyProperty('metalness');
    safeCopyProperty('roughness');
    safeCopyProperty('emissive', 'copy');
    safeCopyProperty('emissiveIntensity');
    safeCopyProperty('envMapIntensity');
    safeCopyProperty('normalScale', 'set');
    safeCopyProperty('bumpScale');
    safeCopyProperty('displacementScale');
    safeCopyProperty('displacementBias');
    safeCopyProperty('flatShading');

    // Copy Physical material properties
    if (
      target instanceof THREE.MeshPhysicalMaterial &&
      source instanceof THREE.MeshPhysicalMaterial
    ) {
      safeCopyProperty('clearcoat');
      safeCopyProperty('clearcoatRoughness');
      safeCopyProperty('transmission');
      safeCopyProperty('thickness');
      safeCopyProperty('ior');
      safeCopyProperty('reflectivity');
      safeCopyProperty('sheen');
      safeCopyProperty('sheenRoughness');
      safeCopyProperty('sheenColor', 'copy');
    }

    // Copy textures (references only, not cloning)
    const textureProperties = [
      'map',
      'normalMap',
      'roughnessMap',
      'metalnessMap',
      'emissiveMap',
      'bumpMap',
      'displacementMap',
      'aoMap',
      'lightMap',
      'envMap',
    ];

    textureProperties.forEach((prop) => {
      safeCopyProperty(prop);
    });

    // Apply environment if HDRI service is initialized
    if (this.hdriService.isInitialized()) {
      this.hdriService.applyEnvironmentToMaterial(target);
    }

    target.needsUpdate = true;
  }

  /**
   * Apply environment to material(s) - delegated to HDRI service
   */
  applyEnvironmentToMaterial(
    material: THREE.Material | THREE.Material[],
  ): void {
    this.hdriService.applyEnvironmentToMaterial(material);
  }

  /**
   * Remove environment from material(s) - delegated to HDRI service
   */
  removeEnvironmentFromMaterial(
    material: THREE.Material | THREE.Material[],
  ): void {
    this.hdriService.removeEnvironmentFromMaterial(material);
  }

  /**
   * Update environment settings for all cached materials
   */
  updateAllMaterialsEnvironment(): void {
    this.materialCache.forEach((entry) => {
      this.hdriService.applyEnvironmentToMaterial(entry.material);
    });
  }

  /**
   * Apply environment to scene - delegated to HDRI service
   */
  applyEnvironmentToScene(scene: THREE.Scene): void {
    this.hdriService.applyEnvironmentToScene(scene);

    scene.traverse((object) => {
      if (object instanceof THREE.Mesh && (object as any).isUserModel) {
        this.hdriService.applyEnvironmentToMaterial(object.material);
      }
    });
  }

  /**
   * Remove environment from scene - delegated to HDRI service
   */
  removeEnvironmentFromScene(scene: THREE.Scene): void {
    this.hdriService.removeEnvironmentFromScene(scene);

    scene.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        this.hdriService.removeEnvironmentFromMaterial(object.material);
      }
    });
  }

  /**
   * Dispose of all resources
   */
  public dispose(): void {
    this.materialCache.forEach((entry) => {
      this.disposeMaterial(entry.material);
    });
    this.materialCache.clear();
  }

  override ngOnDestroy(): void {
    this.dispose();
    super.ngOnDestroy();
  }
}
