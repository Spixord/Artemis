import { inject, Injectable } from '@angular/core';
import { OperationBeginContext, OperationDragContext } from '@core/tools/types/operation.types';
import { GraphSessionService } from '@core/domains/node-graph/services/graph-session.service';
import { BoxRect, BoxSelectBehavior } from '@core/tools/operations/geometry/box-select/box-select.types';

@Injectable()
export class NodeGraphBoxSelectBehavior implements BoxSelectBehavior {
    private readonly graphSessionService = inject(GraphSessionService);

    canExecute(context: OperationBeginContext): boolean {
        return context.surface.kind === 'node-graph';
    }

    isAdditive(context: OperationBeginContext): boolean {
        // Shift is already used for panning in the graph editor.
        return context.ctrlKey || context.metaKey;
    }

    select(context: OperationDragContext, rect: BoxRect, additive: boolean): void {
        const surface = context.surface;

        if (surface.kind !== 'node-graph') {
            return;
        }

        // Avoid applying the result to another graph if the active graph
        // changed during the drag.
        if (this.graphSessionService.currentGraph.id !== surface.graphKey) {
            return;
        }

        const bounds = surface.element.getBoundingClientRect();

        const left = bounds.left + rect.x0;
        const right = bounds.left + rect.x1;
        const top = bounds.top + rect.y0;
        const bottom = bounds.top + rect.y1;

        const ids = Array.from(surface.container.querySelectorAll<HTMLElement>('[data-node-id]'))
            .filter((element) => {
                const r = element.getBoundingClientRect();

                return r.right >= left && r.left <= right && r.bottom >= top && r.top <= bottom;
            })
            .map((element) => Number(element.dataset['nodeId']))
            .filter(Number.isSafeInteger);

        this.graphSessionService.selectNodes(ids, additive);
    }
}
