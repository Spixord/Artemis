import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-panel-content',
    template: ` <div class="overflow-auto">
        <ng-content />
    </div>`,
})
export class PanelContentComponent {}
