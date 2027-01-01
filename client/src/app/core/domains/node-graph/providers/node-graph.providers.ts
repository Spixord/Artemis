import { Provider } from '@angular/core';
import { GraphSessionService } from '@core/domains/node-graph/services/graph-session.service';
import { DomainRegistryService } from '@core/domains/node-graph/services/domain-registry.service';
import { ConnectionCoreService } from '@core/domains/node-graph/services/connection-core.service';
import { TapeExecutorService } from '@core/domains/node-graph/services/tape-executor.service';
import { DomainInitializerService } from '@core/domains/node-graph/services/domain-initializer.service';
import { CommandRegistryService } from '@services/core/command-registry.service';
import { SocketPositionService } from '@core/domains/node-graph/services/socket-position.service';
import { InteractionService } from '@core/domains/node-graph/services/interaction.service';
import { ViewportService } from '@core/domains/node-graph/services/viewport.service';
import { ConnectionRendererService } from '@core/domains/node-graph/services/connection-renderer.service';

export function provideNodeGraph(): Provider[] {
    return [
        GraphSessionService,
        DomainRegistryService,
        ConnectionCoreService,
        TapeExecutorService,
        DomainInitializerService,
        CommandRegistryService,
        SocketPositionService,
        InteractionService,
        ViewportService,
        ConnectionRendererService
    ];
}
