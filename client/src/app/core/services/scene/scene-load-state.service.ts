import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class SceneLoadStateService {
    private readonly _active = signal(false);
    private readonly _label = signal('');
    private readonly _progress = signal(0);
    private readonly _loadRevision = signal(0);

    readonly active = this._active.asReadonly();
    readonly label = this._label.asReadonly();
    readonly progress = this._progress.asReadonly();
    /** Increments every time a load finishes. */
    readonly loadRevision = this._loadRevision.asReadonly();

    begin(): void {
        this._progress.set(0);
        this._label.set('Loading');
        this._active.set(true);
    }

    step(label: string, progress: number): void {
        this._label.set(label);
        this._progress.set(Math.min(100, Math.max(0, progress)));
    }

    end(): void {
        this._active.set(false);
        this._loadRevision.update((value) => value + 1);
    }
}
