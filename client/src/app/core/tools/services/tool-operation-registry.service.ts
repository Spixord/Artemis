import { inject, Injectable } from '@angular/core';
import { OPERATION_HANDLERS } from '@core/tools/types/operation.tokens';
import { IOperationHandler, OperationConfig } from '@core/tools/types/operation.types';

@Injectable()
export class ToolOperationRegistryService {
    private readonly handlers = new Map<string, IOperationHandler<any, any, any, any>>();

    private readonly operationHandlers = inject(OPERATION_HANDLERS, { optional: true }) ?? [];

    constructor() {
        for (const handler of this.operationHandlers) {
            this.register(handler.id, handler);
        }
    }

    register(operationId: string, handler: IOperationHandler<any, any, any>): void {
        this.handlers.set(operationId, handler);
    }

    getHandler<TConfig extends OperationConfig = OperationConfig, TState = any, TResult = any>(
        operationId: string,
    ): IOperationHandler<TConfig, TState, TResult> | null {
        return (this.handlers.get(operationId) as IOperationHandler<TConfig, TState, TResult> | undefined) ?? null;
    }

    has(operationId: string): boolean {
        return this.handlers.has(operationId);
    }

    clear(): void {
        this.handlers.clear();
    }
}
