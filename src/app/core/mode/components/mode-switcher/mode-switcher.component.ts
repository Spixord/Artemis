import {
    ChangeDetectionStrategy,
    ChangeDetectorRef,
    Component,
    effect,
    ElementRef,
    HostListener,
    inject,
    OnDestroy,
    TemplateRef,
    viewChild,
    ViewContainerRef,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Subscription } from 'rxjs';
import { Overlay, OverlayModule, OverlayRef } from '@angular/cdk/overlay';
import { PortalModule, TemplatePortal } from '@angular/cdk/portal';

import { ModeManagerService } from '@core/mode/services/mode-manager.service';
import { Mode } from '@core/mode/models/mode.model';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideChevronDown } from '@ng-icons/lucide';
import { ObjectSelectionService } from '@services/selection/object-selection.service';

@Component({
    selector: 'app-mode-switcher',
    standalone: true,
    imports: [CommonModule, OverlayModule, PortalModule, NgIcon],
    providers: [provideIcons({ lucideChevronDown })],
    templateUrl: './mode-switcher.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ModeSwitcherComponent implements OnDestroy {
    modes = Mode;
    currentMode: Mode = Mode.OBJECT;

    readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
    readonly menuTpl = viewChild.required<TemplateRef<any>>('menuTpl');

    private modeManagerService = inject(ModeManagerService);
    private objectSelectionService = inject(ObjectSelectionService);

    readonly canOpen = this.objectSelectionService.hasSelectedObject;
    private overlaySvc = inject(Overlay);
    private vcr = inject(ViewContainerRef);
    private cdr = inject(ChangeDetectorRef);
    private sub = new Subscription();
    protected overlayRef: OverlayRef | null = null;
    private focusedIndex = 0;
    private menuItems: HTMLElement[] = [];
    protected isOpen = false;

    constructor() {
        this.sub.add(
            this.modeManagerService.mode$.subscribe((m) => {
                this.currentMode = m;
                this.cdr.markForCheck();
            }),
        );

        effect(() => {
            if (!this.canOpen()) {
                this.close();
            }
        });
    }

    ngOnDestroy(): void {
        this.sub.unsubscribe();
        this.close();
    }

    toggle(): void {
        if (!this.canOpen()) {
            return;
        }

        if (this.overlayRef && this.overlayRef.hasAttached()) {
            this.close();
        } else {
            this.open();
        }
    }

    open(): void {
        if (!this.canOpen() || (this.overlayRef && this.overlayRef.hasAttached())) {
            return;
        }

        this.isOpen = true;

        const pos = this.overlaySvc
            .position()
            .flexibleConnectedTo(this.trigger())
            .withPositions([
                {
                    originX: 'start',
                    originY: 'bottom',
                    overlayX: 'start',
                    overlayY: 'top',
                },
                {
                    originX: 'start',
                    originY: 'top',
                    overlayX: 'start',
                    overlayY: 'bottom',
                },
            ]);

        this.overlayRef = this.overlaySvc.create({
            positionStrategy: pos,
            hasBackdrop: true,
            backdropClass: 'cdk-overlay-transparent-backdrop',
            scrollStrategy: this.overlaySvc.scrollStrategies.reposition(),
            width: 160,
        });

        this.overlayRef.backdropClick().subscribe(() => this.close());
        this.overlayRef.keydownEvents().subscribe((ev: KeyboardEvent) => {
            if (ev.key === 'Escape') {
                this.close();
            }
        });

        const portal = new TemplatePortal(this.menuTpl(), this.vcr);
        this.overlayRef.attach(portal);

        // wait a tick then cache menu items for keyboard nav
        setTimeout(() => {
            const root = this.overlayRef!.overlayElement;
            this.menuItems = Array.from(root.querySelectorAll<HTMLElement>('[data-mode-item]'));
            // focus the currently selected item
            this.focusedIndex = this.menuItems.findIndex((el) => el.dataset['mode'] === String(this.currentMode));
            if (this.focusedIndex < 0) {
                this.focusedIndex = 0;
            }
            this.menuItems[this.focusedIndex]?.focus();
        }, 0);
    }

    close(): void {
        this.isOpen = false;

        try {
            this.overlayRef?.detach();
            this.overlayRef?.dispose();
        } finally {
            this.overlayRef = null;
            this.menuItems = [];
        }
        // return focus to trigger
        setTimeout(() => this.trigger()?.nativeElement?.focus(), 0);
    }

    select(mode: Mode): void {
        this.currentMode = mode;
        this.cdr.markForCheck();
        this.modeManagerService.setMode(mode).catch((e) => {
            console.error(e);
        });
        this.close();
    }

    // keyboard nav while overlay open
    @HostListener('window:keydown', ['$event'])
    onKeydown(ev: KeyboardEvent): void {
        if (!this.canOpen() || !this.overlayRef || !this.overlayRef.hasAttached()) {
            return;
        }

        if (ev.key === 'ArrowDown') {
            ev.preventDefault();
            this.focusedIndex = (this.focusedIndex + 1) % this.menuItems.length;
            this.menuItems[this.focusedIndex]?.focus();
        } else if (ev.key === 'ArrowUp') {
            ev.preventDefault();
            this.focusedIndex = (this.focusedIndex - 1 + this.menuItems.length) % this.menuItems.length;
            this.menuItems[this.focusedIndex]?.focus();
        } else if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            const el = this.menuItems[this.focusedIndex];
            const mode = el?.dataset['mode'] as unknown as Mode;
            if (mode) {
                this.select(mode);
            }
        } else if (ev.key === 'Escape') {
            ev.preventDefault();
            this.close();
        }
    }
}
