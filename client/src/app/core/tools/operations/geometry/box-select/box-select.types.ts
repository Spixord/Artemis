import { InjectionToken } from '@angular/core';
import {
    OperationBeginContext,
    OperationDragContext
} from '@core/tools/types/operation.types';

export type BoxRect = {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
};

export type BoxSelectOperationState = {
    rect: BoxRect | null;
    additive: boolean;
};

export type BoxSelectBehavior = {
    canExecute(context: OperationBeginContext): boolean;

    isAdditive(context: OperationBeginContext): boolean;

    select(
        context: OperationDragContext,
        rect: BoxRect,
        additive: boolean
    ): Promise<void> | void;
}

export const BOX_SELECT_BEHAVIOR =
    new InjectionToken<BoxSelectBehavior>('BOX_SELECT_BEHAVIOR');
