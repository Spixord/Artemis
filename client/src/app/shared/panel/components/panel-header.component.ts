import { ChangeDetectionStrategy, Component, HostBinding, Input } from '@angular/core';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-panel-header',
    template: ` <ng-content />`,
})
export class PanelHeaderComponent {
    @Input() title?: string;

    @HostBinding('class')
    get headClasses() {
        return 'flex items-center px-4 py-2';
    }
}
