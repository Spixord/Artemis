import { inject, Injectable } from '@angular/core';
import * as THREE from 'three';
import { firstValueFrom } from 'rxjs';

import { SceneApiService } from '@services/scene/scene-api.service';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { PersistedSceneDocument } from '@core/domains/node-graph/types/node-graph.types';
import { TapeExecutorService } from '@core/domains/node-graph/services/tape-executor.service';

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
    private readonly graphCoreService = inject(GraphCoreService);
    private readonly tapeExecutorService = inject(TapeExecutorService);

    async loadScene(sceneId: string, context: LoadSceneContext, loadWorkingSnapshot = true): Promise<void> {
        const snapshot = await this.getSnapshotData(sceneId, loadWorkingSnapshot, context.scene);

        if (!this.isPersistedSceneDocument(snapshot)) {
            console.error('[SceneLoader] Invalid snapshot document', snapshot);
            return;
        }

        await this.graphCoreService.ensureSchemaLoaded();
        this.graphCoreService.importGraphDocument(snapshot);

        context.scene.userData['sceneId'] = sceneId;

        this.tapeExecutorService.invalidate();
        await this.tapeExecutorService.execute('topology');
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
        if (!Array.isArray(value.graphs)) {
            return false;
        }

        return true;
    }
}
