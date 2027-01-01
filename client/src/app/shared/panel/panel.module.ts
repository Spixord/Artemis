import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { OverlayModule } from '@angular/cdk/overlay';
import { PortalModule } from '@angular/cdk/portal';

import { PanelContainerComponent } from './components/panel-container.component';
import { PanelHeaderComponent } from './components/panel-header.component';
import { PanelTabsComponent } from './components/panel-tabs.component';
import { PanelContentComponent } from './components/panel-content.component';
import { PanelFooterComponent } from './components/panel-footer.component';
import { PanelActionsComponent } from './components/panel-actions.component';

import { PanelStateService } from './services/panel-state.service';

@NgModule({
  imports: [
    CommonModule,
    OverlayModule,
    PortalModule,
    PanelContainerComponent,
    PanelHeaderComponent,
    PanelTabsComponent,
    PanelContentComponent,
    PanelFooterComponent,
    PanelActionsComponent,
  ],
  exports: [
    PanelContainerComponent,
    PanelHeaderComponent,
    PanelTabsComponent,
    PanelContentComponent,
    PanelFooterComponent,
    PanelActionsComponent,
  ],
  providers: [PanelStateService],
})
export class PanelModule {}
