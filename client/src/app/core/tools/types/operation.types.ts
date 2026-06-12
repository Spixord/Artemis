import { OverlayType } from '@core/domains/modeling/types/overlay-mode.types';

export enum EditOperation {
    EXTRUDE = 'extrude',
}

export type OperationConfig = {
    distance: number;
    [key: string]: any;
};

export type OperationContext = {
    wasmHandle: number;
    selectionType: OverlayType;
};

export type IOperationHandler = {
    canExecute(context: OperationContext): boolean;
    buildParams(config: OperationConfig): any;
};
