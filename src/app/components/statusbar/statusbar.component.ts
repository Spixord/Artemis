import { Component } from '@angular/core';
import { PanelModule } from '@shared/panel/panel.module';
import { PanelTab, PanelTabsTheme } from '@shared/panel/panel.types';
import { PanelTabsComponent } from '@shared/panel/components/panel-tabs.component';

@Component({
  selector: 'app-statusbar',
  standalone: true,
  imports: [PanelModule, PanelTabsComponent],
  template: `
    <app-panel variant="statusbar" position="bottom" class="bg-neutral-900">
      <app-panel-content class="px-1 pt-2">
        <app-panel-tabs
          [tabs]="toolbarTabs"
          [activeTab]="activeTab"
          [theme]="statusbarTheme"
          (activeTabChange)="onTabChange($event)"
          (dropdownItemClick)="onDropdownItemClick($event)"
        ></app-panel-tabs>
      </app-panel-content>
    </app-panel>
  `,
  styles: [],
})
export class StatusbarComponent {
  statusbarTheme: PanelTabsTheme = {
    tab: {
      base: 'flex items-center px-3 py-1 text-xs font-medium rounded-t-md',
      active: 'border border-neutral-700 bg-neutral-800 text-white',
      inactive: 'border border-transparent text-neutral-300',
      disabled: 'text-neutral-500 cursor-not-allowed',
      hover: 'hover:text-white hover:bg-neutral-800',
    },
    badge: {
      base: 'ml-2 px-1.5 py-0.5 text-xs bg-blue-500 text-white rounded-full',
    },
  };

  toolbarTabs: PanelTab[] = [
    {
      id: 'editor',
      label: 'Editor',
      type: 'tab' as const,
    },
    {
      id: 'render',
      label: 'Render',
      type: 'tab' as const,
    },
  ];

  activeTab = 'editor';

  onTabChange(tabId: string) {
    this.activeTab = tabId;
  }

  onDropdownItemClick(event: { tab: any; item: any }) {
    console.log(
      'Dropdown item clicked:',
      event.tab.label,
      '->',
      event.item.label,
    );
  }

  private handleFileAction(action: string) {
    console.log('File action:', action);
    // Implement file actions here
    switch (action) {
      case 'new':
        // Handle new file
        break;
      case 'open':
        // Handle open file
        break;
      case 'save':
        // Handle save file
        break;
      case 'recent':
        // Handle recent files
        break;
      case 'exit':
        // Handle exit
        break;
      case 'import-gltf':
        // Handle import glTF
        break;
      case 'import-glb':
        // Handle import glTF Binary
        break;
      case 'import-obj':
        // Handle import Wavefront OBJ
        break;
      case 'import-fbx':
        // Handle import Autodesk FBX
        break;
      case 'import-dae':
        // Handle import COLLADA
        break;
      case 'import-3ds':
        // Handle import 3D Studio
        break;
      case 'export-gltf':
        // Handle export glTF
        break;
      case 'export-glb':
        // Handle export glTF Binary
        break;
      case 'export-obj':
        // Handle export Wavefront OBJ
        break;
      case 'export-fbx':
        // Handle export Autodesk FBX
        break;
      case 'export-dae':
        // Handle export COLLADA
        break;
      case 'export-stl':
        // Handle export STL
        break;
    }
  }

  private handleEditAction(action: string) {
    console.log('Edit action:', action);
    // Implement edit actions here
    switch (action) {
      case 'undo':
        // Handle undo
        break;
      case 'redo':
        // Handle redo
        break;
      case 'cut':
        // Handle cut
        break;
      case 'copy':
        // Handle copy
        break;
      case 'paste':
        // Handle paste
        break;
    }
  }
}
