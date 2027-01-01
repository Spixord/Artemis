import { inject, Injectable } from '@angular/core';
import { IDomainConfig } from '@core/domains/node-graph/types/node-graph.types';
import { ModelingTypeResolverService } from './modeling-type-resolver.service';
import { ModelingConnectionHandlerService } from './modeling-connection-handler.service';
import { ModelingNodeRendererService } from './modeling-node-renderer.service';
import { ModelingSocketColorsService } from './modeling-socket-colors.service';

@Injectable()
export class ModelingDomainConfigService {
    private typeResolver = inject(ModelingTypeResolverService);
    private connectionHandler = inject(ModelingConnectionHandlerService);
    private nodeRenderer = inject(ModelingNodeRendererService);
    private socketColors = inject(ModelingSocketColorsService);

    getConfig(): IDomainConfig {
        return {
            typeResolver: this.typeResolver,
            connectionHandler: this.connectionHandler,
            nodeRenderer: this.nodeRenderer,
            inputControlRenderers: new Map(),
            socketColorMap: this.socketColors.getColorMap(),
            allowSubgraphs: false,
        };
    }
}
