import { inject, Injectable, Injector } from '@angular/core';
import { GraphSessionService } from '@core/domains/node-graph/services/graph-session.service';

/**
 * Owns the one GraphSessionService instance shared by the pinned default Node
 * Graph tab and every viewport tab, so node-graph and viewport state is a single mutated object.
 *
 * Created eagerly via its own child injector the first time
 * anything asks for it, so there is no dependency on which tab mounts first.
 */
@Injectable({ providedIn: 'root' })
export class PrimaryGraphSessionRegistryService {
    private readonly childInjector = Injector.create({
        providers: [GraphSessionService],
        parent: inject(Injector),
    });

    readonly session: GraphSessionService = this.childInjector.get(GraphSessionService);
}
