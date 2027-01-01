import { Injectable } from '@angular/core';
import { ExportConfig, SceneBundle } from '@interfaces/scene-format';

/**
 * Bundler service - only handles final packaging
 */
@Injectable({
  providedIn: 'root',
})
export class AssetBundlerService {
  /**
   * Create scene bundle
   * Takes actual in-memory blobs from GLTFExtendedExporter
   */
  async createSceneBundle(
    gltfJson: string,
    assetBlobs: Map<string, ArrayBuffer | Blob>,
    config: ExportConfig,
  ): Promise<ArrayBuffer | SceneBundle> {
    if (config.format === 'GLB' && config.embedAssets) {
      return this.createGLB(gltfJson, assetBlobs);
    } else {
      return this.createSceneBundleFormat(gltfJson, assetBlobs, config);
    }
  }

  /**
   * Create GLB binary format
   */
  private async createGLB(
    gltfJson: string,
    assetBlobs: Map<string, ArrayBuffer | Blob>,
  ): Promise<ArrayBuffer> {
    const jsonBuffer = new TextEncoder().encode(gltfJson);
    const jsonByteLength = jsonBuffer.byteLength;
    const jsonPadding = (4 - (jsonByteLength % 4)) % 4;
    const jsonChunkLength = jsonByteLength + jsonPadding;

    // Combine all binary data in deterministic order.
    const binaryBuffers: ArrayBuffer[] = [];
    for (const [, blob] of assetBlobs) {
      const buffer = blob instanceof Blob ? await blob.arrayBuffer() : blob;
      binaryBuffers.push(buffer);
    }

    const binaryByteLength = binaryBuffers.reduce(
      (sum, buf) => sum + buf.byteLength,
      0,
    );
    const binPadding = (4 - (binaryByteLength % 4)) % 4;
    const binChunkLength = binaryByteLength + binPadding;

    // total size: header + JSON chunk header + json chunk + (optional) BIN chunk header + bin chunk
    const totalSize =
      12 + // header
      8 +
      jsonChunkLength + // JSON chunk header + data
      (binaryByteLength > 0 ? 8 + binChunkLength : 0); // BIN chunk header + data (if any)

    const glbBuffer = new ArrayBuffer(totalSize);
    const view = new DataView(glbBuffer);
    const u8 = new Uint8Array(glbBuffer);
    let offset = 0;

    // GLB header
    view.setUint32(offset, 0x46546c67, true); // 'glTF'
    offset += 4;
    view.setUint32(offset, 2, true); // version 2
    offset += 4;
    view.setUint32(offset, totalSize, true);
    offset += 4;

    // JSON chunk header
    view.setUint32(offset, jsonChunkLength, true);
    offset += 4;
    view.setUint32(offset, 0x4e4f534a, true); // 'JSON'
    offset += 4;

    // JSON chunk data
    u8.set(jsonBuffer, offset);
    offset += jsonByteLength;

    // JSON padding must be spaces (0x20)
    if (jsonPadding > 0) {
      u8.fill(0x20, offset, offset + jsonPadding);
      offset += jsonPadding;
    }

    // optionally write BIN chunk
    if (binaryByteLength > 0) {
      view.setUint32(offset, binChunkLength, true);
      offset += 4;
      view.setUint32(offset, 0x004e4942, true); // 'BIN\0'
      offset += 4;

      // write concatenated binary buffers
      for (const buf of binaryBuffers) {
        u8.set(new Uint8Array(buf), offset);
        offset += buf.byteLength;
      }

      // BIN padding may be zeros (0x00) — that's acceptable
      if (binPadding > 0) {
        u8.fill(0x00, offset, offset + binPadding);
        offset += binPadding;
      }
    }

    // Sanity check
    if (offset !== totalSize) {
      console.warn('GLB packing offset mismatch', offset, totalSize);
    }

    return glbBuffer;
  }

  /**
   * Create scene bundle JSON format
   */
  private createSceneBundleFormat(
    gltfJson: string,
    assetBlobs: Map<string, ArrayBuffer | Blob>,
    config: ExportConfig,
  ): SceneBundle {
    const gltf = JSON.parse(gltfJson);

    return {
      gltf,
      version: '1.0.0',
      metadata: {
        createdAt: new Date().toISOString(),
        lastModified: new Date().toISOString(),
        version: '1.0.0',
      },
    };
  }
}
