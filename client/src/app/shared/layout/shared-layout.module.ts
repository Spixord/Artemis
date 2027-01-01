import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { SidebarComponent } from './sidebar/sidebar.component';
import { TopbarComponent } from './topbar/topbar.component';
import { NgIconsModule } from '@ng-icons/core';
import {
    lucideAxis3d,
    lucideBox,
    lucideClock,
    lucideFolder,
    lucideFolderTree,
    lucideHouse,
    lucideMenu,
    lucidePlus,
    lucideSettings,
    lucideStar,
    lucideTrash2,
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
      lucideClock,
      lucideStar,
      lucideTrash2,
        lucideSettings,
    }),
  ],
  exports: [SidebarComponent, TopbarComponent],
})
export class SharedLayoutModule {}
