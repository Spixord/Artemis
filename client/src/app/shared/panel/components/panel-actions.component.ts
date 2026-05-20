import { Component, Input, Output, EventEmitter } from '@angular/core';
import { PanelActionItem } from '../panel.types';

@Component({
  selector: 'app-panel-actions',
  template: `
    <div class="flex items-center space-x-2">
      @for (action of actions; track action.id) {
        <button
          type="button"
          [disabled]="action.disabled"
          (click)="executeAction(action)"
          [title]="
            action.shortcut
              ? action.label + ' (' + action.shortcut + ')'
              : action.label
          "
          class="p-2 text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-md disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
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
    if (action.disabled) return;

    action.action();
    this.actionClick.emit(action);
  }
}
