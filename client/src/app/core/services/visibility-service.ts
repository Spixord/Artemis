import { computed, inject, Injectable, Injector, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { Observable } from 'rxjs';
import { PANEL_IDS } from '@core/workspace/panels/types/panel.types';

const DEFAULTS: Record<string, boolean> = {
    [PANEL_IDS.workspace.nodeEditor.dock]: true,
    [PANEL_IDS.workspace.nodeEditor.sideBar]: true,
    [PANEL_IDS.workspace.nodeEditor.showShaderBall]: true,
};

/** Per-workspace open/closed state. Provide it in the workspace component's `providers`. */
@Injectable()
export class VisibilityService {
    readonly visible = PANEL_IDS;

    private readonly injector = inject(Injector);
    private readonly state = signal<Record<string, boolean>>({ ...DEFAULTS });
    private readonly streams = new Map<string, Observable<boolean>>();

    register(id: string, initial = false): void {
        if (!(id in this.state())) {
            this.state.update((s) => ({ ...s, [id]: initial }));
        }
    }

    isVisible(id: string): boolean {
        return this.state()[id] ?? false;
    }

    toggle(id: string): void {
        this.setVisibility(id, !this.isVisible(id));
    }

    setVisibility(id: string, isVisible: boolean): void {
        this.state.update((s) => ({ ...s, [id]: isVisible }));
    }

    visibility$(id: string): Observable<boolean> {
        let stream = this.streams.get(id);
        if (!stream) {
            stream = toObservable(
                computed(() => this.isVisible(id)),
                { injector: this.injector },
            );
            this.streams.set(id, stream);
        }
        return stream;
    }
}
