import { inject, Injectable } from '@angular/core';
import { ViewportService } from './viewport.service';

type SocketType = 'input' | 'output';

type Point = {
  x: number;
  y: number;
};

type SocketAnchor = {
  dx: number;
  dy: number;
};

type SocketKey = `${number}:${string}:${SocketType}`;

@Injectable({ providedIn: 'root' })
export class SocketPositionService {
  private viewportService = inject(ViewportService);
  private socketAnchors = new Map<SocketKey, SocketAnchor>();

  refreshSocketAnchors(containerEl: HTMLElement): void {
    if (!containerEl) {
      return;
    }

    const zoom = Math.max(this.viewportService.current.zoom, 0.0001);

    const nodeElements = containerEl.querySelectorAll<HTMLElement>('[data-node-id]');
    nodeElements.forEach((nodeEl) => {
      const nodeId = Number(nodeEl.dataset['nodeId']);
      if (Number.isNaN(nodeId)) {
        return;
      }

      const nodeRect = nodeEl.getBoundingClientRect();
      const socketElements = nodeEl.querySelectorAll<HTMLElement>('[data-socket-id][data-socket-type]');

      socketElements.forEach((socketEl) => {
        const socketId = socketEl.dataset['socketId'];
        const type = socketEl.dataset['socketType'] as SocketType | undefined;

        if (!socketId || (type !== 'input' && type !== 'output')) {
          return;
        }

        const socketRect = socketEl.getBoundingClientRect();
        const key = `${nodeId}:${socketId}:${type}` as SocketKey;

        this.socketAnchors.set(key, {
          dx: (socketRect.left + socketRect.width / 2 - nodeRect.left) / zoom,
          dy: (socketRect.top + socketRect.height / 2 - nodeRect.top) / zoom,
        });
      });
    });
  }

  invalidate(): void {
    this.socketAnchors.clear();
  }

  getSocketWorldPosition(nodePosition: Point, nodeId: number, socketId: string, type: SocketType): Point | null {
    const key = `${nodeId}:${socketId}:${type}` as SocketKey;
    const anchor = this.socketAnchors.get(key);

    if (!anchor) {
      return null;
    }

    return {
      x: nodePosition.x + anchor.dx,
      y: nodePosition.y + anchor.dy,
    };
  }
}
