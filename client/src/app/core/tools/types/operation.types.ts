import * as THREE from 'three';
import { GizmoUpdateContext, IGizmo } from './gizmo.types';

export enum Operation {
    EXTRUDE = 'extrude',
    BOX_SELECT = 'box-select',
}

export type ActiveOperationSession = {
    operationId: string;
    handler: IOperationHandler<any, any, any>;
    state: any;
    gizmo: IGizmo | null;
    beginContext: OperationBeginContext;
    startClientX: number;
    startClientY: number;
};

export type OperationConfig = Record<string, unknown>;

export type OperationBeginContext = {
    viewportId: number;
    scene: THREE.Scene;
    camera: THREE.Camera;
    canvas: HTMLCanvasElement;
    pointerId: number;
    clientX: number;
    clientY: number;
    shiftKey: boolean;
    render: () => Promise<void>;
};

export type OperationDragContext = OperationBeginContext & {
    startClientX: number;
    startClientY: number;
    deltaX: number;
    deltaY: number;
    isDragging: boolean;
};

export type IOperationHandler<
    TConfig extends OperationConfig = OperationConfig,
    TState = unknown,
    TResult = unknown,
> = {
    readonly id: string;
    readonly rearmOnComplete?: boolean;

    canExecute(context: OperationBeginContext): boolean;
    createState(context: OperationBeginContext, config?: TConfig): TState;

    createGizmo?(context: OperationBeginContext, state: TState): IGizmo | null;
    onPointerDown?(context: OperationBeginContext, state: TState): void;
    onPointerMove?(context: OperationDragContext, state: TState, gizmo: IGizmo | null): void;
    onPointerUp?(context: OperationDragContext, state: TState, gizmo: IGizmo | null): TResult | Promise<TResult> | void;
    getGizmoUpdateContext?(context: OperationDragContext, state: TState): GizmoUpdateContext | null;
    cancel?(context: OperationBeginContext, state: TState): void;

    buildParams(config: TConfig): unknown;
};
