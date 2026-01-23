import {
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  inject,
  Input,
  OnDestroy,
  OnInit,
  Output,
  ViewChild,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { debounceTime, Observable, Subject, takeUntil } from 'rxjs';
import { provideIcons } from '@ng-icons/core';
import {
  tablerDragDrop,
  tablerDragDrop2,
  tablerListTree,
  tablerX,
  tablerZoomReset,
} from '@ng-icons/tabler-icons';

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
  NodeDropData,
  NodeGraph,
  ViewportState,
} from '../../types/node-graph.types';
import { CdkDrag } from '@angular/cdk/drag-drop';
import { NodeWrapperComponent } from '@core/domains/node-graph/components/node-wrapper/node-wrapper.component';
import { ViewportService } from '@core/domains/node-graph/services/viewport.service';

@Component({
  selector: 'app-generic-node-editor',
  standalone: true,
  imports: [CommonModule, FormsModule, NodeWrapperComponent, CdkDrag],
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
export class GenericNodeEditorComponent implements OnInit, OnDestroy {
  @ViewChild('graphContainer', { static: true })
  graphContainer!: ElementRef<HTMLDivElement>;

  @Input() sidebarVisible = true;
  @Input() onCanvasDropHandler?: (
    event: DragEvent,
    worldPosition: { x: number; y: number },
    dropData: NodeDropData,
  ) => void;
  @Output() editorClosed = new EventEmitter<void>();
  @Output() customAction = new EventEmitter<{
    nodeId: string;
    actionId: string;
  }>();
  @Output() inputValueChange = new EventEmitter<InputValueChangeEvent>();

  // State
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
  private updatePathsSubject = new Subject<void>();
  private isPanning = false;
  private panStartX = 0;
  private panStartY = 0;
  private animationFrameId?: number;
  private draggedNodeId: string | null = null;
  private dragStartPosition: { x: number; y: number } | null = null;

  private readonly viewportService = inject(ViewportService);
  private readonly graphCoreService = inject(GraphCoreService);
  private readonly connectionCoreService = inject(ConnectionCoreService);
  private readonly interactionService = inject(InteractionService);
  private readonly socketPositionService = inject(SocketPositionService);
  private readonly connectionRendererService = inject(
    ConnectionRendererService,
  );
  private readonly domainRegistryService = inject(DomainRegistryService);

  ngOnInit(): void {
    this.viewport$ = this.viewportService.viewport;
    this.interaction$ = this.interactionService.state;

    this.setupSubscriptions();
    this.updateContainerSize();
    this.setupResizeObserver();
    this.setupPathUpdates();
  }

  private setupSubscriptions(): void {
    this.graphCoreService.graph$
      .pipe(takeUntil(this.destroy$))
      .subscribe((graph) => {
        this.graph = graph;
        this.graphNodes = Array.from(graph.nodes.values());
        this.connections = Array.from(graph.connections.values());
        this.updatePathsSubject.next();
      });
  }

  private setupResizeObserver(): void {
    if (typeof ResizeObserver === 'undefined') return;

    this.resizeObserver = new ResizeObserver(() => {
      this.updateContainerSize();
      this.updatePathsSubject.next();
    });
    this.resizeObserver.observe(this.graphContainer.nativeElement);
  }

  private setupPathUpdates(): void {
    this.updatePathsSubject
      .pipe(debounceTime(16), takeUntil(this.destroy$))
      .subscribe(() => {
        this.updateConnectionPaths();
      });
  }

  private updateContainerSize(): void {
    const rect = this.graphContainer.nativeElement.getBoundingClientRect();
    this.containerSize = { width: rect.width, height: rect.height };
  }

  updateConnectionPaths(): void {
    if (this.animationFrameId) cancelAnimationFrame(this.animationFrameId);

    this.animationFrameId = requestAnimationFrame(() => {
      this.connectionRendererService.updatePaths(
        this.connections,
        (nodeId, socketId, type) =>
          this.socketPositionService.getSocketWorldPosition(
            nodeId,
            socketId,
            type,
            this.graphContainer.nativeElement,
          ),
        this.viewportService.current,
      );
    });
  }

  getConnectionPath(connectionId: string): string {
    return this.connectionRendererService.getPath(connectionId);
  }

  getConnectionColor(type: string): string {
    const colorMap = this.domainRegistryService.getSocketColorMap();
    return colorMap.get(type) || '#6b7280';
  }

  // Canvas events
  onCanvasMouseDown(event: MouseEvent): void {
    // Right click or middle mouse button for panning
    if (event.button === 2 || event.button === 1) {
      event.preventDefault();
      event.stopPropagation();

      this.isPanning = true;
      this.panStartX = event.clientX;
      this.panStartY = event.clientY;
      this.graphContainer.nativeElement.style.cursor = 'grabbing';
      this.interactionService.startPanning();
    } else if (event.button === 0) {
      // Left click on canvas - deselect all
      const target = event.target as HTMLElement;
      if (
        target === this.graphContainer.nativeElement ||
        target.tagName === 'svg' ||
        target.tagName === 'path'
      ) {
        this.graphCoreService.selectNode('', false); // Deselect all
      }
    }
  }

  onCanvasMouseMove(event: MouseEvent): void {
    if (this.isPanning) {
      event.preventDefault();
      event.stopPropagation();

      const deltaX = event.clientX - this.panStartX;
      const deltaY = event.clientY - this.panStartY;

      this.viewportService.pan(deltaX, deltaY);

      this.panStartX = event.clientX;
      this.panStartY = event.clientY;

      this.updatePathsSubject.next();
    }

    // Update connection preview when connecting
    const interaction = this.interactionService.current;
    if (interaction.isConnecting && interaction.connectionStart) {
      const rect = this.graphContainer.nativeElement.getBoundingClientRect();

      // Get start position in SCREEN space
      const startPos = this.socketPositionService.getSocketScreenPosition(
        interaction.connectionStart.nodeId,
        interaction.connectionStart.socketId,
        interaction.connectionStart.type,
      );

      if (startPos) {
        // Both positions now in screen space - convert to world for path calculation
        const worldStart = this.viewportService.screenToWorld(
          startPos.x - rect.left,
          startPos.y - rect.top,
        );
        const worldEnd = this.viewportService.screenToWorld(
          event.clientX - rect.left,
          event.clientY - rect.top,
        );

        const path = this.connectionRendererService.calculateBezierPath(
          worldStart,
          worldEnd,
          this.viewportService.current,
        );

        this.interactionService.updateConnectionPreview({
          path,
          color: this.getConnectionColor(
            interaction.connectionStart.socketType,
          ),
        });
      }
    }
  }

  onCanvasMouseUp(event: MouseEvent): void {
    if (this.isPanning) {
      event.preventDefault();
      event.stopPropagation();

      this.isPanning = false;
      this.graphContainer.nativeElement.style.cursor = 'default';
      this.interactionService.stopPanning();
    }

    // Cancel connection if clicking on canvas while connecting
    if (this.interactionService.current.isConnecting && event.button === 0) {
      const target = event.target as HTMLElement;
      // Only cancel if clicking directly on canvas/svg, not on nodes/sockets
      if (
        target === this.graphContainer.nativeElement ||
        target.tagName === 'svg'
      ) {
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
      const factor = event.deltaY > 0 ? 0.9 : 1.1;
      this.viewportService.zoom(factor);
      this.updatePathsSubject.next();
    }
  }

  onCanvasDragOver(event: DragEvent): void {
    event.preventDefault();
    event.dataTransfer!.dropEffect = 'copy';
  }

  onCanvasDrop(event: DragEvent): void {
    event.preventDefault();

    if (this.onCanvasDropHandler) {
      const rect = this.graphContainer.nativeElement.getBoundingClientRect();
      const screenX = event.clientX - rect.left;
      const screenY = event.clientY - rect.top;
      const worldPos = this.viewportService.screenToWorld(screenX, screenY);

      // Extract drop data - keep as string format
      const dropDataStr = event.dataTransfer?.getData('application/node-def');
      if (!dropDataStr) {
        console.warn('No valid drop data provided');
        return;
      }

      try {
        const dropData = JSON.parse(dropDataStr);
        this.onCanvasDropHandler(event, worldPos, dropData);
      } catch (error) {
        console.error('Failed to parse drop data:', error);
      }
    }
  }

  // Node events
  onNodeSelect(nodeId: string): void {
    this.graphCoreService.selectNode(nodeId);
  }

  onNodeDelete(nodeId: string): void {
    // Remove connections first
    const connectionsToRemove = this.connections.filter(
      (c) => c.fromNodeId === nodeId || c.toNodeId === nodeId,
    );
    connectionsToRemove.forEach((c) =>
      this.connectionCoreService.removeConnection(c.id),
    );
    // Remove node through GraphCoreService
    this.graphCoreService.removeNode(nodeId);
  }

  onNodeDragMove(event: any): void {
    if (!this.draggedNodeId) return;

    const viewport = this.viewportService.current;

    // Get drag delta in screen space
    const delta = event.distance;

    // Convert to world space delta
    const worldDeltaX = delta.x / viewport.zoom;
    const worldDeltaY = delta.y / viewport.zoom;

    const node = this.graphNodes.find((n) => n.id === this.draggedNodeId);
    if (node && this.dragStartPosition) {
      // Update position based on start position + delta
      const newPosition = {
        x: this.dragStartPosition.x + worldDeltaX,
        y: this.dragStartPosition.y + worldDeltaY,
      };

      this.graphCoreService.updateNodePosition(this.draggedNodeId, newPosition);
      this.updatePathsSubject.next();
    }
  }

  onNodeDragStart(event: any): void {
    const nodeId = event.source.data.id;
    this.draggedNodeId = nodeId;

    const node = this.graphNodes.find((n) => n.id === nodeId);
    if (node) {
      this.dragStartPosition = { ...node.position };
    }
  }

  onNodeDragEnd(event: any): void {
    if (!this.draggedNodeId) return;

    // Reset the CDK drag position to prevent offset accumulation
    event.source._dragRef.reset();

    this.draggedNodeId = null;
    this.dragStartPosition = null;

    // Final path update
    this.updatePathsSubject.next();
  }

  // Socket events
  onSocketMouseDown(event: any): void {
    if (event.type === 'disconnect' && event.connectionId) {
      // Handle disconnect-reconnect
      const connection = this.connections.find(
        (c) => c.id === event.connectionId,
      );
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

    if (!event.socketPos) return;

    this.interactionService.startConnection({
      nodeId: event.nodeId,
      socketId: event.socketId,
      socketType: event.socketType,
      type: event.type,
    });
  }

  onSocketMouseUp(event: any): void {
    const interaction = this.interactionService.current;
    if (
      interaction.isConnecting &&
      interaction.connectionStart &&
      event.type !== interaction.connectionStart.type
    ) {
      this.connectionCoreService.addConnection(
        interaction.connectionStart.nodeId,
        interaction.connectionStart.socketId,
        event.nodeId,
        event.socketId,
      );
    }
    this.interactionService.finishConnection();
  }

  onSocketMouseEnter(event: any): void {
    // Preview validation handled by component
  }

  onSocketMouseLeave(event: any): void {
    const interaction = this.interactionService.current;
    if (interaction.isConnecting) {
      this.interactionService.updateConnectionPreview(null);
    }
  }

  // Connection events
  onConnectionClick(event: MouseEvent, connectionId: string): void {
    event.stopPropagation();
    const rect = this.graphContainer.nativeElement.getBoundingClientRect();
    const clickX =
      (event.clientX - rect.left - this.viewportService.current.panX) /
      this.viewportService.current.zoom;
    const clickY =
      (event.clientY - rect.top - this.viewportService.current.panY) /
      this.viewportService.current.zoom;

    const connection = this.connections.find((c) => c.id === connectionId);
    if (!connection) return;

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

    if (
      startPos &&
      endPos &&
      this.connectionRendererService.isPointNearBezier(
        clickX,
        clickY,
        startPos,
        endPos,
      )
    ) {
      const current = this.interactionService.current.selectedConnectionId;
      this.interactionService.selectConnection(
        current === connectionId ? null : connectionId,
      );
    }
  }

  onConnectionDelete(connectionId: string): void {
    this.connectionCoreService.removeConnection(connectionId);
    this.interactionService.selectConnection(null);
  }

  onInputValueChange(event: any): void {
    this.graphCoreService.updateNodeInputValue(
      event.nodeId,
      event.inputName,
      event.value,
    );

    this.inputValueChange.emit(event);
  }

  onCustomAction(event: any): void {
    // Emit to parent for domain-specific handling
    this.customAction.emit(event);
  }

  // Keyboard shortcuts
  @HostListener('document:keydown', ['$event'])
  onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      const interaction = this.interactionService.current;
      this.interactionService.selectConnection(null);
      if (interaction.isConnecting) {
        this.interactionService.cancelConnection();
      }
    }

    if (event.key === 'Delete' || event.key === 'Backspace') {
      const interaction = this.interactionService.current;
      if (interaction.selectedConnectionId) {
        this.onConnectionDelete(interaction.selectedConnectionId);
        event.preventDefault();
      }
    }
  }

  public resetViewport(): void {
    this.viewportService.reset();
    this.updatePathsSubject.next();
  }

  toggleAllCategories(): void {
    this.allCategoriesExpanded = !this.allCategoriesExpanded;
    this.categories.forEach(
      (cat) => (cat.expanded = this.allCategoriesExpanded),
    );
  }

  toggleCategory(name: string): void {
    const category = this.categories.find((c) => c.name === name);
    if (category) {
      category.expanded = !category.expanded;
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    if (this.resizeObserver) this.resizeObserver.disconnect();
    if (this.animationFrameId) cancelAnimationFrame(this.animationFrameId);
    this.interactionService.reset();
  }
}
