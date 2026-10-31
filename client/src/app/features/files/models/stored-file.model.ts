import { STEP_CONTENT_TYPE } from '@app/plugins/cad/types/step-source.constants';
import { BlobSummary } from '@services/scene/scene-api.service';

export type StoredFile = {
    /** content hash */
    id: string;
    name: string;
    /** Upper-case extension without the dot */
    extension: string;
    contentType: string;
    sizeBytes: number;
    createdAt: string;
    /** Generated preview; the card falls back to the extension badge when absent. */
    thumbnailUrl?: string | null;
};

const EXTENSION_BY_CONTENT_TYPE: Record<string, string> = {
    [STEP_CONTENT_TYPE]: 'STEP',
};

function extensionOf(name: string): string {
    const match = /\.([a-z0-9]{1,8})$/i.exec(name);

    return match?.[1]?.toUpperCase() ?? '';
}

export function storedFileFromBlob(blob: BlobSummary): StoredFile {
    const name = blob.filename || blob.blob_id.slice(0, 12);

    return {
        id: blob.blob_id,
        name,
        extension: extensionOf(name) || (EXTENSION_BY_CONTENT_TYPE[blob.content_type] ?? ''),
        contentType: blob.content_type,
        sizeBytes: blob.size,
        createdAt: blob.created_at,
    };
}

/** Placeholder for a file that is still being uploaded. */
export function storedFileFromFile(file: File, id: string): StoredFile {
    return {
        id,
        name: file.name,
        extension: extensionOf(file.name),
        contentType: file.type,
        sizeBytes: file.size,
        createdAt: new Date().toISOString(),
    };
}
