import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { firstValueFrom } from 'rxjs';

import { SceneApiService } from '@services/scene-api.service';
import { MeshCreationService } from '@services/mesh-creation.service';

export interface LoadSceneContext {
  scene: THREE.Scene;
  disposeObjectRecursive: (obj: THREE.Object3D) => void;
  render: () => void;
  updateSceneTree: () => void;
}

@Injectable({
  providedIn: 'root',
})
export class SceneLoaderService {
  private readonly sceneApi = inject(SceneApiService);
  private readonly meshCreationService = inject(MeshCreationService);

  async loadScene(
    sceneId: string,
    context: LoadSceneContext,
    loadWorkingSnapshot = true,
  ): Promise<void> {
    const snapshotData = await this.getSnapshotData(
      sceneId,
      loadWorkingSnapshot,
      context.scene,
    );
    const rawData = await this.resolveBlobsInSnapshot(
      snapshotData.data || snapshotData,
    );
    const threeJson = this.normalizeToThreeFormat(rawData);

    if (!threeJson.object || typeof threeJson.object !== 'object') {
      console.error('Invalid snapshot structure for scene', rawData);
      return;
    }

    this.parseAndApplyScene(threeJson, context);
  }

  private async getSnapshotData(
    sceneId: string,
    loadWorkingSnapshot: boolean,
    scene: THREE.Scene,
  ): Promise<any> {
    scene.userData['sceneId'] = sceneId;

    if (loadWorkingSnapshot) {
      try {
        const workingSnapshots = await firstValueFrom(
          this.sceneApi.getWorkingSnapshots(sceneId),
        );
        if (workingSnapshots.length > 0) {
          const latest = workingSnapshots[0];
          scene.userData['currentWorkingSnapshotId'] = latest.id;
          console.log('Loaded latest working snapshot:', latest.id);
          return this.sceneApi.getWorkingSnapshot(sceneId, latest.id);
        }
      } catch (err) {
        console.warn(
          'Failed to load working snapshot, falling back to head commit:',
          err,
        );
      }
    }

    const headResp = await this.sceneApi.getScene(sceneId);
    const headCommit = headResp.head_commit;
    if (!headCommit) {
      console.warn('No head commit found');
      return null;
    }

    scene.userData['headCommitId'] = headCommit;
    console.log('Loaded head commit snapshot:', headCommit);
    return this.sceneApi.getSnapshot(sceneId, headCommit);
  }

  private async resolveBlobsInSnapshot(snapshot: any): Promise<any> {
    const resolved = JSON.parse(JSON.stringify(snapshot));
    const blobs: Array<{ path: string[]; blobId: string; metadata?: any }> = [];

    this.findBlobs(resolved, [], blobs);

    const promises = blobs.map(async ({ path, blobId, metadata }) => {
      try {
        const blobUrl = await this.sceneApi.getBlobUrl(blobId);
        const response = await fetch(blobUrl);
        const arrayBuffer = await response.arrayBuffer();

        if (this.isGeometryPath(path) || path[path.length - 1] === 'index') {
          await this.reconstructGeometryAttribute(
            resolved,
            path,
            arrayBuffer,
            metadata,
          );
        } else {
          await this.reconstructImageData(
            resolved,
            path,
            arrayBuffer,
            response,
          );
        }
      } catch (err) {
        console.error(`Failed to resolve blob ${blobId}:`, err);
      }
    });

    await Promise.all(promises);
    return resolved;
  }

  private findBlobs(
    obj: any,
    path: string[],
    blobs: Array<{ path: string[]; blobId: string; metadata?: any }>,
  ): void {
    if (!obj || typeof obj !== 'object') return;

    for (const [key, value] of Object.entries(obj)) {
      if (value && typeof value === 'object' && (value as any).blob) {
        blobs.push({
          path: [...path, key],
          blobId: (value as any).blob,
          metadata: value,
        });
      } else if (value && typeof value === 'object') {
        this.findBlobs(value, [...path, key], blobs);
      }
    }
  }

  private isGeometryPath(path: string[]): boolean {
    return (
      (path.length >= 2 && path[0] === 'geometries') ||
      (path.length >= 3 && path[1] === 'attributes') ||
      (path.length >= 4 && path[2] === 'attributes') ||
      (path.length >= 3 && path[1] === 'data' && path[2] === 'attributes')
    );
  }

  private async reconstructGeometryAttribute(
    snapshot: any,
    path: string[],
    arrayBuffer: ArrayBuffer,
    metadata: any,
  ): Promise<void> {
    const finalKey = path[path.length - 1];
    let target = snapshot;

    for (let i = 0; i < path.length - 1; i++) {
      if (!target[path[i]]) target[path[i]] = {};
      target = target[path[i]];
    }

    if (finalKey === 'index') {
      const arrayType = metadata?.type || 'Uint16Array';
      const typedArray =
        arrayType === 'Uint32Array'
          ? new Uint32Array(arrayBuffer)
          : new Uint16Array(arrayBuffer);

      target[finalKey] = {
        array: Array.from(typedArray),
        type: arrayType,
      };
      return;
    }

    const arrayType = metadata?.type || 'Float32Array';
    let typedArray: Float32Array | Uint32Array | Uint16Array;

    switch (arrayType) {
      case 'Uint32Array':
        typedArray = new Uint32Array(arrayBuffer);
        break;
      case 'Uint16Array':
        typedArray = new Uint16Array(arrayBuffer);
        break;
      default:
        typedArray = new Float32Array(arrayBuffer);
        break;
    }

    target[finalKey] = {
      itemSize: metadata?.itemSize || 3,
      type: arrayType,
      array: Array.from(typedArray),
      normalized: metadata?.normalized || false,
    };

    if (metadata?.count !== undefined) {
      target[finalKey].count = metadata.count;
    }
  }

  private async reconstructImageData(
    snapshot: any,
    path: string[],
    arrayBuffer: ArrayBuffer,
    response: Response,
  ): Promise<void> {
    const base64 = btoa(String.fromCharCode(...new Uint8Array(arrayBuffer)));
    const mimeType =
      response.headers.get('content-type') || 'application/octet-stream';
    const dataUrl = `data:${mimeType};base64,${base64}`;

    let target = snapshot;
    for (let i = 0; i < path.length - 1; i++) {
      target = target[path[i]];
    }

    const finalKey = path[path.length - 1];
    target[finalKey] = {
      ...target[finalKey],
      url: dataUrl,
    };
  }

  private normalizeToThreeFormat(raw: any): any {
    const makeMetadata = (m?: any) =>
      m || { type: 'Object', version: 4.6, generator: 'Object3D.toJSON' };

    if (raw?.data?.object) {
      return {
        metadata: makeMetadata(raw.data.metadata ?? raw.metadata),
        animations: [],
        object: raw.data.object,
        geometries: raw.data.geometries,
        materials: raw.data.materials,
        textures: raw.data.textures,
        images: raw.data.images,
      };
    }

    if (raw?.object) {
      return {
        metadata: makeMetadata(raw.metadata),
        animations: [],
        object: raw.object,
        geometries: raw.geometries,
        materials: raw.materials,
        textures: raw.textures,
        images: raw.images,
      };
    }

    if (raw?.scene) {
      return {
        metadata: makeMetadata(raw.metadata),
        animations: [],
        object: raw.scene,
        geometries: raw.geometries,
        materials: raw.materials,
        textures: raw.textures,
        images: raw.images,
      };
    }

    return {
      metadata: makeMetadata(raw?.metadata),
      object: raw,
    };
  }

  private parseAndApplyScene(threeJson: any, context: LoadSceneContext): void {
    try {
      const loader = new THREE.ObjectLoader();
      const geometries = loader.parseGeometries(threeJson.geometries);
      const images = loader.parseImages(threeJson.images);
      const textures = loader.parseTextures(threeJson.textures, images);
      const materials = loader.parseMaterials(threeJson.materials, textures);
      const animations = loader.parseAnimations(threeJson.animations);
      const object = loader.parseObject(
        threeJson.object,
        geometries,
        materials,
        animations,
      );

      const jsonStr = JSON.stringify(threeJson, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'scene-raw.json';
      a.click();
      URL.revokeObjectURL(url);

      if (!object) throw new Error('Parsed object is falsy');

      // Clean up existing user assets
      const toRemove = context.scene.children.filter(
        (child) => child.userData?.['isUserAsset'] === true,
      );

      toRemove.forEach((child) => {
        context.disposeObjectRecursive(child);
        context.scene.remove(child);
      });

      // Add new objects
      if (object.type === 'Scene') {
        const childrenToAdd = [...object.children];
        childrenToAdd.forEach((child) => {
          object.remove(child);
          context.scene.add(child);
        });

        if (object.userData) {
          context.scene.userData = {
            ...context.scene.userData,
            ...object.userData,
          };
        }
      } else {
        context.scene.add(object);
      }

      // Apply default materials to objects without materials - single traversal
      this.applyDefaultMaterials(context.scene);

      console.log('Scene loaded successfully:', object);
      context.render();
      context.updateSceneTree();
    } catch (err) {
      console.error('Failed to parse scene snapshot', err, threeJson);
    }
  }

  private applyDefaultMaterials(scene: THREE.Scene): void {
    const objectsNeedingMaterials: { mesh: THREE.Mesh; groupName: string }[] =
      [];

    // Single traversal to find all meshes without materials
    scene.traverse((child) => {
      if (
        child instanceof THREE.Mesh &&
        child.userData?.['isUserAsset'] === true
      ) {
        const hasMaterial =
          child.material && !this.isBasicViewportMaterial(child.material);

        if (!hasMaterial) {
          // Find the group name for this mesh (walk up the tree)
          let groupName = 'DefaultMaterial';
          let parent = child.parent;

          while (parent && parent !== scene) {
            if (parent.name && parent.userData?.['isUserAsset'] === true) {
              groupName = parent.name;
              break;
            }
            parent = parent.parent;
          }

          objectsNeedingMaterials.push({ mesh: child, groupName });
        }
      }
    });

    // Group by material name to minimize material creation
    const materialGroups = new Map<string, THREE.Mesh[]>();

    objectsNeedingMaterials.forEach(({ mesh, groupName }) => {
      if (!materialGroups.has(groupName)) {
        materialGroups.set(groupName, []);
      }
      materialGroups.get(groupName)!.push(mesh);
    });

    // Apply materials efficiently by group
    materialGroups.forEach((meshes, groupName) => {
      // Create a temporary group for material application
      const tempGroup = new THREE.Group();
      meshes.forEach((mesh) => tempGroup.add(mesh));

      this.meshCreationService.applyGroupMaterial(tempGroup, groupName);

      // Remove from temp group (they stay in original scene positions)
      while (tempGroup.children.length > 0) {
        tempGroup.remove(tempGroup.children[0]);
      }
    });
  }

  private isBasicViewportMaterial(
    material: THREE.Material | THREE.Material[],
  ): boolean {
    if (Array.isArray(material)) {
      return material.some((mat) => mat.userData?.['__viewport'] === true);
    }
    return material.userData?.['__viewport'] === true;
  }
}
