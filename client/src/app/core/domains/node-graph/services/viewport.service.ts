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
