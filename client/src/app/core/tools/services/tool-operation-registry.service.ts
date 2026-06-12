import { Injectable } from '@angular/core';
import { IGizmo } from '@core/tools/types/gizmo.types';
import { IOperationHandler } from '@core/tools/types/operation.types';

export type GizmoFactory = () => IGizmo | null;

@Injectable({ providedIn: 'root' })
export class ToolOperationRegistryService {
    private handlers = new Map<string, IOperationHandler>();
    private gizmoFactories = new Map<string, GizmoFactory>();

    register(operationId: string, handler: IOperationHandler, gizmoFactory: GizmoFactory): void {
        this.handlers.set(operationId, handler);
        this.gizmoFactories.set(operationId, gizmoFactory);
    }

    getHandler(operationId: string): IOperationHandler | null {
        return this.handlers.get(operationId) ?? null;
    }

    createGizmo(operationId: string): IGizmo | null {
        return this.gizmoFactories.get(operationId)?.() ?? null;
    }
}
