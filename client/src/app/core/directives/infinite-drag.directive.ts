import { DOCUMENT } from '@angular/common';
import { DestroyRef, Directive, ElementRef, inject, input, output, Renderer2 } from '@angular/core';

import { InfiniteDragEndReason, InfiniteDragMove, InfiniteDragStart } from './infinite-drag.types';

@Directive({
    selector: '[artemisInfiniteDrag]',
    standalone: true,
})
export class InfiniteDragDirective {
    /**
     * Mouse buttons which participate in infinite dragging.
     *
     * 0 = left
     * 1 = middle
     * 2 = right
     */
    readonly buttons = input<readonly number[]>([0], {
        alias: 'appInfiniteDragButtons',
    });

    /**
     * Distance in CSS pixels before a drag begins.
     *
     * 0 = begin immediately.
     */
    readonly thresholdPx = input(0, {
        alias: 'appInfiniteDragThresholdPx',
    });

    /**
     * Buttons which bypass the threshold.
     *
     * Useful for viewport navigation:
     * middle/right can immediately enter camera navigation,
     * while left remains click-vs-drag sensitive.
     */
    readonly immediateButtons = input<readonly number[]>([], {
        alias: 'appInfiniteDragImmediateButtons',
    });

    /**
     * Optional consumer-side guard.
     *
     * This is evaluated at the moment the drag is about to start.
     */
    readonly canStart = input<((event: InfiniteDragStart) => boolean) | null>(null, {
        alias: 'appInfiniteDragCanStart',
    });

    readonly dragStarted = output<InfiniteDragStart>();
    readonly dragMoved = output<InfiniteDragMove>();
    readonly dragEnded = output<InfiniteDragEndReason>();

    private readonly host = inject(ElementRef<HTMLElement>);

    private readonly renderer = inject(Renderer2);

    private readonly document = inject(DOCUMENT);

    private readonly destroyRef = inject(DestroyRef);

    private active = false;
    private dragging = false;

    private pointerId: number | null = null;
    private button = -1;

    private startX = 0;
    private startY = 0;

    private mode: 'idle' | 'capture' | 'locked' = 'idle';

    private ignoreNextLockedMove = false;

    private readonly cleanup: (() => void)[] = [];

    constructor() {
        /*
         * Capture phase is intentional.
         *
         * Your Three.js canvas is a child of this Angular host.
         * This lets the directive intercept the camera gesture before
         * OrbitControls receives it.
         */
        this.cleanup.push(
            this.renderer.listen(this.host.nativeElement, 'pointerdown', this.onPointerDown, {
                capture: true,
                passive: false,
            }),
        );

        this.cleanup.push(
            this.renderer.listen(this.host.nativeElement, 'pointermove', this.onPointerMove, {
                capture: true,
                passive: false,
            }),
        );

        this.cleanup.push(
            this.renderer.listen(this.host.nativeElement, 'pointerup', this.onPointerUp, {
                capture: true,
                passive: false,
            }),
        );

        this.cleanup.push(
            this.renderer.listen(this.host.nativeElement, 'pointercancel', this.onPointerCancel, {
                capture: true,
                passive: false,
            }),
        );

        this.cleanup.push(
            this.renderer.listen(this.document, 'mousemove', this.onMouseMove, {
                passive: true,
            }),
        );

        this.cleanup.push(this.renderer.listen(this.document, 'pointerlockchange', this.onPointerLockChange));

        this.cleanup.push(this.renderer.listen(this.document, 'pointerlockerror', this.onPointerLockError));

        this.cleanup.push(this.renderer.listen(window, 'blur', this.onWindowBlur));

        this.cleanup.push(this.renderer.listen(this.document, 'visibilitychange', this.onVisibilityChange));

        this.destroyRef.onDestroy(() => {
            this.cleanup.forEach((remove) => remove());
            this.cleanup.length = 0;

            this.finish('destroy');
        });
    }

    private onPointerDown = (event: PointerEvent): void => {
        if (this.active) {
            return;
        }

        if (event.pointerType !== 'mouse') {
            return;
        }

        if (!this.buttons().includes(event.button)) {
            return;
        }

        this.active = true;
        this.dragging = false;

        this.pointerId = event.pointerId;
        this.button = event.button;

        this.startX = event.clientX;
        this.startY = event.clientY;

        this.mode = 'capture';

        /*
         * Capture the pointer immediately.
         *
         * For a left click this does not prevent the normal click/selection
         * path because we have not started the actual drag yet.
         */
        this.capturePointer(event);

        const shouldStartImmediately = this.thresholdPx() <= 0 || this.immediateButtons().includes(event.button);

        if (shouldStartImmediately) {
            this.beginDrag(event);
        }
    };

    private onPointerMove = (event: PointerEvent): void => {
        if (!this.active) {
            return;
        }

        if (this.pointerId !== event.pointerId) {
            return;
        }

        /*
         * Before drag activation, determine whether the pointer has crossed
         * the configured threshold.
         */
        if (!this.dragging) {
            const dx = event.clientX - this.startX;

            const dy = event.clientY - this.startY;

            const distanceSquared = dx * dx + dy * dy;

            const threshold = this.thresholdPx();

            if (distanceSquared < threshold * threshold) {
                return;
            }

            this.beginDrag(event);

            /*
             * Don't emit the threshold-crossing delta.
             * This avoids a discontinuity during the transition from
             * absolute pointer coordinates to Pointer Lock movement.
             */
            return;
        }

        /*
         * Once we're in a drag, this interaction owns the pointer stream.
         */
        event.preventDefault();
        event.stopPropagation();

        if (this.mode === 'capture') {
            this.emitMove(event.movementX, event.movementY, event);
        }
    };

    private beginDrag(event: PointerEvent): void {
        if (this.dragging) {
            return;
        }

        const startEvent: InfiniteDragStart = {
            pointerId: event.pointerId,
            button: this.button,
            pointerType: event.pointerType,
            clientX: event.clientX,
            clientY: event.clientY,
            shiftKey: event.shiftKey,
            ctrlKey: event.ctrlKey,
            altKey: event.altKey,
            metaKey: event.metaKey,
        };

        const guard = this.canStart();

        if (guard && !guard(startEvent)) {
            this.resetPending();
            return;
        }

        this.dragging = true;

        event.preventDefault();
        event.stopPropagation();

        this.dragStarted.emit(startEvent);

        this.requestPointerLock();
    }

    private capturePointer(event: PointerEvent): void {
        try {
            this.host.nativeElement.setPointerCapture(event.pointerId);
        } catch {
            // Pointer capture may have already been established/released.
        }
    }

    private requestPointerLock(): void {
        const element = this.host.nativeElement as HTMLElement & {
            requestPointerLock?: (options?: { unadjustedMovement?: boolean }) => Promise<void> | void;
        };

        if (!element.requestPointerLock) {
            return;
        }

        try {
            const result = element.requestPointerLock({
                unadjustedMovement: true,
            });

            if (result && typeof result.catch === 'function') {
                void result.catch((error: unknown) => {
                    /*
                     * If raw movement isn't supported,
                     * retry normal Pointer Lock.
                     */
                    if (error instanceof DOMException && error.name === 'NotSupportedError') {
                        this.requestNormalPointerLock(element);
                        return;
                    }

                    /*
                     * Pointer Capture remains our fallback.
                     */
                });
            }
        } catch {
            /*
             * Pointer Capture remains active.
             */
        }
    }

    private requestNormalPointerLock(
        element: HTMLElement & {
            requestPointerLock?: () => Promise<void> | void;
        },
    ): void {
        try {
            const result = element.requestPointerLock?.();

            if (result && typeof result.catch === 'function') {
                void result.catch(() => {
                    // Pointer capture fallback.
                });
            }
        } catch {
            // Pointer capture fallback.
        }
    }

    private onMouseMove = (event: MouseEvent): void => {
        if (!this.active || !this.dragging || this.mode !== 'locked') {
            return;
        }

        if (this.document.pointerLockElement !== this.host.nativeElement) {
            return;
        }

        /*
         * Ignore the first sample after entering Pointer Lock.
         */
        if (this.ignoreNextLockedMove) {
            this.ignoreNextLockedMove = false;
            return;
        }

        this.emitMove(event.movementX, event.movementY, event);
    };

    private emitMove(deltaX: number, deltaY: number, event: MouseEvent | PointerEvent): void {
        if (deltaX === 0 && deltaY === 0) {
            return;
        }

        this.dragMoved.emit({
            deltaX,
            deltaY,

            shiftKey: event.shiftKey,
            ctrlKey: event.ctrlKey,
            altKey: event.altKey,
            metaKey: event.metaKey,
        });
    }

    private onPointerUp = (event: PointerEvent): void => {
        if (!this.active || event.pointerId !== this.pointerId) {
            return;
        }

        if (this.dragging) {
            event.preventDefault();
        }

        /*
         * Don't stop propagation here.
         *
         * ThreeCanvasComponent needs the pointerup so that its own
         * pointer state can be reset.
         */
        this.finish('pointerup');
    };

    private onPointerCancel = (event: PointerEvent): void => {
        if (!this.active || event.pointerId !== this.pointerId) {
            return;
        }

        this.finish('pointercancel');
    };

    private onPointerLockChange = (): void => {
        if (!this.active || !this.dragging) {
            return;
        }

        if (this.document.pointerLockElement === this.host.nativeElement) {
            this.mode = 'locked';
            this.ignoreNextLockedMove = true;
            return;
        }

        /*
         * Pointer Lock exited externally, normally through Escape.
         */
        if (this.mode === 'locked') {
            this.finish('pointerlock-exit');
        }
    };

    private onPointerLockError = (): void => {
        /*
         * Pointer Capture remains the active fallback.
         */
    };

    private onWindowBlur = (): void => {
        if (this.active) {
            this.finish('blur');
        }
    };

    private onVisibilityChange = (): void => {
        if (this.active && this.document.hidden) {
            this.finish('visibilitychange');
        }
    };

    private resetPending(): void {
        const element = this.host.nativeElement;

        if (this.pointerId !== null) {
            try {
                if (element.hasPointerCapture(this.pointerId)) {
                    element.releasePointerCapture(this.pointerId);
                }
            } catch {
                // Already released.
            }
        }

        this.active = false;
        this.dragging = false;
        this.pointerId = null;
        this.mode = 'idle';
    }

    private finish(reason: InfiniteDragEndReason): void {
        if (!this.active) {
            return;
        }

        const wasDragging = this.dragging;

        const element = this.host.nativeElement;

        /*
         * Mark inactive BEFORE exiting Pointer Lock so the resulting
         * pointerlockchange event doesn't recursively finish the drag.
         */
        this.active = false;
        this.dragging = false;

        const pointerId = this.pointerId;

        this.pointerId = null;
        this.mode = 'idle';

        if (this.document.pointerLockElement === element) {
            this.document.exitPointerLock();
        }

        if (pointerId !== null) {
            try {
                if (element.hasPointerCapture(pointerId)) {
                    element.releasePointerCapture(pointerId);
                }
            } catch {
                // Already released.
            }
        }

        if (wasDragging) {
            this.dragEnded.emit(reason);
        }
    }
}
