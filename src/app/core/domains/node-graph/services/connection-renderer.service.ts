import { Injectable } from '@angular/core';
import { NodeConnection, ViewportState } from '../types/node-graph.types';

@Injectable({ providedIn: 'root' })
export class ConnectionRendererService {
  private connectionPaths = new Map<string, string>();

  calculateBezierPath(
    startPos: { x: number; y: number },
    endPos: { x: number; y: number },
    viewport: ViewportState,
  ): string {
    const x1 = startPos.x * viewport.zoom + viewport.panX;
    const y1 = startPos.y * viewport.zoom + viewport.panY;
    const x2 = endPos.x * viewport.zoom + viewport.panX;
    const y2 = endPos.y * viewport.zoom + viewport.panY;

    const distance = Math.abs(x2 - x1);
    const controlOffset = Math.min(distance * 0.5, 100);

    const cp1x = x1 + controlOffset;
    const cp1y = y1;
    const cp2x = x2 - controlOffset;
    const cp2y = y2;

    return `M ${x1} ${y1} C ${cp1x} ${cp1y} ${cp2x} ${cp2y} ${x2} ${y2}`;
  }

  isPointNearBezier(
    px: number,
    py: number,
    startPos: { x: number; y: number },
    endPos: { x: number; y: number },
    tolerance: number = 15,
  ): boolean {
    for (let t = 0; t <= 1; t += 0.05) {
      const mt = 1 - t;
      const mt2 = mt * mt;
      const mt3 = mt2 * mt;
      const t2 = t * t;
      const t3 = t2 * t;

      const x =
        mt3 * startPos.x +
        3 * mt2 * t * (startPos.x + 100) +
        3 * mt * t2 * (endPos.x - 100) +
        t3 * endPos.x;

      const y =
        mt3 * startPos.y +
        3 * mt2 * t * startPos.y +
        3 * mt * t2 * endPos.y +
        t3 * endPos.y;

      const dist = Math.sqrt(Math.pow(px - x, 2) + Math.pow(py - y, 2));
      if (dist <= tolerance) return true;
    }
    return false;
  }

  updatePaths(
    connections: NodeConnection[],
    socketPositionFn: (
      nodeId: string,
      socketId: string,
      type: 'input' | 'output',
    ) => { x: number; y: number } | null,
    viewport: ViewportState,
  ): Map<string, string> {
    const newPaths = new Map<string, string>();

    for (const connection of connections) {
      const startPos = socketPositionFn(
        connection.fromNodeId,
        connection.fromOutputId,
        'output',
      );
      const endPos = socketPositionFn(
        connection.toNodeId,
        connection.toInputId,
        'input',
      );

      if (startPos && endPos) {
        const path = this.calculateBezierPath(startPos, endPos, viewport);
        newPaths.set(connection.id, path);
      }
    }

    this.connectionPaths = newPaths;
    return newPaths;
  }

  getPath(connectionId: string): string {
    return this.connectionPaths.get(connectionId) || '';
  }

  getAllPaths(): Map<string, string> {
    return new Map(this.connectionPaths);
  }
}
