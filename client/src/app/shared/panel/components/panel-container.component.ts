import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { PanelPosition, PanelVariant } from '../panel.types';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-panel',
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
        '[style.z-index]': 'zIndex',
        '[style.display]': '"block"',
    },
})
export class PanelContainerComponent {
    @Input() position: PanelPosition = 'top';
    @Input() tabsAlign: 'left' | 'center' | 'right' = 'left';
    @Input() variant: PanelVariant = 'toolbar';
    @Input() collapsible = false;
    @Input() collapsed = false;
    @Input() resizable = false;
    @Input() zIndex = 50;

    @Output() collapsedChange = new EventEmitter<boolean>();
    @Output() resize = new EventEmitter<{ width: number; height: number }>();

    get hostClasses(): string {
        const baseClasses = 'panel-container';
        const positionClasses = this.getPositionClasses();
        const variantClasses = this.getVariantClasses();

        return [
            baseClasses,
            positionClasses,
            variantClasses,
            this.collapsed && 'panel-collapsed',
            this.resizable && 'panel-resizable',
        ]
            .filter(Boolean)
            .join(' ');
    }

    get wrapperClasses(): string {
        return [
            'flex',
            this.isHorizontal ? 'flex-row' : 'flex-col',
            this.getBorderClasses(),
            this.getVariantWrapperClasses(),
        ]
            .filter(Boolean)
            .join(' ');
    }

    get positionStyle(): string {
        return this.position === 'static' ? 'static' : 'fixed';
    }

    get topStyle(): string | null {
        return this.position === 'top' || this.position === 'left' || this.position === 'right' ? '0' : null;
    }

    get bottomStyle(): string | null {
        return this.position === 'bottom' || this.position === 'left' || this.position === 'right' ? '0' : null;
    }

    get leftStyle(): string | null {
        return this.position === 'left' || this.position === 'top' || this.position === 'bottom' ? '0' : null;
    }

    get rightStyle(): string | null {
        return this.position === 'right' || this.position === 'top' || this.position === 'bottom' ? '0' : null;
    }

    private get isHorizontal(): boolean {
        return this.position === 'top' || this.position === 'bottom';
    }

    private getPositionClasses(): string {
        const positions = {
            top: '',
            bottom: '',
            left: '',
            right: '',
            static: '',
        };
        return positions[this.position];
    }

    private getVariantClasses(): string {
        const variants = {
            toolbar: 'border-b border-neutral-700 shadow-md',
            statusbar: 'border-t border-neutral-700 shadow-md',
            sidebar: 'w-64 shadow-md',
            floating: 'rounded-lg shadow-lg',
        };
        return variants[this.variant];
    }

    private getBorderClasses(): string {
        const borders = {
            top: 'border-b',
            bottom: 'border-t',
            left: 'border-r',
            right: 'border-l',
            static: '',
        };
        return borders[this.position];
    }

    private getVariantWrapperClasses(): string {
        const variantClasses = {
            toolbar: '',
            statusbar: 'justify-center',
            sidebar: '',
            floating: '',
        };
        return variantClasses[this.variant];
    }

    toggleCollapsed(): void {
        this.collapsed = !this.collapsed;
        this.collapsedChange.emit(this.collapsed);
    }
}
