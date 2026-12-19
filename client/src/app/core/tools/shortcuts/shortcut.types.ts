import { ToolSurfaceKind } from '@core/tools/types/operation-surface.types';

/** Scope = the workspace surface under the mouse cursor. */
export type ShortcutScope = ToolSurfaceKind | 'global';

/** scope -> toolId -> chord. Chord looks like "e", "ctrl+r", "ctrl+shift+g". */
export type ShortcutMap = Record<ShortcutScope, Record<string, string>>;

/** Serializable user customization. null unbinds a default. Save/load this as-is. */
export type ShortcutOverrides = Partial<Record<ShortcutScope, Record<string, string | null>>>;

export const SCOPE_LABELS: Record<ShortcutScope, string> = {
    global: 'Global',
    viewport: 'Viewport',
    'node-graph': 'Node Graph',
};

export const DEFAULT_SHORTCUTS: ShortcutMap = {
    global: {
        save: 'ctrl+s',
        'close-menus': 'escape',
    },
    viewport: {
        cursor: 'q',
        'box-select': 'b',
        translate: 'g',
        rotate: 'r',
        scale: 's',
        extrude: 'e',
        'loop-cut': 'ctrl+r',
        knife: 'k',
        'frame-selection': '.',
        'select-all': 'a',
        'toggle-grid': 'ctrl+shift+g',
    },
    'node-graph': {
        cursor: 'q',
        'box-select': 'b',
        'frame-selection': '.',
    },
};
