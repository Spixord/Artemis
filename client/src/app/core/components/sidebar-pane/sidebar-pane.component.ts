import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { LayoutService } from '@services/core/layout.service';
import { ResizerDirective } from '@core/workspace/directives/resizer.directive';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideChevronLeft, lucideChevronRight } from '@ng-icons/lucide';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'artemis-sidebar-pane',
    imports: [ResizerDirective, NgIcon],
    viewProviders: [
        provideIcons({
            lucideChevronLeft,
            lucideChevronRight,
        }),
    ],
    templateUrl: './sidebar-pane.component.html',
    styleUrl: './sidebar-pane.component.css',
})
export class SidebarPaneComponent {
    readonly layoutService = inject(LayoutService);
    readonly side = input.required<'main-left' | 'main-right'>();

    readonly width = computed(() =>
        this.side() === 'main-left'
            ? this.layoutService.leftContainerWidth()
            : this.layoutService.rightContainerWidth(),
    );
}
