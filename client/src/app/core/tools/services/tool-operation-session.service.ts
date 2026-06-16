import { inject, Injectable } from '@angular/core';
import { Subject } from 'rxjs';
import { CameraControlsService } from '@services/core/camera-controls.service';
import { ToolOperationRegistryService } from './tool-operation-registry.service';
import {
    ActiveOperationSession,
    IOperationHandler,
    OperationBeginContext,
    OperationDragContext,
} from '@core/tools/types/operation.types';
import { IGizmo } from '@core/tools/types/gizmo.types';

@Injectable({ providedIn: 'root' })
export class ToolOperationSessionService {
    private static readonly DRAG_THRESHOLD_PX = 5;

    private armedOperationId: string | null = null;
    private activeSession: ActiveOperationSession | null = null;

    private readonly completedSubject = new Subject<{ operationId: string; result: unknown }>();
    readonly completed$ = this.completedSubject.asObservable();

    private readonly toolOperationRegistryService = inject(ToolOperationRegistryService);
    private readonly cameraControlsService = inject(CameraControlsService);

    arm(operationId: string): void {
        this.armedOperationId = operationId;
    }

    disarm(): void {
        this.armedOperationId = null;
    }

    isArmed(operationId?: string): boolean {
        if (operationId) {
            return this.armedOperationId === operationId;
        }
        return this.armedOperationId !== null;
    }

    isActive(): boolean {
        return this.activeSession !== null;
    }

    getHandler(operationId: string): IOperationHandler<any, any, any> | null {
        return this.toolOperationRegistryService.getHandler(operationId);
    }

    pointerDown(context: OperationBeginContext): boolean {
        if (this.activeSession || !this.armedOperationId) {
            return false;
        }

        const handler = this.toolOperationRegistryService.getHandler(this.armedOperationId);
        if (!handler || !handler.canExecute(context)) {
            return false;
        }

        const state = handler.createState(context);
        const gizmo = handler.createGizmo?.(context, state) ?? null;

        if (gizmo) {
            const obj = gizmo.getObject();
            if (obj) {
                context.scene.add(obj);
            }
        }

        this.activeSession = {
            operationId: this.armedOperationId,
            handler,
            state,
            gizmo,
            beginContext: context,
            startClientX: context.clientX,
            startClientY: context.clientY,
        };

        this.armedOperationId = null;
        this.setViewportInteractionEnabled(context.viewportId, false);

        handler.onPointerDown?.(context, state);
        return true;
    }

    pointerMove(context: OperationBeginContext): boolean {
        const session = this.activeSession;
        if (!session) {
            return false;
        }

        const dragContext = this.buildDragContext(session, context);

        session.handler.onPointerMove?.(dragContext, session.state, session.gizmo);

        const gizmoUpdate = session.handler.getGizmoUpdateContext?.(dragContext, session.state);
        if (gizmoUpdate && session.gizmo?.update) {
            session.gizmo.update(gizmoUpdate);
        }

        if (session.gizmo?.updateFacing) {
            session.gizmo.updateFacing(context.camera);
        }

        return true;
    }

    async pointerUp(context: OperationBeginContext): Promise<boolean> {
        const session = this.activeSession;
        if (!session) {
            return false;
        }

        const dragContext = this.buildDragContext(session, context);
        const result = await session.handler.onPointerUp?.(dragContext, session.state, session.gizmo);

        if (typeof result !== 'undefined') {
            this.completedSubject.next({
                operationId: session.operationId,
                result,
            });
        }

        this.cleanupSession(context.viewportId, session.gizmo);
        return true;
    }

    cancelActive(): void {
        const session = this.activeSession;
        if (session) {
            session.handler.cancel?.(session.beginContext, session.state);
            this.cleanupSession(session.beginContext.viewportId, session.gizmo);
            return;
        }

        this.armedOperationId = null;
    }

    private buildDragContext(session: ActiveOperationSession, context: OperationBeginContext): OperationDragContext {
        const deltaX = context.clientX - session.startClientX;
        const deltaY = context.clientY - session.startClientY;
        const isDragging =
            deltaX * deltaX + deltaY * deltaY >
            ToolOperationSessionService.DRAG_THRESHOLD_PX * ToolOperationSessionService.DRAG_THRESHOLD_PX;

        return {
            ...context,
            startClientX: session.startClientX,
            startClientY: session.startClientY,
            deltaX,
            deltaY,
            isDragging,
        };
    }

    private cleanupSession(viewportId: number, gizmo: IGizmo | null): void {
        this.disposeGizmo(gizmo);
        this.activeSession = null;
        this.setViewportInteractionEnabled(viewportId, true);
    }

    private disposeGizmo(gizmo: IGizmo | null): void {
        const obj = gizmo?.getObject();
        obj?.removeFromParent();
        gizmo?.dispose();
    }

    private setViewportInteractionEnabled(viewportId: number, enabled: boolean): void {
        const controls = this.cameraControlsService.getControls(viewportId);
        if (controls) {
            controls.enabled = enabled;
        }
    }
}
