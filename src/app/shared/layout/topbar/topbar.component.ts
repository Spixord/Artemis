import { Component, ChangeDetectionStrategy } from '@angular/core';
import { NgIcon } from '@ng-icons/core';

@Component({
  selector: 'app-topbar',
  templateUrl: './topbar.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIcon],
})
export class TopbarComponent {}
