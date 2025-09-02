import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { SidebarComponent } from './sidebar/sidebar.component';
import { TopbarComponent } from './topbar/topbar.component';
import { NgIconsModule } from '@ng-icons/core';
import { lucideSettings } from '@ng-icons/lucide';

@NgModule({
  declarations: [],
  imports: [
    CommonModule,
    SidebarComponent,
    TopbarComponent,
    NgIconsModule.withIcons({ lucideSettings }),
  ],
  exports: [SidebarComponent, TopbarComponent],
})
export class SharedLayoutModule {}
