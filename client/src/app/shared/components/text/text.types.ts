export const TEXT_VARIANTS = [
    'display',
    'heading-1',
    'heading-2',
    'heading-3',
    'body',
    'body-sm',
    'label',
    'caption',
    'overline',
    'code',
] as const;

export type TextVariant = (typeof TEXT_VARIANTS)[number];

export const TEXT_COLORS = ['default', 'muted', 'subtle', 'inherit', 'success', 'warning', 'danger', 'info'] as const;

export type TextColor = (typeof TEXT_COLORS)[number];

export const TEXT_WEIGHTS = ['normal', 'medium', 'semibold', 'bold'] as const;

export type TextWeight = (typeof TEXT_WEIGHTS)[number];
