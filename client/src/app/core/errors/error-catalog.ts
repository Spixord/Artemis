export type ErrorDescriptor = {
    title: string;
    description?: string;
    defaultAction?: string;
    showRetry: boolean;
    showIncidentId: boolean;
};

export const ERROR_CATALOG: Record<string, ErrorDescriptor> = {
    'ART-INIT-001': {
        title: 'Plugin system failed to initialize',
        description: 'Artemis could not initialize its plugin system.',
        defaultAction: 'Reload the editor. If the problem persists, contact support.',
        showRetry: false,
        showIncidentId: true,
    },

    'ART-INIT-002': {
        title: 'Graphics engine failed to initialize',
        description: 'Artemis could not initialize the graphics engine.',
        defaultAction: 'Reload the editor and verify that WebGPU is available.',
        showRetry: true,
        showIncidentId: true,
    },

    'ART-REG-001': {
        title: 'Node operation unavailable',
        description: 'The requested node operation is not available.',
        showRetry: false,
        showIncidentId: true,
    },

    'ART-REG-002': {
        title: 'Plugin registry conflict',
        description: 'Two node definitions use the same runtime opcode.',
        defaultAction: 'Restart the editor. If the problem persists, contact support.',
        showRetry: false,
        showIncidentId: true,
    },

    'ART-PLG-001': {
        title: 'Plugin could not be loaded',
        defaultAction: 'Reload the editor or disable the affected plugin.',
        showRetry: true,
        showIncidentId: true,
    },

    'ART-PLG-002': {
        title: 'Plugin node failed',
        description: 'A plugin node could not complete its operation.',
        showRetry: true,
        showIncidentId: true,
    },

    'ART-PLG-003': {
        title: 'Plugin returned invalid data',
        showRetry: false,
        showIncidentId: true,
    },

    'ART-GRAPH-001': {
        title: 'Graph could not be loaded',
        showRetry: false,
        showIncidentId: true,
    },

    'ART-GRAPH-002': {
        title: 'Graph compilation failed',
        showRetry: false,
        showIncidentId: true,
    },

    'ART-GRAPH-003': {
        title: 'Invalid graph connection',
        showRetry: false,
        showIncidentId: true,
    },

    'ART-EXEC-001': {
        title: 'Graph execution failed',
        showRetry: true,
        showIncidentId: true,
    },

    'ART-EXEC-002': {
        title: 'Engine execution error',
        defaultAction: 'Reload the editor. If the problem persists, report the incident ID.',
        showRetry: true,
        showIncidentId: true,
    },

    'ART-GPU-001': {
        title: 'Graphics engine is unavailable',
        showRetry: true,
        showIncidentId: true,
    },

    'ART-GPU-002': {
        title: 'Graphics operation failed',
        showRetry: true,
        showIncidentId: true,
    },

    'ART-GPU-003': {
        title: 'Invalid graphics resource',
        showRetry: false,
        showIncidentId: true,
    },

    'ART-RES-001': {
        title: 'Resource not found',
        showRetry: false,
        showIncidentId: true,
    },

    'ART-RES-002': {
        title: 'Invalid resource',
        showRetry: false,
        showIncidentId: true,
    },

    'ART-SCENE-001': {
        title: 'Scene object no longer exists',
        showRetry: false,
        showIncidentId: false,
    },

    'ART-SCENE-002': {
        title: 'Object could not be moved',
        showRetry: false,
        showIncidentId: false,
    },

    'ART-SCENE-003': {
        title: 'Invalid hierarchy move',
        description: 'A collection cannot be moved into its own hierarchy.',
        showRetry: false,
        showIncidentId: false,
    },

    'ART-SCENE-004': {
        title: 'Invalid mesh attachment',
        showRetry: false,
        showIncidentId: false,
    },

    'ART-RENDER-001': {
        title: 'Rendering failed',
        showRetry: true,
        showIncidentId: true,
    },

    'ART-RENDER-002': {
        title: 'Render pipeline failed',
        showRetry: true,
        showIncidentId: true,
    },

    'ART-MAT-001': {
        title: 'Material operation failed',
        showRetry: true,
        showIncidentId: true,
    },

    'ART-MAT-002': {
        title: 'Material shader failed',
        showRetry: true,
        showIncidentId: true,
    },

    'ART-WASM-001': {
        title: 'Invalid engine request',
        showRetry: false,
        showIncidentId: true,
    },

    'ART-WASM-002': {
        title: 'Engine API unavailable',
        defaultAction: 'Reload the editor.',
        showRetry: true,
        showIncidentId: true,
    },

    'ART-INTERNAL-001': {
        title: 'Unexpected engine error',
        defaultAction: 'Reload the editor. If the problem persists, report the incident ID.',
        showRetry: true,
        showIncidentId: true,
    },
};
