import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** "ctrl+r" -> ["Ctrl", "R"] */
export function formatChord(chord: string): string[] {
    return chord.split('+').map((key) => (key.length === 1 ? key.toUpperCase() : key[0].toUpperCase() + key.slice(1)));
}

@Component({
    selector: 'artemis-shortcut-keys',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './shortcut-keys.component.html',
})
export class ArtemisShortcutKeysComponent {
    readonly chord = input.required<string>();
    protected readonly keys = computed(() => formatChord(this.chord()));
}
