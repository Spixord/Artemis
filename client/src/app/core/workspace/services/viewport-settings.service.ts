import { inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { SceneFacadeService } from '@services/scene/scene-facade.service';
import { ViewportIdService } from '@core/workspace/services/viewport-id.service';

/** Per-viewport-workspace view settings. The three.js camera is shared, so with several viewports the last change wins. */
@Injectable()
export class ViewportSettingsService {
    static readonly MIN_NEAR = 0.001;
    static readonly MAX_FAR = 100_000;
    private static readonly MIN_GAP = 0.001;

    private readonly facade = inject(SceneFacadeService);
    private viewportId: number = ViewportIdService.NONE;
    private ready = false;

    readonly clipStart = signal(0.1);
    readonly clipEnd = signal(1000);

    constructor() {
        this.facade.viewportReady$
            .pipe(
                filter((id) => id === this.viewportId),
                takeUntilDestroyed(),
            )
            .subscribe(() => {
                this.ready = true;
                this.apply();
            });
    }

    bind(viewportId: number): void {
        this.viewportId = viewportId;
    }

    setClipStart(value: number): void {
        const max = this.clipEnd() - ViewportSettingsService.MIN_GAP;
        this.clipStart.set(Math.min(max, Math.max(ViewportSettingsService.MIN_NEAR, value)));
        this.apply();
    }

    setClipEnd(value: number): void {
        const min = this.clipStart() + ViewportSettingsService.MIN_GAP;
        this.clipEnd.set(Math.min(ViewportSettingsService.MAX_FAR, Math.max(min, value)));
        this.apply();
    }

    private apply(): void {
        if (!this.ready) {
            return;
        }
        const camera = this.facade.camera;
        camera.near = this.clipStart();
        camera.far = this.clipEnd();
        camera.updateProjectionMatrix();
    }
}
