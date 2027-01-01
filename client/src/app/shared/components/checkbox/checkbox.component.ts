import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

@Component({
    selector: 'artemis-checkbox',
    standalone: true,
    templateUrl: './checkbox.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        class: 'inline-flex min-w-0',
    },
})
export class ArtemisCheckboxComponent {
    readonly checked = input(false);
    readonly disabled = input(false);
    readonly indeterminate = input(false);

    readonly label = input<string | null>(null);
    readonly ariaLabel = input<string | null>(null);
    readonly name = input<string | null>(null);
    readonly value = input<string | null>(null);

    readonly checkedChange = output<boolean>();

    onChange(event: Event): void {
        const input = event.target as HTMLInputElement;
        this.checkedChange.emit(input.checked);
    }
}
