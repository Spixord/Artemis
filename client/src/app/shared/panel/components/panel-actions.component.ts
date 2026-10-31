import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { PanelActionItem } from '../panel.types';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-panel-actions',
    templateUrl: './panel-actions.component.html',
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
