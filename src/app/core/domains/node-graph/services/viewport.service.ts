import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { ViewportState } from '@core/domains/node-graph/types/node-graph.types';

@Injectable({ providedIn: 'root' })
export class ViewportService {
  private viewport$ = new BehaviorSubject<ViewportState>({
    zoom: 1,
    panX: 0,
    panY: 0,
  });

  readonly viewport = this.viewport$.asObservable();

  get current(): ViewportState {
    return this.viewport$.value;
  }

  pan(deltaX: number, deltaY: number): void {
    const current = this.viewport$.value;
    this.viewport$.next({
      ...current,
      panX: current.panX + deltaX,
      panY: current.panY + deltaY,
    });
  }

  zoom(factor: number): void {
    const current = this.viewport$.value;
    const oldZoom = current.zoom;
    const newZoom = Math.max(0.1, Math.min(3.0, current.zoom * factor));
    const zoomRatio = newZoom / oldZoom;

    this.viewport$.next({
      zoom: newZoom,
      panX: current.panX * zoomRatio,
      panY: current.panY * zoomRatio,
    });
  }

  reset(): void {
    this.viewport$.next({ zoom: 1, panX: 0, panY: 0 });
  }

  screenToWorld(screenX: number, screenY: number) {
    const v = this.current; // contains { panX, panY, zoom }
    return {
      x: (screenX - v.panX) / v.zoom,
      y: (screenY - v.panY) / v.zoom,
    };
  }

  worldToScreen(worldX: number, worldY: number) {
    const v = this.current;
    return {
      x: worldX * v.zoom + v.panX,
      y: worldY * v.zoom + v.panY,
    };
  }
}
