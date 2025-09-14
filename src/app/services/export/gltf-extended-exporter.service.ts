import { Injectable } from '@angular/core';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import * as THREE from 'three';
import { ExportConfig } from '@interfaces/scene-format';
import { SceneSerializerService } from '@services/export/scene-serializer.service';
import { AVAILABLE_EXTENSIONS } from '@interfaces/scene-extensions';

export interface GLTFExportResult {
  gltfJson: string;
  assetBlobs: Map<string, ArrayBuffer | Blob>;
  extensions: { [key: string]: any };
}

@Injectable({
  providedIn: 'root',
})
export class GLTFExtendedExporterService {
  private exporter: GLTFExporter;

  constructor(private sceneSerializer: SceneSerializerService) {
    this.exporter = new GLTFExporter();
  }

  /**
   * Export scene using Three.js GLTFExporter with custom extensions
   */
  async export(
    scene: THREE.Scene,
    config: ExportConfig,
  ): Promise<GLTFExportResult> {
    const context = this.sceneSerializer.createSerializationContext(scene);

    // Create a filtered scene for export
    const exportScene = this.createExportScene(scene);

    const { gltfJson, assetBlobs } = await this.exportBaseGLTF(
      exportScene,
      config,
    );

    const extensions = await this.processExtensions(context, config);

    const finalGltfJson = this.injectExtensions(gltfJson, extensions);

    return {
      gltfJson: finalGltfJson,
      assetBlobs,
      extensions,
    };
  }

  /**
   * Create a clean scene containing only user models and important objects
   */
  private createExportScene(originalScene: THREE.Scene): THREE.Scene {
    const exportScene = new THREE.Scene();

    // Copy scene properties
    exportScene.name = originalScene.name;
    exportScene.background = originalScene.background;
    exportScene.environment = originalScene.environment;
    exportScene.fog = originalScene.fog;
    exportScene.overrideMaterial = originalScene.overrideMaterial;

    // Only add exportable objects to the export scene
    originalScene.children.forEach((child) => {
      if (this.shouldExportObject(child)) {
        const clonedObject = this.cloneObjectForExport(child);
        if (clonedObject) {
          exportScene.add(clonedObject);
        }
      }
    });

    return exportScene;
  }

  /**
   * Check if an object should be exported
   */
  private shouldExportObject(object: THREE.Object3D): boolean {
    // Export user models
    if (object.userData['isUserAsset'] === true) {
      return true;
    }

    // Export important system objects
    return object instanceof THREE.Light || object instanceof THREE.Camera;
  }

  /**
   * Clone object for export, filtering out non-exportable children
   */
  private cloneObjectForExport(object: THREE.Object3D): THREE.Object3D | null {
    if (
      !this.shouldExportObject(object) &&
      !this.hasExportableChildren(object)
    ) {
      return null;
    }

    const clone = object.clone(false); // Don't clone children yet

    // Clone exportable children
    object.children.forEach((child) => {
      const clonedChild = this.cloneObjectForExport(child);
      if (clonedChild) {
        clone.add(clonedChild);
      }
    });

    return clone;
  }

  /**
   * Check if object has any exportable children
   */
  private hasExportableChildren(object: THREE.Object3D): boolean {
    for (const child of object.children) {
      if (this.shouldExportObject(child) || this.hasExportableChildren(child)) {
        return true;
      }
    }
    return false;
  }

  private async exportBaseGLTF(
    scene: THREE.Scene,
    config: ExportConfig,
  ): Promise<{
    gltfJson: string;
    assetBlobs: Map<string, ArrayBuffer | Blob>;
  }> {
    const assetBlobs = new Map<string, ArrayBuffer | Blob>();

    const options = {
      binary: false, // Always get JSON first, bundler handles GLB
      embedImages: false, // Separate blobs for bundler
      maxTextureSize: config.maxTextureSize || 2048,
      onlyVisible: true,
      truncateDrawRange: true,

      onImageBuffer: (
        imageIndex: number,
        buffer: ArrayBuffer,
        mimeType: string,
      ) => {
        const key = `images/${imageIndex}.${this.getExtensionFromMime(mimeType)}`;
        assetBlobs.set(key, buffer);
        return key;
      },

      onBufferViewBuffer: (bufferIndex: number, buffer: ArrayBuffer) => {
        const key = `buffers/buffer_${bufferIndex}.bin`;
        assetBlobs.set(key, buffer);
        return key;
      },
    };

    return new Promise((resolve, reject) => {
      this.exporter.parse(
        scene,
        (result) => {
          const gltfJson = JSON.stringify(result, null, 2);
          resolve({ gltfJson, assetBlobs });
        },
        (error) => {
          reject(new Error(`GLTFExporter failed: ${error}`));
        },
        options,
      );
    });
  }

  private async processExtensions(
    context: any,
    config: ExportConfig,
  ): Promise<{ [key: string]: any }> {
    const extensions: { [key: string]: any } = {};
    const includeExtensions = config.includeExtensions || [];

    for (const extensionName of includeExtensions) {
      const ExtensionClass =
        AVAILABLE_EXTENSIONS[
          extensionName as keyof typeof AVAILABLE_EXTENSIONS
        ];

      if (ExtensionClass) {
        try {
          const extension = new ExtensionClass();
          const extensionData = extension.serialize(
            context,
            this.getExtensionParams(extensionName, config),
          );

          if (extensionData) {
            extensions[extension.name] = extensionData;
          }
        } catch (error) {
          console.warn(`Failed to process extension ${extensionName}:`, error);
        }
      }
    }

    return extensions;
  }

  private injectExtensions(
    gltfJson: string,
    extensions: { [key: string]: any },
  ): string {
    if (Object.keys(extensions).length === 0) {
      return gltfJson;
    }

    const gltf = JSON.parse(gltfJson);

    if (!gltf.extensionsUsed) gltf.extensionsUsed = [];
    if (!gltf.extensions) gltf.extensions = {};

    for (const [extensionName, extensionData] of Object.entries(extensions)) {
      if (!gltf.extensionsUsed.includes(extensionName)) {
        gltf.extensionsUsed.push(extensionName);
      }

      gltf.extensions[extensionName] = extensionData;
    }

    return JSON.stringify(gltf, null, 2);
  }

  private getExtensionParams(extensionName: string, config: ExportConfig): any {
    // Return extension-specific parameters from config
    const params: any = {};

    switch (extensionName) {
      case 'metadata':
        params.editorVersion = '1.0.0';
        params.user = 'Editor User';
        params.tags = [];
        break;
      case 'simulationCache':
        params.simulations = [];
        break;
      case 'modifiers':
        params.modifiers = [];
        break;
      case 'renderSettings':
        params.engine = 'raster';
        params.samples = 256;
        break;
    }

    return params;
  }

  private getExtensionFromMime(mimeType: string): string {
    const mimeToExt: { [key: string]: string } = {
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/webp': 'webp',
      'image/ktx2': 'ktx2',
    };
    return mimeToExt[mimeType] || 'bin';
  }
}
