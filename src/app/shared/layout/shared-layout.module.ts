import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { SidebarComponent } from './sidebar/sidebar.component';
import { TopbarComponent } from './topbar/topbar.component';
import { NgIconsModule } from '@ng-icons/core';
import {
  lucideAxis3d,
  lucideBox,
  lucideFolder,
  lucideFolderTree,
  lucideHouse,
  lucideMenu,
  lucidePlus,
} from '@ng-icons/lucide';

@NgModule({
  declarations: [],
  imports: [
    CommonModule,
    SidebarComponent,
    TopbarComponent,
    NgIconsModule.withIcons({
      lucidePlus,
      lucideMenu,
      lucideHouse,
      lucideAxis3d,
      lucideFolderTree,
      lucideBox,
      lucideFolder,
    }),
  ],
  exports: [SidebarComponent, TopbarComponent],
})
export class SharedLayoutModule {}
