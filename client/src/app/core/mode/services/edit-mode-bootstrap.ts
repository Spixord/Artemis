import { inject, Injectable } from '@angular/core';
import { ToolOperationRegistryService } from '@core/tools/services/tool-operation-registry.service';
import { Operation } from '@core/tools/types/operation.types';
import { BoxSelectOperationHandler } from '@core/domains/geometry/tools/box-select/box-select.handler';

@Injectable({ providedIn: 'root' })
export class EditModeOperationsBootstrap {
    private readonly toolOperationRegistryService = inject(ToolOperationRegistryService);

    constructor() {
        this.toolOperationRegistryService.register(Operation.BOX_SELECT, new BoxSelectOperationHandler());
    }
}
