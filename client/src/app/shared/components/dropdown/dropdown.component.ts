import {
    booleanAttribute,
    ChangeDetectionStrategy,
    Component,
    contentChild,
    effect,
    HostListener,
    inject,
    input,
    OnDestroy,
    signal,
    TemplateRef,
    viewChild,
    ViewContainerRef,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Overlay, OverlayModule, OverlayRef } from '@angular/cdk/overlay';
import { PortalModule, TemplatePortal } from '@angular/cdk/portal';
import { Subscription } from 'rxjs';

import { ArtemisDropdownTriggerDirective } from './dropdown-trigger.directive';
import { ArtemisDropdownPanelDirective } from './dropdown-panel.directive';
import { DropdownAlignment, DropdownWidth } from './dropdown.types';

@Component({
    selector: 'artemis-dropdown',
    standalone: true,
    imports: [CommonModule, OverlayModule, PortalModule],
    templateUrl: './dropdown.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        class: 'inline-flex min-w-0',
        '[class.w-full]': 'fullWidth()',
    },
})
export class ArtemisDropdownComponent implements OnDestroy {
    readonly disabled = input(false, { transform: booleanAttribute });
    readonly fullWidth = input(false, { transform: booleanAttribute });

    readonly panelWidth = input<DropdownWidth>('trigger');
    readonly minWidth = input<string | number>('0px');
    readonly maxWidth = input<string | number>('min(90vw, 32rem)');
    readonly maxHeight = input('min(70vh, 32rem)');
    readonly alignment = input<DropdownAlignment>('start');
    readonly offset = input(4);

    readonly closeOnItemClick = input(true, {
        transform: booleanAttribute,
    });

    readonly panelPadding = input(true, {
        transform: booleanAttribute,
    });

    readonly isOpen = signal(false);

    protected readonly trigger = contentChild(ArtemisDropdownTriggerDirective);
    protected readonly panel = contentChild(ArtemisDropdownPanelDirective);

    private readonly overlayService = inject(Overlay);
    private readonly viewContainerRef = inject(ViewContainerRef);

    private readonly overlayTemplate = viewChild.required<TemplateRef<unknown>>('overlayTemplate');

    private overlayRef: OverlayRef | null = null;
    private overlaySubscriptions = new Subscription();
    private focusedIndex = 0;

    constructor() {
        effect(() => {
            if (this.disabled()) {
                this.close(false);
            }
        });
    }

    toggle(): void {
        if (this.isOpen()) {
            this.close();
        } else {
            this.open();
        }
    }

    open(): void {
        if (this.disabled() || this.isOpen() || !this.trigger() || !this.panel()) {
            return;
        }

        const triggerElement = this.trigger()!.element;
        const rect = triggerElement.getBoundingClientRect();

        const width = this.panelWidth();
        const widthConfig = width === 'trigger' ? rect.width : width === 'auto' ? undefined : width;

        const positions =
            this.alignment() === 'end'
                ? [
                      {
                          originX: 'end' as const,
                          originY: 'bottom' as const,
                          overlayX: 'end' as const,
                          overlayY: 'top' as const,
                          offsetY: this.offset(),
                      },
                      {
                          originX: 'end' as const,
                          originY: 'top' as const,
                          overlayX: 'end' as const,
                          overlayY: 'bottom' as const,
                          offsetY: -this.offset(),
                      },
                  ]
                : [
                      {
                          originX: 'start' as const,
                          originY: 'bottom' as const,
                          overlayX: 'start' as const,
                          overlayY: 'top' as const,
                          offsetY: this.offset(),
                      },
                      {
                          originX: 'start' as const,
                          originY: 'top' as const,
                          overlayX: 'start' as const,
                          overlayY: 'bottom' as const,
                          offsetY: -this.offset(),
                      },
                  ];

        const positionStrategy = this.overlayService
            .position()
            .flexibleConnectedTo(triggerElement)
            .withPositions(positions)
            .withFlexibleDimensions(false)
            .withPush(true)
            .withViewportMargin(8);

        this.overlayRef = this.overlayService.create({
            positionStrategy,
            hasBackdrop: true,
            backdropClass: 'cdk-overlay-transparent-backdrop',
            scrollStrategy: this.overlayService.scrollStrategies.reposition(),
            panelClass: 'artemis-dropdown-overlay',
            minWidth: this.minWidth(),
            maxWidth: this.maxWidth(),
            ...(widthConfig !== undefined ? { width: widthConfig } : {}),
        });

        this.overlaySubscriptions = new Subscription();

        this.overlaySubscriptions.add(
            this.overlayRef.backdropClick().subscribe(() => {
                this.close(false);
            }),
        );

        this.overlaySubscriptions.add(
            this.overlayRef.keydownEvents().subscribe((event) => {
                if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                    this.close();
                }
            }),
        );

        this.overlayRef.attach(new TemplatePortal(this.overlayTemplate(), this.viewContainerRef));

        this.isOpen.set(true);

        setTimeout(() => this.focusInitialItem(), 0);
    }

    close(restoreFocus = true): void {
        if (!this.overlayRef && !this.isOpen()) {
            return;
        }

        this.isOpen.set(false);
        this.overlaySubscriptions.unsubscribe();
        this.overlaySubscriptions = new Subscription();

        this.overlayRef?.dispose();
        this.overlayRef = null;
        this.focusedIndex = 0;

        if (restoreFocus) {
            setTimeout(() => this.trigger()?.focus(), 0);
        }
    }

    protected onPanelClick(event: MouseEvent): void {
        if (!this.closeOnItemClick()) {
            return;
        }

        const target = event.target;

        if (target instanceof Element && target.closest('[data-dropdown-item]')) {
            this.close();
        }
    }

    protected onPanelKeydown(event: KeyboardEvent): void {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            this.close();
            return;
        }

        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
            if (event.key === 'Tab') {
                this.close(false);
            }
            return;
        }

        const items = this.getItems();

        if (!items.length) {
            return;
        }

        event.preventDefault();

        const activeIndex = items.indexOf(document.activeElement as HTMLElement);

        switch (event.key) {
            case 'ArrowDown':
                this.focusedIndex = (activeIndex + 1 + items.length) % items.length;
                break;

            case 'ArrowUp':
                this.focusedIndex = (activeIndex - 1 + items.length) % items.length;
                break;

            case 'Home':
                this.focusedIndex = 0;
                break;

            case 'End':
                this.focusedIndex = items.length - 1;
                break;
        }

        items[this.focusedIndex]?.focus();
    }

    @HostListener('click', ['$event'])
    protected onHostClick(event: MouseEvent): void {
        const target = event.target;

        if (!(target instanceof Element) || !target.closest('[artemisDropdownTrigger]') || this.disabled()) {
            return;
        }

        this.toggle();
    }

    private focusInitialItem(): void {
        if (!this.isOpen() || !this.overlayRef) {
            return;
        }

        const items = this.getItems();

        if (!items.length) {
            return;
        }

        const selectedIndex = items.findIndex(
            (item) => item.getAttribute('aria-checked') === 'true' || item.getAttribute('aria-selected') === 'true',
        );

        this.focusedIndex = selectedIndex >= 0 ? selectedIndex : 0;
        items[this.focusedIndex]?.focus();
    }

    private getItems(): HTMLElement[] {
        if (!this.overlayRef) {
            return [];
        }

        return Array.from(this.overlayRef.overlayElement.querySelectorAll<HTMLElement>('[data-dropdown-item]')).filter(
            (item) =>
                !item.hasAttribute('disabled') && item.getAttribute('aria-disabled') !== 'true' && item.tabIndex !== -1,
        );
    }

    ngOnDestroy(): void {
        this.close(false);
    }
}
