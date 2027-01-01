export type TooltipMedia = { type: 'image' | 'video'; src: string; alt?: string };

export type TooltipContent = {
    title: string;
    description?: string;
    /** Raw chord, e.g. "ctrl+r". Rendered as keycaps. */
    shortcut?: string;
    media?: TooltipMedia;
};
