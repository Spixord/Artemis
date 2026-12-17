import { computed, Injectable, signal } from '@angular/core';
import { DEFAULT_SHORTCUTS, ShortcutMap, ShortcutOverrides, ShortcutScope } from '../shortcut.types';
import { chordFromEvent, isEditableTarget } from '../shortcut.utils';

export type ShortcutTarget = {
    scope: ShortcutScope;
    element: HTMLElement;
    viewportId(): number | null;
    has(toolId: string): boolean;
    run(toolId: string): Promise<void>;
};

@Injectable({ providedIn: 'root' })
export class ToolShortcutService {
    private readonly _overrides = signal<ShortcutOverrides>({});
    /** Persist this to the backend. */
    readonly overrides = this._overrides.asReadonly();

    readonly bindings = computed(() => {
        const overrides = this._overrides();
        const result = {} as ShortcutMap;
        for (const scope of Object.keys(DEFAULT_SHORTCUTS) as ShortcutScope[]) {
            const merged = { ...DEFAULT_SHORTCUTS[scope], ...overrides[scope] };
            result[scope] = Object.fromEntries(Object.entries(merged).filter(([, chord]) => chord !== null)) as Record<
                string,
                string
            >;
        }
        return result;
    });

    /** scope -> chord -> toolId */
    private readonly lookup = computed(() => {
        const result = new Map<ShortcutScope, Map<string, string>>();
        for (const [scope, tools] of Object.entries(this.bindings()) as [ShortcutScope, Record<string, string>][]) {
            result.set(scope, new Map(Object.entries(tools).map(([toolId, chord]) => [chord.toLowerCase(), toolId])));
        }
        return result;
    });

    private hovered: ShortcutTarget | null = null;

    constructor() {
        document.addEventListener('keydown', this.onKeyDown);
    }

    /** Call with the backend payload after login / on settings change. */
    loadOverrides(overrides: ShortcutOverrides): void {
        this._overrides.set(overrides);
    }

    /** "ctrl+r" -> "Ctrl+R" */
    chordFor(scope: ShortcutScope, toolId: string): string | undefined {
        return this.bindings()[scope][toolId];
    }

    hoveredViewportId(): number | null {
        return this.hovered?.viewportId() ?? null;
    }

    setHovered(target: ShortcutTarget): void {
        this.hovered = target;
    }

    clearHovered(target: ShortcutTarget): void {
        if (this.hovered === target) {
            this.hovered = null;
        }
    }

    private readonly onKeyDown = (event: KeyboardEvent): void => {
        const target = this.hovered;
        if (!target || event.repeat || isEditableTarget(event.target)) {
            return;
        }
        // Hidden tab (display: none) can keep a stale hover.
        if (target.element.getClientRects().length === 0) {
            return;
        }
        const chord = chordFromEvent(event);
        const toolId = chord === 'escape' ? 'cursor' : chord ? this.lookup().get(target.scope)?.get(chord) : undefined;
        if (!toolId || !target.has(toolId)) {
            return;
        }
        event.preventDefault();
        void target.run(toolId);
    };
}
