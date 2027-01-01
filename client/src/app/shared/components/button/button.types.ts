export const BUTTON_VARIANTS = [
    'primary',
    'secondary',
    'surface',
    'outline',
    'ghost',
    'danger',
    'danger-ghost',
] as const;

export type ButtonVariant = (typeof BUTTON_VARIANTS)[number];

export const BUTTON_SIZES = ['xs', 'sm', 'md', 'lg'] as const;

export type ButtonSize = (typeof BUTTON_SIZES)[number];

export type ButtonAlign = 'start' | 'center';

export type ButtonType = 'button' | 'submit' | 'reset';

export type ButtonPopup = 'true' | 'false' | 'menu' | 'listbox' | 'tree' | 'grid' | 'dialog';
