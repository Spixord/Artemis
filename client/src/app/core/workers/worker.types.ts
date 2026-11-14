export type WorkerKind = 'cad' | 'materialx';

export type WorkerDefinition = {
    kind: WorkerKind;
    maxInstances: number;
    cancellationGraceMs?: number;

    /**
     * Stateful workers must not be force-terminated simply
     * because an uninterruptible operation took too long.
     */
    terminateOnCancellationTimeout?: boolean;

    create: () => Worker;
};
