import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TopbarComponent } from '@shared/layout/topbar/topbar.component';
import { SidebarComponent } from '@shared/layout/sidebar/sidebar.component';
import { StorageProgressComponent } from '@features/files/components/storage-progress/storage-progress.component';
import { FileGridComponent } from '@features/files/components/file-grid/file-grid.component';

@Component({
  selector: 'app-dashboard',
  imports: [
    TopbarComponent,
    SidebarComponent,
    StorageProgressComponent,
    FileGridComponent,
  ],
  templateUrl: './dashboard.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardComponent {}
