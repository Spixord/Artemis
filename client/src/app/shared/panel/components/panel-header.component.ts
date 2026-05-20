import { Component, Input, HostBinding } from '@angular/core';

@Component({
  selector: 'app-panel-header',
  template: `<ng-content></ng-content>`,
})
export class PanelHeaderComponent {
  @Input() title?: string;
  @HostBinding('class')
  get headClasses() {
    return 'flex items-center px-4 py-2';
  }
}
