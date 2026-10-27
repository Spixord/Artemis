import { inject, Injectable } from '@angular/core';
import { BoxSelectGizmo } from './box-select.gizmo';
import {
    IOperationHandler,
    Operation,
    OperationBeginContext,
    OperationConfig,
    OperationDragContext,
} from '@core/tools/types/operation.types';
import { GizmoUpdateContext } from '@core/tools/types/gizmo.types';
import {
    BOX_SELECT_BEHAVIOR,
    BoxRect,
    BoxSelectOperationState,
} from '@core/tools/operations/geometry/box-select/box-select.types';

@Injectable()
export class BoxSelectOperationHandler implements IOperationHandler<
    OperationConfig,
    BoxSelectOperationState,
    BoxRect | null
> {
    readonly id = Operation.BOX_SELECT;
    readonly rearmOnComplete = true;

    private readonly behavior = inject(BOX_SELECT_BEHAVIOR);

    canExecute(context: OperationBeginContext): boolean {
        return this.behavior.canExecute(context);
    }

    createState(context: OperationBeginContext): BoxSelectOperationState {
        const p = context.surface.getLocalPoint(context.clientX, context.clientY);

        return {
            rect: { x0: p.x, y0: p.y, x1: p.x, y1: p.y },
            additive: this.behavior.isAdditive(context),
        };
    }

    createGizmo(): BoxSelectGizmo {
        return new BoxSelectGizmo();
    }

    onPointerDown(context: OperationBeginContext, state: BoxSelectOperationState): void {
        const p = context.surface.getLocalPoint(context.clientX, context.clientY);

        state.rect = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
        state.additive = this.behavior.isAdditive(context);
    }

    onPointerMove(context: OperationDragContext, state: BoxSelectOperationState): void {
        if (!state.rect) {
            return;
        }

        const p = context.surface.getLocalPoint(context.clientX, context.clientY);

        state.rect = { ...state.rect, x1: p.x, y1: p.y };
    }

    async onPointerUp(context: OperationDragContext, state: BoxSelectOperationState): Promise<BoxRect | null> {
        if (!state.rect || !context.isDragging) {
            return null;
        }

        const rect: BoxRect = {
            x0: Math.min(state.rect.x0, state.rect.x1),
            y0: Math.min(state.rect.y0, state.rect.y1),
            x1: Math.max(state.rect.x0, state.rect.x1),
            y1: Math.max(state.rect.y0, state.rect.y1),
        };

        await this.behavior.select(context, rect, state.additive);
        return rect;
    }

    getGizmoUpdateContext(context: OperationDragContext, state: BoxSelectOperationState): GizmoUpdateContext | null {
        if (!state.rect) {
            return null;
        }

        const size = context.surface.getSize();

        return {
            kind: 'screen-rect',
            ...state.rect,
            canvasWidth: size.width,
            canvasHeight: size.height,
            ...(context.surface.kind === 'viewport' ? { camera: context.surface.camera } : {}),
        };
    }

    cancel(_context: OperationBeginContext, state: BoxSelectOperationState): void {
        state.rect = null;
    }

    buildParams(_config: OperationConfig): null {
        return null;
    }
}
