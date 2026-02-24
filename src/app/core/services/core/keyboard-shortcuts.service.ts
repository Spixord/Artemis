import { inject, Injectable } from '@angular/core';
import { ObjectSelectionService } from '../selection/object-selection.service';
import { ContextMenuService } from './context-menu.service';
import { MeshCreationService } from '../mesh-creation.service';
import { SceneSaveManagerService } from '@services/scene/scene-save-manager.service';
import { SceneHelpersService } from '@services/scene/scene-helpers.service';

@Injectable({
  providedIn: 'root',
})
export class KeyboardShortcutsService {
  private readonly objectSelectionService = inject(ObjectSelectionService);
  private readonly contextMenuService = inject(ContextMenuService);
  private readonly meshCreationService = inject(MeshCreationService);
  private readonly sceneSaveManagerService = inject(SceneSaveManagerService);
  private readonly sceneHelpersService = inject(SceneHelpersService);

  initializeKeyboardListeners(): void {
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
      this.contextMenuService.closeAll();
    }
  }

  private async handleSave(): Promise<void> {
    try {
      await this.sceneSaveManagerService.save('Keyboard shortcut save (Ctrl+S)');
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

    /* TODO: implement domain-specific context menu event */
  }
}
