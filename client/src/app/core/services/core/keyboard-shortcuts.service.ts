import { inject, Injectable } from '@angular/core';
import { ObjectSelectionService } from '../selection/object-selection.service';
import { ContextMenuService } from './context-menu.service';
import { SceneSaveManagerService } from '@services/scene/scene-save-manager.service';
import { SceneHelpersService } from '@services/scene/scene-helpers.service';
import { isEditableTarget } from '@core/tools/shortcuts/shortcut.utils';
import { ToolShortcutService } from '@app/core/tools/shortcuts/services/tool-shortcut.service';

@Injectable({
    providedIn: 'root',
})
export class KeyboardShortcutsService {
    private readonly objectSelectionService = inject(ObjectSelectionService);
    private readonly contextMenuService = inject(ContextMenuService);
    private readonly sceneSaveManagerService = inject(SceneSaveManagerService);
    private readonly sceneHelpersService = inject(SceneHelpersService);
    private readonly toolShortcutService = inject(ToolShortcutService);

    private initialized = false;

    initializeKeyboardListeners(): void {
        if (this.initialized) {
            return;
        }
        this.initialized = true;
        document.addEventListener('keydown', (event) => this.onKeyDown(event));
    }

    private onKeyDown(event: KeyboardEvent): void {
        const key = event.key.toLowerCase();

        if ((event.ctrlKey || event.metaKey) && key === 's') {
            event.preventDefault();
            void this.handleSave();
            return;
        }

        if (key === 'escape') {
            this.contextMenuService.closeAll();
            return;
        }

        if (isEditableTarget(event.target)) {
            return;
        }

        const viewportId = this.toolShortcutService.hoveredViewportId();
        if (viewportId === null) {
            return;
        }

        if (key === 'g' && event.ctrlKey && event.shiftKey) {
            event.preventDefault();
            this.sceneHelpersService.toggleGrid(viewportId);
        } else if (key === 'a' && !event.shiftKey) {
            this.objectSelectionService.selectAllMeshes();
        }
    }

    private async handleSave(): Promise<void> {
        try {
            await this.sceneSaveManagerService.save('Keyboard shortcut save (Ctrl+S)');
        } catch (error) {
            console.error('[KeyboardShortcuts] Save failed:', error);
        }
    }

    private openAddMenu(): void {
        /* TODO: implement domain-specific context menu event */
    }
}
