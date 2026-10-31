const MAX_SOURCE_BYTES = 256 * 1024 * 1024;
const STEP_HEADER = 'ISO-10303-21';

/** Throws unless the bytes are a plausible STEP (ISO 10303-21) file within the size limit. */
export function assertStepFile(fileName: string, bytes: Uint8Array): void {
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_SOURCE_BYTES) {
        throw new Error(`${fileName}: file size is outside the supported range`);
    }

    const header = new TextDecoder().decode(bytes.subarray(0, 64)).trimStart();

    if (!header.startsWith(STEP_HEADER)) {
        throw new Error(`${fileName} is not a STEP (ISO 10303-21) file`);
    }
}
