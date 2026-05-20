import { Component, HostBinding } from '@angular/core';

@Component({
  selector: 'app-panel-footer',
  template: `<ng-content></ng-content>`,
})
export class PanelFooterComponent {
  @HostBinding('class')
  get footClasses() {
    return 'px-4 py-2 border-t border-gray-200 bg-gray-50';
  }
}
