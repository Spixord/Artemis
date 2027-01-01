import { inject, Injectable } from '@angular/core';

import { ErrorService } from './error.service';

@Injectable({
    providedIn: 'root',
})
export class WasmInvokerService {
    private readonly errors = inject(ErrorService);

    call<T>(operation: string, fn: () => T): T {
        try {
            return fn();
        } catch (error) {
            throw this.errors.report(error, operation);
        }
    }

    async callAsync<T>(operation: string, fn: () => Promise<T>): Promise<T> {
        try {
            return await fn();
        } catch (error) {
            throw this.errors.report(error, operation);
        }
    }
}
