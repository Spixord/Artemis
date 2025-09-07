import { inject, Injectable } from '@angular/core';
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

  /**
   * Serialize scene into (canonical) JSON snapshot + binary blobs for big things.
   *
   * - Handles exporter shapes where 'geometries'/'images' are at top-level or nested under raw.scene
   * - Extracts data URIs and numerical attribute arrays into Blobs and replaces entries with placeholders
   */
  async serializeSceneForCommit(scene: THREE.Scene): Promise<{
    snapshot: any;
    blobs: { key: string; data: Blob | ArrayBuffer; type: string }[];
  }> {
    // three.js exporter types are not guaranteed; use any and be defensive
    const rawAny: any = (scene as any).toJSON();

    // Support both shapes: exporter sometimes returns top-level geometries/images,
    // other tooling (or saved files) wrap under { scene: { geometries: [...] } }.
    const raw: any = { ...rawAny };

    // If exporter wrapped actual scene under "scene", merge for easier access
    if (rawAny && rawAny.scene && typeof rawAny.scene === 'object') {
      // keep top-level data but ensure we can access geometries/images as raw.geometries/raw.images
      raw.geometries = raw.geometries ?? rawAny.scene.geometries;
      raw.images = raw.images ?? rawAny.scene.images ?? rawAny.images;
      raw.cameras = raw.cameras ?? rawAny.scene.cameras ?? rawAny.cameras;
      raw.object = raw.object ?? rawAny.scene.object ?? rawAny.object;
      // keep the original wrapper too (so we can still persist the same outer shape later)
      raw._wrappedScene = rawAny.scene ? rawAny.scene : undefined;
    }

    const blobs: { key: string; data: Blob | ArrayBuffer; type: string }[] = [];

    // ===== images =====
    const images = Array.isArray(raw.images) ? raw.images : [];
    for (let i = 0; i < images.length; i++) {
      const img = images[i];
      if (!img) continue;

      // common exporter shapes:
      // - { uuid, url } where url can be 'data:...' or http(s) or blob:
      // - { uuid, data: 'data:...base64...' }
      // - { uuid, image: { data: [...] } } (less common)
      // Try several patterns.

      // helper to push blob and replace
      const pushBlob = (
        key: string,
        data: Blob | ArrayBuffer,
        mime = 'application/octet-stream',
      ) => {
        blobs.push({ key, data, type: mime });
      };

      // pattern: data URI string in img.data or img.url
      const dataUri =
        typeof img.data === 'string' && img.data.startsWith('data:')
          ? img.data
          : typeof img.url === 'string' && img.url.startsWith('data:')
            ? img.url
            : null;

      if (dataUri) {
        // split "data:[mime][;base64],<base64data>"
        const parts = dataUri.split(',');
        const meta = parts[0] || '';
        const base64 = parts[1] || '';
        const mime = (meta.split(':')[1] || 'application/octet-stream').split(
          ';',
        )[0];

        const binary = atob(base64);
        const len = binary.length;
        const arr = new Uint8Array(len);
        for (let j = 0; j < len; j++) arr[j] = binary.charCodeAt(j);
        const blob = new Blob([arr.buffer], { type: mime });
        const key = `image-${i}`;
        pushBlob(key, blob, mime);

        // replace the image element with placeholder; keep minimal metadata so snapshot can be resolved later
        if (raw.images && raw.images[i]) {
          raw.images[i] = { __blobPlaceholder: key, mime };
          // keep uuid/name if present to maintain references
          if (img.uuid) raw.images[i].uuid = img.uuid;
          if (img.name) raw.images[i].name = img.name;
        }
        continue;
      }

      // pattern: image data as numeric array (rare)
      if (img.image && img.image.data && Array.isArray(img.image.data)) {
        const arr = new Uint8Array(img.image.data);
        const blob = new Blob([arr.buffer], {
          type: img.mime || 'application/octet-stream',
        });
        const key = `image-${i}`;
        pushBlob(key, blob, img.mime || 'application/octet-stream');
        raw.images[i] = {
          __blobPlaceholder: key,
          mime: img.mime || 'application/octet-stream',
          uuid: img.uuid,
        };
        continue;
      }

      // if url is http(s) or blob: leave as-is (server won't upload)
      // if url is relative or other inline style we can't handle here, leave intact for now.
    }

    // ===== geometries (extract big numeric buffers) =====
    const geoms = Array.isArray(raw.geometries) ? raw.geometries : [];
    for (let i = 0; i < geoms.length; i++) {
      const g = geoms[i];
      if (!g) continue;

      // three.js BufferGeometry exported shape often:
      // { uuid, type: 'BufferGeometry', data: { attributes: { position: { itemSize: 3, array: [...] }, normal: {...} }, index: { array: [...] } } }
      const data = g.data ?? g; // sometimes geometry is already in 'data', sometimes top-level
      const attributes = data.attributes ?? undefined;
      const index = data.index ?? undefined;

      // Collect typed arrays to a single ArrayBuffer (simple concatenation with small header) OR create separate blobs per attribute.
      // Simpler: extract each attribute into its own blob with predictable keys.
      const geomBlobs: { key: string; blob: Blob; mime: string }[] = [];

      if (attributes && typeof attributes === 'object') {
        Object.keys(attributes).forEach((attrName) => {
          const attr = attributes[attrName];
          // attribute array may be exported as { array: [...], itemSize, type: 'Float32Array' } etc.
          const arrData = attr.array ?? (attr.data && attr.data.array) ?? null;
          if (Array.isArray(arrData) && arrData.length > 0) {
            // convert number[] -> Float32Array (if floats) or Uint16/Uint32 if index indicated
            // we will assume Float32 for attributes (position, normal, uv). If attr.type hints otherwise, respect it.
            const typeHint = (attr.type || '').toLowerCase();
            if (typeHint.includes('float') || attrName !== 'index') {
              const floatArr = new Float32Array(arrData.length);
              for (let k = 0; k < arrData.length; k++)
                floatArr[k] = Number(arrData[k]);
              const blob = new Blob([floatArr.buffer], {
                type: 'application/octet-stream',
              });
              const key = `geometry-${i}-${attrName}`;
              geomBlobs.push({ key, blob, mime: 'application/octet-stream' });
              // replace attribute content with placeholder reference (to be resolved by server)
              attr.array = undefined;
              attributes[attrName] = {
                __blobPlaceholder: key,
                itemSize: attr.itemSize,
                type: attr.type ?? 'Float32Array',
              };
            } else {
              // fallback for integer indices (Uint16/Uint32)
              const uintArr = new Uint32Array(arrData.length);
              for (let k = 0; k < arrData.length; k++)
                uintArr[k] = Number(arrData[k]);
              const blob = new Blob([uintArr.buffer], {
                type: 'application/octet-stream',
              });
              const key = `geometry-${i}-${attrName}`;
              geomBlobs.push({ key, blob, mime: 'application/octet-stream' });
              attr.array = undefined;
              attributes[attrName] = {
                __blobPlaceholder: key,
                itemSize: attr.itemSize,
                type: attr.type ?? 'Uint32Array',
              };
            }
          }
        });
      }

      // index array handling (if present)
      if (index && Array.isArray(index.array)) {
        const idxArr = new Uint32Array(index.array.length);
        for (let k = 0; k < index.array.length; k++)
          idxArr[k] = Number(index.array[k]);
        const blob = new Blob([idxArr.buffer], {
          type: 'application/octet-stream',
        });
        const key = `geometry-${i}-index`;
        geomBlobs.push({ key, blob, mime: 'application/octet-stream' });
        // replace index with placeholder
        if (data.index) {
          data.index = { __blobPlaceholder: key, type: 'Uint32Array' };
        } else {
          g.index = { __blobPlaceholder: key, type: 'Uint32Array' };
        }
      }

      // If we extracted any geometry blobs, push them into the return blobs list and replace geometry entry with a placeholder object
      if (geomBlobs.length > 0) {
        geomBlobs.forEach((gb) =>
          blobs.push({ key: gb.key, data: gb.blob, type: gb.mime }),
        );
        // Replace the geometry entry with a small metadata placeholder (keep original uuid/name/type)
        const placeholder: any = {
          __blobPlaceholder: `geometry-${i}`,
          uuid: g.uuid,
          type: g.type || 'BufferGeometry',
          // preserve minimal metadata: we left attributes replaced with placeholders above where possible
          data: {
            attributes: data.attributes ? (data.attributes as any) : undefined,
            index: data.index ? (data.index as any) : undefined,
            metadata: { type: data.type ?? g.type ?? 'BufferGeometry' },
          },
        };
        raw.geometries[i] = placeholder;
      }
    }

    // ===== canonicalize: sort keys and prune typical transient fields =====
    const canon = this.canonicalizeRawThreeJSON(raw);

    return { snapshot: canon, blobs };
  }

  /**
   * Recursively sort object keys (for deterministic snapshot) and drop renderer-only/transient fields.
   */
  private canonicalizeRawThreeJSON(raw: any): any {
    const transientKeys = new Set([
      'matrixWorld',
      'modelViewMatrix',
      '__cached',
      'matrix',
      'matrixAutoUpdate',
      'frustumCulled',
    ]);

    const sortKeys = (obj: any): any => {
      if (obj === null) return null;
      const t = typeof obj;
      if (t === 'number' || t === 'string' || t === 'boolean') return obj;
      if (obj instanceof ArrayBuffer) return null;
      if (obj instanceof Blob) return null;
      if (Array.isArray(obj)) return obj.map((v) => sortKeys(v));
      if (t === 'object') {
        const out: any = {};
        Object.keys(obj)
          .filter((k) => !transientKeys.has(k))
          .sort()
          .forEach((k) => {
            out[k] = sortKeys(obj[k]);
          });
        return out;
      }
      return obj;
    };

    return sortKeys(raw);
  }
}
