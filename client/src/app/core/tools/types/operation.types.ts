import { GizmoUpdateContext, IGizmo } from './gizmo.types';
import { ToolOperationSurface } from '@core/tools/types/operation-surface.types';

export enum Operation {
    EXTRUDE = 'extrude',
    BOX_SELECT = 'box-select',
}

export type OperationConfig = Record<string, unknown>;

export type OperationBeginContext = {
    surface: ToolOperationSurface;
    pointerId: number;
    clientX: number;
    clientY: number;
    button: number;
    shiftKey: boolean;
    ctrlKey: boolean;
    metaKey: boolean;
};

export type ViewportOperationBeginContext = OperationBeginContext & {
    surface: Extract<ToolOperationSurface, { kind: 'viewport' }>;
};

export type NodeGraphOperationBeginContext = OperationBeginContext & {
    surface: Extract<ToolOperationSurface, { kind: 'node-graph' }>;
};

export type OperationDragContext<TContext extends OperationBeginContext = OperationBeginContext> = TContext & {
    startClientX: number;
    startClientY: number;
    deltaX: number;
    deltaY: number;
    isDragging: boolean;
};

export type ActiveOperationSession = {
    operationId: string;
    handler: IOperationHandler<any, any, any, any>;
    state: any;
    gizmo: IGizmo | null;
    beginContext: OperationBeginContext;
    startClientX: number;
    startClientY: number;
};

export type IOperationHandler<
    TConfig extends OperationConfig = OperationConfig,
    TState = unknown,
    TResult = unknown,
    TContext extends OperationBeginContext = OperationBeginContext,
> = {
    readonly id: string;
    readonly rearmOnComplete?: boolean;

    canExecute(context: TContext): boolean;
    createState(context: TContext, config?: TConfig): TState;

    createGizmo?(context: TContext, state: TState): IGizmo | null;

    onPointerDown?(context: TContext, state: TState): void;

    onPointerMove?(context: OperationDragContext<TContext>, state: TState, gizmo: IGizmo | null): void;

    onPointerUp?(
        context: OperationDragContext<TContext>,
        state: TState,
        gizmo: IGizmo | null,
    ): TResult | Promise<TResult> | void;

    getGizmoUpdateContext?(context: OperationDragContext<TContext>, state: TState): GizmoUpdateContext | null;

    cancel?(context: TContext, state: TState): void;

    buildParams(config: TConfig): unknown;
};
