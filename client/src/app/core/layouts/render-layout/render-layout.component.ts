import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { SidebarPaneComponent } from '@components/sidebar-pane/sidebar-pane.component';
import { WorkspaceContainerComponent } from '@core/workspace/components/workspace-container/workspace-container.component';
import { LayoutService } from '@services/core/layout.service';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    selector: 'app-render-layout',
    imports: [SidebarPaneComponent, WorkspaceContainerComponent],
    templateUrl: './render-layout.component.html',
})
export class RenderLayoutComponent {
    private readonly layoutService = inject(LayoutService);

    readonly gridColumns = computed(
        () => `${this.layoutService.leftContainerWidth()}px 1fr ${this.layoutService.rightContainerWidth()}px`,
    );
}
