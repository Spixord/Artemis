import {
    AfterViewInit,
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    inject,
    input,
    OnDestroy,
    viewChild,
} from '@angular/core';
import * as THREE from 'three/webgpu';

import { CameraControlsService } from '@services/core/camera-controls.service';
import { SceneFacadeService } from '@services/scene/scene-facade.service';
import { ViewportIdService } from '@core/workspace/services/viewport-id.service';

type AxisName = 'x' | 'y' | 'z';

const ARM_LENGTH = 50;
const TIP_RADIUS = 12;
const DRAG_SENSITIVITY = 0.01;

@Component({
    selector: 'artemis-viewport-gizmo',
    standalone: true,
    templateUrl: './viewport-gizmo.component.html',
    styleUrl: './viewport-gizmo.component.css',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ViewportGizmoComponent implements AfterViewInit, OnDestroy {
    readonly viewportId = input<number>(ViewportIdService.NONE);

    readonly stage = viewChild<ElementRef<HTMLDivElement>>('stage');
    readonly svgRoot = viewChild<ElementRef<SVGSVGElement>>('svgRoot');
    readonly gizmoRoot = viewChild<ElementRef<SVGGElement>>('gizmoRoot');

    readonly xAxis = viewChild<ElementRef<SVGGElement>>('xAxis');
    readonly yAxis = viewChild<ElementRef<SVGGElement>>('yAxis');
    readonly zAxis = viewChild<ElementRef<SVGGElement>>('zAxis');

    private readonly sceneFacadeService = inject(SceneFacadeService);
    private readonly cameraControlsService = inject(CameraControlsService);

    hoveredAxis: AxisName | null = null;

    private rafId: number | null = null;
    private destroyed = false;

    // Drag state
    private dragPointerId: number | null = null;
    private dragLastX = 0;
    private dragLastY = 0;
    private isDragging = false;

    // Bound handlers for removal
    private readonly onPointerMoveBound = this.onDragMove.bind(this);
    private readonly onPointerUpBound = this.onDragEnd.bind(this);

    private static readonly AXIS_DIRS: Record<AxisName, THREE.Vector3> = {
        x: new THREE.Vector3(1, 0, 0),
        y: new THREE.Vector3(0, 1, 0),
        z: new THREE.Vector3(0, 0, 1),
    };

    ngAfterViewInit(): void {
        const svg = this.svgRoot()?.nativeElement;
        if (svg) {
            svg.addEventListener('pointerdown', this.onDragStart.bind(this), { passive: false });
        }

        queueMicrotask(() => {
            this.syncFromCamera();
            this.animate();
        });
    }

    ngOnDestroy(): void {
        this.destroyed = true;
        if (this.rafId !== null) {
            cancelAnimationFrame(this.rafId);
            this.rafId = null;
        }
        this.cleanupDragListeners();
    }

    onAxisEnter(axis: AxisName): void {
        this.hoveredAxis = axis;
    }

    onAxisLeave(axis: AxisName): void {
        if (this.hoveredAxis === axis) {
            this.hoveredAxis = null;
        }
    }

    onAxisClicked(event: PointerEvent, axis: AxisName): void {
        if (this.isDragging) {
            return;
        }

        event.preventDefault();
        event.stopPropagation();
        this.snapCameraToAxis(axis);
    }

    private onDragStart(event: PointerEvent): void {
        if (event.button !== 0) {
            return;
        }

        event.preventDefault();
        event.stopPropagation();

        this.dragPointerId = event.pointerId;
        this.dragLastX = event.clientX;
        this.dragLastY = event.clientY;
        this.isDragging = false;

        // Disable OrbitControls so it doesn't fight us during drag
        const controls = this.cameraControlsService.getControls(this.viewportId());
        if (controls) {
            controls.enabled = false;
        }

        const svg = this.svgRoot()?.nativeElement;
        svg?.setPointerCapture(event.pointerId);

        window.addEventListener('pointermove', this.onPointerMoveBound);
        window.addEventListener('pointerup', this.onPointerUpBound);
        window.addEventListener('pointercancel', this.onPointerUpBound);
    }

    private onDragMove(event: PointerEvent): void {
        if (event.pointerId !== this.dragPointerId) {
            return;
        }

        const dx = event.clientX - this.dragLastX;
        const dy = event.clientY - this.dragLastY;

        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
            this.isDragging = true;
        }

        this.dragLastX = event.clientX;
        this.dragLastY = event.clientY;

        this.rotateCamera(dx, dy);
    }

    private onDragEnd(event: PointerEvent): void {
        if (event.pointerId !== this.dragPointerId) {
            return;
        }

        const controls = this.cameraControlsService.getControls(this.viewportId());
        if (controls) {
            controls.enabled = true;
            controls.update();
        }

        const svg = this.svgRoot()?.nativeElement;
        try {
            svg?.releasePointerCapture(event.pointerId);
        } catch {
            /* empty */
        }

        this.dragPointerId = null;
        this.cleanupDragListeners();

        // Reset isDragging after a tick so onAxisClicked sees it correctly
        queueMicrotask(() => {
            this.isDragging = false;
        });
    }

    private cleanupDragListeners(): void {
        window.removeEventListener('pointermove', this.onPointerMoveBound);
        window.removeEventListener('pointerup', this.onPointerUpBound);
        window.removeEventListener('pointercancel', this.onPointerUpBound);
    }

    private rotateCamera(dx: number, dy: number): void {
        const camera = this.sceneFacadeService.camera;
        const controls = this.cameraControlsService.getControls(this.viewportId());

        if (!camera || !controls) {
            return;
        }

        const target = controls.target;
        const offset = camera.position.clone().sub(target);

        // Convert to spherical, apply deltas, convert back
        const spherical = new THREE.Spherical().setFromVector3(offset);

        // dx rotates azimuth, dy rotates polar
        spherical.theta -= dx * DRAG_SENSITIVITY;
        spherical.phi -= dy * DRAG_SENSITIVITY;

        // Clamp phi to avoid gimbal flip at poles
        spherical.phi = THREE.MathUtils.clamp(spherical.phi, 0.01, Math.PI - 0.01);

        offset.setFromSpherical(spherical);
        camera.position.copy(target).add(offset);
        camera.lookAt(target);

        this.sceneFacadeService.render().catch(() => {});
    }

    private animate = (): void => {
        if (this.destroyed) {
            return;
        }

        this.rafId = requestAnimationFrame(this.animate);
        this.syncFromCamera();
    };

    private syncFromCamera(): void {
        const camera = this.sceneFacadeService.camera;
        const root = this.gizmoRoot()?.nativeElement;
        const xAxis = this.xAxis()?.nativeElement;
        const yAxis = this.yAxis()?.nativeElement;
        const zAxis = this.zAxis()?.nativeElement;

        if (!camera || !root || !xAxis || !yAxis || !zAxis) {
            return;
        }

        // Camera-space rotation: world axis directions as seen by the camera.
        const inv = camera.quaternion.clone().invert();

        const groups: { axis: AxisName; el: SVGGElement }[] = [
            { axis: 'x', el: xAxis },
            { axis: 'y', el: yAxis },
            { axis: 'z', el: zAxis },
        ];

        const states = groups.map(({ axis, el }) => {
            const dir = ViewportGizmoComponent.AXIS_DIRS[axis].clone().applyQuaternion(inv);

            // Screen space: +x right, +y up in 3D -> SVG y grows downward, so flip.
            const sx = dir.x * ARM_LENGTH;
            const sy = -dir.y * ARM_LENGTH;
            const depth = dir.z;

            return { axis, el, sx, sy, depth };
        });

        // Rear axes drawn first, front axes drawn last
        states
            .slice()
            .sort((a, b) => a.depth - b.depth)
            .forEach((s) => root.appendChild(s.el));

        for (const s of states) {
            const isHovered = this.hoveredAxis === s.axis;
            const opacity = THREE.MathUtils.clamp(0.35 + (s.depth * 0.5 + 0.5) * 0.65, 0.35, 1.0);
            const scale = isHovered ? 1.15 : 1.0;

            const line = s.el.querySelector('.axis-line') as SVGLineElement | null;
            const circle = s.el.querySelector('.axis-tip') as SVGCircleElement | null;
            const label = s.el.querySelector('.axis-label') as SVGTextElement | null;

            line?.setAttribute('x2', String(s.sx));
            line?.setAttribute('y2', String(s.sy));
            circle?.setAttribute('cx', String(s.sx));
            circle?.setAttribute('cy', String(s.sy));
            circle?.setAttribute('r', String(TIP_RADIUS * scale));
            label?.setAttribute('x', String(s.sx));
            label?.setAttribute('y', String(s.sy));

            s.el.style.opacity = String(opacity);
        }
    }

    private snapCameraToAxis(axis: AxisName): void {
        const camera = this.sceneFacadeService.camera;
        const controls = this.cameraControlsService.getControls(this.viewportId());

        if (!camera || !controls) {
            return;
        }

        const target = controls.target.clone();
        const distance = Math.max(0.001, camera.position.distanceTo(target));

        const inv = camera.quaternion.clone().invert();
        const worldAxis = ViewportGizmoComponent.AXIS_DIRS[axis];

        // Choose positive/negative side based on current screen-facing direction.
        const projected = worldAxis.clone().applyQuaternion(inv);
        const component = axis === 'x' ? projected.x : axis === 'y' ? projected.y : projected.z;
        const sign = Math.sign(component || 1);

        const dir = worldAxis.clone().multiplyScalar(sign);

        camera.position.copy(target.clone().add(dir.multiplyScalar(distance)));
        camera.up.set(0, 1, 0);
        camera.lookAt(target);
        controls.update();

        this.sceneFacadeService.render().catch(() => {});
    }
}
