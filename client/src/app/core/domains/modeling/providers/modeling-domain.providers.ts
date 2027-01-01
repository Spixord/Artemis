import { Provider } from '@angular/core';
import { ModelingDomainConfigService } from '@core/domains/modeling/services/model-domain-config.service';
import { ModelingConnectionHandlerService } from '@core/domains/modeling/services/modeling-connection-handler.service';
import { ModelingNodeRendererService } from '@core/domains/modeling/services/modeling-node-renderer.service';
import { ModelingGraphBootstrapService } from '@core/domains/modeling/services/modeling-graph-bootstrap.service';

export function provideModelingDomain(): Provider[] {
    return [
        ModelingDomainConfigService,
        ModelingConnectionHandlerService,
        ModelingNodeRendererService,
        ModelingGraphBootstrapService,
    ];
}
