import { inject, Injectable, signal } from '@angular/core';
import { GraphCoreService } from '@core/domains/node-graph/services/graph-core.service';
import { DataRef } from '@core/domains/node-graph/types/node-graph.types';
import { SceneApiService } from '@services/scene/scene-api.service';
import { WasmPluginApiService } from '@services/core/wasm/api/wasm-plugin-api.service';
import { STEP_SOURCE_REF_KEY } from './step-hierarchy-graph.service';
import {
    CAD_PLUGIN_ID,
    cadFormatOf,
    DEFAULT_QUALITY,
    LOCAL_JOB_TIMEOUT_MS,
    LOCAL_STEP_CAPABILITY,
    LOCAL_STEP_TOOL,
} from '@app/plugins/cad/types/step-source.constants';
import { PreviewResponse, StepImportMeta } from '@app/plugins/cad/types/step-import.types';
import { JobManagerService } from '@jobs/job-manager.service';
import { JobContext } from '@jobs/job.types';
import {
    CAD_STEP_IMPORT_TASK,
    CadStepImportPayload,
    CadStepImportResult,
} from '@app/plugins/cad/types/cad-worker.types';
import { SceneLoadStateService } from '@app/core/services/scene/scene-load-state.service';
import { DesktopConnectionService } from '@app/integration/desktop-connection.service';

export type OpenedSource = { sourceId: string; meta: StepImportMeta };
export type RestoreFailure = { sourceId: string; fileName: string; reason: string };

@Injectable({ providedIn: 'root' })
export class StepSourceService {
    private readonly wasmPluginApiService = inject(WasmPluginApiService);
    private readonly jobManagerService = inject(JobManagerService);
    private readonly sceneApiService = inject(SceneApiService);
    private readonly graphCoreService = inject(GraphCoreService);
    private readonly sceneLoadStateService = inject(SceneLoadStateService);
    private readonly desktopConnectionService = inject(DesktopConnectionService);

    readonly restoreFailures = signal<RestoreFailure[]>([]);
    private readonly opened = new Map<string, OpenedSource>();

    /** The reference the graph persists for a stored STEP file. */
    createRef(blobId: string, sizeBytes: number, fileName: string, quality: number): DataRef {
        const cad = cadFormatOf(fileName);

        if (!cad) {
            throw new Error(`Unsupported CAD file: ${fileName}`);
        }

        return {
            blobId,
            size: sizeBytes,
            contentType: cad.contentType,
            metadata: { fileName, format: cad.format, quality },
        };
    }

    async open(
        sourceId: string,
        bytes: Uint8Array<ArrayBuffer>,
        fileName: string,
        quality: number,
        context: JobContext = {},
    ): Promise<OpenedSource> {
        const cad = cadFormatOf(fileName);

        if (!cad) {
            throw new Error(`Unsupported CAD file: ${fileName}`);
        }

        const meta =
            cad.format === 'STL'
                ? await this.openStl(sourceId, bytes, fileName)
                : await this.openStep(sourceId, bytes, fileName, quality, context);

        const source: OpenedSource = { sourceId, meta };

        this.opened.set(sourceId, source);

        return source;
    }

    /** STEP needs OCCT: tessellate in the worker, then hand the envelope to the plugin. */
    private async openStep(
        sourceId: string,
        bytes: Uint8Array<ArrayBuffer>,
        fileName: string,
        quality: number,
        context: JobContext,
    ): Promise<StepImportMeta> {
        const xbf = await this.translateLocally(bytes, fileName);
        const input = xbf ?? bytes;

        const handle = this.jobManagerService.submit<CadStepImportPayload, CadStepImportResult>({
            type: CAD_STEP_IMPORT_TASK,
            worker: 'cad',
            label: `Importing ${fileName}`,
            context,
            payload: { sourceId, fileName, quality, bytes: input, format: xbf ? 'xbf' : 'step' },
            transfer: [input.buffer],
        });

        const { meta, envelope } = await handle.result;

        this.wasmPluginApiService.commandBinary(CAD_PLUGIN_ID, 'register_preview', new Uint8Array(envelope));

        return meta;
    }

    /** STL is already triangles: the plugin parses and welds it natively. */
    private async openStl(sourceId: string, bytes: Uint8Array<ArrayBuffer>, fileName: string): Promise<StepImportMeta> {
        const header = new TextEncoder().encode(JSON.stringify({ source_id: sourceId, file_name: fileName }));
        const request = new Uint8Array(4 + header.byteLength + bytes.byteLength);

        new DataView(request.buffer).setUint32(0, header.byteLength, true);
        request.set(header, 4);
        request.set(bytes, 4 + header.byteLength);

        const response = await this.wasmPluginApiService.commandBinary<PreviewResponse>(
            CAD_PLUGIN_ID,
            'import_stl',
            request,
        );

        return response.meta;
    }

    /** Offloads STEP read + transfer to the local runtime when it offers the tool; null means use WASM. */
    private async translateLocally(
        bytes: Uint8Array<ArrayBuffer>,
        fileName: string,
    ): Promise<Uint8Array<ArrayBuffer> | null> {
        if (!this.desktopConnectionService.runtimeInfo()?.capabilities.includes(LOCAL_STEP_CAPABILITY)) {
            return null;
        }

        try {
            const { body } = await this.desktopConnectionService.requestBinary(
                'job.run',
                { tool: LOCAL_STEP_TOOL },
                bytes,
                LOCAL_JOB_TIMEOUT_MS,
            );

            return body.byteLength > 0 ? body : null;
        } catch (error) {
            console.warn(`[StepSourceService] Local translation of ${fileName} failed; using WASM`, error);
            return null;
        }
    }

    release(sources: readonly OpenedSource[]): void {
        for (const { sourceId } of sources) {
            this.opened.delete(sourceId);

            this.wasmPluginApiService
                .command(CAD_PLUGIN_ID, 'discard_preview', { source_id: sourceId })
                .catch((error) => console.error('[StepSourceService] Failed to release source', sourceId, error));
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
