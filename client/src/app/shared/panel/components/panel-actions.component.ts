import { Component, EventEmitter, Input, Output } from '@angular/core';
import { PanelActionItem } from '../panel.types';

@Component({
    selector: 'app-panel-actions',
    template: `
        <div class="flex items-center space-x-2">
            @for (action of actions; track action.id) {
                <button
                    class="rounded-md p-2 text-gray-600 hover:bg-gray-100 hover:text-gray-900 focus:ring-2 focus:ring-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                    type="button"
                    [disabled]="action.disabled"
                    [title]="action.shortcut ? action.label + ' (' + action.shortcut + ')' : action.label"
                    (click)="executeAction(action)">
                    @if (action.icon) {
                        <i [class]="action.icon"></i>
                    }

                    @if (!action.icon) {
                        <span class="text-xs">{{ action.label }}</span>
                    }
                </button>
            }
        </div>
    `,
})
export class PanelActionsComponent {
    @Input() actions: PanelActionItem[] = [];
    @Output() actionClick = new EventEmitter<PanelActionItem>();

    executeAction(action: PanelActionItem): void {
        if (action.disabled) {
            return;
        }

        action.action();
        this.actionClick.emit(action);
    }
}
