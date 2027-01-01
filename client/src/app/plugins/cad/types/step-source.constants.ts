import { CONTENT_TYPES, extensionOf } from '@features/files/models/stored-file.model';

export const DEFAULT_QUALITY = 0.5;
export const CAD_PLUGIN_ID = 'io.artemis.cad';

export type CadFormat = 'STEP' | 'STL';

const CAD_FORMAT_BY_EXTENSION: Readonly<Record<string, CadFormat>> = {
    STEP: 'STEP',
    STP: 'STEP',
    STL: 'STL',
};

/** Upper-case, matching `StoredFile.extension`. */
export const CAD_EXTENSIONS: readonly string[] = Object.keys(CAD_FORMAT_BY_EXTENSION);

export const LOCAL_STEP_TOOL = 'occt.step_to_xbf';
export const LOCAL_STEP_CAPABILITY = `tool:${LOCAL_STEP_TOOL}`;
export const LOCAL_JOB_TIMEOUT_MS = 10 * 60_000;

export function cadFormatOf(fileName: string): { format: CadFormat; contentType: string } | null {
    const format = CAD_FORMAT_BY_EXTENSION[extensionOf(fileName)];

    return format ? { format, contentType: CONTENT_TYPES[format] } : null;
}
