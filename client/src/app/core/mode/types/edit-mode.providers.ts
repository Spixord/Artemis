import { Provider } from '@angular/core';
import { ViewportBoxSelectBehavior } from '@core/tools/operations/geometry/box-select/viewport-box-select.behavior';
import { BOX_SELECT_BEHAVIOR } from '@core/tools/operations/geometry/box-select/box-select.types';
import { provideBoxSelectOperation } from '@core/tools/operations/geometry/box-select/box-select.providers';

export function provideEditModeOperations(): Provider[] {
    return [
        ViewportBoxSelectBehavior,
        {
            provide: BOX_SELECT_BEHAVIOR,
            useExisting: ViewportBoxSelectBehavior,
        },
        ...provideBoxSelectOperation(),
    ];
}
