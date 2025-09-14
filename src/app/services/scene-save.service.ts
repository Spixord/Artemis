import { inject, Injectable } from '@angular/core';
import { SceneSerializerService } from './export/scene-serializer.service';
import { SceneApiService } from './scene-api.service';
import * as THREE from 'three';

@Injectable({
  providedIn: 'root',
})
export class SceneSaveService {
  private readonly serializer = inject(SceneSerializerService);
  private readonly sceneApi = inject(SceneApiService);

  /**
   * Save scene with content-addressed blobs and parallel uploads
   */
  public async saveSceneAsWorkingSnapshot(opts: {
    scene: THREE.Scene;
    sceneId: string;
    message?: string;
  }): Promise<{ working_snapshot_id: string; size_bytes: number }> {
    const { scene, sceneId, message = '' } = opts;

    const { snapshot, blobs } =
      await this.serializer.serializeSceneForCommit(scene);

    if (blobs.length > 0) {
      console.log(`Uploading ${blobs.length} blobs in parallel...`);

      const uploadPromises = blobs.map(async (b) => {
        const blobObj =
          b.data instanceof Blob
            ? b.data
            : new Blob([b.data as ArrayBuffer], { type: b.type });

        const presign = await this.sceneApi.presignBlob(
          this.s3KeyForSha(b.sha, this.extFromMime(b.type)),
          b.type,
          blobObj.size,
          b.sha,
        );

        const res = await fetch(presign.upload_url, {
          method: 'PUT',
          headers: {
            'Content-Type': blobObj.type || 'application/octet-stream',
          },
          body: blobObj,
        });

        if (!res.ok) {
          throw new Error(`Upload failed ${res.status} ${res.statusText}`);
        }

        await this.sceneApi.completeBlob(presign.blob_id, {
          size: blobObj.size,
          content_type: b.type,
        });

        return { sha: b.sha, blob_id: presign.blob_id };
      });

      const uploadResults = await Promise.all(uploadPromises);

      for (const result of uploadResults) {
        this.replaceBlobPlaceholders(snapshot, result.sha, result.blob_id);
      }
    }

    const result = await this.sceneApi.createWorkingSnapshot(sceneId, {
      snapshot,
      message,
    });

    return result;
  }

  public async commitWorkingSnapshot(opts: {
    sceneId: string;
    workingSnapshotId: string;
    message?: string;
  }): Promise<{ commit_id: string; snapshot_id: string }> {
    return this.sceneApi.commitWorkingSnapshot(opts.sceneId, {
      working_snapshot_id: opts.workingSnapshotId,
      message: opts.message,
    });
  }

  private extFromMime(mime?: string): string {
    if (!mime) return 'bin';
    const mimeMap: Record<string, string> = {
      png: 'png',
      jpeg: 'jpg',
      jpg: 'jpg',
      gif: 'gif',
      webp: 'webp',
    };
    for (const [key, ext] of Object.entries(mimeMap)) {
      if (mime.includes(key)) return ext;
    }
    return mime.split('/').pop() || 'bin';
  }

  private s3KeyForSha(sha: string, ext = 'bin'): string {
    return `blobs/${sha.slice(0, 2)}/${sha}.${ext}`;
  }

  /**
   * Replace blob placeholders (SHA hashes) with blob IDs for database storage
   */
  private replaceBlobPlaceholders(
    snapshot: any,
    sha: string,
    blobId: string,
  ): void {
    const replacer = (obj: any) => {
      if (!obj || typeof obj !== 'object') return;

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
