import type { WorkerTaskContext, WorkerTaskResult } from '@core/workers/worker-handler.types';
import type { StepImportMeta, StepPartMeta } from '@app/plugins/cad/types/step-import.types';
import type {
    CadStepImportPayload,
    CadStepImportResult,
    EnvelopeMeshSlice,
} from '@app/plugins/cad/types/cad-worker.types';
import { OcctBridge } from './occt-bridge';

const ANGULAR_DEFLECTION = 0.5;

type StructureResponse = {
    ok: boolean;
    error?: string;
    format?: string;
    unit?: string;
    root_count: number;
    part_count: number;
    bounding_box: StepImportMeta['bounding_box'];
    parts: StepPartMeta[];
};

export async function importStep(
    payload: CadStepImportPayload,
    ctx: WorkerTaskContext,
): Promise<WorkerTaskResult<CadStepImportResult>> {
    const occt = await OcctBridge.load();

    ctx.reportProgress({ phase: 'Reading STEP', message: payload.fileName });

    const vfsPath = occt.writeTempFile(payload.fileName, payload.bytes);
    let assetId: bigint;

    try {
        assetId = timed('read+transfer', () => occt.loadStep(vfsPath));
    } finally {
        occt.removeTempFile(vfsPath); // OCCT has read the file into its document
    }

    try {
        const structure = JSON.parse(occt.structureJson(assetId)) as StructureResponse;

        if (!structure.ok) {
            throw new Error(structure.error ?? 'OCCT STEP load failed');
        }

        const geometryParts = structure.parts.filter((part) => part.has_geometry);
        const linear = Math.max(payload.quality, 1e-6);

        ctx.reportProgress({ phase: 'Meshing', message: payload.fileName });
        occt.meshAll(assetId, linear, ANGULAR_DEFLECTION);

        const slices: EnvelopeMeshSlice[] = [];
        const chunks: Uint8Array[] = [];
        let bodyOffset = 0;
        let vertexCount = 0;
        let faceCount = 0;

        for (let i = 0; i < geometryParts.length; i++) {
            ctx.signal.throwIfAborted(); // the OCCT call itself can't be interrupted; stop between parts

            const part = geometryParts[i]!;

            ctx.reportProgress({
                phase: 'Tessellating',
                completed: i,
                total: geometryParts.length,
                percentage: (i / Math.max(1, geometryParts.length)) * 100,
            });

            const meshId = occt.tessellate(assetId, BigInt(part.id), linear, ANGULAR_DEFLECTION);

            try {
                const { positions, indices } = occt.readMesh(meshId);

                slices.push({
                    part_id: part.id,
                    pos_offset: bodyOffset,
                    pos_len: positions.byteLength,
                    idx_offset: bodyOffset + positions.byteLength,
                    idx_len: indices.byteLength,
                });

                chunks.push(positions, indices);
                bodyOffset += positions.byteLength + indices.byteLength;
                vertexCount += positions.byteLength / 12;
                faceCount += indices.byteLength / 12;
            } finally {
                occt.freeMesh(meshId);
            }
        }

        const meta: StepImportMeta = {
            asset_id: Number(assetId),
            file_name: payload.fileName,
            format: structure.format || 'STEP',
            unit: structure.unit || 'mm',
            root_count: structure.root_count,
            part_count: structure.part_count,
            vertex_count: vertexCount,
            face_count: faceCount,
            bounding_box: structure.bounding_box,
            parts: structure.parts,
        };

        const envelope = packEnvelope({ source_id: payload.sourceId, meta, meshes: slices }, chunks, bodyOffset);

        return { value: { meta, envelope }, transferables: [envelope] };
    } finally {
        occt.freeAsset(assetId);
    }
}

export function packEnvelope(header: object, chunks: Uint8Array[], bodyLength: number): ArrayBuffer {
    const headerBytes = new TextEncoder().encode(JSON.stringify(header));
    // eslint-disable-next-line no-bitwise
    const bodyStart = (4 + headerBytes.byteLength + 3) & ~3;
    const out = new Uint8Array(bodyStart + bodyLength);

    new DataView(out.buffer).setUint32(0, headerBytes.byteLength, true);
    out.set(headerBytes, 4);

    let offset = bodyStart;
    for (const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return out.buffer;
}

function timed<T>(label: string, fn: () => T): T {
    const start = performance.now();
    try {
        return fn();
    } finally {
        console.info(`[STEP] ${label}: ${(performance.now() - start).toFixed(0)} ms`);
    }
}
