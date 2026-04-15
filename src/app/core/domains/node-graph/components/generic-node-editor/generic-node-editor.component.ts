import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  inject,
  Input,
  NgZone,
  OnDestroy,
  OnInit,
  Output,
  ViewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Observable, Subject, takeUntil } from 'rxjs';
import { provideIcons } from '@ng-icons/core';
import { tablerDragDrop, tablerDragDrop2, tablerListTree, tablerX, tablerZoomReset } from '@ng-icons/tabler-icons';

import { GraphCoreService } from '../../services/graph-core.service';
import { ConnectionCoreService } from '../../services/connection-core.service';
import { InteractionService } from '../../services/interaction.service';
import { SocketPositionService } from '../../services/socket-position.service';
import { ConnectionRendererService } from '../../services/connection-renderer.service';
import { DomainRegistryService } from '../../services/domain-registry.service';
import {
  CategoryState,
  GraphNode,
  InputValueChangeEvent,
  NodeConnection,
  NodeDrillDownEvent,
  NodeDropData,
  NodeGraph,
  ViewportState,
} from '../../types/node-graph.types';
import { NodeWrapperComponent } from '@core/domains/node-graph/components/node-wrapper/node-wrapper.component';
import { ViewportService } from '@core/domains/node-graph/services/viewport.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-generic-node-editor',
  standalone: true,
  imports: [CommonModule, FormsModule, NodeWrapperComponent],
  providers: [ViewportService],
  viewProviders: [
    provideIcons({
      tablerListTree,
      tablerZoomReset,
      tablerDragDrop,
      tablerDragDrop2,
      tablerX,
    }),
  ],
  templateUrl: './generic-node-editor.component.html',
})
export class GenericNodeEditorComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('graphContainer', { static: true })
  graphContainer!: ElementRef<HTMLDivElement>;

  @Input() sidebarVisible = true;
  @Input() onCanvasDropHandler?: (
    event: DragEvent,
    worldPosition: { x: number; y: number },
    dropData: NodeDropData,
  ) => void;
  @Output() editorClosed = new EventEmitter<void>();
  @Output() customAction = new EventEmitter<{ nodeId: number; actionId: string }>();
  @Output() inputValueChange = new EventEmitter<InputValueChangeEvent>();
  /** Emitted when the user double-clicks a node to drill into its sub-domain graph */
  @Output() nodeDrillDown = new EventEmitter<NodeDrillDownEvent>();

  graph: NodeGraph | null = null;
  graphNodes: GraphNode[] = [];
  connections: NodeConnection[] = [];
  categories: CategoryState[] = [];
  allCategoriesExpanded = false;
  containerSize = { width: 1000, height: 600 };

  viewport$!: Observable<ViewportState>;
  interaction$!: Observable<any>;

  private destroy$ = new Subject<void>();
  private resizeObserver?: ResizeObserver;
  private animationFrameId?: number;

  // Panning state
  private isPanning = false;
  private panStartX = 0;
  private panStartY = 0;

  // Node dragging state — raw mouse, no CDK
  private draggingNodeId: number | null = null;
  private dragStartWorldPos: { x: number; y: number } | null = null;
  private dragStartMouseWorld: { x: number; y: number } | null = null;

  private dragSocketOffsets = new Map<string, { dx: number; dy: number }>();

  private readonly cdr = inject(ChangeDetectorRef);
  private readonly zone = inject(NgZone);
  private readonly viewportService = inject(ViewportService);
  private readonly graphCoreService = inject(GraphCoreService);
  private readonly connectionCoreService = inject(ConnectionCoreService);
  private readonly interactionService = inject(InteractionService);
  private readonly socketPositionService = inject(SocketPositionService);
  private readonly connectionRendererService = inject(ConnectionRendererService);
  private readonly domainRegistryService = inject(DomainRegistryService);

  ngOnInit(): void {
    this.viewport$ = this.viewportService.viewport;
    this.interaction$ = this.interactionService.state;
    this.setupSubscriptions();
    this.updateContainerSize();
    this.setupResizeObserver();
  }

  ngAfterViewInit(): void {
    this.zone.runOutsideAngular(() => {
      window.addEventListener('pointermove', this.onWindowPointerMove, { passive: false });
      window.addEventListener('pointerup', this.onWindowPointerUp);
    });
  }

  updateConnectionPaths(): void {
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
    }
    this.animationFrameId = requestAnimationFrame(() => {
      this.connectionRendererService.updatePaths(this.connections, (nodeId, socketId, type) =>
        this.socketPositionService.getSocketWorldPosition(nodeId, socketId, type, this.graphContainer.nativeElement),
      );
      // Paths changed — tell Angular to re-check
      this.zone.run(() => this.cdr.markForCheck());
    });
  }

  getConnectionPath(connectionId: number): string {
    return this.connectionRendererService.getPath(connectionId);
  }

  getConnectionColor(type: string): string {
    return this.domainRegistryService.getSocketColorMap().get(type) || '#6b7280';
  }

  onCanvasMouseDown(event: MouseEvent): void {
    if (event.button === 2 || event.button === 1) {
      event.preventDefault();
      event.stopPropagation();
      this.isPanning = true;
      this.panStartX = event.clientX;
      this.panStartY = event.clientY;
      this.graphContainer.nativeElement.style.cursor = 'grabbing';
      this.interactionService.startPanning();
      return;
    }

    if (event.button === 0) {
      const target = event.target as HTMLElement;
      if (target === this.graphContainer.nativeElement || target.tagName === 'svg' || target.tagName === 'path') {
        this.graphCoreService.selectNode(0, false);
      }
    }
  }

  onCanvasMouseMove(event: MouseEvent): void {
    const interaction = this.interactionService.current;

    if (interaction.isConnecting && interaction.connectionStart) {
      const rect = this.graphContainer.nativeElement.getBoundingClientRect();
      const startPos = this.socketPositionService.getSocketScreenPosition(
        interaction.connectionStart.nodeId,
        interaction.connectionStart.socketId,
        interaction.connectionStart.type,
      );

      if (startPos) {
        const worldStart = this.viewportService.screenToWorld(startPos.x - rect.left, startPos.y - rect.top);
        const worldEnd = this.viewportService.screenToWorld(event.clientX - rect.left, event.clientY - rect.top);
        const path = this.connectionRendererService.calculateBezierPath(worldStart, worldEnd);

        this.interactionService.updateConnectionPreview({
          path,
          color: this.getConnectionColor(interaction.connectionStart.socketType),
        });
      }
    }
  }

  onCanvasMouseUp(event: MouseEvent): void {
    if (this.interactionService.current.isConnecting && event.button === 0) {
      const target = event.target as HTMLElement;
      if (target === this.graphContainer.nativeElement || target.tagName === 'svg') {
        this.interactionService.cancelConnection();
      }
    }
  }

  onCanvasContextMenu(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
  }

  onWheel(event: WheelEvent): void {
    if (event.shiftKey) {
      event.preventDefault();

      const rect = this.graphContainer.nativeElement.getBoundingClientRect();
      const mouseScreenX = event.clientX - rect.left;
      const mouseScreenY = event.clientY - rect.top;

      const zoomDirection = event.deltaY > 0 ? -1 : 1;
      const factor = 1 + zoomDirection * 0.1;

      this.viewportService.zoom(factor);
    }
  }

  onCanvasDragOver(event: DragEvent): void {
    event.preventDefault();
    event.dataTransfer!.dropEffect = 'copy';
  }

  onCanvasDrop(event: DragEvent): void {
    event.preventDefault();
    if (!this.onCanvasDropHandler) {
      return;
    }

    const rect = this.graphContainer.nativeElement.getBoundingClientRect();
    const worldPos = this.viewportService.screenToWorld(event.clientX - rect.left, event.clientY - rect.top);
    const dropDataStr = event.dataTransfer?.getData('application/node-def');
    if (!dropDataStr) {
      return;
    }

    try {
      this.onCanvasDropHandler(event, worldPos, JSON.parse(dropDataStr));
    } catch (e) {
      console.error('Failed to parse drop data:', e);
    }
  }

  onNodePointerDown(event: PointerEvent, node: GraphNode): void {
    if (event.button !== 0) {
      return;
    }
    const target = event.target as HTMLElement;
    if (target.closest('[data-socket-id]')) {
      return;
    }

    const isInteractive = !!target.closest('button, input, select, textarea, [data-socket-id], [data-no-drag]');

    if (isInteractive) {
      return;
    }

    event.stopPropagation();

    this.draggingNodeId = node.nodeId;
    this.dragStartWorldPos = { ...node.position };

    const rect = this.graphContainer.nativeElement.getBoundingClientRect();
    this.dragStartMouseWorld = this.viewportService.screenToWorld(event.clientX - rect.left, event.clientY - rect.top);

    this.dragSocketOffsets.clear();
    const connectedConns = this.connections.filter((c) => c.fromNodeId === node.nodeId || c.toNodeId === node.nodeId);

    for (const conn of connectedConns) {
      if (conn.fromNodeId === node.nodeId) {
        const pos = this.socketPositionService.getSocketWorldPosition(
          node.nodeId,
          conn.fromOutputId,
          'output',
          this.graphContainer.nativeElement,
        );
        if (pos) {
          this.dragSocketOffsets.set(`${conn.fromOutputId}_output`, {
            dx: pos.x - node.position.x,
            dy: pos.y - node.position.y,
          });
        }
      }
      if (conn.toNodeId === node.nodeId) {
        const pos = this.socketPositionService.getSocketWorldPosition(
          node.nodeId,
          conn.toInputId,
          'input',
          this.graphContainer.nativeElement,
        );
        if (pos) {
          this.dragSocketOffsets.set(`${conn.toInputId}_input`, {
            dx: pos.x - node.position.x,
            dy: pos.y - node.position.y,
          });
        }
      }
    }

    this.graphCoreService.selectNode(node.nodeId);
  }

  // Runs outside Angular zone for performance
  private onWindowPointerMove = (event: PointerEvent): void => {
    if (this.isPanning) {
      event.preventDefault();
      const deltaX = event.clientX - this.panStartX;
      const deltaY = event.clientY - this.panStartY;
      this.panStartX = event.clientX;
      this.panStartY = event.clientY;

      this.zone.run(() => {
        this.viewportService.pan(deltaX, deltaY);
      });
      return;
    }

    if (this.draggingNodeId && this.dragStartWorldPos && this.dragStartMouseWorld) {
      const rect = this.graphContainer.nativeElement.getBoundingClientRect();
      const currentWorld = this.viewportService.screenToWorld(event.clientX - rect.left, event.clientY - rect.top);

      const newPosition = {
        x: this.dragStartWorldPos.x + (currentWorld.x - this.dragStartMouseWorld.x),
        y: this.dragStartWorldPos.y + (currentWorld.y - this.dragStartMouseWorld.y),
      };

      this.zone.run(() => {
        this.graphCoreService.updateNodePosition(this.draggingNodeId!, newPosition);
        this.schedulePathUpdate();
      });
    }
  };

  private onWindowPointerUp = (event: PointerEvent): void => {
    if (this.isPanning) {
      this.zone.run(() => {
        this.isPanning = false;
        this.graphContainer.nativeElement.style.cursor = 'default';
        this.interactionService.stopPanning();
      });
    }

    if (this.draggingNodeId) {
      this.draggingNodeId = null;
      this.dragStartWorldPos = null;
      this.dragStartMouseWorld = null;
      this.dragSocketOffsets.clear();
      this.zone.run(() => this.schedulePathUpdate());
    }
  };

  onNodeSelect(nodeId: number): void {
    this.graphCoreService.selectNode(nodeId);
  }

  onNodeDblClick(nodeId: number): void {
    const node = this.graphNodes.find((n) => n.nodeId === nodeId);
    if (!node) {
      return;
    }
    this.nodeDrillDown.emit({ nodeUuid: node.uuid, nodeId: node.nodeId, nodeLabel: node.name });
  }

  onNodeDelete(nodeId: number): void {
    this.connections
      .filter((conn) => conn.fromNodeId === nodeId || conn.toNodeId === nodeId)
      .forEach((conn) => this.connectionCoreService.removeConnection(conn.connectionId));
    this.graphCoreService.removeNode(nodeId);
  }

  onSocketMouseDown(event: any): void {
    if (event.type === 'disconnect' && event.connectionId) {
      const connection = this.connections.find((conn) => conn.connectionId === event.connectionId);
      if (connection) {
        this.connectionCoreService.removeConnection(event.connectionId);
        this.interactionService.startConnection({
          nodeId: connection.fromNodeId,
          socketId: connection.fromOutputId,
          socketType: connection.type,
          type: 'output',
        });
      }
      return;
    }

    if (!event.socketPos) {
      return;
    }

    this.interactionService.startConnection({
      nodeId: event.nodeId,
      socketId: event.socketId,
      socketType: event.socketType,
      type: event.type,
    });
  }

  onSocketMouseUp(event: any): void {
    const interaction = this.interactionService.current;
    if (interaction.isConnecting && interaction.connectionStart && event.type !== interaction.connectionStart.type) {
      this.connectionCoreService.addConnection(
        interaction.connectionStart.nodeId,
        interaction.connectionStart.socketId,
        event.nodeId,
        event.socketId,
      );
    }
    this.interactionService.finishConnection();
  }

  onSocketMouseEnter(_event: any): void {}

  onSocketMouseLeave(_event: any): void {
    if (this.interactionService.current.isConnecting) {
      this.interactionService.updateConnectionPreview(null);
    }
  }

  onConnectionClick(event: MouseEvent, connectionId: number): void {
    event.stopPropagation();
    const rect = this.graphContainer.nativeElement.getBoundingClientRect();
    const vp = this.viewportService.current;
    const clickX = (event.clientX - rect.left - vp.panX) / vp.zoom;
    const clickY = (event.clientY - rect.top - vp.panY) / vp.zoom;

    const connection = this.connections.find((conn) => conn.connectionId === connectionId);
    if (!connection) {
      return;
    }

    const startPos = this.socketPositionService.getSocketWorldPosition(
      connection.fromNodeId,
      connection.fromOutputId,
      'output',
      this.graphContainer.nativeElement,
    );
    const endPos = this.socketPositionService.getSocketWorldPosition(
      connection.toNodeId,
      connection.toInputId,
      'input',
      this.graphContainer.nativeElement,
    );

    if (startPos && endPos && this.connectionRendererService.isPointNearBezier(clickX, clickY, startPos, endPos)) {
      const current = this.interactionService.current.selectedConnectionId;
      this.interactionService.selectConnection(current === connectionId ? null : connectionId);
    }
  }

  onConnectionDelete(connectionId: number): void {
    this.connectionCoreService.removeConnection(connectionId);
    this.interactionService.selectConnection(null);
  }

  onInputValueChange(event: any): void {
    this.graphCoreService.updateNodeInputValue(event.nodeId, event.inputName, event.value);
    this.inputValueChange.emit(event);
  }

  onCustomAction(event: any): void {
    this.customAction.emit(event);
  }

  @HostListener('document:keydown', ['$event'])
  onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      this.interactionService.selectConnection(null);
      if (this.interactionService.current.isConnecting) {
        this.interactionService.cancelConnection();
      }
    }
    if ((event.key === 'Delete' || event.key === 'Backspace') && this.interactionService.current.selectedConnectionId) {
      this.onConnectionDelete(this.interactionService.current.selectedConnectionId);
      event.preventDefault();
    }
  }

  resetViewport(): void {
    this.viewportService.reset();
    this.schedulePathUpdate();
  }

  toggleAllCategories(): void {
    this.allCategoriesExpanded = !this.allCategoriesExpanded;
    this.categories.forEach((cat) => (cat.expanded = this.allCategoriesExpanded));
  }

  toggleCategory(name: string): void {
    const cat = this.categories.find((c) => c.name === name);
    if (cat) {
      cat.expanded = !cat.expanded;
    }
  }

  markForCheck(): void {
    this.cdr.markForCheck();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    this.resizeObserver?.disconnect();
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
    }
    window.removeEventListener('pointermove', this.onWindowPointerMove);
    window.removeEventListener('pointerup', this.onWindowPointerUp);
    this.interactionService.reset();
  }

  private schedulePathUpdate(): void {
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
    }

    this.zone.runOutsideAngular(() => {
      this.animationFrameId = requestAnimationFrame(() => {
        this.connectionRendererService.updatePaths(this.connections, (nodeId, socketId, type) => {
          if (this.draggingNodeId === nodeId) {
            const offset = this.dragSocketOffsets.get(`${socketId}_${type}`);
            const node = this.graphNodes.find((n) => n.nodeId === nodeId);
            if (offset && node) {
              return {
                x: node.position.x + offset.dx,
                y: node.position.y + offset.dy,
              };
            }
          }

          return this.socketPositionService.getSocketWorldPosition(
            nodeId,
            socketId,
            type,
            this.graphContainer.nativeElement,
          );
        });
        this.zone.run(() => this.cdr.markForCheck());
      });
    });
  }

  private setupSubscriptions(): void {
    this.graphCoreService.graph$.pipe(takeUntil(this.destroy$)).subscribe((graph) => {
      this.graph = graph;
      this.graphNodes = Array.from(graph.nodes.values());
      this.connections = Array.from(graph.connections.values());
      this.schedulePathUpdate();
    });
  }

  private setupResizeObserver(): void {
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    this.resizeObserver = new ResizeObserver(() => {
      this.updateContainerSize();
      this.schedulePathUpdate();
    });
    this.resizeObserver.observe(this.graphContainer.nativeElement);
  }

  private updateContainerSize(): void {
    const rect = this.graphContainer.nativeElement.getBoundingClientRect();
    this.containerSize = { width: rect.width, height: rect.height };
  }
}
