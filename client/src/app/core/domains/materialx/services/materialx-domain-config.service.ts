import { inject, Injectable } from '@angular/core';
import { IDomainConfig } from '@core/domains/node-graph/types/node-graph.types';
import { MaterialXTypeResolverService } from './materialx-type-resolver.service';
import { MaterialXConnectionHandlerService } from './materialx-connection-handler.service';
import { MaterialXNodeRendererService } from './materialx-node-renderer.service';
import { MaterialXInputRenderersService } from './materialx-input-renderers.service';
import { MaterialXSocketColorsService } from './materialx-socket-colors.service';

@Injectable()
export class MaterialXDomainConfigService {
    private typeResolver = inject(MaterialXTypeResolverService);
    private connectionHandler = inject(MaterialXConnectionHandlerService);
    private nodeRenderer = inject(MaterialXNodeRendererService);
    private inputRenderers = inject(MaterialXInputRenderersService);
    private socketColors = inject(MaterialXSocketColorsService);

    getConfig(): IDomainConfig {
        return {
            typeResolver: this.typeResolver,
            connectionHandler: this.connectionHandler,
            nodeRenderer: this.nodeRenderer,
            inputControlRenderers: this.inputRenderers.getRenderers(),
            socketColorMap: this.socketColors.getColorMap(),
            allowSubgraphs: true,
        };
    }
}
