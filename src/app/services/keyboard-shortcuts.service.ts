import { inject, Injectable } from '@angular/core';
import { ObjectSelectionService } from './object-selection.service';
import { ContextMenuService } from './context-menu.service';
import { MeshCreationService } from './mesh-creation.service';
import { ContextMenuItem } from '@components/context-menu/context-menu.component';
import { SceneHelpersService } from '@services/scene-helpers.service';

@Injectable({
  providedIn: 'root',
})
export class KeyboardShortcutsService {
  private readonly objectSelectionService = inject(ObjectSelectionService);
  private readonly contextMenuService = inject(ContextMenuService);
  private readonly meshCreationService = inject(MeshCreationService);
  private readonly sceneHelpersService = inject(SceneHelpersService);

  public initializeKeyboardListeners(): void {
    document.addEventListener('keydown', (event) => this.onKeyDown(event));
  }

  private onKeyDown(event: KeyboardEvent): void {
    // Existing shortcut: Select All
    if (event.key === 'a' || event.key === 'A') {
      if (!event.shiftKey) {
        this.objectSelectionService.selectAllMeshes();
      }
    }

    // New shortcut: Shift+A to open Add menu
    if ((event.key === 'a' || event.key === 'A') && event.shiftKey) {
      event.preventDefault();
      this.openAddMenu(event);
    }

    // Escape key to close any open menus
    if (event.key === 'Escape') {
      this.contextMenuService.close();
    }

    if (
      (event.key === 'g' || event.key === 'G') &&
      event.ctrlKey &&
      event.shiftKey
    ) {
      event.preventDefault();
      this.sceneHelpersService.toggleGrid();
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
        action: () => {
          this.meshCreationService.addCube();
          this.contextMenuService.close();
        },
      },
      {
        label: 'Sphere',
        action: () => {
          this.meshCreationService.addSphere();
          this.contextMenuService.close();
        },
      },
      {
        label: 'Plane',
        action: () => {
          this.meshCreationService.addPlane();
          this.contextMenuService.close();
        },
      },
      {
        label: 'Cylinder',
        action: () => {
          this.meshCreationService.addCylinder();
          this.contextMenuService.close();
        },
      },
      {
        label: 'Cone',
        action: () => {
          this.meshCreationService.addCone();
          this.contextMenuService.close();
        },
      },
      {
        label: 'Torus',
        action: () => {
          this.meshCreationService.addTorus();
          this.contextMenuService.close();
        },
      },
      {
        label: 'Icosphere',
        action: () => {
          this.meshCreationService.addIcosphere();
          this.contextMenuService.close();
        },
      },
    ];

    this.contextMenuService.openContextMenu(mockMouseEvent, addMenuItems);
  }
}
