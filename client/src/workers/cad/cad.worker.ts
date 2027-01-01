/// <reference lib="webworker" />
import { installWorkerHost } from '@core/workers/worker-host';
import { CAD_STEP_IMPORT_TASK } from '@app/plugins/cad/types/cad-worker.types';
import { importStep } from './cad-step-import.task';

installWorkerHost({ [CAD_STEP_IMPORT_TASK]: importStep });
