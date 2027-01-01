import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, OnInit } from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideSidebarClose, lucideSidebarOpen, lucideSlidersHorizontal, lucideX } from '@ng-icons/lucide';
import { VisibilityService } from '@services/visibility-service';
import { PanelSide } from '../types/panel.types';

const PANEL_POS: Record<PanelSide, string> = {
    left: 'top-2 left-2',
    right: 'top-2 right-2',
    top: 'top-4 left-4 right-4',
    bottom: 'bottom-4 left-4 right-4',
};

const HANDLE_POS: Record<PanelSide, string> = {
    left: 'top-8 left-4',
    right: 'top-8 right-4',
    top: 'top-4 left-1/2 -translate-x-1/2',
    bottom: 'bottom-4 left-1/2 -translate-x-1/2',
};

const CONTENT_POS: Record<PanelSide, string> = {
    left: 'left-2 top-2',
    right: 'right-2 top-2',
    top: 'top-2 left-1/2 w-max -translate-x-1/2',
    bottom: 'bottom-4 left-1/2 w-max -translate-x-1/2',
};

const GRIP_POS: Record<PanelSide, string> = {
    left: 'inset-y-0 right-0 w-1.5 cursor-col-resize',
    right: 'inset-y-0 left-0 w-1.5 cursor-col-resize',
    top: 'inset-x-0 bottom-0 h-1.5 cursor-row-resize',
    bottom: 'inset-x-0 top-0 h-1.5 cursor-row-resize',
};

const HANDLE_ICON: Record<PanelSide, { name: string; rotation: string }> = {
    left: { name: 'lucideSidebarOpen', rotation: '' },
    right: { name: 'lucideSidebarClose', rotation: '' },
    top: { name: 'lucideSidebarClose', rotation: '-rotate-90' },
    bottom: { name: 'lucideSidebarClose', rotation: 'rotate-90' },
};

const MIN_SURFACE_SIZE = 160;
const CONTENT_CLOSE_DRAG = 32;

export type PanelVariant = 'surface' | 'content';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-side-panel',
    standalone: true,
    imports: [NgIcon],
    viewProviders: [provideIcons({ lucideX, lucideSlidersHorizontal, lucideSidebarClose, lucideSidebarOpen })],
    templateUrl: './side-panel.component.html',
})
export class SidePanelComponent implements OnInit {
    private readonly visibility = inject(VisibilityService);

    readonly panelId = input.required<string>();
    readonly side = input<PanelSide>('right');
    readonly title = input('');
    readonly size = input(288);
    readonly variant = input<PanelVariant>('surface');
    readonly defaultOpen = input(true);

    private drag: { pointer: number; size: number } | null = null;
    protected readonly currentSize = linkedSignal(() => this.size());
    protected readonly contentPos = computed(() => CONTENT_POS[this.side()]);
    protected readonly gripPos = computed(() => GRIP_POS[this.side()]);
    protected readonly handleIcon = computed(() => HANDLE_ICON[this.side()]);

    readonly open = computed(() => this.visibility.isVisible(this.panelId()));
    protected readonly vertical = computed(() => this.side() === 'left' || this.side() === 'right');
    protected readonly panelPos = computed(() => PANEL_POS[this.side()]);
    protected readonly handlePos = computed(() => HANDLE_POS[this.side()]);

    ngOnInit(): void {
        this.visibility.register(this.panelId(), this.defaultOpen());
    }

    toggle(): void {
        this.visibility.toggle(this.panelId());
    }

    protected startDrag(event: PointerEvent): void {
        if (event.button !== 0) {
            return;
        }
        event.preventDefault();
        (event.target as HTMLElement).setPointerCapture(event.pointerId);
        this.drag = { pointer: this.pointerPos(event), size: this.currentSize() };
    }

    protected onDrag(event: PointerEvent): void {
        if (!this.drag) {
            return;
        }

        const direction = this.side() === 'left' || this.side() === 'top' ? 1 : -1;
        const delta = direction * (this.pointerPos(event) - this.drag.pointer);
        const next = this.drag.size + delta;
        const shouldClose = this.hasSurface() ? next < MIN_SURFACE_SIZE : delta < -CONTENT_CLOSE_DRAG;

        if (shouldClose) {
            this.currentSize.set(this.drag.size);
            this.endDrag();
            this.toggle();
        } else if (this.hasSurface()) {
            this.currentSize.set(next);
        }
    }

    protected endDrag(): void {
        this.drag = null;
    }

    private pointerPos(event: PointerEvent): number {
        return this.vertical() ? event.clientX : event.clientY;
    }

    protected readonly hasSurface = computed(() => this.variant() === 'surface');
}
