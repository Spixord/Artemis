import { inject, Injectable } from '@angular/core';
import { ObjectSelectionService } from '../selection/object-selection.service';
import { ContextMenuService } from './context-menu.service';
import { MeshCreationService } from '../mesh-creation.service';
import { SceneSaveManagerService } from '@services/scene/scene-save-manager.service';
import { ContextMenuItem } from '@components/context-menu/context-menu.component';
import { SceneHelpersService } from '@services/scene/scene-helpers.service';

@Injectable({
  providedIn: 'root',
})
export class KeyboardShortcutsService {
  private readonly objectSelectionService = inject(ObjectSelectionService);
  private readonly contextMenuService = inject(ContextMenuService);
  private readonly meshCreationService = inject(MeshCreationService);
  private readonly sceneSaveManager = inject(SceneSaveManagerService);
  private readonly sceneHelpersService = inject(SceneHelpersService);

  public initializeKeyboardListeners(): void {
    document.addEventListener('keydown', (event) => this.onKeyDown(event));
  }

  private onKeyDown(event: KeyboardEvent): void {
    if ((event.key === 'g' || event.key === 'G') && event.ctrlKey && event.shiftKey) {
      event.preventDefault();
      this.sceneHelpersService.toggleGrid();
    }

    // Ctrl+S or Cmd+S to save
    if ((event.ctrlKey || event.metaKey) && (event.key === 's' || event.key === 'S')) {
      event.preventDefault();
      this.handleSave();
      return;
    }

    // Select All
    if (event.key === 'a' || event.key === 'A') {
      if (!event.shiftKey) {
        this.objectSelectionService.selectAllMeshes();
      }
    }

    // Shift+A to open Add menu
    if ((event.key === 'a' || event.key === 'A') && event.shiftKey) {
      event.preventDefault();
      this.openAddMenu(event);
    }

    // Escape key to close any open menus
    if (event.key === 'Escape') {
      this.contextMenuService.close();
    }
  }

  private async handleSave(): Promise<void> {
    try {
      console.log('[KeyboardShortcuts] Ctrl+S pressed - saving scene');
      await this.sceneSaveManager.save('Keyboard shortcut save (Ctrl+S)');
      console.log('[KeyboardShortcuts] Save completed');
    } catch (error) {
      console.error('[KeyboardShortcuts] Save failed:', error);
    }
  }

  private openAddMenu(event: KeyboardEvent): void {
    const centerX = window.innerWidth / 2;
    const centerY = window.innerHeight / 2;

    const mockMouseEvent = new MouseEvent('contextmenu', {
      clientX: centerX,
      clientY: centerY,
      bubbles: true,
      cancelable: true,
    });

    const addMenuItems: ContextMenuItem[] = [
      {
        label: 'Cube',
        action: async () => {
          try {
            await this.meshCreationService.addCube();
            this.contextMenuService.close();
          } catch (error) {
            console.error('Failed to add cube:', error);
          }
        },
      },
      {
        label: 'Sphere',
        action: async () => {
          try {
            await this.meshCreationService.addSphere();
            this.contextMenuService.close();
          } catch (error) {
            console.error('Failed to add sphere:', error);
          }
        },
      },
      {
        label: 'Plane',
        action: async () => {
          try {
            await this.meshCreationService.addPlane();
            this.contextMenuService.close();
          } catch (error) {
            console.error('Failed to add plane:', error);
          }
        },
      },
      {
        label: 'Cylinder',
        action: async () => {
          try {
            await this.meshCreationService.addCylinder();
            this.contextMenuService.close();
          } catch (error) {
            console.error('Failed to add cylinder:', error);
          }
        },
      },
      {
        label: 'Cone',
        action: async () => {
          try {
            await this.meshCreationService.addCone();
            this.contextMenuService.close();
          } catch (error) {
            console.error('Failed to add cone:', error);
          }
        },
      },
      {
        label: 'Torus',
        action: async () => {
          try {
            await this.meshCreationService.addTorus();
            this.contextMenuService.close();
          } catch (error) {
            console.error('Failed to add torus:', error);
          }
        },
      },
      {
        label: 'Icosphere',
        action: async () => {
          try {
            await this.meshCreationService.addIcosphere();
            this.contextMenuService.close();
          } catch (error) {
            console.error('Failed to add icosphere:', error);
          }
        },
      },
    ];

    this.contextMenuService.openContextMenu(mockMouseEvent, addMenuItems);
  }
}
