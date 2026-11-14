import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { firstValueFrom } from 'rxjs';

import { SceneApiService } from '@services/scene/scene-api.service';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { PersistedSceneDocument } from '@core/domains/node-graph/types/node-graph.types';
import { WasmSelectionApiService } from '@services/core/wasm/api/wasm-selection-api.service';
import { StepSourceService } from '@app/plugins/cad/services/step-source.service';
import { WasmLoaderService } from '@services/core/wasm/wasm-loader.service';
import { SceneLoadStateService } from '@services/scene/scene-load-state.service';

export type LoadSceneContext = {
    scene: THREE.Scene;
    disposeObjectRecursive: (obj: THREE.Object3D) => void;
    render: () => void;
};

@Injectable({
    providedIn: 'root',
})
export class SceneLoaderService {
    private readonly sceneApiService = inject(SceneApiService);
    private readonly graphCoreService = inject(GraphCoreService);
    private readonly wasmSelectionApiService = inject(WasmSelectionApiService);
    private readonly stepSourceService = inject(StepSourceService);
    private readonly wasmLoaderService = inject(WasmLoaderService);
    private readonly sceneLoadStateService = inject(SceneLoadStateService);

    async loadScene(sceneId: string, context: LoadSceneContext, loadWorkingSnapshot = true): Promise<void> {
        this.sceneLoadStateService.step('Initializing engine', 25);
        await this.wasmLoaderService.whenInitialized();

        this.sceneLoadStateService.step('Loading scene', 40);
        const snapshot = await this.getSnapshotData(sceneId, loadWorkingSnapshot, context.scene);

        if (!this.isPersistedSceneDocument(snapshot)) {
            console.error('[SceneLoader] Invalid snapshot document', snapshot);
            return;
        }

        await this.graphCoreService.ensureSchemaLoaded();

        this.graphCoreService.importGraphDocument(snapshot);

        await this.hydrateSelectionData(snapshot);

        this.sceneLoadStateService.step('Importing CAD files', 60);
        await this.stepSourceService.restore();

        context.scene.userData['sceneId'] = sceneId;
    }

    private async getSnapshotData(sceneId: string, loadWorkingSnapshot: boolean, scene: THREE.Scene): Promise<any> {
        scene.userData['sceneId'] = sceneId;

        if (loadWorkingSnapshot) {
            try {
                const workingSnapshots = await firstValueFrom(this.sceneApiService.getWorkingSnapshots(sceneId));

                if (workingSnapshots && workingSnapshots.length > 0) {
                    const latest = workingSnapshots[0];
                    scene.userData['currentWorkingSnapshotId'] = latest.id;
                    scene.userData['currentWorkingSnapshotContentId'] = latest.content_id;

                    const snapshotData = await this.sceneApiService.getWorkingSnapshot(sceneId, latest.id);
                    return snapshotData.data ?? snapshotData;
                }
            } catch (err) {
                console.warn('[SceneLoader] Working snapshot load failed, falling back to head commit', err);
            }
        }

        const headResp = await this.sceneApiService.getScene(sceneId);
        const headCommit = headResp.head_commit;

        if (!headCommit) {
            return null;
        }

        scene.userData['headCommitId'] = headCommit;

        const snapshotData = await this.sceneApiService.getSnapshot(sceneId, headCommit);
        return snapshotData.data ?? snapshotData;
    }

    private isPersistedSceneDocument(value: any): value is PersistedSceneDocument {
        if (!value || typeof value !== 'object') {
            return false;
        }
        if (value.schema_version !== 1) {
            return false;
        }
        if (typeof value.scene_uuid !== 'string') {
            return false;
        }
        if (!Array.isArray(value.objects)) {
            return false;
        }
        return Array.isArray(value.graphs);
    }

    private async hydrateSelectionData(document: PersistedSceneDocument): Promise<void> {
        for (const graph of document.graphs) {
            for (const persistedNode of graph.nodes) {
                const selectionRef = persistedNode.dataRefs?.['selection'];

                if (!selectionRef) {
                    continue;
                }

                const runtimeNodeId = this.graphCoreService.getNodeIdByUuid(persistedNode.uuid);

                if (runtimeNodeId === null) {
                    console.warn('[SceneLoader] Selection node UUID has no runtime node ID', persistedNode.uuid);
                    continue;
                }

                if (selectionRef.contentType !== 'application/vnd.artemis.selection+u32le') {
                    throw new Error(`Unsupported selection content type: ${selectionRef.contentType}`);
                }

                const version = Number(selectionRef.metadata?.['version'] ?? 0);

                if (version !== 1) {
                    throw new Error(`Unsupported selection data version: ${version}`);
                }

                if (selectionRef.metadata?.['encoding'] !== 'u32le') {
                    throw new Error(`Unsupported selection encoding for ${persistedNode.uuid}`);
                }

                const elementType = Number(selectionRef.metadata?.['elementType']);

                if (!Number.isInteger(elementType)) {
                    throw new Error(`Invalid selection element type for ${persistedNode.uuid}`);
                }

                const expectedCount = Number(selectionRef.metadata?.['count'] ?? 0);

                const bytes = await this.sceneApiService.downloadBinaryBlob(selectionRef.blobId);

                if (bytes.byteLength !== selectionRef.size) {
                    throw new Error(`Selection blob size mismatch for ${persistedNode.uuid}`);
                }

                const indices = this.decodeU32LE(bytes);

                if (indices.length !== expectedCount) {
                    throw new Error(`Selection count mismatch for ${persistedNode.uuid}`);
                }

                this.wasmSelectionApiService.setNodeSelectionData(runtimeNodeId, elementType, indices);
            }
        }
    }

    private decodeU32LE(bytes: Uint8Array): Uint32Array {
        if (bytes.byteLength % 4 !== 0) {
            throw new Error(`Invalid u32 selection data length: ${bytes.byteLength}`);
        }

        const result = new Uint32Array(bytes.byteLength / 4);
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

        for (let i = 0; i < result.length; i++) {
            result[i] = view.getUint32(i * 4, true);
        }

        return result;
    }
}
