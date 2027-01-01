import { Provider } from '@angular/core';
import { MaterialXDomainConfigService } from '@core/domains/materialx/services/materialx-domain-config.service';
import { MaterialXConnectionHandlerService } from '@core/domains/materialx/services/materialx-connection-handler.service';
import { MaterialXNodeOperationsService } from '@core/domains/materialx/services/graph/materialx-node-operations.service';
import { ShaderIntegrationService } from '@core/domains/materialx/services/graph/shader-integration.service';
import { MaterialXShaderService } from '@core/domains/materialx/services/materialx-shader.service';
import { MaterialXNodeRendererService } from '@core/domains/materialx/services/materialx-node-renderer.service';

export function provideMaterialXDomain(): Provider[] {
    return [
        MaterialXDomainConfigService,
        MaterialXConnectionHandlerService,
        MaterialXNodeOperationsService,
        ShaderIntegrationService,
        MaterialXShaderService,
        MaterialXNodeRendererService,
    ];
}
