import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TopbarComponent } from '@shared/layout/topbar/topbar.component';
import { SidebarComponent } from '@shared/layout/sidebar/sidebar.component';
import { FileGridComponent } from '@features/files/components/file-grid/file-grid.component';
import { Router } from '@angular/router';
import { SceneApiService } from '@services/scene/scene-api.service';
import { RecentActivityComponent } from '@features/files/components/recent-files/recent-activity.component';

@Component({
    selector: 'artemis-dashboard',
    imports: [TopbarComponent, SidebarComponent, FileGridComponent, RecentActivityComponent, RecentActivityComponent],
    templateUrl: './dashboard.component.html',
    styleUrl: './dashboard.component.css',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardComponent {
    private readonly router = inject(Router);
    private readonly sceneApiService = inject(SceneApiService);

    async onCreate(kind: 'scene' | 'project' | 'folder' | 'asset') {
        if (kind !== 'scene') {
            return;
        }
        try {
            // create server-side scene record
            const created = await this.sceneApiService.createScene({
                name: 'Untitled Scene',
            });
            await this.router.navigate(['/scene', created.scene_id], {
                queryParams: { new: '1' },
            });
        } catch (err) {
            console.error('Failed to create scene', err);
        }
    }
}
