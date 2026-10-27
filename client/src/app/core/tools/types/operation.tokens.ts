import { InjectionToken } from '@angular/core';
import { IOperationHandler } from './operation.types';

export const OPERATION_HANDLERS = new InjectionToken<IOperationHandler<any, any, any, any>[]>('OPERATION_HANDLERS', {
    factory: () => [],
});
