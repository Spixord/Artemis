import { ChangeDetectionStrategy, Component, input, model, output } from '@angular/core';
import { PanelPosition, PanelVariant } from '../panel.types';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-panel',
    template: `
        <div class="panel-wrapper" [class]="wrapperClasses">
            <ng-content />
        </div>
    `,
    host: {
        '[class]': 'hostClasses',
        '[style.position]': 'positionStyle',
        '[style.top]': 'topStyle',
        '[style.bottom]': 'bottomStyle',
        '[style.left]': 'leftStyle',
        '[style.right]': 'rightStyle',
        '[style.z-index]': 'zIndex()',
        '[style.display]': '"block"',
    },
})
export class PanelContainerComponent {
    readonly position = input<PanelPosition>('top');
    readonly tabsAlign = input<'left' | 'center' | 'right'>('left');
    readonly variant = input<PanelVariant>('toolbar');
    readonly collapsible = input<boolean>(false);
    readonly collapsed = model(false);
    readonly resizable = input<boolean>(false);
    readonly zIndex = input(50);

    readonly resize = output<{ width: number; height: number }>();

    get hostClasses(): string {
        const baseClasses = 'panel-container';
        const positionClasses = this.getPositionClasses();
        const variantClasses = this.getVariantClasses();

        return [
            baseClasses,
            positionClasses,
            variantClasses,
            this.collapsed() && 'panel-collapsed',
            this.resizable() && 'panel-resizable',
        ]
            .filter(Boolean)
            .join(' ');
    }

    get wrapperClasses(): string {
        return [
            'flex',
            'h-full',
            'w-full',
            this.isHorizontal ? 'flex-row' : 'flex-col',
            this.getVariantWrapperClasses(),
        ]
            .filter(Boolean)
            .join(' ');
    }

    get positionStyle(): string {
        return this.position() === 'static' ? 'static' : 'fixed';
    }

    get topStyle(): string | null {
        return this.position() === 'top' || this.position() === 'left' || this.position() === 'right' ? '0' : null;
    }

    get bottomStyle(): string | null {
        return this.position() === 'bottom' || this.position() === 'left' || this.position() === 'right' ? '0' : null;
    }

    get leftStyle(): string | null {
        return this.position() === 'left' || this.position() === 'top' || this.position() === 'bottom' ? '0' : null;
    }

    get rightStyle(): string | null {
        return this.position() === 'right' || this.position() === 'top' || this.position() === 'bottom' ? '0' : null;
    }

    private get isHorizontal(): boolean {
        return this.position() === 'top' || this.position() === 'bottom';
    }

    private getPositionClasses(): string {
        const positions = {
            top: '',
            bottom: '',
            left: '',
            right: '',
            static: '',
        };
        return positions[this.position()];
    }

    private getVariantClasses(): string {
        const variants = {
            toolbar: 'border-b border-ui-border shadow-md',
            statusbar: 'border-t border-ui-border shadow-md',
            sidebar: 'w-64 shadow-md',
            floating: 'rounded-lg shadow-lg',
        };
        return variants[this.variant()];
    }

    private getVariantWrapperClasses(): string {
        const variants = {
            toolbar: 'items-center justify-between',
            statusbar: 'items-center justify-center',
            sidebar: '',
            floating: '',
        };

        return variants[this.variant()];
    }

    toggleCollapsed(): void {
        if (!this.collapsible()) {
            return;
        }

        this.collapsed.update((collapsed) => !collapsed);
    }
}
