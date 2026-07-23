import { inject, Injectable } from '@angular/core';
import { SceneSerializerService } from '@services/export/scene-serializer.service';
import { SceneApiService } from './scene-api.service';
import { BlobToUpload, BlobUploadService } from '@services/core/blob-upload.service';
import * as THREE from 'three';

export type SaveResult = {
    working_snapshot_id: string;
    snapshot_id?: string;
    commit_id?: string;
    size_bytes: number;
    is_committed: boolean;
};

@Injectable({
    providedIn: 'any',
})
export class SceneSaveService {
    private readonly serializer = inject(SceneSerializerService);
    private readonly sceneApi = inject(SceneApiService);
    private readonly blobUploadService = inject(BlobUploadService);

    /**
     * Full save flow: serialize → upload blobs → create working snapshot → optionally commit
     */
    async saveScene(opts: {
        scene: THREE.Scene;
        sceneId: string;
        message?: string;
        autoCommit?: boolean;
    }): Promise<SaveResult> {
        const { scene, sceneId, message = 'Working changes', autoCommit = false } = opts;

        console.log(`[SceneSave] Starting save for scene ${sceneId}`);

        // Step 1: Serialize scene (extracts blobs, replaces with placeholders)
        const { snapshot, blobs } = await this.serializer.serializeSceneForCommit(scene);
        console.log(`[SceneSave] Serialized scene with ${blobs.length} blobs`);

        // Step 2: Upload blobs and get SHA → blob_id mapping
        const shaToBlbId = await this.uploadBlobsAndReplace(blobs, snapshot);

        // Step 3: Create working snapshot
        const workingSnapshotResp = await this.sceneApi.createWorkingSnapshot(sceneId, {
            snapshot,
            message,
        });

        console.log(`[SceneSave] Working snapshot created: ${workingSnapshotResp.working_snapshot_id}`);

        // Step 4: Optionally commit
        let commitResp = null;
        if (autoCommit) {
            commitResp = await this.sceneApi.commitWorkingSnapshot(sceneId, {
                working_snapshot_id: workingSnapshotResp.working_snapshot_id,
                message,
            });
            console.log(`[SceneSave] Scene committed: ${commitResp.commit_id}`);
        }

        return {
            working_snapshot_id: workingSnapshotResp.working_snapshot_id,
            snapshot_id: commitResp?.snapshot_id,
            commit_id: commitResp?.commit_id,
            size_bytes: workingSnapshotResp.size_bytes,
            is_committed: autoCommit && !!commitResp,
        };
    }

    /**
     * Helper: Upload blobs and replace placeholders in snapshot with blob references
     */
    private async uploadBlobsAndReplace(
        blobs: { sha: string; data: Blob | ArrayBuffer; type: string }[],
        snapshot: any,
    ): Promise<Map<string, string>> {
        if (blobs.length === 0) {
            return new Map();
        }

        // Convert to upload format
        const blobsToUpload: BlobToUpload[] = blobs.map((b) => ({
            sha: b.sha,
            filename: this.filenameForBlob(b.sha, b.type),
            content_type: b.type,
            size: b.data instanceof Blob ? b.data.size : (b.data as ArrayBuffer).byteLength,
            data: b.data,
        }));

        // Upload all blobs
        const shaToBlbId = await this.blobUploadService.uploadBlobsBatch(blobsToUpload);

        // Replace placeholders with blob references
        for (const [sha, blobId] of shaToBlbId) {
            this.replaceBlobPlaceholders(snapshot, sha, blobId);
        }

        return shaToBlbId;
    }

    private filenameForBlob(sha: string, mimeType: string): string {
        const ext = this.extensionForMime(mimeType);
        return `${sha.slice(0, 8)}.${ext}`;
    }

    private extensionForMime(mime: string): string {
        if (!mime) {
            return 'bin';
        }

        if (mime === 'application/octet-stream') {
            return 'bin';
        }

        const mimeMap: Record<string, string> = {
            'image/png': 'png',
            'image/jpeg': 'jpg',
            'image/jpg': 'jpg',
            'image/gif': 'gif',
            'image/webp': 'webp',
            'application/json': 'json',
        };

        return mimeMap[mime] || mime.split('/').pop() || 'bin';
    }

    /**
     * Replace blob placeholders (SHA hashes) with blob references in snapshot
     */
    private replaceBlobPlaceholders(snapshot: any, sha: string, blobId: string): void {
        const replacer = (obj: any) => {
            if (!obj || typeof obj !== 'object') {
                return;
            }

            for (const k of Object.keys(obj)) {
                const v = obj[k];
                if (v && typeof v === 'object') {
                    if (v.__blobPlaceholder === sha) {
                        obj[k] = { blob: blobId };
                        continue;
                    }
                    replacer(v);
                }
            }
        };

        replacer(snapshot);
    }
}
