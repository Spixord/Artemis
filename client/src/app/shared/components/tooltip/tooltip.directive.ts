import { Directive, ElementRef, inject, input, OnDestroy } from '@angular/core';
import { ConnectedPosition, Overlay, OverlayRef } from '@angular/cdk/overlay';
import { ComponentPortal } from '@angular/cdk/portal';
import { ArtemisTooltipPanelComponent } from './tooltip-panel.component';
import { TooltipContent } from './tooltip.types';

const SHOW_DELAY_MS = 500;
/** Moving between neighbouring tools within this window shows the next tooltip instantly. */
const WARM_MS = 300;

const ABOVE: ConnectedPosition = {
    originX: 'center',
    originY: 'top',
    overlayX: 'center',
    overlayY: 'bottom',
    offsetY: -8,
};
const BELOW: ConnectedPosition = {
    originX: 'center',
    originY: 'bottom',
    overlayX: 'center',
    overlayY: 'top',
    offsetY: 8,
};

@Directive({
    selector: '[artemisTooltip]',
    standalone: true,
    host: {
        '(pointerenter)': 'onEnter($event)',
        '(pointerleave)': 'hide()',
        '(pointerdown)': 'hide()',
        '(focusin)': 'onFocus($event)',
        '(focusout)': 'hide()',
        '(keydown.escape)': 'hide()',
    },
})
export class ArtemisTooltipDirective implements OnDestroy {
    private static lastHiddenAt = 0;

    readonly content = input<TooltipContent | null | undefined>(null, { alias: 'artemisTooltip' });
    readonly tooltipSide = input<'top' | 'bottom' | 'right' | 'left'>('top');

    private readonly overlay = inject(Overlay);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private overlayRef: OverlayRef | null = null;
    private timer: ReturnType<typeof setTimeout> | null = null;

    protected onEnter(event: PointerEvent): void {
        if (event.pointerType !== 'touch') {
            this.schedule();
        }
    }

    protected onFocus(event: FocusEvent): void {
        // Keyboard focus only; a click also focuses and must not re-open it.
        if ((event.target as HTMLElement).matches(':focus-visible')) {
            this.schedule();
        }
    }

    hide(): void {
        if (this.timer !== null) {
            clearTimeout(this.timer);
            this.timer = null;
        }
        if (this.overlayRef) {
            this.overlayRef.dispose();
            this.overlayRef = null;
            ArtemisTooltipDirective.lastHiddenAt = performance.now();
        }
    }

    ngOnDestroy(): void {
        this.hide();
    }

    private schedule(): void {
        if (this.timer !== null || this.overlayRef || !this.content()) {
            return;
        }
        const warm = performance.now() - ArtemisTooltipDirective.lastHiddenAt < WARM_MS;
        this.timer = setTimeout(
            () => {
                this.timer = null;
                this.show();
            },
            warm ? 0 : SHOW_DELAY_MS,
        );
    }

    private show(): void {
        const content = this.content();
        if (!content) {
            return;
        }
        const positions = this.tooltipSide() === 'top' ? [ABOVE, BELOW] : [BELOW, ABOVE];
        const ref = this.overlay.create({
            positionStrategy: this.overlay.position().flexibleConnectedTo(this.host).withPositions(positions),
            scrollStrategy: this.overlay.scrollStrategies.close(),
        });
        ref.attach(new ComponentPortal(ArtemisTooltipPanelComponent)).setInput('content', content);
        this.overlayRef = ref;
    }
}
