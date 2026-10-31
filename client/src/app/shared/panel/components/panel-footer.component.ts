import { ChangeDetectionStrategy, Component, HostBinding } from '@angular/core';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-panel-footer',
    template: ` <ng-content />`,
})
export class PanelFooterComponent {
    @HostBinding('class')
    get footClasses() {
        return 'px-4 py-2 border-t border-gray-200 bg-gray-50';
    }
}
