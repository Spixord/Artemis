import { ErrorHandler, inject, Injectable } from '@angular/core';

import { ClientError } from './client-error';

import { ErrorService } from './services/error.service';

@Injectable()
export class GlobalErrorHandler implements ErrorHandler {
    private readonly errors = inject(ErrorService);

    handleError(error: unknown): void {
        if (error instanceof ClientError) {
            /*
             * It has already been normalized
             * and recorded by ArtemisErrorService.
             */
            return;
        }

        this.errors.report(error, 'angular.global');
    }
}
