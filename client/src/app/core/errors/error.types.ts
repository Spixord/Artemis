export type ErrorSeverity = 'warning' | 'error' | 'fatal';

export type ErrorContext = {
    subsystem?: string;
    operation?: string;
    plugin_id?: string;
    node_id?: number;
    opcode?: number;
    details?: Record<string, string>;
};

export type ErrorReport = {
    code: string;
    severity: ErrorSeverity;
    message: string;
    retryable: boolean;
    context: ErrorContext;
};
