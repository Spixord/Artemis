import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { AssetDependencyService } from './asset-dependency.service';
import { computeSceneStatistics } from '@features/extensions/scene-utils';
import { SerializationContext } from '@features/extensions/base-extension';

interface BlobData {
  sha: string;
  data: Blob | ArrayBuffer;
  type: string;
}

interface ProcessedAssets {
  objects: THREE.Object3D[];
  materials: THREE.Material[];
  textures: THREE.Texture[];
  geometries: THREE.BufferGeometry[];
  allowedUuids: {
    objects: Set<string>;
    materials: Set<string>;
    textures: Set<string>;
    geometries: Set<string>;
    images: Set<string>;
  };
  filteredMaterialUuids: Set<string>;
}

interface GeometryBlobMetadata {
  itemSize: number;
  normalized?: boolean;
  type: string;
  count: number;
}

@Injectable({
  providedIn: 'root',
})
export class SceneSerializerService {
  private readonly assetDependency = inject(AssetDependencyService);
  private worker: Worker | null = null;
  private readonly CHUNK_SIZE = 1024 * 1024;

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    this.worker = new Worker(
      new URL('../../../workers/scene-hash.worker', import.meta.url),
      { type: 'module' },
    );
    return this.worker;
  }

  createSerializationContext(scene: THREE.Scene): SerializationContext {
    const assets = this.assetDependency.extractAssets(scene);
    const nodeIndexMap = new Map<string, number>();
    const materialIndexMap = new Map<string, number>();
    const textureIndexMap = new Map<string, number>();

    assets.objects.forEach((obj, index) => nodeIndexMap.set(obj.uuid, index));
    assets.materials.forEach((mat, index) =>
      materialIndexMap.set(mat.uuid, index),
    );
    assets.textures.forEach((tex, index) =>
      textureIndexMap.set(tex.uuid, index),
    );

    return {
      scene,
      objects: assets.objects,
      materials: assets.materials,
      textures: assets.textures,
      geometries: assets.geometries,
      nodeIndexMap,
      materialIndexMap,
      textureIndexMap,
    };
  }

  collectMaterials(context: SerializationContext): THREE.Material[] {
    return context.materials;
  }

  collectTextures(context: SerializationContext): THREE.Texture[] {
    return context.textures;
  }

  estimateSize(context: SerializationContext): number {
    const stats = computeSceneStatistics(context.scene);
    let size = 0;
    size += stats.totalVertices * 12;
    size += context.textures.reduce((sum, tex) => {
      const img = (tex as any).image;
      if (img?.width && img?.height) {
        return sum + img.width * img.height * 4;
      }
      return sum + 1024 * 1024 * 4;
    }, 0);
    size += context.materials.length * 1024;
    return size;
  }

  private processAssets(scene: THREE.Scene): ProcessedAssets {
    const assets = this.assetDependency.extractAssets(scene);

    const allowedUuids = {
      objects: new Set(assets.objects.map((o) => o.uuid)),
      materials: new Set(assets.materials.map((m) => (m as any).uuid)),
      geometries: new Set(assets.geometries.map((g) => (g as any).uuid)),
      textures: new Set(assets.textures.map((t) => (t as any).uuid)),
      images: new Set<string>(),
    };

    for (const tex of assets.textures) {
      const img: any = (tex as any).image;
      if (img?.uuid) allowedUuids.images.add(img.uuid);
    }

    return {
      objects: assets.objects,
      materials: assets.materials,
      textures: assets.textures,
      geometries: assets.geometries,
      allowedUuids,
      filteredMaterialUuids: assets.filteredMaterialUuids,
    };
  }

  private pruneNodes(
    rootNode: any,
    allowedSet: Set<string>,
    filteredMaterialUuids: Set<string>,
  ): any | null {
    if (!rootNode) return null;

    const nodesStack: any[] = [rootNode];
    const outStack: any[] = [];

    while (nodesStack.length > 0) {
      const node = nodesStack.pop()!;
      outStack.push(node);
      if (Array.isArray(node.children)) {
        for (let i = 0; i < node.children.length; i++) {
          nodesStack.push(node.children[i]);
        }
      }
    }

    const prunedMap = new Map<any, any>();
    while (outStack.length > 0) {
      const node = outStack.pop()!;
      const uuid = node?.uuid;
      let include = false;

      if (uuid && allowedSet.has(uuid)) include = true;

      const newNode: any = {};
      for (const k of Object.keys(node)) {
        if (k === 'children') continue;

        // Handle material reference cleanup
        if (k === 'material') {
          const materialValue = node[k];

          if (
            typeof materialValue === 'string' &&
            filteredMaterialUuids.has(materialValue)
          ) {
            continue;
          }

          // Array of material references
          if (Array.isArray(materialValue)) {
            const validMaterials = materialValue.filter(
              (matUuid) =>
                typeof matUuid === 'string' &&
                !filteredMaterialUuids.has(matUuid),
            );

            if (validMaterials.length > 0) {
              newNode[k] =
                validMaterials.length === 1
                  ? validMaterials[0]
                  : validMaterials;
            }
            continue;
          }
        }

        newNode[k] = node[k];
      }

      if (Array.isArray(node.children)) {
        const keptChildren: any[] = [];
        for (const child of node.children) {
          const p = prunedMap.get(child) ?? null;
          if (p) {
            keptChildren.push(p);
            include = true;
          }
        }
        if (keptChildren.length) newNode.children = keptChildren;
      }

      if (!include && node === rootNode) {
        const minimal = { ...newNode };
        minimal.children = [];
        prunedMap.set(node, minimal);
      } else if (include) {
        prunedMap.set(node, newNode);
      } else {
        prunedMap.set(node, null);
      }
    }

    return prunedMap.get(rootNode) ?? null;
  }

  // Hash content and return blob with SHA-based key
  private async hashAndCreateBlob(
    buffer: ArrayBuffer,
    mime: string,
    worker: Worker,
  ): Promise<{ sha: string; blob: BlobData }> {
    return new Promise((resolve, reject) => {
      const id = Math.random().toString(36);

      const handler = (e: MessageEvent) => {
        if (e.data?.type === 'result') {
          const result = e.data.results.find((r: any) => r.id === id);
          if (result) {
            worker.removeEventListener('message', handler);
            const finalMime =
              mime === 'application/octet-stream' || !mime.includes('/')
                ? 'application/octet-stream'
                : mime;

            const blob: BlobData = {
              sha: result.sha,
              data: new Blob([buffer], { type: finalMime }),
              type: finalMime,
            };
            resolve({ sha: result.sha, blob });
          }
        } else if (e.data?.type === 'error') {
          worker.removeEventListener('message', handler);
          reject(new Error(e.data.error));
        }
      };

      worker.addEventListener('message', handler);
      worker.postMessage({
        type: 'hash',
        items: [{ id, buffer, mime }],
      });
    });
  }

  // Extract blobs with content-addressed keys
  private async extractBlobs(raw: any): Promise<BlobData[]> {
    const blobs: BlobData[] = [];
    const worker = this.ensureWorker();

    // Process images
    if (Array.isArray(raw.images)) {
      for (let i = 0; i < raw.images.length; i++) {
        const img = raw.images[i];
        if (!img) continue;

        let binaryData: ArrayBuffer | null = null;
        let mime = 'application/octet-stream';

        if (typeof img.data === 'string' && img.data.startsWith('data:')) {
          const [meta, base64] = img.data.split(',');
          mime = (meta.split(':')[1] || 'application/octet-stream').split(
            ';',
          )[0];
          const binary = atob(base64);
          const buffer = new ArrayBuffer(binary.length);
          const view = new Uint8Array(buffer);
          for (let j = 0; j < binary.length; j++) {
            view[j] = binary.charCodeAt(j);
          }
          binaryData = buffer;
        } else if (typeof img.url === 'string' && img.url.startsWith('data:')) {
          const [meta, base64] = img.url.split(',');
          mime = (meta.split(':')[1] || 'application/octet-stream').split(
            ';',
          )[0];
          const binary = atob(base64);
          const buffer = new ArrayBuffer(binary.length);
          const view = new Uint8Array(buffer);
          for (let j = 0; j < binary.length; j++) {
            view[j] = binary.charCodeAt(j);
          }
          binaryData = buffer;
        } else if (img.image?.data && Array.isArray(img.image.data)) {
          const buffer = new ArrayBuffer(img.image.data.length);
          const view = new Uint8Array(buffer);
          for (let j = 0; j < img.image.data.length; j++) {
            view[j] = img.image.data[j];
          }
          binaryData = buffer;
          mime = img.mime || 'application/octet-stream';
        }

        if (binaryData) {
          const { sha, blob } = await this.hashAndCreateBlob(
            binaryData,
            mime,
            worker,
          );
          blobs.push(blob);
          raw.images[i] = {
            __blobPlaceholder: sha,
            mime,
            uuid: img.uuid,
            name: img.name,
          };
        }
      }
    }

    // Process geometries with proper metadata preservation
    if (Array.isArray(raw.geometries)) {
      for (let i = 0; i < raw.geometries.length; i++) {
        const g = raw.geometries[i];
        if (!g) continue;

        const data = g.data ?? g;
        const attributes = data.attributes;
        const index = data.index;
        const geomBlobs: BlobData[] = [];

        if (index?.array && Array.isArray(index.array)) {
          // Determine correct array type based on the maximum value in the index array
          const maxIndex = Math.max(...index.array);
          const useUint16 = maxIndex <= 65535;
          const arrayType = useUint16 ? 'Uint16Array' : 'Uint32Array';

          const typedIndexArray = useUint16
            ? new Uint16Array(index.array)
            : new Uint32Array(index.array);
          const buffer = typedIndexArray.buffer.slice();

          const { sha, blob } = await this.hashAndCreateBlob(
            buffer,
            'application/octet-stream',
            worker,
          );
          geomBlobs.push(blob);

          // Store with proper metadata
          data.index = {
            __blobPlaceholder: sha,
            type: arrayType,
            count: index.array.length,
          };
        }

        // Process other attributes
        if (attributes && typeof attributes === 'object') {
          for (const attrName of Object.keys(attributes)) {
            const attr = attributes[attrName];
            const arrData = attr.array ?? attr.data?.array;

            if (!Array.isArray(arrData) || arrData.length === 0) continue;

            let buffer: ArrayBuffer;
            let arrayType: string;

            // Determine appropriate typed array based on attribute type
            if (attr.type === 'Uint32Array') {
              const typedArray = new Uint32Array(arrData);
              buffer = typedArray.buffer.slice();
              arrayType = 'Uint32Array';
            } else if (attr.type === 'Uint16Array') {
              const typedArray = new Uint16Array(arrData);
              buffer = typedArray.buffer.slice();
              arrayType = 'Uint16Array';
            } else {
              // Default to Float32Array for positions, normals, uvs
              const typedArray = new Float32Array(arrData);
              buffer = typedArray.buffer.slice();
              arrayType = 'Float32Array';
            }

            const { sha, blob } = await this.hashAndCreateBlob(
              buffer,
              'application/octet-stream',
              worker,
            );
            geomBlobs.push(blob);

            // Preserve all essential attribute metadata
            attributes[attrName] = {
              __blobPlaceholder: sha,
              itemSize: attr.itemSize,
              type: arrayType,
              normalized: attr.normalized || false,
              count: Math.floor(arrData.length / attr.itemSize),
            } as GeometryBlobMetadata;
          }
        }

        if (geomBlobs.length > 0) {
          blobs.push(...geomBlobs);
        }
      }
    }

    return blobs;
  }

  private canonicalizeWithWorker(raw: any, timeoutMs = 30000): Promise<any> {
    const worker = this.ensureWorker();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('Canonicalization timeout'));
      }, timeoutMs);

      const handler = (e: MessageEvent) => {
        const data = e.data;
        if (data?.type === 'canonical') {
          clearTimeout(timer);
          worker.removeEventListener('message', handler);
          resolve(data.result);
        } else if (data?.type === 'error') {
          clearTimeout(timer);
          worker.removeEventListener('message', handler);
          reject(new Error(data.error));
        }
      };

      worker.addEventListener('message', handler);
      worker.postMessage({ type: 'canonicalize', data: raw });
    });
  }

  async serializeSceneForCommit(scene: THREE.Scene): Promise<{
    snapshot: any;
    blobs: BlobData[];
  }> {
    const processedAssets = this.processAssets(scene);
    const rawAny: any = scene.toJSON?.() ?? {};
    const raw: any = { ...rawAny };

    // Node pruning with material reference cleanup
    const sceneNode =
      raw.scene?.object ?? raw.object ?? rawAny.scene?.object ?? rawAny.object;

    if (scene.userData['isRealBg'] === false) {
      delete sceneNode.background;
      delete sceneNode.backgroundRotation;
      delete sceneNode.environmentRotation;

      const pruned = this.pruneNodes(
        sceneNode,
        processedAssets.allowedUuids.objects,
        processedAssets.filteredMaterialUuids,
      );
      raw.object = pruned;
      if (raw.scene && typeof raw.scene === 'object') {
        raw.scene.object = pruned;
      }
    }

    // Array filtering using pre-built sets
    const filterByUuidSet = (
      arr: any[] | undefined,
      allowedSet: Set<string>,
    ) =>
      Array.isArray(arr)
        ? arr.filter((item) => item?.uuid && allowedSet.has(item.uuid))
        : [];

    raw.geometries = filterByUuidSet(
      raw.geometries ?? raw.scene?.geometries ?? [],
      processedAssets.allowedUuids.geometries,
    );
    raw.materials = filterByUuidSet(
      raw.materials ?? raw.scene?.materials ?? [],
      processedAssets.allowedUuids.materials,
    );
    raw.textures = filterByUuidSet(
      raw.textures ?? raw.scene?.textures ?? [],
      processedAssets.allowedUuids.textures,
    );
    raw.images = filterByUuidSet(
      raw.images ?? raw.scene?.images ?? [],
      processedAssets.allowedUuids.images,
    );

    const hasBinary =
      raw.geometries?.length > 0 ||
      raw.images?.length > 0 ||
      (raw.textures?.length > 0 && raw.images?.length > 0);

    if (!hasBinary) {
      const canonicalSnapshot = await this.canonicalizeWithWorker(raw);
      return { snapshot: canonicalSnapshot, blobs: [] };
    }

    // Extract blobs with content-addressed keys
    const blobs = await this.extractBlobs(raw);

    const snapshot = await this.canonicalizeWithWorker(raw);

    return { snapshot, blobs };
  }
}
