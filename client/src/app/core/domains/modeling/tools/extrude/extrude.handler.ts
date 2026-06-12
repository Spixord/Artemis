import { IOperationHandler, OperationConfig, OperationContext } from '@core/tools/types/operation.types';

export class ExtrudeOperationHandler implements IOperationHandler {
    canExecute(ctx: OperationContext): boolean {
        return !!ctx.wasmHandle;
    }

    buildParams(cfg: OperationConfig): any {
        return { distance: cfg.distance ?? 0, mode: 'VertexNormal', create_caps: true, merge_distance: 0.0001 };
    }
}
