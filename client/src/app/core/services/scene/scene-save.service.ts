import {inject, Injectable} from '@angular/core';
import {SceneSerializerService} from '@services/export/scene-serializer.service';
import {SceneApiService} from './scene-api.service';

export type SaveResult = {
    working_snapshot_id: string;
    snapshot_id?: string;
    commit_id?: string;
    size_bytes: number;
};

@Injectable({
    providedIn: 'any',
})
export class SceneSaveService {
    private readonly sceneSerializerService = inject(SceneSerializerService);
    private readonly sceneApiService = inject(SceneApiService);

    async saveScene(
        sceneId: string,
        message?: string,
        autoCommit?: boolean,
        baseCommit?: string | null,
    ): Promise<SaveResult> {
        const { document } = await this.sceneSerializerService.serializeScene(sceneId);

        const workingSnapshotResp = await this.sceneApiService.createWorkingSnapshot(sceneId, {
            snapshot: document,
            message,
        });

        let commitResp = null;
        if (autoCommit) {
            commitResp = await this.sceneApiService.commitWorkingSnapshot(sceneId, {
                working_snapshot_id: workingSnapshotResp.working_snapshot_id,
                message,
            });
        }

        return {
            working_snapshot_id: workingSnapshotResp.working_snapshot_id,
            snapshot_id: commitResp?.snapshot_id,
            commit_id: commitResp?.commit_id,
            size_bytes: workingSnapshotResp.size_bytes,
        };
    }
}
