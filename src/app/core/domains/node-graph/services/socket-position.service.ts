import { Injectable } from '@angular/core';
import { ViewportService } from './viewport.service';

@Injectable({ providedIn: 'root' })
export class SocketPositionService {
  constructor(private viewportService: ViewportService) {}

  getSocketWorldPosition(
    nodeId: string,
    socketId: string,
    type: string,
    containerEl: HTMLElement,
  ): { x: number; y: number } | null {
    const socketSelector = `[data-node-id="${nodeId}"] [data-socket-id="${socketId}"]`;
    const socketEl = document.querySelector(
      socketSelector,
    ) as HTMLElement | null;
    if (!socketEl || !containerEl) return null;

    const socketRect = socketEl.getBoundingClientRect();
    const containerRect = containerEl.getBoundingClientRect();

    // screen coords relative to container top-left
    const screenX = socketRect.left + socketRect.width / 2 - containerRect.left;
    const screenY = socketRect.top + socketRect.height / 2 - containerRect.top;

    // convert to world using viewport service
    const world = this.viewportService.screenToWorld(screenX, screenY);
    return { x: world.x, y: world.y };
  }

  getSocketScreenPosition(
    nodeId: string,
    socketId: string,
    type: 'input' | 'output',
  ): { x: number; y: number } | null {
    const socketElement = this.findSocketElement(nodeId, socketId, type);
    if (!socketElement) return null;

    const rect = socketElement.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
  }

  private findSocketElement(
    nodeId: string,
    socketId: string,
    type: 'input' | 'output',
  ): HTMLElement | null {
    const nodeElement = document.querySelector(`[data-node-id="${nodeId}"]`);
    if (!nodeElement) return null;

    return nodeElement.querySelector(
      `[data-socket-id="${socketId}"][data-socket-type="${type}"]`,
    ) as HTMLElement | null;
  }
}
