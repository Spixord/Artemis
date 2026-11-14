import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { LayoutService } from '@services/core/layout.service';
import { WorkspaceContainerComponent } from '@core/workspace/components/workspace-container/workspace-container.component';
import { SidebarPaneComponent } from '@components/sidebar-pane/sidebar-pane.component';
import { DesktopConnectionPanelComponent } from '@app/integration/desktop-connection-panel.component';

@Component({
    changeDetection: ChangeDetectionStrategy.OnPush,
    standalone: true,
    imports: [WorkspaceContainerComponent, SidebarPaneComponent, DesktopConnectionPanelComponent],
    templateUrl: './editor-layout.component.html',
    styleUrl: './editor-layout.component.css',
})
export class EditorLayoutComponent {
    private readonly layoutService = inject(LayoutService);
    readonly gridColumns = computed(
        () => `${this.layoutService.leftContainerWidth()}px 1fr ${this.layoutService.rightContainerWidth()}px`,
    );
}
