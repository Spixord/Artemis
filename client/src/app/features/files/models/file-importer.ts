import { InjectionToken } from '@angular/core';
import { JobContext } from '@jobs/job.types';
import { StoredFile } from './stored-file.model';

export type FileImporter = {
    /** Upper-case extensions without the dot, matching `StoredFile.extension`. */
    readonly extensions: readonly string[];
    import(file: StoredFile, context?: JobContext): Promise<void>;
};

export const FILE_IMPORTERS = new InjectionToken<readonly FileImporter[]>('FILE_IMPORTERS');
