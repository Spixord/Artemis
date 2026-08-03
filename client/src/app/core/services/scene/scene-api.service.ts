import {Injectable} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {firstValueFrom, Observable} from 'rxjs';

export type CreateSceneResp = {
    scene_id: string;
    head_commit?: string | null;
};

export type SceneHead = {
    scene_id: string;
    head_commit?: string | null;
    name?: string;
    created_at?: string;
    updated_at?: string;
};

export type CommitResp = {
    id: string;
    snapshot_id?: string | null;
    parent?: string | null;
    author_id?: string | null;
    message?: string | null;
    created_at?: string;
    scene_id?: string;
};

export type BlobCheckItem = {
    sha: string;
    size: number;
    content_type: string;
    filename: string;
};

export type BlobPresignItem = {
    sha: string;
    filename: string;
    content_type: string;
    size: number;
};

export type BlobCompleteItem = {
    blob_id: string;
    size: number;
    content_type: string;
};

@Injectable({ providedIn: 'any' })
export class SceneApiService {
    private base = '/api/editor/';

    constructor(private http: HttpClient) {}

    createScene(payload: { name?: string }) {
        return firstValueFrom(this.http.post<CreateSceneResp>(`${this.base}scenes/create/`, payload));
    }

    renameScene(sceneId: string, name: string) {
        return firstValueFrom(this.http.patch<SceneHead>(`${this.base}scenes/${sceneId}/`, { name }));
    }

    deleteScene(sceneId: string) {
        return firstValueFrom(this.http.delete<void>(`${this.base}scenes/${sceneId}/`));
    }

    bulkDeleteScenes(sceneIds: string[]) {
        return firstValueFrom(
            this.http.post<{ deleted_count: number }>(`${this.base}scenes/bulk-delete/`, {
                scene_ids: sceneIds,
            }),
        );
    }

    checkBlobs(items: BlobCheckItem[]) {
        return firstValueFrom(
            this.http.post<{
                results: {
                    sha: string;
                    exists: boolean;
                    blob_id: string;
                    key: string;
                }[];
            }>(`${this.base}blobs/check/`, { items }),
        );
    }

    presignBlobBatch(items: BlobPresignItem[]) {
        return firstValueFrom(
            this.http.post<{
                results: {
                    sha: string;
                    blob_id: string;
                    key: string;
                    upload_url: string;
                }[];
            }>(`${this.base}blobs/presign-batch/`, { items }),
        );
    }

    completeBlobBatch(items: BlobCompleteItem[]) {
        return firstValueFrom(
            this.http.post<{
                results: {
                    blob_id: string;
                    success: boolean;
                    error?: string;
                    key?: string;
                }[];
            }>(`${this.base}blobs/complete-batch/`, { items }),
        );
    }

    async getBlobUrl(blobId: string) {
        const resp = await firstValueFrom(this.http.get<{ download_url: string }>(`${this.base}blobs/${blobId}/url/`));
        return resp.download_url;
    }

    getScene(sceneId: string) {
        return firstValueFrom(
            this.http.get<{
                scene_id: string;
                head_commit?: string | null;
                name?: string;
            }>(`${this.base}scenes/${sceneId}/`),
        );
    }

    getAllScenes(): Observable<SceneHead[]> {
        return this.http.get<SceneHead[]>(`${this.base}scenes/`);
    }

    getCommit(sceneId: string, commitId: string): Promise<CommitResp> {
        return firstValueFrom(this.http.get<CommitResp>(`${this.base}scenes/${sceneId}/commits/${commitId}/`));
    }

    getAllCommits(sceneId: string): Observable<CommitResp[]> {
        return this.http.get<CommitResp[]>(`${this.base}scenes/${sceneId}/commits/`);
    }

    async getSnapshot(sceneId: string, commitId: string): Promise<any> {
        const commit = await this.getCommit(sceneId, commitId);
        const snapshotId = commit.snapshot_id ?? (commit as any).snapshot ?? null;

        if (!snapshotId) {
            throw new Error('snapshot_id not found on commit response');
        }

        return firstValueFrom(this.http.get<any>(`${this.base}snapshots/${snapshotId}/`));
    }

    createWorkingSnapshot(sceneId: string, payload: { snapshot: any; message?: string }) {
        return firstValueFrom(
            this.http.post<{
                working_snapshot_id: string;
                size_bytes: number;
                stored_as: string;
                created?: boolean;
                already_exists?: boolean;
            }>(`${this.base}scenes/${sceneId}/working-snapshots/`, payload),
        );
    }

    commitWorkingSnapshot(sceneId: string, payload: { working_snapshot_id: string; message?: string }) {
        return firstValueFrom(
            this.http.post<{ commit_id: string; snapshot_id: string }>(
                `${this.base}scenes/${sceneId}/commit/`,
                payload,
            ),
        );
    }

    getWorkingSnapshots(sceneId: string) {
        return this.http.get<
            {
                id: string;
                content_id: string;
                size_bytes: number;
                stored_as: string;
                created_at: string;
            }[]
        >(`${this.base}scenes/${sceneId}/working-snapshots/`);
    }

    getWorkingSnapshot(sceneId: string, workingSnapshotId: string) {
        return firstValueFrom(
            this.http.get<{
                id: string;
                content_id: string;
                data: any;
                size_bytes: number;
                created_at: string;
            }>(`${this.base}scenes/${sceneId}/working-snapshots/${workingSnapshotId}/`),
        );
    }
}
