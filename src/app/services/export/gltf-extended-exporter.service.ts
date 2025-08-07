import { Injectable } from '@angular/core';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import * as THREE from 'three';
import {
  GLTFDocument,
  ExportConfig,
  SceneBundle,
  AssetManifest,
  AssetEntry,
  DependencyGraph,
} from '@interfaces/scene-format';
import { SerializationContext } from '@interfaces/scene-extensions';
import { ExtensionRegistry } from '@extensions/base-extension';

export interface GLTFExportOptions {
  binary: boolean;
  embedImages: boolean;
  includeCustomExtensionAttribute: boolean;
  truncateDrawRange: boolean;
  animations: THREE.AnimationClip[];
  onlyVisible: boolean;
  maxTextureSize: number;
}

export interface ExtendedGLTFResult {
  gltf: GLTFDocument;
  extensions: { [key: string]: any };
  assets: AssetManifest;
  warnings: string[];
}

@Injectable({
  providedIn: 'root',
})
export class GLTFExtendedExporterService {
  private exporter: GLTFExporter;
  private currentContext: SerializationContext | null = null;

  constructor() {
    this.exporter = new GLTFExporter();
  }

  /**
   * Export scene with custom extensions
   */
  async exportWithExtensions(
    scene: THREE.Scene,
    context: SerializationContext,
    config: ExportConfig,
  ): Promise<ExtendedGLTFResult> {
    this.currentContext = context;
    const warnings: string[] = [];

    try {
      // Step 1: Configure base GLTFExporter options
      const exportOptions = this.createExportOptions(config);

      // Step 2: Export base glTF using Three.js exporter
      const baseGLTF = await this.exportBaseGLTF(scene, exportOptions);

      // Step 3: Process and inject custom extensions
      const { gltf, extensions } = await this.processExtensions(
        baseGLTF,
        context,
        config,
      );

      // Step 4: Build asset manifest
      const assets = await this.buildAssetManifest(gltf, context, config);

      // Step 5: Validate and collect warnings
      const validationWarnings = this.validateExport(gltf, extensions);
      warnings.push(...validationWarnings);

      return {
        gltf,
        extensions,
        assets,
        warnings,
      };
    } finally {
      this.currentContext = null;
    }
  }

  /**
   * Export as GLB binary format
   */
  async exportAsGLB(
    scene: THREE.Scene,
    context: SerializationContext,
    config: ExportConfig,
  ): Promise<ArrayBuffer> {
    const result = await this.exportWithExtensions(scene, context, {
      ...config,
      format: 'GLB',
      embedAssets: true,
    });

    return this.createGLBBinary(result);
  }

  /**
   * Export as GLTF JSON format
   */
  async exportAsGLTF(
    scene: THREE.Scene,
    context: SerializationContext,
    config: ExportConfig,
  ): Promise<{ json: string; assets: ArrayBuffer[] }> {
    const result = await this.exportWithExtensions(scene, context, {
      ...config,
      format: 'GLTF',
      embedAssets: false,
    });

    const json = JSON.stringify(result.gltf, null, 2);
    const assets = await this.extractAssets(result.gltf);

    return { json, assets };
  }

  /**
   * Get supported extensions
   */
  getSupportedExtensions(): string[] {
    return ExtensionRegistry.getAll().map((ExtensionClass) => {
      const instance = new ExtensionClass();
      return instance.name;
    });
  }

  private createExportOptions(config: ExportConfig): GLTFExportOptions {
    return {
      binary: config.format === 'GLB',
      embedImages: config.embedAssets,
      includeCustomExtensionAttribute: true,
      truncateDrawRange: config.optimizeGeometry,
      animations: [], // Will be populated from scene
      onlyVisible: true,
      maxTextureSize: config.maxTextureSize,
    };
  }

  private async exportBaseGLTF(
    scene: THREE.Scene,
    options: GLTFExportOptions,
  ): Promise<any> {
    return new Promise((resolve, reject) => {
      this.exporter.parse(
        scene,
        (result) => {
          resolve(result);
        },
        (error) => {
          reject(new Error(`GLTFExporter failed: ${error}`));
        },
        options,
      );
    });
  }

  private async processExtensions(
    baseGLTF: any,
    context: SerializationContext,
    config: ExportConfig,
  ): Promise<{ gltf: GLTFDocument; extensions: { [key: string]: any } }> {
    const gltf = { ...baseGLTF } as GLTFDocument;
    const extensions: { [key: string]: any } = {};

    // Initialize extensions arrays if not present
    if (!gltf.extensionsUsed) gltf.extensionsUsed = [];
    if (!gltf.extensionsRequired) gltf.extensionsRequired = [];
    if (!gltf.extensions) gltf.extensions = {};

    // Process each requested extension
    for (const extensionName of config.includeExtensions) {
      try {
        const extensionData = await this.processExtension(
          extensionName,
          context,
          gltf,
        );

        if (extensionData) {
          extensions[extensionName] = extensionData;

          // Add to glTF extension registry
          if (!gltf.extensionsUsed.includes(extensionName)) {
            gltf.extensionsUsed.push(extensionName);
          }

          const ExtensionClass = ExtensionRegistry.get(extensionName);
          if (ExtensionClass) {
            const extensionInstance = new ExtensionClass();
            if (
              extensionInstance.required &&
              !gltf.extensionsRequired.includes(extensionName)
            ) {
              gltf.extensionsRequired.push(extensionName);
            }
          }

          gltf.extensions[extensionName] = extensionData;
        }
      } catch (error) {
        console.warn(`Failed to process extension ${extensionName}:`, error);
      }
    }

    return { gltf, extensions };
  }

  private async processExtension(
    extensionName: string,
    context: SerializationContext,
    gltf: GLTFDocument,
  ): Promise<any> {
    const ExtensionClass = ExtensionRegistry.get(extensionName);
    if (!ExtensionClass) {
      throw new Error(`Unknown extension: ${extensionName}`);
    }

    const extension = new ExtensionClass();

    // Create enhanced context with glTF data
    const enhancedContext = {
      ...context,
      gltf,
      currentExporter: this,
    };

    return extension.serialize(enhancedContext);
  }

  private async buildAssetManifest(
    gltf: GLTFDocument,
    context: SerializationContext,
    config: ExportConfig,
  ): Promise<AssetManifest> {
    const assets: AssetEntry[] = [];
    const checksums: { [assetId: string]: string } = {};
    let totalSize = 0;

    // Process textures
    if (gltf.images) {
      for (let i = 0; i < gltf.images.length; i++) {
        const image = gltf.images[i];
        const texture = context.textures[i];

        if (image && texture) {
          const asset = await this.createAssetEntry(image, texture, 'TEXTURE');
          assets.push(asset);
          totalSize += asset.size;
          checksums[asset.id] = this.generateChecksum(asset);
        }
      }
    }

    // Process meshes/geometry
    if (gltf.meshes) {
      for (let i = 0; i < gltf.meshes.length; i++) {
        const mesh = gltf.meshes[i];
        const object = context.objects[i];

        if (mesh && object) {
          const asset = await this.createAssetEntry(mesh, object, 'GEOMETRY');
          assets.push(asset);
          totalSize += asset.size;
          checksums[asset.id] = this.generateChecksum(asset);
        }
      }
    }

    // Build dependency graph
    const dependencies = this.buildDependencyGraph(assets, gltf);

    return {
      assets,
      dependencies,
      totalSize,
      checksums,
    };
  }

  private async createAssetEntry(
    gltfData: any,
    threeObject: any,
    type: AssetEntry['type'],
  ): Promise<AssetEntry> {
    const id = threeObject.uuid || this.generateId();
    const name = threeObject.name || `${type}_${id.slice(0, 8)}`;

    // Calculate size (simplified)
    const dataString = JSON.stringify(gltfData);
    const size = new TextEncoder().encode(dataString).length;

    return {
      id,
      name,
      type,
      uri: '', // Will be populated during final export
      size,
      mimeType: this.getMimeType(type),
      metadata: {
        uuid: threeObject.uuid,
        type: threeObject.type || 'Unknown',
      },
    };
  }

  private buildDependencyGraph(
    assets: AssetEntry[],
    gltf: GLTFDocument,
  ): DependencyGraph {
    const nodes = assets.map((asset) => ({
      id: asset.id,
      assetId: asset.id,
      type: asset.type,
    }));

    const edges: DependencyGraph['edges'] = [];

    // Build material -> texture dependencies
    if (gltf.materials && gltf.textures) {
      gltf.materials.forEach((material, materialIndex) => {
        if (material.pbrMetallicRoughness?.baseColorTexture) {
          const textureIndex =
            material.pbrMetallicRoughness.baseColorTexture.index;
          const materialAsset = assets.find((a) => a.type === 'MATERIAL');
          const textureAsset = assets.find((a) => a.type === 'TEXTURE');

          if (materialAsset && textureAsset) {
            edges.push({
              from: materialAsset.id,
              to: textureAsset.id,
              type: 'REQUIRES',
            });
          }
        }
      });
    }

    return { nodes, edges };
  }

  private validateExport(
    gltf: GLTFDocument,
    extensions: { [key: string]: any },
  ): string[] {
    const warnings: string[] = [];

    // Validate required fields
    if (!gltf.asset?.version) {
      warnings.push('Missing glTF asset version');
    }

    // Validate extensions
    for (const [name, data] of Object.entries(extensions)) {
      const ExtensionClass = ExtensionRegistry.get(name);
      if (ExtensionClass) {
        const extension = new ExtensionClass();
        const validation = extension.validate(data);
        warnings.push(...validation.warnings);
      }
    }

    return warnings;
  }

  private async createGLBBinary(
    result: ExtendedGLTFResult,
  ): Promise<ArrayBuffer> {
    // Simplified GLB creation - in production, use proper GLB format
    const jsonString = JSON.stringify(result.gltf);
    const jsonBuffer = new TextEncoder().encode(jsonString);

    // GLB header (12 bytes) + JSON chunk header (8 bytes) + JSON data
    const totalLength = 12 + 8 + jsonBuffer.length;
    const arrayBuffer = new ArrayBuffer(totalLength);
    const view = new DataView(arrayBuffer);

    // GLB header
    view.setUint32(0, 0x46546c67, true); // 'glTF' magic
    view.setUint32(4, 2, true); // version
    view.setUint32(8, totalLength, true); // total length

    // JSON chunk header
    view.setUint32(12, jsonBuffer.length, true); // chunk length
    view.setUint32(16, 0x4e4f534a, true); // 'JSON' type

    // JSON data
    const jsonView = new Uint8Array(arrayBuffer, 20);
    jsonView.set(jsonBuffer);

    return arrayBuffer;
  }

  private async extractAssets(gltf: GLTFDocument): Promise<ArrayBuffer[]> {
    const assets: ArrayBuffer[] = [];

    // Extract binary buffers
    if (gltf.buffers) {
      for (const buffer of gltf.buffers) {
        if (buffer.uri && !buffer.uri.startsWith('data:')) {
          // External buffer - would need to be handled based on URI
          // For now, create empty buffer
          assets.push(new ArrayBuffer(buffer.byteLength));
        }
      }
    }

    return assets;
  }

  private getMimeType(type: AssetEntry['type']): string {
    const mimeTypes = {
      TEXTURE: 'image/png',
      GEOMETRY: 'application/octet-stream',
      MATERIAL: 'application/json',
      ANIMATION: 'application/octet-stream',
      AUDIO: 'audio/mpeg',
      SIMULATION_CACHE: 'application/octet-stream',
      SHADER: 'text/plain',
      OTHER: 'application/octet-stream',
    };

    return mimeTypes[type] || 'application/octet-stream';
  }

  private generateChecksum(asset: AssetEntry): string {
    // Simplified checksum - in production, use proper hashing
    return asset.id + '_' + asset.size.toString();
  }

  private generateId(): string {
    return 'asset_' + Math.random().toString(36).substr(2, 9);
  }
}
