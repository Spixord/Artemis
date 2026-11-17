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

export const CONTENT_TYPES = {
    STEP: 'application/step',
    STL: 'model/stl',
    PNG: 'image/png',
    TIFF: 'image/tiff',
    OBJ: 'model/obj',
    FBX: 'application/vnd.autodesk.fbx',
} as const;

/** Single source of truth: upper-case extension -> stored content type. */
const CONTENT_TYPE_BY_EXTENSION: Readonly<Record<string, string>> = {
    STEP: CONTENT_TYPES.STEP,
    STP: CONTENT_TYPES.STEP,
    STL: CONTENT_TYPES.STL,
    PNG: CONTENT_TYPES.PNG,
    TIFF: CONTENT_TYPES.TIFF,
    OBJ: CONTENT_TYPES.OBJ,
    FBX: CONTENT_TYPES.FBX,
};

/** First extension wins, so STEP is preferred over STP. */
const EXTENSION_BY_CONTENT_TYPE = new Map<string, string>();

for (const [extension, contentType] of Object.entries(CONTENT_TYPE_BY_EXTENSION)) {
    if (!EXTENSION_BY_CONTENT_TYPE.has(contentType)) {
        EXTENSION_BY_CONTENT_TYPE.set(contentType, extension);
    }
}

export const ASSET_CONTENT_TYPES: readonly string[] = [...new Set(Object.values(CONTENT_TYPE_BY_EXTENSION))];

export const ASSET_ACCEPT = Object.keys(CONTENT_TYPE_BY_EXTENSION)
    .map((extension) => `.${extension.toLowerCase()}`)
    .join(',');

/** Upper-case extension without the dot, or '' when there is none. */
export function extensionOf(name: string): string {
    const match = /\.([a-z0-9]{1,8})$/i.exec(name);

    return match?.[1]?.toUpperCase() ?? '';
}

export function contentTypeOfFileName(name: string): string | null {
    return CONTENT_TYPE_BY_EXTENSION[extensionOf(name)] ?? null;
}

export function storedFileFromBlob(blob: BlobSummary): StoredFile {
    const name = blob.filename || blob.blob_id.slice(0, 12);

    return {
        id: blob.blob_id,
        name,
        extension: extensionOf(name) || (EXTENSION_BY_CONTENT_TYPE.get(blob.content_type) ?? ''),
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
        contentType: contentTypeOfFileName(file.name) ?? file.type,
        sizeBytes: file.size,
        createdAt: new Date().toISOString(),
    };
}
