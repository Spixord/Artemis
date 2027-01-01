import { InjectionToken } from '@angular/core';
import { GraphSessionService } from '@core/domains/node-graph/services/graph-session.service';

/**
 * Set per-tab by WorkspaceContainerComponent for the two tab kinds that must
 * share one cursor (pinned Node Graph tab, viewport tabs). Defaults to null,
 * meaning "use your own independent session" - the normal case for every
 * other tab, including non-pinned Node Graph tabs.
 */
export const SHARED_GRAPH_SESSION = new InjectionToken<GraphSessionService | null>('SHARED_GRAPH_SESSION', {
    providedIn: 'root',
    factory: () => null,
});
