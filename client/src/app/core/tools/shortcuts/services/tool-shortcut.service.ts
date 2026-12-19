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
    private readonly globalActions = new Map<string, { run: () => void | Promise<void>; whileTyping: boolean }>();
    private readonly modalStack: Map<string, () => void>[] = [];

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

    /** Shortcut that works in every workspace. */
    registerGlobal(id: string, run: () => void | Promise<void>, options: { whileTyping?: boolean } = {}): void {
        this.globalActions.set(id, { run, whileTyping: options.whileTyping ?? false });
    }

    /**
     * Temporary keymap that wins over everything else until disposed.
     */
    pushModal(keymap: Record<string, () => void>): () => void {
        const modal = new Map(Object.entries(keymap));
        this.modalStack.push(modal);

        return () => {
            const index = this.modalStack.indexOf(modal);
            if (index >= 0) {
                this.modalStack.splice(index, 1);
            }
        };
    }

    clearHovered(target: ShortcutTarget): void {
        if (this.hovered === target) {
            this.hovered = null;
        }
    }

    private readonly onKeyDown = (event: KeyboardEvent): void => {
        if (event.repeat) {
            return;
        }

        const chord = chordFromEvent(event);
        if (!chord) {
            return;
        }

        const typing = isEditableTarget(event.target);

        // Active modal flow
        if (!typing) {
            const handler = this.modalStack[this.modalStack.length - 1]?.get(chord);
            if (handler) {
                event.preventDefault();
                handler();
                return;
            }
        }

        // The workspace under the cursor, tool or action
        const target = this.hovered;
        // Hidden tab can keep a stale hover
        if (!typing && target && target.element.getClientRects().length > 0) {
            const id = this.lookup().get(target.scope)?.get(chord);
            if (id && target.has(id)) {
                event.preventDefault();
                void target.run(id);
                return;
            }
        }

        // Global
        const globalId = this.lookup().get('global')?.get(chord);
        const action = globalId ? this.globalActions.get(globalId) : undefined;
        if (action && (!typing || action.whileTyping)) {
            event.preventDefault();
            void action.run();
        }
    };
}
