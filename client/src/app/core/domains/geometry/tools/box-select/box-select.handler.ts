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
import { WasmLoaderService } from '@app/core/services/core/wasm-loader.service';

export type BoxRect = { x0: number; y0: number; x1: number; y1: number };

export type BoxSelectOperationState = {
    rect: BoxRect | null;
};

@Injectable({ providedIn: 'root' })
export class BoxSelectOperationHandler implements IOperationHandler<
    OperationConfig,
    BoxSelectOperationState,
    BoxRect | null
> {
    private readonly wasmLoaderService = inject(WasmLoaderService);

    readonly id = Operation.BOX_SELECT;
    readonly rearmOnComplete = true;

    canExecute(_: OperationBeginContext): boolean {
        return true;
    }

    createState(context: OperationBeginContext): BoxSelectOperationState {
        const p = this.toLocalPoint(context);
        return {
            rect: {
                x0: p.x,
                y0: p.y,
                x1: p.x,
                y1: p.y,
            },
        };
    }

    createGizmo(): BoxSelectGizmo {
        return new BoxSelectGizmo();
    }

    onPointerDown(context: OperationBeginContext, state: BoxSelectOperationState): void {
        const p = this.toLocalPoint(context);
        state.rect = {
            x0: p.x,
            y0: p.y,
            x1: p.x,
            y1: p.y,
        };
    }

    onPointerMove(context: OperationDragContext, state: BoxSelectOperationState): void {
        if (!state.rect) {
            return;
        }

        const p = this.toLocalPoint(context);
        state.rect.x1 = p.x;
        state.rect.y1 = p.y;
    }

    onPointerUp(context: OperationDragContext, state: BoxSelectOperationState): BoxRect | null {
        if (!state.rect || !context.isDragging) {
            return null; // single click
        }

        const r = state.rect;
        const x0 = Math.round(Math.min(r.x0, r.x1));
        const y0 = Math.round(Math.min(r.y0, r.y1));
        const x1 = Math.round(Math.max(r.x0, r.x1));
        const y1 = Math.round(Math.max(r.y0, r.y1));

        if (x1 - x0 < 2 || y1 - y0 < 2) {
            return null; // degenerate rect — treat as miss
        }

        this.wasmLoaderService.queueBoxSelectPick(x0, y0, x1, y1, context.shiftKey);
        void context.render();

        return { x0, y0, x1, y1 };
    }

    getGizmoUpdateContext(context: OperationDragContext, state: BoxSelectOperationState): GizmoUpdateContext | null {
        if (!state.rect) {
            return null;
        }

        const r = state.rect;
        return {
            kind: 'screen-rect',
            x0: r.x0,
            y0: r.y0,
            x1: r.x1,
            y1: r.y1,
            canvasWidth: context.canvas.width,
            canvasHeight: context.canvas.height,
            camera: context.camera,
        };
    }

    cancel(_: OperationBeginContext, __: BoxSelectOperationState): void {
        // no-op
    }

    buildParams(_: OperationConfig): null {
        return null;
    }

    private toLocalPoint(context: OperationBeginContext): { x: number; y: number } {
        const rect = context.canvas.getBoundingClientRect();

        const scaleX = rect.width > 0 ? context.canvas.width / rect.width : 1;
        const scaleY = rect.height > 0 ? context.canvas.height / rect.height : 1;

        const x = (context.clientX - rect.left) * scaleX;
        const y = (context.clientY - rect.top) * scaleY;

        return {
            x: Math.max(0, Math.min(context.canvas.width, x)),
            y: Math.max(0, Math.min(context.canvas.height, y)),
        };
    }
}
