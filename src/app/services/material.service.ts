import { Injectable, inject } from '@angular/core';
import * as THREE from 'three';
import { BaseThreeService } from '@services/base-three.service';
import { ResourcePoolService } from '@services/resource-pool.service';
import { MaterialCacheEntry } from '@interfaces/material';
import { HDRIService } from '@services/hdri.service';
import { SceneCoreService } from '@services/scene-core.service';

@Injectable({
  providedIn: 'root',
})
export class MaterialService extends BaseThreeService {
  private readonly resourcePoolService = inject(ResourcePoolService);
  private readonly hdriService = inject(HDRIService);
  private readonly sceneCoreService = inject(SceneCoreService);
  private environmentSubscription?: any;
  private materialCache = new Map<string, MaterialCacheEntry>();

  constructor() {
    super();
    this.initializeMaterialPool();
    this.environmentSubscription =
      this.hdriService.currentEnvMapSubject$.subscribe(() => {
        if (this.hdriService.isInitialized()) {
          if (this.sceneCoreService?.scene) {
            this.hdriService.updateUserModelsEnvironment(
              this.sceneCoreService.scene,
            );
          }
        }
      });
  }

  /**
   * Initialize material pooling system
   */
  private initializeMaterialPool(): void {
    this.resourcePoolService.createPool<THREE.MeshStandardMaterial>(
      'MeshStandardMaterial',
      () => new THREE.MeshStandardMaterial(),
      100,
      (material) => this.resetMaterial(material),
      (material) => this.disposeMaterial(material),
    );

    this.addDisposable(() => {
      this.resourcePoolService.disposePool('MeshStandardMaterial');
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
      return cached.material;
    }

    const material = this.createMaterialByType(type, properties);

    if (this.hdriService.isInitialized()) {
      this.hdriService.applyEnvironmentToMaterial(material);
    }

    this.materialCache.set(cacheKey, {
      material: material,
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
      return this.createMaterialDirectly(type, properties);
    }

    const material = pool.acquire();

    // Force reinitialize color property to ensure it's a proper THREE.Color
    if ('color' in material) {
      (material as any).color = new THREE.Color(0xffffff);
    }

    const defaultProperties = {
      color: 0xffffff,
      metalness: 0.0,
      roughness: 0.5,
      ...properties,
    };

    switch (type) {
      case 'MeshStandardMaterial':
        const { color, ...otherProps } = defaultProperties;
        Object.assign(material, otherProps);
        if ('color' in material) {
          (material as any).color.setHex(color);
        }
        break;
      default:
        const { color: defaultColor, ...otherDefaultProps } = defaultProperties;
        Object.assign(material, otherDefaultProps);
        if ('color' in material) {
          (material as any).color.setHex(defaultColor);
        }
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
    if ('color' in material) {
      if (!(material as any).color || !(material as any).color.isColor) {
        (material as any).color = new THREE.Color(0xffffff);
      } else {
        (material as any).color.setHex(0xffffff);
      }
    }

    if ('opacity' in material) {
      (material as any).opacity = 1;
    }

    if ('transparent' in material) {
      (material as any).transparent = false;
    }

    if (material instanceof THREE.MeshStandardMaterial) {
      material.metalness = 0;
      material.roughness = 0.5;
      material.emissive.setHex(0x000000);
      material.emissiveIntensity = 0;
    }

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
   * Update environment settings for all cached materials
   */
  updateAllMaterialsEnvironment(): void {
    this.materialCache.forEach((entry) => {
      this.hdriService.applyEnvironmentToMaterial(entry.material);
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
