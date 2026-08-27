import { Injectable } from '@angular/core';
import { NodeConnection } from '../types/node-graph.types';

@Injectable()
export class ConnectionRendererService {
    private connectionPaths = new Map<number, string>();

    calculateBezierPath(startPos: { x: number; y: number }, endPos: { x: number; y: number }): string {
        const x1 = startPos.x;
        const y1 = startPos.y;
        const x2 = endPos.x;
        const y2 = endPos.y;

        const distance = Math.abs(x2 - x1);
        const controlOffset = Math.min(distance * 0.5, 100);

        const cp1x = x1 + controlOffset;
        const cp1y = y1;
        const cp2x = x2 - controlOffset;

        return `M ${x1} ${y1} C ${cp1x} ${cp1y} ${cp2x} ${y2} ${x2} ${y2}`;
    }

    isPointNearBezier(
        px: number,
        py: number,
        startPos: { x: number; y: number },
        endPos: { x: number; y: number },
        tolerance = 15,
    ): boolean {
        const distance = Math.abs(endPos.x - startPos.x);
        const controlOffset = Math.min(distance * 0.5, 100);

        const cp1x = startPos.x + controlOffset;
        const cp1y = startPos.y;
        const cp2x = endPos.x - controlOffset;
        const cp2y = endPos.y;

        for (let t = 0; t <= 1; t += 0.05) {
            const mt = 1 - t;
            const mt2 = mt * mt;
            const t2 = t * t;

            const x = mt * mt2 * startPos.x + 3 * mt2 * t * cp1x + 3 * mt * t2 * cp2x + t * t2 * endPos.x;

            const y = mt * mt2 * startPos.y + 3 * mt2 * t * cp1y + 3 * mt * t2 * cp2y + t * t2 * endPos.y;

            const dx = px - x;
            const dy = py - y;
            if (dx * dx + dy * dy <= tolerance * tolerance) {
                return true;
            }
        }

        return false;
    }

    updatePaths(
        connections: NodeConnection[],
        socketPositionFn: (
            nodeId: number,
            socketId: string,
            type: 'input' | 'output',
        ) => {
            x: number;
            y: number;
        } | null,
    ): Map<number, string> {
        const nextIds = new Set<number>();

        for (const connection of connections) {
            const startPos = socketPositionFn(connection.fromNodeId, connection.fromOutputId, 'output');
            const endPos = socketPositionFn(connection.toNodeId, connection.toInputId, 'input');

            if (!startPos || !endPos) {
                this.connectionPaths.delete(connection.connectionId);
                continue;
            }

            const path = this.calculateBezierPath(startPos, endPos);
            this.connectionPaths.set(connection.connectionId, path);
            nextIds.add(connection.connectionId);
        }

        for (const id of this.connectionPaths.keys()) {
            if (!nextIds.has(id)) {
                this.connectionPaths.delete(id);
            }
        }

        return this.connectionPaths;
    }

    getPath(connectionId: number): string {
        return this.connectionPaths.get(connectionId) || '';
    }

    getAllPaths(): Map<number, string> {
        return new Map(this.connectionPaths);
    }
}
