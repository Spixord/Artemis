import {
    booleanAttribute,
    ChangeDetectionStrategy,
    Component,
    computed,
    ElementRef,
    inject,
    input,
    viewChild,
} from '@angular/core';

import { ButtonAlign, ButtonPopup, ButtonSize, ButtonType, ButtonVariant } from './button.types';

const BASE_CLASSES = [
    'inline-flex min-w-0 items-center gap-2',
    'rounded-md border font-medium',
    'whitespace-nowrap select-none',
    'transition-colors duration-150',
    'focus-visible:outline-none',
    'focus-visible:ring-2 focus-visible:ring-ui-focus',
    'disabled:pointer-events-none',
    'disabled:cursor-not-allowed disabled:opacity-50',
].join(' ');

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
    primary: [
        'border-transparent',
        'bg-ui-action-primary',
        'text-ui-action-primary-foreground',
        'hover:bg-ui-action-primary-hover',
        'active:bg-ui-action-primary-active',
    ].join(' '),

    secondary: [
        'border-transparent',
        'bg-ui-action-secondary',
        'text-ui-action-secondary-foreground',
        'hover:bg-ui-action-secondary-hover',
        'active:bg-ui-action-secondary-active',
    ].join(' '),

    surface: [
        'border-ui-border/50',
        'bg-ui-interactive-hover/60',
        'text-ui-text',
        'hover:bg-ui-interactive-hover/80',
        'active:bg-ui-interactive-active',
        'aria-expanded:bg-ui-interactive-active',
        'aria-pressed:bg-ui-interactive-active',
    ].join(' '),

    outline: [
        'border-ui-border',
        'bg-transparent text-ui-text',
        'hover:bg-ui-interactive-hover/40',
        'active:bg-ui-interactive-active/50',
        'aria-expanded:bg-ui-interactive-active',
        'aria-pressed:bg-ui-interactive-active',
    ].join(' '),

    ghost: [
        'border-transparent bg-transparent',
        'text-ui-text-muted',
        'hover:bg-ui-interactive-hover/50',
        'hover:text-ui-text',
        'active:bg-ui-interactive-active/60',
        'aria-expanded:bg-ui-interactive-active/60',
        'aria-pressed:bg-ui-interactive-active/60',
    ].join(' '),

    danger: [
        'border-transparent',
        'bg-ui-action-danger',
        'text-ui-action-danger-foreground',
        'hover:bg-ui-action-danger-hover',
        'active:bg-ui-action-danger-active',
    ].join(' '),

    'danger-ghost': [
        'border-transparent bg-transparent',
        'text-ui-status-danger',
        'hover:bg-ui-action-danger-subtle',
        'active:bg-ui-action-danger-subtle',
    ].join(' '),
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
    xs: 'h-6 px-2 text-xs',
    sm: 'h-7 px-2.5 text-xs',
    md: 'h-8 px-3 text-sm',
    lg: 'h-10 px-4 text-sm',
};

const ICON_SIZE_CLASSES: Record<ButtonSize, string> = {
    xs: 'size-6 p-0',
    sm: 'size-7 p-0',
    md: 'size-8 p-0',
    lg: 'size-10 p-0',
};

@Component({
    selector: 'artemis-button',
    standalone: true,
    templateUrl: './button.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        class: 'inline-flex align-middle',
        '[class.w-full]': 'fullWidth()',
    },
})
export class ArtemisButtonComponent {
    readonly variant = input<ButtonVariant>('primary');
    readonly size = input<ButtonSize>('md');
    readonly type = input<ButtonType>('button');
    readonly align = input<ButtonAlign>('center');

    readonly unstyled = input(false, {
        transform: booleanAttribute,
    });

    readonly buttonClass = input('');

    readonly role = input<string | null>(null);

    readonly disabled = input(false, {
        transform: booleanAttribute,
    });

    readonly loading = input(false, {
        transform: booleanAttribute,
    });

    readonly fullWidth = input(false, {
        transform: booleanAttribute,
    });

    readonly iconOnly = input(false, {
        transform: booleanAttribute,
    });

    readonly ariaLabel = input<string | null>(null, {
        alias: 'aria-label',
    });

    readonly ariaPressed = input<boolean | null>(null, {
        alias: 'aria-pressed',
    });

    readonly ariaExpanded = input<boolean | null>(null, {
        alias: 'aria-expanded',
    });

    readonly ariaHaspopup = input<ButtonPopup | null>(null, {
        alias: 'aria-haspopup',
    });

    readonly ariaSelected = input<boolean | null>(null, {
        alias: 'aria-selected',
    });

    readonly title = input<string | null>(null);

    readonly buttonClasses = computed(() => {
        const sizeClasses = this.iconOnly() ? ICON_SIZE_CLASSES[this.size()] : SIZE_CLASSES[this.size()];

        const behaviorClasses = [
            'inline-flex min-w-0 items-center gap-2',
            'whitespace-nowrap select-none',
            'transition-colors duration-150',
            'focus-visible:outline-none',
            'focus-visible:ring-2 focus-visible:ring-ui-focus',
            'disabled:pointer-events-none',
            'disabled:cursor-not-allowed disabled:opacity-50',
        ].join(' ');

        return [
            this.unstyled() ? behaviorClasses : BASE_CLASSES,
            this.unstyled() ? '' : VARIANT_CLASSES[this.variant()],
            this.unstyled() ? '' : sizeClasses,
            this.fullWidth() ? 'w-full' : '',
            this.align() === 'start' ? 'justify-start text-left' : 'justify-center text-center',
            this.iconOnly() ? 'gap-0' : '',
            this.buttonClass(),
        ]
            .filter(Boolean)
            .join(' ');
    });

    private readonly hostElementRef = inject(ElementRef<HTMLElement>);

    private readonly nativeButton = viewChild<ElementRef<HTMLButtonElement>>('nativeButton');

    /**
     * Host element for positioning overlays.
     */
    get hostElement(): HTMLElement {
        return this.hostElementRef.nativeElement;
    }

    /**
     * Focuses the actual native button, not the custom-element host.
     */
    focus(): void {
        this.nativeButton()?.nativeElement.focus();
    }
}
