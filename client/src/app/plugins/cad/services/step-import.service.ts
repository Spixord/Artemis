import { inject, Injectable } from '@angular/core';
import { TapeExecutorService } from '@core/domains/node-graph/services/tape-executor.service';
import { StepHierarchyGraphService } from './step-hierarchy-graph.service';
import { StepSourceService } from './step-source.service';
import { DEFAULT_QUALITY } from '@app/plugins/cad/types/step-source.constants';
import { JobContext } from '@jobs/job.types';

@Injectable()
export class StepImportService {
    private readonly stepSourceService = inject(StepSourceService);
    private readonly stepHierarchyGraphService = inject(StepHierarchyGraphService);
    private readonly tapeExecutorService = inject(TapeExecutorService);

    /** Imports an already stored file: downloads and verifies it, then builds its graph. */
    async importStored(
        blobId: string,
        fileName: string,
        sizeBytes: number,
        quality = DEFAULT_QUALITY,
        context?: JobContext,
    ): Promise<void> {
        const sourceRef = this.stepSourceService.createRef(blobId, sizeBytes, fileName, quality);
        const bytes = await this.stepSourceService.download(sourceRef);
        const source = await this.stepSourceService.open(sourceRef.blobId, bytes, fileName, quality, context);

        try {
            this.stepHierarchyGraphService.materialize(source.sourceId, source.meta, sourceRef);
        } catch (error) {
            // Nothing references this session yet; don't leak it.
            this.stepSourceService.release([source]);
            throw error;
        }

        // The session stays open: the graph's Step Part nodes re-evaluate on every recompile.
        if (!(await this.tapeExecutorService.execute('topology', 'viewport'))) {
            throw new Error('[StepImportService] Executing the imported graph failed');
        }
    }
}
