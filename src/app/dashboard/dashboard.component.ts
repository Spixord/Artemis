import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TopbarComponent } from '@shared/layout/topbar/topbar.component';
import { SidebarComponent } from '@shared/layout/sidebar/sidebar.component';
import { FileGridComponent } from '@features/files/components/file-grid/file-grid.component';
import { Router } from '@angular/router';
import { SceneApiService } from '@services/scene/scene-api.service';

@Component({
  selector: 'app-dashboard',
  imports: [TopbarComponent, SidebarComponent, FileGridComponent],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardComponent {
  constructor(
    private router: Router,
    private sceneApi: SceneApiService,
  ) {}

  async onCreate(kind: 'scene' | 'project' | 'folder' | 'asset') {
    if (kind !== 'scene') return;
    try {
      // create server-side scene record
      const created = await this.sceneApi.createScene({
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
