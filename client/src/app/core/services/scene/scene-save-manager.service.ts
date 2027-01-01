import {inject, Injectable} from '@angular/core';
import {Subject} from 'rxjs';
import {SaveResult, SceneSaveService} from './scene-save.service';
import {SceneCoreService} from '@services/scene/scene-core.service';

export type SaveState = {
    isSaving: boolean;
    lastSaveTime?: Date;
    lastError?: string;
};

@Injectable({
    providedIn: 'any',
})
export class SceneSaveManagerService {
    private readonly sceneSaveService = inject(SceneSaveService);
    private readonly sceneCoreService = inject(SceneCoreService);

    private saveState$ = new Subject<SaveState>();
    private saveResult$ = new Subject<SaveResult>();

    private currentSaveState: SaveState = { isSaving: false };
    private autosaveTimer: any;
    private autoSaveIntervalMs = 30000; // 30 seconds

    /**
     * Manual save: serialize + upload + create working snapshot (no commit)
     */
    async save(message = 'Manual save'): Promise<SaveResult> {
        if (this.currentSaveState.isSaving) {
            console.warn('[SceneSaveManager] Save already in progress');
            return Promise.reject(new Error('Save already in progress'));
        }

        this.updateSaveState({ isSaving: true });

        try {
            const sceneId = this.sceneCoreService.scene.userData['sceneId'];
            if (!sceneId) {
                throw new Error('No scene ID found. Create or load a scene first.');
            }

            const result = await this.sceneSaveService.saveScene(sceneId, message, false);

            this.updateSaveState({
                isSaving: false,
                lastSaveTime: new Date(),
            });

            this.saveResult$.next(result);
            console.log('[SceneSaveManager] Save complete');
            return result;
        } catch (error) {
            const errorMsg = error instanceof Error ? error.message : 'Unknown error';
            this.updateSaveState({
                isSaving: false,
                lastError: errorMsg,
            });
            console.error('[SceneSaveManager] Save failed:', error);
            throw error;
        }
    }

    /**
     * Commit save: serialize + upload + create working snapshot + create commit
     */
    async commitAndSave(message = 'Scene update'): Promise<SaveResult> {
        if (this.currentSaveState.isSaving) {
            console.warn('[SceneSaveManager] Save already in progress');
            return Promise.reject(new Error('Save already in progress'));
        }

        this.updateSaveState({ isSaving: true });

        try {
            const sceneId = this.sceneCoreService.scene.userData['sceneId'];
            if (!sceneId) {
                throw new Error('No scene ID found. Create or load a scene first.');
            }

            const result = await this.sceneSaveService.saveScene(sceneId, message, true);

            this.updateSaveState({
                isSaving: false,
                lastSaveTime: new Date(),
            });

            this.saveResult$.next(result);
            console.log('[SceneSaveManager] Commit and save complete');
            return result;
        } catch (error) {
            const errorMsg = error instanceof Error ? error.message : 'Unknown error';
            this.updateSaveState({
                isSaving: false,
                lastError: errorMsg,
            });
            console.error('[SceneSaveManager] Commit and save failed:', error);
            throw error;
        }
    }

    /**
     * Start autosave at regular intervals
     */
    startAutosave(intervalMs: number = this.autoSaveIntervalMs): void {
        this.stopAutosave();
        this.autoSaveIntervalMs = intervalMs;

        this.autosaveTimer = setInterval(() => {
            this.save('Autosave').catch((err) => console.error('[SceneSaveManager] Autosave failed:', err));
        }, intervalMs);

        console.log(`[SceneSaveManager] Autosave started every ${intervalMs}ms`);
    }

    /**
     * Stop autosave
     */
    stopAutosave(): void {
        if (this.autosaveTimer) {
            clearInterval(this.autosaveTimer);
            this.autosaveTimer = null;
            console.log('[SceneSaveManager] Autosave stopped');
        }
    }

    getSaveState() {
        return this.currentSaveState;
    }

    getSaveState$() {
        return this.saveState$.asObservable();
    }

    getSaveResult$() {
        return this.saveResult$.asObservable();
    }

    private updateSaveState(partial: Partial<SaveState>): void {
        this.currentSaveState = { ...this.currentSaveState, ...partial };
        this.saveState$.next(this.currentSaveState);
    }
}
