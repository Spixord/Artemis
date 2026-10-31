import { computed, inject, Injectable, signal } from '@angular/core';
import { STEP_CONTENT_TYPE } from '@app/plugins/cad/types/step-source.constants';
import { assertStepFile } from '@app/plugins/cad/utils/step-file';
import { SceneApiService } from '@services/scene/scene-api.service';
import { StoredFile, storedFileFromBlob, storedFileFromFile } from '../models/stored-file.model';

/** User-facing asset types. Other stored blobs (selection data, snapshots) are internal. */
const ASSET_CONTENT_TYPES = [STEP_CONTENT_TYPE];
const DEFAULT_PAGE_SIZE = 48;

export type PendingUpload = {
    file: StoredFile;
    status: 'uploading' | 'failed';
    error?: string;
};

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

@Injectable()
export class AssetLibraryService {
    private readonly sceneApiService = inject(SceneApiService);

    readonly files = signal<StoredFile[]>([]);
    readonly uploads = signal<PendingUpload[]>([]);
    readonly loading = signal(false);
    readonly error = signal<string | null>(null);
    readonly hasMore = signal(false);

    readonly failedCount = computed(() => this.uploads().filter((upload) => upload.status === 'failed').length);

    private pageSize = DEFAULT_PAGE_SIZE;
    private nextOffset = 0;
    private nextUploadId = 1;

    async refresh(pageSize = DEFAULT_PAGE_SIZE): Promise<void> {
        this.pageSize = pageSize;
        this.nextOffset = 0;

        await this.loadPage(true);
    }

    async loadMore(): Promise<void> {
        if (this.hasMore() && !this.loading()) {
            await this.loadPage(false);
        }
    }

    async upload(files: readonly File[]): Promise<void> {
        if (files.length === 0) {
            return;
        }

        const queued = files.map((file): { file: File; upload: PendingUpload } => ({
            file,
            upload: { file: storedFileFromFile(file, `upload-${this.nextUploadId++}`), status: 'uploading' },
        }));

        this.uploads.update((current) => [
            ...current.filter((upload) => upload.status !== 'failed'),
            ...queued.map((entry) => entry.upload),
        ]);

        // Sequential: bounds memory use and keeps each status accurate.
        for (const { file, upload } of queued) {
            try {
                const bytes = new Uint8Array(await file.arrayBuffer());

                assertStepFile(file.name, bytes);
                await this.sceneApiService.uploadBinaryBlob(bytes, file.name, STEP_CONTENT_TYPE);

                this.uploads.update((current) => current.filter((entry) => entry.file.id !== upload.file.id));
            } catch (error) {
                console.error('[AssetLibrary] Upload failed', error);

                this.uploads.update((current) =>
                    current.map((entry): PendingUpload =>
                        entry.file.id === upload.file.id
                            ? { ...entry, status: 'failed', error: messageOf(error) }
                            : entry,
                    ),
                );
            }
        }

        await this.refresh(this.pageSize);
    }

    dismissFailed(): void {
        this.uploads.update((current) => current.filter((upload) => upload.status !== 'failed'));
    }

    async download(blobId: string): Promise<void> {
        try {
            const link = document.createElement('a');

            link.href = await this.sceneApiService.getBlobUrl(blobId);
            link.rel = 'noopener';
            link.click();
        } catch (error) {
            console.error('[AssetLibrary] Download failed', error);
            this.error.set('Could not download the file.');
        }
    }

    private async loadPage(replace: boolean): Promise<void> {
        this.loading.set(true);
        this.error.set(null);

        try {
            const page = await this.sceneApiService.listBlobs({
                contentTypes: ASSET_CONTENT_TYPES,
                limit: this.pageSize,
                offset: this.nextOffset,
            });

            const loaded = page.results.map(storedFileFromBlob);

            this.files.update((current) => (replace ? loaded : [...current, ...loaded]));
            this.nextOffset += page.results.length;
            this.hasMore.set(page.has_more);
        } catch (error) {
            console.error('[AssetLibrary] Failed to load files', error);
            this.error.set('Could not load files.');
        } finally {
            this.loading.set(false);
        }
    }
}
