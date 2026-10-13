import { EventEmitter, inject, Injectable } from '@angular/core';

import { InfiniteDragEndReason, InfiniteDragMove, InfiniteDragStart } from '@directives/infinite-drag.types';

import { SceneCoreService } from '@services/scene/scene-core.service';

import { BaseThreeService } from '@services/core/base-three.service';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

type InfiniteCameraAction = 'rotate' | 'pan' | 'dolly';

type InfiniteCameraSession = {
    viewportId: number;
    controls: OrbitControls;
    action: InfiniteCameraAction;
};

@Injectable({ providedIn: 'root' })
export class CameraControlsService extends BaseThreeService {
    private readonly controlsMap = new Map<number, OrbitControls>();

    private readonly sceneCoreService = inject(SceneCoreService);

    private infiniteSession: InfiniteCameraSession | null = null;

    cameraChanged = new EventEmitter<void>();

    getControls(viewportId: number): OrbitControls | undefined {
        return this.controlsMap.get(viewportId);
    }

    initControls(viewportId: number, domElement: HTMLElement): void {
        if (this.controlsMap.has(viewportId)) {
            return;
        }

        const controls = new OrbitControls(this.sceneCoreService.camera, domElement);

        controls.enableDamping = false;
        controls.maxPolarAngle = Math.PI;

        /*
         * Native mouse-drag rotation/panning are disabled because
         * InfiniteDragDirective now owns those gestures.
         *
         * Wheel zoom stays enabled.
         */
        controls.enableRotate = false;
        controls.enablePan = false;
        controls.enableZoom = true;

        controls.addEventListener('change', () => {
            this.cameraChanged.emit();
        });

        this.controlsMap.set(viewportId, controls);
    }

    beginInfiniteDrag(viewportId: number, event: InfiniteDragStart): void {
        const controls = this.controlsMap.get(viewportId);

        if (!controls) {
            return;
        }

        const action = this.getCameraAction(event);

        if (!action) {
            return;
        }

        this.infiniteSession = {
            viewportId,
            controls,
            action,
        };
    }

    moveInfiniteDrag(viewportId: number, event: InfiniteDragMove): void {
        const session = this.infiniteSession;

        if (!session || session.viewportId !== viewportId) {
            return;
        }

        const { controls, action } = session;

        // existing switch + controls.update()
        switch (action) {
            case 'rotate':
                this.applyRotate(controls, event.deltaX, event.deltaY);
                break;

            case 'pan':
                this.applyPan(controls, event.deltaX, event.deltaY);
                break;

            case 'dolly':
                this.applyDolly(controls, event.deltaY);
                break;
        }

        /*
         * The public OrbitControls methods accumulate internal deltas.
         * update() applies those deltas to the camera.
         */
        controls.update();
    }

    endInfiniteDrag(viewportId: number, _reason: InfiniteDragEndReason): void {
        if (this.infiniteSession?.viewportId === viewportId) {
            this.infiniteSession = null;
        }
    }

    isInfiniteDragActive(viewportId: number): boolean {
        return this.infiniteSession?.viewportId === viewportId;
    }

    disposeViewport(viewportId: number): void {
        if (this.infiniteSession?.viewportId === viewportId) {
            this.infiniteSession = null;
        }

        const controls = this.controlsMap.get(viewportId);

        if (controls) {
            controls.dispose();
            this.controlsMap.delete(viewportId);
        }
    }

    dispose(): void {
        this.infiniteSession = null;

        this.controlsMap.forEach((controls) => {
            controls.dispose();
        });

        this.controlsMap.clear();

        this.cameraChanged.complete();
    }

    override ngOnDestroy(): void {
        this.dispose();
        super.ngOnDestroy();
    }

    private getCameraAction(event: InfiniteDragStart): InfiniteCameraAction | null {
        /*
         * Preserve your existing OrbitControls mapping:
         *
         * LMB   = rotate
         * MMB   = dolly
         * RMB   = pan
         *
         * LMB + Shift/Ctrl/Meta = pan
         */
        if (event.button === 0) {
            if (event.shiftKey || event.ctrlKey || event.metaKey) {
                return 'pan';
            }

            return 'rotate';
        }

        if (event.button === 1) {
            return 'dolly';
        }

        if (event.button === 2) {
            return 'pan';
        }

        return null;
    }

    private applyRotate(controls: OrbitControls, deltaX: number, deltaY: number): void {
        const height = Math.max(1, controls.domElement!.clientHeight);

        /*
         * This matches OrbitControls' own mouse rotation scaling:
         *
         * 2π * delta / element height * rotateSpeed
         */
        const angleScale = ((2 * Math.PI) / height) * controls.rotateSpeed;

        controls.rotateLeft(deltaX * angleScale);

        controls.rotateUp(deltaY * angleScale);
    }

    private applyPan(controls: OrbitControls, deltaX: number, deltaY: number): void {
        controls.pan(deltaX * controls.panSpeed, deltaY * controls.panSpeed);
    }

    private applyDolly(controls: OrbitControls, deltaY: number): void {
        if (deltaY === 0) {
            return;
        }

        /*
         * OrbitControls internally uses:
         *
         *     pow(0.95, zoomSpeed)
         *
         * for a dolly step.
         *
         * Convert raw pixels into approximately one
         * dolly step per 8 pixels of movement.
         */
        const DOLLY_PIXELS_PER_STEP = 8;

        const steps = (Math.abs(deltaY) / DOLLY_PIXELS_PER_STEP) * controls.zoomSpeed;

        const scale = Math.pow(0.95, steps);

        if (deltaY > 0) {
            controls.dollyOut(scale);
        } else {
            controls.dollyIn(scale);
        }
    }
}
