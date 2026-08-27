import { Provider } from '@angular/core';
import { provideBoxSelectOperation } from '@core/domains/geometry/tools/box-select/box-select.providers';

export function provideEditModeOperations(): Provider[] {
    return [
        ...provideBoxSelectOperation(),
    ];
}
