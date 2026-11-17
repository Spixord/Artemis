import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, Observable } from 'rxjs';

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

export type BlobSummary = {
    blob_id: string;
    filename: string;
    size: number;
    content_type: string;
    created_at: string;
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
    filename?: string;
};

export type BinaryDataRef = {
    blobId: string;
    size: number;
    contentType: string;
    metadata?: Record<string, string | number | boolean>;
};

export type BlobPage = {
    results: BlobSummary[];
    has_more: boolean;
};

@Injectable({ providedIn: 'any' })
export class SceneApiService {
    private readonly http = inject(HttpClient);

    private base = '/api/editor/';

    createScene(payload: { name?: string }): Promise<CreateSceneResp> {
        return firstValueFrom(this.http.post<CreateSceneResp>(`${this.base}scenes/create/`, payload));
    }

    renameScene(sceneId: string, name: string): Promise<SceneHead> {
        return firstValueFrom(this.http.patch<SceneHead>(`${this.base}scenes/${sceneId}/`, { name }));
    }

    deleteScene(sceneId: string): Promise<void> {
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

    listBlobs(options: { contentTypes?: readonly string[]; limit?: number; offset?: number } = {}): Promise<BlobPage> {
        const params: Record<string, string | string[]> = {};

        if (options.contentTypes?.length) {
            params['content_type'] = [...options.contentTypes];
        }

        if (options.limit) {
            params['limit'] = String(options.limit);
        }

        if (options.offset) {
            params['offset'] = String(options.offset);
        }

        return firstValueFrom(this.http.get<BlobPage>(`${this.base}blobs/`, { params }));
    }

    async uploadBinaryBlob(bytes: Uint8Array, filename: string, contentType: string): Promise<BinaryDataRef> {
        const payload = this.toArrayBuffer(bytes);

        const digest = await crypto.subtle.digest('SHA-256', payload);

        const sha = Array.from(new Uint8Array(digest))
            .map((value) => value.toString(16).padStart(2, '0'))
            .join('');

        const size = payload.byteLength;

        const check = await this.checkBlobs([
            {
                sha,
                size,
                content_type: contentType,
                filename,
            },
        ]);

        const checked = check.results[0];

        if (checked.exists) {
            return {
                blobId: checked.blob_id,
                size,
                contentType,
            };
        }

        const presigned = await this.presignBlobBatch([
            {
                sha,
                filename,
                content_type: contentType,
                size,
            },
        ]);

        const upload = presigned.results[0];

        const uploadResponse = await fetch(upload.upload_url, {
            method: 'PUT',
            headers: {
                'Content-Type': contentType,
            },
            body: payload,
        });

        if (!uploadResponse.ok) {
            throw new Error(`Blob upload failed: ${uploadResponse.status} ${uploadResponse.statusText}`);
        }

        const completed = await this.completeBlobBatch([
            {
                blob_id: upload.blob_id,
                size,
                content_type: contentType,
                filename,
            },
        ]);

        const result = completed.results[0];

        if (!result.success) {
            throw new Error(`Blob completion failed for ${upload.blob_id}: ${result.error ?? 'unknown error'}`);
        }

        return {
            blobId: upload.blob_id,
            size,
            contentType,
        };
    }

    async downloadBinaryBlob(blobId: string): Promise<Uint8Array<ArrayBuffer>> {
        const url = await this.getBlobUrl(blobId);

        const response = await fetch(url);

        if (!response.ok) {
            throw new Error(`Blob download failed: ${response.status} ${response.statusText}`);
        }

        return new Uint8Array(await response.arrayBuffer());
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

    private toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
        const buffer = new ArrayBuffer(bytes.byteLength);
        new Uint8Array(buffer).set(bytes);
        return buffer;
    }
}
