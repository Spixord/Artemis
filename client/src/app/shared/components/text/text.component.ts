import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { TextColor, TextVariant, TextWeight } from './text.types';

const VARIANT_CLASSES: Record<TextVariant, string> = {
    display: 'text-4xl font-semibold tracking-tight leading-tight',
    'heading-1': 'text-3xl font-semibold tracking-tight leading-tight',
    'heading-2': 'text-2xl font-semibold tracking-tight leading-snug',
    'heading-3': 'text-lg font-semibold tracking-snug leading-snug',
    body: 'text-sm leading-normal',
    'body-sm': 'text-xs leading-normal',
    label: 'text-xs font-medium leading-normal',
    caption: 'text-xs leading-normal',
    overline: 'text-[0.6875rem] font-semibold uppercase tracking-wider',
    code: 'font-mono text-sm leading-normal',
};

const COLOR_CLASSES: Record<TextColor, string> = {
    default: 'text-ui-text',
    muted: 'text-ui-text-muted',
    subtle: 'text-ui-text-subtle',
    inherit: 'text-inherit',
    success: 'text-ui-status-success',
    warning: 'text-ui-status-warning',
    danger: 'text-ui-status-danger',
    info: 'text-ui-status-info',
};

const WEIGHT_CLASSES: Record<TextWeight, string> = {
    normal: 'font-normal',
    medium: 'font-medium',
    semibold: 'font-semibold',
    bold: 'font-bold',
};

@Component({
    selector: 'artemis-text, [artemisText]',
    standalone: true,
    template: '<ng-content />',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '[class]': 'hostClasses()',
    },
})
export class ArtemisTextComponent {
    readonly variant = input<TextVariant>('body');
    readonly color = input<TextColor>('default');
    readonly weight = input<TextWeight | null>(null);
    readonly truncate = input(false);
    readonly selectable = input(true);

    protected readonly hostClasses = computed(() => {
        const classes = [
            VARIANT_CLASSES[this.variant()],
            COLOR_CLASSES[this.color()],
            this.weight() ? WEIGHT_CLASSES[this.weight()!] : '',
            this.truncate() ? 'block truncate' : '',
            this.selectable() ? '' : 'select-none',
        ];

        return classes.filter(Boolean).join(' ');
    });
}
