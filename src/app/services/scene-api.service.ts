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

  presignBlob(filename: string, contentType: string, size: number) {
    return firstValueFrom(
      this.http.post<{ upload_url: string; blob_id: string }>(
        `${this.base}blobs/presign/`,
        { filename, content_type: contentType, size },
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
}
