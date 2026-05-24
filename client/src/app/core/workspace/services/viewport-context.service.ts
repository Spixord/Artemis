import { ViewportIdService } from '@core/workspace/services/viewport-id.service';
import { Injectable, signal } from '@angular/core';

@Injectable({
    providedIn: 'root',
})
export class ViewportExecutionContextService {
    readonly viewportId = signal<number>(ViewportIdService.NONE);

    setViewportId(id: number): void {
        this.viewportId.set(id);
    }

    getViewportId(): number {
        return this.viewportId();
    }
}
