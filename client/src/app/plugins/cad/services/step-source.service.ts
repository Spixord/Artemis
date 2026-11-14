import { inject, Injectable, signal } from '@angular/core';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { DataRef } from '@core/domains/node-graph/types/node-graph.types';
import { SceneApiService } from '@services/scene/scene-api.service';
import { WasmPluginApiService } from '@services/core/wasm/api/wasm-plugin-api.service';
import { STEP_SOURCE_REF_KEY } from './step-hierarchy-graph.service';
import { CAD_PLUGIN_ID, DEFAULT_QUALITY, STEP_CONTENT_TYPE } from '@app/plugins/cad/types/step-source.constants';
import { StepImportMeta } from '@app/plugins/cad/types/step-import.types';
import { JobManagerService } from '@jobs/job-manager.service';
import { JobContext } from '@jobs/job.types';
import {
    CAD_STEP_IMPORT_TASK,
    CadStepImportPayload,
    CadStepImportResult,
} from '@app/plugins/cad/types/cad-worker.types';
import { SceneLoadStateService } from '@app/core/services/scene/scene-load-state.service';

export type OpenedSource = { sourceId: string; meta: StepImportMeta };
export type RestoreFailure = { sourceId: string; fileName: string; reason: string };

@Injectable({ providedIn: 'root' })
export class StepSourceService {
    private readonly wasmPluginApiService = inject(WasmPluginApiService);
    private readonly jobManagerService = inject(JobManagerService);
    private readonly sceneApiService = inject(SceneApiService);
    private readonly graphCoreService = inject(GraphCoreService);
    private readonly sceneLoadStateService = inject(SceneLoadStateService);

    readonly restoreFailures = signal<RestoreFailure[]>([]);
    private readonly opened = new Map<string, OpenedSource>();

    /** The reference the graph persists for a stored STEP file. */
    createRef(blobId: string, sizeBytes: number, fileName: string, quality: number): DataRef {
        return {
            blobId,
            size: sizeBytes,
            contentType: STEP_CONTENT_TYPE,
            metadata: { fileName, format: 'STEP', quality },
        };
    }

    /** Opens a native session for the file; Step Part nodes reference it by `sourceId`. */
    async open(
        sourceId: string,
        bytes: Uint8Array<ArrayBuffer>,
        fileName: string,
        quality: number,
        context: JobContext = {},
    ): Promise<OpenedSource> {
        const handle = this.jobManagerService.submit<CadStepImportPayload, CadStepImportResult>({
            type: CAD_STEP_IMPORT_TASK,
            worker: 'cad',
            label: `Importing ${fileName}`,
            context,
            payload: { sourceId, fileName, quality, bytes },
            transfer: [bytes.buffer],
        });

        const { meta, envelope } = await handle.result;

        this.wasmPluginApiService.commandBinary(CAD_PLUGIN_ID, 'register_preview', new Uint8Array(envelope));

        const source: OpenedSource = { sourceId, meta };

        this.opened.set(sourceId, source);

        return source;
    }

    release(sources: readonly OpenedSource[]): void {
        for (const { sourceId } of sources) {
            this.opened.delete(sourceId);

            try {
                this.wasmPluginApiService.command(CAD_PLUGIN_ID, 'discard_preview', { source_id: sourceId });
            } catch (error) {
                console.error('[StepSourceService] Failed to release source', sourceId, error);
            }
        }
    }

    /** Re-opens every stored source referenced by the loaded graphs */
    async restore(): Promise<void> {
        // A newly loaded scene replaces the previous scene's sessions.
        this.releaseAll();

        const refs = new Map<string, DataRef>();

        for (const node of this.graphCoreService.getNodesWithDataRef(STEP_SOURCE_REF_KEY)) {
            const ref = node.dataRefs![STEP_SOURCE_REF_KEY];

            refs.set(ref.blobId, ref);
        }

        let index = 0;
        const failures: RestoreFailure[] = [];

        // Sequential: the OCCT module is single-threaded and each open tessellates the whole file.
        for (const [sourceId, ref] of refs) {
            const fileName = String(ref.metadata?.['fileName'] ?? 'source.step');

            this.sceneLoadStateService.step(`Importing ${fileName}`, 60 + (index++ / refs.size) * 35);

            try {
                const bytes = await this.download(ref);
                const quality = Number(ref.metadata?.['quality'] ?? DEFAULT_QUALITY);

                await this.open(sourceId, bytes, fileName, quality);
            } catch (error) {
                failures.push({
                    sourceId,
                    fileName,
                    reason: error instanceof Error ? error.message : String(error),
                });
            }
        }

        this.restoreFailures.set(failures);
    }

    releaseAll(): void {
        this.release([...this.opened.values()]);
    }

    async download(ref: DataRef): Promise<Uint8Array<ArrayBuffer>> {
        const bytes = await this.sceneApiService.downloadBinaryBlob(ref.blobId);

        if (bytes.byteLength !== ref.size) {
            throw new Error('Source size does not match its reference');
        }

        await this.verifyDigest(ref.blobId, bytes);

        return bytes;
    }

    /** Blob ids are SHA-256 hex for content-addressed uploads; other id formats are not verifiable here. */
    private async verifyDigest(blobId: string, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
        if (!/^[0-9a-f]{64}$/.test(blobId)) {
            return;
        }

        const digest = await crypto.subtle.digest('SHA-256', bytes);
        const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');

        if (hex !== blobId) {
            throw new Error('Source integrity check failed');
        }
    }
}
