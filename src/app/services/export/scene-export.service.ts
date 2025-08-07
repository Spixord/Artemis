import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, Observable, from, throwError } from 'rxjs';
import { map, catchError, finalize } from 'rxjs/operators';
import * as THREE from 'three';
import { SceneFacadeService } from '@services/scene-facade.service';
import { SceneCoreService } from '@services/scene-core.service';
import { SceneOutlinerService } from '@services/scene-outliner.service';
import { SerializationContext } from '@interfaces/scene-extensions';
import {
  BoundingBox,
  ExportConfig,
  SceneBundle,
  ValidationError,
  ValidationResult,
  ValidationStatistics,
  ValidationWarning,
} from '@interfaces/scene-format';
import { GLTFExtendedExporterService } from '@services/export/gltf-extended-exporter.service';
import { ExtensionRegistry } from '@extensions/base-extension';

export interface ExportProgress {
  stage: ExportStage;
  progress: number; // 0-100
  message: string;
  currentAsset?: string;
}

export type ExportStage =
  | 'PREPARING'
  | 'COLLECTING_ASSETS'
  | 'PROCESSING_GEOMETRY'
  | 'PROCESSING_MATERIALS'
  | 'PROCESSING_TEXTURES'
  | 'APPLYING_EXTENSIONS'
  | 'GENERATING_GLTF'
  | 'BUNDLING'
  | 'VALIDATING'
  | 'COMPLETE'
  | 'ERROR';

export interface ExportResult {
  success: boolean;
  bundle?: SceneBundle;
  data?: ArrayBuffer | string;
  errors: string[];
  warnings: string[];
  metadata: ExportMetadata;
}

export interface ExportMetadata {
  totalTime: number;
  fileSize: number;
  compressionRatio?: number;
  assetCount: number;
  triangleCount: number;
}

@Injectable({
  providedIn: 'root',
})
export class SceneExportService {
  private sceneFacade = inject(SceneFacadeService);
  private sceneCore = inject(SceneCoreService);
  private outlinerService = inject(SceneOutlinerService);
  private gltfExporter = inject(GLTFExtendedExporterService);

  private exportProgress = new BehaviorSubject<ExportProgress | null>(null);
  public exportProgress$ = this.exportProgress.asObservable();

  private isExporting = new BehaviorSubject<boolean>(false);
  public isExporting$ = this.isExporting.asObservable();

  public exportScene(config?: Partial<ExportConfig>): Observable<ExportResult> {
    const finalConfig = this.mergeWithDefaults(config);
    return this.performExport(finalConfig);
  }

  public exportAsGLB(config?: Partial<ExportConfig>): Observable<ExportResult> {
    const finalConfig = this.mergeWithDefaults({
      ...config,
      format: 'GLB',
      embedAssets: true,
    });
    return this.performExport(finalConfig);
  }

  public exportAsGLTF(
    config?: Partial<ExportConfig>,
  ): Observable<ExportResult> {
    const finalConfig = this.mergeWithDefaults({
      ...config,
      format: 'GLTF',
      embedAssets: false,
    });
    return this.performExport(finalConfig);
  }

  /**
   * Preview export (validation only, no file generation)
   */
  public previewExport(
    config?: Partial<ExportConfig>,
  ): Observable<ValidationResult> {
    const finalConfig = this.mergeWithDefaults(config);

    return from(this.validateScene(finalConfig)).pipe(
      catchError((error) => {
        console.error('Export preview failed:', error);
        return throwError(() => error);
      }),
    );
  }

  /**
   * Get current export configuration defaults
   */
  public getDefaultConfig(): ExportConfig {
    return {
      format: 'GLB',
      embedAssets: true,
      optimizeGeometry: true,
      optimizeTextures: true,
      compressionLevel: 6,
      includeExtensions: [
        'EDITOR_metadata',
        'EDITOR_hierarchy',
        'EDITOR_state',
      ],
      targetPlatform: 'UNIVERSAL',
      maxTextureSize: 2048,
      generateMipmaps: true,
    };
  }

  /**
   * Cancel current export operation
   */
  public cancelExport(): void {
    if (this.isExporting.value) {
      this.updateProgress('ERROR', 0, 'Export cancelled by user');
      this.isExporting.next(false);
      this.exportProgress.next(null);
    }
  }

  /**
   * Get supported export formats
   */
  public getSupportedFormats(): string[] {
    return ['GLB', 'GLTF'];
  }

  /**
   * Get available extensions
   */
  public getAvailableExtensions(): string[] {
    return ExtensionRegistry.getAll().map((ext) => {
      const instance = new ext();
      return instance.name;
    });
  }

  private performExport(config: ExportConfig): Observable<ExportResult> {
    const startTime = Date.now();

    return from(this.executeExport(config, startTime)).pipe(
      catchError((error) => {
        console.error('Export failed:', error);
        this.updateProgress('ERROR', 0, `Export failed: ${error.message}`);

        return throwError(() => ({
          success: false,
          errors: [error.message],
          warnings: [],
          metadata: {
            totalTime: Date.now() - startTime,
            fileSize: 0,
            assetCount: 0,
            triangleCount: 0,
          },
        }));
      }),
      finalize(() => {
        this.isExporting.next(false);
        // Clear progress after a delay
        setTimeout(() => this.exportProgress.next(null), 2000);
      }),
    );
  }

  private async executeExport(
    config: ExportConfig,
    startTime: number,
  ): Promise<ExportResult> {
    this.isExporting.next(true);

    try {
      this.updateProgress('PREPARING', 5, 'Initializing export...');
      await this.delay(100);

      const scene = this.sceneCore.scene;
      if (!scene) {
        throw new Error('No scene available for export');
      }

      this.updateProgress(
        'COLLECTING_ASSETS',
        15,
        'Collecting scene assets...',
      );
      const context = await this.buildSerializationContext(scene);

      this.updateProgress('VALIDATING', 25, 'Validating scene data...');
      const validation = await this.validateScene(config);
      if (!validation.isValid) {
        throw new Error(
          `Scene validation failed: ${validation.errors.join(', ')}`,
        );
      }

      this.updateProgress('PROCESSING_GEOMETRY', 35, 'Processing geometry...');
      if (config.optimizeGeometry) {
        await this.optimizeGeometry(context);
      }

      this.updateProgress(
        'PROCESSING_MATERIALS',
        50,
        'Processing materials...',
      );
      if (config.optimizeTextures) {
        await this.optimizeTextures(context, config);
      }

      this.updateProgress('APPLYING_EXTENSIONS', 65, 'Applying extensions...');
      const extensionData = await this.processExtensions(context, config);

      this.updateProgress('GENERATING_GLTF', 80, 'Generating glTF data...');
      const gltfData = await this.generateGLTF(context, config);

      this.updateProgress('BUNDLING', 90, 'Creating scene bundle...');
      const bundle = await this.createSceneBundle(
        gltfData,
        extensionData,
        context,
        config,
      );

      this.updateProgress('VALIDATING', 95, 'Final validation...');
      const finalData =
        config.format === 'GLB'
          ? await this.createGLBData(bundle)
          : JSON.stringify(bundle, null, 2);

      this.updateProgress('COMPLETE', 100, 'Export completed successfully');

      const endTime = Date.now();
      const fileSize =
        typeof finalData === 'string'
          ? new Blob([finalData]).size
          : finalData.byteLength;

      return {
        success: true,
        bundle,
        data: finalData,
        errors: validation.errors.map((error) => error.message),
        warnings: validation.warnings.map((warning) => warning.message),
        metadata: {
          totalTime: endTime - startTime,
          fileSize,
          assetCount: context.objects.length,
          triangleCount: this.calculateTriangleCount(scene),
        },
      };
    } catch (error) {
      throw error;
    }
  }

  private async buildSerializationContext(
    scene: THREE.Scene,
  ): Promise<SerializationContext> {
    const objects: THREE.Object3D[] = [];
    const materials: THREE.Material[] = [];
    const textures: THREE.Texture[] = [];

    const materialSet = new Set<string>();
    const textureSet = new Set<string>();

    // Collect all objects, materials, and textures
    scene.traverse((object) => {
      if ((object as any).isUserModel || object instanceof THREE.Mesh) {
        objects.push(object);

        if (object instanceof THREE.Mesh) {
          const meshMaterials = Array.isArray(object.material)
            ? object.material
            : [object.material];

          meshMaterials.forEach((material) => {
            if (material && !materialSet.has(material.uuid)) {
              materials.push(material);
              materialSet.add(material.uuid);

              // Collect textures from material
              this.extractTexturesFromMaterial(material, textures, textureSet);
            }
          });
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
    ];

    textureProperties.forEach((prop) => {
      const texture = (material as any)[prop];
      if (texture && texture.isTexture && !textureSet.has(texture.uuid)) {
        textures.push(texture);
        textureSet.add(texture.uuid);
      }
    });
  }

  private async validateScene(config: ExportConfig): Promise<ValidationResult> {
    const errors: ValidationError[] = [];
    const warnings: ValidationWarning[] = [];
    const scene = this.sceneCore.scene;

    // Check if scene has any exportable content
    let hasExportableContent = false;
    scene.traverse((object) => {
      if ((object as any).isUserModel) {
        hasExportableContent = true;
      }
    });

    if (!hasExportableContent) {
      warnings.push({
        code: 'NO_MODELS',
        message: 'Scene contains no user models to export',
        severity: 'WARNING',
        suggestion: 'Ensure there are models in the scene to export',
      });
    }

    // Validate texture sizes
    scene.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material];
        materials.forEach((material) => {
          this.validateMaterialTextures(material, config, warnings);
        });
      }
    });

    const statistics: ValidationStatistics = {
      totalNodes: (() => {
        let count = 0;
        scene.traverse(() => count++);
        return count;
      })(),
      totalAssets: 0,
      memoryUsage: 0,
      estimatedLoadTime: 0,
    };

    return {
      isValid: errors.length === 0,
      errors,
      warnings,
      statistics,
    };
  }

  private validateMaterialTextures(
    material: THREE.Material,
    config: ExportConfig,
    warnings: ValidationWarning[],
  ): void {
    const textureProperties = [
      'map',
      'normalMap',
      'roughnessMap',
      'metalnessMap',
    ];

    textureProperties.forEach((prop) => {
      const texture = (material as any)[prop];
      if (texture && texture.image) {
        const { width, height } = texture.image;
        if (width > config.maxTextureSize || height > config.maxTextureSize) {
          warnings.push({
            code: 'MAX_TEXTURE_SIZE_EXCEEDED',
            message: `Texture in material "${material.name}" exceeds maximum size (${width}x${height} > ${config.maxTextureSize})`,
            severity: 'WARNING',
            location: 'EDITOR_metadata.sceneStatistics.triangleCount',
            suggestion: 'Ensure triangleCount is a number',
          });
        }
      }
    });
  }

  private async optimizeGeometry(context: SerializationContext): Promise<void> {
    // Placeholder for geometry optimization
    // Could implement: merging, simplification, compression
    await this.delay(100);
  }

  private async optimizeTextures(
    context: SerializationContext,
    config: ExportConfig,
  ): Promise<void> {
    // Placeholder for texture optimization
    // Could implement: resizing, compression, format conversion
    await this.delay(100);
  }

  private async processExtensions(
    context: SerializationContext,
    config: ExportConfig,
  ): Promise<{ [key: string]: any }> {
    const extensionData: { [key: string]: any } = {};

    for (const extensionName of config.includeExtensions) {
      const ExtensionClass = ExtensionRegistry.get(extensionName);
      if (ExtensionClass) {
        const extension = new ExtensionClass();
        try {
          extensionData[extensionName] = extension.serialize(context);
        } catch (error) {
          console.warn(
            `Failed to serialize extension ${extensionName}:`,
            error,
          );
        }
      }
    }

    return extensionData;
  }

  private async generateGLTF(
    context: SerializationContext,
    config: ExportConfig,
  ): Promise<any> {
    const result = await this.gltfExporter.exportWithExtensions(
      context.scene,
      context,
      config,
    );

    return result.gltf;
  }

  private async createSceneBundle(
    gltfData: any,
    extensionData: { [key: string]: any },
    context: SerializationContext,
    config: ExportConfig,
  ): Promise<SceneBundle> {
    const bounds = this.calculateSceneBounds(context.scene);

    return {
      gltf: gltfData,
      extensions: extensionData,
      version: '1.0.0',
      metadata: {
        name: 'Exported Scene',
        author: 'Anonymous',
        version: '1.0.0',
        createdAt: new Date().toISOString(),
        lastModified: new Date().toISOString(),
        tags: [],
        bounds,
      },
      assets: {
        assets: [],
        dependencies: { nodes: [], edges: [] },
        totalSize: 0,
        checksums: {},
      },
    };
  }

  private calculateSceneBounds(scene: THREE.Scene): BoundingBox {
    const box = new THREE.Box3();
    const userObjects: THREE.Object3D[] = [];

    scene.traverse((object) => {
      if ((object as any).isUserModel) {
        userObjects.push(object);
      }
    });

    if (userObjects.length > 0) {
      userObjects.forEach((obj) => box.expandByObject(obj));
    } else {
      box.setFromCenterAndSize(
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(1, 1, 1),
      );
    }

    const min = box.min;
    const max = box.max;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());

    return {
      min: [min.x, min.y, min.z],
      max: [max.x, max.y, max.z],
      center: [center.x, center.y, center.z],
      size: [size.x, size.y, size.z],
    };
  }

  private calculateTriangleCount(scene: THREE.Scene): number {
    let triangleCount = 0;
    scene.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        const geometry = object.geometry;
        if (geometry.index) {
          triangleCount += geometry.index.count / 3;
        } else if (geometry.attributes.position) {
          triangleCount += geometry.attributes.position.count / 3;
        }
      }
    });
    return Math.floor(triangleCount);
  }

  private async createGLBData(bundle: SceneBundle): Promise<ArrayBuffer> {
    return this.gltfExporter.exportAsGLB(
      this.sceneCore.scene,
      await this.buildSerializationContext(this.sceneCore.scene),
      this.mergeWithDefaults({ format: 'GLB' }),
    );
  }

  private mergeWithDefaults(config?: Partial<ExportConfig>): ExportConfig {
    const defaults = this.getDefaultConfig();
    return { ...defaults, ...config };
  }

  private updateProgress(
    stage: ExportStage,
    progress: number,
    message: string,
    currentAsset?: string,
  ): void {
    this.exportProgress.next({
      stage,
      progress: Math.min(100, Math.max(0, progress)),
      message,
      currentAsset,
    });
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
