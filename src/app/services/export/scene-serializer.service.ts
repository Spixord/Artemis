import { Injectable, inject } from '@angular/core';
import { Observable, BehaviorSubject, from, throwError } from 'rxjs';
import { map, catchError } from 'rxjs/operators';
import * as THREE from 'three';
import { AssetDependencyService } from './asset-dependency.service';
import {
  SerializationContext,
  DeserializationContext,
} from '@interfaces/scene-extensions';
import {
  SceneBundle,
  GLTFDocument,
  AssetEntry,
  BoundingBox,
  SceneMetadata,
  ValidationResult,
  ValidationError,
  ValidationWarning,
} from '@interfaces/scene-format';
import { ExtensionRegistry } from '@extensions/base-extension';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface SerializationOptions {
  coordinateSystem: 'Y_UP' | 'Z_UP';
  units: 'METERS' | 'CENTIMETERS' | 'MILLIMETERS';
  precision: number;
  includeNonVisibleObjects: boolean;
  optimizeForSize: boolean;
  preserveObjectHierarchy: boolean;
  embedTextures: boolean;
  compressionLevel: number;
  includeExtensions: string[];
}

export interface SerializationResult {
  context: SerializationContext;
  warnings: string[];
  statistics: SerializationStatistics;
}

export interface SerializationStatistics {
  objectsProcessed: number;
  materialsProcessed: number;
  texturesProcessed: number;
  geometriesProcessed: number;
  totalDataSize: number;
  processingTime: number;
}

export interface DeserializationOptions {
  preserveCoordinateSystem: boolean;
  applyTransforms: boolean;
  loadExtensions: boolean;
  validateIntegrity: boolean;
  optimizeAfterLoad: boolean;
}

@Injectable({
  providedIn: 'root',
})
export class SceneSerializerService {
  private assetDependencyService = inject(AssetDependencyService);

  private serializationProgress = new BehaviorSubject<number>(0);
  public serializationProgress$ = this.serializationProgress.asObservable();

  private isSerializing = new BehaviorSubject<boolean>(false);
  public isSerializing$ = this.isSerializing.asObservable();

  private defaultOptions: SerializationOptions = {
    coordinateSystem: 'Z_UP',
    units: 'METERS',
    precision: 6,
    includeNonVisibleObjects: false,
    optimizeForSize: true,
    preserveObjectHierarchy: true,
    embedTextures: false,
    compressionLevel: 6,
    includeExtensions: ['EDITOR_metadata', 'EDITOR_hierarchy', 'EDITOR_state'],
  };

  /**
   * Serialize Three.js scene to custom format
   */
  public serializeScene(
    scene: THREE.Scene,
    options?: Partial<SerializationOptions>,
  ): Observable<SerializationResult> {
    const finalOptions = { ...this.defaultOptions, ...options };

    return from(this.performSerialization(scene, finalOptions)).pipe(
      catchError((error) => {
        console.error('Scene serialization failed:', error);
        this.isSerializing.next(false);
        return throwError(() => error);
      }),
    );
  }

  /**
   * Deserialize custom format back to Three.js scene
   */
  public deserializeScene(
    bundle: SceneBundle,
    options?: Partial<DeserializationOptions>,
  ): Observable<{ scene: THREE.Scene; context: DeserializationContext }> {
    const finalOptions = {
      preserveCoordinateSystem: true,
      applyTransforms: true,
      loadExtensions: true,
      validateIntegrity: true,
      optimizeAfterLoad: false,
      ...options,
    };

    return from(this.performDeserialization(bundle, finalOptions)).pipe(
      catchError((error) => {
        console.error('Scene deserialization failed:', error);
        return throwError(() => error);
      }),
    );
  }

  /**
   * Validate scene data before serialization
   */
  public validateForSerialization(scene: THREE.Scene): ValidationResult {
    const errors: ValidationError[] = [];
    const warnings: ValidationWarning[] = [];

    // Check for empty scene
    if (scene.children.length === 0) {
      warnings.push({
        code: 'EMPTY_SCENE',
        message: 'Scene contains no objects',
        severity: 'WARNING',
        suggestion: 'Add objects to the scene before serialization',
      });
    }

    // Validate objects in scene
    scene.traverse((object) => {
      this.validateObject(object, errors, warnings);
    });

    // Check for asset dependencies
    const dependencyResult =
      this.assetDependencyService.analyzeDependencies(scene);
    if (dependencyResult.missingAssets.length > 0) {
      errors.push({
        code: 'MISSING_ASSETS',
        message: `Missing assets: ${dependencyResult.missingAssets.join(', ')}`,
        severity: 'ERROR',
        location: 'dependencies',
      });
    }

    if (dependencyResult.circularDependencies.length > 0) {
      warnings.push({
        code: 'CIRCULAR_DEPENDENCIES',
        message: `Circular dependencies detected: ${dependencyResult.circularDependencies.map((cycle) => cycle.join(' -> ')).join(', ')}`,
        severity: 'WARNING',
        suggestion: 'Review asset dependencies to avoid circular references',
      });
    }

    return {
      isValid: errors.length === 0,
      errors,
      warnings,
      statistics: {
        totalNodes: this.countNodes(scene),
        totalAssets: dependencyResult.dependencies.size,
        memoryUsage: dependencyResult.totalSize,
        estimatedLoadTime: this.estimateLoadTime(dependencyResult.totalSize),
      },
    };
  }

  /**
   * Create serialization context from scene
   */
  public createSerializationContext(
    scene: THREE.Scene,
    options: SerializationOptions,
  ): SerializationContext {
    const objects: THREE.Object3D[] = [];
    const materials: THREE.Material[] = [];
    const textures: THREE.Texture[] = [];

    const materialSet = new Set<string>();
    const textureSet = new Set<string>();

    // Collect all objects, materials, and textures
    scene.traverse((object) => {
      if (this.shouldIncludeObject(object, options)) {
        objects.push(object);

        if (object instanceof THREE.Mesh) {
          this.collectMaterialsAndTextures(
            object,
            materials,
            textures,
            materialSet,
            textureSet,
          );
        }
      }
    });

    // Build index maps for glTF referencing
    const nodeIndexMap = new Map<string, number>();
    const materialIndexMap = new Map<string, number>();
    const textureIndexMap = new Map<string, number>();

    objects.forEach((obj, index) => nodeIndexMap.set(obj.uuid, index));
    materials.forEach((mat, index) => materialIndexMap.set(mat.uuid, index));
    textures.forEach((tex, index) => textureIndexMap.set(tex.uuid, index));

    return {
      scene,
      objects,
      materials,
      textures,
      nodeIndexMap,
      materialIndexMap,
      textureIndexMap,
    };
  }

  /**
   * Get default serialization options
   */
  public getDefaultOptions(): SerializationOptions {
    return { ...this.defaultOptions };
  }

  /**
   * Estimate serialized size
   */
  public estimateSerializedSize(scene: THREE.Scene): number {
    const dependencyResult =
      this.assetDependencyService.analyzeDependencies(scene);
    return dependencyResult.totalSize;
  }

  /**
   * Convert coordinate system
   */
  public convertCoordinateSystem(
    object: THREE.Object3D,
    from: 'Y_UP' | 'Z_UP',
    to: 'Y_UP' | 'Z_UP',
  ): void {
    if (from === to) return;

    if (from === 'Y_UP' && to === 'Z_UP') {
      // Y-up to Z-up: rotate -90 degrees around X-axis
      object.rotateX(-Math.PI / 2);
    } else if (from === 'Z_UP' && to === 'Y_UP') {
      // Z-up to Y-up: rotate 90 degrees around X-axis
      object.rotateX(Math.PI / 2);
    }

    object.updateMatrixWorld(true);
  }

  /**
   * Optimize scene for serialization
   */
  public optimizeScene(
    scene: THREE.Scene,
    options: SerializationOptions,
  ): void {
    if (!options.optimizeForSize) return;

    scene.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        // Optimize geometry
        this.optimizeGeometry(object.geometry);

        // Optimize materials
        if (Array.isArray(object.material)) {
          object.material.forEach((mat) => this.optimizeMaterial(mat));
        } else {
          this.optimizeMaterial(object.material);
        }
      }
    });
  }

  private async performSerialization(
    scene: THREE.Scene,
    options: SerializationOptions,
  ): Promise<SerializationResult> {
    const startTime = Date.now();
    this.isSerializing.next(true);
    this.serializationProgress.next(0);

    try {
      // Step 1: Validate scene
      this.serializationProgress.next(10);
      const validation = this.validateForSerialization(scene);
      if (!validation.isValid) {
        throw new Error(
          `Scene validation failed: ${validation.errors.map((e) => e.message).join(', ')}`,
        );
      }

      // Step 2: Create serialization context
      this.serializationProgress.next(25);
      const context = this.createSerializationContext(scene, options);

      // Step 3: Coordinate system conversion if needed
      this.serializationProgress.next(40);
      if (options.coordinateSystem !== 'Z_UP') {
        this.convertSceneCoordinateSystem(
          scene,
          'Z_UP',
          options.coordinateSystem,
        );
      }

      // Step 4: Optimize scene
      this.serializationProgress.next(60);
      this.optimizeScene(scene, options);

      // Step 5: Process extensions
      this.serializationProgress.next(80);
      await this.processExtensions(context, options);

      // Step 6: Final validation
      this.serializationProgress.next(95);
      const finalValidation = this.validateSerializationContext(context);

      this.serializationProgress.next(100);

      const endTime = Date.now();
      const statistics: SerializationStatistics = {
        objectsProcessed: context.objects.length,
        materialsProcessed: context.materials.length,
        texturesProcessed: context.textures.length,
        geometriesProcessed: this.countGeometries(context),
        totalDataSize: this.calculateContextSize(context),
        processingTime: endTime - startTime,
      };

      return {
        context,
        warnings: [...validation.warnings, ...finalValidation.warnings].map(
          (w) => w.message,
        ),
        statistics,
      };
    } finally {
      this.isSerializing.next(false);
      this.serializationProgress.next(0);
    }
  }

  private async performDeserialization(
    bundle: SceneBundle,
    options: DeserializationOptions,
  ): Promise<{ scene: THREE.Scene; context: DeserializationContext }> {
    // Validate bundle integrity
    if (options.validateIntegrity) {
      this.validateBundle(bundle);
    }

    // Create new scene
    const scene = new THREE.Scene();

    // Create deserialization context
    const context: DeserializationContext = {
      gltf: bundle.gltf,
      nodeMap: new Map(),
      materialMap: new Map(),
      textureMap: new Map(),
    };

    // Deserialize assets first (textures, materials, then geometry)
    await this.deserializeTextures(bundle, context);
    await this.deserializeMaterials(bundle, context);
    await this.deserializeGeometry(bundle, context);

    // Deserialize scene hierarchy
    await this.deserializeSceneHierarchy(bundle, context, scene);

    // Apply extensions
    if (options.loadExtensions) {
      await this.applyExtensions(bundle, context);
    }

    // Coordinate system conversion if needed
    if (!options.preserveCoordinateSystem && bundle.metadata.bounds) {
      // Apply any necessary coordinate system conversions
    }

    // Post-processing optimization
    if (options.optimizeAfterLoad) {
      this.optimizeLoadedScene(scene);
    }

    return { scene, context };
  }

  private validateObject(
    object: THREE.Object3D,
    errors: ValidationError[],
    warnings: ValidationWarning[],
  ): void {
    // Check for NaN values in transform
    if (this.hasNaNInTransform(object)) {
      errors.push({
        code: 'INVALID_TRANSFORM',
        message: `Object "${object.name}" has NaN values in transform`,
        severity: 'ERROR',
        location: `objects/${object.uuid}`,
      });
    }

    // Check for extremely large scales
    const scale = object.scale;
    if (
      Math.abs(scale.x) > 1000 ||
      Math.abs(scale.y) > 1000 ||
      Math.abs(scale.z) > 1000
    ) {
      warnings.push({
        code: 'LARGE_SCALE',
        message: `Object "${object.name}" has very large scale values`,
        severity: 'WARNING',
        suggestion: 'Consider normalizing object scale',
      });
    }

    // Validate mesh-specific properties
    if (object instanceof THREE.Mesh) {
      this.validateMesh(object, errors, warnings);
    }
  }

  private validateMesh(
    mesh: THREE.Mesh,
    errors: ValidationError[],
    warnings: ValidationWarning[],
  ): void {
    // Check geometry validity
    if (!mesh.geometry) {
      errors.push({
        code: 'MISSING_GEOMETRY',
        message: `Mesh "${mesh.name}" has no geometry`,
        severity: 'ERROR',
        location: `meshes/${mesh.uuid}`,
      });
    } else {
      this.validateGeometry(mesh.geometry, errors, warnings);
    }

    // Check material validity
    if (!mesh.material) {
      warnings.push({
        code: 'MISSING_MATERIAL',
        message: `Mesh "${mesh.name}" has no material`,
        severity: 'WARNING',
        suggestion: 'Assign a material to the mesh',
      });
    }
  }

  private validateGeometry(
    geometry: THREE.BufferGeometry,
    errors: ValidationError[],
    warnings: ValidationWarning[],
  ): void {
    // Check for required attributes
    if (!geometry.attributes['position']) {
      errors.push({
        code: 'MISSING_POSITIONS',
        message: 'Geometry missing position attribute',
        severity: 'ERROR',
        location: `geometry/${geometry.uuid}`,
      });
    }

    // Check for degenerate triangles
    if (geometry.index) {
      const indexCount = geometry.index.count;
      if (indexCount % 3 !== 0) {
        warnings.push({
          code: 'INVALID_INDEX_COUNT',
          message: 'Index count is not divisible by 3',
          severity: 'WARNING',
          suggestion: 'Check geometry triangulation',
        });
      }
    }

    // Check for very high vertex counts
    const vertexCount = geometry.attributes['position'].count;
    if (vertexCount > 100000) {
      warnings.push({
        code: 'HIGH_VERTEX_COUNT',
        message: `High vertex count: ${vertexCount}`,
        severity: 'WARNING',
        suggestion: 'Consider mesh optimization or LOD',
      });
    }
  }

  private hasNaNInTransform(object: THREE.Object3D): boolean {
    const position = object.position;
    const rotation = object.rotation;
    const scale = object.scale;

    return (
      isNaN(position.x) ||
      isNaN(position.y) ||
      isNaN(position.z) ||
      isNaN(rotation.x) ||
      isNaN(rotation.y) ||
      isNaN(rotation.z) ||
      isNaN(scale.x) ||
      isNaN(scale.y) ||
      isNaN(scale.z)
    );
  }

  private shouldIncludeObject(
    object: THREE.Object3D,
    options: SerializationOptions,
  ): boolean {
    // Always include if it's marked as a user model
    if ((object as any).isUserModel) {
      return true;
    }

    // Check visibility
    if (!options.includeNonVisibleObjects && !object.visible) {
      return false;
    }

    // Include cameras, lights, and meshes
    return (
      object instanceof THREE.Mesh ||
      object instanceof THREE.Light ||
      object instanceof THREE.Camera ||
      object instanceof THREE.Group
    );
  }

  private collectMaterialsAndTextures(
    mesh: THREE.Mesh,
    materials: THREE.Material[],
    textures: THREE.Texture[],
    materialSet: Set<string>,
    textureSet: Set<string>,
  ): void {
    const meshMaterials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];

    meshMaterials.forEach((material) => {
      if (material && !materialSet.has(material.uuid)) {
        materials.push(material);
        materialSet.add(material.uuid);

        // Collect textures from material
        this.extractTexturesFromMaterial(material, textures, textureSet);
      }
    });
  }

  private extractTexturesFromMaterial(
    material: THREE.Material,
    textures: THREE.Texture[],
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
        textures.push(texture);
        textureSet.add(texture.uuid);
      }
    });
  }

  private convertSceneCoordinateSystem(
    scene: THREE.Scene,
    from: 'Y_UP' | 'Z_UP',
    to: 'Y_UP' | 'Z_UP',
  ): void {
    if (from === to) return;

    scene.traverse((object) => {
      this.convertCoordinateSystem(object, from, to);
    });
  }

  private optimizeGeometry(geometry: THREE.BufferGeometry): void {
    // Merge vertices if not already done
    if (!geometry.index && geometry.attributes['position'].count > 1000) {
      mergeVertices(geometry);
    }

    // Compute bounding box and sphere if not present
    if (!geometry.boundingBox) {
      geometry.computeBoundingBox();
    }
    if (!geometry.boundingSphere) {
      geometry.computeBoundingSphere();
    }

    // Compute normals if missing
    if (!geometry.attributes['normal']) {
      geometry.computeVertexNormals();
    }
  }

  private optimizeMaterial(material: THREE.Material): void {
    // Enable texture disposal
    if ((material as any).map) {
      (material as any).map.generateMipmaps = true;
    }

    // Set reasonable precision
    if (material instanceof THREE.ShaderMaterial) {
      material.precision = 'mediump';
    }
  }

  private async processExtensions(
    context: SerializationContext,
    options: SerializationOptions,
  ): Promise<void> {
    for (const extensionName of options.includeExtensions) {
      const ExtensionClass = ExtensionRegistry.get(extensionName);
      if (ExtensionClass) {
        const extension = new ExtensionClass();
        try {
          extension.serialize(context);
        } catch (error) {
          console.warn(`Failed to process extension ${extensionName}:`, error);
        }
      }
    }
  }

  private validateSerializationContext(
    context: SerializationContext,
  ): ValidationResult {
    const errors: ValidationError[] = [];
    const warnings: ValidationWarning[] = [];

    // Check context completeness
    if (context.objects.length === 0) {
      warnings.push({
        code: 'NO_OBJECTS',
        message: 'No objects in serialization context',
        severity: 'WARNING',
      });
    }

    // Validate index mappings
    context.objects.forEach((obj, index) => {
      if (context.nodeIndexMap.get(obj.uuid) !== index) {
        errors.push({
          code: 'INDEX_MISMATCH',
          message: `Node index mismatch for object ${obj.uuid}`,
          severity: 'ERROR',
        });
      }
    });

    return {
      isValid: errors.length === 0,
      errors,
      warnings,
      statistics: {
        totalNodes: context.objects.length,
        totalAssets: context.materials.length + context.textures.length,
        memoryUsage: this.calculateContextSize(context),
        estimatedLoadTime: 0,
      },
    };
  }

  private countNodes(scene: THREE.Scene): number {
    let count = 0;
    scene.traverse(() => count++);
    return count;
  }

  private countGeometries(context: SerializationContext): number {
    const geometrySet = new Set<string>();
    context.objects.forEach((obj) => {
      if (obj instanceof THREE.Mesh) {
        geometrySet.add(obj.geometry.uuid);
      }
    });
    return geometrySet.size;
  }

  private calculateContextSize(context: SerializationContext): number {
    let totalSize = 0;

    // Estimate geometry sizes
    const geometrySet = new Set<string>();
    context.objects.forEach((obj) => {
      if (obj instanceof THREE.Mesh && !geometrySet.has(obj.geometry.uuid)) {
        geometrySet.add(obj.geometry.uuid);
        totalSize += this.estimateGeometrySize(obj.geometry);
      }
    });

    // Estimate texture sizes
    context.textures.forEach((texture) => {
      totalSize += this.estimateTextureSize(texture);
    });

    return totalSize;
  }

  private estimateGeometrySize(geometry: THREE.BufferGeometry): number {
    let size = 0;
    Object.values(geometry.attributes).forEach((attr) => {
      size += attr.array.byteLength;
    });
    if (geometry.index) {
      size += geometry.index.array.byteLength;
    }
    return size;
  }

  private estimateTextureSize(texture: THREE.Texture): number {
    const image = texture.image;
    if (image && image.width && image.height) {
      return image.width * image.height * 4; // Assume RGBA
    }
    return 0;
  }

  private estimateLoadTime(totalSize: number): number {
    // Rough estimate: 1MB per second over typical connection
    return totalSize / (1024 * 1024);
  }

  private validateBundle(bundle: SceneBundle): void {
    if (!bundle.gltf) {
      throw new Error('Bundle missing glTF data');
    }

    if (!bundle.version) {
      throw new Error('Bundle missing version');
    }

    if (!bundle.metadata) {
      throw new Error('Bundle missing metadata');
    }
  }

  private async deserializeTextures(
    bundle: SceneBundle,
    context: DeserializationContext,
  ): Promise<void> {
    // Implementation would depend on how textures are stored in the bundle
    // This is a placeholder for the texture deserialization logic
  }

  private async deserializeMaterials(
    bundle: SceneBundle,
    context: DeserializationContext,
  ): Promise<void> {
    // Implementation would depend on how materials are stored in the bundle
    // This is a placeholder for the material deserialization logic
  }

  private async deserializeGeometry(
    bundle: SceneBundle,
    context: DeserializationContext,
  ): Promise<void> {
    // Implementation would depend on how geometry is stored in the bundle
    // This is a placeholder for the geometry deserialization logic
  }

  private async deserializeSceneHierarchy(
    bundle: SceneBundle,
    context: DeserializationContext,
    scene: THREE.Scene,
  ): Promise<void> {
    // Implementation would reconstruct the scene hierarchy from the bundle
    // This is a placeholder for the hierarchy deserialization logic
  }

  private async applyExtensions(
    bundle: SceneBundle,
    context: DeserializationContext,
  ): Promise<void> {
    if (!bundle.extensions) return;

    for (const [extensionName, extensionData] of Object.entries(
      bundle.extensions,
    )) {
      const ExtensionClass = ExtensionRegistry.get(extensionName);
      if (ExtensionClass) {
        const extension = new ExtensionClass();
        try {
          extension.deserialize(extensionData, context);
        } catch (error) {
          console.warn(`Failed to apply extension ${extensionName}:`, error);
        }
      }
    }
  }

  private optimizeLoadedScene(scene: THREE.Scene): void {
    scene.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        // Optimize loaded geometry
        this.optimizeGeometry(object.geometry);

        // Dispose of unnecessary data
        object.geometry.deleteAttribute?.('uv2');
      }
    });
  }
}
