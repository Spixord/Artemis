import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-render-layout',
  imports: [],
  templateUrl: './render-layout.component.html',
})
export class RenderLayoutComponent {}
