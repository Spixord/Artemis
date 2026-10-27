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
import { ToolOperationSurface } from '@core/tools/types/operation-surface.types';

@Injectable()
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

    isActiveForSurface(surfaceId: string): boolean {
        return this.activeSession?.beginContext.surface.id === surfaceId;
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
            this.mountGizmo(gizmo, context.surface);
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
        context.surface.setInteractionEnabled(false);

        handler.onPointerDown?.(context, state);
        return true;
    }

    pointerMove(context: OperationBeginContext): boolean {
        const session = this.activeSession;
        if (!session) {
            return false;
        }

        if (
            context.surface.id !== session.beginContext.surface.id ||
            context.pointerId !== session.beginContext.pointerId
        ) {
            return false;
        }

        const dragContext = this.buildDragContext(session, context);

        session.handler.onPointerMove?.(dragContext, session.state, session.gizmo);

        const gizmoUpdate = session.handler.getGizmoUpdateContext?.(dragContext, session.state);
        if (gizmoUpdate && session.gizmo?.update) {
            session.gizmo.update(gizmoUpdate);
        }

        if (session.gizmo?.updateFacing && context.surface.kind === 'viewport') {
            session.gizmo.updateFacing(context.surface.camera);
        }

        return true;
    }

    async pointerUp(context: OperationBeginContext): Promise<boolean> {
        const session = this.activeSession;
        if (!session) {
            return false;
        }

        if (
            context.surface.id !== session.beginContext.surface.id ||
            context.pointerId !== session.beginContext.pointerId
        ) {
            return false;
        }

        let completedSuccessfully = false;
        const shouldRearm = !!session.handler.rearmOnComplete;

        try {
            const dragContext = this.buildDragContext(session, context);

            const result = await session.handler.onPointerUp?.(dragContext, session.state, session.gizmo);

            if (typeof result !== 'undefined') {
                this.completedSubject.next({
                    operationId: session.operationId,
                    result,
                });
            }

            completedSuccessfully = true;
        } finally {
            this.cleanupSession(session);
        }

        if (completedSuccessfully && shouldRearm) {
            this.armedOperationId = session.operationId;
        }

        return true;
    }

    cancelActive(): void {
        // Cancels an armed tool even if pointer interaction has not started.
        this.armedOperationId = null;

        const session = this.activeSession;
        if (!session) {
            return;
        }

        this.cancelSession(session);
    }

    cancelActiveForSurface(surfaceId: string): void {
        const session = this.activeSession;

        if (!session || session.beginContext.surface.id !== surfaceId) {
            return;
        }

        this.cancelSession(session);
    }

    private cancelSession(session: ActiveOperationSession): void {
        if (this.activeSession !== session) {
            return;
        }

        try {
            session.handler.cancel?.(session.beginContext, session.state);
        } finally {
            this.cleanupSession(session);
        }
    }

    private cleanupSession(session: ActiveOperationSession): void {
        // Avoid cleaning up the same session twice.
        if (this.activeSession !== session) {
            return;
        }

        this.activeSession = null;

        try {
            this.disposeGizmo(session.gizmo);
        } finally {
            session.beginContext.surface.setInteractionEnabled(true);
        }
    }

    private disposeGizmo(gizmo: IGizmo | null): void {
        if (!gizmo) {
            return;
        }

        gizmo.unmount?.();
        gizmo.getObject()?.removeFromParent();
        gizmo.dispose();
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

    private mountGizmo(gizmo: IGizmo, surface: ToolOperationSurface): void {
        if (gizmo.mount) {
            gizmo.mount(surface);
            return;
        }

        // Legacy world-space gizmos remain supported on the viewport.
        if (surface.kind === 'viewport') {
            const object = gizmo.getObject();
            if (object) {
                surface.scene.add(object);
            }
            return;
        }

        if (gizmo.getObject()) {
            throw new Error(`Gizmo ${gizmo.constructor.name} requires a viewport surface`);
        }
    }
}
