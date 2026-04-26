import { inject, Injectable, signal } from '@angular/core';
import { ViewportService } from './viewport.service';
import { ConnectionSnapTarget, GraphNode, SocketType } from '@core/domains/node-graph/types/node-graph.types';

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
    private readonly viewportService = inject(ViewportService);

    readonly socketAnchors = signal<Map<SocketKey, SocketAnchor>>(new Map());

    refreshSocketAnchors(containerEl: HTMLElement): void {
        if (!containerEl) {
            return;
        }

        const next = new Map<SocketKey, SocketAnchor>();

        const nodeElements = containerEl.querySelectorAll<HTMLElement>('[data-node-id]');
        nodeElements.forEach((nodeEl) => {
            const nodeId = Number(nodeEl.dataset['nodeId']);
            if (Number.isNaN(nodeId)) {
                return;
            }

            const nodeRect = nodeEl.getBoundingClientRect();

            const layoutWidth = nodeEl.offsetWidth;
            const domZoom =
                layoutWidth > 0 ? nodeRect.width / layoutWidth : Math.max(this.viewportService.current.zoom, 0.0001);

            const socketElements = nodeEl.querySelectorAll<HTMLElement>('[data-socket-id][data-socket-type]');

            socketElements.forEach((socketEl) => {
                const socketId = socketEl.dataset['socketId'];
                const type = socketEl.dataset['socketType'] as SocketType | undefined;

                if (!socketId || (type !== 'input' && type !== 'output')) {
                    return;
                }

                const socketRect = socketEl.getBoundingClientRect();
                const key = `${nodeId}:${socketId}:${type}` as SocketKey;

                next.set(key, {
                    dx: (socketRect.left + socketRect.width / 2 - nodeRect.left) / domZoom,
                    dy: (socketRect.top + socketRect.height / 2 - nodeRect.top) / domZoom,
                });
            });
        });

        this.socketAnchors.set(next);
    }

    findClosestSocket(
        nodes: GraphNode[],
        worldPoint: Point,
        socketType: SocketType,
        options?: {
            maxDistancePx?: number;
            excludeNodeId?: number;
            excludeSocketId?: string;
        },
    ): ConnectionSnapTarget | null {
        const zoom = Math.max(this.viewportService.current.zoom, 0.0001);
        const maxDistanceWorld = (options?.maxDistancePx ?? 30) / zoom;

        const nodesById = new Map(nodes.map((node) => [node.nodeId, node] as const));
        let best: ConnectionSnapTarget | null = null;

        for (const [key, anchor] of this.socketAnchors()) {
            const [nodeIdStr, socketId, type] = key.split(':') as [string, string, SocketType];
            if (type !== socketType) {
                continue;
            }

            const nodeId = Number(nodeIdStr);
            if (options?.excludeNodeId === nodeId && options?.excludeSocketId === socketId) {
                continue;
            }

            const node = nodesById.get(nodeId);
            if (!node) {
                continue;
            }

            const socketWorld = {
                x: node.position.x + anchor.dx,
                y: node.position.y + anchor.dy,
            };

            const distance = Math.hypot(worldPoint.x - socketWorld.x, worldPoint.y - socketWorld.y);
            if (distance > maxDistanceWorld) {
                continue;
            }

            if (!best || distance < best.distance) {
                best = {
                    nodeId,
                    socketId,
                    socketType: type,
                    worldPosition: socketWorld,
                    distance,
                };
            }
        }

        return best;
    }

    clear(): void {
        this.socketAnchors.set(new Map());
    }

    getSocketWorldPosition(nodePosition: Point, nodeId: number, socketId: string, type: SocketType): Point | null {
        const key = `${nodeId}:${socketId}:${type}` as SocketKey;
        const anchor = this.socketAnchors().get(key);

        if (!anchor) {
            return null;
        }

        return {
            x: nodePosition.x + anchor.dx,
            y: nodePosition.y + anchor.dy,
        };
    }
}
