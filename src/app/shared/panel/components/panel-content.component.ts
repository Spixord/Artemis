import { Component } from '@angular/core';

@Component({
  selector: 'app-panel-content',
  template: `<div class="overflow-auto"><ng-content></ng-content></div>`,
})
export class PanelContentComponent {}
