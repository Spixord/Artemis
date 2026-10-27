import { Provider } from '@angular/core';
import { NodeGraphBoxSelectBehavior } from '@core/tools/operations/geometry/box-select/node-graph-box-select.behavior';
import { BOX_SELECT_BEHAVIOR } from '@core/tools/operations/geometry/box-select/box-select.types';
import { provideBoxSelectOperation } from '@core/tools/operations/geometry/box-select/box-select.providers';

export function provideNodeGraphOperations(): Provider[] {
    return [
        NodeGraphBoxSelectBehavior,
        {
            provide: BOX_SELECT_BEHAVIOR,
            useExisting: NodeGraphBoxSelectBehavior,
        },
        ...provideBoxSelectOperation(),
    ];
}
