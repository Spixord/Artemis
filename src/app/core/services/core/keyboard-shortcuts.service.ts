import { inject, Injectable } from '@angular/core';
import { ObjectSelectionService } from '../selection/object-selection.service';
import { ContextMenuService } from './context-menu.service';
import { MeshCreationService } from '../mesh-creation.service';
import { ContextMenuItem } from '@components/context-menu/context-menu.component';

@Injectable({
  providedIn: 'root',
})
export class KeyboardShortcutsService {
  private readonly objectSelectionService = inject(ObjectSelectionService);
  private readonly contextMenuService = inject(ContextMenuService);
  private readonly meshCreationService = inject(MeshCreationService);

  public initializeKeyboardListeners(): void {
    document.addEventListener('keydown', (event) => this.onKeyDown(event));
  }

  private onKeyDown(event: KeyboardEvent): void {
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

  private openAddMenu(event: KeyboardEvent): void {
    // Get the center of the viewport for menu positioning
    const centerX = window.innerWidth / 2;
    const centerY = window.innerHeight / 2;

    // Create a mock mouse event for positioning the context menu at screen center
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
