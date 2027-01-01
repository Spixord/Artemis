import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { DashboardComponent } from './dashboard.component';
import { RouterModule } from '@angular/router';
import { FilesModule } from '@features/files/files.module';
import { SharedLayoutModule } from '@shared/layout/shared-layout.module';

@NgModule({
  declarations: [],
  imports: [
    CommonModule,
    FilesModule,
    SharedLayoutModule,
    RouterModule.forChild([{ path: '', component: DashboardComponent }]),
    DashboardComponent,
  ],
})
export class DashboardModule {}
