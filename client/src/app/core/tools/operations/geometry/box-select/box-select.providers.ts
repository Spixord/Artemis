import { Provider } from '@angular/core';
import { OPERATION_HANDLERS } from '@core/tools/types/operation.tokens';
import { BoxSelectOperationHandler } from './box-select.handler';

export function provideBoxSelectOperation(): Provider[] {
    return [
        BoxSelectOperationHandler,
        {
            provide: OPERATION_HANDLERS,
            useExisting: BoxSelectOperationHandler,
            multi: true,
        },
    ];
}
