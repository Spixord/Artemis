import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FileGridComponent } from './components/file-grid/file-grid.component';
import { FileCardComponent } from './components/file-card/file-card.component';
import { StorageProgressComponent } from './components/storage-progress/storage-progress.component';

@NgModule({
  declarations: [],
  imports: [
    CommonModule,
    FileGridComponent,
    FileCardComponent,
    StorageProgressComponent,
  ],
  exports: [FileGridComponent, StorageProgressComponent],
})
export class FilesModule {}
