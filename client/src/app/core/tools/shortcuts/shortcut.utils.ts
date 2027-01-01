const MODIFIER_KEYS = new Set(['control', 'shift', 'alt', 'meta']);

export function chordFromEvent(event: KeyboardEvent): string | null {
    const key = event.key.toLowerCase();
    if (MODIFIER_KEYS.has(key)) {
        return null;
    }
    const parts: string[] = [];
    if (event.ctrlKey || event.metaKey) {
        parts.push('ctrl');
    }
    if (event.altKey) {
        parts.push('alt');
    }
    if (event.shiftKey) {
        parts.push('shift');
    }
    parts.push(key);
    return parts.join('+');
}

export function isEditableTarget(target: EventTarget | null): boolean {
    return (
        target instanceof HTMLElement &&
        (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
    );
}
