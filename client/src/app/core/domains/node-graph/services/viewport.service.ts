import { Injectable, signal } from '@angular/core';
import { ViewportState } from '@core/domains/node-graph/types/node-graph.types';

const initialViewport: ViewportState = {
    zoom: 1,
    panX: 0,
    panY: 0,
};

@Injectable()
export class ViewportService {
    private readonly _viewport = signal<ViewportState>(initialViewport);

    readonly viewport = this._viewport.asReadonly();

    get current(): ViewportState {
        return this._viewport();
    }

    pan(deltaX: number, deltaY: number): void {
        this._viewport.update((current) => ({
            ...current,
            panX: current.panX + deltaX,
            panY: current.panY + deltaY,
        }));
    }

    zoom(factor: number): void {
        this._viewport.update((current) => ({
            ...current,
            zoom: Math.max(0.1, Math.min(3.0, current.zoom * factor)),
        }));
    }

    reset(): void {
        this._viewport.set(initialViewport);
    }

    frameRect(x0: number, y0: number, x1: number, y1: number, width: number, height: number, padding = 80): void {
        const w = Math.max(x1 - x0, 1);
        const h = Math.max(y1 - y0, 1);
        const zoom = Math.max(0.1, Math.min(1, (width - padding * 2) / w, (height - padding * 2) / h));

        this._viewport.set({
            zoom,
            panX: width / 2 - ((x0 + x1) / 2) * zoom,
            panY: height / 2 - ((y0 + y1) / 2) * zoom,
        });
    }

    screenToWorld(screenX: number, screenY: number): { x: number; y: number } {
        const v = this.current;
        return {
            x: (screenX - v.panX) / v.zoom,
            y: (screenY - v.panY) / v.zoom,
        };
    }

    worldToScreen(worldX: number, worldY: number): { x: number; y: number } {
        const v = this.current;
        return {
            x: worldX * v.zoom + v.panX,
            y: worldY * v.zoom + v.panY,
        };
    }
}
