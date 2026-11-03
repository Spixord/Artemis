import { WorkerTaskHandler } from '@core/workers/worker-handler.types';

export type InfrastructureSelfTestPayload = {
    iterations?: number;
    chunkSize?: number;
};

export type InfrastructureSelfTestResult = {
    iterations: number;
    checksum: number;
};

/**
 * A cancellable smoke-test task. It deliberately yields between chunks so the
 * worker event loop can receive CANCEL messages. Replace with real handlers later.
 */
export const infrastructureSelfTestHandler: WorkerTaskHandler<
    InfrastructureSelfTestPayload,
    InfrastructureSelfTestResult
> = async (payload, context) => {
    const iterations = clampInteger(payload.iterations ?? 2_000_000, 1, 50_000_000);
    const chunkSize = clampInteger(payload.chunkSize ?? 25_000, 1_000, 250_000);
    let checksum = 0;

    for (let start = 0; start < iterations; start += chunkSize) {
        if (context.signal.aborted) {
            throw new DOMException('The worker task was cancelled.', 'AbortError');
        }

        const end = Math.min(start + chunkSize, iterations);
        for (let index = start; index < end; index++) {
            // eslint-disable-next-line no-bitwise
            checksum = (checksum + Math.imul(index + 1, 2654435761)) >>> 0;
        }

        context.reportProgress({
            phase: 'SELF_TEST',
            message: 'Running worker infrastructure self-test',
            completed: end,
            total: iterations,
            percentage: (end / iterations) * 100,
        });

        // Yield to the worker event loop so cooperative cancellation can be received.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }

    return {
        value: {
            iterations,
            checksum,
        },
    };
};

function clampInteger(value: number, min: number, max: number): number {
    if (!Number.isFinite(value)) {
        return min;
    }
    return Math.min(max, Math.max(min, Math.floor(value)));
}
