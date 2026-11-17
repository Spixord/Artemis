import { inject, Injectable } from '@angular/core';
import { FileImporter } from '@features/files/models/file-importer';
import { StoredFile } from '@features/files/models/stored-file.model';
import { JobContext } from '@jobs/job.types';
import { CAD_EXTENSIONS } from '@app/plugins/cad/types/step-source.constants';
import { StepImportService } from './step-import.service';

@Injectable()
export class CadFileImporter implements FileImporter {
    private readonly stepImportService = inject(StepImportService);

    readonly extensions = CAD_EXTENSIONS;

    import(file: StoredFile, context?: JobContext): Promise<void> {
        return this.stepImportService.importStored(file.id, file.name, file.sizeBytes, undefined, context);
    }
}
