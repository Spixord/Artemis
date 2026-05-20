import { inject, Injectable } from '@angular/core';
import { IDomainConfig } from '@core/domains/node-graph/types/node-graph.types';
import { GeometryTypeResolverService } from './geometry-type-resolver.service';
import { GeometryConnectionHandlerService } from './geometry-connection-handler.service';
import { GeometryNodeRendererService } from './geometry-node-renderer.service';
import { GeometryInputRenderersService } from './geometry-input-renderers.service';
import { GeometrySocketColorsService } from './geometry-socket-colors.service';

@Injectable({ providedIn: 'root' })
export class GeometryDomainConfigService {
  private typeResolver = inject(GeometryTypeResolverService);
  private connectionHandler = inject(GeometryConnectionHandlerService);
  private nodeRenderer = inject(GeometryNodeRendererService);
  private inputRenderers = inject(GeometryInputRenderersService);
  private socketColors = inject(GeometrySocketColorsService);

  getConfig(): IDomainConfig {
    return {
      typeResolver: this.typeResolver,
      connectionHandler: this.connectionHandler,
      nodeRenderer: this.nodeRenderer,
      inputControlRenderers: this.inputRenderers.getRenderers(),
      socketColorMap: this.socketColors.getColorMap(),
      allowSubgraphs: false,
    };
  }
}
