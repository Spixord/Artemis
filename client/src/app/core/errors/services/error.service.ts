import { Injectable, signal } from '@angular/core';

import { ERROR_CATALOG, ErrorDescriptor } from '../error-catalog';

import { ERROR_CODES } from '../error-codes';

import { ClientError } from '../client-error';

import { ErrorReport } from '../error.types';

export type ArtemisErrorEvent = {
    incidentId: string;
    code: string;
    severity: string;
    retryable: boolean;
    timestamp: string;
    context: ErrorReport['context'];
};

@Injectable({
    providedIn: 'root',
})
export class ErrorService {
    private readonly _errors = signal<readonly ClientError[]>([]);

    readonly errors = this._errors.asReadonly();

    private readonly _lastError = signal<ClientError | null>(null);

    readonly lastError = this._lastError.asReadonly();

    private readonly _fatalError = signal<ClientError | null>(null);

    readonly fatalError = this._fatalError.asReadonly();

    report(error: unknown, operation?: string): ClientError {
        if (error instanceof ClientError) {
            this.record(error);
            return error;
        }

        const report = this.normalize(error, operation);

        const incidentId = crypto.randomUUID();

        const clientError = new ClientError(report, incidentId, error);

        this.record(clientError);

        return clientError;
    }

    clear(incidentId?: string): void {
        if (!incidentId) {
            this._errors.set([]);
            this._lastError.set(null);
            this._fatalError.set(null);
            return;
        }

        const remaining = this._errors().filter((error) => error.incidentId !== incidentId);

        this._errors.set(remaining);

        this._lastError.set(remaining.at(-1) ?? null);

        this._fatalError.update((current) => (current?.incidentId === incidentId ? null : current));
    }

    descriptor(error: ClientError): ErrorDescriptor {
        return (
            ERROR_CATALOG[error.report.code] ?? {
                title: 'Unexpected engine error',
                showRetry: error.report.retryable,
                showIncidentId: true,
            }
        );
    }

    private record(error: ClientError): void {
        const existing = this._errors();

        this._errors.set([...existing, error].slice(-20));

        this._lastError.set(error);

        if (error.report.severity === 'fatal') {
            this._fatalError.set(error);
        }

        this.sendTelemetry(error);
    }

    private normalize(error: unknown, operation?: string): ErrorReport {
        const report = this.extractReport(error);

        if (report) {
            return this.withOperation(report, operation);
        }

        if (error instanceof Error && this.isWasmUnavailableError(error)) {
            return {
                code: ERROR_CODES.WASM_API_UNAVAILABLE,

                severity: 'fatal',

                message: 'The Artemis engine is unavailable.',

                retryable: true,

                context: {
                    operation,
                },
            };
        }

        return {
            code: ERROR_CODES.INTERNAL_ERROR,

            severity: 'error',

            message: 'An unexpected engine error occurred.',

            retryable: true,

            context: {
                operation,

                details:
                    error instanceof Error
                        ? {
                              error: error.message,
                          }
                        : undefined,
            },
        };
    }

    private extractReport(error: unknown): ErrorReport | null {
        if (this.isErrorReport(error)) {
            return error;
        }

        if (error instanceof ClientError) {
            return error.report;
        }

        /*
         * Some JS/WASM boundaries can wrap
         * the actual exception under `error`.
         */
        if (error && typeof error === 'object') {
            const candidate = (error as Record<string, unknown>)['error'];

            if (this.isErrorReport(candidate)) {
                return candidate;
            }
        }

        return null;
    }

    private isErrorReport(value: unknown): value is ErrorReport {
        if (!value || typeof value !== 'object') {
            return false;
        }

        const object = value as Record<string, unknown>;

        return (
            typeof object['code'] === 'string' &&
            typeof object['severity'] === 'string' &&
            typeof object['message'] === 'string' &&
            typeof object['retryable'] === 'boolean'
        );
    }

    private withOperation(report: ErrorReport, operation?: string): ErrorReport {
        if (!operation) {
            return report;
        }

        return {
            ...report,

            context: {
                ...report.context,

                operation: report.context?.operation ?? operation,
            },
        };
    }

    private isWasmUnavailableError(error: Error): boolean {
        return (
            error.message.includes('WASM is not initialized') ||
            error.message.includes('Artemis WASM is not initialized') ||
            error.message.includes('WasmLoaderService.ready() called before init')
        );
    }

    private sendTelemetry(error: ClientError): void {
        const event: ArtemisErrorEvent = {
            incidentId: error.incidentId,

            code: error.report.code,

            severity: error.report.severity,

            retryable: error.report.retryable,

            timestamp: error.timestamp,

            context: error.report.context,
        };
    }
}
