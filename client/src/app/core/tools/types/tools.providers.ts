import { Provider } from '@angular/core';
import { ToolRegistryService } from '@core/tools';
import { ToolOperationRegistryService } from '@core/tools/services/tool-operation-registry.service';
import { ToolOperationSessionService } from '@core/tools/services/tool-operation-session.service';
import { ToolGizmoManagerService } from '@core/tools/services/tool-gizmo-manager.service';

export function provideTools(): Provider[] {
    return [ToolRegistryService, ToolOperationRegistryService, ToolOperationSessionService, ToolGizmoManagerService];
}
