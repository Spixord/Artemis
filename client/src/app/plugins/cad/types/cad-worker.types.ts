import type { StepImportMeta } from './step-import.types';

export const CAD_STEP_IMPORT_TASK = 'CAD_STEP_IMPORT';

export type CadStepImportPayload = {
    sourceId: string;
    fileName: string;
    quality: number;
    /** STEP file bytes, or a BinXCAF document when `format` is 'xbf'. */
    bytes: Uint8Array;
    format: 'step' | 'xbf';
};

/** envelope = [u32 LE headerLen][header JSON][pad to 4][body]. Header: { source_id, meta, meshes[] }. */
export type CadStepImportResult = {
    meta: StepImportMeta;
    envelope: ArrayBuffer;
};

export type EnvelopeMeshSlice = {
    part_id: number;
    pos_offset: number;
    pos_len: number;
    idx_offset: number;
    idx_len: number;
};
