import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { LayoutService } from '@services/core/layout.service';
import { ResizerDirective } from '@core/workspace/directives/resizer.directive';
import { NgIcon } from '@ng-icons/core';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-sidebar-pane',
  imports: [ResizerDirective, NgIcon],
  templateUrl: './sidebar-pane.component.html',
  styleUrl: './sidebar-pane.component.css',
})
export class SidebarPaneComponent {
  readonly layoutService = inject(LayoutService);
  readonly side = input.required<'main-left' | 'main-right'>();

  readonly width = computed(() =>
    this.side() === 'main-left' ? this.layoutService.leftContainerWidth() : this.layoutService.rightContainerWidth(),
  );
}
