import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { firstValueFrom } from 'rxjs';

import { SceneApiService } from '@services/scene/scene-api.service';

export type LoadSceneContext = {
    scene: THREE.Scene;
    disposeObjectRecursive: (obj: THREE.Object3D) => void;
    render: () => void;
    updateSceneTree: () => void;
};

@Injectable({
    providedIn: 'root',
})
export class SceneLoaderService {
    private readonly sceneApiService = inject(SceneApiService);

    async loadScene(sceneId: string, context: LoadSceneContext, loadWorkingSnapshot = true): Promise<void> {
        const snapshotData = await this.getSnapshotData(sceneId, loadWorkingSnapshot, context.scene);
        const rawData = await this.resolveBlobsInSnapshot(snapshotData.data || snapshotData);
        const threeJson = this.normalizeToThreeFormat(rawData);

        if (!threeJson.object || typeof threeJson.object !== 'object') {
            console.error('Invalid snapshot structure for scene', rawData);
            return;
        }

        await this.parseAndApplyScene(threeJson, context);
    }

    // ========== FIXED: getSnapshotData ==========
    private async getSnapshotData(sceneId: string, loadWorkingSnapshot: boolean, scene: THREE.Scene): Promise<any> {
        scene.userData['sceneId'] = sceneId;

        // PRIORITY 1: Load latest working snapshot (draft) if available
        if (loadWorkingSnapshot) {
            try {
                console.log('[SceneLoader] Checking for working snapshots...');
                const workingSnapshots = await firstValueFrom(this.sceneApiService.getWorkingSnapshots(sceneId));

                if (workingSnapshots && workingSnapshots.length > 0) {
                    // Get the LATEST working snapshot (most recent)
                    const latest = workingSnapshots[0]; // Already ordered by -created_at
                    scene.userData['currentWorkingSnapshotId'] = latest.id;
                    scene.userData['currentWorkingSnapshotContentId'] = latest.content_id;

                    console.log(`[SceneLoader] ✓ Found ${workingSnapshots.length} working snapshot(s)`);
                    console.log(`[SceneLoader] Loading latest working snapshot: ${latest.id}`);
                    console.log(`[SceneLoader] Content ID (SHA): ${latest.content_id}`);
                    console.log(`[SceneLoader] Created: ${latest.created_at}`);
                    console.log(`[SceneLoader] Stored as: ${latest.stored_as}`);

                    // Fetch and return the full working snapshot data
                    const snapshotData = await this.sceneApiService.getWorkingSnapshot(sceneId, latest.id);
                    return snapshotData.data || snapshotData;
                } else {
                    console.log('[SceneLoader] No working snapshots found');
                }
            } catch (err) {
                console.warn('[SceneLoader] Failed to load working snapshots, will fall back to head commit:', err);
            }
        }

        // PRIORITY 2: Fall back to head commit snapshot
        console.log('[SceneLoader] Falling back to head commit snapshot...');
        const headResp = await this.sceneApiService.getScene(sceneId);
        const headCommit = headResp.head_commit;

        if (!headCommit) {
            console.warn('[SceneLoader] No head commit found - scene is empty');
            return null;
        }

        scene.userData['headCommitId'] = headCommit;
        console.log(`[SceneLoader] Loading head commit snapshot: ${headCommit}`);

        const snapshotData = await this.sceneApiService.getSnapshot(sceneId, headCommit);
        return snapshotData.data || snapshotData;
    }

    private async resolveBlobsInSnapshot(snapshot: any): Promise<any> {
        const resolved = JSON.parse(JSON.stringify(snapshot));
        const blobs: { path: string[]; blobId: string; metadata?: any }[] = [];

        this.findBlobs(resolved, [], blobs);

        const promises = blobs.map(async ({ path, blobId, metadata }) => {
            try {
                const blobUrl = await this.sceneApiService.getBlobUrl(blobId);
                const response = await fetch(blobUrl);
                const arrayBuffer = await response.arrayBuffer();

                if (this.isGeometryPath(path) || path[path.length - 1] === 'index') {
                    await this.reconstructGeometryAttribute(resolved, path, arrayBuffer, metadata);
                } else {
                    await this.reconstructImageData(resolved, path, arrayBuffer, response);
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
        blobs: {
            path: string[];
            blobId: string;
            metadata?: any;
        }[],
    ): void {
        if (!obj || typeof obj !== 'object') {
            return;
        }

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
            if (!target[path[i]]) {
                target[path[i]] = {};
            }
            target = target[path[i]];
        }

        if (finalKey === 'index') {
            const arrayType = metadata?.type || 'Uint16Array';
            const typedArray =
                arrayType === 'Uint32Array' ? new Uint32Array(arrayBuffer) : new Uint16Array(arrayBuffer);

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
        const mimeType = response.headers.get('content-type') || 'application/octet-stream';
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
        const makeMetadata = (m?: any) => m || { type: 'Object', version: 4.6, generator: 'Object3D.toJSON' };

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

    private async parseAndApplyScene(threeJson: any, context: LoadSceneContext): Promise<void> {
        try {
            const loader = new THREE.ObjectLoader();
            const geometries = loader.parseGeometries(threeJson.geometries);
            const images = loader.parseImages(threeJson.images);
            const textures = loader.parseTextures(threeJson.textures, images);
            const materials = loader.parseMaterials(threeJson.materials, textures);
            const animations = loader.parseAnimations(threeJson.animations);
            const object = loader.parseObject(threeJson.object, geometries, materials, animations);

            if (!object) {
                throw new Error('Parsed object is falsy');
            }

            // Clean up existing user assets
            const toRemove = context.scene.children.filter((child) => child.userData?.['isUserAsset'] === true);
            toRemove.forEach((child) => {
                context.disposeObjectRecursive(child);
                context.scene.remove(child);
            });

            const addedObjects: THREE.Object3D[] = [];

            // Add new objects
            if (object.type === 'Scene') {
                const childrenToAdd = [...object.children];
                childrenToAdd.forEach((child) => {
                    object.remove(child);
                    context.scene.add(child);
                    addedObjects.push(child);
                });

                if (object.userData) {
                    context.scene.userData = {
                        ...context.scene.userData,
                        ...object.userData,
                    };
                }
            } else {
                context.scene.add(object);
                addedObjects.push(object);
            }

            // Collect geometry UUIDs from the JSON that reference a geometry but do not have a 'material' key.
            const geometryUuidsMissingMaterial = new Set<string>();

            function collectGeometriesMissingMaterial(node: any) {
                if (!node || typeof node !== 'object') {
                    return;
                }
                if (node.geometry && !('material' in node)) {
                    geometryUuidsMissingMaterial.add(node.geometry);
                }
                if (Array.isArray(node.children)) {
                    for (const c of node.children) {
                        collectGeometriesMissingMaterial(c);
                    }
                }
            }

            collectGeometriesMissingMaterial(threeJson.object);

            const snapshotHasMaterials = Array.isArray(threeJson.materials) && threeJson.materials.length > 0;
            const treatAllAsMissing = !snapshotHasMaterials;

            const meshesNeedingMaterial: THREE.Mesh[] = [];

            for (const root of addedObjects) {
                root.traverse((child: any) => {
                    if (!(child instanceof THREE.Mesh)) {
                        return;
                    }

                    child.userData['isUserAsset'] = true;
                    child.castShadow = true;
                    child.receiveShadow = true;

                    const geomUuid = child.geometry?.uuid;
                    const needsByJson = geomUuid ? geometryUuidsMissingMaterial.has(geomUuid) : false;
                    const needsMaterial = treatAllAsMissing || needsByJson;

                    if (needsMaterial) {
                        // Dispose any placeholder material ObjectLoader attached.
                        if (child.material) {
                            try {
                                if (Array.isArray(child.material)) {
                                    child.material.forEach((m: any) => m?.dispose?.());
                                } else {
                                    (child.material as any)?.dispose?.();
                                }
                            } catch (e) {
                                // ignore disposal errors for exotic materials
                            }
                            child.material = undefined as any;
                        }
                        meshesNeedingMaterial.push(child);
                        return;
                    }

                    // Preserve existing material. Mark for viewport and force update.
                    try {
                        (child.material as any).userData = (child.material as any).userData || {};
                        (child.material as any).userData['__viewport'] = true;
                    } catch (e) {}
                    if (child.material) {
                        child.material.needsUpdate = true;
                    }
                });
            }

            context.render();
            context.updateSceneTree();
        } catch (err) {
            console.error('Failed to parse scene snapshot', err, threeJson);
        }
    }
}
