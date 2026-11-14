/// <reference lib="webworker" />
import { installWorkerHost } from '@core/workers/worker-host';
import { MX_TASK } from './materialx-worker.types';
import {
    assignTask,
    bindIdsTask,
    exportTask,
    generateTask,
    graphOpTask,
    importTask,
    initTask,
    setupLightsTask,
} from './materialx-tasks';

installWorkerHost({
    [MX_TASK.INIT]: initTask,
    [MX_TASK.SETUP_LIGHTS]: setupLightsTask,
    [MX_TASK.GENERATE]: generateTask,
    [MX_TASK.ASSIGN]: assignTask,
    [MX_TASK.GRAPH_OP]: graphOpTask,
    [MX_TASK.EXPORT]: exportTask,
    [MX_TASK.IMPORT]: importTask,
    [MX_TASK.BIND_IDS]: bindIdsTask,
});
