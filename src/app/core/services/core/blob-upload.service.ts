import { Injectable } from '@angular/core';
import {
  BlobCheckItem,
  BlobCompleteItem,
  BlobPresignItem,
  SceneApiService,
} from '@services/scene/scene-api.service';

export interface BlobToUpload {
  sha: string;
  filename: string;
  content_type: string;
  size: number;
  data: Blob | ArrayBuffer;
}

export interface UploadProgress {
  total: number;
  completed: number;
  failed: number;
  percentage: number;
}

@Injectable({
  providedIn: 'root',
})
export class BlobUploadService {
  constructor(private sceneApi: SceneApiService) {}

  /**
   * Upload blobs in batch: check → presign → upload → complete
   * Returns mapping of SHA to blob_id for snapshot references
   */
  async uploadBlobsBatch(blobs: BlobToUpload[]): Promise<Map<string, string>> {
    if (blobs.length === 0) {
      return new Map();
    }

    console.log(`[BlobUpload] Starting batch upload for ${blobs.length} blobs`);

    // Step 1: Check which blobs already exist
    const checkItems: BlobCheckItem[] = blobs.map((b) => ({
      sha: b.sha,
      size: b.size,
      content_type: b.content_type,
      filename: b.filename,
    }));

    const checkResp = await this.sceneApi.checkBlobs(checkItems);
    const shaToExisting = new Map<string, string>();
    const blobsToUpload: BlobToUpload[] = [];

    for (const result of checkResp.results) {
      if (result.exists) {
        shaToExisting.set(result.sha, result.blob_id);
        console.log(
          `[BlobUpload] Blob ${result.sha.slice(0, 8)} already exists`,
        );
      } else {
        const blob = blobs.find((b) => b.sha === result.sha);
        if (blob) {
          blobsToUpload.push(blob);
        }
      }
    }

    if (blobsToUpload.length === 0) {
      console.log(`[BlobUpload] All blobs already exist, skipping upload`);
      return shaToExisting;
    }

    // Step 2: Request presigned URLs
    const presignItems: BlobPresignItem[] = blobsToUpload.map((b) => ({
      sha: b.sha,
      filename: b.filename,
      content_type: b.content_type,
      size: b.size,
    }));

    const presignResp = await this.sceneApi.presignBlobBatch(presignItems);
    const shaToPresignResult = new Map(
      presignResp.results.map((r) => [r.sha, r]),
    );

    // Step 3: Upload to S3 in parallel
    const uploadPromises = blobsToUpload.map((blob) =>
      this.uploadToS3(blob, shaToPresignResult.get(blob.sha)!),
    );

    const uploadResults = await Promise.all(uploadPromises);
    const uploadSuccess = uploadResults.filter((r) => r.success);

    console.log(
      `[BlobUpload] Uploaded ${uploadSuccess.length}/${blobsToUpload.length} blobs to S3`,
    );

    // Step 4: Mark blobs as complete
    const completeItems: BlobCompleteItem[] = uploadSuccess.map((r) => ({
      blob_id: r.blob_id,
      size: r.size,
      content_type: r.content_type,
    }));

    const completeResp = await this.sceneApi.completeBlobBatch(completeItems);

    const shaToFinalBlobId = new Map<string, string>();
    for (const result of completeResp.results) {
      if (result.success) {
        const uploadResult = uploadSuccess.find(
          (u) => u.blob_id === result.blob_id,
        );
        if (uploadResult) {
          shaToFinalBlobId.set(uploadResult.sha, result.blob_id);
          console.log(
            `[BlobUpload] Blob ${uploadResult.sha.slice(0, 8)} complete`,
          );
        }
      } else {
        console.error(
          `[BlobUpload] Failed to complete blob ${result.blob_id}: ${result.error}`,
        );
      }
    }

    // Merge existing + newly uploaded
    const finalMap = new Map([...shaToExisting, ...shaToFinalBlobId]);
    return finalMap;
  }

  private async uploadToS3(
    blob: BlobToUpload,
    presignResult: {
      sha: string;
      blob_id: string;
      key: string;
      upload_url: string;
    },
  ): Promise<{
    success: boolean;
    sha: string;
    blob_id: string;
    size: number;
    content_type: string;
  }> {
    try {
      const blobObj =
        blob.data instanceof Blob
          ? blob.data
          : new Blob([blob.data], { type: blob.content_type });

      const response = await fetch(presignResult.upload_url, {
        method: 'PUT',
        headers: {
          'Content-Type': blob.content_type,
        },
        body: blobObj,
      });

      if (!response.ok) {
        throw new Error(
          `S3 upload failed: ${response.status} ${response.statusText}`,
        );
      }

      return {
        success: true,
        sha: blob.sha,
        blob_id: presignResult.blob_id,
        size: blob.size,
        content_type: blob.content_type,
      };
    } catch (error) {
      console.error(
        `[BlobUpload] S3 upload failed for ${blob.sha.slice(0, 8)}:`,
        error,
      );
      return {
        success: false,
        sha: blob.sha,
        blob_id: presignResult.blob_id,
        size: blob.size,
        content_type: blob.content_type,
      };
    }
  }
}
