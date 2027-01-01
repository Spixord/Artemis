import { inject, Injectable } from '@angular/core';
import { ContextMenuService } from './context-menu.service';
import { SceneSaveManagerService } from '@services/scene/scene-save-manager.service';
import { ToolShortcutService } from '@app/core/tools/shortcuts/services/tool-shortcut.service';

/** Registers shortcuts that work in every workspace. Workspace-specific ones are registered by the workspace. */
@Injectable({
    providedIn: 'root',
})
export class KeyboardShortcutsService {
    private readonly contextMenuService = inject(ContextMenuService);
    private readonly sceneSaveManagerService = inject(SceneSaveManagerService);
    private readonly toolShortcutService = inject(ToolShortcutService);

    private initialized = false;

    initializeKeyboardListeners(): void {
        if (this.initialized) {
            return;
        }
        this.initialized = true;

        this.toolShortcutService.registerGlobal('save', () => this.handleSave(), { whileTyping: true });
        this.toolShortcutService.registerGlobal('close-menus', () => this.contextMenuService.closeAll(), {
            whileTyping: true,
        });
    }

    private async handleSave(): Promise<void> {
        try {
            await this.sceneSaveManagerService.save('Keyboard shortcut save (Ctrl+S)');
        } catch (error) {
            console.error('[KeyboardShortcuts] Save failed:', error);
        }
    }
}
