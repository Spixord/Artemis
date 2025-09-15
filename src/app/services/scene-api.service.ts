import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, Observable } from 'rxjs';

export interface CreateSceneResp {
  scene_id: string;
  head_commit?: string | null;
}

export interface SceneHead {
  scene_id: string;
  head_commit?: string | null;
  name?: string;
  created_at?: string;
  updated_at?: string;
}

export interface CommitResp {
  id: string;
  snapshot_id?: string | null;
  parent?: string | null;
  author_id?: string | null;
  message?: string | null;
  created_at?: string;
  scene_id?: string;
}

@Injectable({ providedIn: 'root' })
export class SceneApiService {
  private base = '/api/editor/';

  constructor(private http: HttpClient) {}

  createScene(payload: { name?: string }) {
    return firstValueFrom(
      this.http.post<CreateSceneResp>(`${this.base}scenes/create/`, payload),
    );
  }

  createCommit(
    sceneId: string,
    payload: { snapshot: any; parent_commit?: string | null; message?: string },
  ) {
    return firstValueFrom(
      this.http.post<{ commit_id: string }>(
        `${this.base}scenes/${sceneId}/commits/`,
        payload,
      ),
    );
  }

  presignBlob(
    filename: string,
    contentType: string,
    size: number,
    sha?: string,
  ) {
    const body: any = { filename, content_type: contentType, size };
    if (sha) body.sha256 = sha;
    return firstValueFrom(
      this.http.post<{ upload_url: string; blob_id: string; key?: string }>(
        `${this.base}blobs/presign/`,
        body,
      ),
    );
  }

  completeBlob(blobId: string, meta: { size: number; content_type: string }) {
    return firstValueFrom(
      this.http.post(`${this.base}blobs/complete/`, {
        blob_id: blobId,
        ...meta,
      }),
    );
  }

  async getBlobUrl(blobId: string) {
    const resp = await firstValueFrom(
      this.http.get<{ download_url: string }>(
        `${this.base}blobs/${blobId}/url/`,
      ),
    );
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
    return firstValueFrom(
      this.http.get<CommitResp>(
        `${this.base}scenes/${sceneId}/commits/${commitId}/`,
      ),
    );
  }

  getAllCommits(sceneId: string): Observable<CommitResp[]> {
    return this.http.get<CommitResp[]>(
      `${this.base}scenes/${sceneId}/commits/`,
    );
  }

  async getSnapshot(sceneId: string, commitId: string): Promise<any> {
    const commit = await this.getCommit(sceneId, commitId);
    const snapshotId = commit.snapshot_id ?? (commit as any).snapshot ?? null;

    if (!snapshotId) {
      throw new Error('snapshot_id not found on commit response');
    }

    return firstValueFrom(
      this.http.get<any>(`${this.base}snapshots/${snapshotId}/`),
    );
  }

  createWorkingSnapshot(
    sceneId: string,
    payload: { snapshot: any; message?: string },
  ) {
    return firstValueFrom(
      this.http.post<{
        working_snapshot_id: string;
        size_bytes: number;
        stored_as: string;
      }>(`${this.base}scenes/${sceneId}/working-snapshots/`, payload),
    );
  }

  commitWorkingSnapshot(
    sceneId: string,
    payload: { working_snapshot_id: string; message?: string },
  ) {
    return firstValueFrom(
      this.http.post<{ commit_id: string; snapshot_id: string }>(
        `${this.base}scenes/${sceneId}/commit/`,
        payload,
      ),
    );
  }

  getWorkingSnapshots(sceneId: string) {
    return this.http.get<
      Array<{
        id: string;
        size_bytes: number;
        stored_as: string;
        created_at: string;
      }>
    >(`${this.base}scenes/${sceneId}/working-snapshots/`);
  }

  getWorkingSnapshot(sceneId: string, workingSnapshotId: string) {
    return firstValueFrom(
      this.http.get<{
        id: string;
        data: any;
        size_bytes: number;
        created_at: string;
      }>(
        `${this.base}scenes/${sceneId}/working-snapshots/${workingSnapshotId}/`,
      ),
    );
  }
}
