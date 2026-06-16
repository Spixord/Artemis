import { Injectable } from '@angular/core';
import { IOperationHandler, OperationConfig } from '@core/tools/types/operation.types';

@Injectable({ providedIn: 'root' })
export class ToolOperationRegistryService {
    private readonly handlers = new Map<string, IOperationHandler<any, any, any>>();

    register<TConfig extends OperationConfig, TState, TResult>(
        operationId: string,
        handler: IOperationHandler<TConfig, TState, TResult>,
    ): void {
        this.handlers.set(operationId, handler as IOperationHandler<any, any, any>);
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
