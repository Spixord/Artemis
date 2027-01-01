import { ChangeDetectionStrategy, Component, input, Type } from '@angular/core';
import { NgComponentOutlet } from '@angular/common';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideX } from '@ng-icons/lucide';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-modal-shell',
    standalone: true,
    imports: [NgComponentOutlet, NgIcon],
    viewProviders: [
        provideIcons({
            lucideX,
        }),
    ],
    templateUrl: './modal-shell.component.html',
})
export class ModalShellComponent {
    readonly title = input<string>('Modal');
    readonly contentComponent = input<Type<unknown>>();
    readonly close = input.required<() => void>();
}
