import { ErrorReport } from '@core/errors/error.types';

export class ClientError extends Error {
    readonly timestamp: string;

    constructor(
        readonly report: ErrorReport,
        readonly incidentId: string,
        override readonly cause?: unknown,
    ) {
        super(report.message);

        this.name = 'ArtemisClientError';

        this.timestamp = new Date().toISOString();
    }
}
