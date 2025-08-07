import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import * as THREE from 'three';
import {
  AssetEntry,
  AssetType,
  DependencyGraph,
  DependencyNode,
  DependencyEdge,
  DependencyType,
  AssetMetadata,
} from '@interfaces/scene-format';

export interface AssetDependencyResult {
  dependencies: Map<string, AssetEntry[]>;
  circularDependencies: string[][];
  missingAssets: string[];
  redundantAssets: string[];
  totalSize: number;
}

export interface OptimizationOpportunity {
  type:
    | 'TEXTURE_ATLAS'
    | 'GEOMETRY_MERGE'
    | 'MATERIAL_DEDUPE'
    | 'UNUSED_REMOVAL';
  assets: string[];
  estimatedSavings: number;
  description: string;
}

@Injectable({
  providedIn: 'root',
})
export class AssetDependencyService {
  private dependencyGraph = new BehaviorSubject<DependencyGraph | null>(null);
  public dependencyGraph$ = this.dependencyGraph.asObservable();

  private assetRegistry = new Map<string, AssetEntry>();
  private dependencyMap = new Map<string, Set<string>>();
  private reverseDependencyMap = new Map<string, Set<string>>();

  /**
   * Analyze scene and build comprehensive dependency graph
   */
  public analyzeDependencies(scene: THREE.Scene): AssetDependencyResult {
    this.clearRegistry();

    // Phase 1: Discover all assets
    const assets = this.discoverAssets(scene);

    // Phase 2: Build dependency relationships
    this.buildDependencyRelationships(scene, assets);

    // Phase 3: Analyze for issues and optimizations
    const result = this.analyzeDependencyGraph(assets);

    // Update observable
    this.dependencyGraph.next(this.createDependencyGraph(assets));

    return result;
  }

  /**
   * Get asset by ID
   */
  public getAsset(assetId: string): AssetEntry | undefined {
    return this.assetRegistry.get(assetId);
  }

  /**
   * Get all assets of a specific type
   */
  public getAssetsByType(type: AssetType): AssetEntry[] {
    return Array.from(this.assetRegistry.values()).filter(
      (asset) => asset.type === type,
    );
  }

  /**
   * Get direct dependencies of an asset
   */
  public getDependencies(assetId: string): AssetEntry[] {
    const depIds = this.dependencyMap.get(assetId) || new Set();
    return Array.from(depIds)
      .map((id) => this.assetRegistry.get(id))
      .filter(Boolean) as AssetEntry[];
  }

  /**
   * Get all assets that depend on this asset
   */
  public getDependents(assetId: string): AssetEntry[] {
    const depIds = this.reverseDependencyMap.get(assetId) || new Set();
    return Array.from(depIds)
      .map((id) => this.assetRegistry.get(id))
      .filter(Boolean) as AssetEntry[];
  }

  /**
   * Check if asset has circular dependencies
   */
  public hasCircularDependency(assetId: string): boolean {
    const visited = new Set<string>();
    const recursionStack = new Set<string>();

    return this.detectCircularDependencyDFS(assetId, visited, recursionStack);
  }

  /**
   * Get optimization opportunities
   */
  public getOptimizationOpportunities(): OptimizationOpportunity[] {
    const opportunities: OptimizationOpportunity[] = [];

    // Texture atlasing opportunities
    opportunities.push(...this.findTextureAtlasOpportunities());

    // Geometry merging opportunities
    opportunities.push(...this.findGeometryMergeOpportunities());

    // Material deduplication opportunities
    opportunities.push(...this.findMaterialDedupeOpportunities());

    // Unused asset removal
    opportunities.push(...this.findUnusedAssets());

    return opportunities.sort(
      (a, b) => b.estimatedSavings - a.estimatedSavings,
    );
  }

  /**
   * Resolve asset path and ensure availability
   */
  public resolveAssetPath(assetId: string, relativeTo?: string): string {
    const asset = this.assetRegistry.get(assetId);
    if (!asset) {
      throw new Error(`Asset not found: ${assetId}`);
    }

    // Handle different URI schemes
    if (asset.uri.startsWith('data:')) {
      return asset.uri; // Data URI
    }

    if (asset.uri.startsWith('http')) {
      return asset.uri; // Absolute URL
    }

    // Relative path resolution
    if (relativeTo) {
      const basePath = relativeTo.substring(0, relativeTo.lastIndexOf('/') + 1);
      return basePath + asset.uri;
    }

    return asset.uri;
  }

  /**
   * Calculate total memory usage for asset and its dependencies
   */
  public calculateMemoryUsage(assetId: string): number {
    const visited = new Set<string>();
    return this.calculateMemoryUsageDFS(assetId, visited);
  }

  /**
   * Get assets in dependency order (topological sort)
   */
  public getAssetsInDependencyOrder(): AssetEntry[] {
    const sortedIds = this.topologicalSort();
    return sortedIds
      .map((id) => this.assetRegistry.get(id))
      .filter(Boolean) as AssetEntry[];
  }

  /**
   * Validate asset integrity
   */
  public validateAssetIntegrity(): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    // Check for missing dependencies
    for (const [assetId, dependencies] of this.dependencyMap) {
      for (const depId of dependencies) {
        if (!this.assetRegistry.has(depId)) {
          errors.push(`Asset ${assetId} has missing dependency: ${depId}`);
        }
      }
    }

    // Check for circular dependencies
    const circularDeps = this.findCircularDependencies();
    if (circularDeps.length > 0) {
      errors.push(
        `Circular dependencies found: ${circularDeps.map((cycle) => cycle.join(' -> ')).join(', ')}`,
      );
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }

  private clearRegistry(): void {
    this.assetRegistry.clear();
    this.dependencyMap.clear();
    this.reverseDependencyMap.clear();
  }

  private discoverAssets(scene: THREE.Scene): AssetEntry[] {
    const assets: AssetEntry[] = [];
    const textureSet = new Set<string>();
    const materialSet = new Set<string>();
    const geometrySet = new Set<string>();

    scene.traverse((object) => {
      // Discover geometry assets
      if (object instanceof THREE.Mesh) {
        const geometry = object.geometry;
        if (!geometrySet.has(geometry.uuid)) {
          geometrySet.add(geometry.uuid);
          assets.push(this.createGeometryAsset(geometry, object));
        }

        // Discover material and texture assets
        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material];

        materials.forEach((material) => {
          if (material && !materialSet.has(material.uuid)) {
            materialSet.add(material.uuid);
            assets.push(this.createMaterialAsset(material));

            // Discover textures from material
            this.discoverTexturesFromMaterial(material, assets, textureSet);
          }
        });
      }

      // Discover animation assets
      if (object.animations && object.animations.length > 0) {
        object.animations.forEach((animation) => {
          assets.push(this.createAnimationAsset(animation, object));
        });
      }
    });

    // Register all discovered assets
    assets.forEach((asset) => {
      this.assetRegistry.set(asset.id, asset);
    });

    return assets;
  }

  private discoverTexturesFromMaterial(
    material: THREE.Material,
    assets: AssetEntry[],
    textureSet: Set<string>,
  ): void {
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
        textureSet.add(texture.uuid);
        assets.push(this.createTextureAsset(texture));
      }
    });
  }

  private createGeometryAsset(
    geometry: THREE.BufferGeometry,
    object: THREE.Object3D,
  ): AssetEntry {
    const attributes = geometry.attributes;
    const indexCount = geometry.index ? geometry.index.count : 0;
    const vertexCount = attributes['position']
      ? attributes['position'].count
      : 0;

    // Estimate size based on attribute data
    let size = 0;
    Object.values(attributes).forEach((attr) => {
      size += attr.array.byteLength;
    });
    if (geometry.index) {
      size += geometry.index.array.byteLength;
    }

    return {
      id: geometry.uuid,
      name:
        object.name || geometry.name || `Geometry_${geometry.uuid.slice(0, 8)}`,
      type: 'GEOMETRY',
      uri: `geometries/${geometry.uuid}.bin`,
      size,
      mimeType: 'application/octet-stream',
      metadata: {
        vertexCount,
        indexCount,
        attributeCount: Object.keys(attributes).length,
        hasUV: !!attributes['uv'],
        hasNormals: !!attributes['normal'],
        hasColors: !!attributes['color'],
        boundingBox: geometry.boundingBox
          ? {
              min: geometry.boundingBox.min.toArray(),
              max: geometry.boundingBox.max.toArray(),
            }
          : null,
      },
    };
  }

  private createMaterialAsset(material: THREE.Material): AssetEntry {
    const materialData = {
      type: material.type,
      name: material.name,
      ...this.serializeMaterialProperties(material),
    };

    const jsonString = JSON.stringify(materialData);
    const size = new TextEncoder().encode(jsonString).length;

    return {
      id: material.uuid,
      name: material.name || `Material_${material.uuid.slice(0, 8)}`,
      type: 'MATERIAL',
      uri: `materials/${material.uuid}.json`,
      size,
      mimeType: 'application/json',
      metadata: {
        materialType: material.type,
        transparent: (material as any).transparent || false,
        doubleSided: (material as any).side === THREE.DoubleSide,
        hasVertexColors: (material as any).vertexColors || false,
        blendMode: (material as any).blending || THREE.NormalBlending,
      },
    };
  }

  private createTextureAsset(texture: THREE.Texture): AssetEntry {
    const image = texture.image;
    let size = 0;
    let width = 0;
    let height = 0;

    if (image) {
      width = image.width || image.videoWidth || 0;
      height = image.height || image.videoHeight || 0;
      // Estimate size (rough calculation for uncompressed RGBA)
      size = width * height * 4;
    }

    return {
      id: texture.uuid,
      name: texture.name || `Texture_${texture.uuid.slice(0, 8)}`,
      type: 'TEXTURE',
      uri: `textures/${texture.uuid}.png`,
      size,
      mimeType: 'image/png',
      metadata: {
        width,
        height,
        format: texture.format,
        type: texture.type,
        wrapS: texture.wrapS,
        wrapT: texture.wrapT,
        magFilter: texture.magFilter,
        minFilter: texture.minFilter,
        generateMipmaps: texture.generateMipmaps,
        flipY: texture.flipY,
      },
    };
  }

  private createAnimationAsset(
    animation: THREE.AnimationClip,
    object: THREE.Object3D,
  ): AssetEntry {
    const tracks = animation.tracks;
    const duration = animation.duration;

    // Estimate size based on track data
    let size = 0;
    tracks.forEach((track) => {
      size += track.times.length * 4; // float32 times
      size += track.values.length * 4; // float32 values
    });

    return {
      id: animation.uuid,
      name: animation.name || `Animation_${animation.uuid.slice(0, 8)}`,
      type: 'ANIMATION',
      uri: `animations/${animation.uuid}.bin`,
      size,
      mimeType: 'application/octet-stream',
      metadata: {
        duration,
        trackCount: tracks.length,
        targetObject: object.uuid,
        blendMode: animation.blendMode,
      },
    };
  }

  private serializeMaterialProperties(material: THREE.Material): any {
    const props: any = {};

    // Common properties
    if ((material as any).color) props.color = (material as any).color.getHex();
    if ((material as any).opacity !== undefined)
      props.opacity = (material as any).opacity;
    if ((material as any).transparent !== undefined)
      props.transparent = (material as any).transparent;

    // PBR properties
    if (
      material instanceof THREE.MeshStandardMaterial ||
      material instanceof THREE.MeshPhysicalMaterial
    ) {
      props.metalness = material.metalness;
      props.roughness = material.roughness;
      if (material.emissive) props.emissive = material.emissive.getHex();
      props.emissiveIntensity = material.emissiveIntensity;
    }

    return props;
  }

  private buildDependencyRelationships(
    scene: THREE.Scene,
    assets: AssetEntry[],
  ): void {
    scene.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        const geometryId = object.geometry.uuid;
        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material];

        // Geometry depends on materials
        materials.forEach((material) => {
          if (material) {
            this.addDependency(geometryId, material.uuid, 'REQUIRES');

            // Materials depend on textures
            this.addTextureDependencies(material);
          }
        });
      }
    });
  }

  private addTextureDependencies(material: THREE.Material): void {
    const textureProperties = [
      'map',
      'normalMap',
      'roughnessMap',
      'metalnessMap',
      'aoMap',
      'emissiveMap',
      'bumpMap',
      'displacementMap',
    ];

    textureProperties.forEach((prop) => {
      const texture = (material as any)[prop];
      if (texture && texture.isTexture) {
        this.addDependency(material.uuid, texture.uuid, 'REFERENCES');
      }
    });
  }

  private addDependency(
    fromId: string,
    toId: string,
    type: DependencyType,
  ): void {
    if (!this.dependencyMap.has(fromId)) {
      this.dependencyMap.set(fromId, new Set());
    }
    if (!this.reverseDependencyMap.has(toId)) {
      this.reverseDependencyMap.set(toId, new Set());
    }

    this.dependencyMap.get(fromId)!.add(toId);
    this.reverseDependencyMap.get(toId)!.add(fromId);
  }

  private analyzeDependencyGraph(assets: AssetEntry[]): AssetDependencyResult {
    const dependencies = new Map<string, AssetEntry[]>();
    let totalSize = 0;

    // Build dependency map
    assets.forEach((asset) => {
      dependencies.set(asset.id, this.getDependencies(asset.id));
      totalSize += asset.size;
    });

    return {
      dependencies,
      circularDependencies: this.findCircularDependencies(),
      missingAssets: this.findMissingAssets(),
      redundantAssets: this.findRedundantAssets(),
      totalSize,
    };
  }

  private findCircularDependencies(): string[][] {
    const cycles: string[][] = [];
    const visited = new Set<string>();
    const recursionStack = new Set<string>();
    const path: string[] = [];

    for (const assetId of this.assetRegistry.keys()) {
      if (!visited.has(assetId)) {
        this.findCircularDependenciesDFS(
          assetId,
          visited,
          recursionStack,
          path,
          cycles,
        );
      }
    }

    return cycles;
  }

  private findCircularDependenciesDFS(
    assetId: string,
    visited: Set<string>,
    recursionStack: Set<string>,
    path: string[],
    cycles: string[][],
  ): void {
    visited.add(assetId);
    recursionStack.add(assetId);
    path.push(assetId);

    const dependencies = this.dependencyMap.get(assetId) || new Set();
    for (const depId of dependencies) {
      if (!visited.has(depId)) {
        this.findCircularDependenciesDFS(
          depId,
          visited,
          recursionStack,
          path,
          cycles,
        );
      } else if (recursionStack.has(depId)) {
        // Found a cycle
        const cycleStart = path.indexOf(depId);
        const cycle = path.slice(cycleStart);
        cycles.push([...cycle, depId]);
      }
    }

    recursionStack.delete(assetId);
    path.pop();
  }

  private detectCircularDependencyDFS(
    assetId: string,
    visited: Set<string>,
    recursionStack: Set<string>,
  ): boolean {
    visited.add(assetId);
    recursionStack.add(assetId);

    const dependencies = this.dependencyMap.get(assetId) || new Set();
    for (const depId of dependencies) {
      if (!visited.has(depId)) {
        if (this.detectCircularDependencyDFS(depId, visited, recursionStack)) {
          return true;
        }
      } else if (recursionStack.has(depId)) {
        return true;
      }
    }

    recursionStack.delete(assetId);
    return false;
  }

  private findMissingAssets(): string[] {
    const missing: string[] = [];

    for (const [assetId, dependencies] of this.dependencyMap) {
      for (const depId of dependencies) {
        if (!this.assetRegistry.has(depId)) {
          missing.push(depId);
        }
      }
    }

    return [...new Set(missing)];
  }

  private findRedundantAssets(): string[] {
    const redundant: string[] = [];

    for (const assetId of this.assetRegistry.keys()) {
      const dependents = this.reverseDependencyMap.get(assetId);
      if (!dependents || dependents.size === 0) {
        redundant.push(assetId);
      }
    }

    return redundant;
  }

  private findTextureAtlasOpportunities(): OptimizationOpportunity[] {
    const opportunities: OptimizationOpportunity[] = [];
    const textureAssets = this.getAssetsByType('TEXTURE');

    // Group small textures that could be atlased
    const smallTextures = textureAssets.filter((asset) => {
      const metadata = asset.metadata as any;
      return metadata.width <= 512 && metadata.height <= 512;
    });

    if (smallTextures.length >= 2) {
      const totalSize = smallTextures.reduce(
        (sum, asset) => sum + asset.size,
        0,
      );
      const estimatedAtlasSize =
        Math.max(
          ...smallTextures.map((asset) => (asset.metadata as any).width),
        ) **
          2 *
        4;

      if (estimatedAtlasSize < totalSize * 0.8) {
        opportunities.push({
          type: 'TEXTURE_ATLAS',
          assets: smallTextures.map((asset) => asset.id),
          estimatedSavings: totalSize - estimatedAtlasSize,
          description: `Combine ${smallTextures.length} small textures into atlas`,
        });
      }
    }

    return opportunities;
  }

  private findGeometryMergeOpportunities(): OptimizationOpportunity[] {
    const opportunities: OptimizationOpportunity[] = [];
    const geometryAssets = this.getAssetsByType('GEOMETRY');

    // Group geometries with similar vertex counts
    const geometryGroups = new Map<string, AssetEntry[]>();

    geometryAssets.forEach((asset) => {
      const vertexCount = (asset.metadata as any).vertexCount;
      const key = Math.floor(vertexCount / 1000) * 1000; // Group by thousands

      if (!geometryGroups.has(key.toString())) {
        geometryGroups.set(key.toString(), []);
      }
      geometryGroups.get(key.toString())!.push(asset);
    });

    geometryGroups.forEach((group) => {
      if (group.length >= 3) {
        const totalSize = group.reduce((sum, asset) => sum + asset.size, 0);
        const estimatedMergedSize = totalSize * 0.7; // Assume 30% savings from merging

        opportunities.push({
          type: 'GEOMETRY_MERGE',
          assets: group.map((asset) => asset.id),
          estimatedSavings: totalSize - estimatedMergedSize,
          description: `Merge ${group.length} similar geometries`,
        });
      }
    });

    return opportunities;
  }

  private findMaterialDedupeOpportunities(): OptimizationOpportunity[] {
    const opportunities: OptimizationOpportunity[] = [];
    const materialAssets = this.getAssetsByType('MATERIAL');

    // Group materials with similar properties
    const materialGroups = new Map<string, AssetEntry[]>();

    materialAssets.forEach((asset) => {
      const metadata = asset.metadata as any;
      const key = `${metadata.materialType}_${metadata.transparent}_${metadata.doubleSided}`;

      if (!materialGroups.has(key)) {
        materialGroups.set(key, []);
      }
      materialGroups.get(key)!.push(asset);
    });

    materialGroups.forEach((group) => {
      if (group.length >= 2) {
        const totalSize = group.reduce((sum, asset) => sum + asset.size, 0);
        const estimatedDedupeSize = group[0].size; // Keep only one

        opportunities.push({
          type: 'MATERIAL_DEDUPE',
          assets: group.map((asset) => asset.id),
          estimatedSavings: totalSize - estimatedDedupeSize,
          description: `Deduplicate ${group.length} similar materials`,
        });
      }
    });

    return opportunities;
  }

  private findUnusedAssets(): OptimizationOpportunity[] {
    const opportunities: OptimizationOpportunity[] = [];
    const unusedAssets = this.findRedundantAssets();

    if (unusedAssets.length > 0) {
      const totalSize = unusedAssets.reduce((sum, assetId) => {
        const asset = this.assetRegistry.get(assetId);
        return sum + (asset ? asset.size : 0);
      }, 0);

      opportunities.push({
        type: 'UNUSED_REMOVAL',
        assets: unusedAssets,
        estimatedSavings: totalSize,
        description: `Remove ${unusedAssets.length} unused assets`,
      });
    }

    return opportunities;
  }

  private calculateMemoryUsageDFS(
    assetId: string,
    visited: Set<string>,
  ): number {
    if (visited.has(assetId)) {
      return 0;
    }

    visited.add(assetId);
    const asset = this.assetRegistry.get(assetId);
    let totalSize = asset ? asset.size : 0;

    const dependencies = this.dependencyMap.get(assetId) || new Set();
    for (const depId of dependencies) {
      totalSize += this.calculateMemoryUsageDFS(depId, visited);
    }

    return totalSize;
  }

  private topologicalSort(): string[] {
    const visited = new Set<string>();
    const stack: string[] = [];

    for (const assetId of this.assetRegistry.keys()) {
      if (!visited.has(assetId)) {
        this.topologicalSortDFS(assetId, visited, stack);
      }
    }

    return stack.reverse();
  }

  private topologicalSortDFS(
    assetId: string,
    visited: Set<string>,
    stack: string[],
  ): void {
    visited.add(assetId);

    const dependencies = this.dependencyMap.get(assetId) || new Set();
    for (const depId of dependencies) {
      if (!visited.has(depId)) {
        this.topologicalSortDFS(depId, visited, stack);
      }
    }

    stack.push(assetId);
  }

  private createDependencyGraph(assets: AssetEntry[]): DependencyGraph {
    const nodes: DependencyNode[] = assets.map((asset) => ({
      id: asset.id,
      assetId: asset.id,
      type: asset.type,
    }));

    const edges: DependencyEdge[] = [];
    for (const [fromId, dependencies] of this.dependencyMap) {
      for (const toId of dependencies) {
        edges.push({
          from: fromId,
          to: toId,
          type: 'REQUIRES',
        });
      }
    }

    return { nodes, edges };
  }
}
